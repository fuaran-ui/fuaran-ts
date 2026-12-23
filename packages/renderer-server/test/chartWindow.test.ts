// Phase 3128 — a chart whose window is in state is drawn over it on the server, as
// the client's first render draws it.

import { renderToString } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { stage } from '@fuaran-ui/charts';
import { drawingSvg, FuaranRenderer } from '@fuaran-ui/renderer';
import type { Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';

import { renderToHtml } from '../src/index.js';

const ROWS = [1, 2, 3, 4, 5].map((i) => ({ day: `2026-01-0${i}`, a: i }));
const SPEC = { kind: 'Line', xField: 'day', yFields: ['a'], xScale: 'Temporal' } as const;

const chart: Node<never> = {
  id: nodeId('c'),
  kind: {
    kind: 'Visualisation',
    visualisation: {
      kind: 'Chart',
      spec: {
        ...SPEC,
        source: { kind: 'Static', value: ROWS },
        stacked: false,
        orientation: 'Vertical',
        normalized: false,
        markers: false,
        exportable: false,
        viewportStateKey: 'win',
        showNavigator: true,
        regions: [],
        handles: [],
      },
    },
  },
  state: defaults.stateBehaviour<never>(),
  style: defaults.style,
};

describe('a chart whose window is in state (Phase 3128)', () => {
  const drawn = (state: Record<string, unknown>) => renderToHtml(chart, { sources: { state } });

  it('is drawn over it', () => {
    const window = { from: '2026-01-02', to: '2026-01-04' };
    const html = drawn({ win: window });
    const picture = (drawing: ReturnType<ReturnType<typeof stage>['lower']>) =>
      drawingSvg({}, drawing).replace(/^<svg[^>]*>/, '');
    const { lower } = stage(SPEC, ROWS);
    expect(html).toContain(picture(lower(undefined, { muted: [], window })));
    expect(drawn({})).toContain(picture(lower()));
  });

  it("is the client's first render of it", () => {
    const state = { win: { from: '2026-01-02', to: '2026-01-04' } };
    const client = renderToString(
      createElement(FuaranRenderer, { tree: chart, sources: { state } }),
    );
    const svg = /<svg[\s\S]*<\/svg>/.exec(drawn(state))?.[0];
    expect(svg).toBeDefined();
    expect(client).toContain(svg);
  });
});

describe('a chart whose values are in state (Phase 3129)', () => {
  const moves = { kind: 'ReferenceLine', min: 0, max: 8, value: 2 } as const;
  const handles = [
    { label: { kind: 'Literal', value: 'Target' }, stateKey: 'secret.key', moves },
    {
      label: { kind: 'Literal', value: 'The third' },
      stateKey: 'secret.point',
      moves: { kind: 'Point', min: 0, max: 8, series: 'a', x: '2026-01-03' },
    },
  ] as const;
  const tree = JSON.parse(JSON.stringify(chart), (key, value) =>
    key === 'handles' ? handles : value,
  ) as Node<never>;
  const drawn = (state: Record<string, unknown>) => renderToHtml(tree, { sources: { state } });

  it('is drawn with them where state holds them', () => {
    const state = { 'secret.key': 7, 'secret.point': 6 };
    const { lower } = stage({ ...SPEC, handles }, ROWS);
    const held = [
      [0, 7],
      [1, 6],
    ] as const;
    const picture = drawingSvg({}, lower(undefined, { muted: [], held })).replace(
      /^<svg[^>]*>/,
      '',
    );
    expect(drawn(state)).toContain(picture);
    expect(drawn({})).not.toContain(picture);
    const client = renderToString(createElement(FuaranRenderer, { tree, sources: { state } }));
    const svg = /<svg[\s\S]*<\/svg>/.exec(drawn(state))?.[0];
    expect(client).toContain(svg);
  });

  it('is a picture a script has yet to make movable: no slider, no tab stop, no key', () => {
    const html = drawn({ 'secret.key': 7 });
    for (const word of ['slider', 'tabindex', 'secret', 'fuaran-drawing-handle'])
      expect(html).not.toContain(word);
  });
});
