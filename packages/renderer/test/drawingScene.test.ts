// ============================================================================
//  Phase 3125 — a chart with many marks as a scene, and the element under a
//  point of it. Pure: the same claims the reference host's suite makes of its
//  `DrawingScene`, over the same shapes.
//
//  The index is held to a brute force over every element, on drawings of more
//  than 10,000, and its cost is stated as elements tested, never as time.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { lower } from '@fuaran-ui/charts';
import type { DrawPoint, DrawStyle, DrawingSpec, Shape } from '@fuaran-ui/schema';

import type { BindingSources } from '../src/index.js';
import {
  CANVAS_MARK_THRESHOLD,
  type DrawingScene,
  MAX_CELLS_PER_ITEM,
  MAX_GRID_CELLS_PER_ITEM,
  MAX_SURFACE_PIXELS,
  MAX_SURFACE_SIDE,
  type TextMeasure,
  backingSize,
  canvasThreshold,
  drawingScene,
  fitViewBox,
  hitCounting,
  indexScene,
  itemCovers,
} from '../src/drawingScene.js';
import { marksExceed } from '../src/drawingSvg.js';

const sources: BindingSources = {};

/** A fixed sequence of numbers in [0, 1): the same probes on every run. */
const sequence = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

const fixed = <T>(value: T) => ({ kind: 'Static', value }) as const;
const filled = (colour: string): DrawStyle => ({ fill: fixed(colour) });
const stroked = (colour: string, width: number): DrawStyle => ({
  fill: fixed('none'),
  stroke: fixed(colour),
  strokeWidth: fixed(width),
});
const literal = (value: string) => ({ kind: 'Literal', value }) as const;

const drawing = (shapes: readonly Shape[], style: DrawStyle = {}): DrawingSpec => ({
  viewBox: { minX: 0, minY: 0, width: 1000, height: 600 },
  shapes,
  handles: [],
  style,
});

const sceneOf = (spec: DrawingSpec): DrawingScene => {
  const scene = drawingScene(sources, spec);
  if (scene === undefined) throw new Error('the drawing was declined');
  return scene;
};

const measureFor =
  (scene: DrawingScene): TextMeasure =>
  (look, text) => {
    const size = scene.looks[look]!.paint.fontSize ?? 16;
    return { width: 0.55 * size * text.length, ascent: 0.8 * size, descent: 0.2 * size };
  };

/** The answer without an index: every element, from the last painted down. */
const bruteForce = (
  scene: DrawingScene,
  measure: TextMeasure,
  x: number,
  y: number,
): number | undefined => {
  for (let i = scene.items.length - 1; i >= 0; i--) {
    if (itemCovers(measure, scene, scene.items[i]!, x, y)) return i;
  }
  return undefined;
};

const cloud = (n: number) => {
  const next = sequence(7);
  return Array.from({ length: n }, () => ({
    x: Math.round(next() * 1e6) / 1000,
    a: Math.round(next() * 5e5) / 1000,
    b: Math.round((300 + next() * next() * 200) * 1000) / 1000,
    s: 1 + next() * 40,
  }));
};

const categories = (n: number) => {
  const next = sequence(11);
  return Array.from({ length: n }, (_, i) => ({
    x: `c${String(i).padStart(5, '0')}`,
    a: 10 + next() * 90,
    b: 10 + next() * 90,
  }));
};

/** Every element kind the emitter draws, thousands of each, over and under one
 * another, some in groups. */
const everyShape = (n: number): DrawingSpec => {
  const next = sequence(23);
  const near = (p: DrawPoint): DrawPoint => ({
    x: p.x + next() * 30 - 15,
    y: p.y + next() * 30 - 15,
  });
  const shape = (i: number): Shape => {
    const style = {
      ...(i % 3 === 0 ? stroked('#111', 1 + next() * 4) : filled('#456')),
      markId: String(i),
    };
    const p = { x: next() * 1000, y: next() * 600 };
    switch (i % 9) {
      case 0:
        return { kind: 'Rectangle', ...p, width: 4 + next() * 12, height: 4 + next() * 12, style };
      case 1:
        return { kind: 'Rectangle', ...p, width: 14, height: 9, cornerRadius: 3, style };
      case 2:
        return { kind: 'Circle', cx: p.x, cy: p.y, r: 1 + next() * 6, style };
      case 3:
        return { kind: 'Ellipse', cx: p.x, cy: p.y, rx: 7, ry: 3, style };
      case 4:
        return {
          kind: 'Line',
          x1: p.x,
          y1: p.y,
          x2: p.x + 20,
          y2: p.y - 8,
          style: stroked('#222', 3),
        };
      case 5:
        return { kind: 'Polyline', points: [p, near(p), near(p)], style: stroked('#333', 2) };
      case 6:
        return { kind: 'Polygon', points: [p, near(p), near(p), near(p)], style };
      case 7:
        return {
          kind: 'Curve',
          commands: [
            { kind: 'MoveTo', to: p },
            { kind: 'CubicTo', control1: near(p), control2: near(p), to: near(p) },
            { kind: 'QuadraticTo', control: near(p), to: near(p) },
            { kind: 'Close' },
          ],
          style,
        };
      default:
        return {
          kind: 'Label',
          ...p,
          text: literal('Label'),
          style: {
            ...filled('#000'),
            fontSize: 11,
            textAnchor: i % 2 === 0 ? 'Middle' : 'End',
            rotation: i % 90,
          },
        };
    }
  };
  const shapes = Array.from({ length: n }, (_, i) => shape(i));
  // What spans the drawing: gridlines and a wash, listed apart.
  return drawing([
    ...Array.from(
      { length: 21 },
      (_, i): Shape => ({
        kind: 'Line',
        x1: 0,
        y1: i * 30,
        x2: 1000,
        y2: i * 30,
        style: stroked('#ddd', 1),
      }),
    ),
    { kind: 'Group', children: shapes.slice(0, n / 2), style: { ...filled('#789'), markId: 'g' } },
    { kind: 'Rectangle', x: 100, y: 100, width: 800, height: 40, style: filled('#eee') },
    ...shapes.slice(n / 2),
  ]);
};

/** Hold the index to the brute force at `probes` points in the drawing and a
 * little outside it, and answer the most and the mean elements tested. */
const agrees = (probes: number, spec: DrawingSpec): { most: number; mean: number } => {
  const scene = sceneOf(spec);
  expect(scene.items.length).toBeGreaterThan(10_000);
  const measure = measureFor(scene);
  const index = indexScene(measure, scene);
  const next = sequence(101);
  const { width, height } = scene.viewBox;
  let most = 0;
  let total = 0;
  let hits = 0;
  const wrong: unknown[] = [];
  for (let i = 0; i < probes; i++) {
    let [x, y] = [(next() * 1.1 - 0.05) * width, (next() * 1.1 - 0.05) * height];
    if (i % 2 === 0) {
      // Beside a mark, so a dense and a sparse chart are both hit.
      const g = scene.items[Math.floor(next() * scene.items.length)]!.geometry;
      const jitter = (v: number, by: number): number => v + (next() * 2 - 1) * by;
      [x, y] =
        g.kind === 'Ellipse'
          ? [jitter(g.cx, 1.5 * g.rx), jitter(g.cy, 1.5 * g.ry)]
          : g.kind === 'Rect'
            ? [jitter(g.x + g.w / 2, 0.7 * g.w), jitter(g.y + g.h / 2, 0.7 * g.h)]
            : g.kind === 'Line'
              ? [(g.x1 + g.x2) / 2, jitter((g.y1 + g.y2) / 2, 2)]
              : g.kind === 'Path'
                ? [jitter(g.runs[0]!.xs[0]!, 4), jitter(g.runs[0]!.ys[0]!, 4)]
                : [jitter(g.x, 4), jitter(g.y, 4)];
    }
    const { found, tested } = hitCounting(index, x, y);
    most = Math.max(most, tested);
    total += tested;
    if (found !== undefined) hits++;
    const expected = bruteForce(scene, measure, x, y);
    if (found !== expected) wrong.push({ x, y, found, expected });
  }
  expect(wrong).toEqual([]);
  expect(hits).toBeGreaterThan(probes / 10);
  return { most, mean: total / probes };
};

const base = { xField: 'x', yFields: ['a', 'b'], stacked: false } as const;

describe('the index and a brute force name the same mark (Phase 3125)', () => {
  it('over a scatter of 11,000 points, testing a few dozen', () => {
    const { most, mean } = agrees(2000, lower({ ...base, kind: 'Scatter' }, cloud(5500)));
    // A brute force tests about 5,500 on average.
    expect(mean).toBeLessThan(60);
    expect(most).toBeLessThan(300);
  });

  it('over sized points', () => {
    agrees(1000, lower({ ...base, kind: 'Scatter', sizeField: 's', yFields: ['a'] }, cloud(10500)));
  });

  it('over 11,000 stacked bars', () => {
    agrees(1000, lower({ ...base, kind: 'Bar', stacked: true }, categories(5500)));
  });

  it('over every element kind, grouped and turned, within the bounds on the index', () => {
    const spec = everyShape(10_800);
    expect(agrees(1500, spec).mean).toBeLessThan(120);
    const scene = sceneOf(spec);
    const index = indexScene(measureFor(scene), scene);
    expect(index.wide.length).toBeGreaterThan(0);
    expect(index.entries.length).toBeLessThanOrEqual(scene.items.length * MAX_CELLS_PER_ITEM);
    expect(index.columns * index.rows).toBeLessThanOrEqual(
      scene.items.length * MAX_GRID_CELLS_PER_ITEM,
    );
  });

  it('over a drawing with nothing in it', () => {
    const scene = sceneOf(drawing([]));
    expect(hitCounting(indexScene(measureFor(scene), scene), 5, 5)).toEqual({
      found: undefined,
      tested: 0,
    });
  });
});

describe('an element is hit where it is painted', () => {
  const hit = (shape: Shape, x: number, y: number): boolean => {
    const scene = sceneOf(drawing([shape]));
    return itemCovers(measureFor(scene), scene, scene.items[0]!, x, y);
  };
  const rect = (style: DrawStyle, cornerRadius?: number): Shape => ({
    kind: 'Rectangle',
    x: 10,
    y: 10,
    width: 20,
    height: 20,
    ...(cornerRadius !== undefined ? { cornerRadius } : {}),
    style,
  });

  it('a rectangle, filled, outlined and rounded', () => {
    expect(hit(rect(filled('#000')), 10, 10)).toBe(true);
    expect(hit(rect(filled('#000')), 30.5, 20)).toBe(false);
    expect(hit(rect(stroked('#000', 4)), 20, 20)).toBe(false);
    expect(hit(rect(stroked('#000', 4)), 8.5, 8.5)).toBe(true);
    expect(hit(rect(stroked('#000', 4)), 11.5, 20)).toBe(true);
    expect(hit(rect(filled('#000'), 5), 10.5, 10.5)).toBe(false);
    expect(hit(rect(filled('#000'), 5), 12, 12)).toBe(true);
  });

  it('a line, cut square, and a path, capped round', () => {
    const line: Shape = { kind: 'Line', x1: 0, y1: 0, x2: 10, y2: 0, style: stroked('#000', 2) };
    expect(hit(line, 5, 0.9)).toBe(true);
    expect(hit(line, 10.5, 0)).toBe(false);
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    expect(hit({ kind: 'Polyline', points, style: stroked('#000', 2) }, 10.5, 0)).toBe(true);
  });

  it('text turned a quarter runs down from its anchor', () => {
    const turned: Shape = {
      kind: 'Label',
      x: 100,
      y: 100,
      text: literal('Rotated'),
      style: { ...filled('#000'), fontSize: 10, rotation: 90 },
    };
    expect(hit(turned, 102, 110)).toBe(true);
    expect(hit(turned, 110, 98)).toBe(false);
  });
});

describe('what a scene holds, and what is declined', () => {
  const circle = (style: DrawStyle): Shape => ({ kind: 'Circle', cx: 5, cy: 5, r: 4, style });

  it('an element takes its group’s paint, mark and title where it has none', () => {
    const scene = sceneOf(
      drawing([
        {
          kind: 'Group',
          children: [circle({}), circle({ ...filled('red'), markId: 'own', tip: literal('Own') })],
          style: { ...filled('blue'), markId: 'group', tip: literal('Group') },
        },
      ]),
    );
    const read = scene.items.map((i) => [scene.looks[i.look]!.paint.fill, i.markId, i.tip]);
    expect(read).toEqual([
      ['blue', 'group', 'Group'],
      ['red', 'own', 'Own'],
    ]);
  });

  it('a dash is part of how an element looks, and a group’s is taken as its stroke is', () => {
    const scene = sceneOf(
      drawing([
        {
          kind: 'Group',
          children: [circle({}), circle({ strokeDash: [3] })],
          style: { ...stroked('blue', 1), strokeDash: [6, 6] },
        },
        circle(stroked('blue', 1)),
      ]),
    );
    expect(scene.items.map((i) => scene.looks[i.look]!.paint.strokeDash)).toEqual([
      '6 6',
      '3',
      undefined,
    ]);
  });

  it('declines what a canvas would composite differently', () => {
    const faint: DrawStyle = { opacity: fixed(0.5) };
    const group = (style: DrawStyle, child: Shape): DrawingSpec =>
      drawing([{ kind: 'Group', children: [child], style }]);
    const path: Shape = { kind: 'Polyline', points: [{ x: 0, y: 0 }], style: {} };
    expect(drawingScene(sources, drawing([circle(filled('red'))], faint))).toBeUndefined();
    expect(drawingScene(sources, group(faint, circle({})))).toBeUndefined();
    expect(
      drawingScene(sources, drawing([circle({ ...faint, stroke: fixed('red') })])),
    ).toBeUndefined();
    expect(drawingScene(sources, group(stroked('red', 1), path))).toBeUndefined();
    expect(drawingScene(sources, drawing([circle({ ...filled('red'), ...faint })]))).toBeDefined();
    let deep: Shape = circle({});
    for (let i = 0; i < 300; i++) deep = { kind: 'Group', children: [deep], style: {} };
    expect(drawingScene(sources, drawing([deep]))).toBeUndefined();
  });

  it('no chart the lowering draws is declined', () => {
    const rows = cloud(12).map((r, i) => ({ ...r, c: `c${i}`, w: i === 3, lo: 1, hi: 400 }));
    for (const spec of [
      { ...base, kind: 'Bar', xField: 'c' },
      { ...base, kind: 'Line', xField: 'c', dataLabels: 'Ends' },
      { ...base, kind: 'Area', xField: 'c', stacked: true, withheldField: 'w' },
      { ...base, kind: 'Scatter', sizeField: 's' },
      { ...base, kind: 'Scatter', yFields: ['a'], interval: { low: 'lo', high: 'hi' } },
      { ...base, kind: 'Pie', xField: 'c', yFields: ['a'] },
      { ...base, kind: 'Heatmap', xField: 'c', yFields: ['c', 'a'] },
      // Phase 3126 — every mark in every role, on both axes.
      {
        ...base,
        kind: 'Bar',
        xField: 'c',
        yFields: [],
        withheldField: 'w',
        series: (['Bar', 'Line', 'Area'] as const).flatMap((kind, k) =>
          (['Forecast', 'Comparison'] as const).map((role, r) => ({
            field: ['a', 'b', 's', 'x', 'lo', 'hi'][2 * k + r]!,
            kind,
            role,
            axis: r === 0 ? ('Primary' as const) : ('Secondary' as const),
            interval: { low: 'lo', high: 'hi' },
          })),
        ),
      },
    ] as const) {
      expect(drawingScene(sources, lower(spec, rows)), spec.kind).toBeDefined();
    }
  });
});

describe('the threshold and the viewport', () => {
  it('counts leaf elements, strictly', () => {
    const line: Shape = { kind: 'Line', x1: 0, y1: 0, x2: 1, y2: 1, style: {} };
    const spec = drawing([line, { kind: 'Group', children: [line, line], style: {} }]);
    expect(marksExceed(3, spec)).toBe(false);
    expect(marksExceed(2, spec)).toBe(true);
  });

  it('counts a long path by its points (Phase 3131)', () => {
    const path = (points: number): Shape => ({
      kind: 'Curve',
      commands: Array.from({ length: points }, (_, i) => ({ kind: 'LineTo', to: { x: i, y: 0 } })),
      style: {},
    });
    expect(marksExceed(1, drawing([path(9)]))).toBe(false);
    expect(marksExceed(1, drawing([path(10)]))).toBe(true);
    expect(marksExceed(99, drawing([path(499)]))).toBe(false);
    expect(marksExceed(99, drawing([path(500)]))).toBe(true);
  });

  it('is 5,000 unless the policy says otherwise', () => {
    expect(CANVAS_MARK_THRESHOLD).toBe(5000);
    expect(canvasThreshold(undefined)).toBe(5000);
    expect(canvasThreshold({ canvasAbove: 12 })).toBe(12);
    expect(canvasThreshold('SvgOnly')).toBeUndefined();
  });

  it('fits a view box whole and centred, and holds a surface to what browsers paint', () => {
    const viewBox = { minX: 10, minY: 0, width: 100, height: 100 };
    expect(fitViewBox(viewBox, 400, 200)).toEqual({ scale: 2, offsetX: 80, offsetY: 0 });
    expect(fitViewBox(viewBox, 0, 200)).toBeUndefined();
    expect(backingSize(640, 400, 2)).toEqual([1280, 800]);
    const [w, h] = backingSize(20000, 9000, 4);
    expect(w).toBeLessThanOrEqual(MAX_SURFACE_SIDE);
    expect(w * h).toBeLessThanOrEqual(MAX_SURFACE_PIXELS * 1.001);
  });
});
