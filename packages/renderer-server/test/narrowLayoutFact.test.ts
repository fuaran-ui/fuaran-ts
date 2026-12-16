// ============================================================================
//  Phase 3206 — the narrow-screen fact is the same in both emission modes.
//
//  The fact rides the layout class, so it is identical whether the template is
//  an inline style or, under a strict content policy, a generated class whose
//  rule the collector writes. The browser renderer's half is
//  `packages/renderer/test/narrowLayoutFact.test.tsx`.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';

import { permissiveCsp, renderToHtml, strictCsp } from '../src/index.js';

const box = (layout: Record<string, unknown>, heading?: string) => {
  const decoded = decodeNode(
    JSON.stringify({
      id: 'b',
      kind: {
        $type: 'Box',
        role: 'Group',
        layout,
        children: [{ id: 'c', kind: { $type: 'Markdown', text: 'cell' } }],
        ...(heading ? { heading } : {}),
      },
    }),
  );
  if (!decoded.ok) throw new Error(JSON.stringify(decoded.error));
  return decoded.value;
};

const FACTS = [
  'fuaran-layout-grid-declared',
  'fuaran-layout-grid-single',
  'fuaran-layout-masonry-single',
];
const facts = (html: string): string[] => FACTS.filter((f) => html.includes(f));

describe('Phase 3206 — the narrow-screen fact, inline and under a strict content policy', () => {
  it.each([
    [
      'a declared template',
      { $type: 'Grid', cols: 3, templateColumns: '200px 1fr 200px' },
      undefined,
      'fuaran-layout-grid fuaran-layout-grid-declared',
    ],
    [
      'a declared template, headed',
      { $type: 'Grid', cols: 3, templateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' },
      'H',
      'fuaran-card-body fuaran-layout-grid fuaran-layout-grid-declared',
    ],
    [
      'a count of one',
      { $type: 'Grid', cols: 1 },
      undefined,
      'fuaran-layout-grid fuaran-layout-grid-single',
    ],
    ['a count of three', { $type: 'Grid', cols: 3 }, undefined, undefined],
    [
      'a masonry of one',
      { $type: 'Masonry', cols: 1 },
      undefined,
      'fuaran-layout-masonry fuaran-layout-masonry-single',
    ],
    ['a masonry of three', { $type: 'Masonry', cols: 3 }, undefined, undefined],
  ])('%s', (_name, layout, heading, cls) => {
    const node = box(layout, heading);
    const inline = renderToHtml(node, { csp: permissiveCsp });
    const strict = renderToHtml(node, { csp: strictCsp('n0nc3-3206') });
    expect(strict).not.toMatch(/\sstyle="/);
    expect(facts(strict)).toEqual(facts(inline));
    if (cls === undefined) {
      expect(facts(inline)).toEqual([]);
    } else {
      expect(inline).toContain(`${cls}"`);
      expect(strict).toContain(`${cls} `);
    }
  });
});
