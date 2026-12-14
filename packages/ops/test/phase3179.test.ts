import { describe, expect, it } from 'vitest';

import { apply, decodeNode, decodeOp, encodeNode } from '../src/index.js';

describe('Phase 3179 (D80) — Embed src/srcDoc XOR and Box themeScope wire codecs & apply', () => {
  it('decodes and round-trips inline-doc Embed without src', () => {
    const wire = '{"id":"e1","kind":{"$type":"Embed","srcDoc":"<p>Hello</p>","title":"Preview"}}';
    const decoded = decodeNode(wire);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.kind.kind).toBe('Display');
    if (decoded.value.kind.kind === 'Display' && decoded.value.kind.display.kind === 'Embed') {
      expect(decoded.value.kind.display.spec.src).toBeUndefined();
      expect(decoded.value.kind.display.spec.srcDoc).toBe('<p>Hello</p>');
    }
    const reencoded = encodeNode(decoded.value);
    expect(reencoded).toContain('"srcDoc":"<p>Hello</p>"');
    expect(reencoded).not.toContain('"src"');
  });

  it('refuses Embed carrying both src and srcDoc with WRONG_TYPE at $.kind.srcDoc', () => {
    const r = decodeNode(
      '{"id":"e-both","kind":{"$type":"Embed","src":"https://example.com","srcDoc":"<p>x</p>","title":"Both"}}',
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('WRONG_TYPE');
      expect(r.error.path).toBe('$.kind.srcDoc');
    }
  });

  it('refuses Embed carrying neither src nor srcDoc with MISSING_FIELD at $.kind.src', () => {
    const r = decodeNode('{"id":"e-none","kind":{"$type":"Embed","title":"Neither"}}');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('MISSING_FIELD');
      expect(r.error.path).toBe('$.kind.src');
    }
  });

  it('enforces MaxStringLength on Embed.srcDoc', () => {
    const tooLong = 'a'.repeat(1_048_577);
    const r = decodeNode(
      JSON.stringify({ id: 'e-long', kind: { $type: 'Embed', srcDoc: tooLong, title: 'Long' } }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('LIMIT_EXCEEDED');
    }
  });

  it('decodes, round-trips, and validates Box.themeScope keys and values', () => {
    const r = decodeNode(
      '{"id":"b1","kind":{"$type":"Box","children":[],"layout":{"$type":"Auto"},"themeScope":{"--fuaran-accent":"#1d4ed8","--fuaran-surface-region":"#f8fafc"}}}',
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      const encoded = encodeNode(r.value);
      expect(encoded).toContain('"--fuaran-accent":"#1d4ed8"');
      expect(encoded).toContain('"--fuaran-surface-region":"#f8fafc"');
    }

    const badKey = decodeNode(
      '{"id":"b-badk","kind":{"$type":"Box","children":[],"layout":{"$type":"Auto"},"themeScope":{"--evil":"red"}}}',
    );
    expect(badKey.ok).toBe(false);
    if (!badKey.ok) {
      expect(badKey.error.code).toBe('WRONG_TYPE');
      expect(badKey.error.path).toBe('$.kind.themeScope.--evil');
    }

    const badVal = decodeNode(
      '{"id":"b-badv","kind":{"$type":"Box","children":[],"layout":{"$type":"Auto"},"themeScope":{"--fuaran-accent":"red;background:url(https://evil.example)"}}}',
    );
    expect(badVal.ok).toBe(false);
    if (!badVal.ok) {
      expect(badVal.error.code).toBe('WRONG_TYPE');
      expect(badVal.error.path).toBe('$.kind.themeScope.--fuaran-accent');
    }
  });

  it('UpdateProp toggles Embed Src <-> SrcDoc cleanly and updates Box.ThemeScope', () => {
    const embedSrc = decodeNode(
      '{"id":"e","kind":{"$type":"Embed","src":"https://example.com","title":"Frame"}}',
    );
    expect(embedSrc.ok).toBe(true);
    if (!embedSrc.ok) return;

    const toDoc = decodeOp(
      '{"$type":"UpdateProp","target":"e","path":"SrcDoc","value":"<p>hi</p>"}',
    );
    expect(toDoc.ok).toBe(true);
    if (!toDoc.ok) return;
    const afterDoc = apply(embedSrc.value, toDoc.value);
    expect(afterDoc.ok).toBe(true);
    if (!afterDoc.ok) return;
    expect(encodeNode(afterDoc.value.newTree)).toContain('"srcDoc":"<p>hi</p>"');
    expect(encodeNode(afterDoc.value.newTree)).not.toContain('"src"');

    const backToSrc = decodeOp(
      '{"$type":"UpdateProp","target":"e","path":"Src","value":"https://example.org"}',
    );
    expect(backToSrc.ok).toBe(true);
    if (!backToSrc.ok) return;
    const afterSrc = apply(afterDoc.value.newTree, backToSrc.value);
    expect(afterSrc.ok).toBe(true);
    if (!afterSrc.ok) return;
    expect(encodeNode(afterSrc.value.newTree)).toContain('"value":"https://example.org"');
    expect(encodeNode(afterSrc.value.newTree)).not.toContain('"srcDoc"');

    const boxNode = decodeNode(
      '{"id":"b","kind":{"$type":"Box","children":[],"layout":{"$type":"Auto"}}}',
    );
    expect(boxNode.ok).toBe(true);
    if (!boxNode.ok) return;
    const patchTheme = decodeOp(
      '{"$type":"UpdateProp","target":"b","path":"ThemeScope","value":{"--fuaran-accent":"#0f766e"}}',
    );
    expect(patchTheme.ok).toBe(true);
    if (!patchTheme.ok) return;
    const afterTheme = apply(boxNode.value, patchTheme.value);
    expect(afterTheme.ok).toBe(true);
    if (afterTheme.ok) {
      expect(encodeNode(afterTheme.value.newTree)).toContain('"--fuaran-accent":"#0f766e"');
    }
  });
});
