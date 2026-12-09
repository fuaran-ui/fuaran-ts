// ============================================================================
//  @fuaran-ui/renderer-server — Phase 3076 inert SSR parity for
//  `DrawingSpec.manipulation` (charter §5.1).
// ============================================================================

import { describe, expect, it } from 'vitest';

import { fuaran } from '@fuaran-ui/ui';
import type { DrawingManipulation } from '@fuaran-ui/schema';

import { renderToHtml } from '../src/index.js';

const fullManipulation: DrawingManipulation = {
  x: { stateKey: 'canvas.x', initial: 0, sensitivity: 0.0314, step: 0.05 },
  y: {
    stateKey: 'canvas.y',
    initial: 0.4,
    min: -1.48,
    max: 1.48,
    sensitivity: -0.0314,
    step: 0.05,
  },
  panX: { stateKey: 'canvas.panX', initial: 0, min: -50, max: 50 },
  panY: { stateKey: 'canvas.panY', initial: 0, min: -50, max: 50 },
  zoom: { stateKey: 'canvas.zoom', initial: 1, min: 0.25, max: 4 },
  reset: true,
};

describe('DrawingSpec.manipulation SSR inert degradation (Phase 3076)', () => {
  it('renders byte-identical HTML to a non-interactive Drawing with zero fake affordances or state-key disclosure', () => {
    const plain = fuaran.drawing({
      id: 'd-ssr',
      viewBox: { minX: 0, minY: 0, width: 100, height: 68 },
      title: 'Interactive 2D surface',
      description: 'One circle in viewBox space.',
      shapes: [
        {
          kind: 'Circle',
          cx: 50,
          cy: 34,
          r: 12,
          style: { fill: { kind: 'Static', value: '#3366cc' } },
        },
      ],
    });
    const interactive = fuaran.withManipulation(fullManipulation, plain);

    const plainHtml = renderToHtml(plain);
    const interactiveHtml = renderToHtml(interactive);

    expect(interactiveHtml).toBe(plainHtml);
    expect(interactiveHtml).toContain('<svg class="fuaran-drawing" role="img"');
    expect(interactiveHtml).not.toContain('tabindex');
    expect(interactiveHtml).not.toContain('role="group"');
    expect(interactiveHtml).not.toContain('role="slider"');
    expect(interactiveHtml).not.toContain('aria-keyshortcuts');
    expect(interactiveHtml).not.toContain('fuaran-drawing-interactive');
    expect(interactiveHtml).not.toContain('fuaran-drawing-surface');
    expect(interactiveHtml).not.toContain('canvas.x');
    expect(interactiveHtml).not.toContain('canvas.y');
    expect(interactiveHtml).not.toContain('canvas.panX');
    expect(interactiveHtml).not.toContain('canvas.panY');
    expect(interactiveHtml).not.toContain('canvas.zoom');
  });
});
