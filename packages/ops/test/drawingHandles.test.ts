// ============================================================================
//  @fuaran-ui/ops — Phase 3077 `DrawingSpec.handles` codec & reject parity.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { decodeNode, encodeNode } from '../src/index.js';
import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const corpusRoot = wireCorpusRoot();

const readFixture = (rel: string): string => readFileSync(join(corpusRoot, rel), 'utf8').trim();

describe('DrawingSpec.handles codec & reject parity (Phase 3077)', () => {
  it('round-trips all 3 Phase 3077 valid drawing handle fixtures byte-identically', () => {
    for (const rel of [
      'nodes/drawing-handles.json',
      'nodes/drawing-handles-1d.json',
      'nodes/drawing-manipulation-and-handles.json',
    ]) {
      const wire = readFixture(rel);
      const decoded = decodeNode(wire);
      expect(decoded.ok, `${rel}: ${decoded.ok ? '' : decoded.error.message}`).toBe(true);
      if (!decoded.ok) continue;
      expect(encodeNode(decoded.value)).toBe(wire);
    }
  });

  it('keeps all 7 pre-existing drawing-*.json fixtures byte-identical with handles omitted', () => {
    for (const file of [
      'nodes/drawing-1.json',
      'nodes/drawing-empty.json',
      'nodes/drawing-manipulation.json',
      'nodes/drawing-manipulation-minimal.json',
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
        expect(decoded.value.kind.display.spec.handles).toEqual([]);
      }
      const reencoded = encodeNode(decoded.value);
      expect(reencoded).toBe(wire);
      expect(reencoded).not.toContain('"handles"');
    }
  });

  const rejectCases: readonly (readonly [string, string])[] = [
    ['reject/reject-3077-drawing-handles-empty-id.json', '$.kind.handles[0].id'],
    ['reject/reject-3077-drawing-handles-duplicate-id.json', '$.kind.handles[1].id'],
    ['reject/reject-3077-drawing-handles-no-bound-axis.json', '$.kind.handles[0]'],
    ['reject/reject-3077-drawing-handles-empty-state-key.json', '$.kind.handles[0].xStateKey'],
    ['reject/reject-3077-drawing-handles-host-state-key.json', '$.kind.handles[0].xStateKey'],
    ['reject/reject-3077-drawing-handles-nonfinite-x.json', '$.kind.handles[0].x'],
    ['reject/reject-3077-drawing-handles-inverted-bounds.json', '$.kind.handles[0].xBounds'],
    ['reject/reject-3077-drawing-handles-coord-out-of-bounds.json', '$.kind.handles[0].x'],
    ['reject/reject-3077-drawing-handles-nonpositive-step.json', '$.kind.handles[0].step'],
    [
      'reject/reject-3077-drawing-handles-nonpositive-hit-radius.json',
      '$.kind.handles[0].hitRadius',
    ],
    ['reject/reject-3077-drawing-handles-too-many.json', '$.kind.handles'],
    ['reject/reject-3077-drawing-handles-same-axis-state-key.json', '$.kind.handles[0].yStateKey'],
    ['reject/reject-3077-drawing-handles-duplicate-state-key.json', '$.kind.handles[1].xStateKey'],
    ['reject/reject-3077-drawing-handles-cross-slot-state-key.json', '$.kind.handles[0].xStateKey'],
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
