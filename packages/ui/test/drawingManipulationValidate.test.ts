// ============================================================================
//  @fuaran-ui/ui — Phase 3076 `DrawingSpec.manipulation` pre-emit validation
//  (FUARAN184–FUARAN189) and smart-constructor coverage.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { defaults } from '@fuaran-ui/schema';

import { fuaran, fuaranCodeOf, preEmitValidate } from '../src/index.js';

const vb = { minX: 0, minY: 0, width: 100, height: 100 };

const codesOf = (tree: ReturnType<typeof fuaran.drawing>): string[] => {
  const r = preEmitValidate(tree);
  return r.ok ? [] : r.error.map((d) => fuaranCodeOf(d));
};

describe('DrawingSpec.manipulation preEmitValidate (FUARAN184–FUARAN189)', () => {
  it('accepts a valid manipulation declaration with zero defects', () => {
    const tree = fuaran.withManipulation(
      {
        ...defaults.drawingManipulation,
        x: fuaran.drawingAxis('canvas.x', { initial: 0, sensitivity: 0.5, step: 1 }),
        y: fuaran.drawingAxis('canvas.y', {
          initial: 2,
          min: -10,
          max: 10,
          sensitivity: -0.5,
          step: 2,
        }),
        panX: fuaran.drawingAxis('canvas.panX', { min: -50, max: 50 }),
        panY: fuaran.drawingAxis('canvas.panY', { min: -50, max: 50 }),
        zoom: fuaran.drawingAxis('canvas.zoom', { initial: 1, min: 0.25, max: 4 }),
        reset: true,
      },
      fuaran.drawing({ id: 'd-ok', viewBox: vb }),
    );
    expect(codesOf(tree)).toEqual([]);
  });

  it('raises FUARAN184 when manipulation declares no channels (even if reset=true)', () => {
    const tree = fuaran.drawing({
      id: 'd-184',
      viewBox: vb,
      manipulation: { reset: true },
    });
    expect(codesOf(tree)).toContain('FUARAN184');
  });

  it('raises FUARAN185 on empty/whitespace or host.-prefixed stateKey', () => {
    const blank = fuaran.drawing({
      id: 'd-185-blank',
      viewBox: vb,
      manipulation: { reset: false, x: fuaran.drawingAxis('   ') },
    });
    expect(codesOf(blank)).toContain('FUARAN185');

    const reserved = fuaran.drawing({
      id: 'd-185-host',
      viewBox: vb,
      manipulation: { reset: false, x: fuaran.drawingAxis('host.secret') },
    });
    expect(codesOf(reserved)).toContain('FUARAN185');
  });

  it('raises FUARAN186 on non-finite, inverted, out-of-bounds initial, or non-positive zoom bounds', () => {
    const inverted = fuaran.drawing({
      id: 'd-186-inv',
      viewBox: vb,
      manipulation: { reset: false, x: fuaran.drawingAxis('c.x', { min: 10, max: -10 }) },
    });
    expect(codesOf(inverted)).toContain('FUARAN186');

    const oobInit = fuaran.drawing({
      id: 'd-186-init',
      viewBox: vb,
      manipulation: {
        reset: false,
        x: fuaran.drawingAxis('c.x', { min: -5, max: 5, initial: 10 }),
      },
    });
    expect(codesOf(oobInit)).toContain('FUARAN186');

    const badZoomMin = fuaran.drawing({
      id: 'd-186-zoom-min',
      viewBox: vb,
      manipulation: { reset: false, zoom: fuaran.drawingAxis('c.z', { min: 0 }) },
    });
    expect(codesOf(badZoomMin)).toContain('FUARAN186');

    const badZoomEff = fuaran.drawing({
      id: 'd-186-zoom-eff',
      viewBox: vb,
      manipulation: { reset: false, zoom: fuaran.drawingAxis('c.z', { max: 0.1 }) },
    });
    expect(codesOf(badZoomEff)).toContain('FUARAN186');

    const nonFiniteMin = fuaran.drawing({
      id: 'd-186-nan',
      viewBox: vb,
      manipulation: { reset: false, x: fuaran.drawingAxis('c.x', { min: Number.NaN }) },
    });
    expect(codesOf(nonFiniteMin)).toContain('FUARAN186');
  });

  it('raises FUARAN187 on zero/non-finite sensitivity or non-positive/non-finite step', () => {
    const tree = fuaran.drawing({
      id: 'd-187',
      viewBox: vb,
      manipulation: {
        reset: false,
        x: fuaran.drawingAxis('c.x', { sensitivity: 0, step: -1 }),
      },
    });
    const r = preEmitValidate(tree);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const f187 = r.error.filter((d) => fuaranCodeOf(d) === 'FUARAN187');
      expect(f187.length).toBe(2);
    }
  });

  it('raises FUARAN188 on duplicate stateKey across channels', () => {
    const tree = fuaran.drawing({
      id: 'd-188',
      viewBox: vb,
      manipulation: {
        reset: false,
        x: fuaran.drawingAxis('c.dup'),
        y: fuaran.drawingAxis('c.dup'),
      },
    });
    expect(codesOf(tree)).toContain('FUARAN188');
  });

  it('raises FUARAN189 when viewBox is degenerate alongside manipulation', () => {
    const zeroW = fuaran.drawing({
      id: 'd-189-w',
      viewBox: { minX: 0, minY: 0, width: 0, height: 100 },
      manipulation: { reset: false, x: fuaran.drawingAxis('c.x') },
    });
    expect(codesOf(zeroW)).toContain('FUARAN189');

    const nanH = fuaran.drawing({
      id: 'd-189-nan',
      viewBox: { minX: 0, minY: 0, width: 100, height: Number.NaN },
      manipulation: { reset: false, x: fuaran.drawingAxis('c.x') },
    });
    expect(codesOf(nanH)).toContain('FUARAN189');
  });
});
