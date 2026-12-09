// ============================================================================
//  @fuaran-ui/ops — Phase 3076 `DrawingSpec.manipulation` codec & reject parity.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { decodeNode, encodeNode } from '../src/index.js';
import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const corpusRoot = wireCorpusRoot();

const readFixture = (rel: string): string => readFileSync(join(corpusRoot, rel), 'utf8').trim();

describe('DrawingSpec.manipulation codec & reject parity (Phase 3076)', () => {
  it('round-trips drawing-manipulation.json and drawing-manipulation-minimal.json byte-identically', () => {
    for (const rel of [
      'nodes/drawing-manipulation.json',
      'nodes/drawing-manipulation-minimal.json',
    ]) {
      const wire = readFixture(rel);
      const decoded = decodeNode(wire);
      expect(decoded.ok, `${rel}: ${decoded.ok ? '' : decoded.error.message}`).toBe(true);
      if (!decoded.ok) continue;
      expect(encodeNode(decoded.value)).toBe(wire);
    }
  });

  it('keeps all 5 existing drawing-*.json fixtures byte-identical with manipulation omitted', () => {
    for (const file of [
      'nodes/drawing-1.json',
      'nodes/drawing-empty.json',
      'nodes/drawing-nonfinite-sentinels.json',
      'nodes/drawing-rotated-labels.json',
      'nodes/drawing-tipped-shapes.json',
    ]) {
      const wire = readFixture(file);
      const decoded = decodeNode(wire);
      expect(decoded.ok, `${file} failed decode`).toBe(true);
      if (!decoded.ok) continue;
      expect(decoded.value.kind.kind).toBe('Display');
      if (decoded.value.kind.kind === 'Display' && decoded.value.kind.display.kind === 'Drawing') {
        expect(decoded.value.kind.display.spec.manipulation).toBeUndefined();
      }
      const reencoded = encodeNode(decoded.value);
      expect(reencoded).toBe(wire);
      expect(reencoded).not.toContain('"manipulation"');
    }
  });

  it('omits unset axis fields and reset: false on minimal manipulation', () => {
    const wire = readFixture('nodes/drawing-manipulation-minimal.json');
    const decoded = decodeNode(wire);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const reencoded = encodeNode(decoded.value);
    expect(reencoded).not.toContain('"reset"');
    expect(reencoded).not.toContain('"initial"');
    expect(reencoded).not.toContain('"min"');
    expect(reencoded).not.toContain('"max"');
    expect(reencoded).not.toContain('"sensitivity"');
    expect(reencoded).not.toContain('"step"');
    expect(reencoded).not.toContain('"panX"');
    expect(reencoded).not.toContain('"panY"');
    expect(reencoded).not.toContain('"zoom"');
  });

  const rejectCases: readonly (readonly [string, string])[] = [
    ['reject/reject-3076-drawing-manipulation-empty.json', '$.kind.manipulation'],
    [
      'reject/reject-3076-drawing-manipulation-empty-state-key.json',
      '$.kind.manipulation.x.stateKey',
    ],
    [
      'reject/reject-3076-drawing-manipulation-host-state-key.json',
      '$.kind.manipulation.x.stateKey',
    ],
    ['reject/reject-3076-drawing-manipulation-nonfinite-min.json', '$.kind.manipulation.x.min'],
    ['reject/reject-3076-drawing-manipulation-inverted-bounds.json', '$.kind.manipulation.x'],
    [
      'reject/reject-3076-drawing-manipulation-initial-out-of-bounds.json',
      '$.kind.manipulation.x.initial',
    ],
    [
      'reject/reject-3076-drawing-manipulation-zoom-nonpositive-min.json',
      '$.kind.manipulation.zoom.min',
    ],
    [
      'reject/reject-3076-drawing-manipulation-zoom-effective-inverted.json',
      '$.kind.manipulation.zoom',
    ],
    [
      'reject/reject-3076-drawing-manipulation-zero-sensitivity.json',
      '$.kind.manipulation.x.sensitivity',
    ],
    ['reject/reject-3076-drawing-manipulation-nonpositive-step.json', '$.kind.manipulation.x.step'],
    [
      'reject/reject-3076-drawing-manipulation-duplicate-state-key.json',
      '$.kind.manipulation.y.stateKey',
    ],
  ];

  it.each(rejectCases)('rejects %s as WRONG_TYPE at %s', (rel, expectedPath) => {
    const wire = readFixture(rel);
    const decoded = decodeNode(wire);
    expect(decoded.ok).toBe(false);
    if (decoded.ok) return;
    expect(decoded.error.code).toBe('WRONG_TYPE');
    expect(decoded.error.path).toBe(expectedPath);
  });
});
