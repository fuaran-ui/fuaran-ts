// The values a reader drags on a chart (Phase 3129, D94) — the twin of the reference host's
// `ChartHandlesTests`. `chart-lowering/handles/` pins each chart at rest and with values
// held: its drawing, where each handle stands and what it says, and its table.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import type { DrawingHandle, DrawingScale, DrawingSpec } from '@fuaran-ui/schema';
import { defaults, nodeId, scaleForward, scaleToHeld } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import type { ChartLowerSpec, ChartRow, ChartView } from '../src/index.js';
import { chartExploration, heldInRows, lower, rowOfMarkId, stage } from '../src/index.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const { viewInState } = chartExploration;

const DIR = join(wireCorpusRoot(), 'chart-lowering', 'handles');
const NAMES = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((f) => f.endsWith('.input.json'))
      .map((f) => f.slice(0, -'.input.json'.length))
      .sort()
  : [];

type State = Readonly<Record<string, unknown>>;
interface Case {
  readonly spec: ChartLowerSpec;
  readonly rows: readonly ChartRow[];
  readonly holds: readonly { readonly name: string; readonly state: State }[];
}

const read = (name: string): Case => {
  const input = JSON.parse(readFileSync(join(DIR, `${name}.input.json`), 'utf8')) as {
    node: unknown;
    data: ChartRow[];
    holds: Case['holds'];
  };
  const decoded = decodeNode(JSON.stringify(input.node));
  const kind = decoded.ok ? decoded.value.kind : undefined;
  if (kind?.kind !== 'Visualisation' || kind.visualisation.kind !== 'Chart')
    throw new Error(`${name}: the input is not a Chart this host decodes`);
  return { spec: kind.visualisation.spec, rows: input.data, holds: input.holds };
};

const viewOf = ({ spec }: Case, state: State): ChartView => viewInState(spec, (key) => state[key]);
const drawnIn = (c: Case, state: State): DrawingSpec =>
  stage(c.spec, c.rows).lower(undefined, viewOf(c, state));

const drawingJson = (name: string, spec: DrawingSpec): string =>
  encodeNode({
    id: nodeId(`chart-${name}`),
    kind: { kind: 'Display', display: { kind: 'Drawing', spec } },
    state: defaults.stateBehaviour<never>(),
    style: defaults.style,
  });

/** The one axis a chart's handle moves along. */
const axisOf = (h: DrawingHandle): { key: string; scale: DrawingScale; rest: number } =>
  h.xStateKey !== undefined
    ? { key: h.xStateKey, scale: h.xScale!, rest: h.x! }
    : { key: h.yStateKey!, scale: h.yScale!, rest: h.y! };

/** A drawing's handles as the vectors write them: where each stands, and what it holds. */
const handlesIn = (c: Case, state: State): unknown => {
  const view = viewOf(c, state);
  const readout = stage(c.spec, c.rows).readout(undefined, view)!;
  return drawnIn(c, state).handles.map((h) => {
    const { scale, rest } = axisOf(h);
    const index = Number(h.id.slice('handle-'.length));
    const now = view.held?.find(([i]) => i === index)?.[1] ?? rest;
    const place = Number(scaleForward(scale, now).toFixed(3));
    return {
      at: h.xStateKey !== undefined ? [place, h.y] : [h.x, place],
      holds: scaleToHeld(scale.kind, now),
      id: h.id,
      words: readout.handleWords(index, now),
    };
  });
};

describe.skipIf(NAMES.length === 0)('chart handles — the vectors (Phase 3129)', () => {
  it('the family is not empty', () => {
    expect(NAMES.length).toBeGreaterThanOrEqual(11);
  });

  it.each(NAMES)('%s — every hold draws and reads as the vector says', (name) => {
    const expected = JSON.parse(readFileSync(join(DIR, `${name}.expected.json`), 'utf8')) as Record<
      string,
      { drawing: unknown; handles: unknown; table: unknown }
    >;
    const c = read(name);
    expect(c.holds.map((h) => h.name).sort()).toEqual(Object.keys(expected).sort());
    for (const { name: hold, state } of c.holds) {
      const { drawing, handles, table } = expected[hold]!;
      expect(handlesIn(c, state), `${hold}: handles`).toEqual(handles);
      expect(drawingJson(name, drawnIn(c, state)), `${hold}: drawing`).toBe(
        JSON.stringify(drawing),
      );
      const model = stage(c.spec, c.rows).tableModel(viewOf(c, state));
      expect(
        model && {
          caption: model.caption.kind === 'Literal' ? model.caption.value : model.caption,
          columns: model.columns,
          rowCount: model.rowCount,
          rows: model.rows,
        },
        `${hold}: table`,
      ).toEqual(table);
    }
  });
});

describe.skipIf(NAMES.length === 0)('chart handles (Phase 3129)', () => {
  const bars = read('bar-cap');

  it('moves the axis nowhere, whatever a handle holds', () => {
    for (const name of NAMES) {
      const c = read(name);
      const scales = (state: State): unknown =>
        drawnIn(c, state).handles.map((h) => axisOf(h).scale);
      for (const { state } of c.holds.filter((h) => !('days' in h.state) && !('hours' in h.state)))
        expect(scales(state), name).toEqual(scales({}));
    }
  });

  it('draws nothing new where a chart has no handles, or an empty list', () => {
    const { handles: _, ...plain } = bars.spec;
    expect(lower({ ...plain, handles: [] }, bars.rows)).toEqual(lower(plain, bars.rows));
    expect(lower(plain, bars.rows).handles).toEqual([]);
  });

  it('gives the row a click publishes the value that was drawn', () => {
    const held = viewOf(bars, { south: 70 }).held!;
    const rows = heldInRows(bars.spec, bars.rows, held);
    expect(rows.map((r) => r['actual'])).toEqual([42, 70, 58]);
    expect(bars.rows[1]!['actual']).toBe(31);
    const drawing = drawnIn(bars, { south: 70 });
    const capped = drawing.shapes.map((s) => s.style.markId).find((id) => id?.includes('South'));
    expect(rowOfMarkId(bars.spec, rows, capped!)).toMatchObject({ region: 'South', actual: 70 });
  });

  it('exports the rows it draws, in their own order', () => {
    const staged = stage(bars.spec, bars.rows);
    const order = (view?: ChartView): unknown[] =>
      staged.sortedRows(view).map((r) => [r['region'], r['actual']]);
    expect(order()).toEqual([
      ['West', 58],
      ['North', 42],
      ['South', 31],
    ]);
    expect(order(viewOf(bars, { south: 70 }))).toEqual([
      ['West', 58],
      ['North', 42],
      ['South', 70],
    ]);
  });

  it('moves one of two rows with one x: the one drawn is exported, tabled and clicked', () => {
    const c = read('repeated');
    const view = viewOf(c, { south: 70 });
    const staged = stage(c.spec, c.rows);
    // The first in the data, which is the last that is drawn.
    expect(staged.sortedRows(view).map((r) => [r['region'], r['count'], r['actual']])).toEqual([
      ['South', 2, 58],
      ['North', 1, 42],
      ['South', 1, 70],
    ]);
    expect(staged.tableModel(view)!.rows.map((r) => r[1])).toEqual(['58', '42', '70']);
    const tips = drawnIn(c, { south: 70 }).shapes.flatMap((s) =>
      s.style.markId === 'actual|South' ? [s.style.tip] : [],
    );
    expect(tips).toMatchObject([
      { value: 'actual · South · 58' },
      { value: 'actual · South · 70' },
    ]);
    const clicked = rowOfMarkId(c.spec, heldInRows(c.spec, c.rows, view.held!), 'actual|South');
    expect(clicked).toMatchObject({ count: 1, actual: 70 });
  });

  it("keeps a handle's name at the top of the axis, below the line, and not a stated line's", () => {
    const c = read('end-at-rest');
    const labels = (spec: ChartLowerSpec): number[] =>
      lower(spec, c.rows).shapes.flatMap((s) =>
        s.kind === 'Label' && s.text.kind === 'Literal' && s.text.value === 'Ceiling' ? [s.y] : [],
      );
    const top = lower(c.spec, c.rows).handles[0]!.yScale!.placeTo;
    expect(labels(c.spec)).toHaveLength(1);
    expect(labels(c.spec)[0]).toBeGreaterThan(top);
    const { handles, ...stated } = c.spec;
    const annotations = [{ kind: 'ReferenceLine', value: 50, label: handles![0]!.label }] as const;
    expect(labels({ ...stated, annotations })).toEqual([]);
  });

  it('leaves out a handle the validator refuses, and its line with it', () => {
    const c = read('threshold');
    const handle = c.spec.handles![0]!;
    const moves = { kind: 'ReferenceLine', min: 60, max: 0, value: 25 } as const;
    const upsideDown = { ...c.spec, handles: [{ ...handle, moves }] };
    expect(lower(upsideDown, c.rows)).toEqual(lower({ ...c.spec, handles: [] }, c.rows));
  });
});
