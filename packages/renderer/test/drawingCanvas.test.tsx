// ============================================================================
//  Phase 3125 — a chart over the policy's threshold, on a canvas.
//
//  jsdom has no 2D context, no layout and no ResizeObserver, so a page is stood
//  up over it: a context that counts what is painted on it, a box for every
//  canvas, and observers, listeners and frames that are COUNTED, so a chart that
//  leaves one behind is seen to. What the painted chart LOOKS like is not claimed
//  here. The twin of the reference client's suite of the same name.
// ============================================================================

import { act } from 'react';
import { type Root, createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChartSpec, Node as TreeNode } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';

import { FuaranRenderer, type FuaranRuntime, type MarkSurfacePolicy } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ─── The page ────────────────────────────────────────────────────────────────

class CountedObserver {
  static held = new Set<CountedObserver>();
  target: Element | undefined;
  constructor(readonly cb: (entries: unknown[], self: unknown) => void) {}
  observe(target: Element): void {
    this.target = target;
    CountedObserver.held.add(this);
  }
  unobserve(): void {
    CountedObserver.held.delete(this);
  }
  disconnect(): void {
    CountedObserver.held.delete(this);
  }
  takeRecords(): [] {
    return [];
  }
}
class SizeObserver extends CountedObserver {}
class ChangeObserver extends CountedObserver {}

let listeners = 0;
type Listening = Parameters<EventTarget['addEventListener']>;
const counted = <T extends EventTarget>(target: T): T => {
  const held: Listening[] = [];
  const as: EventTarget = target;
  const { addEventListener: add, removeEventListener: remove } = as;
  vi.spyOn(as, 'addEventListener').mockImplementation((...a: Listening) => {
    held.push(a);
    listeners++;
    add.apply(target, a);
  });
  vi.spyOn(as, 'removeEventListener').mockImplementation((...a: Listening) => {
    const i = held.findIndex((h) => h[0] === a[0] && h[1] === a[1]);
    if (i >= 0) {
      held.splice(i, 1);
      listeners--;
    }
    remove.apply(target, a);
  });
  return target;
};

const page = {
  paints: true,
  painted: 0,
  cleared: 0,
  box: { left: 10, top: 20, width: 1280, height: 800 },
  frames: new Map<number, () => void>(),
  media: [] as (EventTarget & { media: string })[],
  fonts: new EventTarget(),
  held: () => listeners + CountedObserver.held.size + page.frames.size,
  theme: () =>
    act(() =>
      [...CountedObserver.held]
        .filter((o) => o instanceof ChangeObserver)
        .forEach((o) => o.cb([], o)),
    ),
  runFrames: () =>
    act(() => {
      const due = [...page.frames.values()];
      page.frames.clear();
      due.forEach((f) => f());
    }),
  resize: (width: number, height: number) => {
    page.box = { ...page.box, width, height };
    for (const o of CountedObserver.held) {
      if (o instanceof SizeObserver) o.cb([{ contentRect: { width, height } }], o);
    }
  },
  density: (ratio: number) => {
    vi.stubGlobal('devicePixelRatio', ratio);
    for (const m of [...page.media])
      if (m.media.includes('dppx')) m.dispatchEvent(new Event('change'));
  },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  listeners = 0;
  CountedObserver.held.clear();
  Object.assign(page, {
    paints: true,
    painted: 0,
    cleared: 0,
    box: { left: 10, top: 20, width: 1280, height: 800 },
    media: [],
    fonts: new EventTarget(),
  });
  page.frames.clear();
  const nothing = (): void => {};
  const context = new Proxy(
    {
      clearRect: () => page.cleared++,
      fill: () => page.painted++,
      stroke: () => page.painted++,
      measureText: (t: string) => ({ width: 7 * t.length }),
    } as Record<string, unknown>,
    { get: (held, name: string) => held[name] ?? nothing, has: () => false },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() =>
    page.paints ? context : null) as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => page.box as DOMRect,
  );
  vi.stubGlobal('ResizeObserver', SizeObserver);
  vi.stubGlobal('MutationObserver', ChangeObserver);
  let next = 1;
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => {
    page.frames.set(next, f);
    return next++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => page.frames.delete(id));
  vi.stubGlobal('matchMedia', (media: string) => {
    const list = Object.assign(new EventTarget(), { media, matches: false });
    page.media.push(list);
    return counted(list);
  });
  vi.stubGlobal('devicePixelRatio', 1);
  Object.defineProperty(document, 'fonts', { value: counted(page.fonts), configurable: true });
  counted(document.head);
  counted(window);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Reflect.deleteProperty(document, 'fonts');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ─── The chart ───────────────────────────────────────────────────────────────

const rowsOf = (seed: number, n: number) =>
  Array.from({ length: n }, (_, i) => ({
    x: (i * 37 + seed) % n,
    a: (i * 53 + seed) % 97,
    k: `row ${i}`,
  }));

const scatter = (
  seed: number,
  n: number,
  change: Partial<ChartSpec<string>> = {},
): TreeNode<string> => ({
  id: nodeId('dense'),
  kind: {
    kind: 'Visualisation',
    visualisation: {
      kind: 'Chart',
      spec: {
        source: { kind: 'Static', value: rowsOf(seed, n) },
        kind: 'Scatter',
        xField: 'x',
        yFields: ['a'],
        title: { kind: 'Literal', value: 'Many & more' },
        stacked: false,
        orientation: 'Vertical',
        normalized: false,
        markers: false,
        showNavigator: false,
        handles: [],
        regions: [],
        exportable: false,
        ...change,
      },
    },
  },
  state: defaults.stateBehaviour<string>(),
  style: defaults.style,
});

const element = (
  tree: TreeNode<string>,
  markSurface?: MarkSurfacePolicy,
  dispatch: (msg: string) => void = () => {},
  runtime?: FuaranRuntime,
) => (
  <FuaranRenderer
    tree={tree}
    dispatch={dispatch}
    {...(markSurface !== undefined ? { markSurface } : {})}
    {...(runtime !== undefined ? { runtime } : {})}
  />
);

const draw = (el: ReturnType<typeof element>): void => act(() => root.render(el));
const over: MarkSurfacePolicy = { canvasAbove: 10 };
const canvasIn = (host: Element = container) =>
  host.querySelector<HTMLCanvasElement>('canvas[data-fuaran-surface=canvas]');
const svgIn = () => container.querySelector('svg.fuaran-drawing');
const circles = () => [...container.querySelectorAll('circle')];
const pointer = (target: Element, event: string, x = 0, y = 0): void =>
  act(() => {
    target.dispatchEvent(new MouseEvent(event, { bubbles: true, clientX: x, clientY: y }));
  });
/** Where the canvas shows a point of the 640-wide drawing. */
const onScreen = (x: number, y: number): readonly [number, number] => [
  page.box.left + 2 * x,
  page.box.top + 2 * y,
];

describe('a chart over the threshold, on a canvas (Phase 3125)', () => {
  it('follows the policy strictly, and the `<svg>` at the threshold is unchanged', () => {
    const tree = scatter(1, 60);
    draw(element(tree, 'SvgOnly'));
    const svg = container.innerHTML;
    const marks = [...svgIn()!.querySelectorAll('*')].filter(
      (e) => !['g', 'title', 'desc'].includes(e.tagName),
    ).length;
    expect(marks).toBeGreaterThan(60);

    draw(element(tree, { canvasAbove: marks }));
    expect(container.innerHTML).toBe(svg);
    draw(element(tree, { canvasAbove: marks - 1 }));
    expect(canvasIn()).not.toBeNull();
    expect(svgIn()).toBeNull();
    expect(page.painted).toBeGreaterThan(60);
  });

  it('draws 5,200 points on a canvas under the shipped policy', () => {
    draw(element(scatter(1, 5200)));
    expect(canvasIn()).not.toBeNull();
    expect(circles()).toHaveLength(0);
  });

  it('shows the `<svg>`, never an empty box, on a page that cannot paint', () => {
    page.paints = false;
    draw(element(scatter(1, 60), over));
    expect(container.querySelector('canvas')).toBeNull();
    expect(circles().length).toBeGreaterThanOrEqual(60);
    const markup = container.innerHTML;
    draw(element(scatter(1, 60), 'SvgOnly'));
    expect(container.innerHTML).toBe(markup);
  });

  it('shows the `<svg>` where a stylesheet has made the drawing unpaintable', () => {
    const sheet = document.createElement('style');
    sheet.textContent = '.fuaran-drawing-circle { filter: blur(2px); }';
    document.head.appendChild(sheet);
    draw(element(scatter(1, 60), over));
    sheet.remove();
    expect(container.querySelector('canvas')).toBeNull();
    expect(circles().length).toBeGreaterThanOrEqual(60);
  });

  it('is the `<svg>` in a string render and the first render over it; the canvas follows', () => {
    const tree = element(scatter(1, 60), over);
    const served = renderToString(tree);
    expect(served).toContain('<svg class="fuaran-drawing"');
    expect(served).not.toContain('<canvas');

    const host = document.createElement('div');
    host.innerHTML = served;
    document.body.appendChild(host);
    const complaints: unknown[] = [];
    let hydrated: Root | undefined;
    act(() => {
      hydrated = hydrateRoot(host, tree, { onRecoverableError: (e) => complaints.push(e) });
    });
    expect(complaints).toEqual([]);
    expect(canvasIn(host)).not.toBeNull();
    act(() => hydrated?.unmount());
    host.remove();
  });

  it('is the image the `<svg>` is to a reader, its table beside it', () => {
    const named = (el: Element) =>
      ['role', 'aria-label', 'aria-details'].map((name) => el.getAttribute(name));
    draw(element(scatter(1, 60), 'SvgOnly'));
    const svg = named(svgIn()!);
    const table = container.querySelector('details')!.outerHTML;
    draw(element(scatter(1, 60), over));
    expect(named(canvasIn()!)).toEqual(svg);
    expect(svg[2]).toBe('dense-data-table');
    expect(container.querySelector('details')!.outerHTML).toBe(table);
  });

  it('answers a click and a pointer over every mark as the `<svg>` does', () => {
    const clicked: string[] = [];
    const tree = scatter(1, 60, {
      onPointClick: (row) => ({ kind: 'Dispatch', msg: (row as { k: string }).k }),
    });
    const dispatch = (msg: string) => clicked.push(msg);
    draw(element(tree, 'SvgOnly', dispatch));
    const points = circles().map((circle) => {
      clicked.length = 0;
      pointer(circle, 'click');
      return {
        x: Number(circle.getAttribute('cx')),
        y: Number(circle.getAttribute('cy')),
        clicked: [...clicked],
        tip: circle.querySelector('title')?.textContent,
      };
    });
    expect(points.filter((p) => p.clicked.length === 1)).toHaveLength(60);

    draw(element(tree, over, dispatch));
    const canvas = canvasIn()!;
    for (const p of points) {
      clicked.length = 0;
      pointer(canvas, 'click', ...onScreen(p.x, p.y));
      expect(clicked).toEqual(p.clicked);
      pointer(canvas, 'mousemove', ...onScreen(p.x, p.y));
      expect(canvas.title).toBe(p.tip);
    }
    clicked.length = 0;
    pointer(canvas, 'click', ...onScreen(1, 1));
    expect(clicked).toEqual([]);
    pointer(canvas, 'mousemove', ...onScreen(1, 1));
    expect(canvas.title).toBe('Many & more');
    pointer(canvas, 'mouseout');
    expect(canvas.hasAttribute('title')).toBe(false);
  });

  it('publishes the clicked row as the selection of a chart with no handler, on either surface', () => {
    const selections: unknown[] = [];
    const runtime: FuaranRuntime = { setSelection: (id, row) => selections.push([id, row]) };
    draw(element(scatter(1, 60), 'SvgOnly', undefined, runtime));
    const circle = circles()[7]!;
    const [x, y] = [Number(circle.getAttribute('cx')), Number(circle.getAttribute('cy'))];
    pointer(circle, 'click');
    pointer(svgIn()!, 'click');
    expect(selections).toEqual([['dense', rowsOf(1, 60)[7]]]);
    draw(element(scatter(1, 60), over, undefined, runtime));
    pointer(canvasIn()!, 'click', ...onScreen(x, y));
    expect(selections[1]).toEqual(selections[0]);

    const warnings: string[] = [];
    draw(element(scatter(1, 60), over, undefined, { warn: (m) => warnings.push(m) }));
    pointer(canvasIn()!, 'click', ...onScreen(x, y));
    expect(warnings).toEqual(["chart 'dense' selection — no runtime.setSelection wired."]);
  });

  it('is painted again for a size, a density, a font and a theme, and for nothing else', () => {
    const tree = scatter(1, 60);
    draw(element(tree, over));
    const canvas = canvasIn()!;
    expect(page.cleared).toBe(1);
    expect([canvas.width, canvas.height]).toEqual([1280, 800]);
    page.resize(640, 400);
    expect(page.cleared).toBe(2);
    page.density(2);
    expect(page.cleared).toBe(3);
    expect([canvas.width, canvas.height]).toEqual([1280, 800]);
    page.density(3);
    expect(page.cleared).toBe(4);
    page.fonts.dispatchEvent(new Event('loadingdone'));
    expect(page.cleared).toBe(5);

    page.theme();
    page.theme();
    expect(page.frames.size).toBe(1);
    page.runFrames();
    expect(page.cleared).toBe(5);
    const sheet = document.createElement('style');
    sheet.textContent = '.fuaran-drawing-circle { fill: rgb(1, 2, 3); }';
    document.head.appendChild(sheet);
    page.theme();
    page.runFrames();
    sheet.remove();
    expect(page.cleared).toBe(6);

    draw(element(tree, over));
    expect(canvasIn()).toBe(canvas);
    expect(page.cleared).toBe(6);
  });

  it('leaves nothing held after a redraw, new data and an unmount', () => {
    const before = page.held();
    draw(element(scatter(1, 60), over));
    const mounted = page.held();
    expect(mounted).toBeGreaterThan(before + 5);
    for (const seed of [2, 3, 4, 5]) draw(element(scatter(seed, 60), over));
    expect(page.held()).toBe(mounted);
    page.theme();
    expect(page.frames.size).toBe(1);
    draw(element(scatter(5, 60), 'SvgOnly'));
    // The one is the layer a chart is explored by, which either surface stands under.
    expect(page.held()).toBe(before + 1);
    draw(element(scatter(5, 60), over));
    page.theme();
    act(() => root.render(null));
    expect(page.held()).toBe(before);
  });
});
