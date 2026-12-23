// @fuaran-ui/charts — what a series chart is refused for (Phase 3127, D91, WIRE_FORMAT
// §3.6.48): the reference host's admission, in its order. One reading, which the lowering
// draws in place of the chart and the data table is withheld by. A value left out without
// a word would be a gap that says nothing. A withheld value is neither read nor counted.

import type { ChartRefusal } from './diagnostics.js';
import { exactValueText } from './numberFormat.js';
import { negativeShares, plottedSeries } from './series.js';
import type { ChartLowerSpec, ChartRow } from './spec.js';
import {
  MAX_FACETS,
  drawsTimeAxis,
  facetApplies,
  facetKeysOf,
  isWithheldRow,
  presentValueOf,
  stringOf,
} from './spec.js';
import { SUMMARY_MAX_NAME_CHARS, clampText } from './summary.js';
import { chartBinWords, chartTimePlace, firstBinProblem } from '@fuaran-ui/schema';

/** A refusal with its words: what the drawing shows and says. */
export interface Refusal {
  readonly refusal: ChartRefusal;
  readonly words: string;
}

const refuse = (
  code: ChartRefusal['code'],
  limit: number,
  observed: number,
  why: string,
): Refusal => ({ refusal: { code, limit, observed }, words: `Chart not rendered: ${why}` });

export const tooManySeries = (observed: number, limit: number): Refusal =>
  refuse('too-many-series', limit, observed, `${observed} series exceeds the limit of ${limit}.`);

export const tooManyPoints = (observed: number, limit: number): Refusal =>
  refuse(
    'too-many-points',
    limit,
    observed,
    `at least ${observed} data points exceeds the limit of ${limit} per series.`,
  );

/** ` (n such values)`, where there is more than the one named. */
const andOthers = (count: number): string => (count === 1 ? '' : ` (${count} such values)`);

const facets = (spec: ChartLowerSpec, rows: readonly ChartRow[]): Refusal | undefined => {
  const field = facetApplies(spec);
  const count = field === undefined ? 0 : facetKeysOf(field, rows).length;
  return count > MAX_FACETS
    ? refuse(
        'too-many-facets',
        MAX_FACETS,
        count,
        `${count} facets exceeds the limit of ${MAX_FACETS}.`,
      )
    : undefined;
};

const bins = (spec: ChartLowerSpec, rows: readonly ChartRow[]): Refusal | undefined => {
  if (spec.kind !== 'Histogram') return undefined;
  if (spec.yFields.length !== 1) return tooManySeries(spec.yFields.length, 1);
  const { binEndField } = spec;
  const found = firstBinProblem(
    rows.map((r) => [
      presentValueOf(r, spec.xField),
      binEndField === undefined ? undefined : presentValueOf(r, binEndField),
    ]),
  );
  if (found === undefined) return undefined;
  const [at, problem] = found;
  return refuse(
    `bin-${problem}`,
    rows.length,
    at + 1,
    `bin ${at + 1} of ${rows.length} ${chartBinWords(problem)}; a histogram's bins are in order, do not overlap and are all one width.`,
  );
};

const instants = (spec: ChartLowerSpec, rows: readonly ChartRow[]): Refusal | undefined => {
  if (spec.xScale !== 'Instant' || !drawsTimeAxis(spec)) return undefined;
  const unplaced = rows
    .map((r) => stringOf(r, spec.xField))
    .filter((text) => chartTimePlace(spec, text) === undefined);
  if (unplaced.length === 0) return undefined;
  const text = clampText(SUMMARY_MAX_NAME_CHARS, unplaced[0]!);
  return refuse(
    'not-an-instant',
    0,
    unplaced.length,
    `${text === '' ? 'an empty cell' : `'${text}'`} is not a timestamp the time axis can place${andOthers(unplaced.length)}; write one as 2026-03-01T09:30Z.`,
  );
};

const shares = (spec: ChartLowerSpec, rows: readonly ChartRow[]): Refusal | undefined => {
  const count = negativeShares(spec, rows);
  return count === 0
    ? undefined
    : refuse(
        'negative-shares',
        0,
        count,
        `${count} negative ${count === 1 ? 'value' : 'values'}; a share of a total has no meaning below zero.`,
      );
};

const logarithms = (spec: ChartLowerSpec, rows: readonly ChartRow[]): Refusal | undefined => {
  if (spec.yScale?.kind !== 'Log10' && spec.y2Scale?.kind !== 'Log10') return undefined;
  const released = rows.filter((r) => !isWithheldRow(spec.withheldField, r));
  const unplaced = plottedSeries(spec).flatMap((s) => {
    const [scale, format] = s.secondary
      ? [spec.y2Scale, spec.y2Format]
      : [spec.yScale, spec.valueFormat];
    if (scale?.kind !== 'Log10') return [];
    const fields = [
      s.field,
      ...(s.interval === undefined ? [] : [s.interval.low, s.interval.high]),
    ];
    return released.flatMap((r) =>
      fields.flatMap((field) => {
        const v = presentValueOf(r, field);
        return v !== undefined && v <= 0.0
          ? [
              `'${clampText(SUMMARY_MAX_NAME_CHARS, s.words)}' holds ${exactValueText(format, v)} at '${clampText(
                SUMMARY_MAX_NAME_CHARS,
                stringOf(r, spec.xField),
              )}'`,
            ]
          : [];
      }),
    );
  });
  return unplaced.length === 0
    ? undefined
    : refuse(
        'non-positive-on-log',
        0,
        unplaced.length,
        `${unplaced[0]!}, and a logarithmic axis has no place for a value at or below zero${andOthers(unplaced.length)}.`,
      );
};

/** Why a settled series chart whose series are named is not drawn over `rows`, or
 * `undefined` where it is. */
export const refusalOf = (spec: ChartLowerSpec, rows: readonly ChartRow[]): Refusal | undefined =>
  facets(spec, rows) ??
  bins(spec, rows) ??
  instants(spec, rows) ??
  shares(spec, rows) ??
  logarithms(spec, rows);
