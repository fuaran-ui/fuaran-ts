// ============================================================================
//  Phase 2384 — Client renderer alignment with Phase 2290 rulings (R1, R5, R11, R12).
// ============================================================================

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { Node } from '@fuaran-ui/schema';
import { defaults, nodeId } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';

import { FuaranRenderer } from '../src/index.js';

describe('Phase 2384 — Client R1, R5, R11, R12 rulings', () => {
  it('R1 — client Button keeps fuaran-button-unwired and writes data-fuaran-commit on CommitLocal', () => {
    const unwired = renderToStaticMarkup(
      <FuaranRenderer
        tree={fuaran.button({
          id: 'b-unwired',
          label: 'Go',
          onClick: { kind: 'SetState', key: 'k', value: 'v' },
        })}
      />,
    );
    expect(unwired).toContain('fuaran-button-unwired');

    const commit = renderToStaticMarkup(
      <FuaranRenderer
        tree={fuaran.button({
          id: 'b-commit',
          label: 'Apply',
          onClick: { kind: 'CommitLocal', nodeId: 'q' },
        })}
      />,
    );
    expect(commit).toContain('data-fuaran-commit="q"');
    expect(commit).not.toContain('fuaran-button-unwired');
  });

  it('R5 — Color carries fuaran-color-input and plain controls carry ruleAttrs', () => {
    const html = renderToStaticMarkup(
      <FuaranRenderer
        tree={fuaran.form({
          id: 'f-client',
          submitLabel: 'Save',
          onSubmit: { kind: 'CommitLocal', nodeId: 'save' },
          fields: [
            {
              id: 'brand',
              label: { kind: 'Literal', value: 'Brand' },
              required: false,
              kind: { kind: 'Color', value: { kind: 'Static', value: '#112233' } },
              rule: { pattern: '#[0-9a-f]{6}' },
            },
            {
              id: 'dt',
              label: { kind: 'Literal', value: 'End' },
              required: false,
              kind: {
                kind: 'DateTime',
                variant: 'Date',
                value: { kind: 'Static', value: '' },
                constraints: {},
              },
              rule: {
                minLength: 10,
                compare: { op: 'gte', against: { kind: 'State', key: 'start', defaultValue: '' } },
              },
            },
          ],
        })}
      />,
    );
    expect(html).toContain('fuaran-form-input fuaran-color-input');
    expect(html).toContain('pattern="#[0-9a-f]{6}"');
    expect(html).toContain('minLength="10"');
    expect(html).toContain('data-fuaran-field-compare="gte:start"');
    expect(html).not.toContain('fuaran-form-field-label');
  });

  it('R11 — Chart placeholder matches the served SSR placeholder markup', () => {
    const chart: Node<never> = {
      id: nodeId('c-ph'),
      kind: {
        kind: 'Visualisation',
        visualisation: {
          kind: 'Chart',
          spec: {
            source: { kind: 'Query', name: 'missing', accessor: () => [] },
            kind: 'Bar',
            xField: 'x',
            yFields: ['y'],
            stacked: false,
            orientation: 'Vertical',
            normalized: false,
            markers: false,
            showNavigator: false,
            handles: [],
            regions: [],
            exportable: false,
            title: { kind: 'Literal', value: 'Sales' },
          },
        },
      },
      state: defaults.stateBehaviour<never>(),
      style: defaults.style,
    };
    const html = renderToStaticMarkup(<FuaranRenderer tree={chart} />);
    expect(html).toContain(
      '<div class="fuaran-chart fuaran-chart-ssr-placeholder" data-fuaran-ssr-placeholder="Chart" data-fuaran-row-count="0"><div class="fuaran-chart-title">Sales</div><div class="fuaran-chart-placeholder">[Chart: 0 rows — hydrates client-side]</div></div>',
    );
    expect(html).not.toContain('data-stacked');
  });

  it('R12 — Map placeholder matches the served SSR placeholder markup and drops fuaran-map-placeholder', () => {
    const map: Node<never> = {
      id: nodeId('m-ph'),
      kind: {
        kind: 'Visualisation',
        visualisation: {
          kind: 'Map',
          spec: {
            source: {
              kind: 'Static',
              value: [
                { label: { kind: 'Literal', value: 'London' }, latitude: 51.5, longitude: -0.12 },
              ],
            },
            centreLatitude: 51.5,
            centreLongitude: -0.12,
            zoom: 6,
          },
        },
      },
      state: defaults.stateBehaviour<never>(),
      style: defaults.style,
    };
    const html = renderToStaticMarkup(<FuaranRenderer tree={map} />);
    expect(html).toContain(
      '<div class="fuaran-map fuaran-map-ssr-placeholder" data-fuaran-ssr-placeholder="Map" data-fuaran-marker-count="1">[Map: 1 markers — hydrates client-side]<ul class="fuaran-map-marker-list"><li class="fuaran-map-marker">London @ (51.5000, -0.1200)</li></ul></div>',
    );
    expect(html).not.toContain('fuaran-map-placeholder');
  });
});
