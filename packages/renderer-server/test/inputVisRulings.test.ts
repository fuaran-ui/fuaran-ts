// ============================================================================
//  Phase 2384 — TS SSR host alignment with Phase 2290 rulings (R1–R18).
//
//  Pins the served HTML for input and visualisation kinds against the .NET
//  reference host's ElementPlan.InputPlan / VisPlan rulings.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';
import type { Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';

import { renderToHtml } from '../src/index.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const nodesDir = join(wireCorpusRoot(), 'nodes');

const renderFixture = (file: string): string => {
  const decoded = decodeNode(readFileSync(join(nodesDir, file), 'utf8'));
  if (!decoded.ok) throw new Error(`decode failed for ${file}: ${JSON.stringify(decoded.error)}`);
  return renderToHtml(decoded.value);
};

describe('Phase 2384 — R1 Button (inert SSR, no unwired cue, data-fuaran-commit)', () => {
  it('omits fuaran-button-unwired and the unwired tooltip on SSR', () => {
    const html = renderFixture('btn-1.json');
    expect(html).not.toContain('fuaran-button-unwired');
    expect(html).not.toContain('runtime substrate');
    expect(html).not.toContain('title=');
  });

  it('emits data-fuaran-commit when onClick is CommitLocal', () => {
    const html = renderToHtml(
      fuaran.button({
        id: 'apply',
        label: 'Apply',
        onClick: { kind: 'CommitLocal', nodeId: 'query-field' },
      }),
    );
    expect(html).toContain('data-fuaran-commit="query-field"');
    expect(html).not.toContain('fuaran-button-unwired');
  });
});

describe('Phase 2384 — R2 & R3 Select (single & multi selected options)', () => {
  it('R2 — marks the chosen option selected="selected" on single-select and optgroups', () => {
    const single = renderFixture('select-1.json');
    expect(single).toContain('<option value="uk" selected="selected">UK</option>');
    expect(single).not.toContain('<option value="" selected');

    const grouped = renderFixture('select-option-groups.json');
    expect(grouped).toContain('<option value="revenue-trend" selected="selected">Revenue</option>');

    const remainder = renderFixture('select-option-groups-remainder.json');
    expect(remainder).toContain('<option value="summary" selected="selected">Summary</option>');
  });

  it('R3 — marks every chosen option selected="selected" on multi-select with no placeholder', () => {
    const multi = renderFixture('multiselect-1.json');
    expect(multi).toContain(
      '<select class="fuaran-select-control" multiple><option value="red" selected="selected">Red</option><option value="green" selected="selected">Green</option></select>',
    );

    const closure = renderFixture('controls-closure.json');
    expect(closure).toContain('<option value="red" selected="selected">Red</option>');
  });
});

describe('Phase 2384 — R4, R5, R14 Form controls, markers, classes & rules', () => {
  it('R4 — every form control carries both id and data-fuaran-field', () => {
    const form = renderFixture('form-1.json');
    expect(form).toContain('id="name" data-fuaran-field="name"');
    expect(form).toContain('id="age" data-fuaran-field="age"');
    expect(form).toContain('id="agree" data-fuaran-field="agree"');
    expect(form).toContain('id="tier" data-fuaran-field="tier"');
    expect(form).toContain('id="notes" data-fuaran-field="notes"');

    const combobox = renderFixture('form-combobox-freetext.json');
    expect(combobox).toContain('id="tag" data-fuaran-field="tag"');

    const tokens = renderFixture('form-tokens-freetext.json');
    expect(tokens).toContain('id="labels" data-fuaran-field="labels"');

    const rating = renderFixture('form-rating.json');
    expect(rating).toContain('id="score" data-fuaran-field="score"');

    const curve = renderFixture('form-curve.json');
    expect(curve).toContain('id="response" data-fuaran-field="response"');

    const range = renderFixture('form-unvalued-textarea-ranges.json');
    expect(range).toContain('id="budget" data-fuaran-field="budget"');

    const dateRange = renderFixture('form-date-range.json');
    expect(dateRange).toContain('id="stay" data-fuaran-field="stay"');

    const segmented = renderFixture('form-segmented.json');
    expect(segmented).toContain(
      'id="metric" role="radiogroup" aria-orientation="horizontal" data-fuaran-field="metric"',
    );
    expect(segmented).toContain(
      '<fieldset class="fuaran-segmented-vertical" aria-orientation="vertical" data-fuaran-field="tier">',
    );
  });

  it('R5 — Color input carries fuaran-color-input', () => {
    const color = renderFixture('form-color.json');
    expect(color).toContain('class="fuaran-form-input fuaran-color-input"');
  });

  it('R5 refinement — rule constraint attributes ride every plain control', () => {
    const node = fuaran.form({
      id: 'f-rules',
      submitLabel: 'Save',
      onSubmit: { kind: 'CommitLocal', nodeId: 'save' },
      fields: [
        {
          id: 'num',
          label: { kind: 'Literal', value: 'Num' },
          required: false,
          kind: { kind: 'Number', value: { kind: 'Static', value: 1 } },
          rule: { minLength: 1, maxLength: 5, pattern: '[0-9]+' },
        },
        {
          id: 'rnum',
          label: { kind: 'Literal', value: 'RNum' },
          required: false,
          kind: {
            kind: 'RangedNumber',
            value: { kind: 'Static', value: 2 },
            constraints: { min: 0, max: 10 },
          },
          rule: {
            compare: { op: 'gt', against: { kind: 'State', key: 'num', defaultValue: 0 } },
          },
        },
        {
          id: 'dt',
          label: { kind: 'Literal', value: 'Date' },
          required: false,
          kind: {
            kind: 'DateTime',
            variant: 'Date',
            value: { kind: 'Static', value: '' },
            constraints: {},
          },
          rule: {
            minLength: 10,
            maxLength: 10,
            pattern: '\\d{4}-\\d{2}-\\d{2}',
            compare: { op: 'gte', against: { kind: 'State', key: 'start', defaultValue: '' } },
          },
        },
        {
          id: 'col',
          label: { kind: 'Literal', value: 'Col' },
          required: false,
          kind: { kind: 'Color', value: { kind: 'Static', value: '#112233' } },
          rule: { pattern: '#[0-9a-f]{6}' },
        },
      ],
    });
    const html = renderToHtml(node);
    expect(html).toContain(
      'type="number" id="num" data-fuaran-field="num" pattern="[0-9]+" minlength="1" maxlength="5"',
    );
    expect(html).toContain(
      'type="number" id="rnum" data-fuaran-field="rnum" data-fuaran-field-compare="gt:num"',
    );
    expect(html).toContain(
      'pattern="\\d{4}-\\d{2}-\\d{2}" minlength="10" maxlength="10" data-fuaran-field-compare="gte:start"',
    );
    expect(html).toContain('type="color" id="col" data-fuaran-field="col" pattern="#[0-9a-f]{6}"');
  });

  it('R14 — Form Choice field marks the chosen option (or placeholder when unset)', () => {
    const form = renderFixture('form-1.json');
    expect(form).toContain('<option value="basic" selected="selected">Basic</option>');

    const unset = renderFixture('form-declarative.json');
    expect(unset).toContain('<option value="" selected="selected">—</option>');
  });
});

describe('Phase 2384 — R7 & R9 Filters (data-filter-name, data-filter-value, selected)', () => {
  it('R7 & R9 — Filter chips carry data-filter-name and mark chosen Choice option', () => {
    const html = renderFixture('filters-1.json');
    expect(html).toContain('data-filter-name="q"');
    expect(html).toContain('data-filter-name="tier"');
    expect(html).toContain('<option value="all" selected="selected">All</option>');
    expect(html).not.toContain('<option value="" selected');

    const seg = renderFixture('filters-segmented.json');
    expect(seg).toContain('data-filter-name="view"');
    expect(seg).toContain('data-filter-value="table"');
    expect(seg).toContain('data-filter-value="chart"');
  });
});

describe('Phase 2384 — R10, R11, R12 Visualisation markup', () => {
  // Phase 2768 — the no-script link took the inert button's place: the same
  // class, name and position, carrying the file inline.
  it('R10 — exportable static DataGrid serves fuaran-grid-exportable and its no-script export link', () => {
    const gridNode: Node<never> = {
      id: nodeId('static-export'),
      kind: {
        kind: 'Visualisation',
        visualisation: {
          kind: 'Grid',
          spec: {
            source: { kind: 'Static', value: [] },
            columns: [],
            exportable: true,
            reorderable: false,
            keepRowsTogether: false,
            repeatHeader: false,
            editable: false,
            staticRows: {
              citations: [],
              headers: [{ kind: 'Literal', value: 'Name' }],
              rows: [[{ kind: 'Literal', value: 'Alice' }], [{ kind: 'Literal', value: 'Bob' }]],
            },
          },
        },
      },
      state: defaults.stateBehaviour<never>(),
      style: defaults.style,
    };
    const html = renderToHtml(gridNode);
    expect(html).toContain('<div class="fuaran-grid-exportable"><table class="fuaran-table">');
    expect(html).toContain(
      '</table><a class="fuaran-grid-export" href="data:text/csv;charset=utf-8,%EF%BB%BFName%0D%0AAlice%0D%0ABob" download="static-export.csv" aria-label="Export 2 rows as CSV" title="Export 2 rows as CSV">Export CSV</a></div>',
    );
  });

  it('R11 — Chart placeholder uses fuaran-chart-ssr-placeholder and ruled text', () => {
    const html = renderFixture('binding-check-unchecked.json');
    expect(html).toContain(
      '<div class="fuaran-chart fuaran-chart-ssr-placeholder" data-fuaran-ssr-placeholder="Chart" data-fuaran-row-count="0"><div class="fuaran-chart-title">Spend by department</div><div class="fuaran-chart-placeholder">[Chart: 0 rows — hydrates client-side]</div></div>',
    );
    expect(html).not.toContain('data-stacked');
    expect(html).not.toContain('Wire a chart adapter');
  });

  it('R12 — Map placeholder uses fuaran-map-ssr-placeholder, direct caption, and drops fuaran-map-placeholder', () => {
    const html = renderFixture('map-1.json');
    expect(html).toContain(
      '<div class="fuaran-map fuaran-map-ssr-placeholder" data-fuaran-ssr-placeholder="Map" data-fuaran-marker-count="1">[Map: 1 markers — hydrates client-side]<ul class="fuaran-map-marker-list"><li class="fuaran-map-marker">London @ (51.5000, -0.1200)</li></ul></div>',
    );
    expect(html).not.toContain('fuaran-map-placeholder');
    expect(html).not.toContain('fuaran-form-field-label');
  });
});

describe('Phase 2384 — R15–R18 invariants on SSR output', () => {
  it('never emits required="false", textarea value=, key=, or htmlFor=', () => {
    const form = renderFixture('form-1.json');
    expect(form).not.toContain('required="false"');
    expect(form).not.toContain('<textarea[^>]*value=');
    expect(form).not.toContain(' key="');
    expect(form).not.toContain('htmlFor=');

    const seg = renderFixture('form-segmented.json');
    expect(seg).toContain('<label for="tier-opt-0">Low</label>');
    expect(seg).not.toContain('htmlFor=');
    expect(seg).not.toContain(' key="');

    const rating = renderFixture('form-rating.json');
    expect(rating).not.toContain(' key="');
  });
});
