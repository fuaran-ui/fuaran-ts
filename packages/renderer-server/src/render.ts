// ============================================================================
//  @fuaran-ui/renderer-server/render — the pure-string server renderer.
//
//  Walks a typed Fuaran `Node` tree and emits a body-fragment HTML string,
//  mirroring the structure + class vocabulary the React client renderer
//  (@fuaran-ui/renderer's render/*.tsx) produces, so a server-rendered page
//  hydrates cleanly and is styled by the same packaged reference CSS. The
//  TypeScript twin of the F# `Fuaran.UI.Renderer.Server` and the Python host's
//  `render.py`.
//
//  Server semantics (no client runtime, no dispatch):
//    - interactivity renders INERT — a `Button` is a real `<button>`, dead until
//      hydration; no event handlers are emitted.
//    - a `Link` renders a real, sanitised `<a href>` — the crawlable,
//      no-JavaScript navigation path.
//    - bindings resolve server-side: `Static` to its value, `Query`/`Filter`/…
//      from host-supplied `sources` or the em-dash placeholder.
//    - client-library visualisations (`Chart` / `Map`) render a deterministic
//      labelled placeholder, never a blank.
//    - `Custom` renders the reference host's unregistered placeholder, which the
//      client emits when no renderer is registered (the server ships no
//      registry seam; Phase 2898).
//
//  The host owns the document shell (`<html>` / `<head>` / the `<link>` to the
//  packaged `@fuaran-ui/renderer/css`); this renderer emits the body fragment.
// ============================================================================

import {
  denyNonLocalEgress,
  type EgressPolicy,
  sanitizeEmbedSrcForEgress,
  sanitizeUrlForEgress,
} from '@fuaran-ui/renderer/egress';
import {
  sanitizeCssValueForSlot,
  sanitizeEmbedSrcDoc,
  sanitizeExtraAttributes,
  sanitizeLinkAnchor,
  sanitizeThemeScope,
} from '@fuaran-ui/renderer/sanitize';
import {
  mergeThemeScope,
  mountBoundaryReanchorDeclarations,
  themeScopeDeclarations,
} from '@fuaran-ui/renderer/theme';
import type {
  Action,
  Binding,
  CardStore,
  ContentHash,
  CellFormat,
  CellKindErased,
  CellValue,
  ColumnErased,
  DisplayKind,
  EmbedPermission,
  ErrorPayload,
  FilterSpec,
  FormField,
  FieldRule,
  InputKind,
  JsonValue,
  LayoutKind,
  MapMarker,
  Node,
  Orientation,
  SelectOption,
  SemanticStyle,
  TreeItem,
  StateBehaviour,
  TabHeader,
  TextSource,
  ToneVariant,
  VisKind,
} from '@fuaran-ui/schema';

import {
  MAX_NODES,
  MAX_NODE_DEPTH,
  MAX_SKELETON_ROWS,
  cardVerdictMarker,
  controlValueDefaults,
  describeFromCard,
  normalizeButtonGroupItem,
} from '@fuaran-ui/schema';

import {
  accessibilityAttributes,
  forwardsToSemanticElement,
  partitionExtraAttributes,
  tooltipHintId,
  tooltipRidesSemanticElement,
  withTooltipDescribedBy,
} from '@fuaran-ui/renderer/accessibility';
import {
  asArray,
  cellToFloat,
  dataFieldOf,
  floatSeries,
  type BindingSources,
  captureKeyword,
  electedDefaultTracks,
  emptySources,
  // Phase 2209 — the field-metadata display rule (WIRE_FORMAT §3.6.27): pure
  // functions over a resolved schema, one definition for both tiers.
  fieldCaption,
  focusableTreeItem,
  formatNumber,
  isHexColor,
  isWriteBackTarget,
  ratingClamp,
  ratingFillClass,
  ratingFills,
  ratingSnap,
  ratingStep,
  ratingValueText,
  readExpandedItems,
  readSelectedItem,
  renderCellValue,
  renderText,
  readState,
  resolve,
  resolveRowsWithFields,
  resolveScalarFloat,
  resolveScalarWithFieldWith,
  type Resolution,
  tokensToCommaSeparated,
  trackKindToken,
  treeItemExpanded,
  isNodeVisible,
  selectSwitchCase,
  tryResolve,
  tryResolveFieldValue,
  tryResolveScalarFloat,
  tryResolveScalarText,
  valueUnit,
  withColumnHeaders,
  withUnit,
} from '@fuaran-ui/renderer/bindings';
import {
  CHART_TABLE_HOST_CLASS,
  CODE_HIGHLIGHT_TIER,
  type ChartTablePolicy,
  chartLowerSpecOf,
  chartTableHostInnerHtml,
  chartTableOfReading,
  checkboxAccessibleName,
  codeHighlight,
  // Phase 2046 / Phase 2045 — fragment collection, namespacing, and grid sort /
  // page / window / pill helpers live on the React-free `./treeModel` subpath
  // so both renderers share one definition and this tier never pulls React.
  collectFragments,
  curveFigure,
  curveHeight,
  curveKnotLabel,
  curvePad,
  curvePath,
  curveToView,
  curveWidth,
  shownKnots,
  deterministicCorrelationId,
  drawingSvg,
  effectiveSortDescriptor,
  evalRowButton,
  flattenTreeRows,
  gridHostWindows,
  gridPage,
  gridRowLabels,
  gridWindow,
  mathMl,
  namespaceNode,
  type PresentedWindow,
  readChart,
  readTreeGridExpandedOverride,
  registeredCharts,
  sliceRowsToPage,
  sortRowsByDescriptor,
  tonedPillOf,
  // Phase 2768 — the reader's copy of the data, and the row projection it reads.
  type ExportRecords,
  type ReaderExportPolicy,
  chartRecords,
  csvDocument,
  exportFilename,
  exportLabel,
  exportOffered,
  gridRecords,
  inlineHref,
  projectRowFieldString,
  projectRowFieldValue,
  windowRowCount,
  windowRowIndex,
  dateRangeHeld,
  decodeFieldNumber,
  rangeHeld,
  decodeFieldText,
  decodeFieldTokens,
} from '@fuaran-ui/renderer/treeModel';
// Phase 1075 — the `Binding.State` seeding pass. One definition, shared with
// the client renderer, so the two tiers cannot drift on the charter's §4/§5.
import {
  type BehindView,
  staticKeyColumn,
  staticRowRecord,
  withSelectionSeeds,
  withStateSeeds,
} from '@fuaran-ui/ops';
// Phase 2434 — types only, erased from the build: `@fuaran-ui/charts` is an
// optional peer, and the lowering comes from the host's `registerCharts`.
import type { ChartRow } from '@fuaran-ui/charts';

import {
  badgeVariantClass,
  boxRoleTagAndClass,
  buttonVariantClass,
  gridFact,
  gridPrintBreakClasses,
  gridRowInteractiveClass,
  headingVariantClass,
  masonryFact,
  imageAspectClass,
  motionVar,
  nodeClassName,
  printBreakClasses,
  sanitiseClassFragment,
  textDirectionAttr,
  toneVar,
  trendSentiment,
} from '@fuaran-ui/renderer/classNames';
import {
  type CspMode,
  type Declaration,
  declarations as cspDeclarations,
  generatedClass,
  permissiveCsp,
  StyleCollector,
  stylesheetText,
} from './csp.js';
import {
  type Attr,
  el,
  escapeAttr,
  escapeGridText,
  escapeText,
  pushAttrs,
  pushStaticNamedAttrs,
  textEl,
  voidEl,
} from './html.js';
import { readKnots } from '@fuaran-ui/schema';
import {
  isMarkdownStreaming,
  stabiliseStreamingTail,
  type MarkdownStreamingPolicy,
} from '@fuaran-ui/renderer/markdown';
import { toHtmlCited } from './markdown.js';

const EM_DASH = '—';

/** `resolve` for a slot that shows a figure or a list of its own: the rows of a calculation are
 * neither, so they are an error there, as in the reference host (Phase 3306). */
const resolveHeld = <T>(sources: BindingSources, binding: Binding<T>): Resolution<T> => {
  const resolution = resolve(sources, binding);
  return resolution.kind === 'Resolved' &&
    typeof resolution.value === 'object' &&
    tryResolveFieldValue((held) => held as T, sources, binding) === undefined
    ? { kind: 'Errored', message: 'the binding holds the rows of a calculation' }
    : resolution;
};

/**
 * The uniform icon hook (mirrors the F# renderers + the React client): every
 * icon-bearing spec renders its icon as ONE empty placement element —
 * `<span class="fuaran-icon fuaran-{kind}-icon" data-icon="{name}" aria-hidden="true"></span>`.
 * The icon name rides `data-icon`, never the text content; hosts map it to
 * glyphs via their own icon system, and with no mapping the hook renders as
 * nothing (not the raw name).
 */
const iconHook = (kindClass: string, name: string): string =>
  el('span', [
    ['class', `fuaran-icon ${kindClass}`],
    ['data-icon', name],
    ['aria-hidden', 'true'],
  ]);

/**
 * Phase 812 — protected-link emission: every UTF-16 code unit as a decimal
 * HTML entity (`&#78;`). Code-unit iteration (not code points) matches the F#
 * server renderer's per-`char` encode exactly, keeping the two emissions
 * byte-identical.
 */
const entityEncode = (value: string): string => {
  let out = '';
  for (let i = 0; i < value.length; i++) out += `&#${value.charCodeAt(i)};`;
  return out;
};

interface ServerBudget {
  expandedNodes: number;
  skeletonRows: number;
}

const EMPTY_ATTRS: readonly Attr[] = [];

/** Per-render context: the host binding sources + the fragment registry + cycle guard. */
interface ServerContext {
  readonly sources: BindingSources;
  readonly fragments: ReadonlyMap<string, Node<unknown>>;
  readonly expandingFragments: ReadonlySet<string>;
  nodeDepth: number;
  readonly budget: ServerBudget;
  /**
   * Phase 1037 — the ambient destination policy (WIRE_FORMAT §14.1), the server
   * twin of the client's `RenderContext.egressPolicy`. Same default
   * (`denyNonLocalEgress`), same reason: an emission cannot declare its own
   * egress, and the server tier renders a decoded tree into a document a
   * browser fetches before any script runs.
   */
  readonly egressPolicy: EgressPolicy;
  /**
   * WIRE_FORMAT.md §25 — host-supplied contract cards. Undefined by default, and
   * an absent store leaves every emitted byte exactly as it was: the
   * identity-only placeholder is unchanged for a host that holds no card, which
   * is what makes the §25.4 obligation free for every existing consumer.
   *
   * This tier ships no custom-renderer registry seam at all, so EVERY `Custom`
   * node here takes the unregistered path — which makes the server renderer the
   * clearest place the card earns its keep, not an edge case in it.
   */
  readonly cards?: CardStore;
  /** Phase 3343 — active merged lexical `Box.themeScope` declarations along this render walk. */
  readonly activeThemeScope?: Readonly<Record<string, string>>;
  /**
   * Phase 1545 — the Content-Security-Policy posture. `permissive` (the default
   * at every entry point) is byte-for-byte the emission this renderer has
   * always produced; under `strict` no `style` attribute is emitted anywhere.
   */
  readonly csp: CspMode;
  /**
   * Phase 1545 — the rules this render generated, in walk order. Empty and
   * untouched under `permissive`: nothing on that path registers anything,
   * which is what keeps the default emission unchanged.
   */
  readonly styles: StyleCollector;
  /** Phase 2804 — whether a lowered chart offers its data table; absent is `'Offer'`. */
  readonly chartTable?: ChartTablePolicy;
  /** Phase 2768 — whether a declared `exportable` is honoured; absent is `'Allow'`. */
  readonly readerExport?: ReaderExportPolicy;
  /** Phase 3349 — whether in-flight `Markdown` nodes stabilise incomplete trailing blocks; absent is `'Off'`. */
  readonly markdownStreaming?: MarkdownStreamingPolicy;
}

/**
 * The class suffix and the `style` attribute one continuous-value site emits,
 * under whichever posture the render is running.
 *
 * `canonical` comes from `csp.declarations` — the builders that reproduce the
 * F# server renderer's spelling, so the class is a property of the document
 * rather than of the host that rendered it. `permissive` is the style-attribute
 * string this renderer has always emitted, which is NOT always the same text
 * (its progress fill writes `width:50%` where the canonical form is
 * `width:50.000000%`); only one of the two is ever emitted, so following F# on
 * the hash input costs no byte here.
 *
 * One helper for every site, so a site added later cannot emit a style
 * attribute under strict mode by forgetting to route through it.
 */
const cspStyle = (
  ctx: ServerContext,
  nodeId: string,
  slot: string,
  canonical: readonly Declaration[],
  permissive: string,
): { readonly classSuffix: string; readonly styleAttrs: Attr[] } => {
  if (canonical.length === 0) return { classSuffix: '', styleAttrs: [] };
  if (ctx.csp.mode === 'strict') {
    const className = generatedClass(nodeId, slot, canonical);
    ctx.styles.register(className, canonical);
    return { classSuffix: ` ${className}`, styleAttrs: [] };
  }
  return { classSuffix: '', styleAttrs: [['style', permissive]] };
};

// ─── Error payload (correlation id) ───────────────────────────────────────────

/**
 * The payload a bound slot's `onError` receives. Its correlation id is derived
 * from the node id through the client renderer's own `deterministicCorrelationId`
 * (Phase 2929), as the reference host's `stateSlot` derives it, so the same
 * failure at the same node carries the same id on every render and on both tiers.
 */
const bindingResolutionError = (nodeId: string, message: string): ErrorPayload => ({
  kind: 'BindingResolution',
  message,
  correlationId: deterministicCorrelationId(nodeId),
});

/** Resolved-value text for Metric / LabelValueRow value slots (mirrors the client). */
const resolvedValueText = (
  resolution: Resolution<number>,
  format: CellFormat,
  ambientLocale: string,
): string => {
  switch (resolution.kind) {
    case 'Resolved':
      return formatNumber(format, resolution.value, ambientLocale);
    case 'NotResolved':
      return EM_DASH;
    case 'Errored':
      return `(error: ${resolution.message})`;
    case 'I18nUnresolved':
      return `[i18n:${resolution.key}]`;
  }
};

// ─── The node wrapper + kind dispatch ─────────────────────────────────────────

const pushOpenStatic = (out: string[], tag: string, attrs: readonly Attr[]): void => {
  out.push('<', tag);
  pushStaticNamedAttrs(out, attrs);
  out.push('>');
};

const pushOpenChecked = (out: string[], tag: string, attrs: readonly Attr[]): void => {
  out.push('<', tag);
  pushAttrs(out, attrs);
  out.push('>');
};

const pushClose = (out: string[], tag: string): void => {
  out.push('</', tag, '>');
};

const pushTextStatic = (out: string[], tag: string, attrs: readonly Attr[], text: string): void => {
  pushOpenStatic(out, tag, attrs);
  out.push(escapeText(text));
  pushClose(out, tag);
};

const renderChildrenInto = (
  ctx: ServerContext,
  nodes: readonly Node<unknown>[],
  out: string[],
): void => {
  for (let i = 0; i < nodes.length; i++) {
    renderNodeInto(ctx, nodes[i]!, out);
  }
};

const renderNode = (ctx: ServerContext, node: Node<unknown>): string => {
  const buf: string[] = [];
  renderNodeInto(ctx, node, buf);
  return buf.join('');
};

const renderNodeInto = (ctx: ServerContext, node: Node<unknown>, out: string[]): void => {
  if (ctx.nodeDepth > MAX_NODE_DEPTH) {
    pushTextStatic(
      out,
      'div',
      [
        ['id', node.id],
        ['data-fuaran-node-id', node.id],
        ['data-fuaran-depth-exceeded', String(MAX_NODE_DEPTH)],
        ['class', 'fuaran-depth-exceeded'],
        ['role', 'note'],
      ],
      `[subtree omitted: nesting exceeds the wire limit MaxDepth = ${MAX_NODE_DEPTH}]`,
    );
    return;
  }
  if (ctx.expandingFragments.size > 0) {
    if (ctx.budget.expandedNodes >= MAX_NODES) {
      let fragName = '';
      for (const f of ctx.expandingFragments) fragName = f;
      pushTextStatic(
        out,
        'div',
        [
          ['class', 'fuaran-depth-exceeded'],
          ['data-fuaran-fragment-budget', 'exceeded'],
          ['data-fuaran-fragment', fragName],
        ],
        `[fuaran:fragment budget exceeded '${fragName}']`,
      );
      return;
    }
    ctx.budget.expandedNodes += 1;
  }
  if (!isNodeVisible(ctx.sources, node)) return;

  let className = nodeClassName(node.kind, node.style);
  if (node.motion !== undefined) className += ` fuaran-motion-${motionVar(node.motion)}`;

  const resolvedHint =
    node.tooltip === undefined ? undefined : renderText(ctx.sources, node.tooltip);
  const tooltipText =
    resolvedHint !== undefined && resolvedHint.trim() !== '' ? resolvedHint : undefined;
  if (tooltipText !== undefined) className += ' fuaran-has-tooltip';

  const direction = textDirectionAttr(node.style.direction);

  // Fast path: ordinary nodes without accessibility, extraAttributes, or tooltip
  // skip allocating `dyn` / `semantic` maps and `Object.entries` arrays.
  if (
    node.accessibility === undefined &&
    node.extraAttributes === undefined &&
    tooltipText === undefined
  ) {
    const escapedId = escapeAttr(node.id);
    out.push(
      '<div id="',
      escapedId,
      '" data-fuaran-node-id="',
      escapedId,
      '" class="',
      escapeAttr(className),
      direction === undefined ? '">' : `" dir="${direction}">`,
    );
    ctx.nodeDepth += 1;
    try {
      renderKindInto(ctx, node, EMPTY_ATTRS, out);
    } finally {
      ctx.nodeDepth -= 1;
    }
    out.push('</div>');
    return;
  }

  const dyn: Record<string, string> = {};
  const semantic: Record<string, string> = {};
  const forwards = forwardsToSemanticElement(node.kind);
  const target = forwards ? semantic : dyn;
  for (const [k, v] of accessibilityAttributes(ctx.sources, node.accessibility)) target[k] = v;
  if (node.extraAttributes !== undefined) {
    const extras = sanitizeExtraAttributes(node.extraAttributes);
    if (forwards) {
      const [dataHalf, ariaHalf] = partitionExtraAttributes(extras);
      Object.assign(dyn, dataHalf);
      Object.assign(semantic, ariaHalf);
    } else {
      Object.assign(dyn, extras);
    }
  }

  if (tooltipText !== undefined) {
    const hintId = tooltipHintId(node.id);
    if (tooltipRidesSemanticElement(node.kind)) {
      withTooltipDescribedBy(hintId, semantic);
    } else {
      withTooltipDescribedBy(hintId, dyn);
      dyn['tabindex'] = '0';
    }
  }

  // Always run `pushOpenChecked` (`isSafeAttributeName` + `escapeAttr`) when
  // dynamic / extraAttributes are present on the wrapper.
  const attrs: Attr[] = [
    ['id', node.id],
    ['data-fuaran-node-id', node.id],
    ['class', className],
    ...(direction === undefined ? [] : ([['dir', direction]] as Attr[])),
    ...Object.entries(dyn),
  ];
  pushOpenChecked(out, 'div', attrs);
  const semanticEntries = Object.entries(semantic);
  ctx.nodeDepth += 1;
  try {
    renderKindInto(ctx, node, semanticEntries, out);
  } finally {
    ctx.nodeDepth -= 1;
  }
  if (tooltipText !== undefined) {
    pushTextStatic(
      out,
      'span',
      [
        ['id', tooltipHintId(node.id)],
        ['class', 'fuaran-tooltip'],
        ['role', 'tooltip'],
      ],
      tooltipText,
    );
  }
  out.push('</div>');
};

const renderKindInto = (
  ctx: ServerContext,
  node: Node<unknown>,
  semanticAttrs: readonly Attr[],
  out: string[],
): void => {
  const kind = node.kind;
  switch (kind.kind) {
    case 'Layout':
      renderLayoutInto(ctx, node.id, kind.layout, semanticAttrs, out);
      return;
    case 'Display':
      out.push(
        renderDisplay(ctx, String(node.id), node.state, node.style, kind.display, semanticAttrs),
      );
      return;
    case 'Input':
      out.push(renderInput(ctx, node.id, node.style, kind.input, semanticAttrs));
      return;
    case 'Visualisation':
      renderVisInto(ctx, String(node.id), node.state, kind.visualisation, out);
      return;
    case 'ErrorBoundary':
      renderNodeInto(ctx, kind.spec.child, out);
      return;
    case 'Switch': {
      const on = kind.spec.on;
      let raw: unknown;
      if (on.kind === 'State') {
        raw = readState(ctx.sources, on.key);
        if (raw === undefined) raw = on.defaultValue;
      } else {
        raw = tryResolveScalarText(ctx.sources, on);
      }
      const valueStr = raw === undefined || raw === null ? '' : String(raw);
      const matched = selectSwitchCase(ctx.sources, valueStr, kind.spec.cases);
      renderNodeInto(ctx, matched ?? kind.spec.default, out);
      return;
    }
    case 'Custom':
      out.push(renderCustom(ctx, kind.moduleId, kind.componentId, kind.props, kind.contentHash));
      return;
    case 'FragmentDecl':
      return;
    case 'FragmentRef':
      renderFragmentRefInto(ctx, node.id, kind.spec.name, out);
      return;
    case 'Mount': {
      const reanchorDecls = mountBoundaryReanchorDeclarations({
        activeThemeScope: ctx.activeThemeScope,
      });
      if (reanchorDecls.length === 0) {
        pushTextStatic(
          out,
          'div',
          [
            ['class', 'fuaran-mount-placeholder'],
            ['data-fuaran-mount-scope', kind.spec.scopeId],
          ],
          `[fuaran:mount '${kind.spec.scopeId}' — guest loader not attached]`,
        );
        return;
      }
      const reanchorPermissive = reanchorDecls.map(([k, v]) => `${k}:${v}`).join(';');
      const mountCsp = cspStyle(
        ctx,
        node.id,
        'theme',
        cspDeclarations.themeScope(reanchorDecls),
        reanchorPermissive,
      );
      pushTextStatic(
        out,
        'div',
        [
          ['class', `fuaran-mount-placeholder${mountCsp.classSuffix}`],
          ['data-fuaran-mount-scope', kind.spec.scopeId],
          ...mountCsp.styleAttrs,
        ],
        `[fuaran:mount '${kind.spec.scopeId}' — guest loader not attached]`,
      );
      return;
    }
  }
};

// ─── Layouts ──────────────────────────────────────────────────────────────────

const renderLayoutInto = (
  ctx: ServerContext,
  parentNodeId: string,
  layout: LayoutKind<unknown>,
  semanticAttrs: readonly Attr[],
  out: string[],
): void => {
  switch (layout.kind) {
    case 'Box': {
      const spec = layout.spec;
      const brk = printBreakClasses(spec.keepTogether, spec.breakBefore);
      const [roleTag, roleClass] = boxRoleTagAndClass(spec.role);
      const [themePairs, themeRefusalAttrs] = sanitizeThemeScope(spec.themeScope);
      const themePermissive = themePairs.map(([k, v]) => `${k}:${v}`).join(';');
      const themeCsp = cspStyle(
        ctx,
        parentNodeId,
        'theme',
        cspDeclarations.themeScope(themePairs),
        themePermissive,
      );

      let layoutClass: string;
      let siteClass = '';
      let styleAttrs: readonly Attr[] = [];
      let refusalAttrs: readonly Attr[] = [];

      if (spec.layout.kind === 'Auto') {
        layoutClass = 'fuaran-layout-dashboard';
      } else if (spec.layout.kind === 'Grid') {
        const g = spec.layout;
        const declaredTemplateColumns =
          g.templateColumns !== undefined ? g.templateColumns : `repeat(${g.cols}, 1fr)`;
        const [templateColumns, cssRefusalAttrs] = sanitizeCssValueForSlot(
          'grid-template-columns',
          declaredTemplateColumns,
        );
        const gridStyle =
          g.gap !== undefined
            ? `grid-template-columns:${templateColumns};gap:${g.gap}px`
            : `grid-template-columns:${templateColumns}`;
        const grid = cspStyle(
          ctx,
          parentNodeId,
          'grid',
          cspDeclarations.grid(templateColumns, g.gap),
          gridStyle,
        );
        layoutClass = `fuaran-layout-grid${gridFact(g.templateColumns !== undefined, g.cols)}`;
        siteClass = grid.classSuffix;
        styleAttrs = grid.styleAttrs;
        refusalAttrs = cssRefusalAttrs as Attr[];
      } else if (spec.layout.kind === 'Masonry') {
        const m = spec.layout;
        const masonryStyle =
          m.gap !== undefined ? `column-count:${m.cols};gap:${m.gap}px` : `column-count:${m.cols}`;
        const masonry = cspStyle(
          ctx,
          parentNodeId,
          'masonry',
          cspDeclarations.masonry(m.cols, m.gap),
          masonryStyle,
        );
        layoutClass = `fuaran-layout-masonry${masonryFact(m.cols)}`;
        siteClass = masonry.classSuffix;
        styleAttrs = masonry.styleAttrs;
      } else {
        const f = spec.layout;
        const dir =
          f.direction === 'Horizontal' ? 'fuaran-stack-horizontal' : 'fuaran-stack-vertical';
        const wrap = f.wrap ? ' fuaran-stack-wrap' : '';
        const flex = cspStyle(
          ctx,
          parentNodeId,
          'flex',
          cspDeclarations.flex(f.gap),
          `gap:${f.gap}px`,
        );
        layoutClass = `fuaran-layout-stack ${dir}${wrap}`;
        siteClass = flex.classSuffix;
        styleAttrs = flex.styleAttrs;
      }

      const mergedStyleAttrs: Attr[] =
        themeCsp.styleAttrs.length > 0 && styleAttrs.length > 0
          ? [['style', `${themeCsp.styleAttrs[0]![1]};${styleAttrs[0]![1]}`]]
          : ([...themeCsp.styleAttrs, ...styleAttrs] as Attr[]);

      const keyBindings = spec.keyBindings ?? [];
      const keyAttrs: Attr[] =
        keyBindings.length > 0
          ? [
              ['tabindex', 0],
              ['data-fuaran-key-bindings', keyBindings.map((kb) => kb.key).join(',')],
            ]
          : [];

      const childThemeScope = mergeThemeScope(ctx.activeThemeScope, themePairs);
      const childCtx: ServerContext =
        childThemeScope !== undefined && childThemeScope !== ctx.activeThemeScope
          ? { ...ctx, activeThemeScope: childThemeScope }
          : ctx;

      if (spec.heading !== undefined) {
        pushOpenStatic(out, roleTag, [
          ['class', `${roleClass}${themeCsp.classSuffix}${brk}`],
          ...keyAttrs,
          ...themeCsp.styleAttrs,
          ...(themeRefusalAttrs as Attr[]),
        ]);
        pushTextStatic(
          out,
          'header',
          [['class', 'fuaran-card-heading']],
          renderText(ctx.sources, spec.heading),
        );
        pushOpenStatic(out, 'div', [
          ['class', `fuaran-card-body ${layoutClass}${siteClass}`],
          ...styleAttrs,
          ...refusalAttrs,
        ]);
        renderChildrenInto(childCtx, spec.children, out);
        pushClose(out, 'div');
        pushClose(out, roleTag);
        return;
      }

      pushOpenStatic(out, roleTag, [
        ['class', `${roleClass} ${layoutClass}${themeCsp.classSuffix}${siteClass}${brk}`],
        ...keyAttrs,
        ...mergedStyleAttrs,
        ...refusalAttrs,
        ...(themeRefusalAttrs as Attr[]),
      ]);
      renderChildrenInto(childCtx, spec.children, out);
      pushClose(out, roleTag);
      return;
    }

    case 'SplitPanel': {
      const spec = layout.spec;
      const isInteractive =
        spec.weightStateKey !== undefined || spec.collapsedStateKey !== undefined;
      // Preserve pre-3064 CSP style-collector registration order: children walk
      // before `split-left` and `split-right` register into `ctx.styles`.
      const leftBuf: string[] = [];
      const rightBuf: string[] = [];
      for (let i = 0; i < spec.children.length; i++) {
        renderNodeInto(ctx, spec.children[i]!, i === 0 ? leftBuf : rightBuf);
      }
      if (!isInteractive) {
        const weightLeft = Math.max(0, Math.min(1, spec.weight));
        const weightRight = 1 - weightLeft;
        const leftCsp = cspStyle(
          ctx,
          parentNodeId,
          'split-left',
          cspDeclarations.splitPane(weightLeft),
          `flex:${weightLeft.toFixed(6)} 1 0`,
        );
        const rightCsp = cspStyle(
          ctx,
          parentNodeId,
          'split-right',
          cspDeclarations.splitPane(weightRight),
          `flex:${weightRight.toFixed(6)} 1 0`,
        );
        out.push('<div class="fuaran-layout-split-panel">');
        pushOpenStatic(out, 'div', [
          ['class', `fuaran-split-pane fuaran-split-pane-left${leftCsp.classSuffix}`],
          ...leftCsp.styleAttrs,
        ]);
        for (let i = 0; i < leftBuf.length; i++) out.push(leftBuf[i]!);
        pushClose(out, 'div');
        pushOpenStatic(out, 'div', [
          ['class', `fuaran-split-pane fuaran-split-pane-right${rightCsp.classSuffix}`],
          ...rightCsp.styleAttrs,
        ]);
        for (let i = 0; i < rightBuf.length; i++) out.push(rightBuf[i]!);
        pushClose(out, 'div');
        out.push('</div>');
        return;
      }

      const rawMin =
        spec.minWeight !== undefined &&
        Number.isFinite(spec.minWeight) &&
        spec.minWeight >= 0.05 &&
        spec.minWeight <= 0.95
          ? spec.minWeight
          : 0.05;
      const rawMax =
        spec.maxWeight !== undefined &&
        Number.isFinite(spec.maxWeight) &&
        spec.maxWeight >= 0.05 &&
        spec.maxWeight <= 0.95
          ? spec.maxWeight
          : 0.95;
      const minW = rawMin <= rawMax ? rawMin : 0.05;
      const maxW = rawMin <= rawMax ? rawMax : 0.95;
      const stateWeightRaw =
        spec.weightStateKey !== undefined ? readState(ctx.sources, spec.weightStateKey) : undefined;
      const fallbackWeight = Number.isFinite(spec.weight) ? spec.weight : 0.5;
      const rawWeight =
        typeof stateWeightRaw === 'number' && Number.isFinite(stateWeightRaw)
          ? stateWeightRaw
          : fallbackWeight;
      const effWeight = Math.max(minW, Math.min(maxW, rawWeight));
      const stateCollapsedRaw =
        spec.collapsedStateKey !== undefined
          ? readState(ctx.sources, spec.collapsedStateKey)
          : undefined;
      const collapsed = typeof stateCollapsedRaw === 'boolean' ? stateCollapsedRaw : false;
      const weightLeft = collapsed ? 0 : effWeight;
      const weightRight = collapsed ? 1 : 1 - effWeight;
      const pctMin = Math.floor(minW * 100 + 0.5);
      const pctMax = Math.floor(maxW * 100 + 0.5);
      const pctNow = collapsed ? 0 : Math.floor(effWeight * 100 + 0.5);

      const leftCsp = cspStyle(
        ctx,
        parentNodeId,
        'split-left',
        cspDeclarations.splitPane(weightLeft),
        `flex:${weightLeft.toFixed(6)} 1 0`,
      );
      const rightCsp = cspStyle(
        ctx,
        parentNodeId,
        'split-right',
        cspDeclarations.splitPane(weightRight),
        `flex:${weightRight.toFixed(6)} 1 0`,
      );

      pushOpenStatic(out, 'div', [
        [
          'class',
          collapsed
            ? 'fuaran-layout-split-panel fuaran-split-interactive fuaran-split-collapsed'
            : 'fuaran-layout-split-panel fuaran-split-interactive',
        ],
        ...(collapsed ? ([['data-collapsed', 'true']] as const) : []),
      ]);
      pushOpenStatic(out, 'div', [
        [
          'class',
          `${collapsed ? 'fuaran-split-pane fuaran-split-pane-left fuaran-split-pane-collapsed' : 'fuaran-split-pane fuaran-split-pane-left'}${leftCsp.classSuffix}`,
        ],
        ...leftCsp.styleAttrs,
        ...(collapsed ? ([['aria-hidden', 'true']] as const) : []),
      ]);
      for (let i = 0; i < leftBuf.length; i++) out.push(leftBuf[i]!);
      pushClose(out, 'div');
      pushOpenStatic(out, 'div', [
        ['class', 'fuaran-split-divider'],
        ['role', 'separator'],
        ['aria-orientation', 'vertical'],
        ['aria-valuemin', String(pctMin)],
        ['aria-valuemax', String(pctMax)],
        ['aria-valuenow', String(pctNow)],
        ['aria-label', 'Resize panes'],
        ['tabindex', '0'],
      ]);
      pushClose(out, 'div');
      if (spec.collapsedStateKey !== undefined) {
        pushOpenStatic(out, 'button', [
          ['class', 'fuaran-split-collapse-toggle'],
          ['type', 'button'],
          ['aria-expanded', collapsed ? 'false' : 'true'],
          ['aria-label', collapsed ? 'Expand pane' : 'Collapse pane'],
        ]);
        out.push(collapsed ? '\u25B8' : '\u25C2');
        pushClose(out, 'button');
      }
      pushOpenStatic(out, 'div', [
        ['class', `fuaran-split-pane fuaran-split-pane-right${rightCsp.classSuffix}`],
        ...rightCsp.styleAttrs,
      ]);
      for (let i = 0; i < rightBuf.length; i++) out.push(rightBuf[i]!);
      pushClose(out, 'div');
      out.push('</div>');
      return;
    }

    case 'Tabs':
      renderTabsInto(ctx, parentNodeId, layout.spec, out);
      return;

    case 'SummaryList': {
      out.push('<section class="fuaran-layout-summary-list">');
      if (layout.spec.heading !== undefined) {
        pushTextStatic(
          out,
          'header',
          [['class', 'fuaran-summary-list-heading']],
          renderText(ctx.sources, layout.spec.heading),
        );
      }
      out.push('<div class="fuaran-summary-list-body">');
      renderChildrenInto(ctx, layout.spec.children, out);
      out.push('</div></section>');
      return;
    }

    case 'Disclosure': {
      const resolvedOpen = tryResolve(ctx.sources, layout.spec.open) ?? layout.spec.defaultOpen;
      out.push(
        resolvedOpen === true
          ? '<details class="fuaran-layout-disclosure" open>'
          : '<details class="fuaran-layout-disclosure">',
      );
      pushTextStatic(
        out,
        'summary',
        [['class', 'fuaran-disclosure-summary']],
        renderText(ctx.sources, layout.spec.heading),
      );
      out.push('<div class="fuaran-disclosure-body">');
      renderChildrenInto(ctx, layout.spec.children, out);
      out.push('</div></details>');
      return;
    }

    case 'Modal': {
      const isOpen = tryResolve(ctx.sources, layout.spec.open) === true;
      const pushSurfaceChildren = (
        headingClass: string,
        dismissClass: string,
        bodyClass: string,
        headingId?: string,
      ): void => {
        if (layout.spec.heading !== undefined) {
          const headingAttrs: Attr[] =
            headingId !== undefined
              ? [
                  ['id', headingId],
                  ['class', headingClass],
                ]
              : [['class', headingClass]];
          pushTextStatic(out, 'h2', headingAttrs, renderText(ctx.sources, layout.spec.heading));
        }
        if (layout.spec.dismissable) {
          pushTextStatic(
            out,
            'button',
            [
              ['class', dismissClass],
              ['type', 'button'],
              ['aria-label', 'Close'],
            ],
            '×',
          );
        }
        out.push('<div class="', bodyClass, '">');
        renderChildrenInto(ctx, layout.spec.children, out);
        out.push('</div>');
      };
      const scopedDecls = themeScopeDeclarations(ctx.activeThemeScope);
      const overlayCsp =
        scopedDecls.length > 0
          ? cspStyle(
              ctx,
              parentNodeId,
              'theme',
              cspDeclarations.themeScope(scopedDecls),
              scopedDecls.map(([k, v]) => `${k}:${v}`).join(';'),
            )
          : { classSuffix: '', styleAttrs: [] as readonly Attr[] };
      if (layout.spec.modality === 'Popover') {
        const popoverAttrs: Attr[] = [['class', `fuaran-popover${overlayCsp.classSuffix}`]];
        if (!isOpen) popoverAttrs.push(['hidden', true]);
        if (layout.spec.anchor !== undefined)
          popoverAttrs.push(['data-fuaran-popover-anchor', layout.spec.anchor]);
        popoverAttrs.push(...overlayCsp.styleAttrs);
        pushOpenStatic(out, 'div', popoverAttrs);
        out.push('<div class="fuaran-popover-surface" role="dialog">');
        pushSurfaceChildren(
          'fuaran-popover-heading',
          'fuaran-popover-dismiss',
          'fuaran-popover-body',
        );
        out.push('</div></div>');
        return;
      }
      const rolePair = semanticAttrs.find(([k]) => k === 'role');
      const ariaModalPair = semanticAttrs.find(([k]) => k === 'aria-modal');
      const roleValue = typeof rolePair?.[1] === 'string' ? rolePair[1] : 'dialog';
      const ariaModalValue = typeof ariaModalPair?.[1] === 'string' ? ariaModalPair[1] : 'true';
      const remainingSemanticAttrs = semanticAttrs.filter(
        ([k]) => k !== 'role' && k !== 'aria-modal',
      );
      const hasExplicitName = remainingSemanticAttrs.some(
        ([k]) => k === 'aria-label' || k === 'aria-labelledby',
      );
      const headingId =
        layout.spec.heading !== undefined && !hasExplicitName
          ? `${parentNodeId}-heading`
          : undefined;
      const dialogAttrs: Attr[] = [
        ['class', 'fuaran-modal-dialog'],
        ['role', roleValue],
        ['aria-modal', ariaModalValue],
      ];
      if (headingId !== undefined) dialogAttrs.push(['aria-labelledby', headingId]);
      dialogAttrs.push(...remainingSemanticAttrs);
      const overlayAttrs: Attr[] = [['class', `fuaran-modal-overlay${overlayCsp.classSuffix}`]];
      if (!isOpen) overlayAttrs.push(['hidden', true]);
      overlayAttrs.push(...overlayCsp.styleAttrs);
      pushOpenStatic(out, 'div', overlayAttrs);
      pushOpenChecked(out, 'div', dialogAttrs);
      pushSurfaceChildren(
        'fuaran-modal-heading',
        'fuaran-modal-dismiss',
        'fuaran-modal-body',
        headingId,
      );
      out.push('</div></div>');
      return;
    }

    case 'ScrollArea': {
      const axisClass =
        layout.spec.orientation === 'Horizontal'
          ? 'fuaran-scrollarea fuaran-scrollarea-horizontal'
          : layout.spec.orientation === 'Both'
            ? 'fuaran-scrollarea fuaran-scrollarea-both'
            : 'fuaran-scrollarea fuaran-scrollarea-vertical';
      const styleParts: string[] = [];
      if (layout.spec.maxHeight !== undefined)
        styleParts.push(`max-height:${layout.spec.maxHeight}px`);
      if (layout.spec.maxWidth !== undefined)
        styleParts.push(`max-width:${layout.spec.maxWidth}px`);
      const scroll = cspStyle(
        ctx,
        parentNodeId,
        'scroll',
        cspDeclarations.scrollArea(layout.spec.maxHeight, layout.spec.maxWidth),
        styleParts.join(';'),
      );
      const attrs: Attr[] = [
        ['class', `${axisClass}${scroll.classSuffix}`],
        ['tabindex', 0],
        ...(layout.spec.followEnd === true ? [['data-fuaran-follow-end', 'true'] as Attr] : []),
        ...scroll.styleAttrs,
      ];
      pushOpenStatic(out, 'div', attrs);
      renderChildrenInto(ctx, layout.spec.children, out);
      out.push('</div>');
      return;
    }

    case 'Stepper': {
      const activeIndex =
        tryResolveFieldValue((held) => held as number, ctx.sources, layout.spec.activeStep) ?? 0;
      const children = layout.spec.children;
      out.push('<div class="fuaran-layout-stepper"><ol class="fuaran-stepper-numbers">');
      for (let i = 0; i < children.length; i++) {
        out.push(
          i === activeIndex
            ? '<li class="fuaran-stepper-step fuaran-stepper-step-active">'
            : '<li class="fuaran-stepper-step">',
          String(i + 1),
          '</li>',
        );
      }
      out.push('</ol><div class="fuaran-stepper-body">');
      const activeChild = children[activeIndex];
      if (activeChild !== undefined) renderNodeInto(ctx, activeChild, out);
      out.push('</div></div>');
      return;
    }
  }
};

// ─── Tabs ───────────────────────────────────────────────────────────────────

interface PerTab {
  readonly label: string;
  readonly icon: string | undefined;
  readonly disabled: boolean;
}

const renderTabsInto = (
  ctx: ServerContext,
  parentNodeId: string,
  spec: Extract<LayoutKind<unknown>, { kind: 'Tabs' }>['spec'],
  out: string[],
): void => {
  const labelFromChild = (child: Node<unknown>): string => {
    if (
      child.kind.kind === 'Layout' &&
      child.kind.layout.kind === 'Box' &&
      child.kind.layout.spec.heading !== undefined
    ) {
      return renderText(ctx.sources, child.kind.layout.spec.heading);
    }
    return child.id;
  };

  const perTab: PerTab[] =
    spec.tabHeaders !== undefined
      ? spec.tabHeaders.map((h: TabHeader) => ({
          label: renderText(ctx.sources, h.label),
          icon: h.icon,
          disabled:
            (h.disabled !== undefined ? tryResolve(ctx.sources, h.disabled) : undefined) ?? false,
        }))
      : spec.children.map((child) => ({
          label: labelFromChild(child),
          icon: undefined,
          disabled: false,
        }));

  const orientationClass =
    spec.orientation === 'Vertical' ? 'fuaran-tabs-vertical' : 'fuaran-tabs-horizontal';
  const isVertical = spec.orientation === 'Vertical';

  const resolvedFromTag = ((): number | undefined => {
    if (spec.tabTags !== undefined && spec.activeTag !== undefined) {
      const tag = tryResolve(ctx.sources, spec.activeTag);
      if (tag !== undefined) {
        const idx = spec.tabTags.indexOf(tag);
        return idx >= 0 ? idx : undefined;
      }
    }
    return undefined;
  })();

  const rawIndex =
    resolvedFromTag ??
    tryResolveFieldValue((held) => held as number, ctx.sources, spec.activeIndex) ??
    0;
  const activeIndex = Math.min(Math.max(0, rawIndex), Math.max(0, spec.children.length - 1));
  const activeChild = spec.children[activeIndex] ?? spec.children[0];

  const tabId = (i: number): string => `${parentNodeId}-tab-${i}`;
  const panelId = (i: number): string => `${parentNodeId}-panel-${i}`;

  out.push(
    '<div class="fuaran-layout-tabs ',
    orientationClass,
    '"><div class="fuaran-tabs-bar" role="tablist" aria-orientation="',
    isVertical ? 'vertical' : 'horizontal',
    '">',
  );
  for (let i = 0; i < perTab.length; i++) {
    const t = perTab[i]!;
    const isActive = i === activeIndex;
    const cls = isActive
      ? t.disabled
        ? 'fuaran-tab fuaran-tab-active fuaran-tab-disabled'
        : 'fuaran-tab fuaran-tab-active'
      : t.disabled
        ? 'fuaran-tab fuaran-tab-disabled'
        : 'fuaran-tab';
    const attrs: Attr[] = [
      ['id', tabId(i)],
      ['class', cls],
      ['role', 'tab'],
      ['aria-selected', isActive ? 'true' : 'false'],
      ['aria-controls', panelId(i)],
      ['tabindex', isActive ? 0 : -1],
      ['data-tab-index', i],
    ];
    if (t.disabled) {
      attrs.push(['aria-disabled', 'true'], ['disabled', true]);
    }
    pushOpenStatic(out, 'button', attrs);
    if (t.icon !== undefined) out.push(iconHook('fuaran-tab-icon', t.icon));
    out.push('<span class="fuaran-tab-label">', escapeText(t.label), '</span></button>');
  }
  out.push('</div><div class="fuaran-tabs-panels">');
  if (activeChild !== undefined) {
    pushOpenStatic(out, 'div', [
      ['id', panelId(activeIndex)],
      ['role', 'tabpanel'],
      ['aria-labelledby', tabId(activeIndex)],
      ['tabindex', 0],
      ['class', 'fuaran-tabs-panel'],
    ]);
    renderNodeInto(ctx, activeChild, out);
    out.push('</div>');
  }
  out.push('</div></div>');
};

// ─── Displays ─────────────────────────────────────────────────────────────────

const renderDisplay = (
  ctx: ServerContext,
  // Phase 1545 — the node's own id, threaded so the `Progress` arm can derive
  // the same strict-mode class the F# server renderer derives.
  nodeId: string,
  state: StateBehaviour<unknown>,
  style: SemanticStyle,
  display: DisplayKind,
  // Phase 951 — the node's a11y projection, for the kinds whose body IS the
  // node's semantic element (here: Link and Image). `[]` everywhere else.
  semanticAttrs: readonly Attr[] = [],
): string => {
  switch (display.kind) {
    case 'Heading': {
      const variantSuffix = headingVariantClass(style.role);
      const level = display.spec.level;
      const tag = level >= 1 && level <= 6 ? `h${level}` : 'h6';
      return textEl(
        tag,
        [['class', `fuaran-heading${variantSuffix}`]],
        renderText(ctx.sources, display.spec.text),
      );
    }

    case 'Markdown':
      // Returns already-sanitised HTML — inserted raw (the innerHTML seam).
      // Phase 1037 — rendered under the SAME ambient policy the `Link` / `Image`
      // arms consult, so a markdown body's own links and images are policed
      // exactly as the tree's own destinations are. Byte-parity with the client
      // arm holds because both tiers call the one deterministic renderer with
      // the same policy.
      // Phase 3349 — opt-in render-time streaming-tail stabilisation when this
      // node is currently open under `ctx.markdownStreaming`.
      return el(
        'div',
        [['class', 'fuaran-markdown']],
        toHtmlCited(
          ctx.egressPolicy,
          display.spec.citations.map((c) => ({
            name: c.name,
            reference: c.reference,
            label: c.label === undefined ? undefined : renderText(ctx.sources, c.label),
          })),
          stabiliseStreamingTail(
            renderText(ctx.sources, display.spec.text),
            isMarkdownStreaming(ctx.markdownStreaming, nodeId),
          ),
        ),
      );

    case 'Metric':
      return renderMetric(ctx, nodeId, state, style, display.spec);

    case 'Text':
      // Phase 2536 — running text with no parse: the resolved words, escaped into
      // one inline `<span>` (WIRE_FORMAT 3.6.38), byte-identical to the client arm.
      return textEl('span', [], renderText(ctx.sources, display.spec.text));

    case 'Badge':
      return textEl(
        'span',
        [['class', `fuaran-badge fuaran-badge-${badgeVariantClass(style.tone)}`]],
        renderText(ctx.sources, display.spec.label),
      );

    case 'Skeleton': {
      const clamped = Math.max(0, Math.floor(display.spec.rows));
      const remaining = Math.max(0, MAX_SKELETON_ROWS - ctx.budget.skeletonRows);
      const count = Math.min(clamped, remaining);
      ctx.budget.skeletonRows += count;
      const truncated = clamped > count;
      const attrs: Attr[] = [
        ['class', 'fuaran-skeleton'],
        ...(truncated ? ([['data-fuaran-skeleton-truncated', 'true']] as Attr[]) : []),
      ];
      return el(
        'div',
        attrs,
        Array.from({ length: count }, () => el('div', [['class', 'fuaran-skeleton-row']])).join(''),
      );
    }

    case 'Icon': {
      // Phase 821 — the standalone icon-only display kind. The glyph NAME
      // rides `data-icon` (the uniform icon-hook contract — no text content,
      // hosts map it to glyphs); size + tone are modifier classes. A11y:
      // decorative (no label) emits `aria-hidden="true"`; labelled emits
      // `role="img"` + `aria-label`. Mirrors the F# SSR renderer byte-for-byte.
      const spec = display.spec;
      const attrs: [string, string][] = [
        [
          'class',
          `fuaran-icon fuaran-icon--${spec.size.toLowerCase()} fuaran-icon-${toneVar(style.tone)}`,
        ],
        ['data-icon', spec.icon],
      ];
      if (spec.label !== undefined) {
        attrs.push(['role', 'img'], ['aria-label', spec.label]);
      } else {
        attrs.push(['aria-hidden', 'true']);
      }
      return el('span', attrs);
    }

    case 'Callout':
      return renderCallout(ctx, style, display.spec);

    case 'Progress':
      return renderProgress(ctx, nodeId, state, style, display.spec);

    case 'Sparkline':
      return renderSparkline(ctx, display.spec);

    case 'Drawing':
      // Phase 525 — the SAME canonical SVG string the client emits (so the
      // class sets are parity by construction), inserted raw like Markdown.
      // Phases 3076–3077 — `spec.manipulation` and `spec.handles` are
      // intentionally ignored on SSR: static markup emits the exact canonical
      // `<svg class="fuaran-drawing">` with zero fake `tabindex`/`role`/listeners
      // and zero `data-*` state-key disclosure (charter §5.1).
      return el('div', [], drawingSvg(ctx.sources, display.spec));

    case 'Divider': {
      const spec = display.spec;
      const isVertical = spec.orientation === 'Vertical';
      if (spec.label === undefined) {
        return isVertical
          ? el(
              'div',
              [
                ['class', 'fuaran-divider fuaran-divider-vertical'],
                ['role', 'separator'],
                ['aria-orientation', 'vertical'],
              ],
              '',
            )
          : voidEl('hr', [['class', 'fuaran-divider fuaran-divider-horizontal']]);
      }
      const dirClass = isVertical ? ' fuaran-divider-vertical' : '';
      const attrs: Attr[] = [
        ['class', `fuaran-divider fuaran-divider-labelled${dirClass}`],
        ['role', 'separator'],
        ...(isVertical ? [['aria-orientation', 'vertical'] as Attr] : []),
      ];
      return el(
        'div',
        attrs,
        textEl('span', [['class', 'fuaran-divider-label']], renderText(ctx.sources, spec.label)),
      );
    }

    case 'LabelValueRow':
      return renderLabelValueRow(ctx, nodeId, state, style, display.spec);

    case 'Fact': {
      // A labeled TEXT fact tile — Metric's chrome for a TextSource value.
      // renderText resolves Literal/Bound/I18n exactly as it does for labels.
      const spec = display.spec;
      const emphasisSuffix = style.emphasis === 'Loud' ? ' fuaran-fact-emphasis' : '';
      const valueInner =
        (spec.icon !== undefined ? iconHook('fuaran-fact-icon', spec.icon) : '') +
        textEl('span', [], renderText(ctx.sources, spec.value));
      const inner =
        textEl('div', [['class', 'fuaran-fact-label']], renderText(ctx.sources, spec.label)) +
        el('div', [['class', 'fuaran-fact-value']], valueInner) +
        (spec.help !== undefined
          ? textEl('div', [['class', 'fuaran-fact-help']], renderText(ctx.sources, spec.help))
          : '');
      return el(
        'div',
        [
          ['class', `fuaran-fact fuaran-fact-${toneVar(style.tone)}${emphasisSuffix}`],
          // WIRE_FORMAT 3.6.31 — the citation, through the ordinary attribute encoder.
          ...(spec.reference !== undefined ? ([['data-fact', spec.reference]] as const) : []),
        ],
        inner,
      );
    }

    case 'Link': {
      // Phase 1037 — the ambient destination policy; the client tier's `Link`
      // arm makes the identical call with the identical class, which is what
      // keeps the two emitted hrefs parity-locked. `download` is deliberately
      // NOT the class even when set: the class names the SINK the browser
      // reaches, and flipping a tree boolean must not change which rule applies.
      const [href, egressAttrs] = sanitizeUrlForEgress(
        ctx.egressPolicy,
        'hyperlink',
        tryResolveFieldValue(decodeFieldText, ctx.sources, display.spec.href) ?? '',
      );
      if (display.spec.protection === 'email' && href.startsWith('mailto:')) {
        // Phase 812 — protected email link. Every character of the sanitised
        // href AND the label is emitted as a decimal HTML entity: the browser
        // decodes entities in both positions, so the anchor is a working
        // `mailto:` with no JavaScript while the raw source carries no
        // scrapeable address. Encoding every character (not just specials)
        // makes the fragment injection-proof by construction, which is why the
        // anchor is built as a raw string below `el`'s escaping floor —
        // `escapeAttr` would re-escape the entities. Byte-identical to the F#
        // server renderer's emission; the client renderer emits the same
        // structure with the decoded href (DOMs identical post entity-decode).
        const anchor =
          '<a class="fuaran-link fuaran-link-protected" href="' +
          entityEncode(href) +
          '">' +
          entityEncode(renderText(ctx.sources, display.spec.label)) +
          '</a>';
        // Phase 951 — the anchor here is an entity-encoded opaque string, so
        // the projection lands on the wrap <span>: the only element this arm
        // owns in every tier, and parity outranks reaching one tier's anchor.
        return el('span', [['class', 'fuaran-link-protected-wrap'], ...semanticAttrs], anchor);
      }
      const attrs: Attr[] = [
        ['class', 'fuaran-link'],
        ['href', href],
      ];
      // `rel` and `target` were emitted VERBATIM, so a decoded tree could write
      // `rel="opener"` on a `_blank` link and re-enable `window.opener`, or name
      // an arbitrary browsing context in `target`. Both are closed token sets
      // now, resolved TOGETHER because the `rel` rule depends on the sanitised
      // target: `noopener noreferrer` is FORCED on `_blank` whether or not the
      // document asked. Same grammar, same order, same bytes as every other
      // host.
      const [safeTarget, safeRel] = sanitizeLinkAnchor(display.spec.target, display.spec.rel);
      if (safeRel !== undefined) attrs.push(['rel', safeRel]);
      if (safeTarget !== undefined) attrs.push(['target', safeTarget]);
      if (display.spec.download) attrs.push(['download', true]);
      // Phase 951 — the node's a11y projection lands on the anchor.
      attrs.push(...semanticAttrs);
      // Phase 1037 — the refusal marker rides the element carrying the refused
      // href. Empty on an allow.
      attrs.push(...egressAttrs);
      return textEl('a', attrs, renderText(ctx.sources, display.spec.label));
    }

    case 'Image': {
      // Phase 1037 — `media`: the class the browser fetches with no user act.
      const [src, egressAttrs] = sanitizeUrlForEgress(
        ctx.egressPolicy,
        'media',
        tryResolveFieldValue(decodeFieldText, ctx.sources, display.spec.src) ?? '',
      );
      const variantClass =
        display.spec.variant === 'Avatar'
          ? 'fuaran-image fuaran-image-avatar'
          : display.spec.variant === 'Rounded'
            ? 'fuaran-image fuaran-image-rounded'
            : 'fuaran-image';
      // Phase 1077 — the presentation tokens map to classes and nothing else:
      // no value from the tree ever reaches a style attribute. `Natural` emits
      // NO class on either axis, so a pre-phase tree's class attribute is
      // byte-identical to what it was.
      const fitClass =
        display.spec.fit === 'Cover'
          ? ' fuaran-image-fit-cover'
          : display.spec.fit === 'Contain'
            ? ' fuaran-image-fit-contain'
            : '';
      const aspectClass = imageAspectClass(display.spec.aspectRatio);
      // Phase 1077 — `Eager` emits no attribute at all (the browser default);
      // only `Lazy` is a declaration.
      const loadingAttrs: (readonly [string, string])[] =
        display.spec.loading === 'Lazy' ? [['loading', 'lazy']] : [];
      // Phase 1080 — the responsive candidate list. Every candidate goes through
      // the SAME `media`-class egress seam the primary `src` does; a refused one
      // is DROPPED rather than neutered into the list, leaving the primary `src`
      // as the fallback the whole mechanism rests on. Ascending by width is the
      // RENDERER's canonicalisation — the wire keeps authored order — and the
      // sort is stable, so equal widths keep theirs.
      const srcSetCandidates = [...display.spec.srcSet]
        .sort((a, b) => a.width - b.width)
        .flatMap((entry) => {
          const [safe, refusal] = sanitizeUrlForEgress(
            ctx.egressPolicy,
            'media',
            tryResolveFieldValue(decodeFieldText, ctx.sources, entry.src) ?? '',
          );
          return safe === '' || refusal.length > 0 ? [] : [`${safe} ${entry.width}w`];
        });
      // `sizes` is bounded to the one value the tree can justify — nothing in
      // the document says how wide the element will be laid out.
      const srcSetAttrs: (readonly [string, string])[] =
        srcSetCandidates.length > 0
          ? [
              ['srcset', srcSetCandidates.join(', ')],
              ['sizes', '100vw'],
            ]
          : [];
      // Phase 951 — the a11y projection lands on the <img> itself.
      const img = voidEl('img', [
        ['class', variantClass + fitClass + aspectClass],
        ['src', src],
        ['alt', renderText(ctx.sources, display.spec.alt)],
        ...srcSetAttrs,
        ...loadingAttrs,
        ...semanticAttrs,
        ...egressAttrs,
      ]);
      // Phase 1078 — the caption. Absent returns the <img> UNTOUCHED: there is
      // no wrapper to be byte-identical to, because there is no wrapper.
      // Present wraps it in the semantic pair, which is the binding an ad-hoc
      // sibling text node never had. Nothing moves onto the <figure> — the a11y
      // projection, the egress marker and the sanitised src stay on the
      // element they describe.
      // Phase 1079 — the expansion affordance. The BASELINE is a real link:
      // `<a href="{the sanitised src}">` around the `<img>` means a reader with
      // no JavaScript clicks the picture and gets the full-size asset in the
      // browser's own viewer. `data-fuaran-expandable` is a marker ON a working
      // link, never the mechanism — it is what the enhancement tier reads.
      //
      // A refused `src` emits NO anchor: the `<img>`'s `src` must exist so it
      // collapses to the refusal URL, but an anchor has no such obligation, and
      // a link to `about:blank` is the dead control this design avoids. The
      // image still renders, carrying its refusal marker.
      //
      // Nothing crosses the dispatch gate: no action, no handler, no onclick.
      const expandable =
        display.spec.expandable && src !== '' && egressAttrs.length === 0
          ? el(
              'a',
              [
                ['class', 'fuaran-image-expand'],
                ['href', src],
                ['data-fuaran-expandable', ''],
              ],
              img,
            )
          : img;
      // Phase 1079 — `<figure>` wraps `<a>` wraps `<img>`; the `<figcaption>` is
      // the anchor's SIBLING, so the caption is outside the link target.
      if (display.spec.caption === undefined) return expandable;
      return el(
        'figure',
        [['class', 'fuaran-image-figure']],
        expandable +
          textEl(
            'figcaption',
            [['class', 'fuaran-image-figure-caption']],
            renderText(ctx.sources, display.spec.caption),
          ),
      );
    }

    case 'Media': {
      // Phase 1076 — the media transport, structural parity with the React arm
      // and with both F# renderers. The four contract points are stated at
      // length in WIRE_FORMAT §3.6.6; in brief, and in the order they appear
      // below: `aria-label` unconditionally (the label is mandatory and has no
      // decorative case); both URLs through the same `media` egress seam, with
      // a refused poster DROPPED where a refused `src` collapses; `autoplay`
      // never emitted without `muted`; and no autoplay pathway on `Audio` at
      // all, because the case declares no slot to read.
      const [src, egressAttrs] = sanitizeUrlForEgress(
        ctx.egressPolicy,
        'media',
        tryResolveFieldValue(decodeFieldText, ctx.sources, display.spec.src) ?? '',
      );
      const shared: Attr[] = [
        ['src', src],
        ['aria-label', renderText(ctx.sources, display.spec.label)],
        ...(display.spec.controls ? ([['controls', true]] as Attr[]) : []),
        ...(display.spec.loop ? ([['loop', true]] as Attr[]) : []),
        ...semanticAttrs,
        ...egressAttrs,
      ];
      // Phase 1110 — the timed-text tracks, emitted as `<track>` children in
      // AUTHORED order (never re-sorted: a reader picks from a menu the user
      // agent builds in document order). A track source the egress floor refuses
      // DROPS THE TRACK — it takes the POSTER's disposition rather than the
      // source's, because an element must have a source but need not have this
      // track, and a `<track>` pointing at the refusal URL is a menu entry that
      // opens onto nothing. At most one `default` per KIND survives, first
      // election wins; the later track is still emitted, only its claim on the
      // menu is dropped.
      const elected = electedDefaultTracks(display.spec.tracks);
      const tracksHtml = display.spec.tracks
        .map((t, i) => {
          const [trackSrc, trackRefusal] = sanitizeUrlForEgress(
            ctx.egressPolicy,
            'media',
            tryResolveFieldValue(decodeFieldText, ctx.sources, t.src) ?? '',
          );
          if (trackSrc === '' || trackRefusal.length > 0) return '';
          return voidEl('track', [
            ['kind', trackKindToken(t.kind)],
            ['src', trackSrc],
            ['srclang', t.srcLang],
            ['label', renderText(ctx.sources, t.label)],
            ['default', elected[i] === true],
          ]);
        })
        .join('');
      // The transcript renders as a disclosure BESIDE the transport, never
      // inside it: `<video>` / `<audio>` admit only source-ish children, so a
      // transcript placed there would be fallback content a browser never shows.
      // The disclosure carries the MEDIA's resolved label as its own accessible
      // name, so a reader meeting it out of context is told which recording it
      // transcribes.
      const withTranscript = (element: string): string => {
        if (display.spec.transcript === undefined) return element;
        const mediaLabel = renderText(ctx.sources, display.spec.label);
        const summary = textEl(
          'summary',
          [['class', 'fuaran-media-transcript-summary']],
          'Transcript',
        );
        const body = textEl(
          'div',
          [['class', 'fuaran-media-transcript-body']],
          renderText(ctx.sources, display.spec.transcript),
        );
        const details = el(
          'details',
          [
            ['class', 'fuaran-media-transcript'],
            ['aria-label', mediaLabel],
          ],
          summary + body,
        );
        return el('div', [['class', 'fuaran-media-group']], element + details);
      };
      if (display.spec.kind.$type === 'Audio') {
        // `el`, not `voidEl`: `<video>` / `<audio>` are NOT void elements. A
        // self-closed `<video …/>` leaves the parser inside the element and
        // swallows the rest of the document as its fallback content — the one
        // mistake here that produces a page that looks broken everywhere
        // EXCEPT the node that caused it.
        return withTranscript(
          el('audio', [['class', 'fuaran-media fuaran-media-audio'], ...shared], tracksHtml),
        );
      }
      const posterBinding = display.spec.kind.poster;
      const posterAttrs: Attr[] = [];
      if (posterBinding !== undefined) {
        const [safePoster, posterRefusal] = sanitizeUrlForEgress(
          ctx.egressPolicy,
          'media',
          tryResolveFieldValue(decodeFieldText, ctx.sources, posterBinding) ?? '',
        );
        if (safePoster !== '' && posterRefusal.length === 0)
          posterAttrs.push(['poster', safePoster]);
      }
      const autoplayAttrs: Attr[] = display.spec.kind.autoplay
        ? [
            ['autoplay', true],
            ['muted', true],
          ]
        : [];
      return withTranscript(
        el(
          'video',
          [
            ['class', 'fuaran-media fuaran-media-video'],
            ...shared,
            ...posterAttrs,
            ...autoplayAttrs,
          ],
          tracksHtml,
        ),
      );
    }

    // Phase 1120 — the `Tree` SSR floor, and it is NORMATIVE: a server rendering
    // of a tree is nested lists carrying the full ARIA tree vocabulary, with
    // `aria-expanded` reflecting the statically-resolvable expanded state and
    // exactly one row carrying `tabindex="0"`. There is NO SCRIPT at any point,
    // so the floor is what a reader with JavaScript off, or a client that has
    // not hydrated yet, actually gets: a complete, navigable, correctly-announced
    // hierarchy that simply does not toggle.
    //
    // Every structural decision is shared with the client leg through
    // `bindings.ts`, so the two cannot come apart: which rows are open, which row
    // is focusable, and what "visible" means are all computed there.
    case 'Tree': {
      const expandedKeyNamed = display.spec.expandedStateKey !== undefined;
      const expanded = readExpandedItems(ctx.sources, display.spec.expandedStateKey);
      const selected = readSelectedItem(ctx.sources, display.spec.selectionStateKey);
      const focusable = focusableTreeItem(expandedKeyNamed, expanded, selected, display.spec.items);
      const renderItems = (level: number, items: readonly TreeItem[]): string => {
        const setSize = items.length;
        return items
          .map((item, i) => {
            const isOpen = treeItemExpanded(expandedKeyNamed, expanded, item);
            const hasChildren = item.children.length > 0;
            const label = renderText(ctx.sources, item.label);
            const attrs: Attr[] = [
              ['class', 'fuaran-tree-item'],
              ['role', 'treeitem'],
              // The accessible name is STATED rather than computed from
              // contents, and that is deliberate: a treeitem OWNS its child
              // group, so a name derived from its subtree would read the whole
              // branch out as the row's own name. The string is byte-identical
              // to the visible label, so "label in name" holds.
              ['aria-label', label],
              ['aria-level', String(level)],
              ['aria-setsize', String(setSize)],
              ['aria-posinset', String(i + 1)],
              ['data-fuaran-tree-item', item.id],
              ['tabindex', String(item.id === focusable ? 0 : -1)],
            ];
            // `aria-expanded` is emitted ONLY on a row that HAS children. On a
            // leaf the attribute asserts a collapsed subtree that does not
            // exist, and assistive technology announces such a row as closed —
            // a reader told there is more when there is not.
            if (hasChildren) attrs.push(['aria-expanded', isOpen ? 'true' : 'false']);
            // `aria-selected` likewise appears only where a selection key is
            // named. Emitting `false` on every row of a tree that never selects
            // would declare a selectable widget with nothing selected.
            if (display.spec.selectionStateKey !== undefined)
              attrs.push(['aria-selected', item.id === selected ? 'true' : 'false']);
            const body =
              textEl('span', [['class', 'fuaran-tree-label']], label) +
              (isOpen
                ? el(
                    'ul',
                    [
                      ['class', 'fuaran-tree-group'],
                      ['role', 'group'],
                    ],
                    renderItems(level + 1, item.children),
                  )
                : '');
            return el('li', attrs, body);
          })
          .join('');
      };
      return el(
        'ul',
        [
          ['class', 'fuaran-tree'],
          ['role', 'tree'],
        ],
        renderItems(1, display.spec.items),
      );
    }

    case 'Embed': {
      const aspectClass =
        display.spec.aspectRatio === 'Natural'
          ? ''
          : display.spec.aspectRatio === 'Square'
            ? ' fuaran-embed-aspect-square'
            : display.spec.aspectRatio === 'FourThree'
              ? ' fuaran-embed-aspect-four-three'
              : display.spec.aspectRatio === 'ThreeTwo'
                ? ' fuaran-embed-aspect-three-two'
                : ' fuaran-embed-aspect-sixteen-nine';
      if (display.spec.srcDoc !== undefined) {
        return el('iframe', [
          ['class', 'fuaran-embed' + aspectClass],
          ['title', renderText(ctx.sources, display.spec.title)],
          ['sandbox', ''],
          ['loading', 'lazy'],
          ['referrerpolicy', 'strict-origin-when-cross-origin'],
          ['srcdoc', sanitizeEmbedSrcDoc(display.spec.srcDoc)],
          ...semanticAttrs,
        ]);
      }
      // Phase 1111 — the sandboxed third-party embed, structural parity with
      // both F# renderers. Four contract points, stated at length in
      // WIRE_FORMAT §3.6.8 and in the order they appear below: the `sandbox`
      // attribute emitted ALWAYS and EMPTY when nothing is granted (omitting it
      // on a permissionless embed would be the same markup as an unsandboxed
      // frame); the tokens in the vocabulary's DECLARATION order and
      // de-duplicated, so two documents naming the same set produce identical
      // markup whatever order they authored; fullscreen riding `allow` rather
      // than `sandbox`, because it is a permissions-policy directive and not a
      // sandbox token; and a refused `src` DROPPED entirely rather than pointed
      // at the refusal URL, because an iframe at that URL renders that page.
      const [embedSrc, embedEgressAttrs] = sanitizeEmbedSrcForEgress(
        ctx.egressPolicy,
        display.spec.src !== undefined
          ? (tryResolveFieldValue(decodeFieldText, ctx.sources, display.spec.src) ?? '')
          : '',
      );
      const has = (p: EmbedPermission): boolean => display.spec.permissions.includes(p);
      const sandboxTokens: string[] = [];
      if (has('AllowScripts')) sandboxTokens.push('allow-scripts');
      if (has('AllowSameOrigin')) sandboxTokens.push('allow-same-origin');
      if (has('AllowForms')) sandboxTokens.push('allow-forms');
      // `el`, not `voidEl`: `<iframe>` is NOT a void element, and a self-closed
      // one leaves the parser inside it — the `<video>` trap one kind over.
      return el('iframe', [
        ['class', 'fuaran-embed' + aspectClass],
        ['title', renderText(ctx.sources, display.spec.title)],
        ['sandbox', sandboxTokens.join(' ')],
        ['loading', 'lazy'],
        ['referrerpolicy', 'strict-origin-when-cross-origin'],
        ...(embedSrc === undefined ? [] : ([['src', embedSrc]] as Attr[])),
        ...(has('AllowFullscreen') ? ([['allow', 'fullscreen']] as Attr[]) : []),
        ...semanticAttrs,
        ...embedEgressAttrs,
      ]);
    }

    case 'List': {
      const items = display.spec.items
        .map((item) => textEl('li', [['class', 'fuaran-list-item']], renderText(ctx.sources, item)))
        .join('');
      return display.spec.ordered
        ? el('ol', [['class', 'fuaran-list fuaran-list-ordered']], items)
        : el('ul', [['class', 'fuaran-list fuaran-list-unordered']], items);
    }

    case 'Toast': {
      const isOpen = tryResolve(ctx.sources, display.spec.open) === true;
      const toneClass = toneVar(style.tone);
      const message = textEl(
        'span',
        [['class', 'fuaran-toast-message']],
        renderText(ctx.sources, display.spec.message),
      );
      const dismiss = display.spec.dismissable
        ? textEl(
            'button',
            [
              ['class', 'fuaran-toast-dismiss'],
              ['type', 'button'],
              ['aria-label', 'Dismiss'],
            ],
            '×',
          )
        : '';
      const attrs: Attr[] = [
        ['class', `fuaran-toast fuaran-toast-${toneClass}`],
        ['role', 'status'],
        ['aria-live', 'polite'],
      ];
      if (!isOpen) attrs.push(['hidden', true]);
      return el('div', attrs, message + dismiss);
    }

    case 'CodeBlock': {
      // Phase 290 — DETERMINISTIC <pre><code> (HTML-escaped, NO markdown
      // library), byte-identical SSR↔CSR. Phase 1854 — a language with a grammar
      // (F*, F#) gets the deterministic highlighting tier from the shared
      // `codeHighlight` builder (class-only `tok-*` spans, marked
      // `data-highlighted="deterministic"`); any other language keeps its escaped
      // text. A richer client-only highlighter keyed on `language-{x}` stays
      // outside parity. See fuaran-dotnet/docs/CODE-HIGHLIGHT.md.
      const spec = display.spec;
      const highlighted = codeHighlight(spec.language, spec.code);
      const containerClass = spec.lineNumbers
        ? 'fuaran-codeblock fuaran-codeblock-numbered'
        : 'fuaran-codeblock';
      const copy = spec.copyable
        ? textEl(
            'button',
            [
              ['class', 'fuaran-codeblock-copy'],
              ['type', 'button'],
              ['aria-label', 'Copy'],
            ],
            'Copy',
          )
        : '';
      const code = el(
        'pre',
        [['class', 'fuaran-codeblock-pre']],
        highlighted !== null
          ? el(
              'code',
              [
                ['class', `fuaran-codeblock-code language-${spec.language}`],
                ['data-highlighted', CODE_HIGHLIGHT_TIER],
              ],
              highlighted,
            )
          : textEl(
              'code',
              [['class', `fuaran-codeblock-code language-${spec.language}`]],
              spec.code,
            ),
      );
      const attrs: Attr[] = [
        ['class', containerClass],
        ['data-language', spec.language],
      ];
      if (spec.highlightLines.length > 0) {
        attrs.push(['data-highlight-lines', spec.highlightLines.join(',')]);
      }
      return el('div', attrs, copy + code);
    }

    case 'Math': {
      // Phase 658 — DETERMINISTIC native MathML for the closed subset (real
      // superscripts, no JS), else the raw escaped-source span. Byte-identical
      // to the client renderer via the shared `mathMl` builder. KaTeX upgrades
      // either shape client-only (targets the `.fuaran-math` container), outside
      // parity. See fuaran-dotnet/docs/MATH-DEGRADATION.md.
      const spec = display.spec;
      const markup = mathMl(spec.source, spec.display);
      const isBlock = spec.display === 'Block';
      const attrs: Attr[] = [
        ['class', isBlock ? 'fuaran-math fuaran-math-block' : 'fuaran-math fuaran-math-inline'],
        ['data-math-display', isBlock ? 'block' : 'inline'],
        ['data-fuaran-math-src', spec.source],
      ];
      const inner =
        markup !== null ? markup : textEl('span', [['class', 'fuaran-math-source']], spec.source);
      return el(isBlock ? 'div' : 'span', attrs, inner);
    }
  }
};

const renderMetric = (
  ctx: ServerContext,
  nodeId: string,
  state: StateBehaviour<unknown>,
  style: SemanticStyle,
  spec: Extract<DisplayKind, { kind: 'Metric' }>['spec'],
): string => {
  // Phase 632 — the Metric value is a scalar slot: a `Binding.Transform`
  // resolves to its 1×1 result cell (a global aggregate / row-field lookup).
  // Phase 2209 — its bound field rides the same evaluation (WIRE_FORMAT §3.6.27).
  const { resolution, field } = resolveScalarWithFieldWith(cellToFloat, ctx.sources, spec.value);
  if (resolution.kind === 'NotResolved' && state.onLoading !== undefined) {
    return renderNode(ctx, state.onLoading);
  }
  if (resolution.kind === 'Errored' && state.onError !== undefined) {
    return renderNode(ctx, state.onError(bindingResolutionError(nodeId, resolution.message)));
  }
  const valueText = resolvedValueText(resolution, spec.format, ctx.sources.locale ?? '');
  const parts = [
    ...(spec.icon !== undefined ? [iconHook('fuaran-metric-icon', spec.icon)] : []),
    textEl(
      'div',
      [['class', 'fuaran-metric-label']],
      fieldCaption(field, renderText(ctx.sources, spec.label)),
    ),
    textEl(
      'div',
      [['class', 'fuaran-metric-value']],
      // Only a READ value carries the unit: the em-dash and the sentinels say no value was read.
      resolution.kind === 'Resolved'
        ? withUnit(valueUnit(spec.format, field), valueText)
        : valueText,
    ),
  ];
  if (spec.trend !== undefined) {
    // Phase 867 — mirrors the client renderer byte-for-byte: the trend element
    // carries a SENTIMENT (sign, and from Part B the declared polarity), not an
    // unconditional success class. `tone` still colours the tile alone.
    const t = tryResolveScalarFloat(ctx.sources, spec.trend);
    if (t === undefined) {
      parts.push(textEl('div', [['class', 'fuaran-metric-trend']], ''));
    } else {
      const [sentiment, glyph] = trendSentiment(spec.trendPolarity, t);
      parts.push(
        el(
          'div',
          [['class', `fuaran-metric-trend fuaran-metric-trend-${sentiment}`]],
          textEl(
            'span',
            [
              ['class', 'fuaran-metric-trend-glyph'],
              ['role', 'img'],
              ['aria-label', sentiment],
            ],
            glyph,
          ) +
            escapeText(
              formatNumber(spec.trendFormat ?? { kind: 'None' }, t, ctx.sources.locale ?? ''),
            ),
        ),
      );
    }
  }
  // Phase 2472 — each further comparison is one more trend line, under its own
  // polarity, with its label after the figure (mirrors the client renderer).
  for (const c of spec.comparisons) {
    const v = tryResolveScalarFloat(ctx.sources, c.value);
    if (v === undefined) {
      parts.push(textEl('div', [['class', 'fuaran-metric-trend']], ''));
      continue;
    }
    const [sentiment, glyph] = trendSentiment(c.polarity, v);
    parts.push(
      el(
        'div',
        [['class', `fuaran-metric-trend fuaran-metric-trend-${sentiment}`]],
        textEl(
          'span',
          [
            ['class', 'fuaran-metric-trend-glyph'],
            ['role', 'img'],
            ['aria-label', sentiment],
          ],
          glyph,
        ) +
          escapeText(
            `${formatNumber(c.format, v, ctx.sources.locale ?? '')} ${renderText(ctx.sources, c.label)}`,
          ),
      ),
    );
  }
  if (spec.subtext !== undefined) {
    parts.push(
      textEl('div', [['class', 'fuaran-metric-subtext']], renderText(ctx.sources, spec.subtext)),
    );
  }
  return el(
    'div',
    [['class', `fuaran-metric fuaran-metric-${toneVar(style.tone)}`]],
    parts.join(''),
  );
};

const renderCallout = (
  ctx: ServerContext,
  style: SemanticStyle,
  spec: Extract<DisplayKind, { kind: 'Callout' }>['spec'],
): string => {
  const icon = spec.icon !== undefined ? iconHook('fuaran-callout-icon', spec.icon) : '';
  const heading =
    spec.heading !== undefined
      ? textEl('div', [['class', 'fuaran-callout-heading']], renderText(ctx.sources, spec.heading))
      : '';
  const body = textEl(
    'div',
    [['class', 'fuaran-callout-body']],
    renderText(ctx.sources, spec.body),
  );
  const dismiss = spec.dismissable
    ? textEl(
        'button',
        [
          ['class', 'fuaran-callout-dismiss'],
          ['aria-label', 'Dismiss'],
        ],
        '×',
      )
    : '';
  return el(
    'div',
    [['class', `fuaran-callout fuaran-callout-${toneVar(style.tone)}`]],
    icon + heading + body + dismiss,
  );
};

const renderProgress = (
  ctx: ServerContext,
  // Phase 1545 — the node's own id, so the strict-mode class for the fill is
  // the one the F# server renderer derives for the same node.
  nodeId: string,
  state: StateBehaviour<unknown>,
  style: SemanticStyle,
  spec: Extract<DisplayKind, { kind: 'Progress' }>['spec'],
): string => {
  const resolution = resolveHeld(ctx.sources, spec.fraction);
  if (resolution.kind === 'NotResolved' && state.onLoading !== undefined) {
    return renderNode(ctx, state.onLoading);
  }
  if (resolution.kind === 'Errored' && state.onError !== undefined) {
    return renderNode(ctx, state.onError(bindingResolutionError(nodeId, resolution.message)));
  }
  const fraction = resolution.kind === 'Resolved' ? resolution.value : 0;
  const indeterminate = spec.indeterminate ? ' fuaran-progress-indeterminate' : '';
  const label =
    spec.label !== undefined
      ? textEl('div', [['class', 'fuaran-progress-label']], renderText(ctx.sources, spec.label))
      : '';
  const progress = cspStyle(
    ctx,
    nodeId,
    'progress-fill',
    cspDeclarations.progressFill(fraction),
    `width:${fraction * 100}%`,
  );
  const fill = el('div', [
    ['class', `fuaran-progress-fill${progress.classSuffix}`],
    ...progress.styleAttrs,
  ]);
  const bar = el('div', [['class', 'fuaran-progress-bar']], fill);
  const caveat =
    spec.caveat !== undefined
      ? textEl('div', [['class', 'fuaran-progress-caveat']], renderText(ctx.sources, spec.caveat))
      : '';
  return el(
    'div',
    [['class', `fuaran-progress fuaran-progress-${toneVar(style.tone)}${indeterminate}`]],
    label + bar + caveat,
  );
};

const renderLabelValueRow = (
  ctx: ServerContext,
  nodeId: string,
  state: StateBehaviour<unknown>,
  style: SemanticStyle,
  spec: Extract<DisplayKind, { kind: 'LabelValueRow' }>['spec'],
): string => {
  // Phase 632 — a scalar slot: Transform resolves to its 1×1 result cell.
  const resolution = resolveScalarFloat(ctx.sources, spec.value);
  if (resolution.kind === 'NotResolved' && state.onLoading !== undefined) {
    return renderNode(ctx, state.onLoading);
  }
  if (resolution.kind === 'Errored' && state.onError !== undefined) {
    return renderNode(ctx, state.onError(bindingResolutionError(nodeId, resolution.message)));
  }
  const emphasisSuffix = style.emphasis === 'Loud' ? ' fuaran-label-value-row-emphasis' : '';
  const help =
    spec.help !== undefined
      ? textEl(
          'span',
          [['class', 'fuaran-label-value-row-help']],
          renderText(ctx.sources, spec.help),
        )
      : '';
  const labelBlock = el(
    'div',
    [['class', 'fuaran-label-value-row-label-block']],
    textEl(
      'span',
      [['class', 'fuaran-label-value-row-label']],
      renderText(ctx.sources, spec.label),
    ) + help,
  );
  const value = textEl(
    'span',
    [['class', 'fuaran-label-value-row-value']],
    resolvedValueText(resolution, spec.format, ctx.sources.locale ?? ''),
  );
  return el('div', [['class', `fuaran-label-value-row${emphasisSuffix}`]], labelBlock + value);
};

// Phase 1099 — the bespoke polyline builder is retired, parity-locked with the
// client renderer: the SAME `tryLowerSparkline` + `drawingSvg` pair the client
// arm calls, so the two tiers emit identical bytes by construction — the journey
// `Drawing` took at Phase 525 and each lowered `ChartKind` arm has taken since.
// This tier and the client tier each carried a hand-written copy of one scaling
// algorithm, in one repo, next door to a `Drawing` arm that had shared its
// builder since 525.
//
// The `fuaran-sparkline` class is the CONTAINER's — the hook the reference
// stylesheet sizes and colours — and the picture inside it is the shared
// builder's `fuaran-drawing` root. The em-dash branch survives for the
// UNRESOLVED or EMPTY series only: a readable, deterministic stand-in rather
// than a blank, exactly as before.
// Phase 2434 — and for every sparkline when the host registered no chart
// lowering, the same element the client tier renders then.
const renderSparkline = (
  ctx: ServerContext,
  spec: Extract<DisplayKind, { kind: 'Sparkline' }>['spec'],
): string => {
  // Phase 1704 — `floatSeries` rather than `asArray<number>`: §24.7 reads a
  // host-fed series ELEMENT-WISE against a closed accept set, where the type
  // assertion let JavaScript's own coercion decide what a string element meant.
  const charts = registeredCharts();
  const drawing =
    charts === null
      ? null
      : charts.tryLowerSparkline(floatSeries(tryResolve(ctx.sources, spec.source)));
  if (drawing === null) {
    return textEl('div', [['class', 'fuaran-sparkline fuaran-sparkline-empty']], EM_DASH);
  }
  return el('div', [['class', 'fuaran-sparkline']], drawingSvg(ctx.sources, drawing));
};

// ─── Inputs (inert — no dispatch server-side) ─────────────────────────────────

const renderInput = (
  ctx: ServerContext,
  parentNodeId: string,
  style: SemanticStyle,
  input: InputKind<unknown>,
  // Phase 951 — the node's a11y projection, for Button alone; `[]` everywhere else.
  semanticAttrs: readonly Attr[] = [],
): string => {
  switch (input.kind) {
    case 'Button':
      return renderButton(ctx, style, input.spec, semanticAttrs);
    case 'Toggle':
      return renderToggle(ctx, input.spec);
    case 'Select':
      return renderSelect(ctx, input.spec);
    case 'Form':
      return renderForm(ctx, input.spec);
    case 'Filters':
      return renderFilters(ctx, input.specs);
    case 'FileUpload':
      return renderFileUpload(ctx, input.spec);
  }
};

const renderToggle = (
  ctx: ServerContext,
  spec: Extract<InputKind<unknown>, { kind: 'Toggle' }>['spec'],
): string => {
  const current = tryResolve(ctx.sources, spec.value) === true;
  const isDisabled =
    spec.disabled !== undefined ? tryResolve(ctx.sources, spec.disabled) === true : false;
  const isSwitch = (spec.appearance ?? 'Switch') === 'Switch';
  const appearanceClass = isSwitch ? 'fuaran-toggle-switch' : 'fuaran-toggle-checkbox';
  const attrs: Attr[] = [
    ['class', 'fuaran-toggle-input'],
    ['type', 'checkbox'],
  ];
  if (isSwitch) {
    attrs.push(['role', 'switch'], ['aria-checked', current ? 'true' : 'false']);
  }
  if (current) attrs.push(['checked', true]);
  if (isDisabled) attrs.push(['disabled', true]);
  const label = renderText(ctx.sources, spec.label);
  return el(
    'label',
    [['class', `fuaran-toggle ${appearanceClass}`]],
    voidEl('input', attrs) + textEl('span', [['class', 'fuaran-toggle-label']], label),
  );
};

const menuItemToneClass = (tone: ToneVariant | undefined): string =>
  tone === undefined || tone === 'Default'
    ? 'fuaran-button-menu-item'
    : `fuaran-button-menu-item fuaran-button-menu-item-${tone.toLowerCase()}`;

const renderButton = (
  ctx: ServerContext,
  style: SemanticStyle,
  spec: Extract<InputKind<unknown>, { kind: 'Button' }>['spec'],
  // Phase 951 — the node's a11y projection, emitted on the <button> itself.
  semanticAttrs: readonly Attr[] = [],
): string => {
  // Phase 2290 / 2384 R1 — the unwired cue is a client-only runtime decoration;
  // SSR serves the variant class, author tooltip, data-fuaran-commit, semanticAttrs, disabled.
  const variantClass = buttonVariantClass(style.appearance, style.tone);
  const className = `fuaran-button fuaran-button-${variantClass}`;
  const tooltip = spec.tooltip !== undefined ? renderText(ctx.sources, spec.tooltip) : undefined;
  const isDisabled =
    spec.disabled !== undefined ? tryResolve(ctx.sources, spec.disabled) === true : false;
  const label = renderText(ctx.sources, spec.label);
  const menu = spec.menu ?? [];

  if (menu.length === 0) {
    const attrs: Attr[] = [['class', className]];
    if (tooltip !== undefined) attrs.push(['title', tooltip]);
    if (spec.onClick !== undefined && spec.onClick.kind === 'CommitLocal') {
      attrs.push(['data-fuaran-commit', spec.onClick.nodeId]);
    }
    // Phase 951 — before `disabled`, matching the F# server renderer's order.
    attrs.push(...semanticAttrs);
    if (isDisabled) attrs.push(['disabled', true]);
    // Icon-bearing buttons lead with the uniform icon hook; icon-less buttons
    // keep the plain text shape (markup unchanged for existing trees).
    return spec.icon !== undefined
      ? el('button', attrs, iconHook('fuaran-button-icon', spec.icon) + escapeText(label))
      : textEl('button', attrs, label);
  }

  // Phase 3341 (D118; WIRE_FORMAT §3.6.54) — deterministic zero-JS `<details>`
  // disclosure floor matching F# `ElementPlan.InputPlan.button` byte-for-byte.
  const chevronHtml = textEl(
    'span',
    [
      ['class', 'fuaran-button-menu-chevron'],
      ['aria-hidden', 'true'],
    ],
    '\u25BE',
  );
  const itemsHtml = menu
    .map((item, index) => {
      const itemLabel = renderText(ctx.sources, item.label);
      const itemDisabled = isDisabled || item.disabled === true;
      const itemAttrs: Attr[] = [
        ['class', menuItemToneClass(item.tone)],
        ['type', 'button'],
        ['role', 'menuitem'],
        ['data-menu-index', String(index)],
      ];
      if (item.action.kind === 'CommitLocal') {
        itemAttrs.push(['data-fuaran-commit', item.action.nodeId]);
      }
      if (itemDisabled) {
        itemAttrs.push(['aria-disabled', 'true'], ['disabled', true]);
      }
      return item.icon !== undefined
        ? el('button', itemAttrs, iconHook('fuaran-button-icon', item.icon) + escapeText(itemLabel))
        : textEl('button', itemAttrs, itemLabel);
    })
    .join('');
  const menuListHtml = el(
    'div',
    [
      ['class', 'fuaran-button-menu-list'],
      ['role', 'menu'],
    ],
    itemsHtml,
  );

  if (spec.onClick === undefined) {
    const detailsAttrs: Attr[] = [
      [
        'class',
        isDisabled ? 'fuaran-button-menu fuaran-button-menu-disabled' : 'fuaran-button-menu',
      ],
    ];
    if (isDisabled) detailsAttrs.push(['aria-disabled', 'true']);

    const summaryAttrs: Attr[] = [['class', `${className} fuaran-button-menu-trigger`]];
    if (tooltip !== undefined) summaryAttrs.push(['title', tooltip]);
    summaryAttrs.push(...semanticAttrs);
    if (isDisabled) summaryAttrs.push(['aria-disabled', 'true'], ['tabindex', '-1']);

    const summaryInner =
      (spec.icon !== undefined ? iconHook('fuaran-button-icon', spec.icon) : '') +
      escapeText(label) +
      chevronHtml;
    return el('details', detailsAttrs, el('summary', summaryAttrs, summaryInner) + menuListHtml);
  }

  const primaryAttrs: Attr[] = [
    ['class', `${className} fuaran-button-split-primary`],
    ['type', 'button'],
  ];
  if (tooltip !== undefined) primaryAttrs.push(['title', tooltip]);
  if (spec.onClick.kind === 'CommitLocal') {
    primaryAttrs.push(['data-fuaran-commit', spec.onClick.nodeId]);
  }
  primaryAttrs.push(...semanticAttrs);
  if (isDisabled) primaryAttrs.push(['disabled', true]);
  const primaryHtml =
    spec.icon !== undefined
      ? el('button', primaryAttrs, iconHook('fuaran-button-icon', spec.icon) + escapeText(label))
      : textEl('button', primaryAttrs, label);

  const moreLabel = label.trim() === '' ? 'More actions' : `More actions for ${label}`;
  const summaryAttrs: Attr[] = [
    ['class', `${className} fuaran-button-menu-trigger fuaran-button-split-trigger`],
    ['aria-label', moreLabel],
  ];
  if (isDisabled) summaryAttrs.push(['aria-disabled', 'true'], ['tabindex', '-1']);

  const detailsAttrs: Attr[] = [['class', 'fuaran-button-menu']];
  if (isDisabled) detailsAttrs.push(['aria-disabled', 'true']);
  const disclosureHtml = el(
    'details',
    detailsAttrs,
    el('summary', summaryAttrs, chevronHtml) + menuListHtml,
  );

  const splitAttrs: Attr[] = [
    [
      'class',
      isDisabled ? 'fuaran-button-split fuaran-button-menu-disabled' : 'fuaran-button-split',
    ],
    ['role', 'group'],
  ];
  if (isDisabled) splitAttrs.push(['aria-disabled', 'true']);
  return el('div', splitAttrs, primaryHtml + disclosureHtml);
};

/** The list a slot of options or chosen values holds; empty where it holds no such list, as the
 * rows of a calculation are not (Phase 3306). */
const listOf = <T>(ctx: ServerContext, source: Binding<readonly T[]>): readonly T[] =>
  asArray<T>(tryResolveFieldValue((held) => held as readonly T[], ctx.sources, source));

const renderSelect = (
  ctx: ServerContext,
  spec: Extract<InputKind<unknown>, { kind: 'Select' }>['spec'],
): string => {
  const options = listOf(ctx, spec.source);
  const isDisabled =
    spec.disabled !== undefined ? tryResolve(ctx.sources, spec.disabled) === true : false;
  const label = textEl(
    'span',
    [['class', 'fuaran-select-label']],
    renderText(ctx.sources, spec.label),
  );
  const placeholder =
    spec.placeholder !== undefined
      ? textEl('option', [['value', '']], renderText(ctx.sources, spec.placeholder))
      : '';
  const selectedRaw =
    !spec.multiple && spec.value !== undefined ? tryResolve(ctx.sources, spec.value) : undefined;
  const selectedSingle =
    typeof selectedRaw === 'string' && selectedRaw !== '' ? selectedRaw : undefined;
  const selectedMulti = spec.multiple
    ? new Set(spec.values !== undefined ? listOf(ctx, spec.values) : [])
    : undefined;
  const option = (o: SelectOption): string => {
    const isSelected = spec.multiple ? selectedMulti!.has(o.value) : o.value === selectedSingle;
    return textEl(
      'option',
      [
        ['value', o.value],
        ['selected', isSelected ? 'selected' : undefined],
      ],
      renderText(ctx.sources, o.label),
    );
  };
  // Phase 2571 — option groups (WIRE_FORMAT §3.6.30): one `<optgroup>` per group
  // in list order, holding the options it names in `source` order, then the
  // options no group names, ungrouped. No groups: the flat list as before.
  const groups = spec.groups ?? [];
  const named = new Set(groups.flatMap((g) => g.values));
  const opts =
    groups.length === 0
      ? options.map(option).join('')
      : groups
          .map((g) =>
            el(
              'optgroup',
              [['label', g.label]],
              options
                .filter((o) => g.values.includes(o.value))
                .map(option)
                .join(''),
            ),
          )
          .join('') +
        options
          .filter((o) => !named.has(o.value))
          .map(option)
          .join('');
  // Phase 291 / 2384 R2-R3 — multi-select serves `multiple` + chosen options
  // `selected="selected"` with no placeholder; single-select serves chosen option `selected="selected"`.
  const control = spec.multiple
    ? el(
        'select',
        [
          ['class', 'fuaran-select-control'],
          ['multiple', true],
          ['disabled', isDisabled],
        ],
        opts,
      )
    : el(
        'select',
        [
          ['class', 'fuaran-select-control'],
          ['disabled', isDisabled],
        ],
        placeholder + opts,
      );
  return el('label', [['class', 'fuaran-select']], label + control);
};

const renderForm = (
  ctx: ServerContext,
  spec: Extract<InputKind<unknown>, { kind: 'Form' }>['spec'],
): string => {
  const fields = spec.fields.map((f) => renderFormField(ctx, f)).join('');
  const submit = textEl(
    'button',
    [
      ['class', 'fuaran-form-submit'],
      ['type', 'submit'],
    ],
    renderText(ctx.sources, spec.submitLabel),
  );
  const body = fields + submit;
  const children =
    spec.disabled !== undefined
      ? el(
          'fieldset',
          [
            ['class', 'fuaran-form-fieldset'],
            ['disabled', tryResolve(ctx.sources, spec.disabled) === true],
          ],
          body,
        )
      : body;
  return el('form', [['class', 'fuaran-form']], children);
};

const renderFormField = (ctx: ServerContext, field: FormField<unknown>): string => {
  const labelText = renderText(ctx.sources, field.label);
  const labelWithRequired = field.required ? `${labelText} *` : labelText;
  const isDisabled =
    field.disabled !== undefined ? tryResolve(ctx.sources, field.disabled) === true : false;
  const label = textEl(
    'label',
    [
      ['class', 'fuaran-form-label'],
      ['for', field.id],
    ],
    labelWithRequired,
  );
  const control = renderFormControl(ctx, field);
  const help =
    field.help !== undefined
      ? textEl('div', [['class', 'fuaran-form-help']], renderText(ctx.sources, field.help))
      : '';
  return el(
    'div',
    [['class', isDisabled ? 'fuaran-form-field fuaran-field-disabled' : 'fuaran-form-field']],
    label + control + help,
  );
};

// Phase 864 — the static/SSR obligation from WIRE_FORMAT's rule table: project
// the declared rule into the platform's OWN constraint attributes so the browser
// enforces it. This tier emits no script and drives no document, so the browser
// is the only enforcer it has, which makes the projection the whole obligation
// rather than a convenience.
//
// RECORDED KNOWN LIMIT — `rule.compare` has NO HTML equivalent. There is no
// attribute that says "this field must be >= that field", so a static page
// cannot enforce a cross-field predicate at all. It is emitted as a
// `data-fuaran-field-compare` DECLARATION, matching the F# reference host's
// spelling exactly, so a reader can see the constraint was not silently
// dropped — and it is explicitly NOT claimed as coverage: no platform machinery
// reads that attribute. `compare` is enforced by a rendering host's submit gate
// and, non-bypassably, by the server-side re-check on submit.
const ruleAttrs = (rule: FieldRule | undefined, includePattern: boolean): Attr[] => {
  if (rule === undefined) return [];
  const attrs: Attr[] = [];
  if (includePattern && rule.pattern !== undefined) attrs.push(['pattern', rule.pattern]);
  if (rule.minLength !== undefined) attrs.push(['minlength', rule.minLength]);
  if (rule.maxLength !== undefined) attrs.push(['maxlength', rule.maxLength]);
  if (rule.compare !== undefined)
    attrs.push([
      'data-fuaran-field-compare',
      `${rule.compare.op}:${rule.compare.against.kind === 'State' ? rule.compare.against.key : ''}`,
    ]);
  return attrs;
};

const renderFormControl = (
  ctx: ServerContext,
  field: FormField<unknown>,
  filterName?: string,
): string => {
  const k = field.kind;
  const isDisabled =
    field.disabled !== undefined ? tryResolve(ctx.sources, field.disabled) === true : false;
  const disabledAttr: Attr[] = isDisabled ? [['disabled', true]] : [];
  const ariaDisabledAttr: Attr[] = isDisabled ? [['aria-disabled', 'true']] : [];
  const identAttrs: Attr[] =
    filterName !== undefined
      ? [['data-filter-name', filterName]]
      : [
          ['id', field.id],
          ['data-fuaran-field', field.id],
        ];
  switch (k.kind) {
    case 'Text': {
      const current = String(tryResolveFieldValue(decodeFieldText, ctx.sources, k.value) ?? '');
      const inputType = field.rule?.format ?? 'text';
      return voidEl('input', [
        ['class', 'fuaran-form-input'],
        // `rule.format` chooses the input TYPE — the accepted set's HTML
        // projection, not a second declaration of the same thing.
        ['type', inputType],
        ...identAttrs,
        ['required', field.required],
        ...(inputType === 'password'
          ? ([
              ['autocomplete', 'off'],
              ['spellcheck', 'false'],
            ] as Attr[])
          : []),
        ...ruleAttrs(field.rule, true),
        ['value', current],
        ...disabledAttr,
      ]);
    }
    case 'Number': {
      const current = tryResolveFieldValue(decodeFieldNumber, ctx.sources, k.value) ?? 0;
      return voidEl('input', [
        ['class', 'fuaran-form-input'],
        ['type', 'number'],
        ...identAttrs,
        ['required', field.required],
        ...ruleAttrs(field.rule, true),
        ['value', String(current)],
        ...disabledAttr,
      ]);
    }
    case 'RangedNumber': {
      const current = tryResolveFieldValue(decodeFieldNumber, ctx.sources, k.value) ?? 0;
      const attrs: Attr[] = [
        ['class', 'fuaran-form-input'],
        ['type', 'number'],
        ...identAttrs,
        ['required', field.required],
        ...ruleAttrs(field.rule, true),
        ['value', String(current)],
      ];
      if (k.constraints.min !== undefined) attrs.push(['min', k.constraints.min]);
      if (k.constraints.max !== undefined) attrs.push(['max', k.constraints.max]);
      if (k.constraints.step !== undefined) attrs.push(['step', k.constraints.step]);
      attrs.push(...disabledAttr);
      return voidEl('input', attrs);
    }
    case 'Slider': {
      const raw = tryResolve(ctx.sources, k.value) ?? k.min;
      const clamped = !Number.isFinite(raw) ? k.min : Math.min(k.max, Math.max(k.min, raw));
      const attrs: Attr[] = [
        [
          'class',
          filterName !== undefined
            ? 'fuaran-filter-input fuaran-field-slider'
            : 'fuaran-field-slider',
        ],
        ['type', 'range'],
        ...identAttrs,
        ...(filterName === undefined ? [['required', field.required] as Attr] : []),
        ['min', k.min],
        ['max', k.max],
      ];
      if (k.step !== undefined) attrs.push(['step', k.step]);
      attrs.push(['aria-valuemin', k.min]);
      attrs.push(['aria-valuemax', k.max]);
      attrs.push(['aria-valuenow', clamped]);
      if (k.unit !== undefined && k.unit.trim() !== '') {
        attrs.push(['aria-valuetext', `${clamped} ${k.unit}`]);
        attrs.push(['data-fuaran-slider-unit', k.unit]);
      }
      if (filterName === undefined) {
        attrs.push(...ruleAttrs(field.rule, true));
      }
      attrs.push(['value', String(clamped)]);
      attrs.push(...disabledAttr);
      return voidEl('input', attrs);
    }
    case 'Range': {
      // 0.2.0 — dual-thumb numeric range (absorbed FilterKind.RangeFilter).
      // The pair is decoded whatever the binding: a filter slot or a State key
      // may hold either pair spelling, one end alone, or a value that is no pair.
      const [minV = '', maxV = ''] = rangeHeld(tryResolve(ctx.sources, k.value));
      const boundAttrs: Attr[] = [];
      if (k.constraints?.min !== undefined) boundAttrs.push(['min', k.constraints.min]);
      if (k.constraints?.max !== undefined) boundAttrs.push(['max', k.constraints.max]);
      if (k.constraints?.step !== undefined) boundAttrs.push(['step', k.constraints.step]);
      return el(
        'span',
        filterName !== undefined
          ? [
              ['class', 'fuaran-field-range'],
              ['data-filter-name', filterName],
            ]
          : [['class', 'fuaran-field-range']],
        voidEl('input', [
          ['type', 'number'],
          ['class', 'fuaran-form-input fuaran-field-range-min'],
          ...(filterName === undefined ? identAttrs : []),
          ['value', String(minV)],
          ...boundAttrs,
          ...ruleAttrs(field.rule, true),
          ...disabledAttr,
        ]) +
          textEl('span', [['class', 'fuaran-field-range-sep']], '–') +
          voidEl('input', [
            ['type', 'number'],
            ['class', 'fuaran-form-input fuaran-field-range-max'],
            ['value', String(maxV)],
            ...boundAttrs,
            ...disabledAttr,
          ]),
      );
    }
    case 'Checkbox': {
      const current = tryResolve(ctx.sources, k.value) ?? false;
      return voidEl('input', [
        ['class', 'fuaran-form-checkbox'],
        ['type', 'checkbox'],
        ...identAttrs,
        ['checked', current === true],
        ...ruleAttrs(field.rule, true),
        ...disabledAttr,
      ]);
    }
    // Phase 766 — the switch affordance. role/aria-checked must be in the
    // SERVER HTML: a switch that only becomes one after hydration is announced
    // wrongly on first paint, and never at all in a static render.
    case 'Toggle': {
      const current = tryResolve(ctx.sources, k.value) ?? false;
      return voidEl('input', [
        ['class', 'fuaran-form-toggle'],
        ['type', 'checkbox'],
        ['role', 'switch'],
        ['aria-checked', current === true ? 'true' : 'false'],
        ...identAttrs,
        ['checked', current === true],
        ...disabledAttr,
      ]);
    }
    case 'Choice': {
      const opts = listOf(ctx, k.options);
      const rawCurrent = tryResolve(ctx.sources, k.value);
      const current = typeof rawCurrent === 'string' && rawCurrent !== '' ? rawCurrent : undefined;
      const placeholderSelected = filterName === undefined && current === undefined;
      const optionsHtml =
        textEl(
          'option',
          [
            ['value', ''],
            ['selected', placeholderSelected ? 'selected' : undefined],
          ],
          EM_DASH,
        ) +
        opts
          .map((o) =>
            textEl(
              'option',
              [
                ['value', o.value],
                ['selected', o.value === current ? 'selected' : undefined],
              ],
              renderText(ctx.sources, o.label),
            ),
          )
          .join('');
      return el(
        'select',
        [
          ['class', 'fuaran-form-select'],
          ...identAttrs,
          ['required', field.required],
          ...disabledAttr,
        ],
        optionsHtml,
      );
    }
    case 'TextArea': {
      const current = String(tryResolveFieldValue(decodeFieldText, ctx.sources, k.value) ?? '');
      return textEl(
        'textarea',
        [
          ['class', 'fuaran-form-textarea'],
          ...identAttrs,
          ['required', field.required],
          ['rows', k.rows],
          // A textarea has a length and no input type, and HTML gives it no
          // `pattern` either — so the length pair only. FUARAN100 warns an
          // author who declares the others on this control.
          ...ruleAttrs(field.rule, false),
          ...disabledAttr,
        ],
        current,
      );
    }
    case 'SegmentedChoice':
      return renderSegmentedChoiceCore(
        ctx,
        filterName ?? field.id,
        k.options,
        k.value,
        k.orientation,
        filterName !== undefined ? 'data-filter-name' : 'data-fuaran-field',
        filterName !== undefined ? 'data-filter-value' : undefined,
        isDisabled,
      );
    // Phase 1113 — THE SSR FLOOR FOR A COMBOBOX, and it is not an approximation
    // of the client widget: a native `<input list>` bound to a `<datalist>` IS a
    // combobox to the user agent, which supplies the popup, the filtering, the
    // keyboard interaction and the accessibility semantics itself, with no
    // script. NO HAND-WRITTEN ARIA is emitted — a static `aria-expanded="false"`
    // that can never become `true` would replace the user agent's own correct
    // semantics with a claim inert markup cannot keep.
    //
    // RECORDED KNOWN LIMIT — `allowFreeText: false` is NOT enforced here and
    // cannot be: a `<datalist>` is a suggestion list, not a constraint. The
    // declaration rides `data-fuaran-combobox-constrained` so a reader can see
    // it was not silently dropped, and it is NOT claimed as coverage; the
    // enforcement is the host's server-side re-check on submit.
    case 'Combobox': {
      const listId = `${field.id}-options`;
      const opts = listOf(ctx, k.options);
      const current = String(tryResolveFieldValue(decodeFieldText, ctx.sources, k.value) ?? '');
      const optionsHtml = opts
        .map((o) => textEl('option', [['value', o.value]], renderText(ctx.sources, o.label)))
        .join('');
      const input = voidEl('input', [
        ['class', 'fuaran-form-field-control fuaran-combobox-input'],
        ...identAttrs,
        ['type', 'text'],
        ['list', listId],
        // The browser's own history dropdown would otherwise compete with the
        // datalist popup for the same gesture.
        ['autocomplete', 'off'],
        ['data-fuaran-combobox-constrained', k.allowFreeText ? 'false' : 'true'],
        ['required', field.required],
        ['value', current],
        ...disabledAttr,
      ]);
      return el(
        'span',
        [['class', 'fuaran-combobox'], ...ariaDisabledAttr],
        input + el('datalist', [['id', listId]], optionsHtml),
      );
    }
    // Phase 1121 — THE SSR FLOOR FOR A TOKEN FIELD IS ONE TEXT INPUT, and it is
    // not an approximation of the client's chip row so much as the only honest
    // thing this medium can render. A chip row is BUILT by a keystroke handler:
    // zero-JS there is no gesture that adds a chip, none that removes one, and a
    // row of static chips with dead remove buttons would be an affordance inert
    // markup cannot honour.
    //
    // TWO RECORDED KNOWN LIMITS, neither claimed as coverage.
    //   1. A token CONTAINING A COMMA does not survive the projection — it
    //      re-parses as two. Escaping it would put a quoting grammar into a
    //      medium no reader can see, trading a visible limit for an invisible
    //      one.
    //   2. `allowFreeText: false` is NOT enforced here and cannot be: a text
    //      input has no native membership constraint. The declaration rides as
    //      `data-fuaran-tokens-constrained` so a reader can see it was not
    //      silently dropped, on the `data-fuaran-combobox-constrained`
    //      precedent — nothing in the platform reads it. Enforcement is the
    //      host's server-side re-check on submit.
    case 'Tokens': {
      const listId = `${field.id}-suggestions`;
      const current = tokensToCommaSeparated(
        asArray<string>(tryResolveFieldValue(decodeFieldTokens, ctx.sources, k.value) ?? []),
      );
      const opts = k.suggestions !== undefined ? listOf(ctx, k.suggestions) : undefined;
      const input = voidEl('input', [
        ['class', 'fuaran-form-field-control fuaran-tokens-input'],
        ...identAttrs,
        ['type', 'text'],
        // A `<datalist>` accompanies the input only where a suggestion source
        // was DECLARED. An absent source and a resolved-empty one are different
        // facts, and this is where the difference shows: a declared-but-empty
        // source still gets its (empty) list, an absent one gets none at all.
        ...(opts !== undefined ? ([['list', listId]] as Attr[]) : []),
        // The browser's own history dropdown would otherwise compete with the
        // datalist popup for the same gesture.
        ['autocomplete', 'off'],
        ['data-fuaran-tokens-constrained', k.allowFreeText ? 'false' : 'true'],
        ['required', field.required],
        ['value', current],
        ...disabledAttr,
      ]);
      const list =
        opts === undefined
          ? ''
          : el(
              'datalist',
              [['id', listId]],
              opts
                .map((o) =>
                  textEl('option', [['value', o.value]], renderText(ctx.sources, o.label)),
                )
                .join(''),
            );
      return el('span', [['class', 'fuaran-tokens'], ...ariaDisabledAttr], input + list);
    }
    // Phase 1130 — THE SSR FLOOR FOR A RATING, and it is deliberately not one
    // markup but two, chosen by what the document can honour.
    //
    // A rating that CANNOT be written (no handler, and a value binding the
    // write-back default cannot reach — the bound-average display case) has no
    // interaction to floor, so this emits the IDENTICAL `role="img"` star row
    // the client renders. A WRITABLE rating floors on native RADIOS: zero-JS a
    // `role="slider"` element can be neither adjusted nor submitted, where
    // radios are keyboard-adjustable, submit with the form, and let the user
    // agent supply the group semantics itself. NO HAND-WRITTEN ARIA is emitted
    // on that markup — the combobox arm's rule, for its reason.
    //
    // RECORDED KNOWN LIMIT — a writable rating whose current value is a FRACTION
    // landing on no enterable position checks no radio here. The floor shows the
    // positions a reader can choose, not the average; the exact figure rides as
    // `data-fuaran-rating-value` so it is visibly not dropped, and it is NOT
    // claimed as coverage.
    // Phase 2755 — THE SSR FLOOR FOR A CURVE: the drawing (the method's own
    // curve through the knots, the knots as plain dots — zero-JS there is no
    // gesture that moves one) above the table of number inputs that is both the
    // assistive-technology reading of the value and the form-submittable one.
    // One `[x, y]` row per knot, each input bounded by its scale. The geometry is
    // the client control's (`curveModel`), so the two draw the same curve.
    case 'Curve': {
      const read = readKnots(tryResolve(ctx.sources, k.value));
      const knots = shownKnots(k.x, k.y, 'knots' in read ? read.knots : []);
      const label = renderText(ctx.sources, field.label);
      const n = knots.length;
      const dots = knots
        .map((p) => {
          const [px, py] = curveToView(k.x, k.y, p);
          return el('circle', [
            ['class', 'fuaran-curve-knot'],
            ['cx', curveFigure(px)],
            ['cy', curveFigure(py)],
            ['r', '5'],
          ]);
        })
        .join('');
      const svg = el(
        'svg',
        [
          ['class', 'fuaran-curve-plot'],
          ['viewBox', `0 0 ${curveWidth} ${curveHeight}`],
          ['aria-hidden', 'true'],
          ['focusable', 'false'],
        ],
        el('rect', [
          ['class', 'fuaran-curve-frame'],
          ['x', String(curvePad)],
          ['y', String(curvePad)],
          ['width', String(curveWidth - 2 * curvePad)],
          ['height', String(curveHeight - 2 * curvePad)],
        ]) +
          el('path', [
            ['class', 'fuaran-curve-line'],
            ['d', curvePath(k.method, k.x, k.y, knots)],
          ]) +
          dots,
      );
      const cell = (kk: number, axis: 'x' | 'y', v: number): string => {
        const scale = axis === 'x' ? k.x : k.y;
        return el(
          'td',
          [],
          voidEl('input', [
            ['class', 'fuaran-form-input fuaran-curve-figure'],
            ['type', 'number'],
            ['name', `${field.id}[${kk}][${axis}]`],
            ['min', curveFigure(scale.min)],
            ['max', curveFigure(scale.max)],
            ['step', 'any'],
            ['aria-label', `${curveKnotLabel(label, kk, n)}, ${axis}`],
            ['data-fuaran-curve-knot', String(kk)],
            ['data-fuaran-curve-axis', axis],
            ['value', curveFigure(v)],
            ...disabledAttr,
          ]),
        );
      };
      const table = el(
        'table',
        [['class', 'fuaran-curve-table']],
        el(
          'thead',
          [],
          el(
            'tr',
            [],
            textEl('th', [['scope', 'col']], 'x') + textEl('th', [['scope', 'col']], 'y'),
          ),
        ) +
          el(
            'tbody',
            [],
            knots.map(([x, y], kk) => el('tr', [], cell(kk, 'x', x) + cell(kk, 'y', y))).join(''),
          ),
      );
      return el(
        'span',
        [['class', 'fuaran-curve'], ...identAttrs, ...ariaDisabledAttr],
        el('span', [['class', 'fuaran-curve-drawing']], svg) + table,
      );
    }
    case 'Rating': {
      const shown = ratingClamp(
        k.max,
        Number(tryResolveFieldValue(decodeFieldNumber, ctx.sources, k.value) ?? 0),
      );
      const starRow = ratingFills(k.max, shown)
        .map((fill) =>
          el('span', [
            ['class', `fuaran-rating-star ${ratingFillClass(fill)}`],
            ['aria-hidden', 'true'],
          ]),
        )
        .join('');
      if (k.onChange === undefined && !isWriteBackTarget(k.value)) {
        return el(
          'span',
          [
            ['class', 'fuaran-form-field-control fuaran-rating fuaran-rating-static'],
            ['role', 'img'],
            ['aria-label', ratingValueText(k.max, shown)],
            ...identAttrs,
            ...ariaDisabledAttr,
          ],
          starRow,
        );
      }
      const stepSize = ratingStep(k.allowHalf);
      const positions = Math.round(k.max / stepSize);
      const ratingName = filterName ?? field.id;
      const choices = Array.from({ length: positions }, (_, i) => {
        const target = ratingSnap(k.allowHalf, k.max, (i + 1) * stepSize);
        const radio = voidEl('input', [
          ['type', 'radio'],
          ['name', ratingName],
          ['value', String(target)],
          ['checked', Math.abs(target - shown) < 1e-9],
          ...disabledAttr,
        ]);
        const caption = textEl(
          'span',
          [['class', 'fuaran-rating-choice-label']],
          ratingValueText(k.max, target),
        );
        return el('label', [['class', 'fuaran-rating-choice']], radio + caption);
      }).join('');
      return el(
        'span',
        [
          ['class', 'fuaran-form-field-control fuaran-rating fuaran-rating-choices'],
          ...identAttrs,
          ['data-fuaran-rating-value', ratingValueText(k.max, shown)],
          ...ariaDisabledAttr,
        ],
        starRow + choices,
      );
    }
    // Phase 1130 — a native `<input type="color">` IS the control: there is no
    // ARIA to hand-write and no keyboard model to invent, because the element
    // carries both. A value the input could not hold falls back to the unset
    // default rather than being passed through — a native colour input
    // substitutes its own default silently, so handing it a bad literal would
    // show a colour the document did not choose while the tree still said
    // otherwise.
    case 'Color': {
      const raw = tryResolve(ctx.sources, k.value);
      const current = typeof raw === 'string' && isHexColor(raw) ? raw : controlValueDefaults.color;
      return voidEl('input', [
        ['class', 'fuaran-form-input fuaran-color-input'],
        ['type', 'color'],
        ...identAttrs,
        ['required', field.required],
        ...ruleAttrs(field.rule, true),
        ['value', current],
        ...disabledAttr,
      ]);
    }
    case 'DateTime': {
      const inputType =
        k.variant === 'Time' ? 'time' : k.variant === 'DateTime' ? 'datetime-local' : 'date';
      const current = String(tryResolveFieldValue(decodeFieldText, ctx.sources, k.value) ?? '');
      const attrs: Attr[] = [
        ['class', 'fuaran-form-input fuaran-form-date'],
        ['type', inputType],
        ...identAttrs,
        ['required', field.required],
        ['value', current],
      ];
      if (k.constraints.min !== undefined) attrs.push(['min', k.constraints.min]);
      if (k.constraints.max !== undefined) attrs.push(['max', k.constraints.max]);
      if (k.constraints.step !== undefined) attrs.push(['step', k.constraints.step]);
      attrs.push(...ruleAttrs(field.rule, true));
      attrs.push(...disabledAttr);
      return voidEl('input', attrs);
    }
    case 'DateTimeRange': {
      // Phase 725 — single-control date range (`DateRange` until Phase 1811): `Range`'s two-input shape with
      // `DateTime`'s native control per variant. Both ends share the min/max/step
      // attributes; the class vocabulary is the F# renderer's (parity lock).
      const inputType =
        k.variant === 'Time' ? 'time' : k.variant === 'DateTime' ? 'datetime-local' : 'date';
      const [fromV = '', toV = ''] = dateRangeHeld(tryResolve(ctx.sources, k.value));
      const boundAttrs: Attr[] = [];
      if (k.constraints.min !== undefined) boundAttrs.push(['min', k.constraints.min]);
      if (k.constraints.max !== undefined) boundAttrs.push(['max', k.constraints.max]);
      if (k.constraints.step !== undefined) boundAttrs.push(['step', k.constraints.step]);
      return el(
        'span',
        filterName !== undefined
          ? [
              ['class', 'fuaran-field-range'],
              ['data-filter-name', filterName],
            ]
          : [['class', 'fuaran-field-range']],
        voidEl('input', [
          ['class', 'fuaran-form-input fuaran-form-date fuaran-field-range-min'],
          ['type', inputType],
          ...(filterName === undefined ? identAttrs : []),
          ['required', field.required],
          ['value', fromV],
          ...boundAttrs,
          ...disabledAttr,
        ]) +
          textEl('span', [['class', 'fuaran-field-range-sep']], '–') +
          voidEl('input', [
            ['class', 'fuaran-form-input fuaran-form-date fuaran-field-range-max'],
            ['type', inputType],
            ['required', field.required],
            ['value', toV],
            ...boundAttrs,
            ...disabledAttr,
          ]),
      );
    }
  }
};

const renderSegmentedChoiceCore = (
  ctx: ServerContext,
  idNamespace: string,
  options: Binding<readonly SelectOption[]>,
  value: Binding<string | undefined>,
  orientation: Orientation,
  containerAttr: string,
  optionAttr?: string,
  isDisabled = false,
): string => {
  const opts = listOf(ctx, options);
  const current = tryResolve(ctx.sources, value);
  const optionId = (index: number): string => `${idNamespace}-opt-${index}`;
  const disabledAttr: Attr[] = isDisabled ? [['disabled', true]] : [];
  const ariaDisabledAttr: Attr[] = isDisabled ? [['aria-disabled', 'true']] : [];

  if (orientation === 'Horizontal') {
    const activeIndex = current !== undefined ? opts.findIndex((o) => o.value === current) : -1;
    const buttons = opts
      .map((o, index) => {
        const isActive = index === activeIndex;
        const tabIndex = isActive ? 0 : activeIndex < 0 && index === 0 ? 0 : -1;
        const attrs: Attr[] = [
          ['class', 'fuaran-segmented-option'],
          ['type', 'button'],
          ['id', optionId(index)],
          ['aria-checked', isActive ? 'true' : 'false'],
          ['role', 'radio'],
          ['tabindex', tabIndex],
        ];
        if (optionAttr !== undefined) attrs.push([optionAttr, o.value]);
        attrs.push(...disabledAttr);
        return textEl('button', attrs, renderText(ctx.sources, o.label));
      })
      .join('');
    return el(
      'div',
      [
        ['class', 'fuaran-segmented-horizontal'],
        ['id', idNamespace],
        ['role', 'radiogroup'],
        ['aria-orientation', 'horizontal'],
        [containerAttr, idNamespace],
        ...ariaDisabledAttr,
      ],
      buttons,
    );
  }

  const legend = textEl('legend', [['class', 'fuaran-segmented-legend']], idNamespace);
  const rows = opts
    .map((o, index) => {
      const inputId = optionId(index);
      const radio = voidEl('input', [
        ['type', 'radio'],
        ['id', inputId],
        ['name', idNamespace],
        ['value', o.value],
        ['checked', current === o.value],
        ...disabledAttr,
      ]);
      const label = textEl('label', [['for', inputId]], renderText(ctx.sources, o.label));
      return el('div', [['class', 'fuaran-segmented-row']], radio + label);
    })
    .join('');
  return el(
    'fieldset',
    [
      ['class', 'fuaran-segmented-vertical'],
      ['aria-orientation', 'vertical'],
      [containerAttr, idNamespace],
      ...ariaDisabledAttr,
    ],
    legend + rows,
  );
};

const renderFilters = (ctx: ServerContext, specs: readonly FilterSpec<unknown>[]): string =>
  el('div', [['class', 'fuaran-filters']], specs.map((s) => renderFilter(ctx, s)).join(''));

const renderFilter = (ctx: ServerContext, spec: FilterSpec<unknown>): string => {
  // 0.2.0 filters-unification: the chip's control is an ordinary
  // `FormFieldKind` rendered by the shared form-control renderer (the server
  // projection is static, so no write path is involved), tagged with R7's
  // `data-filter-name` (and `data-filter-value` on segmented options).
  const labelText = renderText(ctx.sources, spec.label);
  const isDisabled =
    spec.disabled !== undefined ? tryResolve(ctx.sources, spec.disabled) === true : false;
  const field: FormField<unknown> = {
    id: `filter-${spec.name}`,
    label: spec.label,
    kind: spec.field,
    required: false,
    ...(spec.disabled !== undefined ? { disabled: spec.disabled } : {}),
  };
  return el(
    'label',
    [['class', isDisabled ? 'fuaran-filter fuaran-filter-disabled' : 'fuaran-filter']],
    textEl('span', [['class', 'fuaran-filter-label']], labelText) +
      renderFormControl(ctx, field, spec.name),
  );
};

const renderFileUpload = (
  ctx: ServerContext,
  spec: Extract<InputKind<unknown>, { kind: 'FileUpload' }>['spec'],
): string => {
  const acceptStr = spec.accept.length === 0 ? undefined : spec.accept.join(',');
  const isDisabled =
    spec.disabled !== undefined ? tryResolve(ctx.sources, spec.disabled) === true : false;
  const label = textEl(
    'span',
    [['class', 'fuaran-file-upload-label']],
    renderText(ctx.sources, spec.label),
  );
  const attrs: Attr[] = [
    ['class', 'fuaran-file-upload-input'],
    ['type', 'file'],
    ['multiple', spec.multiple],
  ];
  if (isDisabled) attrs.push(['disabled', true]);
  if (acceptStr !== undefined) attrs.push(['accept', acceptStr]);
  // Phase 1116 — the capture floor FULLY HOLDS, unlike the two routes below:
  // `capture` needs no listener, the user agent reads it off the markup, and a
  // zero-JS document opens the camera exactly as a hydrated one does. The
  // keyword names a camera FACING, so `Camera` → `environment` and `Microphone`
  // → `user`; the device name itself is not a keyword and must never be emitted.
  // `accept` is emitted exactly as declared above and is never synthesised from
  // the device — that would put a filter in the document's mouth nobody wrote.
  if (spec.capture !== undefined) attrs.push(['capture', captureKeyword(spec.capture)]);
  // Phase 1115 — the SSR floor for `dropTarget` / `acceptPaste` is the PLAIN
  // PICKER, and that is a decision rather than an omission: both routes need an
  // event listener and no CSS observes a drag, so drop-zone markup a no-script
  // host could never wire would be an invitation the document cannot honour.
  // A marker per declared route records that the declaration was READ; it is
  // explicitly NOT coverage and nothing in this tier acts on it.
  // Phase 1115 — the drop zone's CLASS rides the static rendering; its
  // LISTENERS do not, and the split is the whole of what this tier can honestly
  // say. `.fuaran-upload-drop` is a dashed border and a padding — presentation,
  // with no injected content and no words inviting a gesture — so emitting it
  // advertises nothing the markup cannot do, and the picker inside it is the
  // fully working control either way. Emitting it also means hydration does not
  // have to reclassify the element, so the first paint and the hydrated paint
  // are the same box. What stays client-only is every part that needs an event:
  // the drag-over highlight, the refusal line, and the ingest itself.
  const labelAttrs: Attr[] = [
    [
      'class',
      spec.dropTarget || spec.acceptPaste
        ? 'fuaran-file-upload fuaran-upload-drop'
        : 'fuaran-file-upload',
    ],
  ];
  if (spec.dropTarget) labelAttrs.push(['data-fuaran-upload-drop', 'declared']);
  if (spec.acceptPaste) labelAttrs.push(['data-fuaran-upload-paste', 'declared']);
  // Phase 1117 — this floor DOES degrade, and says so. A transfer needs a
  // listener and a sink, so there is nothing a zero-JS document can do with the
  // declaration; the control it renders is the fully working picker it was
  // before the member existed. The read-marker records only THAT a destination
  // was declared and never WHICH: the id is the host's registry key and a static
  // document is readable by anyone.
  if (spec.destination !== undefined)
    labelAttrs.push(['data-fuaran-upload-destination', 'declared']);
  // Phase 1548 — one read-marker per declared ceiling, on the same shape. This
  // floor degrades entirely and for a plainer reason than the destination's:
  // HTML has no attribute for a byte ceiling, and `multiple` is a boolean rather
  // than a count, so there is nothing a zero-JS document could enforce. The
  // marker records only THAT a ceiling was declared and never its value —
  // nothing on this path can act on the number, so emitting it would invite a
  // reader to believe this tier enforces it.
  if (spec.maxBytes !== undefined) labelAttrs.push(['data-fuaran-upload-max-bytes', 'declared']);
  if (spec.maxFiles !== undefined) labelAttrs.push(['data-fuaran-upload-max-files', 'declared']);
  return el('label', labelAttrs, label + voidEl('input', attrs));
};

// ─── Visualisations ───────────────────────────────────────────────────────────

const renderVisInto = (
  ctx: ServerContext,
  nodeId: string,
  state: StateBehaviour<unknown>,
  vis: VisKind<unknown>,
  out: string[],
): void => {
  switch (vis.kind) {
    case 'Grid':
      if (vis.spec.staticRows !== undefined) {
        renderTableInto(
          ctx,
          vis.spec.staticRows,
          gridPrintBreakClasses(vis.spec.keepRowsTogether, vis.spec.repeatHeader),
          vis.spec.columns,
          staticSelectedKey(ctx, nodeId, vis.spec.columns, vis.spec.rowKeyField),
          exportOffered(ctx.readerExport, vis.spec.exportable) ? nodeId : undefined,
          out,
        );
      } else {
        renderGridInto(ctx, nodeId, state, vis.spec, out);
      }
      return;
    case 'Chart':
      out.push(renderChart(ctx, nodeId, state, vis.spec));
      return;
    case 'Map':
      out.push(renderMap(ctx, nodeId, state, vis.spec));
      return;
  }
};

// ─── The bound grid (Phase 2803 — the reference server renderer's table) ─────

/**
 * The most rows a server-rendered bound grid draws — the reference server
 * renderer's `BoundGridRowLimit`.
 */
const BOUND_GRID_ROW_LIMIT = 1000;

const gridTextEl = (tag: string, attrs: readonly Attr[], text: string): string =>
  el(tag, attrs, escapeGridText(text));

const pushGridTextStatic = (
  out: string[],
  tag: string,
  attrs: readonly Attr[],
  text: string,
): void => {
  pushOpenStatic(out, tag, attrs);
  out.push(escapeGridText(text));
  pushClose(out, tag);
};

// Why a bound grid's source did not resolve on the server, in the reference
// renderer's words: a page published as static HTML says what is missing.
const unresolvedGridReason = (
  source: Binding<readonly unknown[]>,
  resolution: Resolution<unknown>,
): string => {
  if (resolution.kind === 'Errored') return 'the source failed to resolve';
  if (source.kind === 'Query') return `the host supplied no rows for query "${source.name}"`;
  if (
    source.kind === 'State' &&
    !(source.defaultDeclared ?? (source.defaultValue !== undefined && source.defaultValue !== null))
  )
    return `state "${source.key}" has no value`;
  return 'the source does not resolve on the server';
};

const buildExportLinkHtml = (
  nodeId: string,
  label: string,
  [headers, rows]: ExportRecords,
): string | undefined => {
  const href = inlineHref(csvDocument(headers, rows));
  if (href === null) return undefined;
  return textEl(
    'a',
    [
      ['class', 'fuaran-grid-export'],
      ['href', href],
      ['download', exportFilename(nodeId)],
      ['aria-label', label],
      ['title', label],
    ],
    'Export CSV',
  );
};

const renderGridInto = (
  ctx: ServerContext,
  nodeId: string,
  state: StateBehaviour<unknown>,
  declared: Extract<VisKind<unknown>, { kind: 'Grid' }>['spec'],
  out: string[],
): void => {
  if (!exportOffered(ctx.readerExport, declared.exportable)) {
    renderGridBodyInto(ctx, nodeId, state, declared, out);
    return;
  }
  const gridBuf: string[] = [];
  renderGridBodyInto(ctx, nodeId, state, declared, gridBuf);
  const { resolution, fields } = resolveRowsWithFields(ctx.sources, declared.source);
  if (resolution.kind !== 'Resolved') {
    for (let i = 0; i < gridBuf.length; i++) out.push(gridBuf[i]!);
    return;
  }
  const spec = withColumnHeaders(fields, declared);
  const rawSorted = sortRowsByDescriptor(
    spec.columns,
    effectiveSortDescriptor(spec.sortStateKey, spec.defaultSort, ctx.sources),
    asArray<unknown>(resolution.value),
  );
  const exportKeyOf: (row: unknown) => string =
    spec.rowKey ??
    (spec.rowKeyField !== undefined
      ? (row: unknown): string => projectRowFieldString(row, spec.rowKeyField as string)
      : () => '');
  const sorted =
    spec.parentKeyField !== undefined
      ? flattenTreeRows(
          exportKeyOf,
          spec.parentKeyField,
          readTreeGridExpandedOverride(ctx.sources, spec.expandedStateKey),
          rawSorted,
        ).map((tr) => tr.row)
      : rawSorted;
  const hostPages = gridPage(ctx.sources, spec, sorted.length)?.hostPages ?? false;
  const exportLink = buildExportLinkHtml(
    nodeId,
    exportLabel(hostPages, sorted.length),
    gridRecords(ctx.sources.locale ?? '', spec.columns, sorted),
  );
  if (exportLink === undefined) {
    for (let i = 0; i < gridBuf.length; i++) out.push(gridBuf[i]!);
  } else {
    out.push('<div class="fuaran-grid-exportable">');
    for (let i = 0; i < gridBuf.length; i++) out.push(gridBuf[i]!);
    out.push(exportLink, '</div>');
  }
};

const renderGridBodyInto = (
  ctx: ServerContext,
  nodeId: string,
  state: StateBehaviour<unknown>,
  declared: Extract<VisKind<unknown>, { kind: 'Grid' }>['spec'],
  out: string[],
): void => {
  const { resolution, fields } = resolveRowsWithFields(ctx.sources, declared.source);
  const spec = withColumnHeaders(fields, declared);
  const printClasses = gridPrintBreakClasses(spec.keepRowsTogether, spec.repeatHeader);
  if (resolution.kind === 'NotResolved' && state.onLoading !== undefined) {
    renderNodeInto(ctx, state.onLoading, out);
    return;
  }
  if (resolution.kind === 'Errored' && state.onError !== undefined) {
    renderNodeInto(ctx, state.onError(bindingResolutionError(nodeId, resolution.message)), out);
    return;
  }
  if (resolution.kind !== 'Resolved') {
    pushGridTextStatic(
      out,
      'div',
      [
        ['class', `fuaran-grid fuaran-grid-ssr-placeholder${printClasses}`],
        ['data-fuaran-ssr-placeholder', 'DataGrid'],
        ['data-fuaran-row-count', '0'],
      ],
      `[Grid: ${unresolvedGridReason(spec.source, resolution)} — hydrates client-side]`,
    );
    return;
  }
  const rowKeyOf: ((row: unknown) => string) | undefined =
    spec.rowKey ??
    (spec.rowKeyField !== undefined
      ? (row: unknown): string => projectRowFieldString(row, spec.rowKeyField as string)
      : undefined);
  const sortDescriptor = effectiveSortDescriptor(spec.sortStateKey, spec.defaultSort, ctx.sources);
  const rawSorted = sortRowsByDescriptor(
    spec.columns,
    sortDescriptor,
    asArray<unknown>(resolution.value),
  );
  const isTreeGrid = spec.parentKeyField !== undefined;
  const treeFlattened = isTreeGrid
    ? flattenTreeRows(
        rowKeyOf ?? (() => ''),
        spec.parentKeyField as string,
        readTreeGridExpandedOverride(ctx.sources, spec.expandedStateKey),
        rawSorted,
      )
    : undefined;
  const sorted = treeFlattened !== undefined ? treeFlattened.map((tr) => tr.row) : rawSorted;
  const paging = gridPage(ctx.sources, spec, sorted.length);
  const hostWindows = gridHostWindows(spec);
  const pageSliced = paging !== undefined && !paging.hostPages && !hostWindows;
  const pageRows =
    paging !== undefined && pageSliced ? sliceRowsToPage(paging.size, paging.page, sorted) : sorted;
  const pageOffset = paging !== undefined && pageSliced ? (paging.page - 1) * paging.size : 0;
  const pageWindow = gridWindow(ctx.sources, spec, pageRows);
  const inWindow = pageWindow !== undefined ? pageWindow.rows : pageRows;
  const rowOffset = pageOffset + (pageWindow !== undefined && !hostWindows ? pageWindow.offset : 0);
  const shownCount = inWindow.length;
  const overLimit = shownCount > BOUND_GRID_ROW_LIMIT;
  const presented = overLimit ? inWindow.slice(0, BOUND_GRID_ROW_LIMIT) : inWindow;
  const window: PresentedWindow<unknown> | undefined = !overLimit
    ? pageWindow
    : pageWindow !== undefined
      ? { ...pageWindow, rows: presented }
      : { rows: presented, offset: 0, total: shownCount, windowed: true };
  if (presented.length === 0 && state.onEmpty !== undefined) {
    renderNodeInto(ctx, state.onEmpty, out);
    return;
  }
  const selections = ctx.sources.selections;
  const rawSelectedKey =
    rowKeyOf !== undefined && selections !== undefined && Object.hasOwn(selections, nodeId)
      ? rowKeyOf(selections[nodeId])
      : undefined;
  const selectedKey =
    rawSelectedKey !== undefined && rawSelectedKey !== '' && rawSelectedKey !== '<closure>'
      ? rawSelectedKey
      : undefined;

  const isPagedWrap = paging !== undefined || overLimit;
  if (isPagedWrap) {
    out.push('<div class="fuaran-grid-paged">');
  }

  const rowCountAttr = windowRowCount(window);
  out.push('<table class="fuaran-grid', escapeAttr(printClasses), '"');
  if (rowCountAttr !== undefined) {
    out.push(' aria-rowcount="', escapeAttr(String(rowCountAttr)), '"');
  }
  if (isTreeGrid) {
    out.push(' role="treegrid"');
  }
  out.push('><thead><tr>');

  for (let colIndex = 0; colIndex < spec.columns.length; colIndex++) {
    const col = spec.columns[colIndex]!;
    const sortable =
      spec.sortStateKey !== undefined && dataFieldOf(col) !== undefined && col.sortable !== false;
    const active =
      sortable && sortDescriptor !== undefined && sortDescriptor[0] === colIndex
        ? sortDescriptor[1]
        : undefined;
    if (sortable) {
      out.push('<th class="fuaran-grid-header" data-sortable="" tabindex="0"');
      if (active !== undefined) {
        out.push(' aria-sort="', active === 'asc' ? 'ascending' : 'descending', '"');
      }
      out.push('>', escapeGridText(col.label), '</th>');
    } else {
      out.push('<th class="fuaran-grid-header">', escapeGridText(col.label), '</th>');
    }
  }
  out.push('</tr></thead><tbody>');

  const hasCheckboxCol = spec.columns.some((c) => c.kind.kind === 'Checkbox');
  const rowLabels = hasCheckboxCol
    ? gridRowLabels(ctx.sources, spec.columns, rowKeyOf, rowOffset, presented)
    : undefined;
  const interactiveSuffix = gridRowInteractiveClass(spec.onRowClick !== undefined);
  const needsCellId = spec.columns.some((c) => c.kind.kind === 'Progress');

  for (let rowIndex = 0; rowIndex < presented.length; rowIndex++) {
    const row = presented[rowIndex];
    const selected =
      selectedKey !== undefined && rowKeyOf !== undefined && rowKeyOf(row) === selectedKey;
    const ariaRowIndex = windowRowIndex(window, rowIndex);
    const treeMeta = treeFlattened?.[rowOffset + rowIndex];
    const rowLabel = hasCheckboxCol
      ? (rowLabels?.[rowIndex] ?? `Row ${rowOffset + rowIndex + 1}`)
      : '';
    out.push(
      '<tr class="',
      selected ? 'fuaran-grid-row fuaran-grid-row-selected' : 'fuaran-grid-row',
      interactiveSuffix,
      '"',
    );
    if (ariaRowIndex !== undefined) {
      out.push(' aria-rowindex="', String(ariaRowIndex), '"');
    }
    if (treeMeta !== undefined) {
      out.push(' role="row" aria-level="', String(treeMeta.level), '"');
      if (treeMeta.hasChildren) {
        out.push(' aria-expanded="', treeMeta.isExpanded ? 'true' : 'false', '"');
        if (spec.expandedStateKey !== undefined) {
          out.push(' tabindex="0"');
        }
      }
    }
    out.push('>');
    for (let colIndex = 0; colIndex < spec.columns.length; colIndex++) {
      const col = spec.columns[colIndex]!;
      out.push(
        isTreeGrid && colIndex === 0
          ? '<td class="fuaran-grid-cell fuaran-grid-cell-tree-lead">'
          : '<td class="fuaran-grid-cell">',
      );
      if (treeMeta !== undefined && colIndex === 0 && spec.expandedStateKey !== undefined) {
        if (treeMeta.hasChildren) {
          out.push(
            '<button class="fuaran-grid-tree-toggle" type="button" aria-label="',
            treeMeta.isExpanded ? 'Collapse row' : 'Expand row',
            '">',
            treeMeta.isExpanded ? '\u25BE' : '\u25B8',
            '</button>',
          );
        } else {
          out.push('<span class="fuaran-grid-tree-spacer" aria-hidden="true"></span>');
        }
      }
      renderGridCellInto(
        ctx,
        needsCellId ? `${nodeId}-r${rowIndex}-c${colIndex}` : '',
        col,
        colIndex,
        rowLabel,
        row,
        out,
      );
      out.push('</td>');
    }
    out.push('</tr>');
  }

  out.push('</tbody></table>');

  const pushPagerStep = (label: string, disabled: boolean): void => {
    out.push(
      disabled
        ? '<button class="fuaran-grid-pager-step" type="button" disabled="true">'
        : '<button class="fuaran-grid-pager-step" type="button">',
      escapeText(label),
      '</button>',
    );
  };
  const pushPager = (status: string, steps: readonly [boolean, boolean] | undefined): void => {
    out.push('<nav class="fuaran-grid-pager" aria-label="Pagination">');
    if (steps !== undefined) pushPagerStep('Previous', steps[0]);
    out.push(
      '<span class="fuaran-grid-pager-status" aria-live="polite">',
      escapeText(status),
      '</span>',
    );
    if (steps !== undefined) pushPagerStep('Next', steps[1]);
    out.push('</nav>');
  };

  if (paging !== undefined) {
    const { page, lastPage } = paging;
    pushPager(lastPage !== undefined ? `Page ${page} of ${lastPage}` : `Page ${page}`, [
      page <= 1,
      lastPage !== undefined && page >= lastPage,
    ]);
    out.push('</div>');
  } else if (overLimit) {
    pushPager(`Rows 1–${BOUND_GRID_ROW_LIMIT} of ${shownCount}`, undefined);
    out.push('</div>');
  }
};

const renderGridCellInto = (
  ctx: ServerContext,
  cellId: string,
  col: ColumnErased<unknown>,
  colIndex: number,
  rowLabel: string,
  row: unknown,
  out: string[],
): void => {
  const value: CellValue =
    col.value !== undefined
      ? col.value(row)
      : col.field !== undefined
        ? projectRowFieldValue(row, col.field)
        : { kind: 'Empty' };
  const kind: CellKindErased<unknown> = col.kind;
  switch (kind.kind) {
    case 'Text':
    case 'Numeric':
    case 'Date':
    case 'Editable':
      out.push(
        '<span>',
        escapeGridText(renderCellValue(col.format, value, ctx.sources.locale ?? '')),
        '</span>',
      );
      return;
    case 'Checkbox':
      out.push(
        voidEl('input', [
          ['type', 'checkbox'],
          ['aria-label', checkboxAccessibleName(col, colIndex, rowLabel)],
          ['checked', kind.get(row) === true ? 'checked' : undefined],
        ]),
      );
      return;
    case 'Button': {
      const state = evalRowButton(
        row,
        () => renderText(ctx.sources, kind.label),
        kind.whenField,
        kind.whenEquals,
        kind.disabledField,
        kind.labelField,
      );
      if (!state.visible) return;
      out.push(
        state.disabled
          ? '<button class="fuaran-grid-cell-button" disabled="true">'
          : '<button class="fuaran-grid-cell-button">',
        escapeGridText(state.label),
        '</button>',
      );
      return;
    }
    case 'ButtonGroup':
      out.push('<span class="fuaran-grid-cell-button-group">');
      for (let i = 0; i < kind.buttons.length; i++) {
        const item = normalizeButtonGroupItem(kind.buttons[i]!);
        const state = evalRowButton(
          row,
          () => renderText(ctx.sources, item.label),
          item.whenField,
          item.whenEquals,
          item.disabledField,
          item.labelField,
        );
        if (!state.visible) continue;
        out.push(
          state.disabled
            ? '<button class="fuaran-grid-cell-button" disabled="true">'
            : '<button class="fuaran-grid-cell-button">',
          escapeGridText(state.label),
          '</button>',
        );
      }
      out.push('</span>');
      return;
    case 'Link': {
      const [href, egressAttrs] = sanitizeUrlForEgress(
        ctx.egressPolicy,
        'hyperlink',
        kind.href(row),
      );
      pushGridTextStatic(
        out,
        'a',
        [['class', 'fuaran-grid-cell-link'], ['href', href], ...egressAttrs],
        renderText(ctx.sources, kind.label(row)),
      );
      return;
    }
    case 'Pill':
      out.push(
        '<span class="fuaran-grid-cell-pill fuaran-pill-',
        toneVar(kind.tone(row)),
        '">',
        escapeGridText(renderText(ctx.sources, kind.label(row))),
        '</span>',
      );
      return;
    case 'TonedPill': {
      const [label, tone] = tonedPillOf(row, kind.field, kind.map, kind.defaultTone);
      out.push(
        '<span class="fuaran-grid-cell-pill fuaran-pill-',
        toneVar(tone),
        '">',
        escapeGridText(label),
        '</span>',
      );
      return;
    }
    case 'Progress': {
      const f = kind.fraction(row);
      const fill = cspStyle(
        ctx,
        cellId,
        'progress-fill',
        cspDeclarations.progressFill(f),
        `width:${(f * 100).toFixed(6)}%`,
      );
      out.push('<div class="fuaran-grid-cell-progress">');
      pushOpenStatic(out, 'div', [
        ['class', `fuaran-grid-cell-progress-fill${fill.classSuffix}`],
        ...fill.styleAttrs,
      ]);
      out.push('</div>');
      if (kind.label !== undefined) {
        out.push('<span>', escapeGridText(renderText(ctx.sources, kind.label(row))), '</span>');
      }
      out.push('</div>');
      return;
    }
    case 'Custom':
      renderNodeInto(
        ctx,
        kind.render((r: unknown) => r as JsonValue),
        out,
      );
      return;
  }
};

const renderChart = (
  ctx: ServerContext,
  nodeId: string,
  state: StateBehaviour<unknown>,
  spec: Extract<VisKind<unknown>, { kind: 'Chart' }>['spec'],
): string => {
  // Phase 2209 — the schema rides the same evaluation, for the axis titles.
  const { resolution, fields } = resolveRowsWithFields(ctx.sources, spec.source);
  if (resolution.kind === 'NotResolved' && state.onLoading !== undefined) {
    return renderNode(ctx, state.onLoading);
  }
  if (resolution.kind === 'Errored' && state.onError !== undefined) {
    return renderNode(ctx, state.onError(bindingResolutionError(nodeId, resolution.message)));
  }
  const rows = resolution.kind === 'Resolved' ? asArray<unknown>(resolution.value) : [];

  // Phase 534 tail / 636–638 — first-party lowering, parity-locked with the
  // client renderer: a lowerable chart with resolved row objects lowers to a
  // canonical `Drawing` subtree via `@fuaran-ui/charts` and renders as the
  // SAME inline SVG string the client emits. Anything unresolved /
  // not-yet-lowered falls through to the placeholder below, as does every chart
  // when the host registered no chart lowering (Phase 2434).
  const charts = registeredCharts();
  if (charts !== null && charts.isLowered(spec.kind) && rows.length > 0 && rows.every(isChartRow)) {
    // Parity by construction rather than by copying: the SAME bridge the client
    // renderer uses decides which declared fields cross into the lowering, and
    // carries the Literal-only `TextSource` rule. This arm threaded `title` +
    // `valueFormat` and dropped the other five semantic fields; the client arm
    // dropped six. Two copies, two different answers — hence one helper.
    const lowerSpec = chartLowerSpecOf(spec, fields);
    const chartRows = rows as readonly ChartRow[];
    // Phase 3059 — the chart is read once (`readChart`): its drawing, its table
    // and its export file are all built from that one reading.
    const reading = readChart(charts, lowerSpec, chartRows);
    // Phases 3128, 3129 — the picture, the table and the file are all of the view state
    // holds: its window, and the values under its handles' keys.
    const view = charts.chartExploration?.viewInState(spec, (key) => readState(ctx.sources, key));
    const svg = drawingSvg(ctx.sources, reading.lower(undefined, view));
    // Phase 2804 — the data table under the render policy, the markup the
    // client tier emits (`@fuaran-ui/renderer`'s `chartTable.ts`), and the
    // reference server renderer's byte for byte. `Off` never computes it.
    const table = chartTableOfReading(ctx.chartTable, reading, view);
    const drawing =
      table === null
        ? el('div', [], svg)
        : el(
            'div',
            [['class', CHART_TABLE_HOST_CLASS]],
            chartTableHostInnerHtml(ctx.sources, nodeId, svg, table),
          );
    // Phase 2768 — a declared `exportable`, under a policy that honours it, is
    // the no-script link to the plotted values (canonical, in drawing order); a
    // chart with no data table, or a charts module without the two functions,
    // offers none.
    if (
      !exportOffered(ctx.readerExport, spec.exportable) ||
      reading.tableModel === undefined ||
      reading.sortedRows === undefined
    )
      return drawing;
    const model = reading.tableModel(view);
    const file = chartRecords(lowerSpec, model, reading.sortedRows(view));
    return model === null || file === null
      ? drawing
      : withExportLink(nodeId, exportLabel(false, model.rowCount), file, drawing);
  }

  const rowCount = rows.length;
  const title =
    spec.title !== undefined
      ? textEl('div', [['class', 'fuaran-chart-title']], renderText(ctx.sources, spec.title))
      : '';
  const placeholder = textEl(
    'div',
    [['class', 'fuaran-chart-placeholder']],
    `[Chart: ${rowCount} rows — hydrates client-side]`,
  );
  return el(
    'div',
    [
      ['class', 'fuaran-chart fuaran-chart-ssr-placeholder'],
      ['data-fuaran-ssr-placeholder', 'Chart'],
      ['data-fuaran-row-count', String(rowCount)],
    ],
    title + placeholder,
  );
};

// A resolved chart data row is a plain field-map object — never an array or a
// scalar (the twin of the client renderer's `isChartRow`).
const isChartRow = (row: unknown): row is ChartRow =>
  typeof row === 'object' && row !== null && !Array.isArray(row);

// Phase 2473 — one static cell under the declared columns. A `TonedPill` column draws the
// cell as the toned pill: the cell's OWN text (the authored content is never dropped), toned
// by the map entry for the row's value at the pill's `field`, where a static row reads as
// each declared column's `field` mapped to its cell's text. Any other cell is plain text,
// escaped exactly as the pre-2473 leg escaped it.
const staticCell = (
  columns: readonly ColumnErased<unknown>[],
  texts: readonly string[],
  j: number,
  text: string,
): string => {
  const kind = columns[j]?.kind;
  if (kind?.kind !== 'TonedPill') return escapeText(text);
  const [, tone] = tonedPillOf(
    staticRowRecord(columns, texts),
    kind.field,
    kind.map,
    kind.defaultTone,
  );
  return textEl('span', [['class', `fuaran-grid-cell-pill fuaran-pill-${toneVar(tone)}`]], text);
};

// Phase 2474 — a SELECTABLE static table (its `rowKeyField` is a declared column):
// the key position and the key of the row its selection names, read the way the
// bound leg reads a selection. Parity-locked with F# `ElementPlan.VisPlan.staticGrid`.
const staticSelectedKey = (
  ctx: ServerContext,
  nodeId: string,
  columns: readonly ColumnErased<unknown>[],
  rowKeyField: string | undefined,
): { readonly keyAt: number; readonly key: string } | undefined => {
  const keyAt = staticKeyColumn(columns, rowKeyField);
  const selections = ctx.sources.selections;
  if (keyAt === undefined || rowKeyField === undefined || selections === undefined)
    return undefined;
  if (!Object.hasOwn(selections, nodeId)) return undefined;
  const key = projectRowFieldString(selections[nodeId], rowKeyField);
  return key === '' ? undefined : { keyAt, key };
};

// Phase 393 — the static read-only table leg, now driven by a grid's `staticRows`.
const renderTableInto = (
  ctx: ServerContext,
  spec: NonNullable<Extract<VisKind<unknown>, { kind: 'Grid' }>['spec']['staticRows']>,
  printBreak = '',
  columns: readonly ColumnErased<unknown>[] = [],
  selected: { readonly keyAt: number; readonly key: string } | undefined = undefined,
  exportFrom: string | undefined = undefined,
  out: string[],
): void => {
  let exportLink: string | undefined;
  if (exportFrom !== undefined) {
    exportLink = buildExportLinkHtml(exportFrom, exportLabel(false, spec.rows.length), [
      spec.headers.map((h) => renderText(ctx.sources, h)),
      spec.rows.map((row) => row.map((cell) => renderText(ctx.sources, cell))),
    ]);
  }
  if (exportLink !== undefined) {
    out.push('<div class="fuaran-grid-exportable">');
  }

  const attrs: [string, string][] = [['class', `fuaran-table${printBreak}`]];
  if (spec.sortable !== undefined)
    attrs.push(['data-fuaran-sortable', spec.sortable ? 'true' : 'false']);
  if (spec.defaultSort !== undefined) {
    attrs.push(['data-fuaran-sort-column', String(spec.defaultSort.column)]);
    attrs.push(['data-fuaran-sort-direction', spec.defaultSort.direction]);
  }
  pushOpenStatic(out, 'table', attrs);
  out.push('<thead><tr>');
  for (let i = 0; i < spec.headers.length; i++) {
    out.push(
      '<th class="fuaran-table-header">',
      escapeText(renderText(ctx.sources, spec.headers[i]!)),
      '</th>',
    );
  }
  if (spec.rowAction !== undefined) {
    out.push('<th class="fuaran-table-header"></th>');
  }
  out.push('</tr></thead><tbody>');

  const citedAt =
    spec.citations !== undefined && spec.citations.length > 0
      ? new Map(spec.citations.map((c) => [`${c.row}:${c.column}`, c]))
      : undefined;

  for (let i = 0; i < spec.rows.length; i++) {
    const row = spec.rows[i]!;
    const texts = row.map((cell) => renderText(ctx.sources, cell));
    if (selected !== undefined && texts[selected.keyAt] === selected.key) {
      out.push('<tr class="fuaran-table-row fuaran-grid-row-selected" aria-selected="true">');
    } else {
      out.push('<tr class="fuaran-table-row">');
    }
    for (let j = 0; j < texts.length; j++) {
      const text = texts[j]!;
      const citation = citedAt?.get(`${i}:${j}`);
      if (citation === undefined) {
        out.push('<td class="fuaran-table-cell">', staticCell(columns, texts, j, text), '</td>');
      } else {
        const label = citation.label === undefined ? '' : renderText(ctx.sources, citation.label);
        out.push('<td class="fuaran-table-cell" data-fact="', escapeAttr(citation.reference), '">');
        if (label !== '') {
          out.push('<span class="fuaran-cited-label">', escapeText(`${label} `), '</span>');
        }
        out.push(staticCell(columns, texts, j, text), '</td>');
      }
    }
    const ra = spec.rowAction?.[i];
    if (ra !== undefined) {
      const btnAttrs: [string, string][] = [
        ['class', 'fuaran-grid-cell-button'],
        ['type', 'button'],
      ];
      if (ra.action.kind === 'CommitLocal') {
        btnAttrs.push(['data-fuaran-commit', ra.action.nodeId]);
      }
      out.push('<td class="fuaran-table-cell">');
      pushTextStatic(out, 'button', btnAttrs, renderText(ctx.sources, ra.label));
      out.push('</td>');
    }
    out.push('</tr>');
  }

  out.push('</tbody></table>');
  if (exportLink !== undefined) {
    out.push(exportLink, '</div>');
  }
};

// Phase 2768 — the no-script export control: an anchor whose `href` is the file
// itself (renderer-minted and percent-encoded, never an authored URL) and whose
// `download` is the file name, in the place and under the name the client's
// button takes. Above `INLINE_BYTE_LIMIT` bytes of file the markup is `inner`
// alone. Byte-identical with the reference server renderer's
// `GridExport.withInlineLink`.
const withExportLink = (
  nodeId: string,
  label: string,
  [headers, rows]: ExportRecords,
  inner: string,
): string => {
  const href = inlineHref(csvDocument(headers, rows));
  if (href === null) return inner;
  const link = textEl(
    'a',
    [
      ['class', 'fuaran-grid-export'],
      ['href', href],
      ['download', exportFilename(nodeId)],
      ['aria-label', label],
      ['title', label],
    ],
    'Export CSV',
  );
  return el('div', [['class', 'fuaran-grid-exportable']], inner + link);
};

const renderMap = (
  ctx: ServerContext,
  nodeId: string,
  state: StateBehaviour<unknown>,
  spec: Extract<VisKind<unknown>, { kind: 'Map' }>['spec'],
): string => {
  const resolution = resolveHeld(ctx.sources, spec.source);
  if (resolution.kind === 'NotResolved' && state.onLoading !== undefined) {
    return renderNode(ctx, state.onLoading);
  }
  if (resolution.kind === 'Errored' && state.onError !== undefined) {
    return renderNode(ctx, state.onError(bindingResolutionError(nodeId, resolution.message)));
  }
  const markers = resolution.kind === 'Resolved' ? asArray<MapMarker>(resolution.value) : [];
  const caption = `[Map: ${markers.length} markers — hydrates client-side]`;
  const list =
    markers.length > 0
      ? el(
          'ul',
          [['class', 'fuaran-map-marker-list']],
          markers
            .map((marker) =>
              textEl(
                'li',
                [['class', 'fuaran-map-marker']],
                `${renderText(ctx.sources, marker.label)} @ (${marker.latitude.toFixed(4)}, ${marker.longitude.toFixed(4)})`,
              ),
            )
            .join(''),
        )
      : '';
  return el(
    'div',
    [
      ['class', 'fuaran-map fuaran-map-ssr-placeholder'],
      ['data-fuaran-ssr-placeholder', 'Map'],
      ['data-fuaran-marker-count', String(markers.length)],
    ],
    escapeText(caption) + list,
  );
};

// ─── Custom + Fragment ────────────────────────────────────────────────────────

const renderCustom = (
  ctx: ServerContext,
  moduleId: string,
  componentId: string,
  props: Readonly<Record<string, JsonValue>>,
  contentHash: ContentHash | undefined,
): string => {
  // The server ships no custom-renderer registry seam, so a Custom node always
  // renders the placeholder the client emits when no renderer is registered.
  // The host owns + escapes its own Custom output on the client path.
  //
  // Phase 2898 — the placeholder is the reference host's
  // (`RenderParity.customPlaceholderAttributes` / `customPlaceholderText`), the
  // attributes in its emission order. Pinned by `test/customMarkupParity.test.ts`.
  //
  // WIRE_FORMAT.md §25.4 — TWO shapes. A host holding no card for this
  // identity emits the identity-only placeholder; a host holding one emits the
  // card-derived degradation, which keeps the identity attributes and adds the
  // card's verdict, as the reference server does.
  //
  // Phase 2916 — the per-component class is built from the SANITISED ids, as
  // the node wrapper's kind class is; the data attributes and the text keep the
  // raw ids.
  const identity: readonly (readonly [string, string])[] = [
    [
      'class',
      `fuaran-kind-custom-placeholder fuaran-custom-${sanitiseClassFragment(moduleId)}-${sanitiseClassFragment(componentId)}`,
    ],
    ['data-fuaran-custom-module', moduleId],
    ['data-fuaran-custom-component', componentId],
  ];
  const card = ctx.cards?.get(moduleId, componentId);

  if (card === undefined) {
    return textEl('div', identity, `[fuaran:custom ${moduleId}.${componentId}]`);
  }

  const described = describeFromCard(contentHash, props, card);

  const label = textEl('div', [['class', 'fuaran-custom-label']], described.label);

  const summary =
    described.summary === undefined
      ? ''
      : textEl('div', [['class', 'fuaran-custom-summary']], described.summary);

  // The declared prop rows — never a prop VALUE. The node's props are data this
  // host was not asked to interpret, and spilling them into a placeholder is an
  // information leak that buys no legibility at all.
  const propRows =
    described.propLines.length === 0
      ? ''
      : el(
          'ul',
          [['class', 'fuaran-custom-props']],
          described.propLines.map((line) => textEl('li', [], line)).join(''),
        );

  // The node's own prop bag, judged against the card. This is the half a
  // labelling pass alone would miss: a foreign host can now say the node is
  // MALFORMED, where before it could only fail to render it.
  const defects =
    described.validation.defects.length === 0
      ? ''
      : el(
          'ul',
          [['class', 'fuaran-custom-defects']],
          described.validation.defects.map((d) => textEl('li', [], d.message)).join(''),
        );

  return el(
    'div',
    [...identity, ['data-fuaran-custom-card', cardVerdictMarker(described.verdict)]],
    label + summary + propRows + defects,
  );
};

const renderFragmentRefInto = (
  ctx: ServerContext,
  parentNodeId: string,
  name: string,
  out: string[],
): void => {
  if (ctx.expandingFragments.has(name)) {
    pushTextStatic(
      out,
      'div',
      [
        ['class', 'fuaran-fragment-cycle-placeholder'],
        ['data-fuaran-fragment-cycle', name],
      ],
      `[fuaran:fragment cycle '${name}']`,
    );
    return;
  }
  if (ctx.budget.expandedNodes >= MAX_NODES) {
    pushTextStatic(
      out,
      'div',
      [
        ['class', 'fuaran-depth-exceeded'],
        ['data-fuaran-fragment-budget', 'exceeded'],
        ['data-fuaran-fragment', name],
      ],
      `[fuaran:fragment budget exceeded '${name}']`,
    );
    return;
  }
  const body = ctx.fragments.get(name);
  if (body === undefined) {
    pushTextStatic(
      out,
      'div',
      [
        ['class', 'fuaran-fragment-unresolved-placeholder'],
        ['data-fuaran-fragment-unresolved', name],
      ],
      `[fuaran:fragment unresolved '${name}']`,
    );
    return;
  }
  const prefix = parentNodeId + '.';
  const namespaced = namespaceNode(prefix, body);
  const expandingFragments = new Set(ctx.expandingFragments);
  expandingFragments.add(name);
  renderNodeInto({ ...ctx, expandingFragments }, namespaced, out);
};

// ─── Public entry point ───────────────────────────────────────────────────────

/** Options for {@link renderToHtml}. */
export interface RenderToHtmlOptions {
  /** Host-supplied binding sources used to resolve non-`Static` bindings. Defaults to empty. */
  readonly sources?: BindingSources;
  /**
   * Phase 1037 — the ambient destination policy (WIRE_FORMAT §14.1) consulted
   * for every `Link` href, `Image` src, DataGrid link column and markdown body
   * in the tree.
   *
   * **Omitting it means `denyNonLocalEgress`.** An emission cannot declare its
   * own egress, so absent a host's declaration it gets none — and the server
   * tier is where that matters most, because a refused `<img src>` in a
   * server-rendered document is fetched by the browser before any script runs.
   * Pass `permissiveEgress` for a hand-authored tree, or an `allowOrigin`-built
   * policy to declare specific destinations; both are reached BY NAME.
   */
  readonly egressPolicy?: EgressPolicy;
  /**
   * WIRE_FORMAT.md §25 — host-supplied contract cards, so an unregistered
   * `Custom` node whose identity the store knows renders the card-derived
   * labelled placeholder (§25.4) instead of the identity-only one.
   *
   * Omitting it leaves the placeholder exactly as it was. Reached BY NAME, like
   * `egressPolicy`: a card store is a claim a host makes about what it can
   * describe, and a renderer must never assume one.
   */
  readonly cards?: CardStore;
  /**
   * Phase 1545 — the Content-Security-Policy posture this render runs under.
   *
   * **Omitting it means `permissiveCsp`**, which is byte-for-byte the emission
   * this renderer has always produced: nothing on that path consults the mode.
   * `strictCsp(nonce)` is reached BY NAME and emits no `style` attribute
   * anywhere — every continuous declaration becomes a generated class whose
   * rule rides one nonce-bearing `<style>` element, returned AHEAD of the body
   * fragment. The host mints the nonce per response and puts the same value in
   * its `Content-Security-Policy` header (`styleSrcDirective` writes the style
   * half); nothing here generates one.
   */
  readonly csp?: CspMode;
  /**
   * Phase 2804 — whether a lowered chart offers its data table: a native
   * "View as table" disclosure after the drawing, named by the drawing's
   * `aria-details`, holding a real table and needing no script.
   *
   * **Omitting it means `'Offer'`.** `'Off'` renders every chart byte for byte
   * as before, for a host that supplies its own alternative.
   */
  readonly chartTable?: ChartTablePolicy;
  /**
   * Phase 2768 — whether a grid or chart declaring `exportable` gives the reader
   * its data: a no-script link after it carrying the CSV file inline, up to
   * `INLINE_BYTE_LIMIT` bytes.
   *
   * **Omitting it means `'Allow'`.** `'Refuse'` draws no control and writes no
   * inline data, whatever the document declares.
   */
  readonly readerExport?: ReaderExportPolicy;
  /**
   * Phase 3349 — whether in-flight `Markdown` nodes stabilise incomplete
   * trailing blocks before HTML emission (WIRE_FORMAT §14.2). Absent means
   * `'Off'`, leaving non-streaming renders byte-identical to `toHtmlCited`.
   */
  readonly markdownStreaming?: MarkdownStreamingPolicy;
}

/**
 * Render a typed Fuaran `Node` tree to a body-fragment HTML string. The host
 * owns the document shell + the `<link>` to the packaged
 * `@fuaran-ui/renderer/css`. With no `sources`, `Static` bindings resolve and the
 * rest fall back to their loading slot / em-dash placeholder.
 *
 * Under `options.csp = strictCsp(nonce)` the returned string LEADS with one
 * nonce-bearing `<style>` element carrying every rule the walk generated —
 * ahead of the body, because a document is parsed in order and a rule arriving
 * after the element it styles is a flash of unstyled content on a slow
 * connection. A tree carrying no continuous value generates no element at all,
 * so the mode costs such a document nothing.
 */
export const renderToHtml = <TMsg>(tree: Node<TMsg>, options: RenderToHtmlOptions = {}): string => {
  const node = tree as Node<unknown>;
  const ctx: ServerContext = {
    // Phase 1075 — a `Binding.State` carrying a `defaultValue` DECLARES the
    // value of its slot, so the tree's declarations are laid UNDER the host's
    // own sources before anything resolves. The host wins on every key it
    // names (charter §4); a seed is the value before anything else has said
    // anything, never an override. Seeding here — at the one place this tier
    // builds a context — is what keeps the SSR first frame identical to the
    // client's, and hydration mismatch-free.
    // Phase 2474 — and a static table's designed selection under `selections`,
    // so this frame marks the row the client's first frame marks.
    sources: withSelectionSeeds(
      node,
      withStateSeeds(node, options.sources ?? emptySources),
      (s, cell) => renderText(s, cell as Parameters<typeof renderText>[1]),
    ),
    fragments: collectFragments(new Map<string, Node<unknown>>(), node),
    expandingFragments: new Set<string>(),
    nodeDepth: 1,
    budget: { expandedNodes: 0, skeletonRows: 0 },
    // Phase 1037 — default-deny. A host widens it BY NAME via `egressPolicy`.
    egressPolicy: options.egressPolicy ?? denyNonLocalEgress,
    ...(options.cards !== undefined ? { cards: options.cards } : {}),
    // Phase 1545 — permissive by default; strict is reached by name.
    csp: options.csp ?? permissiveCsp,
    styles: new StyleCollector(),
    ...(options.chartTable !== undefined ? { chartTable: options.chartTable } : {}),
    ...(options.readerExport !== undefined ? { readerExport: options.readerExport } : {}),
    ...(options.markdownStreaming !== undefined
      ? { markdownStreaming: options.markdownStreaming }
      : {}),
  };
  const chunks: string[] = [];
  renderNodeInto(ctx, node, chunks);
  const body = chunks.join('');
  // The collector filled during the walk, so the element can only be built
  // after it. Empty under `permissive`, so the concatenation is a no-op there
  // and the emitted bytes are exactly what they were.
  if (ctx.styles.isEmpty) return body;
  const nonceAttr: Attr[] = ctx.csp.mode === 'strict' ? [['nonce', ctx.csp.nonce]] : [];
  return el('style', nonceAttr, stylesheetText(ctx.styles.rules)) + body;
};

/** Render a single node to HTML against an explicit binding-source set (no fragment scope). */
export const renderNodeToHtml = <TMsg>(
  node: Node<TMsg>,
  options: RenderToHtmlOptions = {},
): string => renderToHtml(node, options);

/**
 * Phase 1812 — the BEHIND reader's render (WIRE_FORMAT.md §15.3). A `Rendered`
 * view — the node itself, or the author-declared `fallback` lifted out of a
 * transport-only `Unknown` by `behindView` in `@fuaran-ui/ops` — renders through
 * `renderToHtml` exactly as any node does; a `Placeholder` is the labelled
 * degrade the section has always specified ("needs `core@1.4`", else the unknown
 * kind by name), byte-identical to the reference SSR host's.
 */
export const renderBehindToHtml = (
  view: BehindView<unknown>,
  options: RenderToHtmlOptions = {},
): string => {
  if (view.kind === 'Rendered') return renderToHtml(view.node, options);
  const label =
    view.requiredProfile !== undefined
      ? `needs ${view.requiredProfile}`
      : `unknown kind ${view.unknownKind}`;
  const attrs: Attr[] = [
    ['class', 'fuaran-unknown-placeholder'],
    ['data-fuaran-kind', view.unknownKind],
  ];
  if (view.requiredProfile !== undefined)
    attrs.push(['data-fuaran-requires', view.requiredProfile]);
  return textEl('div', attrs, label);
};
