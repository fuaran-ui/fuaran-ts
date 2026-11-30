// Phase 2755 — the curve control's model: every gesture keeps the knot rule and
// the declared scales, so a value the control writes is one `Interpolate`
// accepts; and the client and server renderers draw the same markup classes.
import { describe, expect, it } from 'vitest';
import { checkKnots, seededCurve, type CurveKnot } from '@fuaran-ui/schema';
import {
  curveFromView,
  curveKeyIntent,
  curveKnotLabel,
  curvePath,
  curveSlopes,
  curveToView,
  curveValueText,
  moveKnot,
  shownKnots,
} from '../src/curveModel.js';

const xs = { min: 0, max: 100 };
const ys = { min: 0, max: 1 };

const inside = (knots: readonly CurveKnot[]): boolean =>
  knots.every(([x, y]) => x >= xs.min && x <= xs.max && y >= ys.min && y <= ys.max);

describe('curveModel (Phase 2755)', () => {
  it('seeds the straight line across the scales, a knot list the rule accepts', () => {
    const seeded = seededCurve(xs, ys);
    expect(seeded).toEqual([
      [0, 0],
      [100, 1],
    ]);
    expect(checkKnots(seeded)).toBeUndefined();
  });

  it('keeps the knot rule and the scales through every gesture, whatever it aims at', () => {
    const keys = [
      'ArrowUp',
      'ArrowRight',
      'ArrowRight',
      'PageUp',
      'ArrowLeft',
      'End',
      'ArrowDown',
      'PageDown',
      'Home',
    ];
    let knots: readonly CurveKnot[] = [
      [0, 0],
      [10, 0.5],
      [10.05, 0.6],
      [100, 1],
    ];
    for (let i = 0; i < 200; i++) {
      const k = i % knots.length;
      knots =
        i % 4 === 3
          ? moveKnot(xs, ys, knots, k, curveFromView(xs, ys, [640, -50]))
          : (curveKeyIntent(xs, ys, knots, k, keys[i % keys.length]!) ?? knots);
      expect(checkKnots(knots)).toBeUndefined();
      expect(inside(knots)).toBe(true);
    }
  });

  it('lets keys that are not the control’s pass through', () => {
    expect(curveKeyIntent(xs, ys, seededCurve(xs, ys), 0, 'Tab')).toBeUndefined();
    expect(curveKeyIntent(xs, ys, seededCurve(xs, ys), 5, 'ArrowUp')).toBeUndefined();
  });

  it('shows a value that breaks the rule as the seeded line', () => {
    expect(
      shownKnots(xs, ys, [
        [5, 0.1],
        [5, 0.2],
      ]),
    ).toEqual(seededCurve(xs, ys));
  });

  it('announces both coordinates and labels each knot', () => {
    expect(curveValueText([12.5, 0.25])).toBe('x 12.5, y 0.25');
    expect(curveKnotLabel('Response', 0, 3)).toBe('Response, knot 1 of 3');
  });

  it('round-trips the geometry and draws each method its own way', () => {
    const [x, y] = curveFromView(xs, ys, curveToView(xs, ys, [25, 0.75]));
    expect(x).toBeCloseTo(25);
    expect(y).toBeCloseTo(0.75);
    const knots: CurveKnot[] = [
      [0, 0],
      [50, 1],
      [100, 0.5],
    ];
    expect(curvePath('linear', xs, ys, knots)).not.toContain('C ');
    expect(curvePath('step', xs, ys, knots).split('L ').length - 1).toBe(4);
    expect(curvePath('monotoneCubic', xs, ys, knots).split('C ').length - 1).toBe(2);
    expect(
      curveSlopes([
        [0, 0],
        [1, 1],
        [2, 0],
      ]),
    ).toEqual([1, 0, -1]);
  });
});
