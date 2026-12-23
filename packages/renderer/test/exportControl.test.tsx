// ============================================================================
//  @fuaran-ui/renderer — the client's export control (Phase 3059).
//
//  An `exportable` grid or chart, under a policy that honours it, sits beside
//  the reference client's export control: a `fuaran-grid-exportable` wrapper
//  holding the node and a `fuaran-grid-export` button whose accessible name and
//  title state the scope (`ElementPlan.VisPlan.exportButton`). The file is
//  written by `readerExport.ts` when the reader asks, and the gate is consulted
//  then (descriptor `Export`), as the reference client consults it. A host that
//  refuses export (`readerExport: 'Refuse'`) gets the node alone.
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { sortedRows, tableModel } from '@fuaran-ui/charts';
import { decodeNode } from '@fuaran-ui/ops';
import type { Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';

import {
  type ActionDescriptor,
  type BindingSources,
  FuaranRenderer,
  type FuaranRuntime,
  type ReaderExportPolicy,
  chartLowerSpecOf,
  chartRecords,
  csvDataUrl,
  csvDocument,
  exportFilename,
  gridRecords,
} from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.restoreAllMocks();
});

const decode = (wire: string): Node<unknown> => {
  const decoded = decodeNode(wire);
  if (!decoded.ok) throw new Error(`decode failed: ${JSON.stringify(decoded.error)}`);
  return decoded.value;
};

const revenueRows = [
  { quarter: 'Q2', revenue: 150 },
  { quarter: 'Q1', revenue: 120 },
];

const chartNode = (exportable: boolean): Node<never> => ({
  id: nodeId('takings'),
  kind: {
    kind: 'Visualisation',
    visualisation: {
      kind: 'Chart',
      spec: {
        source: { kind: 'Static', value: revenueRows },
        kind: 'Bar',
        xField: 'quarter',
        yFields: ['revenue'],
        sortBy: { field: 'revenue', direction: 'asc' },
        stacked: false,
        orientation: 'Vertical',
        normalized: false,
        markers: false,
        showNavigator: false,
        handles: [],
        regions: [],
        exportable,
      },
    },
  },
  state: defaults.stateBehaviour<never>(),
  style: defaults.style,
});

const settlements = [
  { reference: 'S-2', amount: 40 },
  { reference: 'S-1', amount: 1250.5 },
];

const gridWire =
  '{"id":"settled","kind":{"$type":"DataGrid","columns":[{"field":"reference","kind":{"$type":"Text"},"label":"Reference"},' +
  '{"field":"amount","kind":{"$type":"Numeric"},"label":"Amount"}],"exportable":true,"rowKeyField":"reference",' +
  '"source":{"$type":"Query","name":"settlements"}}}';

const staticWire =
  '{"id":"terms","kind":{"$type":"DataGrid","columns":[],"exportable":true,"source":{"$type":"Static","value":[]},' +
  '"staticRows":{"headers":["Term","Definition"],"rows":[["MVU","Model-View-Update"],["DSL","Domain-specific language"]]}}}';

const gridSources: BindingSources = { queryResults: { settlements } };

/** The reference client's control, `ElementPlan.VisPlan.exportButton`. */
const button = (label: string): string =>
  `<button class="fuaran-grid-export" type="button" aria-label="${label}" title="${label}">Export CSV</button>`;

/** A node's markup inside the renderer's node wrapper. */
const inner = (html: string): string =>
  html.slice(html.indexOf('>') + 1, html.lastIndexOf('</div>'));

const markup = (
  tree: Node<unknown>,
  sources: BindingSources = {},
  readerExport?: ReaderExportPolicy,
): string =>
  renderToStaticMarkup(
    <FuaranRenderer
      tree={tree}
      sources={sources}
      {...(readerExport !== undefined ? { readerExport } : {})}
    />,
  );

const mount = async (
  tree: Node<unknown>,
  runtime: FuaranRuntime,
  sources: BindingSources = {},
): Promise<HTMLDivElement> => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<FuaranRenderer tree={tree} runtime={runtime} sources={sources} />);
  });
  return container;
};

/** Every anchor the control hands the reader: its href and its download name. */
const capturedDownloads = (): { href: string | null; download: string | null }[] => {
  const seen: { href: string | null; download: string | null }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    seen.push({ href: this.getAttribute('href'), download: this.getAttribute('download') });
  });
  return seen;
};

describe('the client export control (Phase 3059)', () => {
  it('draws an exportable chart beside the reference client control, naming its rows', () => {
    const html = inner(markup(chartNode(true)));
    // The wrapped node is the chart as it renders without the control.
    expect(html).toBe(
      `<div class="fuaran-grid-exportable">${inner(markup(chartNode(false)))}${button('Export 2 rows as CSV')}</div>`,
    );
  });

  it('draws a bound grid and a static grid beside theirs', () => {
    const grid = inner(markup(decode(gridWire), gridSources));
    expect(grid.startsWith('<div class="fuaran-grid-exportable"><table class="fuaran-grid">')).toBe(
      true,
    );
    expect(grid.endsWith(`</table>${button('Export 2 rows as CSV')}</div>`)).toBe(true);
    const table = inner(markup(decode(staticWire)));
    expect(
      table.startsWith('<div class="fuaran-grid-exportable"><table class="fuaran-table">'),
    ).toBe(true);
    expect(table.endsWith(`</table>${button('Export 2 rows as CSV')}</div>`)).toBe(true);
  });

  it('draws no control under a host that refuses export, nor for an undeclared node', () => {
    expect(markup(chartNode(true), {}, 'Refuse')).toBe(markup(chartNode(false)));
    expect(markup(decode(gridWire), gridSources, 'Refuse')).not.toContain('fuaran-grid-export');
    expect(markup(decode(staticWire), {}, 'Refuse')).not.toContain('fuaran-grid-export');
    expect(markup(chartNode(false))).not.toContain('fuaran-grid-export');
  });

  it("hands the reader the chart's file, in drawing order, through the gate", async () => {
    const downloads = capturedDownloads();
    const asked: ActionDescriptor[] = [];
    const el = await mount(chartNode(true), {
      canDispatch: (d) => {
        asked.push(d);
        return true;
      },
    });
    await act(async () => el.querySelector<HTMLButtonElement>('.fuaran-grid-export')!.click());
    const node = chartNode(true);
    const spec =
      node.kind.kind === 'Visualisation' && node.kind.visualisation.kind === 'Chart'
        ? chartLowerSpecOf(node.kind.visualisation.spec, [])
        : undefined;
    const file = chartRecords(
      spec!,
      tableModel(spec!, revenueRows),
      sortedRows(spec!, revenueRows),
    )!;
    expect(asked).toEqual([{ kind: 'Export', nodeId: 'takings' }]);
    expect(downloads).toEqual([
      { href: csvDataUrl(csvDocument(file[0], file[1])), download: exportFilename('takings') },
    ]);
    // Drawing order: the declared ascending sort puts Q1 first.
    expect(file[1].map((r) => r[0])).toEqual(['Q1', 'Q2']);
  });

  it("hands the reader the grid's file, and a refusing gate hands over nothing", async () => {
    const downloads = capturedDownloads();
    const warn = vi.fn();
    const allowed = await mount(decode(gridWire), { canDispatch: () => true }, gridSources);
    await act(async () => allowed.querySelector<HTMLButtonElement>('.fuaran-grid-export')!.click());
    const tree = decode(gridWire);
    const columns =
      tree.kind.kind === 'Visualisation' && tree.kind.visualisation.kind === 'Grid'
        ? tree.kind.visualisation.spec.columns
        : [];
    const [headers, rows] = gridRecords('', columns, settlements);
    expect(downloads).toEqual([
      { href: csvDataUrl(csvDocument(headers, rows)), download: exportFilename('settled') },
    ]);

    act(() => root!.unmount());
    container?.remove();
    root = undefined;
    const refused = await mount(decode(gridWire), { canDispatch: () => false, warn }, gridSources);
    await act(async () => refused.querySelector<HTMLButtonElement>('.fuaran-grid-export')!.click());
    expect(downloads).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith('dispatch denied by policy gate: Export(settled)');
  });
});
