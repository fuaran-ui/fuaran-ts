import { defaults, nodeId, type Node } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import { action, fuaran, fuaranCodeOf, node, preEmitValidate } from '../src/index.js';

describe('Phase 3159 (D78) — orthogonal landmark BoxRole, leaf Divider, and FUARAN199', () => {
  it('fuaran.card emits BoxRole.Section with SurfaceRole.Region and Appearance.Outline', () => {
    const c = fuaran.card({
      id: 'c1',
      heading: 'Summary',
      children: [fuaran.markdown('t1', 'Body')],
    });
    expect(c.kind.kind).toBe('Layout');
    if (c.kind.kind === 'Layout' && c.kind.layout.kind === 'Box') {
      expect(c.kind.layout.spec.role).toBe('Section');
      expect(c.kind.layout.spec.layout.kind).toBe('Flex');
    }
    expect(c.style.surface).toBe('Region');
    expect(c.style.appearance).toBe('Outline');
  });

  it('fuaran.divider emits DisplayKind.Divider with optional orientation and label', () => {
    const plain = fuaran.divider({ id: 'd1' });
    expect(plain.kind).toEqual({
      kind: 'Display',
      display: { kind: 'Divider', spec: { orientation: 'Horizontal' } },
    });

    const labelled = fuaran.divider({ id: 'd2', orientation: 'Vertical', label: 'Or' });
    expect(labelled.kind).toEqual({
      kind: 'Display',
      display: {
        kind: 'Divider',
        spec: { orientation: 'Vertical', label: { kind: 'Literal', value: 'Or' } },
      },
    });
  });

  it('FUARAN199 permits one non-hidden Main and exempts statically hidden Main nodes', () => {
    const okTree = fuaran.box({
      id: 'root',
      layout: { kind: 'Auto' },
      role: 'Group',
      children: [
        fuaran.box({
          id: 'main-1',
          layout: { kind: 'Auto' },
          role: 'Main',
          children: [fuaran.markdown('m1', 'Primary')],
        }),
        {
          ...fuaran.box({
            id: 'main-hidden',
            layout: { kind: 'Auto' },
            role: 'Main',
            children: [],
          }),
          visible: { kind: 'Static', value: false },
        },
        node.withAccessibility(
          { hidden: { kind: 'Static', value: true } },
          fuaran.box({
            id: 'main-a11y-hidden',
            layout: { kind: 'Auto' },
            role: 'Main',
            children: [],
          }),
        ),
      ],
    });
    expect(preEmitValidate(okTree).ok).toBe(true);
  });

  it('FUARAN199 refuses duplicate non-hidden Main landmarks and nested Main landmarks', () => {
    const dupTree = fuaran.box({
      id: 'root',
      layout: { kind: 'Auto' },
      role: 'Group',
      children: [
        fuaran.box({ id: 'm1', layout: { kind: 'Auto' }, role: 'Main', children: [] }),
        fuaran.box({ id: 'm2', layout: { kind: 'Auto' }, role: 'Main', children: [] }),
      ],
    });
    const dupRes = preEmitValidate(dupTree);
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) {
      const codes = dupRes.error.map(fuaranCodeOf);
      expect(codes).toContain('FUARAN199');
    }

    const nestedTree = fuaran.box({
      id: 'outer',
      layout: { kind: 'Auto' },
      role: 'Main',
      children: [fuaran.box({ id: 'inner', layout: { kind: 'Auto' }, role: 'Main', children: [] })],
    });
    const nestedRes = preEmitValidate(nestedTree);
    expect(nestedRes.ok).toBe(false);
    if (!nestedRes.ok) {
      const codes = nestedRes.error.map(fuaranCodeOf);
      expect(codes).toContain('FUARAN199');
    }
  });

  it('FUARAN199 scopes per document and ignores Main inside Mount inputs', () => {
    const mountWithMain: Node<unknown> = {
      id: nodeId('guest'),
      kind: {
        kind: 'Mount',
        spec: {
          scopeId: 'guest-scope',
          capabilities: [],
          channel: { direction: 'OutOnly' },
          inputs: {
            body: {
              kind: 'slot',
              tree: fuaran.box({
                id: 'guest-main',
                layout: { kind: 'Auto' },
                role: 'Main',
                children: [fuaran.button({ id: 'b', label: 'Go', onClick: action.dispatch('go') })],
              }),
            },
          },
        },
      },
      state: defaults.stateBehaviour(),
      style: defaults.style,
    };
    const hostTree = fuaran.box({
      id: 'host-main',
      layout: { kind: 'Auto' },
      role: 'Main',
      children: [mountWithMain],
    });
    expect(preEmitValidate(hostTree).ok).toBe(true);
  });
});
