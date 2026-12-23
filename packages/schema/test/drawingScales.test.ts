import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { DrawingScale, DrawingScaleKind, ScaleBounds } from '../src/index.js';
import {
  scaleForward,
  scaleIsInvertible,
  scaleLimits,
  scaleNudge,
  scaleOfHeld,
  scaleToHeld,
  scaleValueAt,
} from '../src/index.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

// The arithmetic of a handle on a scale (Phase 3129, D94, WIRE_FORMAT §3.6.41):
// `chart-lowering/handle-scales/scales.json` gives, for each scale, places with what is then
// held, and what an arrow makes of a held value.

type Held = number | string;
interface Vector {
  readonly name: string;
  readonly bounds: ScaleBounds;
  readonly limits: ScaleBounds;
  readonly step?: number;
  readonly scale: Omit<DrawingScale, 'kind'> & {
    readonly kind: { $type: string; linearThreshold?: number; zoned?: boolean };
  };
  readonly places: readonly (readonly [number, Held])[];
  readonly nudges: readonly (readonly [Held, boolean, number, Held])[];
}

const PATH = join(wireCorpusRoot(), 'chart-lowering', 'handle-scales', 'scales.json');
const VECTORS: readonly Vector[] = existsSync(PATH)
  ? (JSON.parse(readFileSync(PATH, 'utf8')) as Vector[])
  : [];

const scaleOf = ({ scale: { kind, ...ends } }: Vector): DrawingScale => {
  const { $type, ...rest } = kind;
  return {
    ...ends,
    kind: {
      kind: $type,
      ...rest,
      ...($type === 'Instant' ? { zoned: rest.zoned ?? false } : {}),
    } as DrawingScaleKind,
  };
};

describe.skipIf(VECTORS.length === 0)('drawing scales (Phase 3129)', () => {
  it('has a scale of each kind', () => {
    expect(new Set(VECTORS.map((v) => v.scale.kind.$type)).size).toBe(5);
  });

  it.each(VECTORS.map((v) => [v.name, v] as const))('%s', (_name, v) => {
    const scale = scaleOf(v);
    const held = (value: number): Held => scaleToHeld(scale.kind, value);
    expect(scaleIsInvertible(scale)).toBe(true);
    expect(scaleLimits(scale, v.bounds, v.step)).toEqual(v.limits);
    expect(v.places.map(([p]) => [p, held(scaleValueAt(scale, v.bounds, v.step, p))])).toEqual(
      v.places,
    );
    expect(
      v.nudges.map(([from, up, size]) => [
        from,
        up,
        size,
        held(scaleNudge(scale, v.bounds, v.step, scaleOfHeld(scale.kind, from)!, up, size)),
      ]),
    ).toEqual(v.nudges);
  });

  it('puts every value it gives back where it came from', () => {
    for (const v of VECTORS) {
      const scale = scaleOf(v);
      for (let k = 0; k <= 200; k += 1) {
        const place = scale.placeFrom + ((scale.placeTo - scale.placeFrom) * k) / 200;
        const value = scaleValueAt(scale, v.bounds, v.step, place);
        const again = scaleValueAt(scale, v.bounds, v.step, scaleForward(scale, value));
        expect(again, `${v.name} at ${place}`).toBe(value);
      }
    }
  });

  it('knows a scale no value can be read back from', () => {
    const linear = scaleOf(VECTORS.find((v) => v.name === 'linear')!);
    expect(scaleIsInvertible({ ...linear, placeTo: linear.placeFrom })).toBe(false);
    expect(scaleIsInvertible({ ...linear, valueTo: linear.valueFrom })).toBe(false);
    expect(scaleIsInvertible({ ...linear, kind: { kind: 'Log10' } })).toBe(false);
    expect(scaleIsInvertible({ ...linear, kind: { kind: 'SymLog', linearThreshold: 0 } })).toBe(
      false,
    );
  });

  it('rests on what an axis cannot place', () => {
    const linear: DrawingScaleKind = { kind: 'Linear' };
    for (const held of [undefined, null, '25', true, Number.NaN, {}])
      expect(scaleOfHeld(linear, held)).toBeUndefined();
    expect(scaleOfHeld({ kind: 'Log10' }, 0)).toBeUndefined();
    expect(scaleOfHeld({ kind: 'Day' }, 20000)).toBeUndefined();
    expect(scaleOfHeld({ kind: 'Day' }, '2026-02-30')).toBeUndefined();
  });
});
