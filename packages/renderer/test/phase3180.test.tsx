import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { action, binding, formFieldKind, fuaran } from '@fuaran-ui/ui';

import { FuaranRenderer, type ActionDescriptor, type FuaranRuntime } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const mount = (node: Parameters<typeof FuaranRenderer>[0]['tree'], runtime?: FuaranRuntime) => {
  if (!container) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  }
  act(() => {
    root!.render(
      runtime !== undefined ? (
        <FuaranRenderer tree={node} runtime={runtime} />
      ) : (
        <FuaranRenderer tree={node} />
      ),
    );
  });
  return container!;
};

afterEach(() => {
  if (root) {
    act(() => {
      root!.unmount();
    });
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
});

describe('Phase 3180 (D81) client renderer — Password, Box.keyBindings, ScrollArea.followEnd, Slider', () => {
  it('renders TextFormat.password with type=password, autocomplete=off, spellcheck=false', () => {
    const tree = fuaran.form({
      id: 'frm-pw',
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
    const host = mount(tree);
    const pw = host.querySelector('#pw') as HTMLInputElement;
    const plain = host.querySelector('#plain') as HTMLInputElement;
    expect(pw.getAttribute('type')).toBe('password');
    expect(pw.getAttribute('autocomplete')).toBe('off');
    expect(pw.getAttribute('spellcheck')).toBe('false');
    expect(plain.getAttribute('type')).toBe('text');
    expect(plain.hasAttribute('autocomplete')).toBe(false);
    expect(plain.hasAttribute('spellcheck')).toBe(false);
  });

  it('renders Box.keyBindings, routes through canDispatch, and suppresses editable inputs except Escape', () => {
    let allowed = true;
    const fired: string[] = [];
    const runtime: FuaranRuntime = {
      canDispatch: (_d: ActionDescriptor) => allowed,
      notify: (ch) => fired.push(ch),
    };
    const tree = fuaran.withKeyBindings(
      [
        { key: 'Enter', action: action.notify('run-enter', true) },
        { key: 'Escape', action: action.notify('run-escape', true) },
      ],
      fuaran.section({
        id: 'box-kb',
        children: [
          fuaran.form({
            id: 'inner',
            fields: [
              {
                id: 'q',
                label: { kind: 'Literal', value: 'Query' },
                required: false,
                kind: formFieldKind.textDeclarative(binding.static('')),
              },
            ],
            onSubmit: action.chain([]),
            submitLabel: 'Go',
          }),
        ],
      }),
    );

    const host = mount(tree, runtime);
    const boxEl = host.querySelector('section.fuaran-box-section') as HTMLElement;
    const inputEl = host.querySelector('#q') as HTMLInputElement;
    expect(boxEl.getAttribute('tabindex')).toBe('0');
    expect(boxEl.getAttribute('data-fuaran-key-bindings')).toBe('Enter,Escape');

    const directEv = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      boxEl.dispatchEvent(directEv);
    });
    expect(directEv.defaultPrevented).toBe(true);
    expect(fired).toEqual(['run-enter']);

    const inputEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      inputEl.dispatchEvent(inputEnter);
    });
    expect(inputEnter.defaultPrevented).toBe(false);
    expect(fired).toEqual(['run-enter']);

    const inputEsc = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      inputEl.dispatchEvent(inputEsc);
    });
    expect(inputEsc.defaultPrevented).toBe(true);
    expect(fired).toEqual(['run-enter', 'run-escape']);

    allowed = false;
    act(() => {
      boxEl.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
    });
    expect(fired).toEqual(['run-enter', 'run-escape']);
  });

  it('pins ScrollArea.followEnd to bottom on update and preserves manual scroll above 24px threshold', () => {
    const mk = (followEnd: boolean, count: number) =>
      fuaran.scrollArea({
        id: 'sa',
        followEnd,
        children: Array.from({ length: count }, (_, i) => fuaran.markdown(`m-${i}`, `Line ${i}`)),
      });

    const plainHost = mount(mk(false, 1));
    expect(
      plainHost.querySelector('.fuaran-scrollarea')!.hasAttribute('data-fuaran-follow-end'),
    ).toBe(false);

    act(() => {
      root!.unmount();
      root = createRoot(plainHost);
    });

    const host = mount(mk(true, 1));
    const sa = host.querySelector('.fuaran-scrollarea') as HTMLDivElement;
    expect(sa.getAttribute('data-fuaran-follow-end')).toBe('true');

    let top = 0;
    let scrollH = 500;
    const clientH = 200;
    Object.defineProperty(sa, 'scrollHeight', { configurable: true, get: () => scrollH });
    Object.defineProperty(sa, 'clientHeight', { configurable: true, get: () => clientH });
    Object.defineProperty(sa, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (v: number) => {
        top = v;
      },
    });

    mount(mk(true, 2));
    expect(sa.scrollTop).toBe(500);

    // User scrolls up > 24px from bottom
    top = 100;
    act(() => {
      sa.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    scrollH = 700;
    mount(mk(true, 3));
    expect(sa.scrollTop).toBe(100);

    // User scrolls back within 24px (700 - 490 - 200 = 10 <= 24)
    top = 490;
    act(() => {
      sa.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    scrollH = 800;
    mount(mk(true, 4));
    expect(sa.scrollTop).toBe(800);
  });

  it('renders FormFieldKind.Slider as range input with ARIA bounds, unit, and clamped value', () => {
    const host = mount(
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
    const sl = host.querySelector('#gain') as HTMLInputElement;
    expect(sl.getAttribute('type')).toBe('range');
    expect(sl.getAttribute('class')).toBe('fuaran-field-slider');
    expect(sl.getAttribute('min')).toBe('0');
    expect(sl.getAttribute('max')).toBe('100');
    expect(sl.getAttribute('step')).toBe('5');
    expect(sl.value).toBe('100');
    expect(sl.getAttribute('aria-valuemin')).toBe('0');
    expect(sl.getAttribute('aria-valuemax')).toBe('100');
    expect(sl.getAttribute('aria-valuenow')).toBe('100');
    expect(sl.getAttribute('aria-valuetext')).toBe('100 dB');
    expect(sl.getAttribute('data-fuaran-slider-unit')).toBe('dB');
  });
});
