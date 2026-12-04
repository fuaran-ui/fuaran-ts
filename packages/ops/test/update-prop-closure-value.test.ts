// ============================================================================
//  Phase 2951 — an `UpdateProp` whose value is the closure placeholder is
//  refused at decode.
//
//  `"<closure>"` is the sentinel a host writes in place of a function value
//  (WIRE_FORMAT §4). An `UpdateProp` value is a structured JSON position
//  (rule 12), not a closure slot, so the sentinel there is no value any host can
//  apply: the reference host, Go and Python refuse it at decode (`WRONG_TYPE` at
//  `$.value`), and this host now does too, rather than decoding it and refusing
//  only at apply. Only the TOP-LEVEL value is gated: the string nested inside a
//  structured value is user data. Pinned cross-host by the corpus vector
//  `reject/reject-2951-updateprop-closure-value.json`.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { decodeOp } from '../src/index.js';

describe('an UpdateProp value that is the closure placeholder (Phase 2951)', () => {
  it('is refused at decode: WRONG_TYPE at $.value', () => {
    const r = decodeOp('{"$type":"UpdateProp","path":"Text","target":"m","value":"<closure>"}');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('WRONG_TYPE');
      expect(r.error.path).toBe('$.value');
    }
  });

  it('is refused inside a Batch, at that op`s value', () => {
    const r = decodeOp(
      '{"$type":"Batch","ops":[{"$type":"UpdateProp","path":"Text","target":"m","value":"<closure>"}]}',
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('WRONG_TYPE');
      expect(r.error.path).toBe('$.ops[0].value');
    }
  });

  it('still decodes the string nested inside a structured value (user data)', () => {
    const r = decodeOp(
      '{"$type":"UpdateProp","path":"Text","target":"m","value":{"note":"<closure>"}}',
    );
    expect(r.ok).toBe(true);
  });
});
