// ============================================================================
//  @fuaran-ui/renderer — Phase 3076 interactive `DrawingManipulationControl`
//  DOM/React tests (pointer capture, drag/pan, 2-finger touch pan+pinch,
//  scroll-safe wheel zoom, dblclick/keyboard reset, Escape cancel, keyboard
//  nudge, strict Action.SetState / canDispatch gate).
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fuaran } from '@fuaran-ui/ui';
import type { DrawingManipulation, JsonValue, Node } from '@fuaran-ui/schema';

import { FuaranRenderer, type BindingSources, type FuaranRuntime } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fullManipulation: DrawingManipulation = {
  x: { stateKey: 'canvas.x', initial: 0, sensitivity: 0.5, step: 1 },
  y: { stateKey: 'canvas.y', initial: 2, min: -10, max: 10, sensitivity: -0.5, step: 2 },
  panX: { stateKey: 'canvas.panX', initial: 0, min: -50, max: 50, step: 5 },
  panY: { stateKey: 'canvas.panY', initial: 0, min: -50, max: 50, step: 5 },
  zoom: { stateKey: 'canvas.zoom', initial: 1, min: 0.25, max: 4 },
  reset: true,
};

const makeTree = (manipulation?: DrawingManipulation): Node<unknown> =>
  fuaran.drawing({
    id: 'interactive-canvas',
    viewBox: { minX: 0, minY: 0, width: 100, height: 100 },
    title: 'Interactive canvas',
    shapes: [{ kind: 'Circle', cx: 50, cy: 50, r: 10, style: {} }],
    ...(manipulation !== undefined ? { manipulation } : {}),
  });

let root: Root | undefined;
let container: HTMLDivElement | undefined;

const mockSvgRect = (el: HTMLElement): void => {
  const svg = el.querySelector('svg');
  if (svg !== null) {
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 200,
      right: 200,
      bottom: 200,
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

describe('DrawingManipulationControl interactive behaviour (Phase 3076)', () => {
  const mountInteractive = async (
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
    const sources: BindingSources = { state };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<FuaranRenderer tree={tree} runtime={runtime} sources={sources} />);
    });
    mockSvgRect(container);
    const surface = container.querySelector('.fuaran-drawing-surface') as HTMLDivElement | null;
    return { surface, state, writes, runtime, sources };
  };

  it('mounts ARIA surface wrapper only when manipulation is declared', async () => {
    const { surface: absent } = await mountInteractive(makeTree(undefined));
    expect(absent).toBeNull();
    expect(container!.querySelector('[tabindex]')).toBeNull();

    await act(async () => root!.unmount());
    root = undefined;
    container!.remove();
    container = undefined;

    const { surface } = await mountInteractive(makeTree(fullManipulation));
    expect(surface).not.toBeNull();
    expect(surface!.getAttribute('role')).toBe('group');
    expect(surface!.getAttribute('aria-roledescription')).toBe('interactive drawing');
    expect(surface!.getAttribute('tabindex')).toBe('0');
    expect(surface!.getAttribute('aria-label')).toBe('Interactive canvas');
    expect(surface!.getAttribute('aria-keyshortcuts')).toBe(
      'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown + - 0 Home',
    );
  });

  it('handles primary drag, Escape cancel, secondary pan, and right-button contextmenu suppression', async () => {
    const { surface, state, writes } = await mountInteractive(makeTree(fullManipulation), {
      'canvas.x': 1,
      'canvas.y': 2,
      'canvas.panX': 0,
      'canvas.panY': 0,
    });
    expect(surface).not.toBeNull();

    // Primary drag (+20, +40) CSS px with scale=2 -> (+10, +20) vb -> x=6, y=-8
    await act(async () => {
      firePointer(surface!, 'pointerdown', { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
    });
    expect(surface!.className).toContain('fuaran-drawing-surface--dragging');

    await act(async () => {
      firePointer(surface!, 'pointermove', { pointerId: 1, clientX: 20, clientY: 40 });
    });
    expect(state['canvas.x']).toBe(6);
    expect(state['canvas.y']).toBe(-8);

    // Escape cancels drag and restores pre-drag values
    await act(async () => {
      const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      surface!.dispatchEvent(esc);
    });
    expect(surface!.className).not.toContain('fuaran-drawing-surface--dragging');
    expect(state['canvas.x']).toBe(1);
    expect(state['canvas.y']).toBe(2);

    // Right-button secondary pan suppresses contextmenu
    await act(async () => {
      firePointer(surface!, 'pointerdown', { pointerId: 2, button: 2, clientX: 10, clientY: 10 });
      firePointer(surface!, 'pointermove', { pointerId: 2, clientX: 30, clientY: 50 });
      firePointer(surface!, 'pointerup', { pointerId: 2, button: 2, clientX: 30, clientY: 50 });
    });
    expect(state['canvas.panX']).toBe(10);
    expect(state['canvas.panY']).toBe(20);

    const ctxEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    await act(async () => {
      surface!.dispatchEvent(ctxEv);
    });
    expect(ctxEv.defaultPrevented).toBe(true);
    expect(writes.length).toBeGreaterThan(0);
  });

  it('supports two-finger touch pan + pinch and jump-free finger-up re-anchoring', async () => {
    const { surface, state } = await mountInteractive(makeTree(fullManipulation), {
      'canvas.x': 0,
      'canvas.panX': 0,
      'canvas.panY': 0,
      'canvas.zoom': 1,
    });

    await act(async () => {
      firePointer(surface!, 'pointerdown', {
        pointerId: 10,
        pointerType: 'touch',
        clientX: 40,
        clientY: 50,
      });
      firePointer(surface!, 'pointerdown', {
        pointerId: 11,
        pointerType: 'touch',
        clientX: 60,
        clientY: 50,
      });
      // Move both fingers: midpoint shifts +20 X (vb +10), distance doubles 20 -> 40 (zoom 2x)
      firePointer(surface!, 'pointermove', {
        pointerId: 10,
        pointerType: 'touch',
        clientX: 50,
        clientY: 50,
      });
      firePointer(surface!, 'pointermove', {
        pointerId: 11,
        pointerType: 'touch',
        clientX: 90,
        clientY: 50,
      });
    });
    expect(state['canvas.panX']).toBeCloseTo(10, 6);
    expect(state['canvas.zoom']).toBeCloseTo(2, 6);

    // Lift finger 11: surviving finger 10 re-anchors at (50, 50) with zero jump
    await act(async () => {
      firePointer(surface!, 'pointerup', {
        pointerId: 11,
        pointerType: 'touch',
        clientX: 90,
        clientY: 50,
      });
      firePointer(surface!, 'pointermove', {
        pointerId: 10,
        pointerType: 'touch',
        clientX: 50,
        clientY: 50,
      });
    });
    expect(state['canvas.x']).toBe(0);
  });

  it('enforces scroll-safe wheel zoom: unfocused plain wheel passes through, focused or ctrlKey zooms', async () => {
    const { surface, state } = await mountInteractive(makeTree(fullManipulation), {
      'canvas.zoom': 1,
    });

    // Unfocused plain wheel: NEVER calls preventDefault and writes nothing
    const plainWheel = new WheelEvent('wheel', {
      deltaY: -100,
      deltaMode: 0,
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      surface!.dispatchEvent(plainWheel);
    });
    expect(plainWheel.defaultPrevented).toBe(false);
    expect(state['canvas.zoom']).toBe(1);

    // Unfocused trackpad pinch (ctrlKey=true): arms wheel zoom
    const pinchWheel = new WheelEvent('wheel', {
      deltaY: -100,
      deltaMode: 0,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      surface!.dispatchEvent(pinchWheel);
    });
    expect(pinchWheel.defaultPrevented).toBe(true);
    expect(state['canvas.zoom']).toBeCloseTo(1.15, 6);

    // Focused plain wheel: arms wheel zoom
    surface!.focus();
    const focusedWheel = new WheelEvent('wheel', {
      deltaY: -100,
      deltaMode: 0,
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      surface!.dispatchEvent(focusedWheel);
    });
    expect(focusedWheel.defaultPrevented).toBe(true);
    expect(state['canvas.zoom']).toBeCloseTo(1.15 * 1.15, 6);
  });

  it('supports keyboard nudging, dblclick/0/Home reset, Tab pass-through, and honours canDispatch gate', async () => {
    const { surface, state } = await mountInteractive(makeTree(fullManipulation), {
      'canvas.x': 0,
      'canvas.y': 2,
      'canvas.zoom': 1,
    });

    await act(async () => {
      surface!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
    });
    expect(state['canvas.x']).toBe(1);

    // Tab is never prevented
    const tabEv = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    await act(async () => {
      surface!.dispatchEvent(tabEv);
    });
    expect(tabEv.defaultPrevented).toBe(false);

    // Double-click resets all shifted channels back to initial
    await act(async () => {
      surface!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    });
    expect(state['canvas.x']).toBe(0);

    // Move again and reset with '0'
    await act(async () => {
      surface!.dispatchEvent(
        new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true }),
      );
    });
    expect(state['canvas.zoom']).toBeCloseTo(1.15, 6);

    await act(async () => {
      surface!.dispatchEvent(
        new KeyboardEvent('keydown', { key: '0', bubbles: true, cancelable: true }),
      );
    });
    expect(state['canvas.zoom']).toBe(1);

    // Strict canDispatch gate: denying SetState blocks all writes
    await act(async () => root!.unmount());
    root = undefined;
    container!.remove();
    container = undefined;

    const gated = await mountInteractive(
      makeTree(fullManipulation),
      { 'canvas.x': 0 },
      () => false,
    );
    await act(async () => {
      gated.surface!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
    });
    expect(gated.writes).toEqual([]);
    expect(gated.state['canvas.x']).toBe(0);
  });
});
