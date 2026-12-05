// ============================================================================
//  Phase 2976 — a derived chart draws its series in the column order its source
//  states (WIRE_FORMAT §3.6.29), on the string server renderer.
//
//  A chart whose `yFields` is empty reads its series off its rows. Rows read off
//  a TABLE keep the table's column order — a `Transform` result, or a `Query`
//  whose host-fed value is canonical columnar data — and the legend, the colours
//  and the accessible summary follow it. Rows supplied as row objects state no
//  order, and the series stay Ordinal.
// ============================================================================

import { describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';

import type { BindingSources } from '../src/bindings.js';
import { renderToHtml } from '../src/index.js';

const table =
  '{"columns":{"day":{"validity":[true,true],"values":["2026-10-29","2026-10-30"]},' +
  '"store-a":{"validity":[true,true],"values":[76,90]},' +
  '"store-b":{"validity":[true,true],"values":[52,61]},' +
  '"store-c":{"validity":[true,true],"values":[132,128]}},' +
  '"schema":[{"name":"day","type":"string"},{"name":"store-c","type":"float"},' +
  '{"name":"store-a","type":"float"},{"name":"store-b","type":"float"}]}';

const chart = (source: string) => {
  const decoded = decodeNode(
    `{"id":"trend","kind":{"$type":"Chart","kind":"Line","source":${source},` +
      `"title":"Revenue by store","xField":"day","yFields":[]}}`,
  );
  if (!decoded.ok) throw new Error(JSON.stringify(decoded.error));
  return decoded.value;
};

const order = (html: string): string[] =>
  ['store-a', 'store-b', 'store-c'].sort((a, b) => html.indexOf(a) - html.indexOf(b));

describe('a derived chart follows the order its source states (Phase 2976)', () => {
  it('a Transform over a table draws its series in the schema order', () => {
    const html = renderToHtml(chart(`{"$type":"Transform","pipeline":[],"source":${table}}`), {
      sources: {} as BindingSources,
    });
    expect(html).toContain('store-c');
    expect(order(html)).toEqual(['store-c', 'store-a', 'store-b']);
  });

  it('a Query whose host-fed value is a table draws its series in the schema order', () => {
    const html = renderToHtml(chart('{"$type":"Query","name":"trend"}'), {
      sources: { queryResults: { trend: JSON.parse(table) } } as BindingSources,
    });
    expect(order(html)).toEqual(['store-c', 'store-a', 'store-b']);
  });

  it('a Query fed row objects states no order: Ordinal, as before', () => {
    const rows = [
      { day: '2026-10-29', 'store-c': 132, 'store-a': 76, 'store-b': 52 },
      { day: '2026-10-30', 'store-c': 128, 'store-a': 90, 'store-b': 61 },
    ];
    const html = renderToHtml(chart('{"$type":"Query","name":"trend"}'), {
      sources: { queryResults: { trend: rows } } as BindingSources,
    });
    expect(order(html)).toEqual(['store-a', 'store-b', 'store-c']);
  });
});
