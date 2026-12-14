import { type FormFieldKind, type Node } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import {
  action,
  binding,
  filterField,
  formFieldKind,
  fuaran,
  fuaranCodeOf,
  preEmitValidate,
} from '../src/index.js';

const sliderNode = (id: string, kind: FormFieldKind<unknown>): Node<unknown> =>
  fuaran.form({
    id,
    fields: [{ id: 's', label: { kind: 'Literal', value: 'Level' }, required: false, kind }],
    onSubmit: action.chain([]),
    submitLabel: 'Apply',
  });

describe('Phase 3180 (D81) — smart ctors and FUARAN204–FUARAN206 validation', () => {
  it('scrollArea accepts followEnd and withKeyBindings attaches BoxKey bindings', () => {
    const sa = fuaran.scrollArea({ id: 'log', children: [], followEnd: true });
    expect(sa.kind.kind).toBe('Layout');
    if (sa.kind.kind === 'Layout' && sa.kind.layout.kind === 'ScrollArea') {
      expect(sa.kind.layout.spec.followEnd).toBe(true);
    }

    const box = fuaran.withKeyBindings(
      [
        { key: 'Enter', action: action.notify('go', true) },
        { key: 'Escape', action: action.notify('cancel', true) },
      ],
      fuaran.section({ id: 'kb', children: [] }),
    );
    expect(preEmitValidate(box).ok).toBe(true);
  });

  it('FUARAN204 refuses duplicate BoxKey entries in Box.keyBindings', () => {
    const dupBox = fuaran.withKeyBindings(
      [
        { key: 'Enter', action: action.notify('first', true) },
        { key: 'Enter', action: action.notify('second', true) },
      ],
      fuaran.box({ id: 'b-dup', layout: { kind: 'Auto' }, children: [] }),
    );
    const res = preEmitValidate(dupBox);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.map(fuaranCodeOf)).toContain('FUARAN204');
  });

  it('FUARAN205 rejects Slider with invalid bounds or non-positive step on Form and Filters', () => {
    const inverted = sliderNode(
      'sl-inv',
      formFieldKind.sliderDeclarative(10, 10, binding.static(5), 1),
    );
    const invRes = preEmitValidate(inverted);
    expect(invRes.ok).toBe(false);
    if (!invRes.ok) expect(invRes.error.map(fuaranCodeOf)).toContain('FUARAN205');

    const badStep = sliderNode(
      'sl-step',
      formFieldKind.sliderDeclarative(0, 10, binding.static(5), -2),
    );
    const stepRes = preEmitValidate(badStep);
    expect(stepRes.ok).toBe(false);
    if (!stepRes.ok) expect(stepRes.error.map(fuaranCodeOf)).toContain('FUARAN205');

    const filterBad = fuaran.filters({
      id: 'fl-bad',
      filters: [
        {
          name: 'cutoff',
          label: { kind: 'Literal', value: 'Cutoff' },
          field: filterField.slider('cutoff', 100, 10, 5, 'Hz'),
        },
      ],
    });
    const flRes = preEmitValidate(filterBad);
    expect(flRes.ok).toBe(false);
    if (!flRes.ok) expect(flRes.error.map(fuaranCodeOf)).toContain('FUARAN205');
  });

  it('FUARAN206 warns on static Slider values outside [min, max]', () => {
    const high = sliderNode(
      'sl-high',
      formFieldKind.sliderDeclarative(0, 100, binding.static(150), 5, 'dB'),
    );
    const highRes = preEmitValidate(high);
    expect(highRes.ok).toBe(false);
    if (!highRes.ok) {
      expect(highRes.error.map(fuaranCodeOf)).toContain('FUARAN206');
    }

    const inRange = sliderNode(
      'sl-ok',
      formFieldKind.slider(
        0,
        100,
        (v: number) => action.notify('v', v),
        binding.static(50),
        5,
        '%',
      ),
    );
    expect(preEmitValidate(inRange).ok).toBe(true);
  });
});
