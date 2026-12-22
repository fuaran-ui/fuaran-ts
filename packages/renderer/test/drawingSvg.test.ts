// ============================================================================
//  Phase 921 — the drawing root's ANNOUNCED accessible name.
//
//  `role="img"` (Phase 532's R3) presents the drawing as ONE graphic and does
//  not traverse into it, and `<desc>` is not uniformly mapped to the accessible
//  description (Chromium has never exposed it) — so the description the markup
//  has carried since Phase 525 was a value no reader could reach. The root now
//  emits `aria-label` composing the title and the description.
//
//  These pin the TS builder against the F# reference's `DrawingSvgTests` block
//  of the same name, byte-for-byte.
// ============================================================================

import { MAX_NODE_DEPTH, type DrawingSpec, type Shape, type TextSource } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import { emptySources } from '../src/bindings.js';
import { drawingSvg } from '../src/drawingSvg.js';

const literal = (value: string): TextSource => ({ kind: 'Literal', value });

const drawing = (title?: string, description?: string): DrawingSpec => ({
  viewBox: { minX: 0.0, minY: 0.0, width: 200.0, height: 100.0 },
  shapes: [],
  style: {},
  handles: [],
  ...(title !== undefined ? { title: literal(title) } : {}),
  ...(description !== undefined ? { description: literal(description) } : {}),
});

const svg = (title?: string, description?: string): string =>
  drawingSvg(emptySources, drawing(title, description));

describe('drawing root a11y wiring (Phase 921)', () => {
  it('composes title + description into aria-label, keeping both children', () => {
    expect(svg('Sales vs target', 'Bar chart. 2 series: sales, target.')).toBe(
      '<svg class="fuaran-drawing" role="img" viewBox="0 0 200 100" ' +
        'aria-label="Sales vs target. Bar chart. 2 series: sales, target.">' +
        '<title>Sales vs target</title>' +
        '<desc>Bar chart. 2 series: sales, target.</desc></svg>',
    );
  });

  it('terminates the title only when it needs to be', () => {
    expect(svg('Ends in a period.', 'D.')).toContain('aria-label="Ends in a period. D."');
    expect(svg('Really?', 'D.')).toContain('aria-label="Really? D."');
    expect(svg('Now!', 'D.')).toContain('aria-label="Now! D."');
    expect(svg('Plain', 'D.')).toContain('aria-label="Plain. D."');
    // An EMPTY title contributes nothing rather than a bare period.
    expect(svg('', 'D.')).toContain('aria-label="D."');
  });

  it('leaves a title-only or bare root byte-identical to pre-921', () => {
    expect(svg('Bars')).toBe(
      '<svg class="fuaran-drawing" role="img" viewBox="0 0 200 100"><title>Bars</title></svg>',
    );
    expect(svg()).toBe('<svg class="fuaran-drawing" role="img" viewBox="0 0 200 100"></svg>');
  });

  it('announces a description-only root on its own', () => {
    expect(svg(undefined, 'One filled circle.')).toBe(
      '<svg class="fuaran-drawing" role="img" viewBox="0 0 200 100" aria-label="One filled circle.">' +
        '<desc>One filled circle.</desc></svg>',
    );
  });

  it('escapes hostile text inside the aria-label ATTRIBUTE', () => {
    // The builder emits raw markup, so its own XML escape is the whole defence
    // — and an attribute value needs the quote entities the element-content path
    // also emits. The chart lowering feeds this seam untrusted series and
    // category strings straight off the data feed.
    const out = svg('a"b', `<script>alert('x') & "y"</script>`);
    expect(out).toContain(
      'aria-label="a&quot;b. &lt;script&gt;alert(&#39;x&#39;) &amp; &quot;y&quot;&lt;/script&gt;"',
    );
    expect(out).not.toContain('<script>');
  });

  it('writes a dash after the stroke, and the fact after the mark, escaped as the mark is', () => {
    const styled = (style: Shape['style']): string =>
      drawingSvg(emptySources, {
        ...drawing(),
        shapes: [{ kind: 'Line', x1: 0, y1: 0, x2: 9, y2: 0, style }],
      });
    const stroke = {
      stroke: { kind: 'Static', value: 'red' },
      strokeWidth: { kind: 'Static', value: 2 },
    } as const;
    expect(styled({ ...stroke, strokeDash: [6, 2.5], markId: 'm"<&', factId: `f"<&'` })).toContain(
      'x2="9" y2="0" stroke="red" stroke-width="2" ' +
        'stroke-dasharray="6 2.5" data-fuaran-mark="m&quot;&lt;&amp;" ' +
        'data-fuaran-fact="f&quot;&lt;&amp;&#39;"',
    );
    // A list that is no dash paints a solid stroke.
    for (const strokeDash of [[], [0], [4, -1], [Number.NaN], Array<number>(9).fill(1)])
      expect(styled({ ...stroke, strokeDash })).not.toContain('dasharray');
  });

  it('caps Shape.Group nesting at MAX_NODE_DEPTH = 24 with depth-exceeded marker', () => {
    const nestedGroup = (depth: number): Shape => {
      let sh: Shape = { kind: 'Rectangle', x: 0, y: 0, width: 10, height: 10, style: {} };
      for (let i = 1; i < depth; i++) {
        sh = { kind: 'Group', children: [sh], style: {} };
      }
      return sh;
    };
    const atMax = drawingSvg(emptySources, { ...drawing(), shapes: [nestedGroup(MAX_NODE_DEPTH)] });
    expect(atMax).not.toContain('data-fuaran-drawing-depth');
    expect(atMax).toContain('fuaran-drawing-rect');

    const overMax = drawingSvg(emptySources, {
      ...drawing(),
      shapes: [nestedGroup(MAX_NODE_DEPTH + 1)],
    });
    expect(overMax).toContain('fuaran-depth-exceeded');
    expect(overMax).toContain('data-fuaran-drawing-depth="exceeded"');
    expect(overMax).not.toContain('fuaran-drawing-rect');
  });
});
