// ============================================================================
//  The chart-lowering seam (Phase 2434)
//
//  `@fuaran-ui/charts` is an OPTIONAL peer of this package and of
//  `@fuaran-ui/renderer-server`. Neither entry point imports it: the host hands
//  the charts module to `registerCharts` once, before the first render, and
//  both renderers' `Chart` and `Sparkline` arms read it from here.
//
//  Why registration and not a dynamic `import()`: `renderToHtml` is
//  synchronous, so an awaited import would change its signature; and a bundler
//  resolves an `import('@fuaran-ui/charts')` literal at build time, so a
//  browser consumer without charts installed would fail to build. A guarded
//  `require` has the same bundler problem and does not exist in an ES module.
//  Registration is the one shape that keeps the render API unchanged and
//  leaves no charts reference in the built output.
//
//  With nothing registered, a lowerable `Chart` renders the same placeholder an
//  unlowered chart kind always has, and a `Sparkline` renders the em-dash
//  element, on both tiers, so server output and client hydration agree.
//
//  The imports below are type-only and are erased from the built JavaScript.
// ============================================================================

import type {
  ChartExploration,
  heldInRows,
  isLowered,
  lower,
  rowOfMarkId,
  sortedRows,
  stage,
  tableModel,
  tryLowerSparkline,
} from '@fuaran-ui/charts';

/** The lowering functions the renderers call. The charts module satisfies it. */
export interface ChartLowering {
  readonly isLowered: typeof isLowered;
  readonly lower: typeof lower;
  readonly tryLowerSparkline: typeof tryLowerSparkline;
  /** Phase 2804 — a chart's data-table alternative. Optional, so a charts
   * module that predates it still registers: its charts offer no table. */
  readonly tableModel?: typeof tableModel;
  /** Phase 2768 — the rows in drawing order, which a chart's export file is
   * written in. Optional for the same reason: a charts module that predates it
   * still registers, and its charts offer no export. */
  readonly sortedRows?: typeof sortedRows;
  /** Phase 3059 — a chart read once, for its drawing, its table and its export.
   * Optional: a charts module that predates it is read through the three
   * functions above, each once (`readChart`). */
  readonly stage?: typeof stage;
  /** Phase 3125 — the row a clicked mark was drawn from. Optional: with a charts
   * module that predates it, a click on a chart selects nothing, as before. */
  readonly rowOfMarkId?: typeof rowOfMarkId;
  /** Phase 3128 — the steps a reader takes on a drawn chart. Optional: with a charts
   * module that predates it, a chart is its picture and its table, whole. */
  readonly chartExploration?: ChartExploration;
  /** Phase 3129 — the rows with the values a reader holds in them. Optional: a charts
   * module that predates it draws no handles, so nothing is held. */
  readonly heldInRows?: typeof heldInRows;
}

// Shared across the root barrel, the React-free `./treeModel` subpath, and
// ESM/CJS builds so a host calling `registerCharts` from either entry populates
// the slot both renderers read (Phase 2045).
const CHARTS_SLOT = Symbol.for('@fuaran-ui/renderer/chartLowering');
type ChartsSlotHost = { [CHARTS_SLOT]?: ChartLowering | null };

/**
 * Register the chart lowering both renderers use, before the first render:
 *
 * ```ts
 * import * as charts from '@fuaran-ui/charts';
 * import { registerCharts } from '@fuaran-ui/renderer';
 * registerCharts(charts);
 * ```
 *
 * Non-React server hosts can import `registerCharts` from the React-free
 * `@fuaran-ui/renderer/treeModel` subpath; both entries share the same slot.
 *
 * `null` clears the registration. A tree rendered with nothing registered shows
 * the chart placeholder and the sparkline em-dash instead of a picture.
 */
export const registerCharts = (charts: ChartLowering | null): void => {
  (globalThis as ChartsSlotHost)[CHARTS_SLOT] = charts;
};

/** The registered chart lowering, or `null` when the host registered none. */
export const registeredCharts = (): ChartLowering | null =>
  (globalThis as ChartsSlotHost)[CHARTS_SLOT] ?? null;
