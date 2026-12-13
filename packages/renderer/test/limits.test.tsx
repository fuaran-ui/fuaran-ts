// ============================================================================
//  §21 amplification, cycle, cumulative Skeleton.rows, and depth limits on React
//  <FuaranRenderer> and in-process binding evaluation.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MAX_NODE_DEPTH, MAX_SKELETON_ROWS, type Binding } from '@fuaran-ui/schema';
import { decodeNode } from '@fuaran-ui/ops';

import { FuaranRenderer, permissiveEgress, resolve } from '../src/index.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const renderLimit = (name: string): string => {
  const raw = readFileSync(join(wireCorpusRoot(), 'limits', name), 'utf8');
  const decoded = decodeNode(raw);
  if (!decoded.ok) throw new Error(`decode failed for ${name}: ${JSON.stringify(decoded.error)}`);
  return renderToStaticMarkup(
    <FuaranRenderer tree={decoded.value} egressPolicy={permissiveEgress} />,
  );
};

describe('§21 amplification, cycle, cumulative Skeleton, and depth bounds (React)', () => {
  it('halts exponential FragmentRef DAGs at MaxNodes and renders within-budget DAGs', () => {
    const overHtml = renderLimit('fragment-dag-explosion.json');
    expect(overHtml).toContain('data-fuaran-fragment-budget="exceeded"');
    const okHtml = renderLimit('fragment-dag-within-budget.json');
    expect(okHtml).not.toContain('data-fuaran-fragment-budget');
    expect(okHtml).toContain('leaf');
  });

  it('halts mutual FragmentRef cycles cleanly', () => {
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
