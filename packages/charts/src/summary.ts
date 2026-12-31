// @fuaran-ui/charts — the accessible summary (Phase 921).
//
// One module of the package split along its section boundaries (Phase 2076); the
// package entry (index.ts) re-exports the public surface unchanged.

import type { ChartYScale } from '@fuaran-ui/schema';
import { chartDrawsSeries } from '@fuaran-ui/schema';

import { formatNum } from './layout.js';
import { ELLIPSIS } from './textMetrics.js';
import type { PlottedSeries } from './series.js';
import type { ChartLowerSpec } from './spec.js';
import { WITHHELD_WORD } from './spec.js';

// ─── The accessible summary (Phase 921) ──────────────────────────────────────
//
// NORMATIVE CROSS-HOST SPEC, ported verbatim from the F# reference and pinned by
// the `chart-lowering/*` goldens; `docs/CHARTS-DRAWING-PRIMITIVE-DESIGN.md` §4i
// carries the language-neutral statement.
//
// The drawing root is `role="img"`, which presents the chart as ONE graphic and
// does not traverse into it — so the per-mark `<title>`s are never announced.
// Operator decision 2026-08-18: the root keeps that role, and the lowering
// generates a deterministic summary as the drawing's `description`, which the
// SVG builder wires to the root's `aria-label`. The title is NOT part of the
// summary: it is a `TextSource` whose bound/i18n arms resolve only at render
// time, so the builder composes it in front instead.

/** The clause separator + terminator. Periods, not commas: a screen reader
 * pauses at a sentence boundary. */
const SUMMARY_CLAUSE_SEPARATOR = '. ';

/** At most this many series are NAMED before the summary folds the rest into a
 * count — a legibility bound, not a technical one. */
export const SUMMARY_MAX_SERIES_NAMED = 4;

/** At most this many ANNOTATIONS are named in one annotation clause (Phase 1494)
 * before that clause folds the rest into a count — the same legibility bound
 * `SUMMARY_MAX_SERIES_NAMED` states, for the same reason, over a different list.
 * It is a SEPARATE constant rather than a reuse of that one because the two lists
 * are different things: a chart carrying twenty markers and four series is an
 * ordinary chart, and a future decision to fold one list sooner must not silently
 * move the other. */
export const SUMMARY_MAX_ANNOTATIONS_NAMED = 4;

/** The per-NAME character cap (a series field, a category label) — untrusted
 * strings straight off the data feed. */
export const SUMMARY_MAX_NAME_CHARS = 32;

/** The whole summary's character cap. */
const SUMMARY_MAX_CHARS = 320;

/** Truncate to at most `maxChars`, marking the cut with the ellipsis. The cut
 * never splits a UTF-16 surrogate pair — a boundary landing between a high and a
 * low surrogate moves one unit earlier. */
export const clampText = (maxChars: number, s: string): string => {
  if (s.length <= maxChars) return s;
  let cut = maxChars - 1;
  const prev = s.charCodeAt(cut - 1);
  if (cut > 0 && prev >= 0xd800 && prev <= 0xdbff) cut -= 1;
  return s.slice(0, cut) + ELLIPSIS;
};

/** The kinds that are not called by their name and "chart". */
const OWN_WORDS: Partial<Record<ChartLowerSpec['kind'], string>> = {
  Histogram: 'Histogram',
  BoxPlot: 'Box plot',
  RangeBar: 'Range bar chart',
  Treemap: 'Treemap',
  Sankey: 'Flow diagram',
  Choropleth: 'Region map',
  NestedFunnel: 'Nested funnel chart',
  CorrespondenceMap: 'Correspondence map',
};

/** The chart's kind in words. Stacking earns a word only on the marks whose
 * geometry it changes — the same rule the lowering itself applies.
 *
 * Phase 3126 — a chart whose series are of more than one kind names each, in the
 * order they are painted, and a stack of shares says so. */
export const summaryKindWords = (
  kind: ChartLowerSpec['kind'],
  normalized: boolean,
  plotted: readonly PlottedSeries[],
): string => {
  const own = OWN_WORDS[kind];
  if (own !== undefined) return own;
  if (!chartDrawsSeries(kind)) return `${kind} chart`;
  const marks = (['Area', 'Bar', 'Line'] as const).flatMap((mark) => {
    const drawn = plotted.filter((s) => s.kind === mark);
    const stack = drawn.some((s) => s.stacked) ? (normalized ? '100% stacked ' : 'stacked ') : '';
    return drawn.length === 0 ? [] : [stack + mark.toLowerCase()];
  });
  if (marks.length === 0) return `${kind} chart`;
  const [first] = marks as [string, ...string[]];
  return marks.length === 1
    ? `${first[0]!.toUpperCase()}${first.slice(1)} chart`
    : `Combined ${marks.slice(0, -1).join(', ')} and ${marks[marks.length - 1]!} chart`;
};

/** What a summary says of an axis scaled any other way than from zero (Phase 3127, D91). An
 * axis of dates says so in every value read off it. */
export const scaleClauses = (axis: string, scale: ChartYScale | undefined): string[] => {
  switch (scale?.kind) {
    case 'FitData':
      return [`${axis} does not start at zero`];
    case 'Log10':
      return [`${axis} is logarithmic`];
    case 'SymLog':
      return [
        `${axis} is symmetric logarithmic, linear within ${formatNum(scale.linearThreshold)} of zero`,
      ];
    default:
      return [];
  }
};

/** A summary: its clauses in order, bounded. */
export const summaryOf = (clauses: readonly string[]): string =>
  clampText(SUMMARY_MAX_CHARS, `${clauses.join(SUMMARY_CLAUSE_SEPARATOR)}.`);

/** Phase 2809 (D38) — the summary clause that counts `k` withheld values: none
 * when nothing is withheld, so a chart with no withheld value gains no clause.
 * Phase 2810 — shared by the series arms and the Heatmap arm (one value a cell). */
export const withheldClause = (k: number): string[] =>
  k === 0 ? [] : k === 1 ? [`1 value ${WITHHELD_WORD}`] : [`${k} values ${WITHHELD_WORD}`];

/** As {@link withheldClause}, for a chart that draws no withheld flow at all (Phase 3130,
 * D95). */
export const withheldFlowsClause = (k: number): string[] =>
  k === 0 ? [] : [`${k} ${k === 1 ? 'flow' : 'flows'} ${WITHHELD_WORD}`];
