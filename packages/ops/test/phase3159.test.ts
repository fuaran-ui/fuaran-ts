import { describe, expect, it } from 'vitest';

import { apply, decodeNode, decodeOp, encodeNode } from '../src/index.js';

describe('Phase 3159 (D78) — strict BoxRole UpdateProp and §16 legacy Box lowering', () => {
  it('refuses unknown BoxRole at node decode with the 7 canonical landmark roles', () => {
    const r = decodeNode(
      '{"id":"b","kind":{"$type":"Box","children":[],"layout":{"$type":"Auto"},"role":"Banner"}}',
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('UNKNOWN_DU_CASE');
      expect(r.error.path).toBe('$.kind.role');
    }
  });

  it('UpdateProp Box.Role refuses legacy Card/Dashboard/Separator values with KindMismatch', () => {
    const base = decodeNode(
      '{"id":"b","kind":{"$type":"Box","children":[],"layout":{"$type":"Auto"}}}',
    );
    expect(base.ok).toBe(true);
    if (!base.ok) return;

    for (const legacy of ['Card', 'Dashboard', 'Separator']) {
      const op = decodeOp(
        JSON.stringify({ $type: 'UpdateProp', target: 'b', path: 'Role', value: legacy }),
      );
      expect(op.ok).toBe(true);
      if (!op.ok) continue;
      const applied = apply(base.value, op.value);
      expect(applied.ok).toBe(false);
      if (!applied.ok) expect(applied.error.code).toBe('KindMismatch');
    }

    const validOp = decodeOp(
      '{"$type":"UpdateProp","target":"b","path":"Role","value":"Navigation"}',
    );
    expect(validOp.ok).toBe(true);
    if (!validOp.ok) return;
    const okRes = apply(base.value, validOp.value);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(encodeNode(okRes.value.newTree)).toContain('"role":"Navigation"');
    }
  });

  it('refuses non-empty children on legacy BoxRole.Separator with WRONG_TYPE at $.kind.children', () => {
    const r = decodeNode(
      '{"id":"s","kind":{"$type":"Box","children":[{"id":"c","kind":{"$type":"Text","text":"x"}}],"layout":{"$type":"Flex","direction":"Vertical"},"role":"Separator"}}',
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('WRONG_TYPE');
      expect(r.error.path).toBe('$.kind.children');
    }
  });

  it('lowers Card preserving explicit surface/appearance when provided', () => {
    const r = decodeNode(
      '{"id":"c","kind":{"$type":"Box","children":[],"layout":{"$type":"Flex","direction":"Vertical"},"role":"Card"},"style":{"appearance":"Solid","surface":"Chrome"}}',
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.style.surface).toBe('Chrome');
      expect(r.value.style.appearance).toBe('Solid');
    }
  });
});
