import { describe, expect, it } from 'vitest';

import { type BoxSpec, type Node } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';

import { declarations, declarationText, generatedClass } from '../src/csp.js';
import { permissiveCsp, renderToHtml, strictCsp } from '../src/index.js';

const withFlexGap = (gap: number, n: Node<unknown>): Node<unknown> => {
  if (n.kind.kind !== 'Layout' || n.kind.layout.kind !== 'Box') throw new Error('expected Box');
  const spec: BoxSpec<unknown> = {
    ...n.kind.layout.spec,
    layout: { kind: 'Flex', direction: 'Vertical', wrap: false, gap },
  };
  return { ...n, kind: { kind: 'Layout', layout: { kind: 'Box', spec } } };
};

const NONCE = 'n0nc3-3179';

describe('Phase 3179 (D80) SSR renderer — inline srcDoc Embed and scoped Box.themeScope', () => {
  it('renders Embed.srcDoc strictly as sandbox="" iframe without src or allow', () => {
    const node = fuaran.embedHtml({
      id: 'e-ssr',
      srcDoc: '<p>Hello &mdash; World</p>',
      title: 'SSR Preview',
    });
    const html = renderToHtml(node, { csp: permissiveCsp });
    expect(html).toContain('<iframe');
    expect(html).toContain('sandbox=""');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('referrerpolicy="strict-origin-when-cross-origin"');
    expect(html).toContain('srcdoc="');
    expect(html).not.toMatch(/\ssrc="/);
    expect(html).not.toMatch(/\sallow="/);
  });

  it('defence-in-depth scrubs hostile srcDoc and forces sandbox="" regardless of permissions', () => {
    const base = fuaran.embedHtml({
      id: 'e-hostile',
      srcDoc: '<p onload="alert(1)">Safe</p><script>bad()</script>',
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
    const html = renderToHtml(raw);
    expect(html).toContain('sandbox=""');
    expect(html).not.toContain('allow-scripts');
    expect(html).not.toContain('allow="fullscreen"');
    expect(html).not.toContain('onload');
    expect(html).not.toContain('&lt;script');
    expect(html).toContain('Safe');
  });

  it('renders sorted Box.themeScope under permissive CSP and places it on the outer landmark when headed', () => {
    const unheaded = fuaran.withThemeScope(
      { '--fuaran-z': '2px', '--fuaran-a': '#114488' },
      withFlexGap(10, fuaran.stack({ id: 'u1', children: [fuaran.markdown('m1', 'A')] })),
    );
    const unheadedHtml = renderToHtml(unheaded, { csp: permissiveCsp });
    expect(unheadedHtml).toContain('style="--fuaran-a:#114488;--fuaran-z:2px;gap:10px"');

    const headed = fuaran.withThemeScope(
      { '--fuaran-color-primary': '#114488' },
      fuaran.card({
        id: 'c-headed',
        heading: 'Title',
        children: [fuaran.markdown('m2', 'Body')],
      }),
    );
    const headedHtml = renderToHtml(headed, { csp: permissiveCsp });
    expect(headedHtml).toContain(
      '<section class="fuaran-box-section" style="--fuaran-color-primary:#114488">',
    );
  });

  it('routes Box.themeScope through strict-CSP slot "theme" and rejects </style injection', () => {
    const scoped = fuaran.withThemeScope(
      { '--fuaran-color-primary': '#114488' },
      fuaran.stack({ id: 'ts1', children: [fuaran.markdown('h', 'x')] }),
    );
    const strictHtml = renderToHtml(scoped, { csp: strictCsp(NONCE) });
    const cls = generatedClass(
      'ts1',
      'theme',
      declarations.themeScope([['--fuaran-color-primary', '#114488']]),
    );
    const rule = declarationText(declarations.themeScope([['--fuaran-color-primary', '#114488']]));
    expect(strictHtml).not.toMatch(/(?<=\s)style="/);
    expect(strictHtml).toContain(`nonce="${NONCE}"`);
    expect(strictHtml).toContain(cls);
    expect(strictHtml).toContain(`.${cls}{${rule}}`);

    const hostileScope = fuaran.withThemeScope(
      { '--fuaran-accent': '1px</style><script>alert(1)</script>' },
      fuaran.box({ id: 'ts-bad', layout: { kind: 'Auto' }, children: [] }),
    );
    const hostileHtml = renderToHtml(hostileScope, { csp: strictCsp(NONCE) });
    expect(hostileHtml).not.toContain('alert(1)');
    expect(hostileHtml).toContain('data-fuaran-css-refused="themeScope"');
  });
});
