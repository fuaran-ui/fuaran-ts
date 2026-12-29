// ============================================================================
//  Phase 525 — the canonical inline-SVG string for a `DisplayKind.Drawing`.
//
//  The TypeScript port of the F# `Fuaran.UI.Renderer.DrawingSvg` builder — the
//  ONE serialisation both the React client (via `dangerouslySetInnerHTML`) and
//  the string server renderer emit, so their `fuaran-*` class sets are parity by
//  construction (Lock A). A `Drawing` is resolved static geometry (Phase 524),
//  so it renders identically client + server. First-party, zero third-party dep.
//
//  Class vocabulary parity-locked to the F# reference (Lock B):
//  `fuaran-drawing` + `fuaran-drawing-{group,rect,line,polyline,polygon,curve,
//  circle,ellipse,label}`. a11y: `role="img"` + optional `<title>`/`<desc>`.
//  The bytes match the F# builder's `DrawingSvgTests` golden.
// ============================================================================

import {
  MAX_NODE_DEPTH,
  type CurveCommand,
  type DrawPoint,
  type DrawStyle,
  type DrawingSpec,
  type Shape,
} from '@fuaran-ui/schema';

import { type BindingSources, renderText, tryResolve } from './bindings.js';
import { decodeFieldText } from './fieldValue.js';
import { sanitizePaintValue } from './sanitize.js';

/** Canonical SVG number form — matches the F# `DrawingSvg.formatNum` (whole →
 * no decimal; else the shortest round-trip). JS `String` already drops `.0`. */
export const formatNum = (n: number): string => (Number.isFinite(n) ? String(n) : '0');

/** XML-escape text / attribute content (raw markup rides innerHTML). `&` first. */
const escape = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const point = (p: DrawPoint): string => `${formatNum(p.x)},${formatNum(p.y)}`;

const pointsAttr = (pts: readonly DrawPoint[]): string => pts.map(point).join(' ');

/** The typed `CurveCommand` list → an SVG path `d` string (no raw authored `d`). */
const pathD = (commands: readonly CurveCommand[]): string =>
  commands
    .map((c): string => {
      switch (c.kind) {
        case 'MoveTo':
          return `M${formatNum(c.to.x)} ${formatNum(c.to.y)}`;
        case 'LineTo':
          return `L${formatNum(c.to.x)} ${formatNum(c.to.y)}`;
        case 'CubicTo':
          return `C${formatNum(c.control1.x)} ${formatNum(c.control1.y)} ${formatNum(c.control2.x)} ${formatNum(c.control2.y)} ${formatNum(c.to.x)} ${formatNum(c.to.y)}`;
        case 'QuadraticTo':
          return `Q${formatNum(c.control.x)} ${formatNum(c.control.y)} ${formatNum(c.to.x)} ${formatNum(c.to.y)}`;
        case 'Close':
          return 'Z';
      }
    })
    .join(' ');

/** The presentation attributes a `DrawStyle` resolves to, by the values the
 * emitter writes (Phase 3125): one reading for the markup and for a canvas that
 * paints the same drawing (`drawingScene.ts`). */
export interface PaintAttributes {
  readonly fill: string | undefined;
  readonly opacity: number | undefined;
  readonly stroke: string | undefined;
  readonly strokeWidth: number | undefined;
  /** The stroke's dash as `stroke-dasharray` writes it (Phase 3126); `undefined`
   * for a solid stroke, and for a list that is no dash. */
  readonly strokeDash: string | undefined;
  readonly textAnchor: 'start' | 'middle' | 'end' | undefined;
  readonly fontFamily: string | undefined;
  readonly fontSize: number | undefined;
  readonly fontWeight: '300' | '400' | '700' | undefined;
}

/** A dash is one to eight finite lengths above zero (WIRE_FORMAT, `strokeDash`);
 * any other list is painted as no dash at all. */
const dashText = (lengths: DrawStyle['strokeDash']): string | undefined =>
  lengths !== undefined &&
  lengths.length >= 1 &&
  lengths.length <= 8 &&
  lengths.every((l) => Number.isFinite(l) && l > 0)
    ? lengths.map(formatNum).join(' ')
    : undefined;

/** A bound colour's text; `undefined` where the binding holds none, as for a number or the
 * rows of a calculation, and the shape is then drawn without the attribute (Phase 3306). A
 * stored `null` stays a value, no colour, which paints `none`. */
const colourText = (
  sources: BindingSources,
  binding: DrawStyle['fill'],
): string | null | undefined => {
  const value = binding !== undefined ? tryResolve(sources, binding) : undefined;
  return value === null ? value : decodeFieldText(value);
};

/** Read a style. Open shapes default `fill="none"`.
 *
 * A paint is a CLOSED colour grammar, not a free string. `escape` makes a value
 * safe as MARKUP and says nothing about what it MEANS, and a `url(…)` paint in
 * an SVG `fill` names a paint server the user agent FETCHES — on render, with no
 * user act, outside the egress policy. It also contains no character the generic
 * CSS rule forbids, which is why these two slots need a positive grammar. A
 * refused paint reads `none`: an empty `fill` INHERITS the enclosing group's
 * paint instead of clearing it. */
export const paintAttributes = (
  sources: BindingSources,
  defaultFillNone: boolean,
  style: DrawStyle,
): PaintAttributes => {
  const paint = (binding: DrawStyle['fill']): string | undefined => {
    const value = colourText(sources, binding);
    return value !== undefined ? sanitizePaintValue(value ?? '') : undefined;
  };
  const number = (binding: DrawStyle['opacity']): number | undefined => {
    const value = binding !== undefined ? tryResolve(sources, binding) : undefined;
    return value !== undefined ? (Number.isFinite(value) ? value : 0) : undefined;
  };
  return {
    fill: style.fill === undefined && defaultFillNone ? 'none' : paint(style.fill),
    opacity: number(style.opacity),
    stroke: paint(style.stroke),
    strokeWidth: number(style.strokeWidth),
    strokeDash: dashText(style.strokeDash),
    textAnchor:
      style.textAnchor === undefined
        ? undefined
        : style.textAnchor === 'Start'
          ? 'start'
          : style.textAnchor === 'Middle'
            ? 'middle'
            : 'end',
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight:
      style.emphasis === undefined
        ? undefined
        : style.emphasis === 'Quiet'
          ? '300'
          : style.emphasis === 'Normal'
            ? '400'
            : '700',
  };
};

/** `DrawStyle` → SVG presentation attributes (canonical order: fill, opacity,
 * stroke, stroke-width, stroke-dasharray, then the text-only attrs text-anchor, font-family,
 * font-size, font-weight — Phase 528.1). The text attrs are emitted only when
 * set (no-op on non-text shapes, which never carry them). */
const styleAttrs = (
  sources: BindingSources,
  defaultFillNone: boolean,
  style: DrawStyle,
): string => {
  const p = paintAttributes(sources, defaultFillNone, style);
  let out = '';
  if (p.fill !== undefined) out += ` fill="${escape(p.fill)}"`;
  if (p.opacity !== undefined) out += ` opacity="${formatNum(p.opacity)}"`;
  if (p.stroke !== undefined) out += ` stroke="${escape(p.stroke)}"`;
  if (p.strokeWidth !== undefined) out += ` stroke-width="${formatNum(p.strokeWidth)}"`;
  if (p.strokeDash !== undefined) out += ` stroke-dasharray="${p.strokeDash}"`;
  if (p.textAnchor !== undefined) out += ` text-anchor="${p.textAnchor}"`;
  if (p.fontFamily !== undefined) out += ` font-family="${escape(p.fontFamily)}"`;
  if (p.fontSize !== undefined) out += ` font-size="${formatNum(p.fontSize)}px"`;
  if (p.fontWeight !== undefined) out += ` font-weight="${p.fontWeight}"`;
  // Phase 642 — keyed mark identity: a data-bearing shape's derivation-based
  // id rides into the emitted SVG so marks are addressable (object constancy).
  if (style.markId !== undefined) out += ` data-fuaran-mark="${escape(style.markId)}"`;
  // Phase 3126 — the fact the mark draws, last in the fixed attribute order.
  if (style.factId !== undefined) out += ` data-fuaran-fact="${escape(style.factId)}"`;
  return out;
};

/** Phase 875 — round line joins + caps on a STROKED path shape (`Polyline` /
 * `Polygon` / `Curve`). A RENDERER default, not a wire field: `DrawStyle`
 * gains nothing, no fixture changes shape, and every host emits the same two
 * attributes from its own builder. SVG's initial `stroke-linejoin` is
 * `miter`, which spikes at the acute vertices a data polyline routinely has —
 * a visible artefact that carries no data.
 *
 * Emitted only when the shape actually strokes, so a fill-only polygon (an
 * area band) keeps its minimal attribute set. `Line` is deliberately
 * excluded: a round cap on the axis and gridline rules would overhang each
 * end by half the stroke width, lengthening chrome that is positioned
 * exactly. */
const strokeJoinAttrs = (sources: BindingSources, style: DrawStyle): string =>
  colourText(sources, style.stroke) !== undefined
    ? ' stroke-linejoin="round" stroke-linecap="round"'
    : '';

/** Phase 883 — the mark's hover readout as an SVG `<title>` CHILD of its own
 * element: the native browser tooltip and the element's accessible name, with
 * no script, so a statically-served page carries it. `<title>` must be the
 * FIRST child to be the accessible name, which is why every arm below emits it
 * ahead of any other content.
 *
 * A tip is the one `DrawStyle` field honoured on EVERY shape rather than only
 * on `Label` — the marks a reader hovers are bars, wedges and points, and a
 * `<title>` is inert geometry-wise on all of them (unlike `rotation`, whose
 * off-`Label` emission would move geometry).
 *
 * The text is XML-escaped through the same `escape` the label text and the
 * drawing `<title>` / `<desc>` use: this builder emits raw markup, so escaping
 * here is the whole defence, and the chart lowering feeds it UNTRUSTED
 * series/category strings straight off the data feed. */
const tipChild = (sources: BindingSources, style: DrawStyle): string =>
  style.tip !== undefined ? `<title>${escape(renderText(sources, style.tip))}</title>` : '';

/** The tail of a shape element carrying no child content of its own:
 * self-closing when untipped (byte-unchanged from pre-883), an open/close pair
 * wrapping the `<title>` when tipped. */
const closeTag = (sources: BindingSources, style: DrawStyle, element: string): string =>
  style.tip !== undefined ? `>${tipChild(sources, style)}</${element}>` : '/>';

const shapeSvg = (sources: BindingSources, sh: Shape, depth = 1): string => {
  if (depth > MAX_NODE_DEPTH) {
    return '<g class="fuaran-drawing-group fuaran-depth-exceeded" data-fuaran-drawing-depth="exceeded"/>';
  }
  switch (sh.kind) {
    case 'Group': {
      const inner = sh.children.map((c) => shapeSvg(sources, c, depth + 1)).join('');
      return `<g class="fuaran-drawing-group"${styleAttrs(sources, false, sh.style)}>${tipChild(sources, sh.style)}${inner}</g>`;
    }
    case 'Rectangle': {
      const rx = sh.cornerRadius !== undefined ? ` rx="${formatNum(sh.cornerRadius)}"` : '';
      return `<rect class="fuaran-drawing-rect" x="${formatNum(sh.x)}" y="${formatNum(sh.y)}" width="${formatNum(sh.width)}" height="${formatNum(sh.height)}"${rx}${styleAttrs(sources, false, sh.style)}${closeTag(sources, sh.style, 'rect')}`;
    }
    case 'Line':
      return `<line class="fuaran-drawing-line" x1="${formatNum(sh.x1)}" y1="${formatNum(sh.y1)}" x2="${formatNum(sh.x2)}" y2="${formatNum(sh.y2)}"${styleAttrs(sources, false, sh.style)}${closeTag(sources, sh.style, 'line')}`;
    case 'Polyline':
      return `<polyline class="fuaran-drawing-polyline" points="${pointsAttr(sh.points)}"${styleAttrs(sources, true, sh.style)}${strokeJoinAttrs(sources, sh.style)}${closeTag(sources, sh.style, 'polyline')}`;
    case 'Polygon':
      return `<polygon class="fuaran-drawing-polygon" points="${pointsAttr(sh.points)}"${styleAttrs(sources, false, sh.style)}${strokeJoinAttrs(sources, sh.style)}${closeTag(sources, sh.style, 'polygon')}`;
    case 'Curve':
      return `<path class="fuaran-drawing-curve" d="${pathD(sh.commands)}"${styleAttrs(sources, true, sh.style)}${strokeJoinAttrs(sources, sh.style)}${closeTag(sources, sh.style, 'path')}`;
    case 'Circle':
      return `<circle class="fuaran-drawing-circle" cx="${formatNum(sh.cx)}" cy="${formatNum(sh.cy)}" r="${formatNum(sh.r)}"${styleAttrs(sources, false, sh.style)}${closeTag(sources, sh.style, 'circle')}`;
    case 'Ellipse':
      return `<ellipse class="fuaran-drawing-ellipse" cx="${formatNum(sh.cx)}" cy="${formatNum(sh.cy)}" rx="${formatNum(sh.rx)}" ry="${formatNum(sh.ry)}"${styleAttrs(sources, false, sh.style)}${closeTag(sources, sh.style, 'ellipse')}`;
    case 'Label': {
      // Phase 877 — text rotation. Emitted here rather than in `styleAttrs`
      // because the pivot is the label's own anchor point, which the style
      // record does not know; `styleAttrs` is shared by every shape and stays
      // position-free. Anchoring at (x, y) is what makes rotation compose with
      // `textAnchor` — the text turns about the point it is aligned to.
      // Degrees, clockwise (SVG's own convention), so no sign conversion.
      const rot =
        sh.style.rotation !== undefined
          ? ` transform="rotate(${formatNum(sh.style.rotation)} ${formatNum(sh.x)} ${formatNum(sh.y)})"`
          : '';
      // The tip precedes the visible run — `<title>` is the accessible name
      // only as the FIRST child, and SVG renders it either way as nothing.
      return `<text class="fuaran-drawing-label" x="${formatNum(sh.x)}" y="${formatNum(sh.y)}"${rot}${styleAttrs(sources, false, sh.style)}>${tipChild(sources, sh.style)}${escape(renderText(sources, sh.text))}</text>`;
    }
  }
};

/** How many points of one path cost a page what an element of its own does (Phase 3131,
 * D96): a coastline is one element and thousands of points to stroke and hit-test. */
const POINTS_PER_MARK = 5;

/** What one shape counts as: one, or a path's points at {@link POINTS_PER_MARK} to one. */
const weight = (shape: Shape): number => {
  const points =
    shape.kind === 'Curve'
      ? shape.commands.length
      : shape.kind === 'Polyline' || shape.kind === 'Polygon'
        ? shape.points.length
        : 0;
  return Math.max(1, Math.floor(points / POINTS_PER_MARK));
};

/** Whether the drawing's `<svg>` would hold strictly more than `threshold` leaf
 * elements (every shape but a `Group`), a long path counting by its points, which is
 * what a page pays to lay out, style and hit-test (Phase 3125). Stops counting one past
 * the threshold, and builds nothing. */
export const marksExceed = (threshold: number, spec: DrawingSpec): boolean => {
  let found = 0;
  const count = (shapes: readonly Shape[]): boolean =>
    shapes.some((sh) =>
      sh.kind === 'Group' ? count(sh.children) : (found += weight(sh)) > threshold,
    );
  return count(spec.shapes);
};

// ─── The root's announced accessible name (Phase 921) ────────────────────────
//
// `role="img"` presents the drawing as ONE graphic and does not traverse into
// it, and `<desc>` is not uniformly mapped to the accessible description
// (Chromium has never exposed it) — so the value the markup has carried since
// Phase 525 is one a reader cannot reach.
//
// The fix is `aria-label` on the root, composing the TITLE and the DESCRIPTION
// into one string. It is the accessible NAME, which every assistive technology
// announces unconditionally for a `role="img"` element.
//
// NOT `aria-labelledby` / `aria-describedby`: both reference elements BY ID, and
// this builder has no id to give — its whole input is a `DrawingSpec`, several
// drawings routinely share one document, and any minted id would have to be both
// unique per page and byte-identical across five hosts.
//
// Emitted ONLY when a description is present, so every pre-921 title-only or
// bare drawing is byte-identical. The `<title>` and `<desc>` children are
// unchanged — `<title>` stays the native hover tooltip.

/** Terminate a title with `.` unless it already ends in sentence punctuation, so
 * the composed label reads as two sentences rather than one run-on. */
const terminateTitle = (t: string): string =>
  t === '' || t.endsWith('.') || t.endsWith('!') || t.endsWith('?') ? t : `${t}.`;

/** The title and the description as one name; `undefined` without a description,
 * where the `<title>` names the drawing alone. */
const composedName = (sources: BindingSources, spec: DrawingSpec): string | undefined => {
  if (spec.description === undefined) return undefined;
  const descText = renderText(sources, spec.description);
  const titleText = spec.title !== undefined ? terminateTitle(renderText(sources, spec.title)) : '';
  return titleText !== '' ? `${titleText} ${descText}` : descText;
};

/** The accessible name the drawing's root carries, however it is drawn
 * (Phase 3125): the composed name, else the title that names it alone. */
export const accessibleName = (sources: BindingSources, spec: DrawingSpec): string | undefined =>
  composedName(sources, spec) ??
  (spec.title !== undefined ? renderText(sources, spec.title) : undefined);

const rootAriaLabel = (sources: BindingSources, spec: DrawingSpec): string => {
  const name = composedName(sources, spec);
  return name !== undefined ? ` aria-label="${escape(name)}"` : '';
};

/** The opening of every drawing's root element, up to the first attribute that
 * varies. `withDetails` (`chartTable.ts`) extends exactly this prefix. */
export const DRAWING_ROOT_OPEN = '<svg class="fuaran-drawing" role="img"';

/** The full canonical inline-SVG string for a `Drawing` (a11y root + shapes). */
export const drawingSvg = (sources: BindingSources, spec: DrawingSpec): string => {
  const vb = spec.viewBox;
  const viewBox = `${formatNum(vb.minX)} ${formatNum(vb.minY)} ${formatNum(vb.width)} ${formatNum(vb.height)}`;
  const title =
    spec.title !== undefined ? `<title>${escape(renderText(sources, spec.title))}</title>` : '';
  const desc =
    spec.description !== undefined
      ? `<desc>${escape(renderText(sources, spec.description))}</desc>`
      : '';
  const body = spec.shapes.map((s) => shapeSvg(sources, s)).join('');
  return `${DRAWING_ROOT_OPEN} viewBox="${viewBox}"${rootAriaLabel(sources, spec)}${styleAttrs(sources, false, spec.style)}>${title}${desc}${body}</svg>`;
};
