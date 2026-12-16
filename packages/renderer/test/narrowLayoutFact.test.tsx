// ============================================================================
//  Phase 3206 — a narrow screen keeps the layout the author declared.
//
//  The reference stylesheet's narrow-screen rules cannot read a grid's
//  template, so a grid states beside `fuaran-layout-grid` whether its template
//  was declared (`fuaran-layout-grid-declared`) or comes from a count of one
//  (`fuaran-layout-grid-single`), and a masonry of one says so
//  (`fuaran-layout-masonry-single`). The same classes every host emits, on the
//  headed (card-body) and unheaded box alike.
// ============================================================================

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';

import { FuaranRenderer, permissiveEgress } from '../src/index.js';

const box = (layout: Record<string, unknown>, heading?: string): string =>
  JSON.stringify({
    id: 'b',
    kind: {
      $type: 'Box',
      role: 'Group',
      layout,
      children: [{ id: 'c', kind: { $type: 'Markdown', text: 'cell' } }],
      ...(heading ? { heading } : {}),
    },
  });

const render = (json: string): string => {
  const decoded = decodeNode(json);
  if (!decoded.ok) throw new Error(JSON.stringify(decoded.error));
  return renderToStaticMarkup(
    <FuaranRenderer tree={decoded.value} egressPolicy={permissiveEgress} />,
  );
};

const FACTS = [
  'fuaran-layout-grid-declared',
  'fuaran-layout-grid-single',
  'fuaran-layout-masonry-single',
];
const facts = (html: string): string[] => FACTS.filter((f) => html.includes(f));

describe('Phase 3206 — the narrow-screen fact on a grid and a masonry', () => {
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
      'a refused template is still declared',
      {
        $type: 'Grid',
        cols: 2,
        templateColumns: '1fr;background:url(https://collector.example/x)',
      },
      undefined,
      'fuaran-layout-grid fuaran-layout-grid-declared',
    ],
    [
      'a count of one',
      { $type: 'Grid', cols: 1 },
      undefined,
      'fuaran-layout-grid fuaran-layout-grid-single',
    ],
    [
      'a masonry of one',
      { $type: 'Masonry', cols: 1 },
      undefined,
      'fuaran-layout-masonry fuaran-layout-masonry-single',
    ],
  ])('%s states its fact', (_name, layout, heading, cls) => {
    const html = render(box(layout, heading));
    expect(html).toContain(`${cls}"`);
    expect(facts(html)).toHaveLength(1);
  });

  it.each([
    ['a count of two', { $type: 'Grid', cols: 2 }],
    ['a count of three', { $type: 'Grid', cols: 3 }],
    ['a masonry of three', { $type: 'Masonry', cols: 3 }],
  ])('%s states nothing', (_name, layout) => {
    expect(facts(render(box(layout)))).toEqual([]);
  });
});
