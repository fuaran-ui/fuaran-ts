import { describe, expect, it } from 'vitest';

import { defaults, nodeId, type Node } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';

import { permissiveCsp, renderToHtml, strictCsp } from '../src/index.js';

const mountNode = (id: string, scopeId: string): Node<unknown> => ({
  id: nodeId(id),
  kind: {
    kind: 'Mount',
    spec: {
      scopeId,
      inputs: {},
      channel: { direction: 'OutOnly' },
      capabilities: [],
    },
  },
  state: {},
  style: defaults.style,
});

const modalNode = (id: string, modality: 'Modal' | 'Popover'): Node<unknown> => ({
  id: nodeId(id),
  kind: {
    kind: 'Layout',
    layout: {
      kind: 'Modal',
      spec: {
        open: { kind: 'Static', value: true },
        modality,
        ...(modality === 'Popover' ? { anchor: 'anchor-btn' } : {}),
        dismissable: true,
        children: [fuaran.markdown(`${id}-body`, 'Body')],
      },
    },
  },
  state: {},
  style: defaults.style,
});

describe('Phase 3343 SSR renderer — Mount theme-scope isolation and overlay lexical forwarding', () => {
  it('leaves standalone Mount unchanged while re-anchoring Mount inside Box.themeScope', () => {
    const standaloneHtml = renderToHtml(mountNode('m0', 'guest-a'), { csp: permissiveCsp });
    expect(standaloneHtml).not.toContain('style=');

    const scoped = fuaran.withThemeScope(
      { '--fuaran-surface-bg': '#111827', '--fuaran-color-primary': '#0f766e' },
      fuaran.dashboard({
        id: 'host-box',
        children: [mountNode('m1', 'guest-b')],
      }),
    );
    const html = renderToHtml(scoped, { csp: permissiveCsp });
    const mountIdx = html.indexOf('fuaran-mount-placeholder');
    expect(mountIdx).toBeGreaterThan(0);
    const mountTag = html.slice(mountIdx, html.indexOf('>', mountIdx) + 1);
    expect(mountTag).toContain('--fuaran-color-primary:initial');
    expect(mountTag).toContain('--fuaran-surface-bg:var(--fuaran-root-surface-bg, #ffffff)');
  });

  it('forwards merged nested Box.themeScope onto Modal and Popover under both Permissive and Strict CSP', () => {
    const tree = fuaran.withThemeScope(
      { '--fuaran-surface-bg': '#111827', '--fuaran-color-primary': '#0f766e' },
      fuaran.dashboard({
        id: 'outer-scope',
        children: [
          fuaran.withThemeScope(
            { '--fuaran-color-primary': '#be123c' },
            fuaran.dashboard({
              id: 'inner-scope',
              children: [
                modalNode('dlg-1', 'Modal'),
                modalNode('pop-1', 'Popover'),
                mountNode('mnt-1', 'guest-s'),
              ],
            }),
          ),
        ],
      }),
    );

    const permissiveHtml = renderToHtml(tree, { csp: permissiveCsp });
    const expectedOverlayStyle =
      'style="--fuaran-color-primary:#be123c;--fuaran-surface-bg:#111827"';

    const modalIdx = permissiveHtml.indexOf('fuaran-modal-overlay');
    const popIdx = permissiveHtml.indexOf('fuaran-popover"');
    expect(permissiveHtml.slice(modalIdx, modalIdx + 160)).toContain(expectedOverlayStyle);
    expect(permissiveHtml.slice(popIdx, popIdx + 160)).toContain(expectedOverlayStyle);

    const strictHtml = renderToHtml(tree, { csp: strictCsp('nonce-3343') });
    expect(strictHtml).not.toContain('style="');
    expect(strictHtml).toContain('nonce="nonce-3343"');
    expect(strictHtml).toContain('--fuaran-color-primary:#be123c;--fuaran-surface-bg:#111827');
    expect(strictHtml).toContain(
      '--fuaran-color-primary:initial;--fuaran-surface-bg:var(--fuaran-root-surface-bg, #ffffff)',
    );
  });
});
