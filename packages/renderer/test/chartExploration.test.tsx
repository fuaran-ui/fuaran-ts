// ============================================================================
//  Phase 3128 — a drawn chart read, muted, zoomed and brushed in the page.
//
//  What a step MEANS is tested in `@fuaran-ui/charts` against the corpus; these
//  tests drive the DOM's half over it, on both surfaces. jsdom has no layout, so
//  the picture and the layer over it are given one: a drawing's box, twice its
//  own size. What it all LOOKS like is not claimed here.
// ============================================================================

import { act, useState } from 'react';
import { type Root, createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChartSpec, JsonValue, Node as TreeNode } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';

import { FuaranRenderer, type MarkSurfacePolicy } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ─── The page ────────────────────────────────────────────────────────────────

const BOX = { left: 10, top: 20, width: 1280, height: 800, right: 1290, bottom: 820 };

let container: HTMLDivElement;
let root: Root;
/** The state every chart on the page reads and writes. */
let store: Record<string, JsonValue | null>;
let setStore: (key: string, value: JsonValue | null) => void;
let clicked: string[];

beforeEach(() => {
  vi.useFakeTimers();
  store = {};
  clicked = [];
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => BOX as DOMRect);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  const nothing = (): void => {};
  const context = new Proxy(
    { measureText: (t: string) => ({ width: 7 * t.length }) } as Record<string, unknown>,
    { get: (held, name: string) => held[name] ?? nothing, has: () => false },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as never);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ─── The charts ──────────────────────────────────────────────────────────────

/** Uneven days; the second series is missing on the third. */
const DAYS = [
  { day: '2026-01-02', a: 1, b: 10 },
  { day: '2026-01-05', a: 2, b: 20 },
  { day: '2026-01-11', a: 3 },
  { day: '2026-02-01', a: 4, b: 40 },
  { day: '2026-02-20', a: 5, b: 50 },
];

const chart = (id: string, change: Partial<ChartSpec<string>> = {}): TreeNode<string> => ({
  id: nodeId(id),
  kind: {
    kind: 'Visualisation',
    visualisation: {
      kind: 'Chart',
      spec: {
        source: { kind: 'Static', value: DAYS },
        kind: 'Line',
        xField: 'day',
        yFields: ['a', 'b'],
        xScale: 'Temporal',
        title: { kind: 'Literal', value: 'Visits' },
        stacked: false,
        orientation: 'Vertical',
        normalized: false,
        markers: true,
        exportable: false,
        showNavigator: false,
        handles: [],
        regions: [],
        ...change,
      },
    },
  },
  state: defaults.stateBehaviour<string>(),
  style: defaults.style,
});

const SURFACES: readonly (readonly [string, MarkSurfacePolicy])[] = [
  ['the `<svg>`', 'SvgOnly'],
  ['a canvas', { canvasAbove: 1 }],
];

const Page = ({
  trees,
  surface,
}: {
  readonly trees: readonly TreeNode<string>[];
  readonly surface: MarkSurfacePolicy;
}) => {
  const [state, setState] = useState(store);
  setStore = (key, value) => {
    store = { ...store };
    if (value === null) delete store[key];
    else store[key] = value;
    setState(store);
  };
  const [runtime] = useState(() => ({
    setState: (key: string, value: JsonValue | null) => setStore(key, value),
  }));
  return trees.map((tree) => (
    <FuaranRenderer
      key={tree.id}
      tree={tree}
      sources={{ state }}
      runtime={runtime}
      markSurface={surface}
      dispatch={(msg) => clicked.push(msg)}
    />
  ));
};

const show = (surface: MarkSurfacePolicy, ...trees: TreeNode<string>[]): void =>
  act(() => root.render(<Page trees={trees} surface={surface} />));

const all = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const plot = (n = 0) => all('.fuaran-chart-plot')[n]!;
const live = () => all('.fuaran-chart-live')[0]!.textContent;
const status = (n = 0) => all('.fuaran-chart-status')[n]?.textContent;
const ruleShown = (n = 0) => all('.fuaran-chart-rule')[n]!.style.display !== 'none';
const card = (n = 0) => {
  const el = all('.fuaran-chart-card')[n]!;
  return el.style.display === 'none' ? undefined : [...el.children].map((row) => row.textContent);
};
const pressed = () =>
  all('.fuaran-chart-legend-button').map((b) => b.getAttribute('aria-pressed') === 'true');

const key = (el: Element, name: string, held: KeyboardEventInit = {}): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...held });
  act(() => void el.dispatchEvent(ev));
  return ev;
};
const pause = (): void => act(() => void vi.advanceTimersByTime(1000));

/** Where stop `i` of the whole axis is on the screen, read off its own mark. */
const across = (fraction: number, el = plot()): number => {
  const [left, width] = [parseFloat(el.style.left), parseFloat(el.style.width)];
  return BOX.left + (BOX.width * (left + width * fraction)) / 100;
};
const point = (
  el: Element,
  event: string,
  x: number,
  y: number,
  init: PointerEventInit = {},
): void => {
  // jsdom has no PointerEvent; these are the members it adds that a handler reads.
  const { pointerId = 1, pointerType = 'mouse', ...mouse } = init;
  const ev = new MouseEvent(event, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    ...mouse,
  });
  act(() => void el.dispatchEvent(Object.assign(ev, { pointerId, pointerType })));
};
const drag = (el: Element, from: number, to: number, init: PointerEventInit = {}, dy = 100) => {
  point(el, 'pointerdown', across(from, el as HTMLElement), 300, init);
  point(el, 'pointermove', across(to, el as HTMLElement), 300 + dy, init);
  point(el, 'pointerup', across(to, el as HTMLElement), 300 + dy, init);
};
const wheel = (el: Element, init: WheelEventInit): WheelEvent => {
  const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120, ...init });
  act(() => void el.dispatchEvent(ev));
  return ev;
};

const WIN = { viewportStateKey: 'win' } as const;
const SEL = { brushStateKey: 'sel' } as const;

// ─── Reading ─────────────────────────────────────────────────────────────────

describe.each(SURFACES)('a chart explored on %s (Phase 3128)', (_, surface) => {
  it('snaps the rule to the nearest row and lists every series there', () => {
    show(surface, chart('c'));
    expect(container.querySelector('canvas') !== null).toBe(surface !== 'SvgOnly');
    expect(card()).toBeUndefined();
    expect(ruleShown()).toBe(false);
    // The third day stands 9 days into 49: 18 % along, and 25 % is nearer it than the
    // fourth, at 61 %.
    point(plot(), 'pointermove', across(0.25), 300);
    expect(card()).toEqual(['2026-01-11', 'a3', 'bno value']);
    expect(parseFloat(all('.fuaran-chart-rule')[0]!.style.left)).toBeCloseTo(
      (100 * (across(9 / 49) - BOX.left)) / BOX.width,
      1,
    );
    point(plot(), 'pointerout', 5, 5, { relatedTarget: document.body });
    expect(card()).toBeUndefined();
    expect(ruleShown()).toBe(false);
  });

  it('moves the rule without a render, a write or a change to the drawing', () => {
    show(surface, chart('c', { ...WIN, ...SEL }));
    const picture = container.querySelector('.fuaran-drawing')!;
    const before = picture.outerHTML;
    const written = vi.fn();
    const spy = new MutationObserver(written);
    spy.observe(picture, { subtree: true, childList: true, attributes: true });
    for (let k = 0; k <= 20; k++) point(plot(), 'pointermove', across(k / 20), 300);
    expect(spy.takeRecords()).toEqual([]);
    expect(container.querySelector('.fuaran-drawing')).toBe(picture);
    expect(picture.outerHTML).toBe(before);
    expect(store).toEqual({});
  });

  it('is one tab stop, stepped by the arrow keys and said as it goes', () => {
    show(surface, chart('c'));
    expect(all('[tabindex="0"]')).toEqual([plot()]);
    expect(plot().getAttribute('aria-label')).toContain('Visits');
    expect(key(plot(), 'ArrowRight').defaultPrevented).toBe(true);
    expect(live()).toBe('2026-01-02, a: 1');
    key(plot(), 'ArrowRight');
    expect(live()).toBe('2026-01-05, a: 2');
    key(plot(), 'ArrowDown');
    expect(live()).toBe('2026-01-05, b: 20');
    key(plot(), 'ArrowUp');
    key(plot(), 'ArrowLeft');
    expect(live()).toBe('2026-01-02, a: 1');
    key(plot(), 'End');
    expect(live()).toBe('2026-02-20, a: 5');
    expect(card()?.[0]).toBe('2026-02-20');
    expect(key(plot(), 'Escape').defaultPrevented).toBe(true);
    expect(card()).toBeUndefined();
    // Nothing is left to put away: the key is the page's, and so is a letter.
    expect(key(plot(), 'Escape').defaultPrevented).toBe(false);
    expect(key(plot(), 'x').defaultPrevented).toBe(false);
  });

  it('chooses a datum by Enter, and by a click that did not travel', () => {
    show(
      surface,
      chart('c', {
        ...SEL,
        onPointClick: (row) => ({ kind: 'Dispatch', msg: (row as { day: string }).day }),
      }),
    );
    key(plot(), 'ArrowRight');
    key(plot(), 'Enter');
    expect(clicked).toEqual(['2026-01-02']);
    const under = container.querySelector('.fuaran-drawing [data-fuaran-mark], canvas')!;
    const over = vi.fn(() => [plot(), under]);
    Object.assign(document, { elementsFromPoint: over });
    point(plot(), 'pointerdown', across(0), 300);
    point(plot(), 'pointermove', across(0) + 2, 301);
    const heard = vi.fn();
    under.addEventListener('click', heard);
    point(plot(), 'pointerup', across(0) + 2, 301);
    Reflect.deleteProperty(document, 'elementsFromPoint');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(store).toEqual({});
  });

  it('keeps a withheld value out of the card, the live text and the page', () => {
    const value = DAYS.map((row, i) => (i === 1 ? { ...row, a: 777, hide: true } : row));
    show(surface, chart('c', { source: { kind: 'Static', value }, withheldField: 'hide' }));
    key(plot(), 'ArrowRight');
    key(plot(), 'ArrowRight');
    expect(card()).toEqual(['2026-01-05', 'awithheld', 'bwithheld']);
    expect(live()).toBe('2026-01-05, a: withheld');
    expect(container.innerHTML).not.toContain('777');
  });

  // ─── The legend ──────────────────────────────────────────────────────────

  it('mutes a series and restores it, and never the last one shown', () => {
    show(surface, chart('c'));
    const buttons = all('.fuaran-chart-legend-button');
    const press = (n: number, init: MouseEventInit = {}) =>
      act(
        () =>
          void all('.fuaran-chart-legend-button')[n]!.dispatchEvent(
            new MouseEvent('click', { bubbles: true, ...init }),
          ),
      );
    expect(buttons.map((b) => b.tagName)).toEqual(['BUTTON', 'BUTTON']);
    expect(pressed()).toEqual([true, true]);
    press(0);
    expect(pressed()).toEqual([false, true]);
    expect(live()).toBe('1 of 2 series shown');
    expect(status()).toBe('1 of 2 series shown');
    point(plot(), 'pointermove', across(0), 300);
    expect(card()).toEqual(['2026-01-02', 'b10']);
    expect(all('.fuaran-chart-legend-button')[1]!.getAttribute('aria-disabled')).toBe('true');
    press(1);
    expect(pressed()).toEqual([false, true]);
    press(0);
    expect(pressed()).toEqual([true, true]);
    expect(live()).toBe('All series shown');
    press(1, { shiftKey: true });
    expect(pressed()).toEqual([false, true]);
    press(1, { shiftKey: true });
    expect(pressed()).toEqual([true, true]);
    expect(store).toEqual({});
  });

  // ─── The window ──────────────────────────────────────────────────────────

  it('leaves an unfocused, unmodified wheel to the page, uncancelled', () => {
    show(surface, chart('c', WIN));
    expect(wheel(plot(), {}).defaultPrevented).toBe(false);
    pause();
    expect(store).toEqual({});
    // A chart with no window takes no wheel at all.
    show(surface, chart('c'));
    act(() => plot().focus());
    expect(wheel(plot(), { ctrlKey: true }).defaultPrevented).toBe(false);
  });

  it('zooms by an armed wheel, writes once it settles, and offers the way back', () => {
    show(surface, chart('c', WIN));
    expect(wheel(plot(), { ctrlKey: true, clientX: across(0) }).defaultPrevented).toBe(true);
    expect(status()).toBe('Showing 2026-01-02 to 2026-02-01');
    expect(store).toEqual({});
    act(() => plot().focus());
    expect(wheel(plot(), { clientX: across(0) }).defaultPrevented).toBe(true);
    expect(store).toEqual({});
    pause();
    expect(store).toEqual({ win: { from: '2026-01-02', to: '2026-01-11' } });
    expect(live()).toBe('Showing 2026-01-02 to 2026-01-11');
    act(() => all('.fuaran-chart-tool')[0]!.click());
    expect(store).toEqual({});
    expect(status()).toBe('');
    expect(document.activeElement).toBe(plot());
  });

  it('zooms by a drag where nothing selects, pans under Shift, and by keys', () => {
    show(surface, chart('c', WIN));
    drag(plot(), 0, 0.3);
    expect(store).toEqual({ win: { from: '2026-01-02', to: '2026-01-11' } });
    drag(plot(), 1, 0, { shiftKey: true });
    expect(store).toEqual({ win: { from: '2026-01-11', to: '2026-02-20' } });
    key(plot(), '0');
    expect(store).toEqual({});
    key(plot(), '+');
    pause();
    expect(Object.keys(store)).toEqual(['win']);
    // Stepping past the edge moves the window by one.
    act(() => setStore('win', { from: '2026-01-02', to: '2026-01-11' }));
    key(plot(), 'End');
    key(plot(), 'ArrowRight');
    pause();
    expect(store).toEqual({ win: { from: '2026-01-05', to: '2026-02-01' } });
    expect(card()?.[0]).toBe('2026-02-01');
  });

  it('writes what is waiting when the chart leaves the page', () => {
    show(surface, chart('c', WIN));
    key(plot(), '+');
    expect(store).toEqual({});
    show(surface, chart('other'));
    expect(Object.keys(store)).toEqual(['win']);
  });

  it('draws what state says over what a reader drafted', () => {
    show(surface, chart('c', WIN));
    key(plot(), '+');
    act(() => setStore('win', { from: '2026-02-01', to: '2026-02-20' }));
    expect(status()).toBe('Showing 2026-02-01 to 2026-02-20');
    // An end that names no place, or half a window, is the whole axis.
    act(() => setStore('win', { from: '2026-02-01', to: 'soon' }));
    expect(status()).toBe('');
    act(() => setStore('win', { from: '2026-02-01' }));
    expect(status()).toBe('');
  });

  it('shares the window and the crosshair between the charts that name one key', () => {
    show(surface, chart('one', WIN), chart('two', WIN), chart('alone'));
    point(plot(0), 'pointermove', across(1), 300);
    expect([0, 1, 2].map((n) => ruleShown(n))).toEqual([true, true, false]);
    expect(card(0)?.[0]).toBe('2026-02-20');
    expect(card(1)).toBeUndefined();
    expect(store).toEqual({});
    point(plot(0), 'pointerout', 5, 5, { relatedTarget: document.body });
    expect(ruleShown(1)).toBe(false);
    drag(plot(0), 0, 0.3);
    expect(status(0)).toBe('Showing 2026-01-02 to 2026-01-11');
    expect(status(1)).toBe(status(0));
  });

  it('moves the window by the navigator, by key and by pointer', () => {
    show(surface, chart('c', { ...WIN, showNavigator: true }));
    const sliders = () => all('[role=slider]');
    expect(sliders().map((s) => s.getAttribute('aria-label'))).toEqual([
      'Zoomed range',
      'Start of the zoomed range',
      'End of the zoomed range',
    ]);
    key(sliders()[2]!, 'ArrowLeft');
    expect(sliders()[2]!.getAttribute('aria-valuetext')).toBe('2026-02-01');
    pause();
    expect(store).toEqual({ win: { from: '2026-01-02', to: '2026-02-01' } });
    // The track is the whole of the box here.
    point(sliders()[1]!, 'pointerdown', BOX.left, 0);
    point(sliders()[1]!, 'pointermove', BOX.left + BOX.width * 0.2, 0);
    point(sliders()[1]!, 'pointerup', BOX.left + BOX.width * 0.2, 0);
    pause();
    expect(store).toEqual({ win: { from: '2026-01-11', to: '2026-02-01' } });
    show(surface, chart('c', { showNavigator: true }));
    expect(sliders()).toEqual([]);
  });

  // ─── The selection ───────────────────────────────────────────────────────

  it('selects a stretch by a drag, a sibling follows it, and clearing clears it', () => {
    show(surface, chart('c', { ...SEL, ...WIN }));
    drag(plot(), 0, 0.3);
    expect(store).toEqual({ sel: { from: '2026-01-02', to: '2026-01-11' } });
    expect(status()).toBe('Selected 2026-01-02 to 2026-01-11');
    // Alt and a drag zoom where a plain drag selects.
    drag(plot(), 0, 0.7, { altKey: true });
    expect(store).toMatchObject({ win: { from: '2026-01-02', to: '2026-02-01' } });
    key(plot(), 'ArrowRight', { shiftKey: true });
    pause();
    expect(store['sel']).toEqual({ from: '2026-01-02', to: '2026-02-01' });
    key(plot(), 'Delete');
    expect(Object.keys(store)).toEqual(['win']);
  });

  it('writes the names a band selection holds, in the order of the axis', () => {
    const value = ['north', 'east', 'west'].map((x, i) => ({ x, a: i + 1 }));
    show(
      surface,
      chart('c', {
        ...SEL,
        source: { kind: 'Static', value },
        kind: 'Bar',
        xField: 'x',
        yFields: ['a'],
        xScale: 'Category',
      }),
    );
    drag(plot(), 0.1, 0.5);
    expect(store).toEqual({
      sel: { from: 'north', to: 'east', values: ['north', 'east'] },
    });
  });

  it('selects both axes of a scatter', () => {
    const value = [1, 2, 3, 4, 5].map((v) => ({ x: v, y: v * 10 }));
    show(
      surface,
      chart('c', {
        ...SEL,
        source: { kind: 'Static', value },
        kind: 'Scatter',
        xField: 'x',
        yFields: ['y'],
        xScale: 'Category',
      }),
    );
    // From the bottom left up to the middle.
    const [top, tall] = [parseFloat(plot().style.top), parseFloat(plot().style.height)];
    const bottom = BOX.top + (BOX.height * (top + tall)) / 100;
    point(plot(), 'pointerdown', across(0), bottom);
    point(plot(), 'pointermove', across(0.6), bottom - (BOX.height * tall * 0.65) / 100);
    point(plot(), 'pointerup', across(0.6), bottom - (BOX.height * tall * 0.65) / 100);
    const held = store['sel'] as Record<string, number>;
    expect(Object.keys(held).sort()).toEqual(['max', 'min', 'yMax', 'yMin']);
    expect(held['yMin']).toBe(10);
  });

  // ─── Touch ───────────────────────────────────────────────────────────────

  it('reads by a tap and a sideways drag, and selects only once a finger is held', () => {
    show(surface, chart('c', SEL));
    const touch = { pointerType: 'touch' } as const;
    point(plot(), 'pointerdown', across(1), 300, touch);
    point(plot(), 'pointerup', across(1), 300, touch);
    expect(card()?.[0]).toBe('2026-02-20');
    drag(plot(), 1, 0, touch);
    expect(card()?.[0]).toBe('2026-01-02');
    expect(store).toEqual({});
    // The browser took it to scroll the page.
    point(plot(), 'pointerdown', across(0), 300, touch);
    point(plot(), 'pointercancel', across(0), 200, touch);
    expect(card()).toBeUndefined();
    point(plot(), 'pointerdown', across(0), 300, touch);
    pause();
    point(plot(), 'pointermove', across(0.3), 300, touch);
    point(plot(), 'pointerup', across(0.3), 300, touch);
    expect(store).toEqual({ sel: { from: '2026-01-02', to: '2026-01-11' } });
  });

  it('zooms by a pinch', () => {
    show(surface, chart('c', WIN));
    const finger = (id: number) => ({ pointerType: 'touch', pointerId: id }) as const;
    point(plot(), 'pointerdown', across(0), 300, finger(1));
    point(plot(), 'pointerdown', across(0.2), 300, finger(2));
    point(plot(), 'pointermove', across(0.35), 300, finger(2));
    point(plot(), 'pointerup', across(0.35), 300, finger(2));
    point(plot(), 'pointerup', across(0), 300, finger(1));
    expect(status()).toBe('Showing 2026-01-05 to 2026-02-01');
    pause();
    expect(store).toEqual({ win: { from: '2026-01-05', to: '2026-02-01' } });
  });
});

// ─── What the server sends ───────────────────────────────────────────────────

describe('a chart before the page is live (Phase 3128)', () => {
  it('is the same bytes with and without the keys, and holds no controls', () => {
    const html = (spec: Partial<ChartSpec<string>>) =>
      renderToString(<FuaranRenderer tree={chart('c', spec)} />);
    const plain = html({});
    expect(html({ ...WIN, ...SEL, showNavigator: true })).toBe(plain);
    expect(plain).not.toMatch(/fuaran-chart-(explore|plot|rule|legend-button|navigator)|"win/);
  });

  it.each(SURFACES)('hydrates over a seeded window without a mismatch, to %s', (_, surface) => {
    const sources = { state: { win: { from: '2026-01-05', to: '2026-02-01' } } };
    const tree = <FuaranRenderer tree={chart('c', WIN)} sources={sources} markSurface={surface} />;
    const served = renderToString(tree);
    expect(served).not.toBe(renderToString(<FuaranRenderer tree={chart('c')} />));
    const host = document.createElement('div');
    host.innerHTML = served;
    document.body.appendChild(host);
    const complaints: unknown[] = [];
    let hydrated: Root | undefined;
    act(() => {
      hydrated = hydrateRoot(host, tree, { onRecoverableError: (e) => complaints.push(e) });
    });
    expect(complaints).toEqual([]);
    expect(host.querySelector('.fuaran-chart-status')?.textContent).toBe(
      'Showing 2026-01-05 to 2026-02-01',
    );
    act(() => hydrated?.unmount());
    host.remove();
  });

  it('leaves a chart with neither an x axis nor series to mute as it was served', () => {
    act(() =>
      root.render(
        <FuaranRenderer tree={chart('c', { kind: 'Pie', yFields: ['a'], xScale: 'Category' })} />,
      ),
    );
    expect(container.querySelector('svg.fuaran-drawing')).not.toBeNull();
    expect(container.querySelector('.fuaran-chart-plot')).toBeNull();
  });
});

// ─── Marks on no axis (Phase 3130, D95) ──────────────────────────────────────

const FLOWS = [
  { from: 'Visit', to: 'Basket', n: 40 },
  { from: 'Visit', to: 'Leave', n: 60 },
  { from: 'Basket', to: 'Order', n: 31 },
  { from: 'Basket', to: 'Error', n: 977, hide: true },
];
const flows = (change: Partial<ChartSpec<string>> = {}): TreeNode<string> =>
  chart('f', {
    source: { kind: 'Static', value: FLOWS },
    kind: 'Sankey',
    xField: 'from',
    yFields: ['to', 'n'],
    xScale: 'Category',
    markers: false,
    withheldField: 'hide',
    ...change,
  });
const edge = () => container.querySelector('.fuaran-chart-mark path')!.getAttribute('d');

describe.each(SURFACES)('a chart read mark by mark on %s (Phase 3130)', (_, surface) => {
  it('is one tab stop over the whole picture, whose marks are walked by either pair', () => {
    show(surface, flows());
    expect(all('[tabindex="0"]')).toEqual([plot()]);
    expect(plot().getAttribute('aria-label')).toContain('Visits');
    expect([plot().style.width, plot().style.height]).toEqual(['100%', '100%']);
    expect(edge()).toBe('');
    expect(key(plot(), 'ArrowRight').defaultPrevented).toBe(true);
    expect(live()).toBe('Visit: out 100. 1 of 7');
    expect(card()).toEqual(['Visit', 'out100']);
    expect(edge()).toMatch(/^M[\d. ]+H[\d.]+V[\d.]+H[\d.]+Z$/);
    key(plot(), 'ArrowDown');
    expect(live()).toBe('Visit to Leave: n 60. 2 of 7');
    // A flow's edge is its ribbon's own, not its box's.
    expect(edge()).toMatch(/^M[\d. ]+C[\d. ]+L[\d. ]+C[\d. ]+Z$/);
    key(plot(), 'End');
    expect(live()).toContain('7 of 7');
    key(plot(), 'ArrowUp');
    expect(live()).toContain('6 of 7');
    key(plot(), 'Home');
    expect(live()).toContain('1 of 7');
    expect(key(plot(), 'Escape').defaultPrevented).toBe(true);
    expect([edge(), card()]).toEqual(['', undefined]);
    // Nothing is left to put away, and a held key is the page's.
    expect(key(plot(), 'Escape').defaultPrevented).toBe(false);
    expect(key(plot(), 'ArrowRight', { ctrlKey: true }).defaultPrevented).toBe(false);
  });

  it('reads the mark under the pointer, and chooses it by a click or by Enter', () => {
    show(
      surface,
      flows({ onPointClick: (row) => ({ kind: 'Dispatch', msg: (row as { to: string }).to }) }),
    );
    // The first column's one node stands at the left edge of the picture.
    const [x, y] = [BOX.left + (BOX.width * 30) / 640, BOX.top + BOX.height / 2];
    point(plot(), 'pointermove', x, y);
    expect(card()?.[0]).toBe('Visit');
    point(plot(), 'pointermove', BOX.left + BOX.width * 0.2, BOX.top + BOX.height * 0.3);
    expect(card()?.[0]).toBe('Visit to Leave');
    point(plot(), 'pointerdown', BOX.left + BOX.width * 0.2, BOX.top + BOX.height * 0.3);
    point(plot(), 'pointerup', BOX.left + BOX.width * 0.2, BOX.top + BOX.height * 0.3);
    expect(clicked).toEqual(['Leave']);
    key(plot(), 'Enter');
    expect(clicked).toEqual(['Leave', 'Leave']);
    // A drag chooses nothing.
    point(plot(), 'pointerdown', BOX.left + BOX.width * 0.2, BOX.top + BOX.height * 0.3);
    point(plot(), 'pointerup', BOX.left + BOX.width * 0.4, BOX.top + BOX.height * 0.3);
    expect(clicked).toHaveLength(2);
    point(plot(), 'pointerout', 5, 5, { relatedTarget: document.body });
    expect(card()).toBeUndefined();
  });

  it('says that something is withheld and nothing of what', () => {
    show(surface, flows());
    for (let k = 0; k < 7; k++) {
      key(plot(), 'ArrowRight');
      expect(live()).not.toContain('Error');
    }
    // The table names the flow, and says its value is withheld.
    expect(container.innerHTML).toContain('1 flow withheld');
    expect(container.innerHTML).not.toContain('977');
  });

  it('calls a chart with no title by its kind', () => {
    const tree = flows();
    if (tree.kind.kind === 'Visualisation' && tree.kind.visualisation.kind === 'Chart')
      delete (tree.kind.visualisation.spec as { title?: unknown }).title;
    show(surface, tree);
    expect(plot().getAttribute('aria-label')).toBe(
      'Flow diagram. Use the arrow keys to read its values.',
    );
  });
});

// ─── A map (Phase 3131, D96) ─────────────────────────────────────────────────

/** A frame of land round a lake, an island in it, and a neighbour no row names. */
const map = (change: Partial<ChartSpec<string>> = {}): TreeNode<string> =>
  chart('m', {
    source: {
      kind: 'Static',
      value: [
        { code: 'F', n: 7 },
        { code: 'I', n: 977, hide: true },
      ],
    },
    kind: 'Choropleth',
    xField: 'code',
    yFields: ['n'],
    xScale: 'Category',
    markers: false,
    withheldField: 'hide',
    regions: [
      {
        key: 'F',
        label: { kind: 'Literal', value: 'Frame' },
        outline: [
          [0, 0, 30, 0, 30, 30, 0, 30],
          [6, 6, 24, 6, 24, 24, 6, 24],
        ],
      },
      { key: 'I', outline: [[12, 12, 18, 12, 18, 18, 12, 18]] },
      { key: 'E', outline: [[30, 0, 40, 0, 40, 30, 30, 30]] },
    ],
    ...change,
  });

describe.each(SURFACES)('a map read region by region on %s (Phase 3131)', (_, surface) => {
  it('is walked in the order its regions are stated, each ringed by its own outline', () => {
    show(surface, map());
    expect(all('[tabindex="0"]')).toEqual([plot()]);
    key(plot(), 'ArrowRight');
    expect(live()).toBe('Frame: code F, n 7. 1 of 3');
    // Both of its rings, and no box.
    expect(edge()).toMatch(/^(M[\d. ]+Z){2}$/);
    key(plot(), 'ArrowRight');
    expect(live()).toBe('I: n withheld. 2 of 3');
    key(plot(), 'ArrowRight');
    expect(live()).toBe('E: n no value. 3 of 3');
    expect(container.innerHTML).not.toContain('977');
  });

  it('reads the region under the pointer and nothing over a hole, and chooses its row', () => {
    show(
      surface,
      map({ onPointClick: (row) => ({ kind: 'Dispatch', msg: (row as { code: string }).code }) }),
    );
    const { width, height } = BOX;
    const drawn = container.querySelector('.fuaran-chart-mark path')!;
    key(plot(), 'Home');
    const box = drawn.getAttribute('d')!.split('Z')[0]!.slice(1).split(' ').map(Number);
    const [x0, y0] = [box[0]!, box[1]!];
    const unit = (box[2]! - x0) / 30;
    const at = (x: number, y: number): readonly [number, number] => [
      BOX.left + ((x0 + x * unit) * width) / 640,
      BOX.top + ((y0 + y * unit) * height) / 400,
    ];
    point(plot(), 'pointermove', ...at(3, 15));
    expect(card()?.[0]).toBe('Frame');
    point(plot(), 'pointermove', ...at(9, 15));
    expect(card()).toBeUndefined();
    point(plot(), 'pointermove', ...at(15, 15));
    expect(card()?.[0]).toBe('I');
    for (const place of [at(3, 15), at(15, 15), at(35, 15)]) {
      point(plot(), 'pointerdown', ...place);
      point(plot(), 'pointerup', ...place);
    }
    // A withheld region gives its row to nobody, and the last has none.
    expect(clicked).toEqual(['F']);
  });
});
