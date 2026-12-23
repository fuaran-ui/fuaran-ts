// Phase 2768 — the server's no-script export link (WIRE_FORMAT §3.6.45), held to
// the bytes the reference server renderer's suite states for the same trees.

import { describe, expect, it } from 'vitest';

import type { Node, VisKind } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';

import { renderToHtml } from '../src/index.js';

const BOM = '\uFEFF';

const visNode = (id: string, visualisation: VisKind<never>): Node<never> => ({
  id: nodeId(id),
  kind: { kind: 'Visualisation', visualisation },
  state: defaults.stateBehaviour<never>(),
  style: defaults.style,
});

const chart = (exportable: boolean): Node<never> =>
  visNode('takings', {
    kind: 'Chart',
    spec: {
      source: {
        kind: 'Static',
        value: [
          { quarter: 'Q1', revenue: 10 },
          { quarter: 'Q2', revenue: 12.5 },
        ],
      },
      kind: 'Bar',
      xField: 'quarter',
      yFields: ['revenue'],
      stacked: false,
      orientation: 'Vertical',
      normalized: false,
      markers: false,
      showNavigator: false,
      handles: [],
      regions: [],
      exportable,
    },
  });

const grid = (exportable: boolean, staticRows: boolean): Node<never> =>
  visNode('g', {
    kind: 'Grid',
    spec: {
      source: { kind: 'Static', value: staticRows ? [] : [{ name: 'Alice' }, { name: '=1+1' }] },
      columns: staticRows
        ? []
        : [
            {
              label: 'Name',
              field: 'name',
              format: { kind: 'None' },
              kind: { kind: 'Text' },
              width: { kind: 'Auto' },
            },
          ],
      editable: false,
      reorderable: false,
      exportable,
      keepRowsTogether: false,
      repeatHeader: false,
      ...(staticRows
        ? {
            staticRows: {
              citations: [],
              headers: [{ kind: 'Literal', value: 'H' }],
              rows: [[{ kind: 'Literal', value: 'c' }], [{ kind: 'Literal', value: '=1+1' }]],
            },
          }
        : {}),
    },
  });

/** The CSV a link carries, decoded from its `href`. */
const linkFile = (html: string): string | undefined => {
  const marker = 'href="data:text/csv;charset=utf-8,';
  const at = html.indexOf(marker);
  if (at < 0) return undefined;
  const start = at + marker.length;
  return decodeURIComponent(html.slice(start, html.indexOf('"', start)));
};

describe('Phase 2768 — the no-script export link', () => {
  it("carries a declared chart's plotted values inline, canonical and in drawing order", () => {
    const html = renderToHtml(chart(true));
    expect(html).toContain('download="takings.csv"');
    expect(html).toContain('aria-label="Export 2 rows as CSV"');
    expect(linkFile(html)).toBe(`${BOM}quarter,revenue\r\nQ1,10\r\nQ2,12.5`);
  });

  it("replaces a static grid's inert button, the formula guard applied", () => {
    const html = renderToHtml(grid(true, true));
    expect(html).not.toContain('<button class="fuaran-grid-export"');
    expect(html).toContain(
      '<a class="fuaran-grid-export" href="data:text/csv;charset=utf-8,%EF%BB%BFH%0D%0Ac%0D%0A%22%27%3D1%2B1%22" download="g.csv"',
    );
  });

  it("carries a bound grid's resolved rows as the reader sees them", () => {
    const html = renderToHtml(grid(true, false));
    expect(linkFile(html)).toBe(`${BOM}Name\r\nAlice\r\n"'=1+1"`);
  });

  it('draws no control and writes no inline data under a refusing policy', () => {
    for (const node of [chart(true), grid(true, true), grid(true, false)]) {
      const html = renderToHtml(node, { readerExport: 'Refuse' });
      expect(html).not.toContain('fuaran-grid-export');
      expect(html).not.toContain('data:text/csv');
    }
  });

  it('renders an undeclared chart as a refused declared one', () => {
    expect(renderToHtml(chart(false))).toBe(renderToHtml(chart(true), { readerExport: 'Refuse' }));
  });
});
