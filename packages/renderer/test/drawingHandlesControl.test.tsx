// ============================================================================
//  @fuaran-ui/renderer — Phase 3077 interactive `DrawingSpec.handles` React /
//  jsdom tests: slider ARIA & Tab traversal, pointer drag, strict
//  handle-over-surface hit precedence, keyboard Arrow/Shift/Ctrl/Home nudging,
//  and `Action.SetState`/`Action.Chain` dispatch through `canDispatch`.
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fuaran } from '@fuaran-ui/ui';
import type { DrawingHandle, DrawingManipulation, JsonValue, Node } from '@fuaran-ui/schema';

import { FuaranRenderer, type FuaranRuntime } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const twoHandles: readonly DrawingHandle[] = [
  fuaran.drawingHandle('pA', 'Point A', {
    xStateKey: 'pt.a.x',
    yStateKey: 'pt.a.y',
    x: 18,
    y: 20,
    xBounds: [4, 96],
    yBounds: [4, 60],
    step: 1,
    hitRadius: 4.5,
  }),
  fuaran.drawingHandle(
    'pB',
    { kind: 'Bound', binding: { kind: 'State', key: 'pt.b.label', defaultValue: 'Point B' } },
    { xStateKey: 'pt.b.x', x: 74, y: 44, xBounds: [4, 96] },
  ),
];

const surfaceManip: DrawingManipulation = {
  x: { stateKey: 'canvas.x', initial: 0, sensitivity: 1, step: 1 },
  y: { stateKey: 'canvas.y', initial: 0, sensitivity: 1, step: 1 },
  reset: true,
};

let root: Root | undefined;
let container: HTMLDivElement | undefined;

const mockAllSvgRects = (el: HTMLElement): void => {
  for (const svg of el.querySelectorAll('svg')) {
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 128,
      right: 200,
      bottom: 128,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
  }
};

const firePointer = (
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  init: {
    pointerId?: number;
    pointerType?: string;
    button?: number;
    clientX?: number;
    clientY?: number;
    shiftKey?: boolean;
  },
): Event => {
  const ev = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    shiftKey: init.shiftKey ?? false,
  });
  Object.defineProperty(ev, 'pointerId', { value: init.pointerId ?? 1 });
  Object.defineProperty(ev, 'pointerType', { value: init.pointerType ?? 'mouse' });
  target.dispatchEvent(ev);
  return ev;
};

afterEach(async () => {
  if (root !== undefined) {
    await act(async () => {
      root!.unmount();
    });
    root = undefined;
  }
  if (container !== undefined) {
    container.remove();
    container = undefined;
  }
});

describe('DrawingSpec.handles interactive React rendering (Phase 3077)', () => {
  const mountDrawing = async (
    tree: Node<unknown>,
    initialState: Record<string, JsonValue> = {},
    canDispatch?: FuaranRuntime['canDispatch'],
  ) => {
    const state: Record<string, JsonValue> = { ...initialState };
    const writes: (readonly [string, JsonValue])[] = [];
    const runtime: FuaranRuntime = {
      setState: (key, value) => {
        writes.push([key, value]);
        state[key] = value;
      },
      ...(canDispatch !== undefined ? { canDispatch } : {}),
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const rerender = async () => {
      await act(async () => {
        root!.render(
          <FuaranRenderer tree={tree} runtime={runtime} sources={{ state: { ...state } }} />,
        );
      });
      mockAllSvgRects(container!);
    };
    await rerender();
    return { state, writes, rerender };
  };

  it('mounts handles-only overlay with slider ARIA and zero surface tabindex/role', async () => {
    const tree = fuaran.drawing({
      id: 'handles-only',
      viewBox: { minX: 0, minY: 0, width: 100, height: 64 },
      title: 'Control points',
      handles: twoHandles,
    });
    await mountDrawing(tree, { 'pt.b.label': 'Anchor B' });

    expect(container!.querySelector('.fuaran-drawing-surface')).toBeNull();
    const wrapper = container!.querySelector('.fuaran-drawing-interactive');
    expect(wrapper).not.toBeNull();
    expect(wrapper!.getAttribute('tabindex')).toBeNull();
    expect(wrapper!.getAttribute('role')).toBeNull();

    const handles = container!.querySelectorAll('.fuaran-drawing-handle');
    expect(handles.length).toBe(2);

    const hA = handles[0]!;
    expect(hA.getAttribute('data-fuaran-handle-id')).toBe('pA');
    expect(hA.getAttribute('role')).toBe('slider');
    expect(hA.getAttribute('aria-roledescription')).toBe('2D handle');
    expect(hA.getAttribute('tabindex')).toBe('0');
    expect(hA.getAttribute('aria-label')).toBe('Point A');
    expect(hA.getAttribute('aria-valuemin')).toBe('4');
    expect(hA.getAttribute('aria-valuemax')).toBe('96');
    expect(hA.getAttribute('aria-valuenow')).toBe('18');
    expect(hA.getAttribute('aria-valuetext')).toBe('x 18, y 20');
    expect(hA.querySelector('title')?.textContent).toBe('Point A');

    const hB = handles[1]!;
    expect(hB.getAttribute('data-fuaran-handle-id')).toBe('pB');
    expect(hB.getAttribute('aria-roledescription')).toBe('handle');
    expect(hB.getAttribute('aria-label')).toBe('Anchor B');
    expect(hB.getAttribute('aria-valuetext')).toBe('x 74');
  });

  it('drags a handle via pointer capture with clamping and enforces handle-over-surface precedence', async () => {
    const tree = fuaran.drawing({
      id: 'combined-canvas',
      viewBox: { minX: 0, minY: 0, width: 100, height: 64 },
      title: 'Combined canvas',
      manipulation: surfaceManip,
      handles: twoHandles,
    });
    const { state } = await mountDrawing(tree, {
      'canvas.x': 12,
      'canvas.y': 7,
      'pt.a.x': 18,
      'pt.a.y': 20,
    });

    const surface = container!.querySelector('.fuaran-drawing-surface') as HTMLDivElement;
    const hA = container!.querySelector('[data-fuaran-handle-id="pA"]') as SVGGElement;
    expect(surface).not.toBeNull();
    expect(hA).not.toBeNull();

    // Pointer drag on handle: rect is 200x128 for viewBox 100x64 (scale=2)
    // client (100, 80) -> viewBox (50, 40)
    await act(async () => {
      firePointer(hA, 'pointerdown', { pointerId: 7, clientX: 36, clientY: 40 });
    });
    expect(hA.getAttribute('class')).toContain('fuaran-drawing-handle--dragging');
    expect(surface.className).not.toContain('fuaran-drawing-surface--dragging');

    await act(async () => {
      firePointer(hA, 'pointermove', { pointerId: 7, clientX: 100, clientY: 80 });
      firePointer(hA, 'pointerup', { pointerId: 7, clientX: 100, clientY: 80 });
    });
    expect(hA.getAttribute('class')).not.toContain('fuaran-drawing-handle--dragging');
    expect(state['pt.a.x']).toBe(50);
    expect(state['pt.a.y']).toBe(40);
    // Surface channels untouched!
    expect(state['canvas.x']).toBe(12);
    expect(state['canvas.y']).toBe(7);

    // Double-click on handle MUST NOT trigger surface reset
    await act(async () => {
      hA.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    });
    expect(state['canvas.x']).toBe(12);
    expect(state['canvas.y']).toBe(7);

    // Drag on the background surface still drives canvas.x / canvas.y without moving handles
    await act(async () => {
      firePointer(surface, 'pointerdown', { pointerId: 8, clientX: 20, clientY: 20 });
      firePointer(surface, 'pointermove', { pointerId: 8, clientX: 40, clientY: 30 });
      firePointer(surface, 'pointerup', { pointerId: 8, clientX: 40, clientY: 30 });
    });
    expect(state['canvas.x']).toBe(22);
    expect(state['canvas.y']).toBe(12);
    expect(state['pt.a.x']).toBe(50);
    expect(state['pt.a.y']).toBe(40);
  });

  it('nudges focused handles with Arrow/Shift/Ctrl/Home, preserves Tab, and honours canDispatch', async () => {
    const tree = fuaran.drawing({
      id: 'kbd-handles',
      viewBox: { minX: 0, minY: 0, width: 100, height: 64 },
      manipulation: surfaceManip,
      handles: twoHandles,
    });
    const { state, rerender } = await mountDrawing(tree, {
      'canvas.x': 5,
      'pt.a.x': 30,
      'pt.a.y': 30,
    });

    const hA = container!.querySelector('[data-fuaran-handle-id="pA"]') as SVGGElement;

    // ArrowRight (+1)
    let ev: KeyboardEvent;
    await act(async () => {
      ev = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
      hA.dispatchEvent(ev);
    });
    expect(ev!.defaultPrevented).toBe(true);
    expect(state['pt.a.x']).toBe(31);
    expect(state['canvas.x']).toBe(5);
    await rerender();
    expect(hA.getAttribute('aria-valuenow')).toBe('31');

    // Shift+ArrowDown (+10)
    await act(async () => {
      hA.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowDown',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(state['pt.a.y']).toBe(40);
    await rerender();

    // Ctrl+ArrowLeft (-0.1)
    await act(async () => {
      hA.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowLeft',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(state['pt.a.x']).toBeCloseTo(30.9, 6);
    await rerender();

    // Home resets handle to explicit baseline (18, 20) without touching canvas.x
    await act(async () => {
      hA.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }),
      );
    });
    expect(state['pt.a.x']).toBe(18);
    expect(state['pt.a.y']).toBe(20);
    expect(state['canvas.x']).toBe(5);
    await rerender();
    expect(hA.getAttribute('aria-valuetext')).toBe('x 18, y 20');

    // Tab is NEVER intercepted
    let tabEv: KeyboardEvent;
    await act(async () => {
      tabEv = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      hA.dispatchEvent(tabEv);
    });
    expect(tabEv!.defaultPrevented).toBe(false);

    // Unmount and remount with denying canDispatch gate
    await act(async () => root!.unmount());
    root = undefined;
    container!.remove();
    container = undefined;

    const denied = await mountDrawing(tree, { 'pt.a.x': 30, 'pt.a.y': 30 }, () => false);
    const hADenied = container!.querySelector('[data-fuaran-handle-id="pA"]') as SVGGElement;
    await act(async () => {
      hADenied.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
    });
    expect(denied.writes).toEqual([]);
    expect(denied.state['pt.a.x']).toBe(30);
  });

  it('puts back what each axis held before a drag on Escape (Phase 3129)', async () => {
    const tree = fuaran.drawing({
      id: 'back',
      viewBox: { minX: 0, minY: 0, width: 100, height: 64 },
      handles: twoHandles,
    });
    const { state, writes } = await mountDrawing(tree, { 'pt.a.x': 30, 'pt.a.y': 30 });
    const el = container!.querySelector('.fuaran-drawing-handle')!;
    await act(async () => {
      firePointer(el, 'pointerdown', { clientX: 60, clientY: 60 });
      firePointer(el, 'pointermove', { clientX: 100, clientY: 80 });
    });
    expect(state).toMatchObject({ 'pt.a.x': 50, 'pt.a.y': 40 });
    await act(async () => {
      el.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    expect(state).toMatchObject({ 'pt.a.x': 30, 'pt.a.y': 30 });
    const settled = writes.length;
    await act(async () => {
      firePointer(el, 'pointermove', { clientX: 20, clientY: 20 });
    });
    expect(writes).toHaveLength(settled);
  });
});
