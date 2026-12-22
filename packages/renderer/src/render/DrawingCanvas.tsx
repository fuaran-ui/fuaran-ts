// ============================================================================
//  A lowered chart's drawing on a `<canvas>` (Phase 3125) — the TypeScript twin
//  of the reference client's `DrawingCanvas` (its D89), and the browser half of
//  `../drawingScene.ts`: it resolves the paint through computed style, paints,
//  keeps the surface painted, and answers the pointer from the scene's index.
// ============================================================================

import type { MouseEvent, ReactElement } from 'react';
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { CurveCommand } from '@fuaran-ui/schema';

import {
  type DrawingScene,
  type SceneIndex,
  type SceneItem,
  type SceneLook,
  type SubPath,
  backingSize,
  fitViewBox,
  hitScene,
  indexScene,
} from '../drawingScene.js';
import type { PaintAttributes } from '../drawingSvg.js';

// ─── The paint, as the browser resolves it ───────────────────────────────────

/** One look as computed style answers it. A paint of `''` is not drawn. */
interface Resolved {
  readonly hidden: boolean;
  readonly fill: string;
  readonly stroke: string;
  readonly fillAlpha: number;
  readonly strokeAlpha: number;
  readonly strokeWidth: number;
  readonly dash: readonly number[];
  readonly dashOffset: number;
  readonly cap: string;
  readonly join: string;
  readonly miterLimit: number;
  readonly font: string;
  readonly fontSize: number;
  readonly letterSpacing: string;
  readonly direction: string;
  readonly align: CanvasTextAlign;
}

/** Properties a host's stylesheet may set on a drawing's elements that change how
 * one is composited, with the value that changes nothing. */
const UNTOUCHED: readonly (readonly [string, string])[] = [
  ['filter', 'none'],
  ['mix-blend-mode', 'normal'],
  ['clip-path', 'none'],
  ['mask-image', 'none'],
  ['transform', 'none'],
];

/** The look as painted here, or `undefined` for one a canvas does not reproduce. */
const resolveLook = ({ element, paint, round }: SceneLook, el: Element): Resolved | undefined => {
  const style = window.getComputedStyle(el);
  const property = (name: string, whenAbsent: string): string =>
    style.getPropertyValue(name) || whenAbsent;
  const number = (name: string, whenAbsent: number): number => {
    const value = Number.parseFloat(style.getPropertyValue(name));
    return Number.isFinite(value) ? value : whenAbsent;
  };
  // `currentColor` is resolved by most browsers and left as written by the rest.
  const colour = (name: string, initial: string): string => {
    const value = property(name, initial);
    return value.toLowerCase() === 'currentcolor'
      ? property('color', '#000')
      : value === 'none'
        ? ''
        : value;
  };
  // A line has no inside: the fill it inherits paints nothing.
  const fill = element === 'line' ? '' : colour('fill', paint.fill ?? '#000');
  const stroke = colour('stroke', paint.stroke ?? 'none');
  const opacity = number('opacity', paint.opacity ?? 1);
  if (
    UNTOUCHED.some(([name, neutral]) => property(name, neutral) !== neutral) ||
    fill.includes('url(') ||
    stroke.includes('url(') ||
    (opacity < 1 && fill !== '' && stroke !== '')
  ) {
    return undefined;
  }
  const fontSize = number('font-size', paint.fontSize ?? 16);
  const dash = style
    .getPropertyValue('stroke-dasharray')
    .split(/[, ]+/)
    .map((part) => Number.parseFloat(part))
    .filter((length) => length >= 0);
  const anchor = property('text-anchor', paint.textAnchor ?? 'start');
  return {
    hidden:
      property('display', 'inline') === 'none' || property('visibility', 'visible') !== 'visible',
    fill,
    stroke,
    fillAlpha: opacity * number('fill-opacity', 1),
    strokeAlpha: opacity * number('stroke-opacity', 1),
    strokeWidth: number('stroke-width', paint.strokeWidth ?? 1),
    dash: dash.some((length) => length > 0) ? dash : [],
    dashOffset: number('stroke-dashoffset', 0),
    cap: property('stroke-linecap', round ? 'round' : 'butt'),
    join: property('stroke-linejoin', round ? 'round' : 'miter'),
    miterLimit: number('stroke-miterlimit', 4),
    font: [
      property('font-style', 'normal'),
      property('font-weight', paint.fontWeight ?? '400'),
      `${fontSize}px`,
      property('font-family', paint.fontFamily ?? 'sans-serif'),
    ].join(' '),
    fontSize,
    letterSpacing: property('letter-spacing', 'normal'),
    direction: property('direction', 'ltr'),
    align: anchor === 'middle' ? 'center' : anchor === 'end' ? 'end' : 'start',
  };
};

const SVG_NS = 'http://www.w3.org/2000/svg';

const ELEMENT_CLASS: Readonly<Record<SceneLook['element'], string>> = {
  rect: 'fuaran-drawing-rect',
  line: 'fuaran-drawing-line',
  polyline: 'fuaran-drawing-polyline',
  polygon: 'fuaran-drawing-polygon',
  path: 'fuaran-drawing-curve',
  circle: 'fuaran-drawing-circle',
  ellipse: 'fuaran-drawing-ellipse',
  text: 'fuaran-drawing-label',
};

const writePaint = (el: Element, paint: PaintAttributes): void => {
  const write = (name: string, value: string | number | undefined): void => {
    if (value !== undefined) el.setAttribute(name, String(value));
  };
  write('fill', paint.fill);
  write('opacity', paint.opacity);
  write('stroke', paint.stroke);
  write('stroke-width', paint.strokeWidth);
  write('stroke-dasharray', paint.strokeDash);
  write('text-anchor', paint.textAnchor);
  write('font-family', paint.fontFamily);
  write('font-size', paint.fontSize !== undefined ? `${paint.fontSize}px` : undefined);
  write('font-weight', paint.fontWeight);
};

/**
 * Every look as it would be painted here, read off a hidden `<svg>` holding one
 * element of each. The elements carry the same classes and attributes a drawn
 * chart's do, in the same place in the page, so a token, a `currentColor`, a font
 * and a host's own rule resolve as they would there.
 */
const resolveLooks = (
  canvas: HTMLElement,
  scene: DrawingScene,
): readonly Resolved[] | undefined => {
  const probe = document.createElementNS(SVG_NS, 'svg');
  probe.setAttribute('class', 'fuaran-drawing');
  probe.setAttribute('aria-hidden', 'true');
  writePaint(probe, scene.root);
  // Through the style object, which a strict style policy permits.
  probe.style.setProperty('position', 'absolute');
  probe.style.setProperty('width', '0');
  probe.style.setProperty('height', '0');
  const elements = scene.looks.map((look) => {
    const el = document.createElementNS(SVG_NS, look.element);
    el.setAttribute('class', ELEMENT_CLASS[look.element]);
    writePaint(el, look.paint);
    if (look.round) {
      el.setAttribute('stroke-linejoin', 'round');
      el.setAttribute('stroke-linecap', 'round');
    }
    probe.appendChild(el);
    return el;
  });
  canvas.parentElement?.appendChild(probe);
  try {
    const resolved: Resolved[] = [];
    for (const [i, look] of scene.looks.entries()) {
      const one = resolveLook(look, elements[i]!);
      if (one === undefined) return undefined;
      resolved.push(one);
    }
    return resolved;
  } finally {
    probe.remove();
  }
};

// ─── Painting ────────────────────────────────────────────────────────────────

/** Whether a context takes a colour. A value it does not know leaves the property
 * as it was, so it is set over two different ones. */
const takesColour = (ctx: CanvasRenderingContext2D, colour: string): boolean => {
  const over = (before: string): unknown => {
    ctx.fillStyle = before;
    ctx.fillStyle = colour;
    return ctx.fillStyle;
  };
  return colour === '' || over('#010203') === over('#030201');
};

const setFont = (ctx: CanvasRenderingContext2D, look: Resolved): void => {
  ctx.font = look.font;
  // Text properties only some browsers have.
  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = look.letterSpacing === 'normal' ? '0px' : look.letterSpacing;
  }
  if ('direction' in ctx) ctx.direction = look.direction as CanvasDirection;
};

/** Trace a path's outline. A run whose points all coincide has no direction, and a
 * canvas draws nothing of it; SVG caps it round, so it is traced as a line too
 * short to see and capped by the stroke. */
const tracePath = (
  ctx: CanvasRenderingContext2D,
  commands: readonly CurveCommand[] | undefined,
  runs: readonly SubPath[],
): void => {
  if (commands === undefined) {
    for (const { xs, ys, closed } of runs) {
      xs.forEach((x, i) => (i === 0 ? ctx.moveTo(x, ys[i]!) : ctx.lineTo(x, ys[i]!)));
      if (closed && xs.length > 0) ctx.closePath();
    }
  } else {
    for (const c of commands) {
      switch (c.kind) {
        case 'MoveTo':
          ctx.moveTo(c.to.x, c.to.y);
          break;
        case 'LineTo':
          ctx.lineTo(c.to.x, c.to.y);
          break;
        case 'CubicTo':
          ctx.bezierCurveTo(c.control1.x, c.control1.y, c.control2.x, c.control2.y, c.to.x, c.to.y);
          break;
        case 'QuadraticTo':
          ctx.quadraticCurveTo(c.control.x, c.control.y, c.to.x, c.to.y);
          break;
        case 'Close':
          ctx.closePath();
      }
    }
  }
  for (const { xs, ys, closed } of runs) {
    const [x, y] = [xs[0], ys[0]];
    if (x === undefined || y === undefined || (xs.length === 1 && !closed)) continue;
    if (xs.every((v) => v === x) && ys.every((v) => v === y)) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + 1e-4, y);
    }
  }
};

const traceRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rx: number,
  ry: number,
): void => {
  if (rx <= 0 || ry <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  const quarter = Math.PI / 2;
  ctx.moveTo(x + rx, y);
  ctx.lineTo(x + w - rx, y);
  ctx.ellipse(x + w - rx, y + ry, rx, ry, 0, -quarter, 0);
  ctx.lineTo(x + w, y + h - ry);
  ctx.ellipse(x + w - rx, y + h - ry, rx, ry, 0, 0, quarter);
  ctx.lineTo(x + rx, y + h);
  ctx.ellipse(x + rx, y + h - ry, rx, ry, 0, quarter, 2 * quarter);
  ctx.lineTo(x, y + ry);
  ctx.ellipse(x + rx, y + ry, rx, ry, 0, 2 * quarter, 3 * quarter);
  ctx.closePath();
};

/** Paint the scene over a cleared surface of `width` by `height` pixels. */
const paint = (
  ctx: CanvasRenderingContext2D,
  scene: DrawingScene,
  looks: readonly Resolved[],
  width: number,
  height: number,
): void => {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const fit = fitViewBox(scene.viewBox, width, height);
  if (fit === undefined) return;
  ctx.setTransform(fit.scale, 0, 0, fit.scale, fit.offsetX, fit.offsetY);
  ctx.textBaseline = 'alphabetic';
  let current = -1;
  for (const item of scene.items) {
    const look = looks[item.look]!;
    if (look.hidden) continue;
    if (item.look !== current) {
      current = item.look;
      ctx.fillStyle = look.fill || '#000';
      ctx.strokeStyle = look.stroke || '#000';
      ctx.lineWidth = look.strokeWidth > 0 ? look.strokeWidth : 1;
      ctx.lineCap = look.cap as CanvasLineCap;
      ctx.lineJoin = look.join as CanvasLineJoin;
      ctx.miterLimit = look.miterLimit;
      ctx.setLineDash([...look.dash]);
      ctx.lineDashOffset = look.dashOffset;
    }
    const draw = (fill: () => void, stroke: () => void): void => {
      if (look.fill !== '') {
        ctx.globalAlpha = look.fillAlpha;
        fill();
      }
      if (look.stroke !== '' && look.strokeWidth > 0) {
        ctx.globalAlpha = look.strokeAlpha;
        stroke();
      }
    };
    const shape = (trace: () => void): void => {
      ctx.beginPath();
      trace();
      draw(
        () => ctx.fill(),
        () => ctx.stroke(),
      );
    };
    const g = item.geometry;
    switch (g.kind) {
      case 'Rect':
        // SVG renders no rectangle with a side of zero or less, nor such an ellipse.
        if (g.w > 0 && g.h > 0) shape(() => traceRect(ctx, g.x, g.y, g.w, g.h, g.rx, g.ry));
        break;
      case 'Line':
        shape(() => {
          ctx.moveTo(g.x1, g.y1);
          ctx.lineTo(g.x2, g.y2);
        });
        break;
      case 'Ellipse':
        if (g.rx > 0 && g.ry > 0) {
          shape(() => ctx.ellipse(g.cx, g.cy, g.rx, g.ry, 0, 0, 2 * Math.PI));
        }
        break;
      case 'Path':
        shape(() => tracePath(ctx, g.commands, g.runs));
        break;
      case 'Text':
        if (g.text === '') break;
        ctx.save();
        setFont(ctx, look);
        ctx.textAlign = look.align;
        ctx.translate(g.x, g.y);
        if (g.degrees !== 0) ctx.rotate((g.degrees * Math.PI) / 180);
        draw(
          () => ctx.fillText(g.text, 0, 0),
          () => ctx.strokeText(g.text, 0, 0),
        );
        ctx.restore();
    }
  }
};

// ─── The surface ─────────────────────────────────────────────────────────────

/** How many times the screen's density a chart is painted at while the page is
 * printed: a printer has more to show than the screen has. */
const PRINT_DENSITY = 4;

/** A canvas with a drawing on it: what is under a point on the screen, and how to
 * let go of everything it holds. */
interface Surface {
  readonly itemAt: (clientX: number, clientY: number) => SceneItem | undefined;
  readonly dispose: () => void;
}

const mediaQuery = (query: string): MediaQueryList | undefined =>
  typeof window.matchMedia === 'function' ? window.matchMedia(query) : undefined;

/**
 * Paint `scene` on `canvas` and keep it painted: on a new size, a new pixel
 * density, a theme change, a font arriving, and at a printer's density for a
 * print. `refuse` is called when the drawing cannot be painted here.
 */
const attach = (
  canvas: HTMLCanvasElement,
  scene: DrawingScene,
  refuse: () => void,
): Surface | undefined => {
  const ctx = typeof ResizeObserver === 'undefined' ? null : canvas.getContext('2d');
  if (!ctx) {
    refuse();
    return undefined;
  }
  let looks: readonly Resolved[] = [];
  let index: SceneIndex | undefined;
  let { width, height } = canvas.getBoundingClientRect();
  let density = 1;
  let frame = 0;
  let live = true;
  const cleanups: (() => void)[] = [];
  const listen = (
    target: EventTarget | undefined,
    event: string,
    handler: (ev: Event) => void,
    capture = false,
  ): void => {
    if (target === undefined) return;
    target.addEventListener(event, handler, capture);
    cleanups.push(() => target.removeEventListener(event, handler, capture));
  };

  const paintNow = (): void => {
    if (!live || width <= 0 || height <= 0) return;
    const [w, h] = backingSize(width, height, (window.devicePixelRatio || 1) * density);
    // Assigning a size clears the surface even when it is the same.
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    paint(ctx, scene, looks, w, h);
  };
  /** Read the looks again; whether they changed, or `undefined` when one cannot be
   * painted. */
  const read = (): boolean | undefined => {
    const now = resolveLooks(canvas, scene);
    if (now?.every((l) => takesColour(ctx, l.fill) && takesColour(ctx, l.stroke)) !== true) {
      return undefined;
    }
    if (JSON.stringify(now) === JSON.stringify(looks)) return false;
    looks = now;
    // Text is measured in the font it is drawn in.
    index = undefined;
    return true;
  };
  const schedule = (): void => {
    if (!live || frame !== 0) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      const changed = read();
      if (changed === undefined) refuse();
      else if (changed) paintNow();
    });
  };

  if (read() === undefined) {
    refuse();
    return undefined;
  }
  paintNow();

  const sizes = new ResizeObserver((entries) => {
    const box = entries[entries.length - 1]?.contentRect;
    if (box === undefined || (box.width === width && box.height === height)) return;
    ({ width, height } = box);
    paintNow();
  });
  sizes.observe(canvas);
  cleanups.push(() => sizes.disconnect());

  // A theme is a class, an attribute or a style on something above the chart, or
  // a stylesheet arriving. None of them says so.
  if (typeof MutationObserver !== 'undefined') {
    const theme = new MutationObserver(schedule);
    for (let above = canvas.parentElement; above !== null; above = above.parentElement) {
      theme.observe(above, { attributes: true });
    }
    theme.observe(document.head, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    cleanups.push(() => theme.disconnect());
  }
  listen(document.head, 'load', schedule, true);
  // A theme that fades in ends on a colour no attribute names.
  listen(
    document,
    'transitionend',
    (ev) => {
      if (ev.target instanceof Node && ev.target.contains(canvas)) schedule();
    },
    true,
  );
  for (const query of [
    '(prefers-color-scheme: dark)',
    '(prefers-contrast: more)',
    '(forced-colors: active)',
  ]) {
    listen(mediaQuery(query), 'change', schedule);
  }
  // A font arriving changes no computed style, so it repaints outright.
  listen(document.fonts as FontFaceSet | undefined, 'loadingdone', () => {
    index = undefined;
    paintNow();
  });

  // A query for the density there is fires once it is not that, so each change
  // asks again. The last query's listener is the one held.
  let stopWatching = (): void => {};
  const watchDensity = (): void => {
    const query = mediaQuery(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    if (query === undefined) return;
    const moved = (): void => {
      stopWatching();
      paintNow();
      watchDensity();
    };
    query.addEventListener('change', moved);
    stopWatching = () => query.removeEventListener('change', moved);
  };
  watchDensity();
  cleanups.push(() => stopWatching());

  const printing = (at: number) => (): void => {
    density = at;
    paintNow();
  };
  listen(window, 'beforeprint', printing(PRINT_DENSITY));
  listen(window, 'afterprint', printing(1));

  return {
    itemAt: (clientX, clientY) => {
      const box = canvas.getBoundingClientRect();
      const fit = fitViewBox(scene.viewBox, box.width, box.height);
      if (fit === undefined) return undefined;
      // Built on the first question, so a chart nobody points at never pays for it.
      index ??= indexScene((at, text) => {
        const look = looks[at]!;
        setFont(ctx, look);
        const measured = ctx.measureText(text);
        // The font's own box, which not every browser reports.
        const known = (value: number | undefined, whenAbsent: number): number =>
          value ?? whenAbsent;
        return {
          width: measured.width,
          ascent: known(measured.fontBoundingBoxAscent, 0.8 * look.fontSize),
          descent: known(measured.fontBoundingBoxDescent, 0.2 * look.fontSize),
        };
      }, scene);
      return hitScene(
        index,
        (clientX - box.left - fit.offsetX) / fit.scale,
        (clientY - box.top - fit.offsetY) / fit.scale,
      );
    },
    dispose: () => {
      live = false;
      if (frame !== 0) window.cancelAnimationFrame(frame);
      for (const cleanup of cleanups.splice(0)) cleanup();
    },
  };
};

// ─── The component ───────────────────────────────────────────────────────────

const neverChanges = (): (() => void) => () => {};

/**
 * Whether a chart may be on a canvas. `mounted` is `false` in a string render and
 * in the first render over a server's markup, which is the `<svg>`; `refused` is a
 * scene this page has failed to paint.
 */
export interface CanvasAvailability {
  readonly mounted: boolean;
  readonly refused: DrawingScene | undefined;
  readonly refuse: (scene: DrawingScene) => void;
}

export const useCanvasAvailability = (): CanvasAvailability => {
  const [refused, refuse] = useState<DrawingScene>();
  const mounted = useSyncExternalStore(
    neverChanges,
    () => true,
    () => false,
  );
  return { mounted, refused, refuse };
};

export interface DrawingCanvasProps {
  readonly scene: DrawingScene;
  /** Called with a scene this page cannot paint; the caller draws its `<svg>`. */
  readonly refuse: (scene: DrawingScene) => void;
  /** The element holding the chart's data table. */
  readonly detailsId: string | undefined;
  /** Called with the id of a clicked mark. */
  readonly pick: (markId: string) => void;
}

/** A drawing on its canvas, with the `<svg>`'s role, name and description. */
export const DrawingCanvas = ({
  scene,
  refuse,
  detailsId,
  pick,
}: DrawingCanvasProps): ReactElement => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const surface = useRef<Surface | undefined>(undefined);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return undefined;
    const attached = attach(canvas, scene, () => refuse(scene));
    surface.current = attached;
    return () => {
      surface.current = undefined;
      attached?.dispose();
    };
  }, [scene, refuse]);

  const itemAt = (e: MouseEvent): SceneItem | undefined =>
    surface.current?.itemAt(e.clientX, e.clientY);
  // The native tooltip the `<svg>`'s `<title>` elements give, moved with the
  // pointer: the element's text, else the drawing's title.
  const showTip = (e: MouseEvent<HTMLCanvasElement>): void => {
    const tip = itemAt(e)?.tip ?? scene.title;
    if (e.currentTarget.title !== tip) e.currentTarget.title = tip;
  };
  return (
    <div>
      <canvas
        ref={canvasRef}
        className="fuaran-drawing"
        role="img"
        aria-details={detailsId}
        aria-label={scene.name}
        data-fuaran-surface="canvas"
        // The `<svg>`'s size: its container's width, at the view box's proportion.
        style={{ width: '100%', aspectRatio: `${scene.viewBox.width} / ${scene.viewBox.height}` }}
        onClick={(e) => {
          const markId = itemAt(e)?.markId;
          if (markId) pick(markId);
        }}
        onMouseMove={showTip}
        onMouseLeave={(e) => e.currentTarget.removeAttribute('title')}
      />
    </div>
  );
};
