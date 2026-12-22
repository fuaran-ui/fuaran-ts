// ============================================================================
//  @fuaran-ui/charts — render-time Chart → Drawing lowering (S4 cross-host parity).
//
//  `Chart` stays a SEMANTIC wire kind; this module is the bounded layout engine
//  that turns a resolved chart spec + data rows into a canonical `Drawing` subtree
//  (scales, ticks, axes, gridlines, legend, series geometry) — so a chart renders
//  as first-party inline SVG on every host, headless included, and a new chart type
//  is a lowering rule + fixtures rather than bespoke per-host drawing.
//
//  Lowered arms: Bar (grouped + stacked), Line, Area (overlaid + stacked),
//  Scatter (linear numeric x, point marks), Pie and Donut (polar, cubic-approximated
//  wedges), Histogram (rows that are bins already), Heatmap (a cell grid).
//
//  Deterministic (R2): a fixed pixel viewBox, a `{1,2,5}·10ⁿ` nice-tick rule, and
//  round-half-up coordinate rounding to 2 dp, so the output depends only on the
//  spec + data (never on enumeration order or platform float print). This is a
//  byte-for-byte port of the F# reference `Fuaran.UI.Charts.lower`; the shared
//  `wire-format-fixtures/chart-lowering/*` corpus certifies the parity.
//
//  Mark identity (Phase 642): every data-bearing shape carries a
//  derivation-based `markId` (`series-field|category-key`, or the series field
//  alone for one-shape-per-series geometry), stable under row reorder and data
//  refresh (object constancy). Chrome (axes, gridlines, labels, legend) stays
//  unstamped — its identity is structural, not data-borne.
//
//  Chrome + text ink is surface-relative (`currentColor` + per-role opacity), never
//  a spec wire field; series (categorical data) colours stay hex. See
//  `docs/CHARTS-DRAWING-PRIMITIVE-DESIGN.md` (S4, D8).
// ============================================================================

// The package entry re-exports the public surface; the implementation lives in
// one module per section (Phase 2076). Adding an export here is a public-surface
// change; a module-internal `export` that is not listed here is not one.

export { textFitsBox } from './textMetrics.js';
export { type ChartAxisUnitMode } from './numberFormat.js';
export {
  type ChartLowerSpec,
  type ChartLowerStyle,
  type ChartRow,
  isLowered,
  // Phase 2768 — the rows in drawing order, which a chart's export file is
  // written in; one definition with the marks.
  sortedRows,
} from './spec.js';
export { lower, lowerNode, tryLowerWithDiagnostics } from './lower.js';
// Phase 3124 — what a lowering measured of its own legibility.
export type {
  ChartLayoutDiagnostics,
  ChartLayoutFinding,
  ChartLoweringResult,
  ChartRefusal,
} from './diagnostics.js';
export {
  type ChartTable,
  TABLE_ROW_LIMIT,
  tableModel,
  // Phase 3059 — a chart read once, for every layout, its table and its export.
  type StagedChart,
  stage,
} from './table.js';
// Phase 3128 — what a reader steps through on a drawn chart, for the renderers.
export {
  CHART_ZOOM_STEP,
  type ChartKeyModifiers,
  type ChartKeyStep,
  type ChartLegendBox,
  type ChartNavigatorPart,
  type ChartReadout,
  type ChartReadoutEntry,
  type ChartReadoutSeries,
  type ChartReadoutStop,
  type ChartStop,
  type ChartView,
  type ChartWindow,
  WHOLE_VIEW,
  cardEntries,
  entryWords,
  growSpan,
  keyStep,
  navigated,
  navigatorKey,
  nearestEntry,
  nearestStop,
  placeCard,
  readValueRange,
  readWindow,
  selectionWords,
  shiftSpan,
  shownWords,
  soloed,
  spanWords,
  stopsBetween,
  stopsOf,
  toggled,
  valueLadder,
  valuesBetween,
  viewInState,
  wheelSteps,
  widened,
  windowOf,
  windowWrites,
  zoomSpan,
} from './exploration.js';
// Phase 3125 — the row a clicked mark was drawn from.
export { rowOfMarkId } from './markIds.js';
export { lowerSparklineNode, tryLowerSparkline } from './sparkline.js';
