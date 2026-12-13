// ============================================================================
//  Phase 2875 — Client host render test for the row layout, table wrapping,
//  and unified control-label fixture, paired with fuaran.css checks.
// ============================================================================

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { column, defaults, filterField, fuaran, nodeId, type Node } from '@fuaran-ui/ui';

import { FuaranRenderer } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const cssPath = join(here, '..', 'css', 'fuaran.css');

const LONG_TOKEN =
  'https://artifacts.example.org/deployments/2026-12-13/releases/v0.116.0/sha256_0123456789abcdef0123456789abcdef0123456789abcdef/manifest.json';

interface GridRow {
  readonly id: string;
  readonly status: string;
  readonly token: string;
}

const textNode = (id: string, value: string): Node<never> => ({
  id: nodeId(id),
  kind: { kind: 'Display', display: { kind: 'Text', spec: { text: { kind: 'Literal', value } } } },
  state: defaults.stateBehaviour<never>(),
  style: defaults.style,
});

const buildFixtureTree = () => {
  const inlineRow = fuaran.stack({
    id: 'row-inline',
    orientation: 'Horizontal',
    children: [
      fuaran.badge({ id: 'row-badge', label: 'Active', variant: 'Brand' }),
      textNode('row-text', 'Deployment ready'),
      fuaran.button({
        id: 'row-btn',
        label: 'Deploy',
        variant: 'Primary',
        onClick: { kind: 'Notify', channel: 'deploy', payload: '' },
      }),
    ],
  });

  const unequalCardsRow = fuaran.stack({
    id: 'row-cards',
    orientation: 'Horizontal',
    children: [
      fuaran.card({
        id: 'card-short',
        heading: 'Short Card',
        children: [textNode('short-body', 'One line.')],
      }),
      fuaran.card({
        id: 'card-tall',
        heading: 'Tall Card',
        children: [
          textNode('tall-1', 'Line 1.'),
          textNode('tall-2', 'Line 2.'),
          textNode('tall-3', 'Line 3.'),
          textNode('tall-4', 'Line 4.'),
        ],
      }),
    ],
  });

  const staticTable = fuaran.table({
    id: 'tbl-static',
    headers: ['Service', 'Artifact', 'Status'],
    rows: [['gateway', LONG_TOKEN, 'OK']],
  });

  const boundGrid = fuaran.grid<GridRow, never>({
    id: 'tbl-grid',
    rowKey: (r) => r.id,
    source: { kind: 'Static', value: [{ id: 'r1', status: 'Active', token: LONG_TOKEN }] },
    columns: [
      column.withTonedPill(
        'status',
        { Active: 'Success' },
        'Default',
        column.text('Status', (r) => r.status),
      ),
      column.text('Artifact', (r) => r.token),
      {
        label: 'Action',
        value: (r) => ({ kind: 'Text', value: r.id }),
        format: { kind: 'None' },
        kind: {
          kind: 'Button',
          label: { kind: 'Literal', value: 'Inspect' },
          onClick: () => ({ kind: 'Notify', channel: 'inspect', payload: '' }),
        },
        width: { kind: 'Auto' },
      },
    ],
  });

  const controlsColumn = fuaran.stack({
    id: 'controls-col',
    orientation: 'Vertical',
    children: [
      fuaran.select({
        id: 'ctrl-select',
        label: 'Select control',
        source: {
          kind: 'Static',
          value: [{ value: 'prod', label: { kind: 'Literal', value: 'Production' } }],
        },
        value: { kind: 'Static', value: undefined },
      }),
      fuaran.filters({
        id: 'ctrl-filters',
        filters: [
          {
            name: 'chip',
            label: { kind: 'Literal', value: 'Chip filter' },
            field: filterField.text('chip'),
          },
        ],
      }),
      fuaran.form({
        id: 'ctrl-form',
        submitLabel: 'Submit',
        onSubmit: { kind: 'Notify', channel: 'submit', payload: '' },
        fields: [
          {
            id: 'ctrl-checkbox',
            label: { kind: 'Literal', value: 'Checkbox control' },
            required: false,
            kind: {
              kind: 'Checkbox',
              value: { kind: 'State', key: 'ctrl-checkbox', defaultValue: false },
            },
          },
          {
            id: 'ctrl-text',
            label: { kind: 'Literal', value: 'Text field control' },
            required: false,
            kind: { kind: 'Text', value: { kind: 'State', key: 'ctrl-text', defaultValue: '' } },
          },
        ],
      }),
      fuaran.fileUpload({
        id: 'ctrl-upload',
        label: 'Upload control',
      }),
    ],
  });

  return fuaran.dashboard({
    id: 'fixture-root',
    children: [
      inlineRow,
      unequalCardsRow,
      fuaran.card({ id: 'card-static', heading: 'Static Table', children: [staticTable] }),
      fuaran.card({ id: 'card-grid', heading: 'Bound Grid', children: [boundGrid] }),
      fuaran.card({ id: 'card-controls', heading: 'Controls', children: [controlsColumn] }),
    ],
  });
};

describe('Phase 2875 — Client row layout, table wrapping, and control-label fixture', () => {
  it('renders inline row, unequal cards row, static table, bound grid, and all labelled controls', () => {
    const html = renderToStaticMarkup(<FuaranRenderer tree={buildFixtureTree()} />);

    expect(html).toContain('fuaran-layout-stack fuaran-stack-horizontal');
    expect(html).toContain('fuaran-kind-badge');
    expect(html).toContain('fuaran-kind-text');
    expect(html).toContain('fuaran-kind-button');
    expect(html).toContain('fuaran-box-section');
    expect(html).toContain('fuaran-surface-region');
    expect(html).toContain('fuaran-appearance-outline');

    expect(html).toContain('class="fuaran-table"');
    expect(html).toContain('class="fuaran-table-cell"');
    expect(html).toContain('class="fuaran-grid"');
    expect(html).toContain('class="fuaran-grid-cell"');
    expect(html).toContain(LONG_TOKEN);

    expect(html).toContain('class="fuaran-select-label"');
    expect(html).toContain('class="fuaran-filter-label"');
    expect(html).toContain('class="fuaran-form-label"');
    expect(html).toContain('class="fuaran-file-upload-label"');
  });

  it('bundles fuaran.css with row-baseline, table-wrap, and unified label rules', () => {
    const css = readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

    expect(css).toContain('align-items: baseline;');
    expect(css).toContain('table-layout: fixed;');
    expect(css).toContain('overflow-wrap: anywhere;');
    expect(css).toContain('vertical-align: baseline;');
    expect(css).toContain('.fuaran-grid-cell > .fuaran-node');
    expect(css).toContain('.fuaran-select-label,');
    expect(css).toContain('.fuaran-filter-label,');
    expect(css).toContain('.fuaran-file-upload-label');
  });
});
