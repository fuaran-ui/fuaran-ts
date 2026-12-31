// ============================================================================
//  Server-renderer unit tests — decode every node fixture and assert the
//  body-fragment HTML carries the wrapper markers + class vocabulary, and that
//  the server semantics hold: interactivity is inert (no event handlers), a Link
//  is a real crawlable <a href>, Markdown becomes real HTML, a Custom node is an
//  inert labelled placeholder, and Tabs carry their ARIA roles.
// ============================================================================

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MAX_NODE_DEPTH, MAX_SKELETON_ROWS, type Binding } from '@fuaran-ui/schema';
import { decodeNode } from '@fuaran-ui/ops';

import { renderBehindToHtml, renderToHtml, resolve } from '../src/index.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const nodesDir = join(wireCorpusRoot(), 'nodes');

const fixtureFiles = readdirSync(nodesDir)
  .filter((f) => f.endsWith('.json'))
  .sort();

const render = (file: string): string => {
  const decoded = decodeNode(readFileSync(join(nodesDir, file), 'utf8'));
  if (!decoded.ok) throw new Error(`decode failed for ${file}: ${JSON.stringify(decoded.error)}`);
  return renderToHtml(decoded.value);
};

describe('renderToHtml — body fragment over the fixture corpus', () => {
  it('has fixtures to render', () => {
    expect(fixtureFiles.length).toBeGreaterThan(20);
  });

  it.each(fixtureFiles)('%s renders to a non-empty body fragment with wrapper markers', (file) => {
    const html = render(file);
    expect(html.length).toBeGreaterThan(0);
    expect(html).toContain('data-fuaran-node-id');
    expect(html).toMatch(/class="fuaran-/);
    // No React server-rendering artefacts — this is a pure string renderer.
    expect(html).not.toContain('data-reactroot');
  });
});

describe('server semantics', () => {
  it('renders a button inert — a real <button>, no event handlers', () => {
    const html = render('btn-1.json');
    expect(html).toContain('<button');
    expect(html).toMatch(/class="fuaran-button/);
    expect(html.toLowerCase()).not.toContain('onclick');
  });

  it('renders a Link as a real crawlable <a href> (the no-JavaScript navigation path)', () => {
    const html = render('link-1.json');
    expect(html).toMatch(/<a [^>]*href="/);
    expect(html).toContain('fuaran-link');
  });

  it('renders Markdown to real HTML, not a degraded fallback', () => {
    const html = render('markdown-1.json');
    expect(html).toContain('fuaran-markdown');
    // The deterministic renderer emits block elements — at least one real tag
    // inside the wrapper. Byte-parity with the client is `markdownCorpus`'s job.
    expect(html).toMatch(/fuaran-markdown">[\s\S]*<(p|h[1-6]|ul|ol|pre|blockquote)/);
  });

  it('renders a Custom node as an inert labelled placeholder', () => {
    const html = render('custom-1.json');
    expect(html).toContain('fuaran-kind-custom-placeholder');
    expect(html).toContain('data-fuaran-custom-module="analytics"');
    expect(html).toContain('[fuaran:custom analytics.trend-card]');
  });

  it('renders Tabs with the ARIA tablist / tab / tabpanel roles', () => {
    const html = render('tabs-1.json');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('role="tabpanel"');
  });

  it('renders a Metric label + value', () => {
    const html = render('metric-1.json');
    expect(html).toContain('fuaran-metric-label');
    expect(html).toContain('fuaran-metric-value');
  });

  it('emits fuaran-appearance-* and fuaran-surface-* classes for non-Auto styles and button-plain-compact-1', () => {
    const html = render('style-appearance-surface-1.json');
    expect(html).toContain('fuaran-appearance-outline');
    expect(html).toContain('fuaran-surface-region');
    const btnHtml = render('button-plain-compact-1.json');
    expect(btnHtml).toContain('fuaran-kind-button');
    expect(btnHtml).toContain('fuaran-appearance-plain');
    expect(btnHtml).toContain('fuaran-weight-compact');
    expect(btnHtml).toContain('<button');
  });

  it('renders an unresolved FragmentRef as a labelled placeholder (no declaration in tree)', () => {
    // frag-ref-1 references a fragment declared elsewhere — server matches the
    // client by rendering the unresolved placeholder rather than throwing.
    const html = render('frag-ref-1.json');
    expect(html).toContain('fuaran-fragment-unresolved-placeholder');
  });

  it('expands a self-contained FragmentRef with namespaced interior node-ids', () => {
    // A Dashboard holding a FragmentDecl + a FragmentRef to it: the ref expands
    // the decl body with every interior node-id prefixed by `${refNodeId}.`.
    const style = { tone: 'Default', weight: 'Standard', emphasis: 'Normal' } as const;
    const body = {
      id: 'inner',
      kind: {
        kind: 'Display',
        display: {
          kind: 'Markdown',
          spec: { citations: [], text: { kind: 'Literal', value: 'hi' } },
        },
      },
      state: {},
      style,
    };
    const tree = {
      id: 'root',
      kind: {
        kind: 'Layout',
        layout: {
          kind: 'Box',
          spec: {
            layout: { kind: 'Auto' },
            role: 'Section',
            children: [
              {
                id: 'decl',
                kind: { kind: 'FragmentDecl', spec: { name: 'tpl', body } },
                state: {},
                style,
              },
              { id: 'ref', kind: { kind: 'FragmentRef', spec: { name: 'tpl' } }, state: {}, style },
            ],
          },
        },
      },
      state: {},
      style,
    } as unknown as Parameters<typeof renderToHtml>[0];
    const html = renderToHtml(tree);
    expect(html).toContain('data-fuaran-node-id="ref.inner"');
  });

  it('resolves a FragmentRef whose declaration sits in a state.onLoading alternative (Phase 2046)', () => {
    // The declaration is reachable only through a node's `state.onLoading`.
    // Collection used to stop at the kind, so the ref rendered the unresolved
    // placeholder although the tree declares the fragment.
    const style = { tone: 'Default', weight: 'Standard', emphasis: 'Normal' } as const;
    const md = (id: string, text: string) => ({
      id,
      kind: {
        kind: 'Display',
        display: {
          kind: 'Markdown',
          spec: { citations: [], text: { kind: 'Literal', value: text } },
        },
      },
      state: {},
      style,
    });
    const decl = {
      id: 'decl',
      kind: { kind: 'FragmentDecl', spec: { name: 'tpl', body: md('inner', 'hi') } },
      state: {},
      style,
    };
    const tree = {
      id: 'root',
      kind: {
        kind: 'Layout',
        layout: {
          kind: 'Box',
          spec: {
            layout: { kind: 'Auto' },
            role: 'Section',
            children: [
              { ...md('host', 'body'), state: { onLoading: decl } },
              { id: 'ref', kind: { kind: 'FragmentRef', spec: { name: 'tpl' } }, state: {}, style },
            ],
          },
        },
      },
      state: {},
      style,
    } as unknown as Parameters<typeof renderToHtml>[0];
    const html = renderToHtml(tree);
    expect(html).not.toContain('fuaran-fragment-unresolved-placeholder');
    expect(html).toContain('data-fuaran-node-id="ref.inner"');
  });
});

describe('BehindView (Phase 1812)', () => {
  it('a Rendered view renders exactly as the node itself does', () => {
    const fb = decodeNode(
      '{"id":"h1-fallback","kind":{"$type":"Markdown","text":"A hologram would appear here."}}',
    );
    if (!fb.ok) throw new Error('the fallback decodes');
    expect(renderBehindToHtml({ kind: 'Rendered', node: fb.value })).toBe(renderToHtml(fb.value));
  });

  it('a Placeholder view is the labelled degrade — kind and the declared profile', () => {
    const html = renderBehindToHtml({
      kind: 'Placeholder',
      unknownKind: 'hologram',
      requiredProfile: 'core@1.4',
    });
    expect(html).toBe(
      '<div class="fuaran-unknown-placeholder" data-fuaran-kind="hologram" data-fuaran-requires="core@1.4">needs core@1.4</div>',
    );
    const bare = renderBehindToHtml({ kind: 'Placeholder', unknownKind: 'hologram' });
    expect(bare).toBe(
      '<div class="fuaran-unknown-placeholder" data-fuaran-kind="hologram">unknown kind hologram</div>',
    );
  });

  it('accessibility.speak changes no visual or ARIA output', () => {
    const named = decodeNode(
      '{"accessibility":{"label":{"$type":"Static","value":"Service status"}},"id":"m","kind":{"$type":"Markdown","text":"body"}}',
    );
    const spoken = decodeNode(
      '{"accessibility":{"label":{"$type":"Static","value":"Service status"},"speak":"Service status: all systems operational."},"id":"m","kind":{"$type":"Markdown","text":"body"}}',
    );
    if (!named.ok || !spoken.ok) throw new Error('both decode');
    expect(renderToHtml(spoken.value)).toBe(renderToHtml(named.value));
    expect(renderToHtml(spoken.value)).not.toContain('all systems operational');
  });
});

// Phase 2591 — a figure cited inside a sentence (WIRE_FORMAT §3.6.32).
describe('Markdown citations', () => {
  it('draws each figure in the line of text, with no tile and no link', () => {
    const html = render('markdown-citation-several.json');
    expect(html).toContain(
      '<span class="fuaran-cited" data-fact="fact:spend-q3">£412k</span> placed by <strong><span class="fuaran-cited" data-fact="fact:brands-q3"><span class="fuaran-cited-label">Brands placing </span>17</span></strong> brands',
    );
    expect(html).not.toContain('fuaran-kind-fact');
    expect(html).not.toContain('<a ');
  });

  it('leaves a sentence citing nothing as a dead link', () => {
    expect(render('markdown-citation-none.json')).toContain('<a href="about:blank">23%</a>');
  });
});

// Phase 2535 — a cited figure (WIRE_FORMAT §3.6.31): `data-fact` on the tile's root.
describe('Fact reference', () => {
  it('stamps data-fact on the tile', () => {
    expect(render('fact-cited.json')).toContain(
      '<div class="fuaran-fact fuaran-fact-default" data-fact="9f04f29b27c86926a1c3e5d7b8f0a2c4e6d8f0a1b3c5d7e9f1a3b5c7d9e1f3a5">',
    );
  });

  it('stamps nothing on an uncited tile', () => {
    expect(render('fact-1.json')).not.toContain('data-fact');
  });
});

// Phase 2571 — option groups (WIRE_FORMAT §3.6.30): one <optgroup> per group in
// list order, a group's options in `source` order, the ungrouped remainder last.
describe('Select option groups', () => {
  it('serves each group as an optgroup and the remainder after the groups', () => {
    const html = render('select-option-groups-remainder.json');
    expect(html).toContain(
      '<select class="fuaran-select-control"><optgroup label="Trend"><option value="revenue-trend">Revenue</option></optgroup><optgroup label="Breakdown"><option value="region-breakdown">By region</option></optgroup><option value="summary" selected="selected">Summary</option><option value="notes">Notes</option></select>',
    );
  });

  it("draws a group's options in source order, not the order its values are written", () => {
    const html = render('select-option-groups.json');
    expect(html).toContain(
      '<optgroup label="Trend"><option value="revenue-trend" selected="selected">Revenue</option><option value="orders-trend">Orders</option></optgroup>',
    );
  });

  it('serves an ungrouped select with no optgroup', () => {
    expect(render('select-1.json')).not.toContain('optgroup');
  });
});

// Phase 2592 — a table cell cites its figure (WIRE_FORMAT §3.6.33).
describe('table citations', () => {
  it('stamps a cited cell on its td, with the label as first child, and draws no tile', () => {
    const html = render('table-citation-all.json');
    expect(html).toContain(
      '<td class="fuaran-table-cell" data-fact="fact:online-share"><span class="fuaran-cited-label">Online share of category spend </span>23%</td>',
    );
    expect(html).toContain('<td class="fuaran-table-cell" data-fact="fact:online-brands">17</td>');
    expect(html).toContain('<td class="fuaran-table-cell">Online</td>');
    expect(html).not.toContain('fuaran-kind-fact');
  });

  it('keeps a cited toned cell its pill, after the label', () => {
    expect(render('table-citation-some.json')).toContain(
      'data-fact="fact:wholesale-change"><span class="fuaran-cited-label">Wholesale change </span><span class="fuaran-grid-cell-pill',
    );
  });

  it('adds only the attribute and the span to the uncited twin', () => {
    const all = render('table-citation-all.json');
    const stripped = all
      .replace(/ data-fact="[^"]*"/g, '')
      .replace(/<span class="fuaran-cited-label">[^<]*<\/span>/g, '')
      .replaceAll('table-citation-all', 'table-citation-none');
    expect(stripped).toBe(render('table-citation-none.json'));
  });
});

describe('§21 amplification, cycle, cumulative Skeleton, and depth bounds (server)', () => {
  const renderLimit = (name: string): string => {
    const raw = readFileSync(join(wireCorpusRoot(), 'limits', name), 'utf8');
    const decoded = decodeNode(raw);
    if (!decoded.ok) throw new Error(`decode failed for ${name}: ${JSON.stringify(decoded.error)}`);
    return renderToHtml(decoded.value);
  };

  it('halts exponential FragmentRef DAGs at MaxNodes and allows within-budget DAGs', () => {
    const overHtml = renderLimit('fragment-dag-explosion.json');
    expect(overHtml).toContain('data-fuaran-fragment-budget="exceeded"');
    const okHtml = renderLimit('fragment-dag-within-budget.json');
    expect(okHtml).not.toContain('data-fuaran-fragment-budget');
    expect(okHtml).toContain('leaf');
  });

  it('halts mutual FragmentRef cycles with placeholder', () => {
    const cycleHtml = renderLimit('fragment-cycle.json');
    expect(cycleHtml).toContain('fuaran-fragment-cycle-placeholder');
  });

  it('caps cumulative Skeleton.rows across the whole tree at MAX_SKELETON_ROWS', () => {
    const countRows = (h: string): number => h.split('fuaran-skeleton-row').length - 1;
    const atHtml = renderLimit('skeleton-cumulative-within-limit.json');
    expect(countRows(atHtml)).toBe(MAX_SKELETON_ROWS);
    expect(atHtml).not.toContain('data-fuaran-skeleton-truncated');

    const overHtml = renderLimit('skeleton-cumulative-over-limit.json');
    expect(countRows(overHtml)).toBe(MAX_SKELETON_ROWS);
    expect(overHtml).toContain('data-fuaran-skeleton-truncated="true"');

    const viaFragHtml = renderLimit('skeleton-cumulative-via-fragment.json');
    expect(countRows(viaFragHtml)).toBe(MAX_SKELETON_ROWS);
    expect(viaFragHtml).toContain('data-fuaran-skeleton-truncated="true"');
  });

  it('caps in-process Binding nesting depth at MAX_NODE_DEPTH during evaluation', () => {
    const deepLocal = (depth: number): Binding<string> => {
      let b: Binding<string> = { kind: 'Static', value: 'leaf' };
      for (let i = 1; i < depth; i++) {
        b = {
          kind: 'Local',
          local: {
            initialFrom: b,
            flushOn: { kind: 'OnBlur' },
            format: (v) => String(v),
            parse: (s) => ({ ok: true, value: s }),
          },
        };
      }
      return b;
    };
    expect(resolve({}, deepLocal(MAX_NODE_DEPTH))).toEqual({ kind: 'Resolved', value: 'leaf' });
    const refused = resolve({}, deepLocal(MAX_NODE_DEPTH + 1));
    expect(refused.kind).toBe('Errored');
  });
});

describe('Phase 3064 — single-pass slice escaping and extraAttributes defence-in-depth', () => {
  it('escapes text, attribute, and grid-cell specials in one pass and preserves clean strings', async () => {
    const { escapeAttr, escapeGridText, escapeText, isSafeAttributeName } =
      await import('../src/html.js');
    expect(escapeText('')).toBe('');
    expect(escapeText('plain — café 🚀')).toBe('plain — café 🚀');
    expect(escapeText('&<tag attr="x" \'y\'>&')).toBe('&amp;&lt;tag attr="x" \'y\'&gt;&amp;');

    expect(escapeAttr('a&b<c>d"e\'f')).toBe('a&amp;b&lt;c&gt;d&quot;e&#x27;f');
    expect(escapeGridText('a&b<c>d"e\'f')).toBe('a&amp;b&lt;c&gt;d&quot;e&apos;f');

    expect(isSafeAttributeName('data-fuaran-node-id')).toBe(true);
    expect(isSafeAttributeName('')).toBe(false);
    expect(isSafeAttributeName('onclick="alert(1)"')).toBe(false);
    expect(isSafeAttributeName('data_bad')).toBe(false);
  });

  it('validates and escapes author-supplied extraAttributes on the streaming wrapper path', () => {
    const decoded = decodeNode('{"id":"b","kind":{"$type":"Badge","label":"Hi"}}');
    if (!decoded.ok) throw new Error('badge decode failed');
    const withExtra = {
      ...decoded.value,
      extraAttributes: {
        'data-valid': '1 & "2" \'3\'',
        'data-angle': '1 < 2',
        'data-bad="x" onclick': 'evil',
        onclick: 'evil',
      },
    };
    const html = renderToHtml(withExtra);
    expect(html).toContain('data-valid="1 &amp; &quot;2&quot; &#x27;3&#x27;"');
    expect(html).not.toContain('data-angle');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('evil');
  });
});

describe('Phase 3349 — opt-in streaming Markdown tail stabilisation on server render', () => {
  it('leaves non-streaming Markdown untouched by default and stabilises active nodes when opted in', async () => {
    const { closeMarkdownStream, trackStreamingOp } = await import('@fuaran-ui/renderer/markdown');
    const decoded = decodeNode(
      JSON.stringify({
        id: 'root',
        kind: {
          $type: 'Box',
          layout: { $type: 'Auto' },
          children: [
            {
              id: 'reply-1',
              kind: { $type: 'Markdown', text: { $type: 'Literal', text: 'Hello **world' } },
            },
            {
              id: 'reply-2',
              kind: { $type: 'Markdown', text: { $type: 'Literal', text: 'Sibling **raw' } },
            },
          ],
        },
      }),
    );
    if (!decoded.ok) throw new Error('stack decode failed');

    const defaultHtml = renderToHtml(decoded.value);
    expect(defaultHtml).toContain('<p>Hello **world</p>');
    expect(defaultHtml).toContain('<p>Sibling **raw</p>');

    const active = trackStreamingOp('Off', { kind: 'AppendText', target: 'reply-1' });
    const streamingHtml = renderToHtml(decoded.value, { markdownStreaming: active });
    expect(streamingHtml).toContain('<p>Hello <strong>world</strong></p>');
    expect(streamingHtml).toContain('<p>Sibling **raw</p>');

    const settledHtml = renderToHtml(decoded.value, {
      markdownStreaming: closeMarkdownStream(active, 'reply-1'),
    });
    expect(settledHtml).toBe(defaultHtml);
  });
});
