// ============================================================================
//  @fuaran-ui/ui — Phase 3077 `DrawingSpec.handles` pre-emit validation
//  (FUARAN190–FUARAN198) and smart-constructor coverage.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { MAX_DRAWING_HANDLES, defaults } from '@fuaran-ui/schema';

import { fuaran, fuaranCodeOf, preEmitValidate } from '../src/index.js';

const vb = { minX: 0, minY: 0, width: 100, height: 64 };

const codesOf = (tree: ReturnType<typeof fuaran.drawing>): string[] => {
  const r = preEmitValidate(tree);
  return r.ok ? [] : r.error.map((d) => fuaranCodeOf(d));
};

describe('DrawingSpec.handles preEmitValidate (FUARAN190–FUARAN198)', () => {
  it('accepts valid 2D, 1D, bound-label, and combined manipulation+handles declarations', () => {
    const tree = fuaran.withHandles(
      [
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
          { xStateKey: 'pt.b.x' },
        ),
      ],
      fuaran.withManipulation(
        {
          ...defaults.drawingManipulation,
          x: fuaran.drawingAxis('canvas.x'),
          reset: true,
        },
        fuaran.drawing({ id: 'd-ok', viewBox: vb }),
      ),
    );
    expect(codesOf(tree)).toEqual([]);
  });

  it('raises FUARAN190 when handles exceed MAX_DRAWING_HANDLES (64)', () => {
    const handles = Array.from({ length: MAX_DRAWING_HANDLES + 1 }, (_, i) =>
      fuaran.drawingHandle(`h${i}`, `Handle ${i}`, { xStateKey: `h.${i}.x` }),
    );
    const tree = fuaran.drawing({ id: 'd-190', viewBox: vb, handles });
    expect(codesOf(tree)).toContain('FUARAN190');
  });

  it('raises FUARAN191 on empty/whitespace or duplicate handle id', () => {
    const blankId = fuaran.drawing({
      id: 'd-191-blank',
      viewBox: vb,
      handles: [fuaran.drawingHandle('   ', 'Point A', { xStateKey: 'pt.a.x' })],
    });
    expect(codesOf(blankId)).toContain('FUARAN191');

    const dupId = fuaran.drawing({
      id: 'd-191-dup',
      viewBox: vb,
      handles: [
        fuaran.drawingHandle('pA', 'Point A', { xStateKey: 'pt.a.x' }),
        fuaran.drawingHandle('pA', 'Point B', { xStateKey: 'pt.b.x' }),
      ],
    });
    expect(codesOf(dupId)).toContain('FUARAN191');
  });

  it('raises FUARAN192 on empty or whitespace literal handle label', () => {
    const emptyLabel = fuaran.drawing({
      id: 'd-192',
      viewBox: vb,
      handles: [fuaran.drawingHandle('pA', '   ', { xStateKey: 'pt.a.x' })],
    });
    expect(codesOf(emptyLabel)).toContain('FUARAN192');
  });

  it('raises FUARAN193 when neither xStateKey nor yStateKey is provided', () => {
    const unbound = fuaran.drawing({
      id: 'd-193',
      viewBox: vb,
      handles: [fuaran.drawingHandle('pA', 'Point A', { x: 10, y: 20 })],
    });
    expect(codesOf(unbound)).toContain('FUARAN193');
  });

  it('raises FUARAN194 on blank or host.-prefixed handle stateKey', () => {
    const blankKey = fuaran.drawing({
      id: 'd-194-blank',
      viewBox: vb,
      handles: [fuaran.drawingHandle('pA', 'Point A', { xStateKey: '  ' })],
    });
    expect(codesOf(blankKey)).toContain('FUARAN194');

    const hostKey = fuaran.drawing({
      id: 'd-194-host',
      viewBox: vb,
      handles: [fuaran.drawingHandle('pA', 'Point A', { yStateKey: 'host.secret' })],
    });
    expect(codesOf(hostKey)).toContain('FUARAN194');
  });

  it('raises FUARAN195 on non-finite coord/bounds, inverted bounds, or coord outside bounds', () => {
    const nanX = fuaran.drawing({
      id: 'd-195-nan',
      viewBox: vb,
      handles: [fuaran.drawingHandle('pA', 'Point A', { x: Number.NaN, xStateKey: 'pt.a.x' })],
    });
    expect(codesOf(nanX)).toContain('FUARAN195');

    const inverted = fuaran.drawing({
      id: 'd-195-inv',
      viewBox: vb,
      handles: [fuaran.drawingHandle('pA', 'Point A', { xBounds: [20, 10], xStateKey: 'pt.a.x' })],
    });
    expect(codesOf(inverted)).toContain('FUARAN195');

    const oob = fuaran.drawing({
      id: 'd-195-oob',
      viewBox: vb,
      handles: [
        fuaran.drawingHandle('pA', 'Point A', {
          y: 99,
          yBounds: [0, 50],
          yStateKey: 'pt.a.y',
        }),
      ],
    });
    expect(codesOf(oob)).toContain('FUARAN195');
  });

  it('raises FUARAN196 on non-finite or non-positive step or hitRadius', () => {
    const tree = fuaran.drawing({
      id: 'd-196',
      viewBox: vb,
      handles: [
        fuaran.drawingHandle('pA', 'Point A', {
          xStateKey: 'pt.a.x',
          step: 0,
          hitRadius: -2,
        }),
      ],
    });
    const r = preEmitValidate(tree);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const f196 = r.error.filter((d) => fuaranCodeOf(d) === 'FUARAN196');
      expect(f196.length).toBe(2);
    }
  });

  it('raises FUARAN197 on same-handle, cross-handle, and cross-slot stateKey collisions', () => {
    const sameHandle = fuaran.drawing({
      id: 'd-197-same',
      viewBox: vb,
      handles: [
        fuaran.drawingHandle('pA', 'Point A', {
          xStateKey: 'pt.shared',
          yStateKey: 'pt.shared',
        }),
      ],
    });
    expect(codesOf(sameHandle)).toContain('FUARAN197');

    const crossHandle = fuaran.drawing({
      id: 'd-197-cross-handle',
      viewBox: vb,
      handles: [
        fuaran.drawingHandle('pA', 'Point A', { xStateKey: 'pt.shared' }),
        fuaran.drawingHandle('pB', 'Point B', { xStateKey: 'pt.shared' }),
      ],
    });
    expect(codesOf(crossHandle)).toContain('FUARAN197');

    const crossSlot = fuaran.drawing({
      id: 'd-197-cross-slot',
      viewBox: vb,
      manipulation: { reset: false, x: fuaran.drawingAxis('canvas.x') },
      handles: [fuaran.drawingHandle('pA', 'Point A', { xStateKey: 'canvas.x' })],
    });
    expect(codesOf(crossSlot)).toContain('FUARAN197');
  });

  it('raises FUARAN198 when viewBox is degenerate alongside non-empty handles', () => {
    const zeroW = fuaran.drawing({
      id: 'd-198-w',
      viewBox: { minX: 0, minY: 0, width: 0, height: 64 },
      handles: [fuaran.drawingHandle('pA', 'Point A', { xStateKey: 'pt.a.x' })],
    });
    expect(codesOf(zeroW)).toContain('FUARAN198');

    const nanH = fuaran.drawing({
      id: 'd-198-nan',
      viewBox: { minX: 0, minY: 0, width: 100, height: Number.NaN },
      handles: [fuaran.drawingHandle('pA', 'Point A', { xStateKey: 'pt.a.x' })],
    });
    expect(codesOf(nanH)).toContain('FUARAN198');
  });
});
