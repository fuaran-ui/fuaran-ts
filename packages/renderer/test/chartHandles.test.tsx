// ============================================================================
//  Phase 3129 — a value a reader drags on a chart, in the page.
//
//  Where a handle stands and what a place on an axis is worth are tested against
//  the corpus in `@fuaran-ui/charts`; these tests drive the DOM's half over it, on
//  both surfaces, by pointer, touch and keyboard. jsdom has no layout, so each
//  picture is given one: twice its own size. What it LOOKS like is not claimed.
// ============================================================================

import { act, useState } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';
import type { ChartHandle, ChartSpec, JsonValue, Node as TreeNode } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';

import { FuaranRenderer, type FuaranRuntime, type MarkSurfacePolicy } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ─── The page ────────────────────────────────────────────────────────────────

const BOX = { left: 10, top: 20, width: 1280, height: 800, right: 1290, bottom: 820 };

let container: HTMLDivElement;
let root: Root;
let store: Record<string, JsonValue>;
/** Every write in turn, and what the plot's own handlers would have done. */
let writes: (readonly [string, JsonValue | null])[];
let setStore: (key: string, value: JsonValue | null) => void;
let clicked: string[];

beforeEach(() => {
  vi.useFakeTimers();
  store = {};
  writes = [];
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

const DAYS = [
  { day: '2026-01-02', a: 10, b: 35 },
  { day: '2026-01-05', a: 20, b: 20 },
  { day: '2026-01-11', a: 30 },
  { day: '2026-02-01', a: 40, b: 40 },
  { day: '2026-02-20', a: 50, b: 50 },
];

const chart = (
  handles: readonly ChartHandle[],
  change: Partial<ChartSpec<string>> = {},
  id = 'c',
): TreeNode<string> => ({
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
        stacked: false,
        orientation: 'Vertical',
        normalized: false,
        markers: true,
        exportable: false,
        showNavigator: false,
        regions: [],
        handles,
        ...change,
      },
    },
  },
  state: defaults.stateBehaviour<string>(),
  style: defaults.style,
});

const target = fuaran.movableLine('Target', 'target', [0, 60], 25, 5);
const launch = fuaran.movableMarker('Launch', 'launch', ['2026-01-02', '2026-02-20'], '2026-01-20');
const third = fuaran.movablePoint('The third', 'third', [0, 60], 'a', '2026-01-11');

const SURFACES: readonly (readonly [string, MarkSurfacePolicy])[] = [
  ['the `<svg>`', 'SvgOnly'],
  ['a canvas', { canvasAbove: 1 }],
];

const Page = ({
  tree,
  surface,
  gate,
}: {
  readonly tree: TreeNode<string>;
  readonly surface: MarkSurfacePolicy;
  readonly gate: FuaranRuntime['canDispatch'] | undefined;
}) => {
  const [state, setState] = useState(store);
  setStore = (key, value) => {
    store = { ...store };
    if (value === null) delete store[key];
    else store[key] = value;
    setState(store);
  };
  const [runtime] = useState(() => ({
    setState: (key: string, value: JsonValue | null) => {
      writes.push([key, value]);
      setStore(key, value);
    },
    ...(gate === undefined ? {} : { canDispatch: gate }),
  }));
  return (
    <FuaranRenderer
      tree={tree}
      sources={{ state }}
      runtime={runtime}
      markSurface={surface}
      dispatch={(msg) => clicked.push(msg)}
    />
  );
};

const show = (
  surface: MarkSurfacePolicy,
  tree: TreeNode<string>,
  gate?: FuaranRuntime['canDispatch'],
): void => act(() => root.render(<Page tree={tree} surface={surface} gate={gate} />));
const hold = (key: string, value: JsonValue | null): void => act(() => setStore(key, value));

const all = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const handles = () => all('.fuaran-drawing-handle');
const handle = (label: string) => handles().find((h) => h.getAttribute('aria-label') === label)!;
const said = (label: string) => handle(label).getAttribute('aria-valuetext');
/** Where a handle's centre is on the screen. */
const at = (label: string): readonly [number, number] => {
  const hit = handle(label).querySelector('.fuaran-drawing-handle-hit')!;
  return [
    BOX.left + 2 * Number(hit.getAttribute('cx')),
    BOX.top + 2 * Number(hit.getAttribute('cy')),
  ];
};
/** Where it would be with a value held. */
const atHolding = (label: string, key: string, value: JsonValue): readonly [number, number] => {
  const was = store[key] ?? null;
  hold(key, value);
  const place = at(label);
  hold(key, was);
  return place;
};

const key = (el: Element, name: string, held: KeyboardEventInit = {}): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...held });
  act(() => void el.dispatchEvent(ev));
  return ev;
};
const point = (
  el: Element,
  event: string,
  [x, y]: readonly [number, number],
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
const drag = (
  label: string,
  to: readonly [number, number],
  init: PointerEventInit = {},
  release = true,
): void => {
  const el = handle(label);
  point(el, 'pointerdown', at(label), init);
  point(el, 'pointermove', to, init);
  if (release) point(el, 'pointerup', to, init);
};

// ─── Moving one ──────────────────────────────────────────────────────────────

describe.each(SURFACES)('a value dragged on %s (Phase 3129)', (_, surface) => {
  it('is a slider with a tab stop of its own, in its axis’s words', () => {
    show(surface, chart([target, launch, third]));
    expect(container.querySelector('.fuaran-drawing canvas, canvas') !== null).toBe(
      surface !== 'SvgOnly',
    );
    expect(handles().map((h) => [h.getAttribute('role'), h.getAttribute('tabindex')])).toEqual(
      Array(3).fill(['slider', '0']),
    );
    const slider = handle('Target');
    expect(
      ['valuemin', 'valuemax', 'valuenow', 'orientation'].map((n) =>
        slider.getAttribute(`aria-${n}`),
      ),
    ).toEqual(['0', '60', '25', 'vertical']);
    expect(said('Target')).toBe('25');
    expect(said('Launch')).toBe('20 Jan 26');
    expect(handle('Launch').getAttribute('aria-orientation')).toBe('horizontal');
    expect(said('The third')).toBe('30');
  });

  it('follows the pointer, on its grid, and holds one value under its key', () => {
    show(surface, chart([target]));
    const forty = atHolding('Target', 'target', 40);
    const before = at('Target');
    // Taken by its edge, it does not jump to the pointer.
    const el = handle('Target');
    point(el, 'pointerdown', [before[0] + 6, before[1] + 6]);
    point(el, 'pointermove', [before[0] + 6, before[1] + 6]);
    expect(store).toEqual({});
    point(el, 'pointermove', [forty[0] + 6, forty[1] + 9]);
    expect(store).toEqual({ target: 40 });
    expect(at('Target')).toEqual(forty);
    expect(handle('Target')).toBe(el);
    expect(el.classList.contains('fuaran-drawing-handle--dragging')).toBe(true);
    point(el, 'pointermove', [forty[0], -5000]);
    expect(store).toEqual({ target: 60 });
    point(el, 'pointerup', [forty[0], -5000]);
    point(el, 'pointermove', before);
    expect(store).toEqual({ target: 60 });
    expect(handle('Target').classList.contains('fuaran-drawing-handle--dragging')).toBe(false);
  });

  it('holds a date as its text, from a finger as from a mouse', () => {
    show(surface, chart([launch]));
    drag('Launch', atHolding('Launch', 'launch', '2026-02-03'), { pointerType: 'touch' });
    expect(store).toEqual({ launch: '2026-02-03' });
    expect(said('Launch')).toBe('03 Feb 26');
    // Its value is under the line's grip, so a second finger does not take it over.
    const el = handle('Launch');
    point(el, 'pointerdown', at('Launch'));
    point(el, 'pointerdown', [0, 0], { pointerId: 2 });
    point(el, 'pointermove', [0, 0], { pointerId: 2 });
    expect(store).toEqual({ launch: '2026-02-03' });
  });

  it('moves the point drawn, and the table with it', () => {
    show(surface, chart([third]));
    const cells = () => all('.fuaran-chart-table td').map((td) => td.textContent);
    expect(cells()).toContain('30');
    const mark = () => handle('The third').querySelector('circle')!.getAttribute('cy');
    const rest = mark();
    key(handle('The third'), 'ArrowUp', { shiftKey: true });
    expect(mark()).not.toBe(rest);
    const now = store['third'] as number;
    expect(now).toBeGreaterThan(30);
    expect(said('The third')).toBe(String(now));
    expect(cells()).not.toContain('30');
    expect(cells()).toContain(String(now));
  });

  it('is moved by the arrow keys, put back by Home, and leaves the rest to the page', () => {
    show(surface, chart([target]));
    expect(key(handle('Target'), 'ArrowUp').defaultPrevented).toBe(true);
    expect(store).toEqual({ target: 30 });
    key(handle('Target'), 'ArrowLeft');
    key(handle('Target'), 'ArrowDown');
    expect(store).toEqual({ target: 20 });
    expect(said('Target')).toBe('20');
    key(handle('Target'), 'Home');
    expect(store).toEqual({ target: 25 });
    expect(key(handle('Target'), 'Tab').defaultPrevented).toBe(false);
  });

  it('puts back what was there before a drag on Escape, and nothing where nothing was', () => {
    show(surface, chart([target, launch]));
    const forty = atHolding('Target', 'target', 40);
    drag('Target', forty, {}, false);
    expect(store).toEqual({ target: 40 });
    expect(key(handle('Target'), 'Escape').defaultPrevented).toBe(true);
    expect(store).toEqual({});
    // The drag is over: the pointer that is still down moves nothing.
    point(handle('Target'), 'pointermove', forty);
    expect(store).toEqual({});
    hold('target', 5);
    drag('Target', forty, {}, false);
    key(handle('Target'), 'Escape');
    expect(store).toEqual({ target: 5 });
  });

  // ─── What it holds ───────────────────────────────────────────────────────

  it('rests where a key is unset or holds something it cannot use', () => {
    show(surface, chart([target, launch]));
    const rest = [at('Target'), at('Launch')];
    for (const odd of [null, 'high', true, [1], { from: 1 }, 'NaN']) {
      hold('target', odd as JsonValue);
      hold('launch', odd as JsonValue);
      expect([at('Target'), at('Launch')]).toEqual(rest);
    }
    expect(writes).toEqual([]);
  });

  it('is drawn at its end when held past it, and the state stands until it is moved', () => {
    show(surface, chart([target]));
    const top = atHolding('Target', 'target', 60);
    hold('target', 900);
    expect(at('Target')).toEqual(top);
    expect(said('Target')).toBe('60');
    expect(store).toEqual({ target: 900 });
    expect(writes).toEqual([]);
    key(handle('Target'), 'ArrowDown');
    expect(store).toEqual({ target: 55 });
  });

  it('leaves the axis and every other mark where they were', () => {
    show(surface, chart([target, third]));
    const other = at('Target');
    hold('third', 60);
    expect(at('Target')).toEqual(other);
    hold('third', 0);
    expect(at('Target')).toEqual(other);
  });

  // ─── Among the plot's own gestures ───────────────────────────────────────

  it('takes the pointer and the arrow keys from the zoom, the selection and the crosshair', () => {
    show(surface, chart([target], { viewportStateKey: 'win', brushStateKey: 'sel' }));
    drag('Target', atHolding('Target', 'target', 40), { shiftKey: true });
    drag('Target', atHolding('Target', 'target', 10));
    key(handle('Target'), 'ArrowRight');
    point(handle('Target'), 'dblclick', at('Target'));
    act(() => void vi.advanceTimersByTime(1000));
    expect(store).toEqual({ target: 15 });
    expect(all('.fuaran-chart-card')[0]!.style.display).toBe('none');
  });

  it('goes with what it moves: outside the window or on a muted series there is none', () => {
    show(surface, chart([target, launch, third], { viewportStateKey: 'win' }));
    hold('win', { from: '2026-02-01', to: '2026-02-20' });
    expect(handles().map((h) => h.getAttribute('aria-label'))).toEqual(['Target']);
    hold('win', null);
    expect(handles()).toHaveLength(3);
    act(() => void all('.fuaran-chart-legend-button')[0]!.click());
    expect(handles().map((h) => h.getAttribute('aria-label'))).toEqual(['Target', 'Launch']);
  });

  it('keeps two in one place both within reach of the keyboard', () => {
    show(
      surface,
      chart([target, { ...target, label: { kind: 'Literal', value: 'Limit' }, stateKey: 'limit' }]),
    );
    expect(at('Target')).toEqual(at('Limit'));
    key(handle('Target'), 'ArrowUp');
    key(handle('Limit'), 'ArrowDown');
    expect(store).toEqual({ target: 30, limit: 20 });
  });

  it('gives a click on a moved point the row as it is drawn', () => {
    show(
      surface,
      chart([third], {
        onPointClick: (row) => ({ kind: 'Dispatch', msg: String((row as { a: number }).a) }),
      }),
    );
    hold('third', 55);
    const plot = all('.fuaran-chart-plot')[0]!;
    for (let k = 0; k < 3; k++) key(plot, 'ArrowRight');
    key(plot, 'Enter');
    expect(clicked).toEqual(['55']);
  });

  it('of two rows with one x, gives a click the one it drew as moved', () => {
    show(
      surface,
      chart([fuaran.movablePoint('South', 'south', [0, 80], 'a', 'South')], {
        source: {
          kind: 'Static',
          value: [
            { region: 'South', a: 31, count: 1 },
            { region: 'North', a: 42, count: 1 },
            { region: 'South', a: 58, count: 2 },
          ],
        },
        kind: 'Bar',
        xField: 'region',
        yFields: ['a'],
        xScale: 'Category',
        sortBy: { field: 'a', direction: 'desc' },
        onPointClick: (row) => {
          const { a, count } = row as { a: number; count: number };
          return { kind: 'Dispatch', msg: `${a} of ${count}` };
        },
      }),
    );
    hold('south', 70);
    const plot = all('.fuaran-chart-plot')[0]!;
    for (let k = 0; k < 3; k++) key(plot, 'ArrowRight');
    expect(all('table tbody tr').map((tr) => tr.lastElementChild!.textContent)).toEqual([
      '58',
      '42',
      '70',
    ]);
    key(plot, 'Enter');
    expect(clicked).toEqual(['70 of 1']);
  });

  it('writes as a control and a zoom do: a host that gates actions has not refused it', () => {
    show(surface, chart([target]), () => false);
    key(handle('Target'), 'ArrowUp');
    expect(store).toEqual({ target: 30 });
  });
});

// ─── One key, three ways ─────────────────────────────────────────────────────

describe('a value shared by a chart, a slider and a table (Phase 3129)', () => {
  it('moves all three, whichever a reader moves', () => {
    const state = { $type: 'State', key: 'target', defaultValue: 25 };
    const rows = { columns: { x: ['Mon', 'Tue', 'Wed'], y: [10, 30, 50] } };
    const decoded = decodeNode(
      JSON.stringify({
        id: 'page',
        kind: {
          $type: 'Box',
          layout: { $type: 'Flex', direction: 'Vertical' },
          children: [
            {
              id: 'form',
              kind: {
                $type: 'Form',
                fields: [
                  {
                    id: 'fld',
                    kind: { $type: 'Slider', max: 60, min: 0, value: state },
                    label: 'Target',
                  },
                ],
                onSubmit: { $type: 'Chain', ops: [] },
                submitLabel: 'Go',
              },
            },
            {
              id: 'chart',
              kind: {
                $type: 'Chart',
                handles: [
                  {
                    label: 'Target',
                    moves: { $type: 'ReferenceLine', max: 60, min: 0, value: 25 },
                    stateKey: 'target',
                    step: 5,
                  },
                ],
                kind: 'Bar',
                source: { $type: 'Transform', pipeline: [], source: rows },
                xField: 'x',
                yFields: ['y'],
              },
            },
            {
              id: 'grid',
              kind: {
                $type: 'DataGrid',
                columns: [{ field: 'x', kind: { $type: 'Text' }, label: 'X' }],
                rowKeyField: 'x',
                source: {
                  $type: 'Transform',
                  params: [{ from: state, name: 'least' }],
                  pipeline: [
                    {
                      $type: 'filter',
                      pred: {
                        $type: 'binary',
                        left: { $type: 'col', name: 'y' },
                        op: 'ge',
                        right: { $type: 'param', name: 'least' },
                      },
                    },
                  ],
                  source: rows,
                },
              },
            },
          ],
        },
      }),
    );
    if (!decoded.ok) throw new Error(`decode failed: ${decoded.error.message}`);
    show('SvgOnly', decoded.value as TreeNode<string>);
    const slider = () => container.querySelector<HTMLInputElement>('input[type="range"]')!;
    const listed = () =>
      all('.fuaran-node-DataGrid tbody tr, .fuaran-grid tbody tr').map((tr) => tr.textContent);
    const everywhere = () => [slider().value, said('Target'), listed()];
    expect(everywhere()).toEqual(['25', '25', ['Tue', 'Wed']]);
    for (let k = 0; k < 2; k++) key(handle('Target'), 'ArrowUp');
    expect(everywhere()).toEqual(['35', '35', ['Wed']]);
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setValue.call(slider(), '5');
      slider().dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(everywhere()).toEqual(['5', '5', ['Mon', 'Tue', 'Wed']]);
  });
});
