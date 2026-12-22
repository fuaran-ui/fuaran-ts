// ============================================================================
//  @fuaran-ui/renderer — stored page rendering (`<FuaranPageRenderer>`),
//  Phase 2553 (WIRE_FORMAT.md §32).
//
//  Verifies:
//   - a decoded `PageDocument` renders with host-supplied resolvers filling
//     query-bound sources (and language-tier projections computed over them);
//   - a refused resolution renders a named refusal block (never blank or zero);
//   - an absent resolution renders a named unavailable block (never blank or
//     zero);
//   - async resolvers + parameter-change re-resolution work cleanly;
//   - verified rendering against real ECDSA P-256 vectors from the corpus
//     refuses NoKey / ForeignKey / Drift / BadSignature with named blocks.
// ============================================================================

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { afterEach, describe, expect, it } from 'vitest';

import {
  decodePageDocument,
  decodeSignedPage,
  ecdsaP256ClaimVerifier,
  type KeyDirectoryEntry,
} from '@fuaran-ui/ops';

import {
  FuaranPageRenderer,
  resolvePageSources,
  resolvePageSourcesSync,
  type PageResolvers,
  type SyncPageResolvers,
} from '../src/index.js';
import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const corpusRoot = wireCorpusRoot();
const vectorsFile = join(corpusRoot, 'page-document', 'page-document-vectors.json');
const attestationFile = join(corpusRoot, 'attestation', 'page-corpus.json');

interface PageVectors {
  readonly accept: readonly { readonly id: string; readonly canonical: string }[];
}

const pageVectors = JSON.parse(readFileSync(vectorsFile, 'utf8')) as PageVectors;
const byId = (id: string) => {
  const entry = pageVectors.accept.find((v) => v.id === id);
  if (entry === undefined) throw new Error(`missing accept vector '${id}'`);
  const decoded = decodePageDocument(entry.canonical);
  if (!decoded.ok) throw new Error(`failed to decode '${id}': ${JSON.stringify(decoded.error)}`);
  return decoded.value;
};

let container: HTMLDivElement | undefined;
let root: Root | undefined;

const mount = (el: React.ReactElement): HTMLDivElement => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(el);
  });
  return container;
};

afterEach(() => {
  if (root !== undefined) {
    act(() => {
      root!.unmount();
    });
    root = undefined;
  }
  if (container !== undefined) {
    container.remove();
    container = undefined;
  }
});

describe('<FuaranPageRenderer> — stored page rendering with host resolvers', () => {
  it('renders a presentation page with one resolver answering and one refusing (named block, never blank or zero)', () => {
    const page = byId('presentation-page');
    const resolvers: SyncPageResolvers = {
      presentation: (key) => {
        if (key === 'revenue-today') return { ok: true, value: 4250 };
        return { ok: false, reason: 'store warehouse offline' };
      },
    };

    const el = mount(<FuaranPageRenderer page={page} resolvers={resolvers} />);

    // Answering source renders its value.
    const metricEl = el.querySelector('[data-fuaran-node-id="revenue-today"]');
    expect(metricEl?.textContent).toContain('4250');

    // Refused source renders a named alert block naming the source and reason — never blank or 0.
    const chartEl = el.querySelector('[data-fuaran-node-id="revenue-trend"]');
    expect(chartEl).not.toBeNull();
    const alert = chartEl!.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain("Source 'revenue-by-store-30d' refused");
    expect(alert!.textContent).toContain('store warehouse offline');
    expect(chartEl!.querySelector('.fuaran-chart-ssr-placeholder')).toBeNull();
  });

  it('renders an absent resolution (no resolver registered) as a named unavailable block, never blank or zero', () => {
    const page = byId('presentation-page');
    const el = mount(<FuaranPageRenderer page={page} resolvers={{}} />);

    const metricEl = el.querySelector('[data-fuaran-node-id="revenue-today"]');
    const metricAlert = metricEl?.querySelector('[role="alert"]');
    expect(metricAlert).not.toBeNull();
    expect(metricAlert!.textContent).toContain("Source 'revenue-today' unavailable");
    expect(metricEl!.textContent).not.toContain('—');

    const chartEl = el.querySelector('[data-fuaran-node-id="revenue-trend"]');
    const chartAlert = chartEl?.querySelector('[role="alert"]');
    expect(chartAlert).not.toBeNull();
    expect(chartAlert!.textContent).toContain("Source 'revenue-by-store-30d' unavailable");
  });

  it('renders a projection page, computing sum / distinct / difference projections over host rows', () => {
    const page = byId('projection-page');
    const resolvers: SyncPageResolvers = {
      presentation: (key) => {
        if (key === 'breakdown') {
          return {
            ok: true,
            columns: ['subject', 'revenue'],
            value: [
              { subject: 'north', revenue: 120 },
              { subject: 'south', revenue: 5 },
              { subject: 'east', revenue: 42.5 },
            ],
          };
        }
        return {
          ok: true,
          columns: ['subject', '2026-10-29', '2026-10-30'],
          value: [
            { subject: 'north', '2026-10-29': 100, '2026-10-30': 120 },
            { subject: 'south', '2026-10-29': 0, '2026-10-30': 5 },
          ],
        };
      },
    };

    const resolved = resolvePageSourcesSync(page, resolvers);
    expect(resolved.queryResults['headline-total']).toBe(167.5);
    expect(resolved.queryResults['stores']).toEqual([{ subject: 'north' }, { subject: 'south' }]);

    const el = mount(<FuaranPageRenderer page={page} resolvers={resolvers} />);
    const headline = el.querySelector('[data-fuaran-node-id="headline"]');
    expect(headline?.textContent).toContain('167.5');

    const legend = el.querySelector('[data-fuaran-node-id="legend"]');
    expect(legend?.textContent).toContain('north');
    expect(legend?.textContent).toContain('south');
  });

  it('cascades a refused source into a named refusal block on dependent projections', () => {
    const page = byId('projection-page');
    const resolvers: SyncPageResolvers = {
      presentation: (key) => {
        if (key === 'breakdown') return { ok: false, reason: 'quota exceeded' };
        return {
          ok: true,
          columns: ['subject', '2026-10-29', '2026-10-30'],
          value: [{ subject: 'north', '2026-10-29': 100, '2026-10-30': 120 }],
        };
      },
    };

    const el = mount(<FuaranPageRenderer page={page} resolvers={resolvers} />);
    const headline = el.querySelector('[data-fuaran-node-id="headline"]');
    const alert = headline?.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain("Source 'headline-total' refused");
    expect(alert!.textContent).toContain('quota exceeded');
  });

  it('supports async resolvers and re-resolves dependent requests on parameter change', async () => {
    const page = byId('presentation-page');
    const calls: string[] = [];
    const resolvers: PageResolvers = {
      presentation: async (key, _req, ctx) => {
        calls.push(`${key}:${String(ctx.state['range'] ?? 'default')}`);
        if (key === 'revenue-today') return { ok: true, value: 99 };
        return {
          ok: true,
          value: [{ day: '2026-10-30', revenue: ctx.state['range'] === '7d' ? 7 : 30, orders: 1 }],
        };
      },
    };

    const first = await resolvePageSources(page, resolvers, {
      state: { range: '30d' },
      filters: {},
    });
    expect(first.queryResults['revenue-today']).toBe(99);

    const el = mount(
      <FuaranPageRenderer
        page={page}
        resolvers={resolvers}
        sources={{ state: { range: '30d' } }}
      />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(el.querySelector('[data-fuaran-node-id="revenue-today"]')?.textContent).toContain('99');

    calls.length = 0;
    await act(async () => {
      root!.render(
        <FuaranPageRenderer
          page={page}
          resolvers={resolvers}
          sources={{ state: { range: '7d' } }}
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    // Only the request depending on `range` re-resolved; `revenue-today` was not re-asked.
    expect(calls).toEqual(['revenue-by-store-30d:7d']);
  });
});

interface AttestationPageCorpus {
  readonly keys: readonly (KeyDirectoryEntry & { readonly name: string })[];
  readonly pages: readonly {
    readonly id: string;
    readonly document: string;
    readonly signed: string;
    readonly key?: string;
    readonly expect: string;
  }[];
}

describe.skipIf(!existsSync(attestationFile))(
  '<FuaranPageRenderer> — verified rendering against attestation/page-corpus.json',
  () => {
    const corpus = JSON.parse(readFileSync(attestationFile, 'utf8')) as AttestationPageCorpus;
    const keysByName = new Map(corpus.keys.map((k) => [k.name, k]));

    it('renders when the signature verifies, and refuses NoKey / ForeignKey / Drift / BadSignature with named blocks', async () => {
      for (const id of [
        'accept-presentation-page',
        'refuse-no-key',
        'refuse-foreign-key',
        'refuse-drift',
        'refuse-forged-signature',
      ]) {
        const vec = corpus.pages.find((p) => p.id === id)!;
        const doc = decodePageDocument(vec.document);
        const signed = decodeSignedPage(vec.signed);
        if (!doc.ok || !signed.ok) throw new Error(`corpus vector '${id}' failed decode`);
        const pubKey = vec.key !== undefined ? keysByName.get(vec.key) : undefined;

        let settled!: () => void;
        const done = new Promise<void>((resolve) => {
          settled = resolve;
        });

        const el = mount(
          <FuaranPageRenderer
            page={doc.value}
            signed={signed.value}
            publicKey={pubKey}
            verifier={ecdsaP256ClaimVerifier}
            onVerified={() => settled()}
            resolvers={{
              presentation: (key) =>
                key === 'revenue-today'
                  ? { ok: true, value: 1234 }
                  : { ok: true, value: [{ day: '2026-10-30', revenue: 10, orders: 2 }] },
            }}
          />,
        );

        await act(async () => {
          await done;
        });

        if (vec.expect === 'Verified') {
          expect(el.querySelector('[data-fuaran-page-refusal]')).toBeNull();
          expect(el.querySelector('[data-fuaran-node-id="revenue-today"]')?.textContent).toContain(
            '1234',
          );
        } else {
          const refusalEl = el.querySelector('[data-fuaran-page-refusal]');
          expect(refusalEl, `${id} should render a named refusal`).not.toBeNull();
          expect(refusalEl!.getAttribute('data-fuaran-page-refusal')).toBe(vec.expect);
          expect(el.querySelector('[data-fuaran-node-id="revenue-today"]')).toBeNull();
        }

        act(() => {
          root!.unmount();
        });
        root = undefined;
        container!.remove();
        container = undefined;
      }
    });
  },
);
