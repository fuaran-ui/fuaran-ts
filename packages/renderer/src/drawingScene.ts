// ============================================================================
//  A lowered chart's drawing as a scene a `<canvas>` paints (Phase 3125) — the
//  TypeScript twin of the reference host's `DrawingScene` (its D89).
//
//  The client draws a chart as one SVG element per mark. Above the policy's
//  threshold it paints the same drawing on a canvas instead, and answers clicks
//  and hovers from an index of the marks. This half is pure: it flattens a
//  `DrawingSpec` to the leaf elements its `<svg>` would hold, in paint order,
//  with the attributes each would carry, and finds the element under a point.
//  `render/DrawingCanvas.tsx` is the browser half.
//
//  What a canvas cannot draw faithfully is not drawn on one: `drawingScene`
//  answers `undefined`, and the whole chart is the `<svg>` it has always been.
// ============================================================================

import {
  type CurveCommand,
  type DrawPoint,
  type DrawStyle,
  type DrawingSpec,
  MAX_NODE_DEPTH,
  type Shape,
  type TextSource,
} from '@fuaran-ui/schema';

import { type BindingSources, renderText } from './bindings.js';
import { type PaintAttributes, accessibleName, paintAttributes } from './drawingSvg.js';

// ─── The policy ──────────────────────────────────────────────────────────────

/**
 * What the client draws a lowered chart with many marks on: a `<canvas>` when
 * its drawing would create strictly more than `canvasAbove` elements, or always
 * an `<svg>`. Absent means {@link CANVAS_MARK_THRESHOLD}. A string render, a
 * page's first hydrated render and an authored `Drawing` are an `<svg>`
 * whatever it says.
 */
export type MarkSurfacePolicy = 'SvgOnly' | { readonly canvasAbove: number };

/** The shipped threshold, in mark elements (`marksExceed`). */
export const CANVAS_MARK_THRESHOLD = 5000;

/** The threshold `policy` sets, or `undefined` when it admits no canvas. */
export const canvasThreshold = (policy: MarkSurfacePolicy | undefined): number | undefined =>
  policy === undefined
    ? CANVAS_MARK_THRESHOLD
    : policy === 'SvgOnly'
      ? undefined
      : policy.canvasAbove;

// ─── The scene ───────────────────────────────────────────────────────────────

/** One run of a path: its points in order, and whether it closes. */
export interface SubPath {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly closed: boolean;
}

/** What an element covers, in the drawing's user space. */
export type SceneGeometry =
  | {
      readonly kind: 'Rect';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      /** The corner radii as SVG uses them: already clamped. */
      readonly rx: number;
      readonly ry: number;
    }
  | {
      readonly kind: 'Line';
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  | {
      readonly kind: 'Ellipse';
      readonly cx: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
    }
  | {
      readonly kind: 'Path';
      /** What a painter draws, for a curve; `undefined` paints `runs`. */
      readonly commands: readonly CurveCommand[] | undefined;
      /** The outline, each curve segment flattened: what a point is tested against. */
      readonly runs: readonly SubPath[];
    }
  | {
      readonly kind: 'Text';
      readonly x: number;
      readonly y: number;
      /** As a browser lays it out: runs of white space collapsed. */
      readonly text: string;
      /** The turn about its own anchor point, in degrees. */
      readonly degrees: number;
    };

/** The SVG element a shape is drawn as. */
export type SceneElement =
  | 'rect'
  | 'line'
  | 'polyline'
  | 'polygon'
  | 'path'
  | 'circle'
  | 'ellipse'
  | 'text';

/** The attributes an element draws with, its ancestors' where it has none of its
 * own. Elements that draw alike share one. */
export interface SceneLook {
  readonly element: SceneElement;
  readonly paint: PaintAttributes;
  /** The round joins and caps a stroked path carries. */
  readonly round: boolean;
}

/** One leaf element. */
export interface SceneItem {
  readonly geometry: SceneGeometry;
  /** Its index in the scene's `looks`. */
  readonly look: number;
  /** The nearest `data-fuaran-mark`, its own or a group's; `''` for chrome. */
  readonly markId: string;
  /** The nearest `<title>`: its own, a group's, or the drawing's. */
  readonly tip: string;
}

export interface DrawingScene {
  readonly viewBox: DrawingSpec['viewBox'];
  /** In paint order: the last covers the others. */
  readonly items: readonly SceneItem[];
  readonly looks: readonly SceneLook[];
  /** The drawing's own attributes, which every look is resolved inside. */
  readonly root: PaintAttributes;
  /** The root `<title>`: the tooltip where no element is hit. */
  readonly title: string;
  /** The root's accessible name. */
  readonly name: string | undefined;
}

/** How many straight segments a curve segment is flattened to for the point
 * test. The painter draws the curve itself. */
const CURVE_STEPS = 24;

/** A coordinate as the SVG emitter writes it: a non-finite one is `0`. */
const finite = (v: number): number => (Number.isFinite(v) ? v : 0);

/** Text as SVG lays it out: white space collapsed to single spaces and trimmed. */
const collapse = (text: string): string =>
  text
    .split(/[ \n\r\t]+/)
    .filter((part) => part !== '')
    .join(' ');

const runOfPoints = (points: readonly DrawPoint[], closed: boolean): SubPath => ({
  xs: points.map((p) => finite(p.x)),
  ys: points.map((p) => finite(p.y)),
  closed,
});

/** The outline's runs, each curve segment flattened. */
const flatten = (commands: readonly CurveCommand[]): readonly SubPath[] => {
  const runs: SubPath[] = [];
  let xs: number[] = [];
  let ys: number[] = [];
  const finish = (closed: boolean): void => {
    if (xs.length > 0) runs.push({ xs, ys, closed });
    xs = [];
    ys = [];
  };
  const add = (x: number, y: number): void => {
    xs.push(finite(x));
    ys.push(finite(y));
  };
  // A segment with no point to start from draws nothing, in SVG as here.
  const curve = (at: (axis: 'x' | 'y', from: number, t: number) => number): void => {
    const x0 = xs[xs.length - 1];
    const y0 = ys[ys.length - 1];
    if (x0 === undefined || y0 === undefined) return;
    for (let i = 1; i <= CURVE_STEPS; i++)
      add(at('x', x0, i / CURVE_STEPS), at('y', y0, i / CURVE_STEPS));
  };
  for (const c of commands) {
    switch (c.kind) {
      case 'MoveTo':
        finish(false);
        add(c.to.x, c.to.y);
        break;
      case 'LineTo':
        add(c.to.x, c.to.y);
        break;
      case 'CubicTo':
        curve((axis, from, t) => {
          const u = 1 - t;
          return (
            u * u * u * from +
            3 * u * u * t * c.control1[axis] +
            3 * u * t * t * c.control2[axis] +
            t * t * t * c.to[axis]
          );
        });
        break;
      case 'QuadraticTo':
        curve((axis, from, t) => {
          const u = 1 - t;
          return u * u * from + 2 * u * t * c.control[axis] + t * t * c.to[axis];
        });
        break;
      case 'Close': {
        const x0 = xs[0];
        const y0 = ys[0];
        if (x0 === undefined || y0 === undefined) break;
        finish(true);
        // What follows a close starts where the run began.
        add(x0, y0);
      }
    }
  }
  // The point a close leaves behind is a run only if something follows it.
  if (xs.length > 1 || runs.length === 0) finish(false);
  return runs;
};

/** What a group hands down to the elements inside it. */
interface Inherited {
  readonly paint: PaintAttributes;
  readonly mark: string;
  readonly label: string;
}

/** Opacity is not inherited: an ancestor's is composited over the group. */
const inheritPaint = (outer: PaintAttributes, own: PaintAttributes): PaintAttributes => ({
  fill: own.fill ?? outer.fill,
  opacity: own.opacity,
  stroke: own.stroke ?? outer.stroke,
  strokeWidth: own.strokeWidth ?? outer.strokeWidth,
  strokeDash: own.strokeDash ?? outer.strokeDash,
  textAnchor: own.textAnchor ?? outer.textAnchor,
  fontFamily: own.fontFamily ?? outer.fontFamily,
  fontSize: own.fontSize ?? outer.fontSize,
  fontWeight: own.fontWeight ?? outer.fontWeight,
});

const paints = (paint: string | undefined, whenAbsent: boolean): boolean =>
  paint === undefined ? whenAbsent : paint !== 'none';

const translucent = (opacity: number | undefined): boolean => opacity !== undefined && opacity < 1;

/**
 * The drawing's leaf elements, or `undefined` for one a canvas would not paint
 * as its `<svg>` does:
 *
 * - a group, or the drawing itself, with an opacity below 1, which is composited
 *   as one layer over everything inside it;
 * - an element with an opacity below 1 that both fills and strokes, for the same
 *   reason: the two overlap;
 * - a path stroked only by an ancestor's stroke, which carries no round joins of
 *   its own; and
 * - shapes nested past the wire's depth limit, which the emitter marks.
 */
export const drawingScene = (
  sources: BindingSources,
  spec: DrawingSpec,
): DrawingScene | undefined => {
  const items: SceneItem[] = [];
  const looks: SceneLook[] = [];
  const lookIndex = new Map<string, number>();
  const textOf = (t: TextSource): string => renderText(sources, t);
  let faithful = true;

  const lookOf = (look: SceneLook): number => {
    const p = look.paint;
    const key = JSON.stringify([
      look.element,
      look.round,
      p.fill,
      p.stroke,
      p.strokeWidth,
      p.strokeDash,
      p.opacity,
      p.textAnchor,
      p.fontFamily,
      p.fontSize,
      p.fontWeight,
    ]);
    const held = lookIndex.get(key);
    if (held !== undefined) return held;
    looks.push(look);
    lookIndex.set(key, looks.length - 1);
    return looks.length - 1;
  };

  const add = (
    outer: Inherited,
    element: SceneElement,
    openShape: boolean,
    path: boolean,
    style: DrawStyle,
    geometry: SceneGeometry,
  ): void => {
    const own = paintAttributes(sources, openShape, style);
    const paint = inheritPaint(outer.paint, own);
    // A line has no inside to fill.
    const fills = element !== 'line' && paints(paint.fill, true);
    const strokes = paints(paint.stroke, false);
    if (translucent(paint.opacity) && fills && strokes) faithful = false;
    if (path && own.stroke === undefined && strokes) faithful = false;
    items.push({
      geometry,
      look: lookOf({ element, paint, round: path && own.stroke !== undefined }),
      markId: style.markId ?? outer.mark,
      tip: style.tip !== undefined ? textOf(style.tip) : outer.label,
    });
  };

  const walk = (depth: number, outer: Inherited, sh: Shape): void => {
    if (depth > MAX_NODE_DEPTH) faithful = false;
    if (!faithful) return;
    switch (sh.kind) {
      case 'Group': {
        const own = paintAttributes(sources, false, sh.style);
        if (translucent(own.opacity)) faithful = false;
        const inner: Inherited = {
          paint: inheritPaint(outer.paint, own),
          mark: sh.style.markId ?? outer.mark,
          label: sh.style.tip !== undefined ? textOf(sh.style.tip) : outer.label,
        };
        for (const child of sh.children) walk(depth + 1, inner, child);
        return;
      }
      case 'Rectangle': {
        const w = finite(sh.width);
        const h = finite(sh.height);
        // SVG clamps each radius to half its own side.
        const r = Math.max(0, finite(sh.cornerRadius ?? 0));
        add(outer, 'rect', false, false, sh.style, {
          kind: 'Rect',
          x: finite(sh.x),
          y: finite(sh.y),
          w,
          h,
          rx: Math.min(r, w / 2),
          ry: Math.min(r, h / 2),
        });
        return;
      }
      case 'Line':
        add(outer, 'line', false, false, sh.style, {
          kind: 'Line',
          x1: finite(sh.x1),
          y1: finite(sh.y1),
          x2: finite(sh.x2),
          y2: finite(sh.y2),
        });
        return;
      case 'Polyline':
        add(outer, 'polyline', true, true, sh.style, {
          kind: 'Path',
          commands: undefined,
          runs: [runOfPoints(sh.points, false)],
        });
        return;
      case 'Polygon':
        add(outer, 'polygon', false, true, sh.style, {
          kind: 'Path',
          commands: undefined,
          runs: [runOfPoints(sh.points, true)],
        });
        return;
      case 'Curve':
        add(outer, 'path', true, true, sh.style, {
          kind: 'Path',
          commands: sh.commands,
          runs: flatten(sh.commands),
        });
        return;
      case 'Circle':
        add(outer, 'circle', false, false, sh.style, {
          kind: 'Ellipse',
          cx: finite(sh.cx),
          cy: finite(sh.cy),
          rx: finite(sh.r),
          ry: finite(sh.r),
        });
        return;
      case 'Ellipse':
        add(outer, 'ellipse', false, false, sh.style, {
          kind: 'Ellipse',
          cx: finite(sh.cx),
          cy: finite(sh.cy),
          rx: finite(sh.rx),
          ry: finite(sh.ry),
        });
        return;
      case 'Label':
        add(outer, 'text', false, false, sh.style, {
          kind: 'Text',
          x: finite(sh.x),
          y: finite(sh.y),
          text: collapse(textOf(sh.text)),
          degrees: finite(sh.style.rotation ?? 0),
        });
    }
  };

  const root = paintAttributes(sources, false, spec.style);
  if (translucent(root.opacity)) return undefined;
  const title = spec.title !== undefined ? textOf(spec.title) : '';
  const outer: Inherited = { paint: root, mark: spec.style.markId ?? '', label: title };
  for (const shape of spec.shapes) walk(1, outer, shape);
  return faithful
    ? { viewBox: spec.viewBox, items, looks, root, title, name: accessibleName(sources, spec) }
    : undefined;
};

// ─── The exact test ──────────────────────────────────────────────────────────
//
// A browser hits an SVG element where it is painted: inside the outline when it
// fills, within half the stroke width of it when it strokes, and whatever the
// paint's transparency. The tests below say the same.

/** A line of text's extent about its anchor: how far it runs along the line, and
 * above and below the baseline. */
export interface TextExtent {
  readonly width: number;
  readonly ascent: number;
  readonly descent: number;
}

/** Measures a text under a look (by index), the one thing a drawing does not say
 * about itself. */
export type TextMeasure = (look: number, text: string) => TextExtent;

const insideRounded = (
  x: number,
  y: number,
  w: number,
  h: number,
  rx: number,
  ry: number,
  px: number,
  py: number,
): boolean => {
  if (w <= 0 || h <= 0 || px < x || px > x + w || py < y || py > y + h) return false;
  if (rx <= 0 || ry <= 0) return true;
  const nx = Math.max(x + rx - px, px - (x + w - rx), 0) / rx;
  const ny = Math.max(y + ry - py, py - (y + h - ry), 0) / ry;
  return nx * nx + ny * ny <= 1;
};

const insideEllipse = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  px: number,
  py: number,
): boolean => {
  if (rx <= 0 || ry <= 0) return false;
  const nx = (px - cx) / rx;
  const ny = (py - cy) / ry;
  return nx * nx + ny * ny <= 1;
};

/** The squared distance from a point to a segment, its ends rounded. */
const distanceSquared = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  px: number,
  py: number,
): number => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.min(1, Math.max(0, ((px - x1) * dx + (py - y1) * dy) / length));
  const ex = x1 + t * dx - px;
  const ey = y1 + t * dy - py;
  return ex * ex + ey * ey;
};

/** Each segment of a run, the closing one included when `closed`, until `visit`
 * answers `true`; whether it did. */
const someSegment = (
  run: SubPath,
  closed: boolean,
  visit: (x1: number, y1: number, x2: number, y2: number) => boolean,
): boolean => {
  const n = run.xs.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = i === n - 1 ? 0 : i + 1;
    if (visit(run.xs[i]!, run.ys[i]!, run.xs[j]!, run.ys[j]!)) return true;
  }
  return false;
};

/** A path's fill covers a point its outline winds round (SVG's `nonzero`), every
 * run closed for the purpose whether or not it closes. */
const windsRound = (runs: readonly SubPath[], px: number, py: number): boolean => {
  let winding = 0;
  for (const run of runs) {
    someSegment(run, true, (x1, y1, x2, y2) => {
      if (y1 <= py !== y2 <= py && x1 + ((py - y1) / (y2 - y1)) * (x2 - x1) > px) {
        winding += y2 > y1 ? 1 : -1;
      }
      return false;
    });
  }
  return winding !== 0;
};

/** A lone point is a dot only when its run closes on it, as `someSegment` reads it. */
const nearRuns = (runs: readonly SubPath[], reach: number, px: number, py: number): boolean =>
  runs.some((run) =>
    someSegment(
      run,
      run.closed,
      (x1, y1, x2, y2) => distanceSquared(x1, y1, x2, y2, px, py) <= reach * reach,
    ),
  );

/** Half the stroke an element is outlined with; 0 when it has none. */
const reachOf = (look: SceneLook): number =>
  paints(look.paint.stroke, false) ? Math.max(0, look.paint.strokeWidth ?? 1) / 2 : 0;

/** Where a line of text starts, along the line from its anchor. */
const textStart = (look: SceneLook, width: number): number =>
  look.paint.textAnchor === 'middle' ? -width / 2 : look.paint.textAnchor === 'end' ? -width : 0;

/** Whether the element is painted at `(px, py)`. */
export const itemCovers = (
  measure: TextMeasure,
  scene: DrawingScene,
  item: SceneItem,
  px: number,
  py: number,
): boolean => {
  const look = scene.looks[item.look]!;
  const fills = paints(look.paint.fill, true);
  const reach = reachOf(look);
  const g = item.geometry;
  switch (g.kind) {
    case 'Rect': {
      if (g.w <= 0 || g.h <= 0) return false;
      if (fills && insideRounded(g.x, g.y, g.w, g.h, g.rx, g.ry, px, py)) return true;
      if (reach <= 0) return false;
      // The outline: inside the box grown by the reach, outside it shrunk by it.
      const ring = (by: number): boolean =>
        insideRounded(
          g.x - by,
          g.y - by,
          g.w + 2 * by,
          g.h + 2 * by,
          g.rx > 0 ? g.rx + by : 0,
          g.ry > 0 ? g.ry + by : 0,
          px,
          py,
        );
      return ring(reach) && !ring(-reach);
    }
    case 'Line': {
      // Stroked with butt ends.
      const dx = g.x2 - g.x1;
      const dy = g.y2 - g.y1;
      const length = Math.sqrt(dx * dx + dy * dy);
      if (reach <= 0 || length <= 0) return false;
      const along = ((px - g.x1) * dx + (py - g.y1) * dy) / length;
      const across = Math.abs((px - g.x1) * dy - (py - g.y1) * dx) / length;
      return along >= 0 && along <= length && across <= reach;
    }
    case 'Ellipse':
      return (
        g.rx > 0 &&
        g.ry > 0 &&
        ((fills && insideEllipse(g.cx, g.cy, g.rx, g.ry, px, py)) ||
          (reach > 0 &&
            insideEllipse(g.cx, g.cy, g.rx + reach, g.ry + reach, px, py) &&
            !insideEllipse(g.cx, g.cy, g.rx - reach, g.ry - reach, px, py)))
      );
    case 'Path':
      return (
        (fills && windsRound(g.runs, px, py)) || (reach > 0 && nearRuns(g.runs, reach, px, py))
      );
    case 'Text': {
      if (g.text === '') return false;
      const extent = measure(item.look, g.text);
      const start = textStart(look, extent.width);
      // The point, turned back into the text's own frame.
      const a = (g.degrees * Math.PI) / 180;
      const dx = px - g.x;
      const dy = py - g.y;
      const along = dx * Math.cos(a) + dy * Math.sin(a);
      const across = dy * Math.cos(a) - dx * Math.sin(a);
      return (
        along >= start &&
        along <= start + extent.width &&
        across >= -extent.ascent &&
        across <= extent.descent
      );
    }
  }
};

/** `x0, y0, x1, y1`. */
type Box = readonly [number, number, number, number];

const boxAround = (xs: readonly number[], ys: readonly number[]): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < xs.length; i++) {
    x0 = Math.min(x0, xs[i]!);
    x1 = Math.max(x1, xs[i]!);
    y0 = Math.min(y0, ys[i]!);
    y1 = Math.max(y1, ys[i]!);
  }
  return [x0, y0, x1, y1];
};

const grown = ([x0, y0, x1, y1]: Box, by: number): Box => [x0 - by, y0 - by, x1 + by, y1 + by];

/** The element's bounding box, stroke included. */
const boundsOf = (measure: TextMeasure, scene: DrawingScene, item: SceneItem): Box => {
  const look = scene.looks[item.look]!;
  const reach = reachOf(look);
  const g = item.geometry;
  switch (g.kind) {
    case 'Rect':
      return grown([g.x, g.y, g.x + Math.max(0, g.w), g.y + Math.max(0, g.h)], reach);
    case 'Line':
      return grown(boxAround([g.x1, g.x2], [g.y1, g.y2]), reach);
    case 'Ellipse': {
      const rx = Math.max(0, g.rx);
      const ry = Math.max(0, g.ry);
      return grown([g.cx - rx, g.cy - ry, g.cx + rx, g.cy + ry], reach);
    }
    case 'Path':
      return grown(
        boxAround(
          g.runs.flatMap((r) => r.xs),
          g.runs.flatMap((r) => r.ys),
        ),
        reach,
      );
    case 'Text': {
      const extent = measure(item.look, g.text);
      const start = textStart(look, extent.width);
      const a = (g.degrees * Math.PI) / 180;
      const corners = [start, start + extent.width].flatMap((along) =>
        [-extent.ascent, extent.descent].map((across) => [along, across] as const),
      );
      return boxAround(
        corners.map(([along, across]) => g.x + along * Math.cos(a) - across * Math.sin(a)),
        corners.map(([along, across]) => g.y + along * Math.sin(a) + across * Math.cos(a)),
      );
    }
  }
};

// ─── The index ───────────────────────────────────────────────────────────────

/** The most cells one element is listed in. One that spans more (a gridline, an
 * axis, a band) is kept in a list every query reads instead, so the index is
 * never larger than this many entries an element. */
export const MAX_CELLS_PER_ITEM = 64;

/** The most cells the grid has for each element it indexes. */
export const MAX_GRID_CELLS_PER_ITEM = 4;

/**
 * A uniform grid over the elements' bounding boxes. A cell is as wide and as tall
 * as the MEAN box, so an ordinary mark falls in a few cells and an ordinary cell
 * holds a few marks; both are then grown alike until the grid has no more than
 * {@link MAX_GRID_CELLS_PER_ITEM} cells an element.
 */
export interface SceneIndex {
  readonly scene: DrawingScene;
  readonly measure: TextMeasure;
  readonly x0: number;
  readonly y0: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly columns: number;
  readonly rows: number;
  /** Cell `c` lists `entries[starts[c] .. starts[c + 1] - 1]`, element indices in
   * paint order. */
  readonly starts: Int32Array;
  readonly entries: Int32Array;
  /** The elements that span more cells than one is listed in, in paint order. */
  readonly wide: readonly number[];
}

/** Index a scene. */
export const indexScene = (measure: TextMeasure, scene: DrawingScene): SceneIndex => {
  const bounds = scene.items.map((item) => boundsOf(measure, scene, item));
  // An empty path covers nothing and has no box.
  const boxed = bounds.flatMap(([x0, y0, x1, y1], i) =>
    x1 >= x0 && y1 >= y0 && Number.isFinite(x0) ? [i] : [],
  );
  const count = boxed.length;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  let widths = 0;
  let heights = 0;
  for (const i of boxed) {
    const [ax, ay, bx, by] = bounds[i]!;
    x0 = Math.min(x0, ax);
    y0 = Math.min(y0, ay);
    x1 = Math.max(x1, bx);
    y1 = Math.max(y1, by);
    widths += bx - ax;
    heights += by - ay;
  }
  if (count === 0) [x0, y0, x1, y1] = [0, 0, 0, 0];

  const cells = (extent: number, cell: number): number =>
    extent <= 0 || cell <= 0 ? 1 : Math.max(1, Math.ceil(extent / cell));
  const across = cells(x1 - x0, widths / count);
  const down = cells(y1 - y0, heights / count);
  const most = Math.max(1, MAX_GRID_CELLS_PER_ITEM * count);
  const shrink = across * down > most ? Math.sqrt(most / (across * down)) : 1;
  const columns = Math.max(1, Math.trunc(Math.min(most, across * shrink)));
  const rows = Math.max(1, Math.trunc(Math.min(Math.max(1, most / columns), down * shrink)));
  const cellWidth = x1 > x0 ? (x1 - x0) / columns : 1;
  const cellHeight = y1 > y0 ? (y1 - y0) / rows : 1;

  const clamp = (last: number, v: number): number => Math.max(0, Math.min(last, Math.floor(v)));
  const span = (i: number): readonly [number, number, number, number] => {
    const [ax, ay, bx, by] = bounds[i]!;
    return [
      clamp(columns - 1, (ax - x0) / cellWidth),
      clamp(rows - 1, (ay - y0) / cellHeight),
      clamp(columns - 1, (bx - x0) / cellWidth),
      clamp(rows - 1, (by - y0) / cellHeight),
    ];
  };
  const wide: number[] = [];
  const placed: number[] = [];
  for (const i of boxed) {
    const [c0, r0, c1, r1] = span(i);
    ((c1 - c0 + 1) * (r1 - r0 + 1) > MAX_CELLS_PER_ITEM ? wide : placed).push(i);
  }
  const visit = (f: (cell: number, i: number) => void): void => {
    for (const i of placed) {
      const [c0, r0, c1, r1] = span(i);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) f(r * columns + c, i);
    }
  };

  const starts = new Int32Array(columns * rows + 1);
  visit((cell) => {
    starts[cell + 1]!++;
  });
  for (let c = 1; c < starts.length; c++) starts[c]! += starts[c - 1]!;
  const entries = new Int32Array(starts[columns * rows]!);
  const next = starts.slice();
  visit((cell, i) => {
    entries[next[cell]!++] = i;
  });
  return { scene, measure, x0, y0, cellWidth, cellHeight, columns, rows, starts, entries, wide };
};

/**
 * The top-most element painted at a point, by its index in the scene's `items`,
 * and how many elements were tested to find it. The point's cell and the wide
 * list are read together from the top of the paint order down, so the first that
 * covers the point is the one a reader sees.
 */
export const hitCounting = (
  index: SceneIndex,
  px: number,
  py: number,
): { readonly found: number | undefined; readonly tested: number } => {
  const { scene, measure, columns, rows, starts, entries, wide } = index;
  // The far edge belongs to the last cell.
  const cellOf = (v: number, start: number, size: number, count: number): number => {
    const at = Math.floor((v - start) / size);
    return at === count && v <= start + size * count + 1e-9 ? count - 1 : at;
  };
  const column = cellOf(px, index.x0, index.cellWidth, columns);
  const row = cellOf(py, index.y0, index.cellHeight, rows);
  const inside = column >= 0 && row >= 0 && column < columns && row < rows;
  const cell = row * columns + column;
  const first = inside ? starts[cell]! : 0;
  let a = inside ? starts[cell + 1]! - 1 : -1;
  let b = wide.length - 1;
  let tested = 0;
  while (a >= first || b >= 0) {
    const fromCell = a >= first ? entries[a]! : -1;
    const fromWide = b >= 0 ? wide[b]! : -1;
    const candidate = Math.max(fromCell, fromWide);
    if (candidate === fromCell) a--;
    else b--;
    tested++;
    if (itemCovers(measure, scene, scene.items[candidate]!, px, py)) {
      return { found: candidate, tested };
    }
  }
  return { found: undefined, tested };
};

/** The top-most element painted at a point. */
export const hitScene = (index: SceneIndex, px: number, py: number): SceneItem | undefined => {
  const { found } = hitCounting(index, px, py);
  return found === undefined ? undefined : index.scene.items[found];
};

// ─── The viewport ────────────────────────────────────────────────────────────

/** How user space maps to a surface: uniform, centred, the whole view box inside
 * it, as an `<svg>` with no `preserveAspectRatio` maps. */
export interface Fit {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export const fitViewBox = (
  viewBox: DrawingSpec['viewBox'],
  width: number,
  height: number,
): Fit | undefined => {
  if (!(viewBox.width > 0 && viewBox.height > 0 && width > 0 && height > 0)) return undefined;
  const scale = Math.min(width / viewBox.width, height / viewBox.height);
  return {
    scale,
    offsetX: (width - viewBox.width * scale) / 2 - viewBox.minX * scale,
    offsetY: (height - viewBox.height * scale) / 2 - viewBox.minY * scale,
  };
};

/** The longest side, and the most pixels, a painted surface is given: past
 * either, browsers hand back a canvas that draws nothing. */
export const MAX_SURFACE_SIDE = 16384;
export const MAX_SURFACE_PIXELS = 16777216;

/** The backing size for a box of CSS pixels at a pixel density, within the two
 * limits above. */
export const backingSize = (
  width: number,
  height: number,
  density: number,
): readonly [number, number] => {
  const w = width * density;
  const h = height * density;
  const shrink = Math.min(
    1,
    MAX_SURFACE_SIDE / Math.max(w, h),
    Math.sqrt(MAX_SURFACE_PIXELS / Math.max(1, w * h)),
  );
  return [Math.max(1, Math.round(w * shrink)), Math.max(1, Math.round(h * shrink))];
};
