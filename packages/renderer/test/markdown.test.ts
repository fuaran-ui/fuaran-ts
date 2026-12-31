// ============================================================================
//  Deterministic GFM markdown renderer — cross-host conformance gate (Phase 292).
//
//  Loads the workspace-root corpus wire-format-fixtures/markdown/corpus.json and
//  asserts the TS renderer (`toHtml`) reproduces every `source → html` pair
//  byte-for-byte. The F# reference renderer emits the corpus; this is Leg B of
//  the §11.1-style cross-host gate (`TS == corpus`), which together with the F#
//  and Python legs proves `F# == TS == Py`. Replaces the old npm `marked` path.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MAX_MARKDOWN_DEPTH } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { fuaran } from '@fuaran-ui/ui';

import {
  allowOrigin,
  denyNonLocalEgress,
  permissiveEgress,
  type EgressPolicy,
} from '../src/egress.js';
import {
  closeMarkdownStream,
  isMarkdownStreaming,
  markMarkdownStreaming,
  stabiliseStreamingTail,
  toHtml,
  toHtmlCited,
  toHtmlWithEgress,
  trackStreamingOp,
} from '../src/markdown.js';
import { FuaranRenderer } from '../src/Renderer.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const corpusPath = join(wireCorpusRoot(), 'markdown', 'corpus.json');

interface Fixture {
  id: string;
  description: string;
  source: string;
  html: string;
  /** WIRE_FORMAT §14.1 — the destination policy the render is performed under. */
  policy?: string;
  /** WIRE_FORMAT §3.6.32 — the figures the text cites. */
  citations?: readonly { name: string; reference: string; label?: string }[];
}

const corpus = JSON.parse(readFileSync(corpusPath, 'utf8')) as { fixtures: Fixture[] };

/**
 * The named policies of WIRE_FORMAT §14.1, CONSTRUCTED here. The corpus never
 * carries a policy as data, because a policy that can arrive as data is one a
 * hostile emission can widen.
 *
 * An UNKNOWN name throws rather than falling back: a silent fallback to the
 * permissive policy would turn a fixture this host cannot evaluate into one it
 * appears to pass.
 */
const policyByName = (name: string | undefined): EgressPolicy => {
  switch (name ?? 'permissive') {
    case 'permissive':
      return permissiveEgress;
    case 'denyNonLocal':
      return denyNonLocalEgress;
    case 'declaredExample':
      return allowOrigin(
        { match: 'suffix', host: 'docs.example' },
        ['hyperlink'],
        allowOrigin({ match: 'exact', host: 'cdn.example' }, ['media'], denyNonLocalEgress),
      );
    default:
      throw new Error(`markdown corpus names a policy this host does not construct: '${name}'`);
  }
};

describe('deterministic GFM markdown renderer — corpus parity', () => {
  it('corpus is non-empty', () => {
    expect(corpus.fixtures.length).toBeGreaterThan(0);
  });

  it('the corpus exercises the destination policy', () => {
    // A guard on the CORPUS rather than the renderer: without a policied fixture
    // every assertion below runs on the permissive path, and this gate would be
    // green on a host that never implemented §14.1 at all.
    expect(
      corpus.fixtures.filter((f) => f.policy !== undefined && f.policy !== 'permissive').length,
    ).toBeGreaterThan(0);
  });

  it.each(corpus.fixtures.map((f) => [f.id, f] as const))(
    '%s — TS render is byte-identical to the corpus',
    (_id, f) => {
      expect(toHtmlCited(policyByName(f.policy), f.citations ?? [], f.source)).toBe(f.html);
    },
  );

  it.each(
    corpus.fixtures
      .filter((f) => (f.policy ?? 'permissive') === 'permissive' && f.citations === undefined)
      .map((f) => [f.id, f] as const),
  )('%s — the pure toHtml IS the permissive case', (_id, f) => {
    expect(toHtml(f.source)).toBe(f.html);
  });
});

const countOccurrences = (needle: string, haystack: string): number => {
  let count = 0;
  let pos = 0;
  while (true) {
    const found = haystack.indexOf(needle, pos);
    if (found < 0) return count;
    count++;
    pos = found + needle.length;
  }
};

describe('deterministic GFM markdown renderer — §21.10 adversarial limits & O(N)', () => {
  it('caps blockquotes, lists, links, and deep emphasis cleanly', () => {
    const bq = '> '.repeat(64) + 'leaf';
    const bqHtml = toHtml(bq);
    expect(countOccurrences('<blockquote>', bqHtml)).toBeLessThanOrEqual(MAX_MARKDOWN_DEPTH);
    expect(bqHtml).toContain('leaf');

    const lists = Array.from({ length: 64 }, (_, i) => `${'  '.repeat(i)}- item`).join('\n');
    const listHtml = toHtml(lists);
    expect(countOccurrences('<ul>', listHtml)).toBeLessThanOrEqual(MAX_MARKDOWN_DEPTH);
    expect(listHtml).toContain('item');

    const links = '['.repeat(64) + 'leaf' + '](https://example.test)'.repeat(64);
    const linkHtml = toHtml(links);
    expect(countOccurrences('<a ', linkHtml)).toBeLessThanOrEqual(MAX_MARKDOWN_DEPTH);
    expect(linkHtml).toContain('leaf');

    const deepEmph = '*a '.repeat(2000) + 'core' + ' a*'.repeat(2000);
    const t0 = performance.now();
    const emphHtml = toHtml(deepEmph);
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(emphHtml).toContain('core');
  });

  it('renders shared wire-format-fixtures/limits/markdown-adversarial.json in O(N) & depth caps', () => {
    const raw = JSON.parse(
      readFileSync(join(wireCorpusRoot(), 'limits', 'markdown-adversarial.json'), 'utf8'),
    ) as {
      cases: Array<{
        id: string;
        kind: string;
        source: string;
        mustContain?: string;
        tagName?: string;
        maxTagCount?: number;
      }>;
    };
    for (const item of raw.cases) {
      const t0 = performance.now();
      const html = toHtml(item.source);
      expect(performance.now() - t0).toBeLessThan(2000);
      if (item.mustContain !== undefined) {
        if (item.id.includes('angles')) {
          expect(html).toContain('&lt;a');
        } else {
          expect(html).toContain(item.mustContain);
        }
      }
      if (item.kind.startsWith('nesting-') && item.kind !== 'nesting-emphasis' && item.tagName) {
        const openTag = item.tagName === 'a' ? '<a ' : `<${item.tagName}>`;
        expect(countOccurrences(openTag, html)).toBeLessThanOrEqual(item.maxTagCount!);
      }
    }
  });
});

interface StreamingFixture {
  id: string;
  description: string;
  streamOpen: boolean;
  policy: string;
  source: string;
  stabilised: string;
  html: string;
}

const streamingCorpusPath = join(wireCorpusRoot(), 'markdown-streaming', 'manifest.json');
const streamingCorpus = JSON.parse(readFileSync(streamingCorpusPath, 'utf8')) as {
  fixtures: StreamingFixture[];
};

describe('streaming Markdown tail stabilisation — WIRE_FORMAT §14.2 corpus parity (Phase 3349)', () => {
  it('streaming corpus is non-empty and covers open, settled, and policied fixtures', () => {
    expect(streamingCorpus.fixtures.length).toBeGreaterThan(0);
    expect(streamingCorpus.fixtures.filter((f) => f.streamOpen).length).toBeGreaterThan(0);
    expect(streamingCorpus.fixtures.filter((f) => !f.streamOpen).length).toBeGreaterThan(0);
    expect(
      streamingCorpus.fixtures.filter((f) => f.policy !== 'permissive').length,
    ).toBeGreaterThan(0);
  });

  it.each(streamingCorpus.fixtures.map((f) => [f.id, f] as const))(
    '%s — TS stabiliseStreamingTail + HTML match corpus byte-for-byte',
    (_id, f) => {
      const actualStabilised = stabiliseStreamingTail(f.source, f.streamOpen);
      expect(actualStabilised).toBe(f.stabilised);
      const actualHtml = toHtmlWithEgress(policyByName(f.policy), actualStabilised);
      expect(actualHtml).toBe(f.html);
      if (!f.streamOpen) expect(actualStabilised).toBe(f.source);
    },
  );

  it('tracks in-flight AppendText ops and renders only active Markdown nodes with tail stabilisation', () => {
    const reply1 = fuaran.markdown('reply-1', 'Hello **world');
    const reply2 = fuaran.markdown('reply-2', 'Sibling **raw');
    const tree = fuaran.stack({ id: 'root', children: [reply1, reply2] });

    const active = trackStreamingOp('Off', {
      kind: 'Batch',
      ops: [{ kind: 'AppendText', target: 'reply-1' }],
    });
    expect(isMarkdownStreaming(active, 'reply-1')).toBe(true);
    expect(isMarkdownStreaming(active, 'reply-2')).toBe(false);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      act(() => {
        root.render(createElement(FuaranRenderer, { tree, markdownStreaming: active }));
      });
      expect(container.innerHTML).toContain('<strong>world</strong>');
      expect(container.innerHTML).toContain('Sibling **raw');

      const closed = closeMarkdownStream(active, 'reply-1');
      expect(closed).toBe('Off');
      act(() => {
        root.render(createElement(FuaranRenderer, { tree, markdownStreaming: closed }));
      });
      expect(container.innerHTML).toContain('Hello **world');
      expect(container.innerHTML).not.toContain('<strong>world</strong>');

      const marked = markMarkdownStreaming('Off', 'reply-2');
      expect(isMarkdownStreaming(marked, 'reply-2')).toBe(true);
      expect(stabiliseStreamingTail('***both', true)).toBe('***both***');
      expect(stabiliseStreamingTail('***both*', true)).toBe('***both***');
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  });

  it('runs in linear O(N) time on adversarial streaming tails', () => {
    const inputs = [
      '*'.repeat(20_000) + 'tail',
      '['.repeat(20_000) + 'tail',
      'x ' + '`'.repeat(20_000) + 'tail',
      '**_~~a '.repeat(5_000),
    ];
    for (const src of inputs) {
      const t0 = performance.now();
      const out = stabiliseStreamingTail(src, true);
      expect(performance.now() - t0).toBeLessThan(1500);
      expect(out.length).toBeGreaterThan(0);
    }
  });
});
