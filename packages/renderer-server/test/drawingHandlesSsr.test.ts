// ============================================================================
//  @fuaran-ui/renderer-server — Phase 3077 inert SSR parity for
//  `DrawingSpec.handles` (and combined `manipulation` + `handles`, charter §5.1).
// ============================================================================

import { describe, expect, it } from 'vitest';

import { fuaran } from '@fuaran-ui/ui';
import type { DrawingHandle, DrawingManipulation } from '@fuaran-ui/schema';

import { renderToHtml } from '../src/index.js';

const handles: readonly DrawingHandle[] = [
  fuaran.drawingHandle('pA', 'Point A', {
    xStateKey: 'pt.a.x',
    yStateKey: 'pt.a.y',
    x: 18,
    y: 20,
    xBounds: [4, 96],
    yBounds: [4, 60],
    step: 1,
    hitRadius: 4.5,
  }),
  fuaran.drawingHandle('hx', 'Horizontal guide', {
    xStateKey: 'guide.x',
    x: 50,
    y: 34,
  }),
];

const manip: DrawingManipulation = {
  x: { stateKey: 'canvas.x' },
  y: { stateKey: 'canvas.y' },
  zoom: { stateKey: 'canvas.zoom' },
  reset: true,
};

describe('DrawingSpec.handles SSR inert degradation (Phase 3077)', () => {
  it('renders byte-identical HTML to a non-interactive Drawing with zero fake affordances or state-key disclosure', () => {
    const plain = fuaran.drawing({
      id: 'd-ssr-handles',
      viewBox: { minX: 0, minY: 0, width: 100, height: 68 },
      title: 'Control points',
      description: 'One line in viewBox space.',
      shapes: [
        {
          kind: 'Line',
          x1: 18,
          y1: 20,
          x2: 74,
          y2: 44,
          style: { stroke: { kind: 'Static', value: '#102040' } },
        },
      ],
    });
    const withHandlesOnly = fuaran.withHandles(handles, plain);
    const withBoth = fuaran.withHandles(handles, fuaran.withManipulation(manip, plain));

    const plainHtml = renderToHtml(plain);
    const handlesHtml = renderToHtml(withHandlesOnly);
    const combinedHtml = renderToHtml(withBoth);

    expect(handlesHtml).toBe(plainHtml);
    expect(combinedHtml).toBe(plainHtml);

    for (const html of [handlesHtml, combinedHtml]) {
      expect(html).toContain('<svg class="fuaran-drawing" role="img"');
      expect(html).not.toContain('tabindex');
      expect(html).not.toContain('role="slider"');
      expect(html).not.toContain('role="group"');
      expect(html).not.toContain('aria-keyshortcuts');
      expect(html).not.toContain('fuaran-drawing-handle');
      expect(html).not.toContain('data-fuaran-handle-id');
      expect(html).not.toContain('pt.a.x');
      expect(html).not.toContain('pt.a.y');
      expect(html).not.toContain('guide.x');
      expect(html).not.toContain('canvas.x');
      expect(html).not.toContain('canvas.zoom');
    }
  });
});
