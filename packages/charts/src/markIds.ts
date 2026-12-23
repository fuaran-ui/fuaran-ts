// @fuaran-ui/charts — mark identity, read backwards (Phase 3125).
//
// The twin of the reference host's `Charts.rowOfMarkId` (Phase 933): the row a
// clicked mark was drawn from. It lives beside the lowering because the id's
// format is the lowering's own (`withMark`, `placeInPanel`), and a second
// statement of it elsewhere would be free to drift.

import { chartTimePlace } from '@fuaran-ui/schema';

import { heatmapCellKey } from './heatmap.js';
import { formatNum } from './layout.js';
import type { ChartLowerSpec, ChartRow } from './spec.js';
import { facetApplies, isTimeScale, presentValueOf, stringOf } from './spec.js';

/** The x key a row contributes to its mark's id, in the form its kind stamps. */
export const unfacetedMarkKeyOf = (spec: ChartLowerSpec): ((row: ChartRow) => string) => {
  const category = (row: ChartRow): string => stringOf(row, spec.xField);
  return spec.kind === 'Scatter'
    ? (row: ChartRow): string => {
        const x = isTimeScale(spec)
          ? (chartTimePlace(spec, category(row)) ?? 0.0)
          : presentValueOf(row, spec.xField);
        // A missing x has no position and draws no mark, so it keys nothing.
        return x === undefined ? '' : formatNum(x);
      }
    : spec.kind === 'Heatmap'
      ? (row: ChartRow): string =>
          heatmapCellKey(category(row), stringOf(row, spec.yFields[0] ?? ''))
      : category;
};

/** What a row contributes to its mark's id after the series: its x key, behind the facet
 * key where the chart draws panels. */
const markKeyOf = (spec: ChartLowerSpec): ((row: ChartRow) => string) => {
  const unfaceted = unfacetedMarkKeyOf(spec);
  const facet = facetApplies(spec);
  return facet === undefined ? unfaceted : (row) => `${stringOf(row, facet)}|${unfaceted(row)}`;
};

/**
 * The row a mark was drawn from, by the id it carries (`data-fuaran-mark`):
 * the first whose key is the id's after its first `|`, as a category key may
 * hold one of its own. `undefined` for a mark that names no row: a line or an
 * area, which is one mark for its whole series, and rows that have moved on.
 */
export const rowOfMarkId = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  markId: string,
): ChartRow | undefined => {
  const cut = markId.indexOf('|');
  if (cut < 0) return undefined;
  const key = markId.slice(cut + 1);
  const keyOf = markKeyOf(spec);
  return rows.find((row) => keyOf(row) === key);
};
