// ============================================================================
//  Phase 129 / 130 — bindable disabled-state render assertion.
//
//  The corpus snapshot covers each interactive fixture in its *default* state
//  (the disabled binding resolves to its `defaultValue`, false). This focused
//  test pins *both* ends of the contract per spec: the resolved boolean
//  projects onto the native HTML `disabled` attribute — present when the bound
//  state is true, absent when false — mirroring the F# renderer's
//  `prop.disabled` emission so both hosts render the same DOM.
//
//  Each fixture binds `disabled` to a distinct state key (see
//  wire-format-fixtures/nodes/*.json):
//    btn-1    → "loading"      (ButtonSpec.disabled, Phase 129)
//    select-1 → "selectBusy"   (SelectSpec.disabled, Phase 130)
//    upload-1 → "uploadBusy"   (FileUploadSpec.disabled, Phase 130)
//    form-1   → "formBusy"     (FormSpec.disabled, Phase 130 — <fieldset disabled>)
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { decodeNode } from '@fuaran-ui/ops';

import { FuaranRenderer } from '../src/index.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const nodesDir = join(wireCorpusRoot(), 'nodes');

const renderFixtureWithState = (fixture: string, stateKey: string, value: boolean): string => {
  const decoded = decodeNode(readFileSync(join(nodesDir, fixture), 'utf8'));
  if (!decoded.ok) throw new Error(`decode failed for ${fixture}`);
  return renderToStaticMarkup(
    <FuaranRenderer tree={decoded.value} sources={{ state: { [stateKey]: value } }} />,
  );
};

// Match the rendered boolean attribute (`disabled=""`), not the bare substring
// — some fixture ids could contain the word "disabled".
const DISABLED_ATTR = 'disabled=""';

// fixture id → the state key its `disabled` binding reads.
const cases: ReadonlyArray<readonly [string, string, string]> = [
  ['btn-1.json', 'loading', 'ButtonSpec.disabled (Phase 129)'],
  ['select-1.json', 'selectBusy', 'SelectSpec.disabled (Phase 130)'],
  ['upload-1.json', 'uploadBusy', 'FileUploadSpec.disabled (Phase 130)'],
  ['form-1.json', 'formBusy', 'FormSpec.disabled (Phase 130, <fieldset disabled>)'],
];

describe('bindable disabled-state — both ends pinned per interactive spec', () => {
  for (const [fixture, stateKey, label] of cases) {
    it(`emits the disabled attribute for ${label} when ${stateKey} resolves true`, () => {
      expect(renderFixtureWithState(fixture, stateKey, true)).toContain(DISABLED_ATTR);
    });

    it(`omits the disabled attribute for ${label} when ${stateKey} resolves false`, () => {
      expect(renderFixtureWithState(fixture, stateKey, false)).not.toContain(DISABLED_ATTR);
    });
  }
});

describe('Phase 3364 (D108) — FilterSpec.disabled and FormField.disabled', () => {
  it('renders native disabled and fuaran-filter-disabled on filters-disabled-chip', () => {
    const html = renderFixtureWithState('filters-disabled-chip.json', 'locked', true);
    expect(html).toContain('fuaran-filter-disabled');
    expect(html).toContain(DISABLED_ATTR);
  });

  it('renders native disabled and fuaran-field-disabled on form-disabled-field', () => {
    const html = renderFixtureWithState('form-disabled-field.json', 'locked', true);
    expect(html).toContain('fuaran-field-disabled');
    expect(html).toContain(DISABLED_ATTR);
  });

  it('toggles FilterSpec.disabled and FormField.disabled dynamically via state binding', () => {
    const filterTree = decodeNode(
      JSON.stringify({
        id: 'fl-dyn',
        kind: {
          $type: 'Filters',
          items: [
            {
              name: 'locked',
              label: { $type: 'Literal', text: 'Locked' },
              disabled: { $type: 'State', key: 'chipLocked', defaultValue: false },
              kind: { $type: 'Toggle', value: { $type: 'Static', value: false } },
            },
          ],
        },
      }),
    );
    if (!filterTree.ok) throw new Error('filterTree decode failed');
    const enabledFilterHtml = renderToStaticMarkup(
      <FuaranRenderer tree={filterTree.value} sources={{ state: { chipLocked: false } }} />,
    );
    const disabledFilterHtml = renderToStaticMarkup(
      <FuaranRenderer tree={filterTree.value} sources={{ state: { chipLocked: true } }} />,
    );
    expect(enabledFilterHtml).not.toContain('fuaran-filter-disabled');
    expect(enabledFilterHtml).not.toContain(DISABLED_ATTR);
    expect(disabledFilterHtml).toContain('fuaran-filter-disabled');
    expect(disabledFilterHtml).toContain(DISABLED_ATTR);

    const formTree = decodeNode(
      JSON.stringify({
        id: 'fm-dyn',
        kind: {
          $type: 'Form',
          fields: [
            {
              id: 'email',
              label: { $type: 'Literal', text: 'Email' },
              required: true,
              disabled: { $type: 'State', key: 'emailLocked', defaultValue: false },
              kind: { $type: 'Text', inputType: 'Email', value: { $type: 'Static', value: '' } },
            },
          ],
          onSubmit: { $type: 'Chain', ops: [] },
          submitLabel: 'Save',
        },
      }),
    );
    if (!formTree.ok) throw new Error('formTree decode failed');
    const enabledFormHtml = renderToStaticMarkup(
      <FuaranRenderer tree={formTree.value} sources={{ state: { emailLocked: false } }} />,
    );
    const disabledFormHtml = renderToStaticMarkup(
      <FuaranRenderer tree={formTree.value} sources={{ state: { emailLocked: true } }} />,
    );
    expect(enabledFormHtml).not.toContain('fuaran-field-disabled');
    expect(enabledFormHtml).not.toContain(DISABLED_ATTR);
    expect(disabledFormHtml).toContain('fuaran-field-disabled');
    expect(disabledFormHtml).toContain(DISABLED_ATTR);
  });
});
