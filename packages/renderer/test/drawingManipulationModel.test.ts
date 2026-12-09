// ============================================================================
//  @fuaran-ui/renderer — Phase 3076 `drawingManipulationModel` pure math tests
//  (mirroring `Fuaran.UI.Tests/DrawingManipulationModelTests.fs`).
// ============================================================================

import { describe, expect, it } from 'vitest';

import type { DrawingManipulation, ViewBox } from '@fuaran-ui/schema';

import {
  ariaKeyShortcuts,
  cancelRestoreUpdates,
  clientDeltaToViewBox,
  clientToViewBox,
  dragUpdates,
  hasSecondaryPan,
  isWheelArmed,
  keyIntent,
  pointerDragMode,
  resetUpdates,
  twoFingerUpdates,
  uniformScale,
  updatesToAction,
  wheelZoomNext,
  type KeyModifiers,
  type ManipulationRect,
} from '../src/drawingManipulationModel.js';

const vb = (minX: number, minY: number, width: number, height: number): ViewBox => ({
  minX,
  minY,
  width,
  height,
});

const rect = (left: number, top: number, width: number, height: number): ManipulationRect => ({
  left,
  top,
  width,
  height,
});

const noMods: KeyModifiers = { shift: false, ctrl: false, meta: false, alt: false };

const fullManip: DrawingManipulation = {
  x: { stateKey: 'canvas.x', initial: 0.0, sensitivity: 0.5, step: 1.0 },
  y: { stateKey: 'canvas.y', initial: 2.0, min: -10.0, max: 10.0, sensitivity: -0.5, step: 2.0 },
  panX: { stateKey: 'canvas.panX', initial: 0.0, min: -50.0, max: 50.0, step: 5.0 },
  panY: { stateKey: 'canvas.panY', initial: 0.0, min: -50.0, max: 50.0, step: 5.0 },
  zoom: { stateKey: 'canvas.zoom', initial: 1.0, min: 0.25, max: 4.0 },
  reset: true,
};

describe('drawingManipulationModel (Phase 3076)', () => {
  it('inverts xMidYMid meet viewBox coordinates under letterboxing and guards degenerate inputs', () => {
    const v = vb(10, 20, 100, 50);
    const r = rect(10, 5, 400, 100);
    expect(uniformScale(v, r)).toBe(2.0);

    const origin = clientToViewBox(v, r, 110, 5);
    expect(origin).toBeDefined();
    expect(origin![0]).toBeCloseTo(10.0, 9);
    expect(origin![1]).toBeCloseTo(20.0, 9);

    const far = clientToViewBox(v, r, 310, 105);
    expect(far).toBeDefined();
    expect(far![0]).toBeCloseTo(110.0, 9);
    expect(far![1]).toBeCloseTo(70.0, 9);

    const delta = clientDeltaToViewBox(v, r, 20, -10);
    expect(delta).toBeDefined();
    expect(delta![0]).toBeCloseTo(10.0, 9);
    expect(delta![1]).toBeCloseTo(-5.0, 9);

    expect(uniformScale(vb(0, 0, 0, 100), r)).toBeUndefined();
    expect(uniformScale(v, rect(0, 0, 0, 100))).toBeUndefined();
    expect(clientDeltaToViewBox(v, r, Number.NaN, 1)).toBeUndefined();
  });

  it('routes pointerDragMode across primary drag, fallback pan, and secondary pan cleanly', () => {
    expect(pointerDragMode(fullManip, 0, false)).toBe('PrimaryDrag');
    expect(pointerDragMode(fullManip, 0, true)).toBe('SecondaryPan');
    expect(pointerDragMode(fullManip, 1, false)).toBe('SecondaryPan');
    expect(pointerDragMode(fullManip, 2, false)).toBe('SecondaryPan');

    const panOnly: DrawingManipulation = { reset: false, panX: { stateKey: 'p.x' } };
    expect(pointerDragMode(panOnly, 0, false)).toBe('SecondaryPan');

    const dragOnly: DrawingManipulation = { reset: false, x: { stateKey: 'd.x' } };
    expect(pointerDragMode(dragOnly, 2, false)).toBeUndefined();
    expect(hasSecondaryPan(dragOnly)).toBe(false);
  });

  it('computes dragUpdates from gesture-start snapshot with sensitivity inversion, clamping, and no-op suppression', () => {
    const v = vb(0, 0, 100, 100);
    const r = rect(0, 0, 200, 200);
    const start = new Map([
      ['canvas.x', 1.0],
      ['canvas.y', 2.0],
    ]);

    const u1 = dragUpdates(fullManip, 'PrimaryDrag', v, r, [0, 0], [20, 40], start, start);
    expect(u1).toEqual([
      ['canvas.x', 6.0],
      ['canvas.y', -8.0],
    ]);

    const cur = new Map([
      ['canvas.x', 6.0],
      ['canvas.y', -8.0],
    ]);
    expect(dragUpdates(fullManip, 'PrimaryDrag', v, r, [0, 0], [20, 40], start, cur)).toEqual([]);

    const u3 = dragUpdates(fullManip, 'PrimaryDrag', v, r, [0, 0], [0, 200], start, start);
    expect(u3).toEqual([['canvas.y', -10.0]]);
  });

  it('computes twoFingerUpdates for midpoint pan + multiplicative pinch zoom with zero-distance guard', () => {
    const v = vb(0, 0, 100, 100);
    const r = rect(0, 0, 100, 100);
    const start = new Map([
      ['canvas.panX', 0.0],
      ['canvas.panY', 0.0],
      ['canvas.zoom', 1.0],
    ]);

    const u = twoFingerUpdates(fullManip, v, r, [50, 50, 40], [60, 45, 80], start, start);
    expect(u).toEqual([
      ['canvas.panX', 10.0],
      ['canvas.panY', -5.0],
      ['canvas.zoom', 2.0],
    ]);

    const uZero = twoFingerUpdates(fullManip, v, r, [50, 50, 0], [50, 50, 50], start, start);
    expect(uZero).toEqual([]);
  });

  it('enforces scroll-safety wheel gate, deltaMode normalisation, 3-step cap, and clamping', () => {
    expect(isWheelArmed(false, false, false, false)).toBe(false);
    expect(isWheelArmed(true, false, false, false)).toBe(true);
    expect(isWheelArmed(false, true, false, false)).toBe(true);
    expect(isWheelArmed(false, false, true, false)).toBe(true);
    expect(isWheelArmed(false, false, false, true)).toBe(true);

    const z = fullManip.zoom!;
    expect(wheelZoomNext(z, 1.0, -100, 0)).toBeCloseTo(1.15, 9);
    expect(wheelZoomNext(z, 1.0, -5000, 0)).toBeCloseTo(Math.pow(1.15, 3), 9);
    expect(wheelZoomNext(z, 4.0, -100, 0)).toBeUndefined();
    // deltaMode 1 (line * 16): -6.25 lines == -100px
    expect(wheelZoomNext(z, 1.0, -6.25, 1)).toBeCloseTo(1.15, 9);
    // deltaMode 2 (page * 100): -1 page == -100px
    expect(wheelZoomNext(z, 1.0, -1, 2)).toBeCloseTo(1.15, 9);
  });

  it('computes resetUpdates and cancelRestoreUpdates omitting unchanged keys', () => {
    const cur = new Map([
      ['canvas.x', 5.0],
      ['canvas.y', 2.0],
      ['canvas.panX', 10.0],
      ['canvas.panY', 0.0],
      ['canvas.zoom', 2.5],
    ]);

    expect(resetUpdates(fullManip, cur)).toEqual([
      ['canvas.x', 0.0],
      ['canvas.panX', 0.0],
      ['canvas.zoom', 1.0],
    ]);

    expect(resetUpdates({ ...fullManip, reset: false }, cur)).toEqual([]);

    const start = new Map([
      ['canvas.x', 1.0],
      ['canvas.y', 2.0],
    ]);
    expect(cancelRestoreUpdates(fullManip, start, cur)).toEqual([['canvas.x', 1.0]]);
  });

  it('maps keyboard intents across arrows, modifiers, zoom, reset, Escape, Tab, and browser shortcut preservation', () => {
    const v = vb(0, 0, 100, 100);
    const cur = new Map([
      ['canvas.x', 0.0],
      ['canvas.y', 2.0],
      ['canvas.panX', 0.0],
      ['canvas.panY', 0.0],
      ['canvas.zoom', 1.0],
    ]);

    expect(keyIntent(fullManip, v, 'Tab', noMods, cur)).toEqual({ kind: 'Unhandled' });
    expect(keyIntent(fullManip, v, 'Tab', { ...noMods, shift: true }, cur)).toEqual({
      kind: 'Unhandled',
    });
    expect(keyIntent(fullManip, v, 'Escape', noMods, cur)).toEqual({ kind: 'CancelDrag' });

    expect(keyIntent(fullManip, v, 'ArrowRight', noMods, cur)).toEqual({
      kind: 'Updates',
      updates: [['canvas.x', 1.0]],
    });
    // y sensitivity is negative (-0.5), so ArrowDown moves y from 2.0 to 0.0
    expect(keyIntent(fullManip, v, 'ArrowDown', noMods, cur)).toEqual({
      kind: 'Updates',
      updates: [['canvas.y', 0.0]],
    });
    expect(keyIntent(fullManip, v, 'ArrowRight', { ...noMods, shift: true }, cur)).toEqual({
      kind: 'Updates',
      updates: [['canvas.panX', 5.0]],
    });
    expect(keyIntent(fullManip, v, 'ArrowRight', { ...noMods, ctrl: true }, cur)).toEqual({
      kind: 'Updates',
      updates: [['canvas.x', 0.1]],
    });

    const noPan: DrawingManipulation = {
      x: fullManip.x!,
      y: fullManip.y!,
      zoom: fullManip.zoom!,
      reset: true,
    };
    expect(keyIntent(noPan, v, 'ArrowRight', { ...noMods, shift: true }, cur)).toEqual({
      kind: 'Updates',
      updates: [['canvas.x', 10.0]],
    });

    expect(keyIntent(fullManip, v, '+', noMods, cur)).toEqual({
      kind: 'Updates',
      updates: [['canvas.zoom', 1.15]],
    });
    expect(keyIntent(fullManip, v, '+', { ...noMods, ctrl: true }, cur)).toEqual({
      kind: 'Unhandled',
    });
    expect(keyIntent(fullManip, v, '0', { ...noMods, ctrl: true }, cur)).toEqual({
      kind: 'Unhandled',
    });

    const shifted = new Map(cur);
    shifted.set('canvas.x', 3.0);
    expect(keyIntent(fullManip, v, '0', noMods, shifted)).toEqual({
      kind: 'Updates',
      updates: [['canvas.x', 0.0]],
    });
  });

  it('derives ariaKeyShortcuts strictly for declared capabilities and emits SetState/Chain actions', () => {
    const xOnly: DrawingManipulation = { reset: false, x: { stateKey: 'c.x' } };
    expect(ariaKeyShortcuts(xOnly)).toBe('ArrowLeft ArrowRight');
    expect(ariaKeyShortcuts(fullManip)).toBe(
      'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown + - 0 Home',
    );

    expect(updatesToAction([])).toBeUndefined();
    expect(updatesToAction([['c.x', 2.0]])).toEqual({ kind: 'SetState', key: 'c.x', value: 2.0 });
    expect(
      updatesToAction([
        ['c.x', 2.0],
        ['c.y', 3.0],
      ]),
    ).toEqual({
      kind: 'Chain',
      actions: [
        { kind: 'SetState', key: 'c.x', value: 2.0 },
        { kind: 'SetState', key: 'c.y', value: 3.0 },
      ],
    });
  });
});
