import { describe, expect, it } from 'vitest';

import { action, binding, filterField, formFieldKind, fuaran } from '@fuaran-ui/ui';

import { renderToHtml } from '../src/index.js';

describe('Phase 3180 (D81) SSR renderer — Password, Box.keyBindings, ScrollArea.followEnd, Slider', () => {
  it('renders TextFormat.password inputs with autocomplete="off" and spellcheck="false"', () => {
    const tree = fuaran.form({
      id: 'frm',
      fields: [
        {
          id: 'pw',
          label: { kind: 'Literal', value: 'Secret' },
          required: true,
          kind: formFieldKind.textDeclarative(binding.static('s3cr3t')),
          rule: { format: 'password' },
        },
        {
          id: 'plain',
          label: { kind: 'Literal', value: 'Plain' },
          required: false,
          kind: formFieldKind.textDeclarative(binding.static('hi')),
        },
      ],
      onSubmit: action.chain([]),
      submitLabel: 'Save',
    });
    const html = renderToHtml(tree);
    expect(html).toContain('type="password"');
    expect(html).toContain('autocomplete="off"');
    expect(html).toContain('spellcheck="false"');
    expect(html).toContain('id="plain"');
  });

  it('renders Box.keyBindings tabindex and data-fuaran-key-bindings on unheaded and headed boxes', () => {
    const unheaded = fuaran.withKeyBindings(
      [
        { key: 'Enter', action: action.notify('enter', true) },
        { key: 'Escape', action: action.notify('esc', true) },
      ],
      fuaran.stack({ id: 'kb-unheaded', children: [fuaran.markdown('m1', 'Inside')] }),
    );
    const unheadedHtml = renderToHtml(unheaded);
    expect(unheadedHtml).toContain('tabindex="0"');
    expect(unheadedHtml).toContain('data-fuaran-key-bindings="Enter,Escape"');

    const headed = fuaran.withKeyBindings(
      [{ key: 'ArrowDown', action: action.notify('next', true) }],
      fuaran.card({ id: 'kb-headed', heading: 'List', children: [fuaran.markdown('m2', 'Item')] }),
    );
    const headedHtml = renderToHtml(headed);
    expect(headedHtml).toContain(
      '<section class="fuaran-box-section" tabindex="0" data-fuaran-key-bindings="ArrowDown">',
    );
  });

  it('renders ScrollArea.followEnd marker only when true', () => {
    const pinned = renderToHtml(
      fuaran.scrollArea({
        id: 'sa-pin',
        followEnd: true,
        children: [fuaran.markdown('m', 'Line')],
      }),
    );
    expect(pinned).toContain('data-fuaran-follow-end="true"');

    const normal = renderToHtml(
      fuaran.scrollArea({ id: 'sa-norm', children: [fuaran.markdown('m', 'Line')] }),
    );
    expect(normal).not.toContain('data-fuaran-follow-end');
  });

  it('renders Form and Filter Sliders as type="range" with clamped value, ARIA, and optional unit', () => {
    const formHtml = renderToHtml(
      fuaran.form({
        id: 'frm-sl',
        fields: [
          {
            id: 'gain',
            label: { kind: 'Literal', value: 'Gain' },
            required: false,
            kind: formFieldKind.sliderDeclarative(0, 100, binding.static(150), 5, 'dB'),
          },
        ],
        onSubmit: action.chain([]),
        submitLabel: 'Apply',
      }),
    );
    expect(formHtml).toContain('class="fuaran-field-slider"');
    expect(formHtml).toContain('type="range"');
    expect(formHtml).toContain('min="0"');
    expect(formHtml).toContain('max="100"');
    expect(formHtml).toContain('step="5"');
    expect(formHtml).toContain('value="100"');
    expect(formHtml).toContain('aria-valuemin="0"');
    expect(formHtml).toContain('aria-valuemax="100"');
    expect(formHtml).toContain('aria-valuenow="100"');
    expect(formHtml).toContain('aria-valuetext="100 dB"');
    expect(formHtml).toContain('data-fuaran-slider-unit="dB"');

    const filterHtml = renderToHtml(
      fuaran.filters({
        id: 'fl-sl',
        filters: [
          {
            name: 'cutoff',
            label: { kind: 'Literal', value: 'Cutoff' },
            field: filterField.slider('cutoff', 20, 200, 10, 'Hz'),
          },
        ],
      }),
      { sources: { filters: { cutoff: 5 } } },
    );
    expect(filterHtml).toContain('class="fuaran-filter-input fuaran-field-slider"');
    expect(filterHtml).toContain('aria-valuenow="20"');
    expect(filterHtml).toContain('aria-valuetext="20 Hz"');
  });
});
