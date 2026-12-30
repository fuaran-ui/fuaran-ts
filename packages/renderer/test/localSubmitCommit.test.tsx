// ============================================================================
//  @fuaran-ui/renderer — A local buffer flushed on submit commits once
//  (Phase 2859).
//
//  Types three values (`a`, `ab`, `abc` for text; `1`, `12`, `123` for number)
//  into an `OnSubmit` `Binding.Local` input, submits once, and verifies that
//  `onCommit` fires exactly once with the last typed value (before the form's
//  own `onSubmit` action), and that an unmounted input commits nothing.
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import type { LocalFlushTrigger, Node } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';

import { FuaranRenderer } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof (globalThis as { CSS?: unknown }).CSS === 'undefined') {
  (globalThis as { CSS?: { escape: (s: string) => string } }).CSS = {
    escape: (s: string) => s.replace(/([^\w-])/g, '\\$1'),
  };
}

const textFormTree = (fieldId: string, flushOn: LocalFlushTrigger): Node<string> =>
  fuaran.form<string>({
    id: 'local-submit-form',
    fields: [
      {
        id: fieldId,
        label: { kind: 'Literal', value: 'Name' },
        required: false,
        kind: {
          kind: 'Text',
          value: {
            kind: 'Local',
            local: {
              flushOn,
              format: (v: string) => v,
              initialFrom: { kind: 'Static', value: '' },
              onCommit: (v: string) => ({ kind: 'Dispatch', msg: `commit:${v}` }),
              parse: (raw: string) => ({ ok: true, value: raw }),
            },
          },
        },
      },
    ],
    onSubmit: { kind: 'Dispatch', msg: 'submitted' },
    submitLabel: 'Save',
  });

const numberFormTree = (fieldId: string, flushOn: LocalFlushTrigger): Node<string> =>
  fuaran.form<string>({
    id: 'local-submit-num-form',
    fields: [
      {
        id: fieldId,
        label: { kind: 'Literal', value: 'Amount' },
        required: false,
        kind: {
          kind: 'Number',
          value: {
            kind: 'Local',
            local: {
              flushOn,
              format: (v: number) => String(v),
              initialFrom: { kind: 'Static', value: 0 },
              onCommit: (v: number) => ({ kind: 'Dispatch', msg: `commit:${v}` }),
              parse: (raw: string) => {
                const n = Number(raw);
                return Number.isFinite(n)
                  ? { ok: true, value: n }
                  : { ok: false, error: 'not a number' };
              },
            },
          },
        },
      },
    ],
    onSubmit: { kind: 'Dispatch', msg: 'submitted' },
    submitLabel: 'Save',
  });

const typeInto = async (input: HTMLInputElement, value: string): Promise<void> => {
  await act(async () => {
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const submitForm = async (form: HTMLFormElement): Promise<void> => {
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
});

const mountTree = async (
  tree: Node<string>,
): Promise<{ container: HTMLDivElement; root: Root; dispatched: string[] }> => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const dispatched: string[] = [];
  let unmounted = false;
  cleanups.push(() => {
    if (!unmounted) {
      unmounted = true;
      act(() => root.unmount());
      container.remove();
    }
  });
  await act(async () => {
    root.render(<FuaranRenderer tree={tree} dispatch={(msg) => dispatched.push(msg)} />);
  });
  return { container, root, dispatched };
};

describe('Phase 2859 — local buffer flushed on submit commits once', () => {
  it('OnSubmit local text input: three typed values and one submit commits once, of the last value', async () => {
    const { container, dispatched } = await mountTree(
      textFormTree('p2859-ts-text', { kind: 'OnSubmit' }),
    );
    const input = container.querySelector<HTMLInputElement>('input#p2859-ts-text')!;
    const form = container.querySelector<HTMLFormElement>('form')!;

    await typeInto(input, 'a');
    await typeInto(input, 'ab');
    await typeInto(input, 'abc');
    await submitForm(form);

    const commits = dispatched.filter((m) => m.startsWith('commit:'));
    expect(commits).toEqual(['commit:abc']);
    expect(dispatched).toEqual(['commit:abc', 'submitted']);
  });

  it('OnSubmit local number input: three typed values and one submit commits once, of the last value', async () => {
    const { container, dispatched } = await mountTree(
      numberFormTree('p2859-ts-num', { kind: 'OnSubmit' }),
    );
    const input = container.querySelector<HTMLInputElement>('input#p2859-ts-num')!;
    const form = container.querySelector<HTMLFormElement>('form')!;

    await typeInto(input, '1');
    await typeInto(input, '12');
    await typeInto(input, '123');
    await submitForm(form);

    const commits = dispatched.filter((m) => m.startsWith('commit:'));
    expect(commits).toEqual(['commit:123']);
    expect(dispatched).toEqual(['commit:123', 'submitted']);
  });

  it('an unmounted OnSubmit local input commits nothing', async () => {
    const { container, root, dispatched } = await mountTree(
      textFormTree('p2859-ts-unmount', { kind: 'OnSubmit' }),
    );
    const input = container.querySelector<HTMLInputElement>('input#p2859-ts-unmount')!;
    await typeInto(input, 'a');
    await typeInto(input, 'ab');
    await typeInto(input, 'abc');

    await act(async () => {
      root.unmount();
    });
    container.remove();

    await act(async () => {
      window.dispatchEvent(new CustomEvent('fuaran-form-commit'));
    });

    expect(dispatched).toEqual([]);
  });

  it('an unmounted OnCommitAction local input commits nothing', async () => {
    const { container, root, dispatched } = await mountTree(
      textFormTree('p2859-ts-commit-action', { kind: 'OnCommitAction' }),
    );
    const input = container.querySelector<HTMLInputElement>('input#p2859-ts-commit-action')!;
    await typeInto(input, 'a');
    await typeInto(input, 'ab');
    await typeInto(input, 'abc');

    await act(async () => {
      root.unmount();
    });
    container.remove();

    await act(async () => {
      window.dispatchEvent(new CustomEvent('fuaran-commit-local-p2859-ts-commit-action'));
    });

    expect(dispatched).toEqual([]);
  });
});
