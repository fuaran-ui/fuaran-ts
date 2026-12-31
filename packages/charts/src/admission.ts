// @fuaran-ui/charts — what a series chart is refused for (Phase 3127, D91, WIRE_FORMAT
// §3.6.48): the reference host's admission, in its order. One reading, which the lowering
// draws in place of the chart and the data table is withheld by. A value left out without
// a word would be a gap that says nothing. A withheld value is neither read nor counted.

import type { ChartMarkRows } from '@fuaran-ui/schema';
import { chartFlowNodes, chartMarkRows } from '@fuaran-ui/schema';
import type { Format } from '@fuaran-ui/schema';
import { chartBinWords, chartMarkValues, chartTimePlace, firstBinProblem } from '@fuaran-ui/schema';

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

/** The reference host's cost caps (`ChartLimits.defaults`): the rows of a chart and the
 * cells of a heatmap (Phase 790), and the ribbons of a flow diagram and the nodes they run
 * between (Phase 3130, D95), past which its height can tell none apart. */
export const MAX_POINTS = 10_000;
const MAX_FLOWS = 1_000;
const MAX_FLOW_NODES = 200;
const MAX_FAN_WEDGES = 64;
const MAX_FUNNEL_STAGES = 16;
const MAX_WATERFALL_STEPS = 64;
const MAX_PAIRED_ENTITIES = 200;
const MAX_CORRESPONDENCE_POINTS = 500;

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

/** A value a logarithmic axis has no place for: what holds it, the row, its format and it. */
type Unplaced = readonly [string, ChartRow, Format | undefined, number];

const onLogarithm = (spec: ChartLowerSpec, held: readonly Unplaced[]): Refusal | undefined => {
  const unplaced = held.filter(([, , , v]) => v <= 0.0);
  const [first] = unplaced;
  if (first === undefined) return undefined;
  const [name, row, format, v] = first;
  const quoted = (text: string): string => `'${clampText(SUMMARY_MAX_NAME_CHARS, text)}'`;
  return refuse(
    'non-positive-on-log',
    0,
    unplaced.length,
    `${quoted(name)} holds ${exactValueText(format, v)} at ${quoted(stringOf(row, spec.xField))}, and a logarithmic axis has no place for a value at or below zero${andOthers(unplaced.length)}.`,
  );
};

const logarithms = (spec: ChartLowerSpec, rows: readonly ChartRow[]): Refusal | undefined => {
  if (spec.yScale?.kind !== 'Log10' && spec.y2Scale?.kind !== 'Log10') return undefined;
  const released = rows.filter((r) => !isWithheldRow(spec.withheldField, r));
  return onLogarithm(
    spec,
    plottedSeries(spec).flatMap((s) => {
      const [scale, format] = s.secondary
        ? [spec.y2Scale, spec.y2Format]
        : [spec.yScale, spec.valueFormat];
      if (scale?.kind !== 'Log10') return [];
      const fields = [
        s.field,
        ...(s.interval === undefined ? [] : [s.interval.low, s.interval.high]),
      ];
      return released.flatMap((r) =>
        fields.flatMap((field): Unplaced[] => {
          const v = presentValueOf(r, field);
          return v === undefined ? [] : [[s.words, r, format, v]];
        }),
      );
    }),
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

/** What the rows of a kind drawn from its marks hold (Phase 3130, D95), read in drawing
 * order, or why the chart is not drawn. What is wrong with them is said of the rows as they
 * came, as the validator reads them. */
export const admittedMarks = (
  spec: ChartLowerSpec,
  rows: readonly ChartRow[],
  sorted: readonly ChartRow[],
): ChartMarkRows | Refusal => {
  if (rows.length > MAX_POINTS) return tooManyPoints(MAX_POINTS + 1, MAX_POINTS);
  const came = chartMarkRows(spec, rows);
  if ('problem' in came) return refuse('mark-shape', 0, 1, `the chart ${came.problem}.`);
  if (came.kind === 'Flows') {
    const { flows } = came.held;
    const nodes = chartFlowNodes(flows).length;
    if (flows.length > MAX_FLOWS)
      return refuse(
        'too-many-flows',
        MAX_FLOWS,
        flows.length,
        `${flows.length} flows exceeds the limit of ${MAX_FLOWS}.`,
      );
    if (nodes > MAX_FLOW_NODES)
      return refuse(
        'too-many-flow-nodes',
        MAX_FLOW_NODES,
        nodes,
        `flows between ${nodes} nodes exceeds the limit of ${MAX_FLOW_NODES}.`,
      );
  }
  if (came.kind === 'Fan' && came.held.slices.length * 2 > MAX_FAN_WEDGES) {
    const wedges = came.held.slices.length * 2;
    return refuse(
      'too-many-fan-wedges',
      MAX_FAN_WEDGES,
      wedges,
      `${wedges} fan wedges exceeds the limit of ${MAX_FAN_WEDGES}.`,
    );
  }
  if (came.kind === 'Funnel' && came.held.stages.length > MAX_FUNNEL_STAGES) {
    const count = came.held.stages.length;
    return refuse(
      'too-many-funnel-stages',
      MAX_FUNNEL_STAGES,
      count,
      `${count} funnel stages exceeds the limit of ${MAX_FUNNEL_STAGES}.`,
    );
  }
  if (came.kind === 'Waterfall' && came.held.bars.length > MAX_WATERFALL_STEPS) {
    const count = came.held.bars.length;
    return refuse(
      'too-many-waterfall-steps',
      MAX_WATERFALL_STEPS,
      count,
      `${count} waterfall steps exceeds the limit of ${MAX_WATERFALL_STEPS}.`,
    );
  }
  if (
    (came.kind === 'Dumbbells' || came.kind === 'Slopes') &&
    came.held.rows.length > MAX_PAIRED_ENTITIES
  ) {
    const count = came.held.rows.length;
    return refuse(
      'too-many-paired-entities',
      MAX_PAIRED_ENTITIES,
      count,
      `${count} paired entities exceeds the limit of ${MAX_PAIRED_ENTITIES}.`,
    );
  }
  if (came.kind === 'Biplot' && came.held.points.length > MAX_CORRESPONDENCE_POINTS) {
    const count = came.held.points.length;
    return refuse(
      'too-many-correspondence-points',
      MAX_CORRESPONDENCE_POINTS,
      count,
      `${count} correspondence points exceeds the limit of ${MAX_CORRESPONDENCE_POINTS}.`,
    );
  }
  if (spec.yScale?.kind === 'Log10') {
    const released = sorted.filter((r) => !isWithheldRow(spec.withheldField, r));
    const refusal = onLogarithm(
      spec,
      chartMarkValues(spec).flatMap((field) =>
        released.flatMap((r): Unplaced[] => {
          const v = presentValueOf(r, field);
          return v === undefined ? [] : [[field, r, spec.valueFormat, v]];
        }),
      ),
    );
    if (refusal !== undefined) return refusal;
  }
  const read = sorted === rows ? came : chartMarkRows(spec, sorted);
  return 'problem' in read ? refuse('mark-shape', 0, 1, `the chart ${read.problem}.`) : read;
};
