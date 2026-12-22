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
    const html = drawn({ 'win.from': window.from, 'win.to': window.to });
    const picture = (drawing: ReturnType<ReturnType<typeof stage>['lower']>) =>
      drawingSvg({}, drawing).replace(/^<svg[^>]*>/, '');
    const { lower } = stage(SPEC, ROWS);
    expect(html).toContain(picture(lower(undefined, { muted: [], window })));
    expect(drawn({})).toContain(picture(lower()));
  });

  it("is the client's first render of it", () => {
    const state = { 'win.from': '2026-01-02', 'win.to': '2026-01-04' };
    const client = renderToString(
      createElement(FuaranRenderer, { tree: chart, sources: { state } }),
    );
    const svg = /<svg[\s\S]*<\/svg>/.exec(drawn(state))?.[0];
    expect(svg).toBeDefined();
    expect(client).toContain(svg);
  });
});
