// ============================================================================
//  Phase 3343 — Mount theme-scope boundary isolation and portalled-overlay
//  lexical Box.themeScope inheritance across client React renderer.
// ============================================================================

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';

import { defaults, nodeId, type Node } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';

import {
  FuaranRenderer,
  defaultTheme,
  permissiveEgress,
  themeToCss,
  type FuaranRuntime,
  type GuestSeam,
  type Theme,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const mechanicsCss = readFileSync(resolve(here, '../css/fuaran-mechanics.css'), 'utf8');
const fullCss = readFileSync(resolve(here, '../css/fuaran.css'), 'utf8');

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

const modalNode = (id: string, modality: 'Modal' | 'Popover', heading?: string): Node<unknown> => ({
  id: nodeId(id),
  kind: {
    kind: 'Layout',
    layout: {
      kind: 'Modal',
      spec: {
        open: { kind: 'Static', value: true },
        modality,
        ...(heading !== undefined ? { heading: { kind: 'Literal', value: heading } } : {}),
        ...(modality === 'Popover' ? { anchor: 'anchor-btn' } : {}),
        dismissable: true,
        children: [fuaran.markdown(`${id}-body`, 'Overlay body')],
      },
    },
  },
  state: {},
  style: defaults.style,
});

describe('Phase 3343 — Mount boundary isolation and portalled-overlay themeScope', () => {
  const roots: { root: Root; container: HTMLElement }[] = [];

  afterEach(() => {
    while (roots.length > 0) {
      const entry = roots.pop()!;
      act(() => {
        entry.root.unmount();
      });
      entry.container.remove();
    }
  });

  it('ships mount-boundary isolation in mechanics CSS, 191-token re-anchor in fuaran.css, and --fuaran-root-* anchors in themeToCss', () => {
    expect(mechanicsCss).toMatch(/\.fuaran-mount-boundary\s*\{[^}]*isolation\s*:\s*isolate\s*;/);
    expect(fullCss).toContain(
      '.fuaran-mount-boundary:not([data-fuaran-theme-inherit="true"]),\n.fuaran-mount-placeholder:not([data-fuaran-theme-inherit="true"]) {',
    );
    expect(fullCss).toContain('--fuaran-surface-bg: var(--fuaran-root-surface-bg, #ffffff);');

    const customTheme: Theme = {
      ...defaultTheme,
      surfaces: { ...defaultTheme.surfaces, surfaceBg: '#0f172a' },
    };
    const css = themeToCss(customTheme);
    expect(css).toContain('--fuaran-surface-bg: #0f172a;');
    expect(css).toContain('--fuaran-root-surface-bg: #0f172a;');
  });

  it('isolates a mounted guest from ancestor Box.themeScope by default and prevents host scope leaking to guest overlays', () => {
    const guestTree = fuaran.dashboard({
      id: 'guest-root',
      children: [
        fuaran.markdown('g-txt', 'Guest content'),
        modalNode('g-dlg', 'Modal', 'Guest Modal'),
      ],
    });
    const hostTree = fuaran.withThemeScope(
      { '--fuaran-surface-bg': '#111827', '--fuaran-color-primary': '#0f766e' },
      fuaran.dashboard({
        id: 'host-box',
        children: [mountNode('m-iso', 'guest-iso')],
      }),
    );
    const runtime: FuaranRuntime = {
      loadGuest: (scopeId) => (scopeId === 'guest-iso' ? guestTree : undefined),
    };

    const html = renderToStaticMarkup(
      <FuaranRenderer tree={hostTree} runtime={runtime} egressPolicy={permissiveEgress} />,
    );

    const boundaryIdx = html.indexOf('fuaran-mount-boundary');
    expect(boundaryIdx).toBeGreaterThan(0);
    const boundaryTagEnd = html.indexOf('>', boundaryIdx);
    const boundaryOpenTag = html.slice(boundaryIdx, boundaryTagEnd + 1);
    expect(boundaryOpenTag).not.toContain('data-fuaran-theme-inherit');
    expect(boundaryOpenTag).toContain('--fuaran-color-primary:initial');
    expect(boundaryOpenTag).toContain('--fuaran-surface-bg:var(--fuaran-root-surface-bg, #ffffff)');

    // Guest modal inside the isolated mount must NOT inherit host Box.themeScope.
    const guestModalIdx = html.indexOf('fuaran-modal-overlay', boundaryIdx);
    expect(guestModalIdx).toBeGreaterThan(boundaryIdx);
    const guestModalOpenTag = html.slice(guestModalIdx, html.indexOf('>', guestModalIdx) + 1);
    expect(guestModalOpenTag).not.toContain('--fuaran-color-primary');
    expect(guestModalOpenTag).not.toContain('#111827');
  });

  it('re-anchors an isolated mount to explicit GuestSeam.guestTheme or host rootTheme, and allows opt-in GuestSeam.inheritTheme', () => {
    const guestTree = fuaran.dashboard({
      id: 'guest-root',
      children: [modalNode('g-dlg', 'Modal', 'Guest Modal')],
    });
    const hostTree = fuaran.withThemeScope(
      { '--fuaran-surface-bg': '#111827', '--fuaran-color-primary': '#0f766e' },
      fuaran.dashboard({
        id: 'host-box',
        children: [mountNode('m-1', 'guest-s')],
      }),
    );

    // 1. Explicit guestTheme via GuestSeam.guestTheme
    const guestTheme: Theme = {
      ...defaultTheme,
      surfaces: { ...defaultTheme.surfaces, surfaceBg: '#fef3c7' },
    };
    const guestThemeSeam: GuestSeam = {
      wrapRuntime: (_c, r) => r,
      gateBubble: (_c, b) => b,
      grantTwoWay: () => false,
      guestTheme: () => guestTheme,
    };
    const guestHtml = renderToStaticMarkup(
      <FuaranRenderer
        tree={hostTree}
        runtime={{ loadGuest: () => guestTree, guestSeam: guestThemeSeam }}
        egressPolicy={permissiveEgress}
      />,
    );
    const bIdx = guestHtml.indexOf('fuaran-mount-boundary');
    const bTag = guestHtml.slice(bIdx, guestHtml.indexOf('>', bIdx) + 1);
    expect(bTag).toContain('--fuaran-surface-bg:#fef3c7');
    expect(bTag).toContain('--fuaran-color-primary:initial');

    // 2. Explicit opt-in inheritance via GuestSeam.inheritTheme
    const inheritSeam: GuestSeam = {
      wrapRuntime: (_c, r) => r,
      gateBubble: (_c, b) => b,
      grantTwoWay: () => false,
      inheritTheme: () => true,
    };
    const inheritHtml = renderToStaticMarkup(
      <FuaranRenderer
        tree={hostTree}
        runtime={{ loadGuest: () => guestTree, guestSeam: inheritSeam }}
        egressPolicy={permissiveEgress}
      />,
    );
    const iIdx = inheritHtml.indexOf('fuaran-mount-boundary');
    const iTag = inheritHtml.slice(iIdx, inheritHtml.indexOf('>', iIdx) + 1);
    expect(iTag).toContain('data-fuaran-theme-inherit="true"');
    expect(iTag).not.toContain('initial');

    // Guest modal under opt-in inheritance receives the enclosing Box.themeScope.
    const imIdx = inheritHtml.indexOf('fuaran-modal-overlay', iIdx);
    const imTag = inheritHtml.slice(imIdx, inheritHtml.indexOf('>', imIdx) + 1);
    expect(imTag).toContain('--fuaran-color-primary:#0f766e');
    expect(imTag).toContain('--fuaran-surface-bg:#111827');
  });

  it('forwards merged lexical Box.themeScope onto Modal and Popover even when portalled to document.body', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push({ root, container });

    const tree = fuaran.withThemeScope(
      { '--fuaran-surface-bg': '#111827', '--fuaran-color-primary': '#0f766e' },
      fuaran.dashboard({
        id: 'outer-box',
        children: [
          fuaran.withThemeScope(
            { '--fuaran-color-primary': '#be123c' },
            fuaran.dashboard({
              id: 'inner-box',
              children: [
                modalNode('dlg-portal', 'Modal', 'Portalled Modal'),
                modalNode('pop-portal', 'Popover', 'Portalled Popover'),
              ],
            }),
          ),
        ],
      }),
    );

    act(() => {
      root.render(
        <FuaranRenderer
          tree={tree}
          egressPolicy={permissiveEgress}
          overlayPortalContainer={document.body}
        />,
      );
    });

    // Both overlays are portalled directly under document.body (outside `container`).
    expect(container.querySelector('.fuaran-modal-overlay')).toBeNull();
    expect(container.querySelector('.fuaran-popover')).toBeNull();

    const modalOverlay = document.body.querySelector<HTMLElement>(':scope > .fuaran-modal-overlay');
    const popoverRoot = document.body.querySelector<HTMLElement>(':scope > .fuaran-popover');
    expect(modalOverlay).not.toBeNull();
    expect(popoverRoot).not.toBeNull();

    expect(modalOverlay!.style.getPropertyValue('--fuaran-surface-bg')).toBe('#111827');
    expect(modalOverlay!.style.getPropertyValue('--fuaran-color-primary')).toBe('#be123c');
    expect(popoverRoot!.style.getPropertyValue('--fuaran-surface-bg')).toBe('#111827');
    expect(popoverRoot!.style.getPropertyValue('--fuaran-color-primary')).toBe('#be123c');
  });
});
