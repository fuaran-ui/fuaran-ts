import { type Node } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import { fuaran, fuaranCodeOf, preEmitValidate } from '../src/index.js';

const withEmbedSpec = (
  base: Node<unknown>,
  patch: Partial<
    Extract<
      Extract<Node<unknown>['kind'], { kind: 'Display' }>['display'],
      { kind: 'Embed' }
    >['spec']
  >,
): Node<unknown> => {
  if (base.kind.kind !== 'Display' || base.kind.display.kind !== 'Embed') {
    throw new Error('expected Embed');
  }
  return {
    ...base,
    kind: {
      kind: 'Display',
      display: {
        kind: 'Embed',
        spec: { ...base.kind.display.spec, ...patch },
      },
    },
  };
};

describe('Phase 3179 (D80) — embedHtml, withThemeScope, and FUARAN200–FUARAN203', () => {
  it('fuaran.embedHtml constructs an inline-doc Embed without src', () => {
    const n = fuaran.embedHtml({ id: 'e1', srcDoc: '<p>Hello</p>', title: 'Report' });
    expect(n.kind.kind).toBe('Display');
    if (n.kind.kind === 'Display' && n.kind.display.kind === 'Embed') {
      expect(n.kind.display.spec.src).toBeUndefined();
      expect(n.kind.display.spec.srcDoc).toBe('<p>Hello</p>');
    }
    expect(preEmitValidate(n).ok).toBe(true);
  });

  it('fuaran.withThemeScope scopes tokens onto a Box and preserves preEmitValidate green', () => {
    const boxed = fuaran.withThemeScope(
      { '--fuaran-accent': '#1d4ed8', '--fuaran-surface-region': '#f8fafc' },
      fuaran.card({ id: 'c1', heading: 'Scoped', children: [fuaran.markdown('m1', 'Text')] }),
    );
    expect(boxed.kind.kind).toBe('Layout');
    if (boxed.kind.kind === 'Layout' && boxed.kind.layout.kind === 'Box') {
      expect(boxed.kind.layout.spec.themeScope).toEqual({
        '--fuaran-accent': '#1d4ed8',
        '--fuaran-surface-region': '#f8fafc',
      });
    }
    expect(preEmitValidate(boxed).ok).toBe(true);
  });

  it('FUARAN200 refuses malformed Embed nodes with both or neither src/srcDoc', () => {
    const bothNode = withEmbedSpec(
      fuaran.embedHtml({ id: 'e-both', srcDoc: '<p>hi</p>', title: 'Both' }),
      { src: { kind: 'Static', value: 'https://example.com' } },
    );
    const bothRes = preEmitValidate(bothNode);
    expect(bothRes.ok).toBe(false);
    if (!bothRes.ok) expect(bothRes.error.map(fuaranCodeOf)).toContain('FUARAN200');

    const base = fuaran.embedHtml({ id: 'e-none', srcDoc: '<p>hi</p>', title: 'Neither' });
    const baseSpec =
      base.kind.kind === 'Display' && base.kind.display.kind === 'Embed'
        ? base.kind.display.spec
        : undefined;
    const neitherNode: Node<unknown> = {
      ...base,
      kind: {
        kind: 'Display',
        display: {
          kind: 'Embed',
          spec: {
            title: baseSpec!.title,
            aspectRatio: baseSpec!.aspectRatio,
            permissions: baseSpec!.permissions,
          },
        },
      },
    };
    const neitherRes = preEmitValidate(neitherNode);
    expect(neitherRes.ok).toBe(false);
    if (!neitherRes.ok) expect(neitherRes.error.map(fuaranCodeOf)).toContain('FUARAN200');
  });

  it('FUARAN201 refuses permissions on srcDoc Embed and supersedes FUARAN116', () => {
    const n = withEmbedSpec(
      fuaran.embedHtml({ id: 'e-perm', srcDoc: '<p>hi</p>', title: 'Inline' }),
      { permissions: ['AllowScripts', 'AllowSameOrigin'] },
    );
    const r = preEmitValidate(n);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const codes = r.error.map(fuaranCodeOf);
      expect(codes).toContain('FUARAN201');
      expect(codes).not.toContain('FUARAN116');
    }
  });

  it('FUARAN202 refuses unsafe active content in Embed.srcDoc', () => {
    for (const payload of [
      '<script>alert(1)</script>',
      '<div onclick="alert(1)">x</div>',
      '<a href="javascript:alert(1)">x</a>',
      '<a href="vbscript:msgbox(1)">x</a>',
    ]) {
      const n = fuaran.embedHtml({ id: 'e-unsafe', srcDoc: payload, title: 'Unsafe' });
      const r = preEmitValidate(n);
      expect(r.ok, payload).toBe(false);
      if (!r.ok) expect(r.error.map(fuaranCodeOf), payload).toContain('FUARAN202');
    }
  });

  it('FUARAN203 refuses invalid keys and unsafe CSS values in Box.themeScope', () => {
    const badKeyBox = fuaran.withThemeScope(
      { '--other-accent': '#111111' },
      fuaran.box({ id: 'b1', layout: { kind: 'Auto' }, children: [] }),
    );
    const badKeyRes = preEmitValidate(badKeyBox);
    expect(badKeyRes.ok).toBe(false);
    if (!badKeyRes.ok) expect(badKeyRes.error.map(fuaranCodeOf)).toContain('FUARAN203');

    const badValBox = fuaran.withThemeScope(
      { '--fuaran-accent': '#111;background:url(https://evil.example)' },
      fuaran.box({ id: 'b2', layout: { kind: 'Auto' }, children: [] }),
    );
    const badValRes = preEmitValidate(badValBox);
    expect(badValRes.ok).toBe(false);
    if (!badValRes.ok) expect(badValRes.error.map(fuaranCodeOf)).toContain('FUARAN203');
  });
});
