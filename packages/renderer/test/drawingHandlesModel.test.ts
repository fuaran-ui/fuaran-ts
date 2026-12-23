// ============================================================================
//  @fuaran-ui/renderer — Phase 3077 pure `drawingHandlesModel` unit tests
//  (bounds, baseline clamping, viewBox inversion, last-in-list hit-testing,
//  drag updates, keyboard Arrow/Shift/Ctrl/Home intent, ARIA projection).
// ============================================================================

import { describe, expect, it } from 'vitest';

import type { DrawingHandle, ViewBox } from '@fuaran-ui/schema';
import { scaleForward, scaleOfHeld } from '@fuaran-ui/schema';

import {
  accessibleHandleHitRadius,
  dragHandleUpdates,
  effectiveHandleHitRadius,
  effectiveHandleStep,
  effectiveXBounds,
  effectiveYBounds,
  handleAriaAttributes,
  handleAriaKeyShortcuts,
  handleKeyIntent,
  hasExplicitHandleBaseline,
  hitTestHandlesClient,
  hitTestHandlesViewBox,
  homeResetHandleUpdates,
  moveHandleToViewBoxUpdates,
  resolveHandleBaselineX,
  resolveHandleBaselineY,
  resolveHandleCoords,
  resolveHandleValues,
  snapshotHandles,
  type KeyModifiers,
  type ManipulationRect,
} from '../src/index.js';

const vb: ViewBox = { minX: 0, minY: 0, width: 100, height: 64 };
const noMods: KeyModifiers = { shift: false, ctrl: false, meta: false, alt: false };

const handle2D: DrawingHandle = {
  id: 'pA',
  label: { kind: 'Literal', value: 'Point A' },
  xStateKey: 'pt.a.x',
  yStateKey: 'pt.a.y',
  x: 18,
  y: 20,
  xBounds: [4, 96],
  yBounds: [4, 60],
  step: 1,
  hitRadius: 4.5,
};

const handle1DX: DrawingHandle = {
  id: 'hx',
  label: { kind: 'Literal', value: 'Horizontal guide' },
  xStateKey: 'guide.x',
  x: 25,
  y: 32,
  xBounds: [10, 90],
};

const handle1DY: DrawingHandle = {
  id: 'hy',
  label: { kind: 'Literal', value: 'Vertical guide' },
  yStateKey: 'guide.y',
};

describe('drawingHandlesModel pure 2D handle math (Phase 3077)', () => {
  it('resolves effective bounds, defaults, baselines, step, and WCAG accessible hit radius', () => {
    expect(effectiveXBounds(vb, handle2D)).toEqual([4, 96]);
    expect(effectiveYBounds(vb, handle2D)).toEqual([4, 60]);
    expect(effectiveXBounds(vb, handle1DY)).toEqual([0, 100]);
    expect(effectiveYBounds(vb, handle1DY)).toEqual([0, 64]);

    expect(resolveHandleBaselineX(vb, handle2D)).toBe(18);
    expect(resolveHandleBaselineY(vb, handle2D)).toBe(20);
    expect(resolveHandleBaselineX(vb, handle1DY)).toBe(50);
    expect(resolveHandleBaselineY(vb, handle1DY)).toBe(32);

    expect(effectiveHandleStep(vb, handle2D)).toBe(1);
    expect(effectiveHandleStep(vb, handle1DY)).toBe(1);
    expect(effectiveHandleHitRadius(vb, handle2D)).toBe(4.5);
    expect(effectiveHandleHitRadius(vb, handle1DY)).toBe(4);

    // Small rendered SVG (100x64 px -> scale=1) expands hit radius to >= 12 vb units (24px diameter)
    const smallRect: ManipulationRect = { left: 0, top: 0, width: 100, height: 64 };
    expect(accessibleHandleHitRadius(vb, smallRect, handle2D)).toBe(12);
    // Large rendered SVG (400x256 px -> scale=4) keeps declared 4.5 (> 12/4 = 3)
    const largeRect: ManipulationRect = { left: 0, top: 0, width: 400, height: 256 };
    expect(accessibleHandleHitRadius(vb, largeRect, handle2D)).toBe(4.5);
  });

  it('resolves coordinates from state clamped to bounds, locking unbound axes to baseline', () => {
    const read = (k: string): number | undefined =>
      k === 'pt.a.x' ? 120 : k === 'pt.a.y' ? -5 : k === 'guide.x' ? 40 : undefined;

    expect(resolveHandleCoords(vb, read, handle2D)).toEqual([96, 4]);
    expect(resolveHandleCoords(vb, read, handle1DX)).toEqual([40, 32]);
    expect(resolveHandleCoords(vb, read, handle1DY)).toEqual([50, 32]);

    const snap = snapshotHandles(vb, [handle2D, handle1DX, handle1DY], read);
    expect(snap.get('pt.a.x')).toBe(96);
    expect(snap.get('pt.a.y')).toBe(4);
    expect(snap.get('guide.x')).toBe(40);
    expect(snap.get('guide.y')).toBe(32);
  });

  it('hit-tests with last-in-list tie-breaking in viewBox and letterboxed client space', () => {
    const h0: DrawingHandle = {
      id: 'first',
      label: { kind: 'Literal', value: 'First' },
      xStateKey: 'a.x',
      yStateKey: 'a.y',
      x: 50,
      y: 32,
      hitRadius: 6,
    };
    const h1: DrawingHandle = {
      id: 'second',
      label: { kind: 'Literal', value: 'Second' },
      xStateKey: 'b.x',
      yStateKey: 'b.y',
      x: 52,
      y: 32,
      hitRadius: 6,
    };
    const emptyRead = (): undefined => undefined;
    // Overlapping point (51, 32) -> last-in-list (`second`) wins
    expect(hitTestHandlesViewBox(vb, emptyRead, [h0, h1], 51, 32)?.id).toBe('second');
    // Only inside `first` at (45, 32)
    expect(hitTestHandlesViewBox(vb, emptyRead, [h0, h1], 45, 32)?.id).toBe('first');
    // Outside both
    expect(hitTestHandlesViewBox(vb, emptyRead, [h0, h1], 10, 10)).toBeUndefined();

    // Letterboxed container: 300x128 CSS px with viewBox 100x64 -> scale=2, offsetX=50, offsetY=0
    const letterboxed: ManipulationRect = { left: 0, top: 0, width: 300, height: 128 };
    // viewBox (51, 32) -> client (50 + 51*2, 32*2) = (152, 64)
    expect(hitTestHandlesClient(vb, letterboxed, emptyRead, [h0, h1], 152, 64)?.id).toBe('second');
  });

  it('computes clamped drag updates and suppresses no-op writes', () => {
    const state = new Map<string, number>([
      ['pt.a.x', 18],
      ['pt.a.y', 20],
    ]);
    const read = (k: string): number | undefined => state.get(k);

    // Move to exact same point -> no-op
    expect(moveHandleToViewBoxUpdates(vb, handle2D, 18, 20, read)).toEqual([]);

    // Move out of bounds -> clamped to [4, 96] x [4, 60]
    expect(moveHandleToViewBoxUpdates(vb, handle2D, 200, -10, read)).toEqual([
      ['pt.a.x', 96],
      ['pt.a.y', 4],
    ]);

    // Letterboxed client drag: rect 300x128 -> scale=2, offsetX=50, offsetY=0
    // client (150, 80) -> vx = (150 - 50) / 2 = 50, vy = 80 / 2 = 40
    const letterboxed: ManipulationRect = { left: 0, top: 0, width: 300, height: 128 };
    expect(dragHandleUpdates(vb, letterboxed, handle2D, 150, 80, read)).toEqual([
      ['pt.a.x', 50],
      ['pt.a.y', 40],
    ]);

    // 1D horizontal handle only writes xStateKey
    expect(dragHandleUpdates(vb, letterboxed, handle1DX, 150, 80, () => undefined)).toEqual([
      ['guide.x', 50],
    ]);
  });

  it('resolves Arrow, Shift=10x, Ctrl=0.1x, Home, and leaves Tab/unbound keys Unhandled', () => {
    const state = new Map<string, number>([
      ['pt.a.x', 50],
      ['pt.a.y', 30],
    ]);
    const read = (k: string): number | undefined => state.get(k);

    expect(handleKeyIntent(vb, handle2D, 'ArrowRight', noMods, read)).toEqual({
      kind: 'Updates',
      updates: [['pt.a.x', 51]],
    });
    expect(handleKeyIntent(vb, handle2D, 'ArrowLeft', { ...noMods, shift: true }, read)).toEqual({
      kind: 'Updates',
      updates: [['pt.a.x', 40]],
    });
    const fineUp = handleKeyIntent(vb, handle2D, 'ArrowUp', { ...noMods, ctrl: true }, read);
    expect(fineUp.kind).toBe('Updates');
    if (fineUp.kind === 'Updates') {
      expect(fineUp.updates[0]![0]).toBe('pt.a.y');
      expect(fineUp.updates[0]![1]).toBeCloseTo(29.9, 6);
    }

    // Home resets to explicit baseline (18, 20)
    expect(hasExplicitHandleBaseline(handle2D)).toBe(true);
    expect(hasExplicitHandleBaseline(handle1DY)).toBe(false);
    expect(homeResetHandleUpdates(vb, handle2D, read)).toEqual([
      ['pt.a.x', 18],
      ['pt.a.y', 20],
    ]);
    expect(handleKeyIntent(vb, handle2D, 'Home', noMods, read)).toEqual({
      kind: 'Updates',
      updates: [
        ['pt.a.x', 18],
        ['pt.a.y', 20],
      ],
    });
    // Home on a handle without explicit baseline is Unhandled
    expect(handleKeyIntent(vb, handle1DY, 'Home', noMods, () => 10)).toEqual({ kind: 'Unhandled' });

    // Unbound axis arrow & Tab are Unhandled
    expect(handleKeyIntent(vb, handle1DX, 'ArrowUp', noMods, () => 25)).toEqual({
      kind: 'Unhandled',
    });
    expect(handleKeyIntent(vb, handle2D, 'Tab', noMods, read)).toEqual({ kind: 'Unhandled' });
    expect(handleKeyIntent(vb, handle2D, 'ArrowRight', { ...noMods, meta: true }, read)).toEqual({
      kind: 'Unhandled',
    });
  });

  it('derives ARIA attributes and scoped aria-keyshortcuts for 2D and 1D handles', () => {
    const aria2D = handleAriaAttributes(vb, handle2D, -0, 20.12346);
    expect(aria2D.roleDescription).toBe('2D handle');
    expect(aria2D.valueMin).toBe(4);
    expect(aria2D.valueMax).toBe(96);
    expect(aria2D.valueNow).toBe(-0);
    expect(aria2D.valueText).toBe('x 0, y 20.1235');
    expect(aria2D.keyShortcuts).toBe(
      'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight Control+ArrowLeft Control+ArrowRight ' +
        'ArrowUp ArrowDown Shift+ArrowUp Shift+ArrowDown Control+ArrowUp Control+ArrowDown Home',
    );

    const aria1DX = handleAriaAttributes(vb, handle1DX, 25, 32);
    expect(aria1DX.roleDescription).toBe('handle');
    expect(aria1DX.valueText).toBe('x 25');
    expect(aria1DX.keyShortcuts).toBe(
      'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight Control+ArrowLeft Control+ArrowRight Home',
    );

    const aria1DY = handleAriaAttributes(vb, handle1DY, 50, 16);
    expect(aria1DY.roleDescription).toBe('handle');
    expect(aria1DY.valueMin).toBe(0);
    expect(aria1DY.valueMax).toBe(64);
    expect(aria1DY.valueNow).toBe(16);
    expect(aria1DY.valueText).toBe('y 16');
    expect(handleAriaKeyShortcuts(handle1DY)).toBe(
      'ArrowUp ArrowDown Shift+ArrowUp Shift+ArrowDown Control+ArrowUp Control+ArrowDown',
    );
  });
});

// Phase 3129 (D94) — an axis whose value is a figure or a date, not a place.
describe('handles on a scale (Phase 3129)', () => {
  const box: ViewBox = { minX: 0, minY: 0, width: 640, height: 400 };
  const day = (iso: string): number => scaleOfHeld({ kind: 'Day' }, iso)!;
  const line: DrawingHandle = {
    id: 'handle-0',
    label: { kind: 'Literal', value: 'Target' },
    yStateKey: 'target',
    x: 620,
    y: 25,
    yBounds: [0, 60],
    yScale: { kind: { kind: 'Linear' }, placeFrom: 344, placeTo: 44, valueFrom: 0, valueTo: 60 },
    step: 5,
  };
  const marker: DrawingHandle = {
    id: 'handle-0',
    label: { kind: 'Literal', value: 'Launch' },
    xStateKey: 'launch',
    x: day('2026-02-10'),
    y: 344,
    xBounds: [day('2026-01-01'), day('2026-04-15')],
    xScale: {
      kind: { kind: 'Day' },
      placeFrom: 60,
      placeTo: 620,
      valueFrom: day('2026-01-01'),
      valueTo: day('2026-04-15'),
    },
  };
  const none = (): undefined => undefined;

  it('writes the value under the pointer, on its grid, and nothing where it has not moved', () => {
    const drag = (value: number) =>
      moveHandleToViewBoxUpdates(box, line, 0, scaleForward(line.yScale!, value), none);
    expect(drag(40)).toEqual([['target', 40]]);
    expect(drag(41.9)).toEqual([['target', 40]]);
    expect(drag(25)).toEqual([]);
    expect(drag(26)).toEqual([]);
    expect(moveHandleToViewBoxUpdates(box, line, 0, -4000, none)).toEqual([['target', 60]]);
  });

  it('is moved by each arrow, right and up to more, and put back by Home', () => {
    const press = (
      h: DrawingHandle,
      key: string,
      mods = noMods,
      read: () => number | undefined = none,
    ) => {
      const outcome = handleKeyIntent(box, h, key, mods, read);
      return outcome.kind === 'Updates' ? outcome.updates : undefined;
    };
    for (const [key, value] of [
      ['ArrowUp', 30],
      ['ArrowRight', 30],
      ['ArrowDown', 20],
      ['ArrowLeft', 20],
    ] as const)
      expect(press(line, key)).toEqual([['target', value]]);
    expect(press(line, 'ArrowUp', { ...noMods, shift: true })).toEqual([['target', 60]]);
    expect(press(line, 'ArrowUp', { ...noMods, ctrl: true })).toEqual([['target', 30]]);
    expect(press(line, 'Home', noMods, () => 45)).toEqual([['target', 25]]);
    expect(press(line, 'End')).toBeUndefined();
    expect(press(line, 'Tab')).toBeUndefined();
    for (const key of ['ArrowRight', 'ArrowUp'])
      expect(press(marker, key)).toEqual([['launch', day('2026-02-11')]]);
  });

  it('is a slider in the terms of its data', () => {
    const [x, y] = resolveHandleValues(box, none, line);
    const aria = handleAriaAttributes(box, line, x, y);
    expect([aria.valueMin, aria.valueMax, aria.valueNow, aria.orientation]).toEqual([
      0,
      60,
      25,
      'vertical',
    ]);
    const dated = handleAriaAttributes(box, marker, ...resolveHandleValues(box, none, marker));
    expect([dated.valueText, dated.orientation]).toEqual(['2026-02-10', 'horizontal']);
  });
});
