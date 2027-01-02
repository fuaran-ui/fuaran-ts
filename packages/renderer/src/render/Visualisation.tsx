// ============================================================================
//  @fuaran-ui/renderer/render/Visualisation — Grid / Chart / Table / Map.
//  Mirrors the F# renderVis + renderGrid + renderGridCell + renderChart +
//  renderTable + renderMap. Grid uses the simple-HTML-table fallback (the
//  standalone-posture path — no third-party grid dependency). Chart + Map
//  render a labelled placeholder + live row/marker count, matching the F#
//  adapter-less fallback. Link cells route href through the sanitiser.
// ============================================================================

import type { MouseEvent, ReactElement, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import type {
  Binding,
  CellKindErased,
  CellValue,
  ChartKind,
  ChartSpec,
  ColumnErased,
  DrawingSpec,
  GridSpec,
  JsonValue,
  MapSpec,
  StateBehaviour,
  TableSpec,
  VisKind,
} from '@fuaran-ui/schema';
import { chartNoWindow, normalizeButtonGroupItem } from '@fuaran-ui/schema';
import { staticKeyColumn, staticRowRecord } from '@fuaran-ui/ops';
import type {
  ChartExploration as ChartExplorationSteps,
  ChartRow,
  ChartTable,
  ChartView,
} from '@fuaran-ui/charts';

import {
  type BindingSources,
  asArray,
  dataFieldOf,
  ownValue,
  readState,
  renderCellValue,
  renderText,
  resolveRowsWithFields,
  tryResolve,
  withColumnHeaders,
} from '../bindings.js';
import { evalRowButton } from '../rowCells.js';
import { registeredCharts } from '../chartLowering.js';
import { chartLowerSpecOf } from '../chartLowerSpec.js';
import {
  CHART_TABLE_HOST_CLASS,
  type ChartReading,
  chartTableHostInnerHtml,
  chartTableId,
  chartTableInnerHtml,
  chartTableOfReading,
  readChart,
  withDetails,
} from '../chartTable.js';
import { gridPrintBreakClasses, gridRowInteractiveClass, toneVar } from '../classNames.js';
import type { RenderContext } from '../context.js';
import type { ResolvedDrawingHandle } from '../DrawingManipulationControl.js';
import { applyDispatchGate, runAction, writeBackTo } from '../context.js';
import { canvasThreshold, drawingScene } from '../drawingScene.js';
import { drawingSvg, marksExceed } from '../drawingSvg.js';
import { sanitizeUrlForEgress } from '../egress.js';
import { trustedHtml } from '../trustedTypes.js';
import {
  type ExportRecords,
  chartRecords,
  csvDataUrl,
  csvDocument,
  exportFilename,
  exportLabel,
  exportOffered,
  gridRecords,
} from '../readerExport.js';
import {
  gridEditRecordKey,
  gridEditRecordOf,
  gridEditRecordValue,
  isCommittableEntry,
} from '../gridEditRecord.js';
import {
  checkboxAccessibleName,
  declaredPageCount,
  editRowsInSourceOrder,
  effectiveSortDescriptor,
  flattenTreeRowsOn,
  gridHostWindows,
  gridPage,
  gridRowLabels,
  gridWindow,
  nextTreeGridExpandedValue,
  presentWindow,
  projectRowFieldString,
  projectRowFieldValue,
  readTreeGridExpandedOverride,
  readWindowDescriptor,
  resolveRowTotal,
  rowTotalOfValue,
  sliceRowsToPage,
  sortIndexedByDescriptor,
  sortRowsByDescriptor,
  sourceHostWindowsOn,
  tonedPillOf,
  windowOfValue,
  windowRowCount,
  windowRowIndex,
  type GridPage,
  type PresentedWindow,
  type RowWindow,
  type TreeGridRow,
} from '../treeModel.js';
import { ChartExploration, ChartMarks } from './ChartExploration.js';
import { DrawingCanvas, useCanvasAvailability } from './DrawingCanvas.js';
import { deterministicCorrelationId, renderNode, resolveHeld } from './core.js';

// Phase 534 tail / Phase 636–638 — the render dispatch consults the lowering's
// own `isLowered` (Bar / Line / Area / Scatter / Pie), so the first-party
// render branch and the arm set can never drift apart. Other kinds fall
// through to the client-hydration placeholder.

// A resolved chart data row is a plain field-map object (the TS twin of the Python
// `isinstance(item, Obj)` check) — never an array or a scalar.
const isChartRow = (row: unknown): row is ChartRow =>
  typeof row === 'object' && row !== null && !Array.isArray(row);

export const renderVis = <TMsg,>(
  ctx: RenderContext<TMsg>,
  parentNodeId: string,
  state: StateBehaviour<TMsg>,
  vis: VisKind<TMsg>,
): ReactNode => {
  switch (vis.kind) {
    case 'Grid':
      // Phase 393 — a static read-only grid renders the semantic <table> leg (byte-identical
      // to the retired Table); a data-bound grid takes the ordinary grid path.
      return vis.spec.staticRows !== undefined
        ? renderTable(
            ctx,
            {
              headers: vis.spec.staticRows.headers,
              rows: vis.spec.staticRows.rows,
              // Phase 801 — the declared sort intent rides through to the rendered <table>.
              ...(vis.spec.staticRows.sortable !== undefined
                ? { sortable: vis.spec.staticRows.sortable }
                : {}),
              ...(vis.spec.staticRows.defaultSort !== undefined
                ? { defaultSort: vis.spec.staticRows.defaultSort }
                : {}),
              citations: vis.spec.staticRows.citations,
              ...(vis.spec.staticRows.rowAction !== undefined
                ? { rowAction: vis.spec.staticRows.rowAction }
                : {}),
            },
            // Phase 1473 — the grid's own two declarations, passed from the
            // enclosing `GridSpec` because they live there and not on
            // `staticRows`. They ride BOTH legs, so the static table and the bound
            // one carry the same paged behaviour.
            gridPrintBreakClasses(vis.spec.keepRowsTogether, vis.spec.repeatHeader),
            vis.spec.columns,
            parentNodeId,
            vis.spec.rowKeyField,
            // Phase 3059 — an exportable static grid sits beside its control.
            exportOffered(ctx.readerExport, vis.spec.exportable),
          )
        : renderGrid(ctx, parentNodeId, state, vis.spec);
    case 'Chart':
      return renderChart(ctx, parentNodeId, state, vis.spec);
    case 'Map':
      return renderMap(ctx, parentNodeId, state, vis.spec);
  }
};

const renderGrid = <TMsg,>(
  ctx: RenderContext<TMsg>,
  parentNodeId: string,
  state: StateBehaviour<TMsg>,
  declared: GridSpec<TMsg>,
): ReactNode => {
  // Phase 2209 — the rows and the schema they were read from come from ONE
  // evaluation; a data column whose header the tree left empty takes its bound
  // field's column title (WIRE_FORMAT §3.6.27). Every later read of `spec` sees
  // the filled one. Mirrors the reference's `renderGrid`.
  const { resolution, fields } = resolveRowsWithFields(ctx.sources, declared.source);
  const spec = withColumnHeaders<TMsg, GridSpec<TMsg>>(fields, declared);
  if (resolution.kind === 'NotResolved' && state.onLoading !== undefined) {
    return renderNode(ctx, state.onLoading);
  }
  if (resolution.kind === 'Errored' && state.onError !== undefined) {
    return renderNode(
      ctx,
      state.onError({
        kind: 'BindingResolution',
        message: resolution.message,
        correlationId: deterministicCorrelationId(parentNodeId),
      }),
    );
  }
  const resolvedRows = resolution.kind === 'Resolved' ? asArray<unknown>(resolution.value) : [];
  if (resolvedRows.length === 0 && state.onEmpty !== undefined) {
    return renderNode(ctx, state.onEmpty);
  }
  // Phase 818 — `sortStateKey`: the grid sorts its RESOLVED rows by the
  // state-carried descriptor before rendering (runtime-side sort — the author
  // wires no Transform). No descriptor written yet ⇒ natural source order.
  // Phase 861 — the effective order: the state slot decides, and a declared
  // `defaultSort` fills only the not-yet-sorted case. Parity-locked with F#
  // `BindingResolver.effectiveSortDescriptor`.
  const rowKeyOf: ((row: unknown) => string) | undefined =
    spec.rowKey ??
    (spec.rowKeyField !== undefined
      ? (row: unknown): string => projectRowFieldString(row, spec.rowKeyField as string)
      : undefined);
  const sortDescriptor = effectiveSortDescriptor(spec.sortStateKey, spec.defaultSort, ctx.sources);
  // Phase 2900 — the sort is a VIEW: each displayed row carries its index in
  // `resolvedRows`, so a writer that changes rows addresses the source and
  // writes them back in the order the source holds. Parity-locked with F#.
  const rawSorted = sortIndexedByDescriptor(spec.columns, sortDescriptor, resolvedRows);
  // Phase 3340 (D117) — hierarchical expandable multi-column treegrid flattening.
  const isTreeGrid = spec.parentKeyField !== undefined;
  const treeExpandedOverride = isTreeGrid
    ? readTreeGridExpandedOverride(ctx.sources, spec.expandedStateKey)
    : undefined;
  const treeKeyOf: (row: unknown) => string = rowKeyOf ?? (() => '');
  const treeFlattened = isTreeGrid
    ? flattenTreeRowsOn(
        ([, r]) => treeKeyOf(r),
        ([, r]) => projectRowFieldString(r, spec.parentKeyField as string),
        treeExpandedOverride,
        rawSorted,
      )
    : undefined;
  const displayed = treeFlattened !== undefined ? treeFlattened.map((tr) => tr.row) : rawSorted;
  const rows = displayed.map(([, r]) => r);
  // Phase 862 — `pageStateKey` + `pageSize`: the grid shows one page at a time
  // and owns the pager that moves between them. `hostPages` is the source-shape
  // rule (a `Query` depending on the page key returns the page itself), in
  // which case the pager still renders and drives the query but the grid does
  // NOT slice again.
  // Phase 1892 — `gridPage` is the one page rule: a HOST-paged grid with a
  // declared `rowTotal` clamps and names its last page, one without keeps to
  // previous/next. A grid whose HOST returns the window slices nothing: the
  // rows it resolved ARE the window, page and all.
  const paging = gridPage(ctx.sources, spec, rows.length);
  const hostWindows = gridHostWindows(spec);
  const pageSliced = paging !== undefined && !paging.hostPages && !hostWindows;
  // The rows this render actually paints. `rowOffset` is what makes the
  // page-relative index the cell loop hands back addressable in the FULL set —
  // without it a page-2 edit would commit to the matching row of page 1 (the
  // Phase-663 write-back indexes `rows`).
  const pagedRows =
    paging !== undefined && pageSliced ? sliceRowsToPage(paging.size, paging.page, rows) : rows;
  const pageOffset = paging !== undefined && pageSliced ? (paging.page - 1) * paging.size : 0;
  // Phase 1892 — the row window, over the page. A client-sliced window's
  // offset joins the page offset, so an edit in a scrolled window commits to
  // the row the reader saw; a host-windowed grid's rows are all `rows` holds.
  const presented = gridWindow(ctx.sources, spec, pagedRows);
  const pageRows = presented !== undefined ? presented.rows : pagedRows;
  const rowOffset = pageOffset + (presented !== undefined && !hostWindows ? presented.offset : 0);
  // Phase 427 — the default row-click write (the 423/426 archetype for the
  // Selection channel): a data-bearing grid whose `onRowClick` is omitted
  // writes the clicked row to the host selection seam (`runtime.setSelection`)
  // under its own NodeId, so every `Binding.Selection` reader of this grid
  // sees the row when the host re-renders — decoded master-detail with zero
  // host code. A present closure dispatches exactly as before (closure wins).
  const onRowClick = spec.onRowClick;
  const writeSelection = (row: unknown): void => {
    if (ctx.runtime.setSelection) ctx.runtime.setSelection(parentNodeId, row as JsonValue);
    else if (ctx.runtime.warn)
      ctx.runtime.warn(`grid '${parentNodeId}' selection — no runtime.setSelection wired.`);
  };

  // Selected-row visual state: compare the current selection against each row
  // by stable row key (`rowKey` closure wins; else the declarative
  // `rowKeyField` projection). No key contract ⇒ no reliable identity ⇒ no
  // visual state — parity-locked with the F# renderer. An empty key, or the
  // decoded `rowKey` placeholder (a `"<closure>"`-constant closure — every row
  // would "match"), is no identity either.
  const selectedRaw = ownValue(ctx.sources.selections, parentNodeId);
  const rawSelectedKey =
    rowKeyOf !== undefined && selectedRaw !== undefined ? rowKeyOf(selectedRaw) : undefined;
  const selectedKey =
    rawSelectedKey !== undefined && rawSelectedKey !== '' && rawSelectedKey !== '<closure>'
      ? rawSelectedKey
      : undefined;

  // Phase 663 — the grid write-back floor (the Phase 426 control default
  // replayed for the grid): an editable grid commits an edited cell as the
  // WHOLE updated rows value, so every other reader of that key (a Chart
  // sourced on the same `$state` entry) re-renders with the edit.
  // Phase 863 — WHERE it commits is `editDestination`: a declared
  // `editStateKey` wins, else the 663 floor, else no destination and no input.
  // Parity-locked with the F# renderer's `editCommit`.
  const editTarget = editDestination(spec.editable, spec.editStateKey, spec.source);
  // Phase 2750 — the edit RECORD (`editOpKey`): beside the whole-rows write,
  // and addressing the same source row it changes (Phase 2900), the committed
  // cell edit as its `GridEdit` payload,
  // only where the destination is the grid's own `State` source. The op is
  // applied first; a refusal makes NEITHER write. The record goes first, on the
  // route a tree-originated `SetState` takes (the transfer record's).
  // Parity-locked with the F# renderer's `gridCellCommit`.
  const editRecordKey = gridEditRecordKey(spec.editOpKey, spec.editStateKey, spec.source);
  const editCommit: ((rowIndex: number, field: string, value: unknown) => void) | undefined =
    editTarget === undefined
      ? undefined
      : (rowIndex, field, value) => {
          // Phase 2901 — a non-finite entry commits nothing, declared record or
          // not: the cell keeps its value. Parity-locked with F# `gridCellCommit`.
          if (!isCommittableEntry(value)) return;
          // Phase 2900 — the edited row addressed by its SOURCE index; the
          // rows are written back in source order, so the sort stays a view.
          const sourceRow = displayed[rowOffset + rowIndex]?.[0];
          const writeRows = (): void => {
            const newRows = editRowsInSourceOrder(
              sourceRow,
              (row) => updateRowField(row, field, value),
              resolvedRows,
            );
            writeBackTo(ctx, editTarget, newRows as unknown as JsonValue);
          };
          if (
            editRecordKey === undefined ||
            editTarget.kind !== 'State' ||
            editTarget.key === undefined
          ) {
            writeRows();
            return;
          }
          if (sourceRow === undefined) return;
          const record = gridEditRecordOf(
            editTarget.key,
            spec.rowKeyField,
            resolvedRows,
            sourceRow,
            field,
            value,
          );
          if (!record.ok) return;
          runAction(ctx, {
            kind: 'SetState',
            key: editRecordKey,
            value: gridEditRecordValue(record.value),
          });
          writeRows();
        };

  // Phase 934 — declarative row reorder, resolving through the same
  // destination the edit path uses, so one collection has one destination.
  // Suppressed while a sort descriptor is IN EFFECT (user-written or
  // `defaultSort`): the sort re-imposes its order on the next render, so a drag
  // would visibly snap back — an affordance that lies. Clear the sort, and the
  // handles return. Parity-locked with the F# renderer.
  const reorderTarget =
    sortDescriptor !== undefined
      ? undefined
      : reorderDestination(spec.reorderable, spec.editStateKey, spec.source);
  const reorderCommit: ((fromAbs: number, toAbs: number) => void) | undefined =
    reorderTarget === undefined
      ? undefined
      : (fromAbs, toAbs) => {
          const moved = moveRow(fromAbs, toAbs, rows);
          // `moveRow` hands back the SAME array instance for an out-of-range or
          // no-op move; writing it back would churn every reader for nothing.
          if (moved !== rows) writeBackTo(ctx, reorderTarget, moved as unknown as JsonValue);
        };

  // The handle is a real <button>: focusable, keyboard-activatable and screen-
  // reader announced with no ARIA re-plumbing. Keyboard is arrow keys on the
  // focused handle — the current pattern for list reorder (`aria-grabbed` is
  // deprecated and deliberately absent); pointer is native HTML5 drag onto any
  // row. The reference CSS already ships these class names (the Phase 77
  // byte-copy), so the affordance lands styled.
  //
  // The in-flight drag lives on the RENDER CONTEXT (`ctx.gridDrag`, Phase 2074):
  // HTML5 `dataTransfer` is unreadable during `dragover`, so the drop target
  // cannot decide whether it is a legitimate target from the event alone. It is
  // keyed by grid node id, so a drop only ever consumes a drag begun on the SAME
  // grid, and held per renderer instance rather than per module, so a same-id
  // grid in a second renderer on the page cannot consume it either.
  const reorderCell = (rowIndex: number): ReactElement | undefined => {
    if (reorderCommit === undefined) return undefined;
    const commit = reorderCommit;
    const absolute = rowOffset + rowIndex;
    const total = rows.length;
    return (
      <td className="fuaran-grid-reorder-cell">
        <button
          className="fuaran-grid-reorder-handle"
          type="button"
          data-reorder-handle={String(absolute)}
          draggable
          aria-label={`Reorder row ${absolute + 1} of ${total} — drag, or press an arrow key to move it`}
          aria-keyshortcuts="ArrowUp ArrowDown"
          onDragStart={() => {
            if (ctx.gridDrag !== undefined) ctx.gridDrag.current = [parentNodeId, absolute];
          }}
          onDragEnd={() => {
            if (ctx.gridDrag !== undefined) ctx.gridDrag.current = undefined;
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              commit(absolute, absolute - 1);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              commit(absolute, absolute + 1);
            }
          }}
        >
          {'⣿'}
        </button>
      </td>
    );
  };

  const reorderHeaderCell = (): ReactElement | undefined =>
    reorderCommit === undefined ? undefined : (
      <th key="reorder" className="fuaran-grid-reorder-header" scope="col" aria-label="Reorder" />
    );

  // The drop-target props a row gains while a reorder is possible.
  // `preventDefault` on dragover is what marks the row droppable to the
  // browser, and the drop consumes only a drag begun on THIS grid.
  const reorderRowProps = (
    rowIndex: number,
  ): {
    onDragOver?: (e: { preventDefault: () => void }) => void;
    onDrop?: (e: { preventDefault: () => void }) => void;
  } => {
    if (reorderCommit === undefined) return {};
    const commit = reorderCommit;
    return {
      onDragOver: (e) => e.preventDefault(),
      onDrop: (e) => {
        const drag = ctx.gridDrag;
        const source = drag?.current;
        if (drag !== undefined && source !== undefined && source[0] === parentNodeId) {
          const sourceIndex = source[1];
          e.preventDefault();
          drag.current = undefined;
          commit(sourceIndex, rowOffset + rowIndex);
        }
      },
    };
  };

  // Phase 818 — the sortable-header affordance for a `sortStateKey` grid. A
  // header whose column declares a `field` renders as a sortable affordance
  // (the Phase-801 static-table presentation vocabulary: `data-sortable` +
  // live `aria-sort`, keyboard-activatable); clicking header N dispatches the
  // equivalent of `SetState(sortStateKey, {"column": N, "direction": …})` —
  // routed through `runAction` so it lands exactly as any tree write. A
  // field-less closure column is not sortable and renders without the
  // affordance.
  const sortableHeader = (colIndex: number, col: ColumnErased<TMsg>): ReactElement => {
    // Phase 861 — the column flag NARROWS, never widens: absent inherits,
    // `false` opts out, and `true` cannot turn the affordance on where the grid
    // names no sort state key (FUARAN094 refuses that pre-emit).
    // Phase 1909 — read through `dataFieldOf`, so an action column (Button /
    // ButtonGroup) never offers a sort, even where a tree still declares a field.
    if (
      spec.sortStateKey === undefined ||
      dataFieldOf(col) === undefined ||
      col.sortable === false
    ) {
      return (
        <th key={colIndex} className="fuaran-grid-header">
          {col.label}
        </th>
      );
    }
    const sortKey = spec.sortStateKey;
    const active =
      sortDescriptor !== undefined && sortDescriptor[0] === colIndex
        ? sortDescriptor[1]
        : undefined;
    // Phase 801's three-state cycle, adopted for the bound path: ascending →
    // descending → AUTHORED. The third state writes an EMPTY descriptor rather
    // than clearing the key, because a cleared key means "not yet sorted" and
    // would re-apply `defaultSort` — the user would ask for the emitter's order
    // and be handed the declared one.
    const dispatchToggle = (): void => {
      const next =
        active === 'asc'
          ? { column: colIndex, direction: 'desc' }
          : active === 'desc'
            ? {}
            : { column: colIndex, direction: 'asc' };
      runAction(ctx, { kind: 'SetState', key: sortKey, value: next });
    };
    return (
      <th
        key={colIndex}
        className="fuaran-grid-header"
        data-sortable=""
        tabIndex={0}
        {...(active !== undefined
          ? { 'aria-sort': active === 'asc' ? ('ascending' as const) : ('descending' as const) }
          : {})}
        onClick={dispatchToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            dispatchToggle();
          }
        }}
      >
        {col.label}
      </th>
    );
  };

  // Phase 862 — the pager. RENDERER-OWNED, which is the whole point of the
  // Phase-860 rule: because the grid draws it, the control that writes the page
  // state and the grid that reads it cannot come apart, so the decorative-pager
  // shape is not authorable. A host-paged grid knows its row total only when the
  // document declares `rowTotal` (Phase 1892); without one the pager degrades
  // to previous/next with no page count. Parity-locked with the F# renderer's
  // `pager`.
  const pager = (): ReactElement | undefined => {
    if (paging === undefined) return undefined;
    const lastPage = paging.lastPage;
    const goTo = (target: number): void => {
      runAction(ctx, { kind: 'SetState', key: paging.key, value: { page: target } });
    };
    const step = (label: string, target: number, disabled: boolean): ReactElement => (
      <button
        type="button"
        className="fuaran-grid-pager-step"
        disabled={disabled}
        {...(disabled ? {} : { onClick: () => goTo(target) })}
      >
        {label}
      </button>
    );
    return (
      <nav className="fuaran-grid-pager" aria-label="Pagination">
        {step('Previous', paging.page - 1, paging.page <= 1)}
        {/* The page position changes without the surrounding layout moving, so
            a screen reader is told politely rather than left to discover it. */}
        <span className="fuaran-grid-pager-status" aria-live="polite">
          {lastPage !== undefined ? `Page ${paging.page} of ${lastPage}` : `Page ${paging.page}`}
        </span>
        {step('Next', paging.page + 1, lastPage !== undefined && paging.page >= lastPage)}
      </nav>
    );
  };

  // Phase 863 — the per-cell commit. Editable write-back applies only on the
  // declarative path: a `field`-projected Text/Numeric cell with no `value`
  // closure (a closure's projection need not correspond to any row field, so
  // there is nothing sound to write). The column flag NARROWS the grid-level
  // capability — an explicit `false` is read-only, the declaration that
  // read-only-by-omission could not make.
  const cellCommit = (
    rowIndex: number,
    col: ColumnErased<TMsg>,
  ): ((v: CellValue) => void) | undefined => {
    if (editCommit === undefined || col.editable === false) return undefined;
    if (col.value !== undefined || col.field === undefined) return undefined;
    if (col.kind.kind !== 'Text' && col.kind.kind !== 'Numeric') return undefined;
    const commit = editCommit;
    const field = col.field;
    return (v: CellValue) => {
      if (v.kind === 'Numeric' || v.kind === 'Text') commit(rowIndex, field, v.value);
    };
  };

  // Phase 1892 — a windowed grid tells assistive technology its rows are a
  // slice; an unwindowed one carries no attribute, so its markup is unchanged.
  // `before` / `after` are the viewport's spacer rows (see GridWindowViewport).
  const rowCount = windowRowCount(presented);
  // Phase 2860 — per-row identifying labels for `Checkbox` cell accessible names.
  const hasCheckboxCol = spec.columns.some((c) => c.kind.kind === 'Checkbox');
  const rowLabels = hasCheckboxCol
    ? gridRowLabels(ctx.sources, spec.columns, rowKeyOf, rowOffset, pageRows)
    : undefined;
  const toggleTreeRow = (
    meta: TreeGridRow<readonly [number, unknown]>,
    targetExpanded: boolean,
  ): void => {
    if (spec.expandedStateKey === undefined || !meta.hasChildren) return;
    const nextKeys = nextTreeGridExpandedValue(
      treeExpandedOverride,
      meta.allParentKeys,
      meta.key,
      targetExpanded,
    );
    runAction(ctx, {
      kind: 'SetState',
      key: spec.expandedStateKey,
      value: nextKeys as unknown as JsonValue,
    });
  };
  const gridTable = (before?: ReactNode, after?: ReactNode): ReactElement => (
    <table
      className={`fuaran-grid${gridPrintBreakClasses(spec.keepRowsTogether, spec.repeatHeader)}`}
      {...(rowCount !== undefined ? { 'aria-rowcount': rowCount } : {})}
      {...(isTreeGrid ? { role: 'treegrid' } : {})}
    >
      <thead>
        <tr>
          {reorderHeaderCell()}
          {spec.columns.map((col, i) => sortableHeader(i, col))}
        </tr>
      </thead>
      <tbody>
        {before}
        {pageRows.map((row, ri) => {
          const isSelected =
            selectedKey !== undefined && rowKeyOf !== undefined && rowKeyOf(row) === selectedKey;
          const rowIndex = windowRowIndex(presented, ri);
          const treeMeta = treeFlattened?.[rowOffset + ri];
          const treeInteractive =
            treeMeta !== undefined && spec.expandedStateKey !== undefined && treeMeta.hasChildren;
          return (
            <tr
              key={ri}
              // Phase 1701 - the interactive marker is appended AFTER the
              // selection one, so a row's first paint (nothing selected yet) is
              // byte-identical to the static emission every other host produces
              // for the same grid. Selection is a gesture's consequence and
              // arrives later, by which point there is no static render to
              // agree with.
              className={
                (isSelected ? 'fuaran-grid-row fuaran-grid-row-selected' : 'fuaran-grid-row') +
                gridRowInteractiveClass(onRowClick !== undefined)
              }
              onClick={() =>
                onRowClick !== undefined ? runAction(ctx, onRowClick(row)) : writeSelection(row)
              }
              {...reorderRowProps(ri)}
              {...(rowIndex !== undefined ? { 'aria-rowindex': rowIndex } : {})}
              {...(treeMeta !== undefined
                ? {
                    role: 'row',
                    'aria-level': treeMeta.level,
                    ...(treeMeta.hasChildren ? { 'aria-expanded': treeMeta.isExpanded } : {}),
                    ...(treeInteractive
                      ? {
                          tabIndex: 0,
                          onKeyDown: (e: { key: string; preventDefault: () => void }) => {
                            if (e.key === 'ArrowRight' && !treeMeta.isExpanded) {
                              e.preventDefault();
                              toggleTreeRow(treeMeta, true);
                            } else if (e.key === 'ArrowLeft' && treeMeta.isExpanded) {
                              e.preventDefault();
                              toggleTreeRow(treeMeta, false);
                            }
                          },
                        }
                      : {}),
                  }
                : {})}
            >
              {reorderCell(ri)}
              {spec.columns.map((col, ci) => (
                <td
                  key={ci}
                  className={
                    isTreeGrid && ci === 0
                      ? 'fuaran-grid-cell fuaran-grid-cell-tree-lead'
                      : 'fuaran-grid-cell'
                  }
                >
                  {treeMeta !== undefined && ci === 0 && spec.expandedStateKey !== undefined ? (
                    treeMeta.hasChildren ? (
                      <button
                        className="fuaran-grid-tree-toggle"
                        type="button"
                        aria-label={treeMeta.isExpanded ? 'Collapse row' : 'Expand row'}
                        onClick={(e: MouseEvent) => {
                          e.stopPropagation();
                          toggleTreeRow(treeMeta, !treeMeta.isExpanded);
                        }}
                      >
                        {treeMeta.isExpanded ? '\u25BE' : '\u25B8'}
                      </button>
                    ) : (
                      <span className="fuaran-grid-tree-spacer" aria-hidden="true" />
                    )
                  ) : null}
                  {renderGridCell(
                    ctx,
                    cellCommit(ri, col),
                    col,
                    ci,
                    rowLabels?.[ri] ?? `Row ${rowOffset + ri + 1}`,
                    row,
                  )}
                </td>
              ))}
            </tr>
          );
        })}
        {after}
      </tbody>
    </table>
  );

  // Phase 1892 — a grid declaring `windowStateKey` renders inside the scroll
  // viewport that writes the window descriptor as it moves; a grid declaring
  // none emits byte-identical DOM to before this phase.
  const windowKey = spec.windowStateKey;
  const gridBody =
    windowKey === undefined || presented === undefined ? (
      gridTable()
    ) : (
      <GridWindowViewport
        windowKey={windowKey}
        offset={presented.offset}
        presentedCount={presented.rows.length}
        total={presented.total}
        colSpan={spec.columns.length + (reorderCommit === undefined ? 0 : 1)}
        current={readWindowDescriptor(ctx.sources, windowKey)}
        write={(w) =>
          runAction(ctx, {
            kind: 'SetState',
            key: windowKey,
            value: { offset: w.offset, count: w.count },
          })
        }
        renderTable={gridTable}
      />
    );

  // The paged grid gains ONE wrapper element; an unpaged grid emits
  // byte-identical DOM to before this phase.
  const paged =
    paging === undefined ? (
      gridBody
    ) : (
      <div className="fuaran-grid-paged">
        {gridBody}
        {pager()}
      </div>
    );
  // Phase 3059 — the export control (the reference client's Phase 1125 rule): it
  // takes `rows`, the whole resolved set in the order the reader sorted it, never
  // the page; where the HOST pages, that set is one page and the control says so.
  if (!exportOffered(ctx.readerExport, spec.exportable)) return paged;
  return withExportControl(
    ctx,
    parentNodeId,
    exportLabel(paging?.hostPages ?? false, rows.length),
    () => gridRecords(ctx.sources.locale ?? '', spec.columns as ColumnErased<unknown>[], rows),
    paged,
  );
};

// ─── The window viewport (Phase 1892 — viewport-driven window requests) ─────
//
// The interactive half of `windowStateKey`: the grid renders inside a vertical
// scroll container and WRITES `{"offset", "count"}` to the key — on mount, and
// whenever the first visible row or the number of visible rows changes — through
// the same SetState route the pager's `{"page": N}` takes. It never writes an
// unchanged window, so a write that re-renders the grid cannot loop. The scroll
// extent of the whole range is kept by a spacer row before the window and one
// after it (none after where the total is unknown), so the scrollbar describes
// the set rather than the window. A static render runs no effect and therefore
// writes nothing. No `fuaran-*` class is minted: the container and spacers are
// structure, styled inline, so the server renderer's class set is unchanged.

/** The row height assumed until a rendered row can be measured (e.g. under jsdom). */
const DEFAULT_WINDOW_ROW_HEIGHT_PX = 32;
/** The viewport's height bound, and the height assumed where none is measurable. */
const WINDOW_VIEWPORT_MAX_HEIGHT_PX = 480;

const sameWindow = (a: RowWindow | undefined, b: RowWindow): boolean =>
  a !== undefined && a.offset === b.offset && a.count === b.count;

/**
 * What a grid's scroll viewport measured on one scroll, resize or render, in
 * CSS pixels. A `rowHeight` or `viewportHeight` of 0 or less is "not
 * measurable" and falls back to {@link DEFAULT_WINDOW_ROW_HEIGHT_PX} /
 * {@link WINDOW_VIEWPORT_MAX_HEIGHT_PX}; `headerHeight` is the table head's
 * height (0 where there is none) and `scrollTop` the container's scroll offset.
 */
export interface ViewportMeasure {
  readonly scrollTop: number;
  readonly headerHeight: number;
  readonly rowHeight: number;
  readonly viewportHeight: number;
}

/**
 * Phase 1922 — the window a viewport shows: the first row whose top edge is at
 * or above the scroll offset (below the header), and how many rows the
 * viewport's height holds, rounded up so a partly visible last row is in the
 * window. Pure, and parity-locked with F# `BindingResolver.measureWindow`; the
 * corpus's `grid-window-writer/` vectors certify both.
 */
export const measureWindow = (m: ViewportMeasure): RowWindow => {
  const rowHeight = m.rowHeight > 0 ? m.rowHeight : DEFAULT_WINDOW_ROW_HEIGHT_PX;
  const viewport = m.viewportHeight > 0 ? m.viewportHeight : WINDOW_VIEWPORT_MAX_HEIGHT_PX;
  return {
    offset: Math.max(0, Math.floor((m.scrollTop - m.headerHeight) / rowHeight)),
    count: Math.max(1, Math.ceil(viewport / rowHeight)),
  };
};

/**
 * Phase 1922 — one step of a grid's window writer, the pure half of
 * {@link GridWindowViewport}. Given the grid's window key (`undefined` for a
 * grid declaring no `windowStateKey`), the window State currently holds at it,
 * the window this viewport last wrote, and a fresh measurement, returns the
 * window the viewport has now written and the write it owes — none where the
 * grid names no key, and none where the measured window equals the one last
 * written or the one State already holds, so a write that re-renders the grid
 * cannot loop. Parity-locked with F# `BindingResolver.stepWindowWriter`.
 */
export const stepWindowWriter = (
  windowKey: string | undefined,
  current: RowWindow | undefined,
  lastWritten: RowWindow | undefined,
  measure: ViewportMeasure,
): { readonly written: RowWindow | undefined; readonly write: RowWindow | undefined } => {
  if (windowKey === undefined) return { written: lastWritten, write: undefined };
  const next = measureWindow(measure);
  if (sameWindow(lastWritten, next) || sameWindow(current, next)) {
    return { written: lastWritten, write: undefined };
  }
  return { written: next, write: next };
};

const GridWindowViewport = ({
  windowKey,
  offset,
  presentedCount,
  total,
  colSpan,
  current,
  write,
  renderTable,
}: {
  readonly windowKey: string;
  readonly offset: number;
  readonly presentedCount: number;
  readonly total: number | undefined;
  readonly colSpan: number;
  readonly current: RowWindow | undefined;
  readonly write: (w: RowWindow) => void;
  readonly renderTable: (before?: ReactNode, after?: ReactNode) => ReactElement;
}): ReactElement => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [rowHeight, setRowHeight] = useState(DEFAULT_WINDOW_ROW_HEIGHT_PX);
  const lastWritten = useRef<RowWindow | undefined>(undefined);

  const measure = (): void => {
    const el = ref.current;
    if (el === null) return;
    const row = el.querySelector('tbody > tr.fuaran-grid-row');
    const measured = row !== null ? row.getBoundingClientRect().height : 0;
    if (measured > 0 && measured !== rowHeight) setRowHeight(measured);
    const head = el.querySelector('thead');
    const step = stepWindowWriter(windowKey, current, lastWritten.current, {
      scrollTop: el.scrollTop,
      headerHeight: head !== null ? head.getBoundingClientRect().height : 0,
      // A row measured on an earlier render carries forward until one is measurable again.
      rowHeight: measured > 0 ? measured : rowHeight,
      viewportHeight: el.clientHeight,
    });
    lastWritten.current = step.written;
    if (step.write !== undefined) write(step.write);
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;

  // After every render: a re-render with an unchanged viewport writes nothing.
  useEffect(() => measureRef.current());
  // A resized viewport changes the visible count.
  useEffect(() => {
    const el = ref.current;
    if (el === null || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => measureRef.current());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const spacer = (rows: number): ReactNode =>
    rows > 0 ? (
      <tr aria-hidden="true" style={{ height: `${rows * rowHeight}px` }}>
        <td colSpan={colSpan} />
      </tr>
    ) : undefined;
  const trailing = total !== undefined ? Math.max(0, total - offset - presentedCount) : 0;
  return (
    <div
      ref={ref}
      style={{ overflowY: 'auto', maxHeight: `${WINDOW_VIEWPORT_MAX_HEIGHT_PX}px` }}
      onScroll={() => measureRef.current()}
    >
      {renderTable(spacer(offset), spacer(trailing))}
    </div>
  );
};

// ─── Grid sort / pagination / row-window / toned-pill helpers (Phase 2045) ──
//
// Canonical React-free definitions live in `../treeModel.js`; re-exported here
// so existing callers keep working.
export {
  dataFieldOf,
  declaredPageCount,
  editRowsInSourceOrder,
  gridHostWindows,
  gridPage,
  gridWindow,
  presentWindow,
  readWindowDescriptor,
  resolveRowTotal,
  rowTotalOfValue,
  sliceRowsToPage,
  sortIndexedByDescriptor,
  sortRowsByDescriptor,
  sourceHostWindowsOn,
  windowOfValue,
  windowRowCount,
  windowRowIndex,
  type GridPage,
  type PresentedWindow,
  type RowWindow,
};

// ─── The grid's whole-rows write destination (Phase 863 / Phase 934) ─────────
//
// Parity-locked with F# `BindingResolver.gridWriteDestination` /
// `editDestination` / `reorderDestination` / `moveRow`.
//
// A grid has TWO whole-rows writers — an edited cell and a reordered row — and
// they write the same collection, so the destination is resolved in ONE place:
// a declared `editStateKey` wins (Phase 863 added it so a *decoded* grid could
// say where its writes land at all — the only previous spelling was a host
// closure, which crosses the wire as `"<closure>"`); else the Phase-663 floor,
// the grid's own `source` when that source is a direct `State` binding; else
// NOTHING, and the caller draws no input and no handle. A Transform pipeline is
// not invertible and Static/Query rows are host data, so an affordance over
// them would be a gesture with no destination — the fake-affordance class the
// grid-behaviour charter refuses, and the reason this returns `undefined`
// rather than a no-op writer.
//
// Phase 1157 — and this host mints NO per-control slot attribute for the
// commit, deliberately. The charter walk refused a `data-*` write-back slot
// hint naming the state key (the reference tier's `docs/VOCABULARY.md`,
// Appendix A, Interaction / affordance cluster): the destination is already on
// the wire and resolved right here, the caller's `editCommit` closure reaches
// it in-process, and an attribute publishing a store ADDRESS would let a
// generic DOM wirer write the store past the gates a tree-originated write
// crosses. Every `data-*` token this renderer emits carries identity within the
// tree, never a store address. A host whose renderer emits inert HTML obtains
// this destination out of band from its own core, not from its own markup.

/** The structurally-minimal binding view `writeBackTo` reads. */
type WriteTarget = { readonly kind: string; readonly key?: string; readonly name?: string };

const gridWriteDestination = (
  editStateKey: string | undefined,
  source: Binding<readonly unknown[]>,
): WriteTarget | undefined => {
  if (editStateKey !== undefined) return { kind: 'State', key: editStateKey };
  return source.kind === 'State' ? (source as WriteTarget) : undefined;
};

const editDestination = (
  editable: boolean,
  editStateKey: string | undefined,
  source: Binding<readonly unknown[]>,
): WriteTarget | undefined => (editable ? gridWriteDestination(editStateKey, source) : undefined);

const reorderDestination = (
  reorderable: boolean,
  editStateKey: string | undefined,
  source: Binding<readonly unknown[]>,
): WriteTarget | undefined =>
  reorderable ? gridWriteDestination(editStateKey, source) : undefined;

/**
 * Move the row at `fromIndex` to `toIndex` (both absolute in the full set).
 * Out-of-range either side, or a no-move, returns the SAME array instance —
 * the caller writes the result back wholesale, so "invalid move writes nothing
 * new" and "invalid move is refused" are one behaviour with no partial state in
 * between. Parity-locked with F# `BindingResolver.moveRow`, which refuses
 * rather than clamping for the same reason.
 */
const moveRow = (
  fromIndex: number,
  toIndex: number,
  rows: readonly unknown[],
): readonly unknown[] => {
  const count = rows.length;
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    fromIndex >= count ||
    toIndex < 0 ||
    toIndex >= count
  ) {
    return rows;
  }
  const item = rows[fromIndex];
  const without = rows.filter((_, i) => i !== fromIndex);
  return [...without.slice(0, toIndex), item, ...without.slice(toIndex)];
};

/**
 * Set one field on one row, returning a NEW row object (Phase 663's
 * `updateRowField`). A row that is not an object is handed back untouched —
 * there is no field to write.
 */
const updateRowField = (row: unknown, field: string, value: unknown): unknown => {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
  return { ...(row as Record<string, unknown>), [field]: value };
};

const renderGridCell = <TMsg,>(
  ctx: RenderContext<TMsg>,
  commit: ((v: CellValue) => void) | undefined,
  col: ColumnErased<TMsg>,
  colIndex: number,
  rowLabel: string,
  row: unknown,
): ReactNode => {
  // Phase 425 — the closure wins; else the declarative `field` projects the row property; else empty.
  const value: CellValue =
    col.value !== undefined
      ? col.value(row)
      : col.field !== undefined
        ? projectRowFieldValue(row, col.field)
        : { kind: 'Empty' };
  const kind: CellKindErased<TMsg> = col.kind;
  switch (kind.kind) {
    case 'Text':
    case 'Numeric':
    case 'Date':
      // Phase 663 — a `commit` (threaded from `renderGrid` only for
      // field-projected Text/Numeric cells on an editable grid with a reachable
      // destination) turns the display cell into the same input shapes as the
      // `Editable` cell kind, committing the RAW value, never the formatted
      // rendering. Absent `commit`, the cell is the pre-663 span, unchanged.
      if (commit !== undefined) {
        if (kind.kind === 'Numeric' && value.kind === 'Numeric') {
          return (
            <input
              className="fuaran-grid-cell-editable"
              type="number"
              value={value.value}
              onChange={(e) => {
                // An empty / mid-edit number input parses NaN — never commit it
                // (a NaN cell would silently flatten every chart on the key).
                const n = Number(e.target.value);
                if (!Number.isNaN(n)) commit({ kind: 'Numeric', value: n });
              }}
            />
          );
        }
        if (kind.kind === 'Numeric') {
          // An Empty (or non-numeric) cell in a Numeric column: text input,
          // committed only when the entry parses numerically.
          return (
            <input
              className="fuaran-grid-cell-editable"
              type="text"
              value={renderCellValue({ kind: 'None' }, value)}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (e.target.value.trim() !== '' && !Number.isNaN(n))
                  commit({ kind: 'Numeric', value: n });
              }}
            />
          );
        }
        return (
          <input
            className="fuaran-grid-cell-editable"
            type="text"
            value={value.kind === 'Text' ? value.value : renderCellValue({ kind: 'None' }, value)}
            onChange={(e) => commit({ kind: 'Text', value: e.target.value })}
          />
        );
      }
      return <span>{renderCellValue(col.format, value, ctx.sources.locale ?? '')}</span>;
    case 'Editable': {
      const onEdit = kind.onEdit;
      if (value.kind === 'Numeric') {
        return (
          <input
            className="fuaran-grid-cell-editable"
            type="number"
            value={value.value}
            onChange={(e) =>
              runAction(ctx, onEdit(row, { kind: 'Numeric', value: Number(e.target.value) }))
            }
          />
        );
      }
      if (value.kind === 'Text') {
        return (
          <input
            className="fuaran-grid-cell-editable"
            type="text"
            value={value.value}
            onChange={(e) => runAction(ctx, onEdit(row, { kind: 'Text', value: e.target.value }))}
          />
        );
      }
      return <span>{renderCellValue(col.format, value, ctx.sources.locale ?? '')}</span>;
    }
    case 'Checkbox': {
      const onToggle = kind.onToggle;
      return (
        <input
          type="checkbox"
          aria-label={checkboxAccessibleName(col, colIndex, rowLabel)}
          checked={kind.get(row)}
          onChange={(e) => runAction(ctx, onToggle(row, e.target.checked))}
        />
      );
    }
    case 'Button': {
      const state = evalRowButton(
        row,
        () => renderText(ctx.sources, kind.label),
        kind.whenField,
        kind.whenEquals,
        kind.disabledField,
        kind.labelField,
      );
      if (!state.visible) return null;
      const onClick = kind.onClick;
      return (
        <button
          className="fuaran-grid-cell-button"
          disabled={state.disabled || undefined}
          onClick={(e) => {
            e.stopPropagation();
            if (!state.disabled && onClick !== undefined) runAction(ctx, onClick(row));
          }}
        >
          {state.label}
        </button>
      );
    }
    case 'ButtonGroup':
      return (
        <span className="fuaran-grid-cell-button-group">
          {kind.buttons.map((entry, i) => {
            const item = normalizeButtonGroupItem(entry);
            const state = evalRowButton(
              row,
              () => renderText(ctx.sources, item.label),
              item.whenField,
              item.whenEquals,
              item.disabledField,
              item.labelField,
            );
            if (!state.visible) return null;
            return (
              <button
                key={i}
                className="fuaran-grid-cell-button"
                disabled={state.disabled || undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!state.disabled && item.onClick !== undefined) {
                    runAction(ctx, item.onClick(row));
                  }
                }}
              >
                {state.label}
              </button>
            );
          })}
        </span>
      );
    case 'Link': {
      // Phase 1037 — the ambient destination policy, same as the `Link` node.
      // Worth stating that this call site is not an afterthought: the href here
      // comes from a ROW ACCESSOR over bound data, so a single decoded tree
      // emits one per row, and a grid pointed at attacker-influenced rows is
      // the highest-volume egress surface the renderer has.
      const [href, egressAttrs] = sanitizeUrlForEgress(
        ctx.egressPolicy,
        'hyperlink',
        kind.href(row),
      );
      return (
        <a className="fuaran-grid-cell-link" href={href} {...Object.fromEntries(egressAttrs)}>
          {renderText(ctx.sources, kind.label(row))}
        </a>
      );
    }
    case 'Pill':
      return (
        <span className={`fuaran-grid-cell-pill fuaran-pill-${toneVar(kind.tone(row))}`}>
          {renderText(ctx.sources, kind.label(row))}
        </span>
      );
    // Phase 750 — the declarative twin. Deliberately the SAME element, class vocabulary
    // and text as the hosted `Pill` arm above: the wire variant exists to make the tone
    // rule expressible, not to render differently.
    case 'TonedPill': {
      const [label, tone] = tonedPillOf(row, kind.field, kind.map, kind.defaultTone);
      return <span className={`fuaran-grid-cell-pill fuaran-pill-${toneVar(tone)}`}>{label}</span>;
    }
    case 'Progress': {
      const f = kind.fraction(row);
      const label = kind.label;
      return (
        <div className="fuaran-grid-cell-progress">
          <div className="fuaran-grid-cell-progress-fill" style={{ width: `${f * 100}%` }} />
          {label !== undefined ? <span>{renderText(ctx.sources, label(row))}</span> : null}
        </div>
      );
    }
    case 'Custom':
      return renderNode(
        ctx,
        kind.render((r: unknown) => r as JsonValue),
      );
  }
};

/**
 * A clicked chart point (Phase 3125, the reference host's Phase 933): the spec's
 * own `onPointClick` wins, and a decoded chart, which cannot carry one, publishes
 * the point's row as its selection — the grid's row-click rule.
 */
const chartPointSelected = <TMsg,>(
  ctx: RenderContext<TMsg>,
  nodeId: string,
  spec: ChartSpec<TMsg>,
  row: ChartRow,
): void => {
  if (spec.onPointClick !== undefined) runAction(ctx, spec.onPointClick(row));
  else if (ctx.runtime.setSelection) ctx.runtime.setSelection(nodeId, row as JsonValue);
  else if (ctx.runtime.warn)
    ctx.runtime.warn(`chart '${nodeId}' selection — no runtime.setSelection wired.`);
};

/**
 * A chart drawn in one view (Phase 3128): its markup, or, above the policy's mark
 * threshold, the same drawing on a canvas (Phase 3125).
 *
 * Either way a click names a mark and `pick` decides what it means. The markup's
 * marks are a raw string with no element of ours to hang a handler on, so the
 * click is read off the mark's own attribute.
 */
const ChartPicture = ({
  sources,
  drawing,
  threshold,
  detailsId,
  pick,
}: {
  readonly sources: BindingSources;
  readonly drawing: DrawingSpec;
  /** The marks above which it is painted; absent is never. */
  readonly threshold: number | undefined;
  readonly detailsId: string | undefined;
  readonly pick: (markId: string) => void;
}): ReactElement => {
  const canvas = useCanvasAvailability();
  const scene = useMemo(
    () =>
      threshold !== undefined && marksExceed(threshold, drawing)
        ? drawingScene(sources, drawing)
        : undefined,
    [threshold, drawing, sources],
  );
  const onCanvas = scene !== undefined && scene !== canvas.refused;
  const html = useMemo(() => {
    if (onCanvas) return '';
    const svg = drawingSvg(sources, drawing);
    return detailsId === undefined ? svg : withDetails(detailsId, svg);
  }, [onCanvas, sources, drawing, detailsId]);
  return onCanvas ? (
    <DrawingCanvas
      key="canvas"
      scene={scene}
      refuse={canvas.refuse}
      detailsId={detailsId}
      pick={pick}
    />
  ) : (
    <div
      key="svg"
      onClick={(e) => pickMark(e, pick)}
      dangerouslySetInnerHTML={{ __html: trustedHtml(html) }}
    />
  );
};

/** The mark a click on a drawing's markup landed on, if any. */
const pickMark = (e: MouseEvent, pick: (markId: string) => void): void => {
  const markId = (e.target as Element)
    .closest('[data-fuaran-mark]')
    ?.getAttribute('data-fuaran-mark');
  if (markId) pick(markId);
};

/**
 * A lowered chart's drawing and its data table (Phase 2804): the markup the server
 * tier emits (`chartTable.ts`), which is the answer to a string render and to the
 * first render over a served page. Once the page is live, a chart a reader has
 * something to read along or to mute is drawn inside the layer they explore it by
 * (Phase 3128), and one over the policy's threshold on a canvas (Phase 3125), each
 * beside the same table.
 */
const ChartDrawing = <TMsg,>({
  ctx,
  nodeId,
  spec,
  reading,
  view,
  steps,
  table,
  pick,
}: {
  readonly ctx: RenderContext<TMsg>;
  readonly nodeId: string;
  readonly spec: ChartSpec<TMsg>;
  readonly reading: ChartReading;
  /** The view state holds, which every host draws first. */
  readonly view: ChartView | undefined;
  readonly steps: ChartExplorationSteps | undefined;
  readonly table: ChartTable | null;
  readonly pick: (markId: string) => void;
}): ReactElement => {
  const { sources } = ctx;
  const { mounted } = useCanvasAvailability();
  const drawing = useMemo(() => reading.lower(undefined, view), [reading, view]);
  // Phase 3129 (D94) — the handles of a view, each named and in its axis's words.
  const handlesOf = (at?: ChartView): readonly ResolvedDrawingHandle[] => {
    const words = reading.readout?.(at)?.handleWords;
    return reading.lower(undefined, at).handles.map((handle) => ({
      handle,
      label: renderText(sources, handle.label),
      words: words && ((v) => words(Number(handle.id.slice(handle.id.lastIndexOf('-') + 1)), v)),
    }));
  };
  const threshold = mounted ? canvasThreshold(ctx.markSurface) : undefined;
  const whole = mounted && steps !== undefined ? reading.readout?.() : undefined;
  // Phase 3130 (D95) — the marks of a chart that stand on no axis; a module that predates
  // them publishes none.
  const marks = whole?.marks ?? [];
  const explored =
    whole !== undefined &&
    (marks.length > 0 ||
      whole.stops.length > 0 ||
      (whole.series.length > 1 && whole.legend.length > 0) ||
      reading.lower().handles.length > 0);
  const live = explored || (threshold !== undefined && marksExceed(threshold, drawing));
  const html = useMemo(() => {
    if (live) return '';
    const svg = drawingSvg(sources, drawing);
    return table !== null ? chartTableHostInnerHtml(sources, nodeId, svg, table) : svg;
  }, [live, sources, drawing, table, nodeId]);

  if (!live) {
    return (
      <div
        key="markup"
        {...(table !== null ? { className: CHART_TABLE_HOST_CLASS } : {})}
        onClick={(e) => pickMark(e, pick)}
        dangerouslySetInnerHTML={{ __html: trustedHtml(html) }}
      />
    );
  }
  const detailsId = table !== null ? chartTableId(nodeId) : undefined;
  const picture = (drawn: DrawingSpec): ReactElement => (
    <ChartPicture
      sources={sources}
      drawing={drawn}
      threshold={threshold}
      detailsId={detailsId}
      pick={pick}
    />
  );
  const named = (otherwise: string): string =>
    spec.title !== undefined ? renderText(sources, spec.title) : otherwise;
  let surface = picture(drawing);
  if (marks.length > 0 && steps !== undefined) {
    surface = (
      <ChartMarks
        steps={steps}
        name={named(steps.kindWords(spec))}
        width={drawing.viewBox.width}
        height={drawing.viewBox.height}
        marks={marks}
        picture={surface}
        pick={pick}
      />
    );
  } else if (explored && steps !== undefined) {
    // Read from and written to the two state slots the document names.
    const windowed = chartNoWindow(spec) === undefined;
    const brushKey = windowed ? spec.brushStateKey : undefined;
    const state = (key: string): unknown => readState(sources, key);
    surface = (
      <ChartExploration
        steps={steps}
        name={named(`Chart of ${whole.series.map((s) => s.name).join(', ')}`)}
        width={drawing.viewBox.width}
        height={drawing.viewBox.height}
        whole={whole}
        readout={(at) => reading.readout?.(at)}
        picture={(at) => picture(reading.lower(undefined, at))}
        window={view?.window}
        held={view?.held}
        handles={handlesOf}
        state={state}
        selection={brushKey === undefined ? undefined : steps.readWindow(state, spec, brushKey)}
        selectedValues={brushKey === undefined ? undefined : steps.readValueRange(state, brushKey)}
        viewportKey={windowed ? spec.viewportStateKey : undefined}
        brushKey={brushKey}
        navigator={spec.showNavigator === true}
        scope={ctx.runtime}
        write={(key, value) => writeBackTo(ctx, { kind: 'State', key }, value)}
        pick={pick}
      />
    );
  }
  return table === null ? (
    surface
  ) : (
    <div key="live" className={CHART_TABLE_HOST_CLASS}>
      {surface}
      <details
        className="fuaran-chart-table"
        id={detailsId}
        dangerouslySetInnerHTML={{ __html: trustedHtml(chartTableInnerHtml(sources, table)) }}
      />
    </div>
  );
};

const renderChart = <TMsg,>(
  ctx: RenderContext<TMsg>,
  nodeId: string,
  state: StateBehaviour<TMsg>,
  spec: ChartSpec<TMsg>,
): ReactNode => {
  // Phase 2209 — the schema rides the same evaluation, for the axis titles.
  const { resolution, fields } = resolveRowsWithFields(ctx.sources, spec.source);
  if (resolution.kind === 'NotResolved' && state.onLoading !== undefined) {
    return renderNode(ctx, state.onLoading);
  }
  if (resolution.kind === 'Errored' && state.onError !== undefined) {
    return renderNode(
      ctx,
      state.onError({
        kind: 'BindingResolution',
        message: resolution.message,
        correlationId: deterministicCorrelationId(nodeId),
      }),
    );
  }
  const rows = resolution.kind === 'Resolved' ? asArray<unknown>(resolution.value) : [];

  // Phase 534 tail — first-party lowering: a Bar/Line chart with resolved embedded rows
  // lowers to a canonical `Drawing` subtree via `@fuaran-ui/charts` and renders as real
  // inline SVG (the TS twin of the Python `render.py` `_chart` first-party path + a byte
  // sibling of the existing `Display.Drawing` arm). Anything unresolved / not-yet-lowered
  // falls through to the client-hydration placeholder below, and so does every chart when
  // the host registered no chart lowering (Phase 2434, `chartLowering.ts`).
  const charts = registeredCharts();
  if (charts !== null && charts.isLowered(spec.kind) && rows.length > 0 && rows.every(isChartRow)) {
    // Every declared semantic field crosses the bridge — see `chartLowerSpec.ts`,
    // which is the ONE place that decision is made (the server twin reads the
    // same helper) and which states the Literal-only `TextSource` rule.
    const lowerSpec = chartLowerSpecOf(spec, fields);
    const chartRows = rows as readonly ChartRow[];
    // Phase 3059 — the chart is read once (`readChart`): its drawing, its table
    // and its export file are all built from that one reading.
    const reading = readChart(charts, lowerSpec, chartRows);
    const steps = charts.chartExploration;
    // Phases 3128, 3129 — the picture, the table and the file are all of the view state
    // holds: its window, and the values under its handles' keys.
    const view = steps?.viewInState(spec, (key) => readState(ctx.sources, key));
    const drawing = (
      <ChartDrawing
        ctx={ctx}
        nodeId={nodeId}
        spec={spec}
        reading={reading}
        view={view}
        steps={steps}
        table={chartTableOfReading(ctx.chartTable, reading, view)}
        pick={(markId) => {
          const drawn = charts.heldInRows?.(lowerSpec, chartRows, view?.held ?? []) ?? chartRows;
          const row = charts.rowOfMarkId?.(lowerSpec, drawn, markId);
          if (row !== undefined) chartPointSelected(ctx, nodeId, spec, row);
        }}
      />
    );
    // Phase 3059 — a declared `exportable`, under a policy that honours it, sits
    // beside its export control, the reference client's: the file is the plotted
    // values in drawing order, written when the reader asks. A chart with no data
    // table (the caps refuse it, or it has no rows), or a charts module without
    // the table model, offers no control.
    const { sortedRows } = reading;
    if (
      !exportOffered(ctx.readerExport, spec.exportable) ||
      reading.tableModel === undefined ||
      sortedRows === undefined
    )
      return drawing;
    const model = reading.tableModel(view);
    if (model === null) return drawing;
    return withExportControl(
      ctx,
      nodeId,
      exportLabel(false, model.rowCount),
      () => chartRecords(lowerSpec, model, sortedRows(view)) ?? [model.columns, []],
      drawing,
    );
  }

  const rowCount = rows.length;
  return (
    <div
      className="fuaran-chart fuaran-chart-ssr-placeholder"
      data-fuaran-ssr-placeholder="Chart"
      data-fuaran-row-count={rowCount}
    >
      {spec.title !== undefined && (
        <div className="fuaran-chart-title">{renderText(ctx.sources, spec.title)}</div>
      )}
      <div className="fuaran-chart-placeholder">
        {`[Chart: ${rowCount} rows — hydrates client-side]`}
      </div>
    </div>
  );
};

// Phase 2473 — one static cell under the grid's declared columns, read by POSITION
// (`columns[j]` describes every row's cell `j`; parity-locked with the SSR twin and F#
// `ElementPlan.VisPlan.staticGrid`). A `TonedPill` column draws the cell as the toned pill:
// the cell's OWN text, toned by the map entry for the row's value at the pill's `field`,
// where a static row reads as each declared column's `field` mapped to its cell's text.
const staticCell = <TMsg,>(
  columns: readonly ColumnErased<TMsg>[],
  texts: readonly string[],
  j: number,
): ReactNode => {
  const text = texts[j] ?? '';
  const kind = columns[j]?.kind;
  if (kind?.kind !== 'TonedPill') return text;
  const [, tone] = tonedPillOf(
    staticRowRecord(columns, texts),
    kind.field,
    kind.map,
    kind.defaultTone,
  );
  return <span className={`fuaran-grid-cell-pill fuaran-pill-${toneVar(tone)}`}>{text}</span>;
};

const renderTable = <TMsg,>(
  ctx: RenderContext<TMsg>,
  spec: TableSpec<TMsg>,
  printBreak = '',
  columns: readonly ColumnErased<TMsg>[] = [],
  // Phase 2474 — the grid's id and row key. A SELECTABLE table (its `rowKeyField`
  // is a declared column) publishes a clicked row's record under its id (the
  // Phase 427 default on the static leg) and marks the row its selection names;
  // parity-locked with F# `ElementPlan.VisPlan.staticGrid`.
  nodeId: string | undefined = undefined,
  rowKeyField: string | undefined = undefined,
  // Phase 3059 — an exportable static grid sits beside its export control. A
  // static grid holds its rows in the tree, so the scope is never a page, and the
  // file is the resolved cell TEXT, exactly what the table shows.
  exportable = false,
): ReactElement => {
  const keyAt = nodeId === undefined ? undefined : staticKeyColumn(columns, rowKeyField);
  const selectedRaw =
    keyAt !== undefined && nodeId !== undefined
      ? ownValue(ctx.sources.selections, nodeId)
      : undefined;
  const rawKey =
    selectedRaw !== undefined && rowKeyField !== undefined
      ? projectRowFieldString(selectedRaw, rowKeyField)
      : undefined;
  const selectedKey = rawKey === '' ? undefined : rawKey;
  const select = (texts: readonly string[]): void => {
    if (nodeId === undefined) return;
    const row = staticRowRecord(columns, texts);
    if (ctx.runtime.setSelection) ctx.runtime.setSelection(nodeId, row as JsonValue);
    else if (ctx.runtime.warn)
      ctx.runtime.warn(`grid '${nodeId}' selection — no runtime.setSelection wired.`);
  };
  const citedAt = new Map((spec.citations ?? []).map((c) => [`${c.row}:${c.column}`, c]));
  const table = (
    <table
      className={`fuaran-table${printBreak}`}
      // Phase 801 — the declared sort intent as data attributes, so a progressive-enhancement
      // script honours it without re-parsing the wire. Emitted ONLY when declared, so an
      // undeclared table's DOM is unchanged and SSR hydration still finds what it expects.
      {...(spec.sortable !== undefined
        ? { 'data-fuaran-sortable': spec.sortable ? 'true' : 'false' }
        : {})}
      {...(spec.defaultSort !== undefined
        ? {
            'data-fuaran-sort-column': String(spec.defaultSort.column),
            'data-fuaran-sort-direction': spec.defaultSort.direction,
          }
        : {})}
    >
      <thead>
        <tr>
          {spec.headers.map((h, i) => (
            <th key={i} className="fuaran-table-header">
              {renderText(ctx.sources, h)}
            </th>
          ))}
          {spec.rowAction !== undefined ? (
            <th key={spec.headers.length} className="fuaran-table-header" />
          ) : null}
        </tr>
      </thead>
      <tbody>
        {spec.rows.map((row, ri) => {
          const onRowClick = spec.onRowClick;
          const texts = row.map((cell) => renderText(ctx.sources, cell));
          const selected =
            keyAt !== undefined && selectedKey !== undefined && texts[keyAt] === selectedKey;
          const rowAction = spec.rowAction?.[ri];
          return (
            <tr
              key={ri}
              className={
                selected ? 'fuaran-table-row fuaran-grid-row-selected' : 'fuaran-table-row'
              }
              {...(selected ? { 'aria-selected': 'true' as const } : {})}
              {...(onRowClick !== undefined
                ? { onClick: () => runAction(ctx, onRowClick(ri)) }
                : keyAt !== undefined
                  ? { onClick: () => select(texts) }
                  : {})}
            >
              {texts.map((_, ci) => {
                // Phase 2592 — the reference on the cell, a label as its first child.
                const citation = citedAt.get(`${ri}:${ci}`);
                const label =
                  citation?.label === undefined ? '' : renderText(ctx.sources, citation.label);
                return (
                  <td
                    key={ci}
                    className="fuaran-table-cell"
                    {...(citation !== undefined ? { 'data-fact': citation.reference } : {})}
                  >
                    {label !== '' ? (
                      <span className="fuaran-cited-label">{`${label} `}</span>
                    ) : null}
                    {staticCell(columns, texts, ci)}
                  </td>
                );
              })}
              {rowAction !== undefined ? (
                <td key={texts.length} className="fuaran-table-cell">
                  <button
                    className="fuaran-grid-cell-button"
                    type="button"
                    {...(rowAction.action.kind === 'CommitLocal'
                      ? { 'data-fuaran-commit': rowAction.action.nodeId }
                      : {})}
                    onClick={(e) => {
                      e.stopPropagation();
                      runAction(ctx, rowAction.action);
                    }}
                  >
                    {renderText(ctx.sources, rowAction.label)}
                  </button>
                </td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  if (!exportable || nodeId === undefined) return table;
  return withExportControl(
    ctx,
    nodeId,
    exportLabel(false, spec.rows.length),
    () => [
      spec.headers.map((h) => renderText(ctx.sources, h)),
      spec.rows.map((row) => row.map((cell) => renderText(ctx.sources, cell))),
    ],
    table,
  );
};

// ─── The export control (Phase 3059 — the reference client's Phase 1125) ─────
//
// RENDERER-OWNED: the control that serialises the rows and the node that holds
// them are the same node, so a decorative export button is not authorable. The
// file is a THUNK, written inside the gesture rather than on every render, and
// the gate (`canDispatch`, descriptor `Export`) is consulted at ACTIVATION: a
// control refused at render would tell the reader nothing. The markup is the
// reference client's (`ElementPlan.VisPlan.exportButton` in a
// `fuaran-grid-exportable` wrapper), and the file is `readerExport.ts`'s, the
// server tier's no-script link carries the same bytes.

/** Hand the reader a file: an anchor carrying `download`, attached, clicked and
 * removed in one turn, as the reference client hands one over. */
const deliverDownload = (url: string, suggestedName: string): void => {
  const anchor = document.createElement('a');
  anchor.setAttribute('href', url);
  anchor.setAttribute('download', suggestedName);
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
};

const withExportControl = <TMsg,>(
  ctx: RenderContext<TMsg>,
  nodeId: string,
  label: string,
  project: () => ExportRecords,
  inner: ReactNode,
): ReactElement => (
  <div className="fuaran-grid-exportable">
    {inner}
    <button
      className="fuaran-grid-export"
      type="button"
      aria-label={label}
      title={label}
      onClick={() =>
        applyDispatchGate(ctx, { kind: 'Export', nodeId }, () => {
          const [headers, rows] = project();
          deliverDownload(csvDataUrl(csvDocument(headers, rows)), exportFilename(nodeId));
        })
      }
    >
      Export CSV
    </button>
  </div>
);

const renderMap = <TMsg,>(
  ctx: RenderContext<TMsg>,
  nodeId: string,
  state: StateBehaviour<TMsg>,
  spec: MapSpec<TMsg>,
): ReactNode => {
  const resolution = resolveHeld(ctx.sources, spec.source);
  if (resolution.kind === 'NotResolved' && state.onLoading !== undefined) {
    return renderNode(ctx, state.onLoading);
  }
  if (resolution.kind === 'Errored' && state.onError !== undefined) {
    return renderNode(
      ctx,
      state.onError({
        kind: 'BindingResolution',
        message: resolution.message,
        correlationId: deterministicCorrelationId(nodeId),
      }),
    );
  }
  const markers =
    resolution.kind === 'Resolved'
      ? asArray<import('@fuaran-ui/schema').MapMarker>(resolution.value)
      : [];
  const onMarkerClick = spec.onMarkerClick;
  return (
    <div
      className="fuaran-map fuaran-map-ssr-placeholder"
      data-fuaran-ssr-placeholder="Map"
      data-fuaran-marker-count={markers.length}
    >
      {`[Map: ${markers.length} markers — hydrates client-side]`}
      {markers.length > 0 && (
        <ul className="fuaran-map-marker-list">
          {markers.map((marker, i) => (
            <li
              key={i}
              className="fuaran-map-marker"
              {...(onMarkerClick !== undefined
                ? { onClick: () => runAction(ctx, onMarkerClick(marker)) }
                : {})}
            >
              {`${renderText(ctx.sources, marker.label)} @ (${marker.latitude.toFixed(4)}, ${marker.longitude.toFixed(4)})`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
