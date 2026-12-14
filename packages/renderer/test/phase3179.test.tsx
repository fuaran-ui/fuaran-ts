import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { type BoxSpec, type Node } from '@fuaran-ui/schema';
import { decodeNode } from '@fuaran-ui/ops';
import { fuaran } from '@fuaran-ui/ui';

import { FuaranRenderer, defaultTheme, permissiveEgress, scopeBoxTheme } from '../src/index.js';

const withFlexGap = (gap: number, n: Node<unknown>): Node<unknown> => {
  if (n.kind.kind !== 'Layout' || n.kind.layout.kind !== 'Box') throw new Error('expected Box');
  const spec: BoxSpec<unknown> = {
    ...n.kind.layout.spec,
    layout: { kind: 'Flex', direction: 'Vertical', wrap: false, gap },
  };
  return { ...n, kind: { kind: 'Layout', layout: { kind: 'Box', spec } } };
};

const renderMarkup = (tree: Node<unknown>): string =>
  renderToStaticMarkup(<FuaranRenderer tree={tree} egressPolicy={permissiveEgress} />);

describe('Phase 3179 (D80) client renderer — inline srcDoc Embed and scoped Box.themeScope', () => {
  it('renders Embed.srcDoc strictly with sandbox="" and no src or allow attributes', () => {
    const html = renderMarkup(
      fuaran.embedHtml({ id: 'e1', srcDoc: '<p>Hello &mdash; World</p>', title: 'Doc' }),
    );
    expect(html).toContain('<iframe');
    expect(html).toContain('sandbox=""');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('referrerPolicy="strict-origin-when-cross-origin"');
    expect(html).toContain('srcDoc="');
    expect(html).not.toMatch(/\ssrc="/);
    expect(html).not.toMatch(/\sallow="/);
  });

  it('defence-in-depth scrubs srcDoc and ignores permissions populated pre-render', () => {
    const base = fuaran.embedHtml({
      id: 'e2',
      srcDoc: '<p onclick="alert(1)">Ok</p><script>evil()</script>',
      title: 'Scrubbed',
    });
    if (base.kind.kind !== 'Display' || base.kind.display.kind !== 'Embed') {
      throw new Error('expected Embed');
    }
    const raw: Node<unknown> = {
      ...base,
      kind: {
        kind: 'Display',
        display: {
          kind: 'Embed',
          spec: {
            ...base.kind.display.spec,
            permissions: ['AllowScripts', 'AllowSameOrigin', 'AllowForms', 'AllowFullscreen'],
          },
        },
      },
    };
    const html = renderMarkup(raw);
    expect(html).toContain('sandbox=""');
    expect(html).not.toContain('allow-scripts');
    expect(html).not.toContain('allow-same-origin');
    expect(html).not.toContain('allow="fullscreen"');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onclick');
    expect(html).toContain('Ok');
  });

  it('emits sorted --fuaran-* declarations on unheaded Box and outer element on headed Box', () => {
    const unheaded = fuaran.withThemeScope(
      { '--fuaran-b': '2px', '--fuaran-a': '#114488' },
      withFlexGap(
        12,
        fuaran.stack({
          id: 'b-unheaded',
          children: [fuaran.markdown('m1', 'Inside')],
        }),
      ),
    );
    const unheadedHtml = renderMarkup(unheaded);
    expect(unheadedHtml).toContain('--fuaran-a:#114488;--fuaran-b:2px;gap:12px');

    const headed = fuaran.dashboard({
      id: 'root',
      children: [
        fuaran.withThemeScope(
          { '--fuaran-accent': '#1d4ed8' },
          fuaran.card({
            id: 'card-1',
            heading: 'Header',
            children: [fuaran.markdown('m2', 'Body')],
          }),
        ),
        fuaran.markdown('sibling', 'Sibling'),
      ],
    });
    const headedHtml = renderMarkup(headed);
    const sectionIdx = headedHtml.indexOf('<section class="fuaran-box-section"');
    const headingIdx = headedHtml.indexOf('fuaran-card-heading');
    const siblingIdx = headedHtml.indexOf('data-fuaran-node-id="sibling"');
    const tokenIdx = headedHtml.indexOf('--fuaran-accent:#1d4ed8');
    expect(sectionIdx).toBeGreaterThan(-1);
    expect(tokenIdx).toBeGreaterThan(sectionIdx);
    expect(tokenIdx).toBeLessThan(headingIdx);
    expect(headedHtml.slice(siblingIdx)).not.toContain('--fuaran-accent');
  });

  it('scopeBoxTheme maps theme overrides onto a Box wrapper cleanly', () => {
    const scoped = scopeBoxTheme(
      { ...defaultTheme, radius: { ...defaultTheme.radius, md: '14px' } },
      fuaran.stack({ id: 's', children: [fuaran.markdown('m', 'Hi')] }),
    );
    const html = renderMarkup(scoped);
    expect(html).toContain('--fuaran-radius-md:14px');
  });

  it('flags data-fuaran-css-refused="themeScope" when an unsafe themeScope reaches the renderer', () => {
    const nodeRes = decodeNode(
      '{"id":"safe","kind":{"$type":"Box","children":[],"layout":{"$type":"Auto"}}}',
    );
    expect(nodeRes.ok).toBe(true);
    if (!nodeRes.ok) return;
    const tampered: Node<unknown> = {
      ...nodeRes.value,
      kind: {
        kind: 'Layout',
        layout: {
          kind: 'Box',
          spec: {
            children: [],
            layout: { kind: 'Auto' },
            role: 'Group',
            keepTogether: false,
            breakBefore: false,
            keyBindings: [],
            themeScope: { '--evil': '1px', '--fuaran-ok': '#123456' },
          },
        },
      },
    };
    const html = renderMarkup(tampered);
    expect(html).toContain('data-fuaran-css-refused="themeScope"');
    expect(html).not.toContain('--evil');
    expect(html).toContain('--fuaran-ok:#123456');
  });
});
