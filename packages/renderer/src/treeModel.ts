// ============================================================================
//  @fuaran-ui/renderer/treeModel — React-free tree, fragment, unwired-action,
//  grid sort / page / window / pill, and shared pure rendering-model helpers.
//
//  Phase 2045 — one React-free subpath shared by the React client renderer and
//  the pure-string server renderer (`@fuaran-ui/renderer-server`), so neither
//  copies the other's helpers and the server never imports the React root barrel.
// ============================================================================

import {
  ChildReach,
  children,
  columnOfCells,
  decimalCompare,
  evalErrorString,
  evalPipeline,
  mapChildren,
} from '@fuaran-ui/ops';
import type {
  Action,
  Binding,
  CellValue,
  ColumnErased,
  DefaultSort,
  FragmentId,
  GridSpec,
  Node,
  NodeId,
  SortDirection,
  ToneVariant,
  Transform,
} from '@fuaran-ui/schema';

import {
  type BindingSources,
  dataFieldOf,
  readState,
  renderCellValue,
  renderText,
  resolveScalarFloat,
} from './bindings.js';
import { projectRowFieldString, projectRowFieldValue } from './rowCells.js';

// ─── Unwired-action detection (UX hint only) ─────────────────────────────────

/** True when any branch of an action reaches a substrate-routed kind. */
export const containsUnwiredAction = <TMsg>(action: Action<TMsg>): boolean => {
  switch (action.kind) {
    case 'Dispatch':
    case 'CommitLocal':
    case 'WriteToClipboard':
    // Phase 1124 — `Print` asks the reader's own platform to print the rendered
    // document. It routes through no runtime substrate, so it is not the
    // unwired shape this hint exists to warn about.
    case 'Print':
    // Phase 1537 — `window.confirm()` and `.focus()` are the browser's own, so
    // neither routes through a runtime substrate a host could fail to wire.
    case 'Focus':
    case 'ReadFileBody':
      return false;
    // A `Confirm` is "unwired" exactly when its own CONTINUATIONS are: the
    // dialogue always works, so what the reader would be asking for is whatever
    // the yes branch would do. `onCancel` counts too — a cancel branch that
    // reaches no substrate is as inert as a confirm one.
    case 'Confirm':
      return (
        containsUnwiredAction(action.onConfirm) ||
        (action.onCancel !== undefined && containsUnwiredAction(action.onCancel))
      );
    case 'Chain':
      return action.actions.some(containsUnwiredAction);
    // Phase 2107 — control flow runs on the bounded program loop only, and this
    // interpreter is not it (Phase 2105 moves this renderer onto that loop): a
    // gesture carrying either arm is refused whole, so it reaches no substrate.
    case 'Choose':
    case 'Require':
      return true;
    case 'Call':
    case 'Notify':
    case 'Navigate':
    case 'SetState':
    case 'AiTool':
    case 'Invoke':
      return true;
  }
};

// ─── Fragment collection + namespacing (Phase 61) ────────────────────────────

// Both walks fold over the shared child enumeration at `ChildReach.lookup`: the
// kind-held positions plus `state.onLoading` / `state.onEmpty`, which render in
// place of their node and so can declare, reference and render fragments too.

/** One-shot pre-render walk collecting every reachable FragmentDecl body. */
export const collectFragments = <TMsg>(
  acc: Map<string, Node<TMsg>>,
  node: Node<TMsg>,
): Map<string, Node<TMsg>> => {
  if (node.kind.kind === 'FragmentDecl') acc.set(node.kind.spec.name, node.kind.spec.body);
  for (const child of children(node, ChildReach.lookup)) collectFragments(acc, child);
  return acc;
};

/** Rewrite every interior NodeId of a fragment body by prepending `prefix`. */
export const namespaceNode = <TMsg>(prefix: string, node: Node<TMsg>): Node<TMsg> => ({
  ...mapChildren(node, ChildReach.lookup, (c) => namespaceNode(prefix, c)),
  id: (prefix + node.id) as NodeId,
});

/** The FragmentId-keyed string for a fragment name (the brand is structurally a string). */
export const fragmentKey = (name: FragmentId): string => name;

// ─── Data-bound grid sort (Phase 818 / Phase 861) ────────────────────────────
//
// Parity-locked with F# `BindingResolver.readSortDescriptor` / `readSortSlot` /
// `effectiveSortDescriptor` / `GridModel.sortByDescriptorOn`: the descriptor is
// validated rather than trusted (a malformed descriptor reads as "no sort" so
// the authored order stands); empty cells sort LAST in both directions
// (unmeasured is not zero); ties keep their authored relative order
// (Array.prototype.sort is stable); string comparison is ordinal over the
// lower-cased forms.

export const readSortDescriptor = (
  sources: BindingSources,
  key: string,
): readonly [number, SortDirection] | undefined => {
  const raw = readState(sources, key);
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const col = rec['column'];
  const dir = rec['direction'];
  if (typeof col !== 'number' || !Number.isInteger(col) || col < 0) return undefined;
  if (dir !== 'asc' && dir !== 'desc') return undefined;
  return [col, dir];
};

// Phase 861 — the three-way slot. `readSortDescriptor` collapses "nothing
// written" and "written but not a sort" into undefined, which was right while
// the only alternative to a sort was the authored order; it stops being right
// once a grid can declare an initial order. Parity-locked with F#
// `BindingResolver.readSortSlot` / `effectiveSortDescriptor`.
export type SortSlot =
  | { readonly kind: 'NotSorted' }
  | { readonly kind: 'SortedBy'; readonly column: number; readonly direction: SortDirection }
  | { readonly kind: 'Cleared' };

export const readSortSlot = (sources: BindingSources, key: string): SortSlot => {
  if (readState(sources, key) === undefined) return { kind: 'NotSorted' };
  const d = readSortDescriptor(sources, key);
  return d === undefined
    ? { kind: 'Cleared' }
    : { kind: 'SortedBy', column: d[0], direction: d[1] };
};

export const effectiveSortDescriptor = (
  sortStateKey: string | undefined,
  defaultSort: DefaultSort | undefined,
  sources: BindingSources,
): readonly [number, SortDirection] | undefined => {
  const declared: readonly [number, SortDirection] | undefined =
    defaultSort !== undefined ? [defaultSort.column, defaultSort.direction] : undefined;
  if (sortStateKey === undefined) return declared;
  const slot = readSortSlot(sources, sortStateKey);
  switch (slot.kind) {
    case 'NotSorted':
      return declared;
    case 'SortedBy':
      return [slot.column, slot.direction];
    case 'Cleared':
      return undefined;
  }
};

// ─── Data-bound grid pagination (Phase 862 — `pageStateKey` / `pageSize`) ────
//
// Parity-locked with F# `BindingResolver.readPageDescriptor` / `clampPage` /
// `sliceRowsToPage` / `pageCountOf` / `sourceHostPagesOn`. Same discipline as
// the sort helpers above: validated rather than trusted, and one definition per
// rule so the two hosts cannot disagree about which rows are on page 3.
//
// Who slices is decided by the SOURCE shape, never by a second declaration: a
// `Query` whose `dependsOn` names the page key already returns the page.

export const readPageDescriptor = (sources: BindingSources, key: string): number => {
  const raw = readState(sources, key);
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return 1;
  const page = (raw as Record<string, unknown>)['page'];
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) return 1;
  return page;
};

export const sourceHostPagesOn = (source: Binding<readonly unknown[]>, pageKey: string): boolean =>
  source.kind === 'Query' && (source.dependsOn ?? []).includes(pageKey);

export const pageCountOf = (pageSize: number, rowCount: number): number =>
  pageSize <= 0 ? 1 : Math.max(1, Math.ceil(rowCount / pageSize));

export const clampPage = (pageSize: number, page: number, rowCount: number): number =>
  Math.min(Math.max(1, page), pageCountOf(pageSize, rowCount));

export const sliceRowsToPage = (
  pageSize: number,
  page: number,
  rows: readonly unknown[],
): readonly unknown[] => {
  if (pageSize <= 0) return rows;
  const clamped = clampPage(pageSize, page, rows.length);
  const start = (clamped - 1) * pageSize;
  return rows.slice(start, start + pageSize);
};

// ─── The row window (Phase 1892 — `windowStateKey` / `rowTotal`) ────────────
//
// Parity-locked with F# `BindingResolver.windowOfJVal` / `readWindowDescriptor`
// / `sourceHostWindowsOn` / `resolveRowTotal` / `presentWindow` /
// `declaredPageCount` / `gridHostWindows` / `gridPage` / `gridWindow` /
// `windowRowCount` / `windowRowIndex`.

/** A usable window descriptor: the 0-based offset of the first row, and how many rows. */
export interface RowWindow {
  readonly offset: number;
  readonly count: number;
}

/**
 * What a grid presents once the window is applied: the rows, the index of the
 * first of them in the range the window moves over, that range's size where it
 * is known, and whether a window is in effect at all.
 */
export interface PresentedWindow<T> {
  readonly rows: readonly T[];
  readonly offset: number;
  readonly total: number | undefined;
  readonly windowed: boolean;
}

/** A JSON integer — `2.0` parses to `2`, so a number with no fractional part. */
const integerOf = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) ? value : undefined;

/**
 * Validate a RAW window descriptor: usable only as an object whose `offset` is
 * an integer >= 0 and whose `count` an integer >= 1. Every other shape is NO
 * window — the honest default, so no malformed value can hide a row.
 */
export const windowOfValue = (raw: unknown): RowWindow | undefined => {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const offset = integerOf(rec['offset']);
  const count = integerOf(rec['count']);
  if (offset === undefined || count === undefined || offset < 0 || count < 1) return undefined;
  return { offset, count };
};

/** Read the window descriptor carried at `key` in the State store. */
export const readWindowDescriptor = (sources: BindingSources, key: string): RowWindow | undefined =>
  windowOfValue(readState(sources, key));

/** Does this source window HOST-side? The page rule's test, on the window key. */
export const sourceHostWindowsOn = (
  source: Binding<readonly unknown[]>,
  windowKey: string,
): boolean => sourceHostPagesOn(source, windowKey);

/** A RAW resolved row total: an integer >= 0, or undefined — unknown, never guessed. */
export const rowTotalOfValue = (raw: unknown): number | undefined => {
  const n = integerOf(raw);
  return n !== undefined && n >= 0 ? n : undefined;
};

/**
 * Resolve a declared `rowTotal` binding to an integer >= 0, or undefined. A
 * `Transform` / `Expr` total resolves through the scalar-slot path; every other
 * binding resolves as the renderer resolves it anywhere, and the value is then
 * validated rather than trusted — a fractional or negative total is no total.
 */
export const resolveRowTotal = (
  sources: BindingSources,
  rowTotal: Binding<number> | undefined,
): number | undefined => {
  if (rowTotal === undefined) return undefined;
  const r = resolveScalarFloat(sources, rowTotal);
  return r.kind === 'Resolved' ? rowTotalOfValue(r.value) : undefined;
};

/**
 * The window a grid presents over `range` — the rows it holds after sort and
 * page. A host-windowed grid slices nothing: `range` IS the host's window, its
 * position is the descriptor's offset (0 where there is none yet) and its total
 * the declared one. Otherwise the offset CLAMPS to
 * `min(offset, max(0, n - count))`, so a window past the end presents the last
 * full window, and the total is the range's own row count.
 */
export const presentWindow = <T>(
  hostWindows: boolean,
  declaredTotal: number | undefined,
  window: RowWindow | undefined,
  range: readonly T[],
): PresentedWindow<T> => {
  if (hostWindows)
    return { rows: range, offset: window?.offset ?? 0, total: declaredTotal, windowed: true };
  const n = range.length;
  if (window === undefined) return { rows: range, offset: 0, total: n, windowed: false };
  const offset = Math.min(window.offset, Math.max(0, n - window.count));
  return { rows: range.slice(offset, offset + window.count), offset, total: n, windowed: true };
};

/** The page count a HOST-paged grid can state once its total is declared. */
export const declaredPageCount = (
  pageSize: number,
  declaredTotal: number | undefined,
): number | undefined =>
  declaredTotal === undefined ? undefined : pageCountOf(pageSize, declaredTotal);

/** Does this grid's HOST return the window? Then the grid slices neither a page nor a window. */
export const gridHostWindows = <TMsg>(spec: GridSpec<TMsg>): boolean =>
  spec.windowStateKey !== undefined && sourceHostWindowsOn(spec.source, spec.windowStateKey);

/** The page a paged grid shows, and the last page it can name (undefined: previous/next only). */
export interface GridPage {
  readonly key: string;
  readonly size: number;
  readonly page: number;
  readonly hostPages: boolean;
  readonly lastPage: number | undefined;
}

/**
 * The page rule plus the declared total. A client-paged grid counts its own
 * rows; a HOST-paged grid clamps and states a page count only when the document
 * declares `rowTotal`, and otherwise keeps to previous/next. Undefined for a
 * grid that does not page.
 */
export const gridPage = <TMsg>(
  sources: BindingSources,
  spec: GridSpec<TMsg>,
  rowCount: number,
): GridPage | undefined => {
  if (spec.pageStateKey === undefined || spec.pageSize === undefined || spec.pageSize <= 0)
    return undefined;
  const key = spec.pageStateKey;
  const size = spec.pageSize;
  const hostPages = sourceHostPagesOn(spec.source, key);
  const requested = readPageDescriptor(sources, key);
  const lastPage = hostPages
    ? declaredPageCount(size, resolveRowTotal(sources, spec.rowTotal))
    : pageCountOf(size, rowCount);
  const page =
    lastPage !== undefined ? Math.min(Math.max(1, requested), lastPage) : Math.max(1, requested);
  return { key, size, page, hostPages, lastPage };
};

/**
 * The window a grid presents over `range`, or undefined for a grid naming no
 * window key. The declared total is read only where the host windows.
 */
export const gridWindow = <TMsg, T>(
  sources: BindingSources,
  spec: GridSpec<TMsg>,
  range: readonly T[],
): PresentedWindow<T> | undefined => {
  if (spec.windowStateKey === undefined) return undefined;
  const hostWindows = sourceHostWindowsOn(spec.source, spec.windowStateKey);
  const declared = hostWindows ? resolveRowTotal(sources, spec.rowTotal) : undefined;
  return presentWindow(
    hostWindows,
    declared,
    readWindowDescriptor(sources, spec.windowStateKey),
    range,
  );
};

/**
 * The table's `aria-rowcount` where a window is in effect: the total plus the
 * header row, or -1 where the total is unknown. Undefined otherwise, so an
 * unwindowed grid's markup is unchanged.
 */
export const windowRowCount = <T>(window: PresentedWindow<T> | undefined): number | undefined =>
  window === undefined || !window.windowed
    ? undefined
    : window.total !== undefined
      ? window.total + 1
      : -1;

/** A presented row's `aria-rowindex` (0-based index in the range plus 2), or undefined. */
export const windowRowIndex = <T>(
  window: PresentedWindow<T> | undefined,
  rowIndex: number,
): number | undefined =>
  window === undefined || !window.windowed ? undefined : window.offset + rowIndex + 2;

// ─── Cell comparison, row sorting, source-order edits, and toned pills ───────

// A decimal ranks beside the numbers, after them: a column is one type in practice, and ordering
// the two populations against each other would need a number, which is the one thing a decimal's
// order must never go through (Phase 2006; parity with the reference host).
export const cellSortRank = (v: CellValue): number => {
  switch (v.kind) {
    case 'Numeric':
      return 0;
    case 'Decimal':
      return 1;
    case 'Bool':
      return 2;
    case 'Date':
      return 3;
    case 'Text':
      return 4;
    case 'Empty':
      return 5;
  }
};

// Phase 3279 — the pipeline a text column's order is read from: `lower` derived, and the place of
// each row in the order of it, equal texts sharing one.
const TEXT_RANKS: readonly Transform[] = [
  {
    kind: 'derive',
    name: 'lower',
    expr: { kind: 'apply', fn: 'lower', args: [{ kind: 'col', name: 'text' }] },
  },
  {
    kind: 'window',
    spec: {
      partitionBy: [],
      orderBy: [{ col: 'lower', dir: 'asc' }],
      fn: 'rank',
      of: 'lower',
      as: 'rank',
    },
  },
];

/**
 * The place of each text in the order of their lower-cased values, equal ones sharing a place. The
 * evaluator lowers and orders them, so a pipeline that derives `lower` and sorts by it gives the
 * grid's order, on a server and in a browser alike. It refuses no column whose cells are all text,
 * so a refusal is a defect in the pipeline above and throws.
 */
const textRanks = (texts: readonly string[]): Int32Array => {
  const column = columnOfCells(
    'text',
    'string',
    texts.map((value) => ({ kind: 'Str', value })),
  );
  if (!column.ok) throw new Error(`the grid's text column was refused: ${column.error}`);
  const ranked = evalPipeline(TEXT_RANKS, {
    schema: [{ name: 'text', type: 'string' }],
    columns: [column.value],
  });
  if (!ranked.ok)
    throw new Error(`the grid's order of text was refused: ${evalErrorString(ranked.error)}`);
  const ranks = ranked.value.columns.at(-1)?.data;
  if (ranks?.kind !== 'Ints') throw new Error("the grid's order of text is not a column of ints");
  return ranks.values;
};

export const compareCells = (a: CellValue, b: CellValue): number => {
  if (a.kind === 'Numeric' && b.kind === 'Numeric')
    return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
  // Phase 2006 — exact numeric order over the canonical text: never lexical ('10' after '9'),
  // never via a number. A text outside the decimal grammar orders by code unit rather than throwing.
  if (a.kind === 'Decimal' && b.kind === 'Decimal')
    return decimalCompare(a.value, b.value) ?? (a.value < b.value ? -1 : a.value > b.value ? 1 : 0);
  if (a.kind === 'Bool' && b.kind === 'Bool') return Number(a.value) - Number(b.value);
  if (a.kind === 'Date' && b.kind === 'Date') return a.value.getTime() - b.value.getTime();
  if (a.kind === 'Text' && b.kind === 'Text') {
    const [x, y] = textRanks([a.value, b.value]);
    return x! - y!;
  }
  return cellSortRank(a) - cellSortRank(b);
};

// The one sort, generic over what carries the row, so the plain view and the
// indexed view (Phase 2900) are the same ordering rather than two that agree.
// Parity-locked with F# `GridModel.sortByDescriptorOn`.
const sortByDescriptorOn = <TMsg, T>(
  rowOf: (item: T) => unknown,
  columns: readonly ColumnErased<TMsg>[],
  descriptor: readonly [number, SortDirection] | undefined,
  items: readonly T[],
): readonly T[] => {
  if (descriptor === undefined) return items;
  const [colIndex, direction] = descriptor;
  const col = columns[colIndex];
  // Phase 1909 — an action column sorts nothing, whatever field it declares.
  const field = col === undefined ? undefined : dataFieldOf(col);
  if (field === undefined) return items;
  const cells = items.map((x) => projectRowFieldValue(rowOf(x), field));
  // Phase 3279 — text is ranked once for the whole sort, never a pair at a time.
  const texts = cells.filter((c) => c.kind === 'Text');
  const ranks = texts.length > 0 ? textRanks(texts.map((c) => c.value)) : undefined;
  let at = 0;
  const keyed = items.map((x, i) => {
    const cell = cells[i]!;
    return [cell, cell.kind === 'Text' ? ranks![at++]! : 0, x] as const;
  });
  keyed.sort(([ka, ra], [kb, rb]) => {
    if (ka.kind === 'Empty' && kb.kind === 'Empty') return 0;
    if (ka.kind === 'Empty') return 1;
    if (kb.kind === 'Empty') return -1;
    const c = ka.kind === 'Text' && kb.kind === 'Text' ? ra - rb : compareCells(ka, kb);
    return direction === 'asc' ? c : -c;
  });
  return keyed.map(([, , x]) => x);
};

export const sortRowsByDescriptor = <TMsg>(
  columns: readonly ColumnErased<TMsg>[],
  descriptor: readonly [number, SortDirection] | undefined,
  rows: readonly unknown[],
): readonly unknown[] => sortByDescriptorOn((r: unknown) => r, columns, descriptor, rows);

/**
 * Phase 2900 — the sort as a VIEW: the rows in the order the descriptor
 * displays them, each beside its index in `rows`, the order the source holds
 * them in. It is the same sort `sortRowsByDescriptor` performs, so the display
 * order and the index that addresses a displayed row in the source cannot
 * disagree. Parity-locked with F# `GridModel.sortIndexedByDescriptor`.
 */
export const sortIndexedByDescriptor = <TMsg>(
  columns: readonly ColumnErased<TMsg>[],
  descriptor: readonly [number, SortDirection] | undefined,
  rows: readonly unknown[],
): readonly (readonly [number, unknown])[] =>
  sortByDescriptorOn(
    ([, r]: readonly [number, unknown]) => r,
    columns,
    descriptor,
    rows.map((r, i) => [i, r] as const),
  );

/**
 * Phase 2900 — a cell edit's whole-rows write, in SOURCE order: the row at
 * `sourceRow` is replaced by `update(row)` and every other row, and the order
 * the source holds them in, is written back as it was. A sort is a view, so an
 * edit made under one changes the cell and nothing else, and the rows written
 * and a `GridEdit` record addressing the same source index describe the same
 * row. Parity-locked with F# `GridModel.editRowsInSourceOrder`.
 */
export const editRowsInSourceOrder = (
  sourceRow: number | undefined,
  update: (row: unknown) => unknown,
  sourceRows: readonly unknown[],
): unknown[] => sourceRows.map((row, i) => (i === sourceRow ? update(row) : row));

// Phase 750 — lower a `TonedPill` for one row: the named field's text IS the pill's
// label, and its tone is the map's entry for that text, or `defaultTone` for a value the
// map does not mention. One helper because both this renderer and the SSR twin need it
// (parity-locked with F# `BindingResolver.tonedPillOf`) — a per-surface lookup-with-
// fallback is exactly how two hosts come to disagree about an unmapped value.
export const tonedPillOf = (
  row: unknown,
  field: string,
  map: Readonly<Record<string, ToneVariant>>,
  defaultTone: ToneVariant,
): readonly [string, ToneVariant] => {
  const label = projectRowFieldString(row, field);
  return [label, map[label] ?? defaultTone];
};

// ─── DataGrid hierarchical treegrid flattening (Phase 3340, D117) ────────────
//
// Parity-locked with F# `GridModel.flattenTreeRowsOn` / `flattenTreeRows` /
// `nextTreeGridExpandedValue` and `BindingResolver.readTreeGridExpandedOverride`.

export interface TreeGridRow<T> {
  readonly row: T;
  readonly key: string;
  readonly level: number;
  readonly hasChildren: boolean;
  readonly isExpanded: boolean;
  readonly allParentKeys: readonly string[];
}

const usableTreeKey = (k: string): boolean => k !== '' && k !== '<closure>';

/**
 * Read the explicit open-parent-keys override for `GridSpec.expandedStateKey`:
 * returns `ReadonlySet<string>` when `key` is declared AND present in
 * `sources.state` (even when `[]` or non-array, which yields the empty set),
 * or `undefined` when `key` is absent or unset in `sources.state` (the
 * deterministic static-expanded SSR floor).
 */
export const readTreeGridExpandedOverride = (
  sources: BindingSources,
  key: string | undefined,
): ReadonlySet<string> | undefined => {
  if (key === undefined) return undefined;
  const raw = readState(sources, key);
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return new Set<string>();
  return new Set(raw.filter((v): v is string => typeof v === 'string' && v !== ''));
};

/**
 * Flatten `orderedRows` into visible pre-order `TreeGridRow<T>` entries with
 * cycle-safe 1-based `level`, `hasChildren`, and `isExpanded`.
 */
export const flattenTreeRowsOn = <T>(
  rowKeyOf: (item: T) => string,
  parentKeyOf: (item: T) => string,
  expandedOverride: ReadonlySet<string> | undefined,
  orderedRows: readonly T[],
): readonly TreeGridRow<T>[] => {
  const n = orderedRows.length;
  if (n === 0) return [];

  const keys = new Array<string>(n);
  const parentKeys = new Array<string>(n);
  const keyToFirstIndex = new Map<string, number>();

  for (let i = 0; i < n; i++) {
    const item = orderedRows[i]!;
    const k = rowKeyOf(item);
    const p = parentKeyOf(item);
    keys[i] = k;
    parentKeys[i] = p;
    if (usableTreeKey(k) && !keyToFirstIndex.has(k)) {
      keyToFirstIndex.set(k, i);
    }
  }

  const rawParent = new Array<number | undefined>(n);
  for (let i = 0; i < n; i++) {
    const p = parentKeys[i]!;
    rawParent[i] = usableTreeKey(p) ? keyToFirstIndex.get(p) : undefined;
  }

  const effectiveParent = new Array<number | undefined>(n);
  for (let i = 0; i < n; i++) {
    let curr = rawParent[i];
    let steps = 0;
    let onCycle = false;
    while (curr !== undefined && !onCycle && steps <= n) {
      if (curr === i) {
        onCycle = true;
      } else {
        curr = rawParent[curr];
        steps += 1;
      }
    }
    effectiveParent[i] = onCycle ? undefined : rawParent[i];
  }

  const childrenBuckets: number[][] = Array.from({ length: n }, () => []);
  const roots: number[] = [];
  for (let i = 0; i < n; i++) {
    const pIdx = effectiveParent[i];
    if (pIdx === undefined) roots.push(i);
    else childrenBuckets[pIdx]!.push(i);
  }

  const hasChildren = new Array<boolean>(n);
  const isExpanded = new Array<boolean>(n);
  const allParents: string[] = [];
  const seenParents = new Set<string>();
  for (let i = 0; i < n; i++) {
    const hc = childrenBuckets[i]!.length > 0;
    const k = keys[i]!;
    hasChildren[i] = hc;
    if (hc && usableTreeKey(k) && !seenParents.has(k)) {
      seenParents.add(k);
      allParents.push(k);
    }
    isExpanded[i] =
      expandedOverride === undefined ? hc : hc && usableTreeKey(k) && expandedOverride.has(k);
  }

  const out: TreeGridRow<T>[] = [];
  const visit = (idx: number, level: number): void => {
    out.push({
      row: orderedRows[idx]!,
      key: keys[idx]!,
      level,
      hasChildren: hasChildren[idx]!,
      isExpanded: isExpanded[idx]!,
      allParentKeys: allParents,
    });
    if (isExpanded[idx]) {
      for (const childIdx of childrenBuckets[idx]!) {
        visit(childIdx, level + 1);
      }
    }
  };
  for (const r of roots) {
    visit(r, 1);
  }
  return out;
};

export const flattenTreeRows = (
  rowKeyOf: (row: unknown) => string,
  parentKeyField: string,
  expandedOverride: ReadonlySet<string> | undefined,
  orderedRows: readonly unknown[],
): readonly TreeGridRow<unknown>[] =>
  flattenTreeRowsOn(
    rowKeyOf,
    (r) => projectRowFieldString(r, parentKeyField),
    expandedOverride,
    orderedRows,
  );

/**
 * Compute the next string-array payload for `SetState(expandedStateKey, ...)`
 * when toggling `toggledKey` to `targetExpanded`. When `expandedOverride` is
 * `undefined` (initial static-expanded floor), seeds from `allParentKeys`.
 */
export const nextTreeGridExpandedValue = (
  expandedOverride: ReadonlySet<string> | undefined,
  allParentKeys: readonly string[],
  toggledKey: string,
  targetExpanded: boolean,
): readonly string[] => {
  if (!usableTreeKey(toggledKey)) return [];
  const baseSet = expandedOverride ?? new Set<string>(allParentKeys);
  const nextSet = new Set<string>(baseSet);
  if (targetExpanded) nextSet.add(toggledKey);
  else nextSet.delete(toggledKey);
  const ordered: string[] = [];
  for (const k of allParentKeys) {
    if (nextSet.has(k)) ordered.push(k);
  }
  for (const k of nextSet) {
    if (!allParentKeys.includes(k)) ordered.push(k);
  }
  return ordered;
};

// ─── DataGrid checkbox accessible names (Phase 2860) ─────────────────────────
//
// Parity-locked with F# `ElementPlan.VisPlan.gridRowLabels` and
// `ElementPlan.VisPlan.checkboxAccessibleName`: every checkbox cell in the
// first-party table gets a deterministic accessible name derived from its
// resolved column header and its row's identifying cell (falling back to a
// usable row key, then 1-based row ordinal, with row-ordinal disambiguation
// when two rendered rows share the same base identifier).

const identifyingCellText = <TMsg>(
  sources: BindingSources,
  columns: readonly ColumnErased<TMsg>[],
  row: unknown,
): string | undefined => {
  const locale = sources.locale ?? '';
  for (const col of columns) {
    const kind = col.kind;
    switch (kind.kind) {
      case 'Text':
      case 'Numeric':
      case 'Date':
      case 'Editable': {
        const value: CellValue =
          col.value !== undefined
            ? col.value(row)
            : col.field !== undefined
              ? projectRowFieldValue(row, col.field)
              : { kind: 'Empty' };
        const formatted = renderCellValue(col.format, value, locale).trim();
        if (formatted !== '') return formatted;
        break;
      }
      case 'Link': {
        const text = renderText(sources, kind.label(row)).trim();
        if (text !== '') return text;
        break;
      }
      case 'Pill': {
        const text = renderText(sources, kind.label(row)).trim();
        if (text !== '') return text;
        break;
      }
      case 'TonedPill': {
        const [label] = tonedPillOf(row, kind.field, kind.map, kind.defaultTone);
        const text = label.trim();
        if (text !== '') return text;
        break;
      }
      case 'Checkbox':
      case 'Button':
      case 'ButtonGroup':
      case 'Progress':
      case 'Custom':
        break;
    }
  }
  return undefined;
};

/**
 * Compute a unique, non-empty identifying label for each rendered row of a
 * `DataGrid` (for checkbox cell accessible names). Only called when the grid
 * declares at least one `Checkbox` column.
 */
export const gridRowLabels = <TMsg>(
  sources: BindingSources,
  columns: readonly ColumnErased<TMsg>[],
  rowKeyOf: ((row: unknown) => string) | undefined,
  rowOffset: number,
  rows: readonly unknown[],
): readonly string[] => {
  const baseLabels = rows.map((row, i) => {
    const fromCell = identifyingCellText(sources, columns, row);
    if (fromCell !== undefined) return fromCell;
    if (rowKeyOf !== undefined) {
      const key = rowKeyOf(row).trim();
      if (key !== '' && key !== '<closure>') return key;
    }
    return `Row ${rowOffset + i + 1}`;
  });
  const counts = new Map<string, number>();
  for (const label of baseLabels) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return baseLabels.map((label, i) =>
    (counts.get(label) ?? 0) > 1 ? `${label} (Row ${rowOffset + i + 1})` : label,
  );
};

/**
 * Deterministic accessible name for a `DataGrid` `Checkbox` cell: the resolved
 * column header (or `Column <1-based>` when empty) plus the row's identifying
 * label.
 */
export const checkboxAccessibleName = <TMsg>(
  col: ColumnErased<TMsg>,
  colIndex: number,
  rowLabel: string,
): string => {
  const trimmed = col.label.trim();
  const colName = trimmed !== '' ? trimmed : `Column ${colIndex + 1}`;
  return `${colName}, ${rowLabel}`;
};

// ─── Deterministic correlation id (Phase 2919 / 2929) ────────────────────────

/**
 * A deterministic correlation id derived from `seed` (the reference host's
 * `Ids.deterministicCorrelationId`, Phase 2919): FNV-1a 32-bit over the seed's
 * UTF-16 code units, as eight lower-case hex digits. A character outside the
 * BMP is hashed as its two surrogate code units, as the reference host's `char`
 * iteration does. The multiply goes through `Math.imul`: a plain `*` forms the
 * product in a float and loses its low bits past 2^53 (Phase 960 measured
 * `e40c2930` for "a" where the canonical value is `e40c292c`).
 */
export const deterministicCorrelationId = (seed: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(i), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

// ─── React-free shared rendering-model re-exports ────────────────────────────
//
// Pure-string hosts (`@fuaran-ui/renderer-server`) reach these through this
// React-free subpath instead of importing the React root barrel.

export {
  type RowButtonState,
  evalRowButton,
  projectRowFieldString,
  projectRowFieldValue,
} from './rowCells.js';
export {
  type FieldDecoder,
  decodeFieldBool,
  decodeFieldDateRange,
  decodeFieldNumber,
  decodeFieldRange,
  decodeFieldText,
  decodeFieldTokens,
  dateRangeHeld,
  rangeHeld,
} from './fieldValue.js';
export {
  CODE_HIGHLIGHT_TIER,
  codeGrammarFor,
  codeHighlight,
  codeHighlightWith,
  FSHARP,
  FSTAR,
  type CodeGrammar,
} from './codeHighlight.js';
export { mathMl } from './mathMl.js';
export {
  curveFigure,
  curveFromView,
  curveHeight,
  curveKeyIntent,
  curveKnotLabel,
  curvePad,
  curvePath,
  curveSlopes,
  curveToView,
  curveValueText,
  curveWidth,
  moveKnot,
  shownKnots,
} from './curveModel.js';
export { drawingSvg } from './drawingSvg.js';
export { chartLowerSpecOf } from './chartLowerSpec.js';
export { registerCharts, registeredCharts, type ChartLowering } from './chartLowering.js';
export {
  CHART_TABLE_HOST_CLASS,
  CHART_TABLE_TOGGLE_TEXT,
  type ChartTablePolicy,
  chartTableHostInnerHtml,
  chartTableId,
  chartTableOf,
  type ChartReading,
  chartTableOfReading,
  readChart,
} from './chartTable.js';
export {
  type ExportRecords,
  INLINE_BYTE_LIMIT,
  type ReaderExportPolicy,
  WITHHELD_VALUE,
  canonicalCell,
  chartRecords,
  csvDataUrl,
  csvDocument,
  escapeField,
  exportFilename,
  exportLabel,
  exportOffered,
  gridRecords,
  inlineHref,
  isPlainNumber,
  neutraliseFormula,
  serialise,
  utf8Length,
} from './readerExport.js';
