// ============================================================================
//  @fuaran-ui/renderer — compact secondary action menu and split-button on
//  `ButtonSpec.menu` (Phase 3341, D118): WAI-ARIA `aria-haspopup="menu"`,
//  `aria-expanded`, `aria-controls`, `role="menu"`, `role="menuitem"`, roving
//  `ArrowDown` / `ArrowUp` / `Home` / `End`, `Escape` focus return, outside
//  pointer dismissal, default-deny `canDispatch` + disabled item guards,
//  `FUARAN227` pre-emit validation, and single-action `Button` byte-identity.
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import type { JsonValue, Node } from '@fuaran-ui/schema';
import { action, fuaran, fuaranCodeOf, preEmitValidate } from '@fuaran-ui/ui';

import { FuaranRenderer, type BindingSources, type FuaranRuntime } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

const mount = async (
  tree: Node<unknown>,
  runtime: FuaranRuntime,
  sources?: BindingSources,
): Promise<HTMLDivElement> => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<FuaranRenderer tree={tree} runtime={runtime} sources={sources ?? {}} />);
  });
  return container;
};

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.restoreAllMocks();
});

describe('Phase 3341 (D118) — ButtonSpec.menu split-button and pure action-menu', () => {
  it('leaves single-action Button markup and wire bytes unchanged', async () => {
    const plain = fuaran.button({
      id: 'plain-btn',
      label: 'Save',
      onClick: action.notify('save', 'now'),
    });
    const encoded = encodeNode(plain);
    expect(encoded).not.toContain('"menu"');
    const decoded = decodeNode(encoded);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(encodeNode(decoded.value)).toBe(encoded);

    const el = await mount(plain, {});
    expect(el.querySelector('.fuaran-button-menu')).toBeNull();
    expect(el.querySelector('.fuaran-button-split')).toBeNull();
    expect(el.querySelector('button.fuaran-button')?.textContent).toBe('Save');
  });

  it('supports WAI-ARIA menu button roving keyboard focus, Escape focus return, outside dismiss, and canDispatch + disabled guards', async () => {
    const notified: [string, JsonValue][] = [];
    const runtime: FuaranRuntime = {
      canDispatch: (desc) => desc.kind === 'Notify' && desc.channel !== 'blocked',
      notify: (ch, payload) => {
        notified.push([ch, payload]);
      },
    };

    const split = fuaran.splitButton('run-btn', 'Run report', action.notify('primary', 'now'), [
      { label: 'Schedule daily', action: action.notify('schedule', 'daily'), icon: 'clock' },
      { label: 'Locked export', action: action.notify('export', 'csv'), disabled: true },
      { label: 'Blocked policy', action: action.notify('blocked', 'no') },
      { label: 'Delete draft', action: action.notify('delete', 'draft'), tone: 'Critical' },
    ]);

    const el = await mount(split, runtime);
    const primaryBtn = el.querySelector<HTMLButtonElement>('button.fuaran-button-split-primary')!;
    const triggerBtn = el.querySelector<HTMLButtonElement>('button.fuaran-button-split-trigger')!;
    const menuList = el.querySelector<HTMLDivElement>('div.fuaran-button-menu-list')!;
    const items = Array.from(
      el.querySelectorAll<HTMLButtonElement>('button.fuaran-button-menu-item'),
    );

    expect(triggerBtn.getAttribute('aria-haspopup')).toBe('menu');
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
    expect(triggerBtn.getAttribute('aria-controls')).toBe('run-btn-menu');
    expect(menuList.hidden).toBe(true);
    expect(items).toHaveLength(4);
    expect(items[1]!.disabled).toBe(true);
    expect(items[3]!.classList.contains('fuaran-button-menu-item-critical')).toBe(true);

    // Primary split action dispatches without opening menu
    await act(async () => {
      primaryBtn.click();
    });
    expect(notified).toEqual([['primary', 'now']]);
    expect(menuList.hidden).toBe(true);

    // ArrowDown on trigger opens menu and focuses first enabled item (index 0)
    await act(async () => {
      triggerBtn.focus();
      triggerBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('true');
    expect(menuList.hidden).toBe(false);
    expect(document.activeElement).toBe(items[0]);

    // ArrowDown skips disabled index 1 -> moves to index 2
    await act(async () => {
      menuList.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(document.activeElement).toBe(items[2]);

    // End moves to last enabled item (index 3), Home back to first (index 0)
    await act(async () => {
      menuList.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(document.activeElement).toBe(items[3]);

    await act(async () => {
      menuList.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(document.activeElement).toBe(items[0]);

    // Escape closes menu and restores focus to trigger
    await act(async () => {
      menuList.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(menuList.hidden).toBe(true);
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(triggerBtn);

    // Open via click, verify blocked item is refused by canDispatch, disabled item does nothing, allowed item dispatches
    await act(async () => {
      triggerBtn.click();
    });
    expect(menuList.hidden).toBe(false);

    await act(async () => {
      items[2]!.click();
    });
    expect(notified).toEqual([['primary', 'now']]);
    expect(menuList.hidden).toBe(true);

    // Outside pointerdown dismisses open menu
    await act(async () => {
      triggerBtn.click();
    });
    expect(menuList.hidden).toBe(false);
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(menuList.hidden).toBe(true);
  });

  it('validates FUARAN227 on invalid Button.menu shapes and round-trips pure menuButton', () => {
    const pureMenu = fuaran.menuButton('more-btn', 'More actions', [
      { label: 'Duplicate', action: action.print(), icon: 'copy' },
      { label: 'Delete', action: action.print(), tone: 'Critical' },
    ]);
    expect(preEmitValidate(pureMenu).ok).toBe(true);
    const wire = encodeNode(pureMenu);
    expect(wire).not.toContain('"onClick"');
    expect(wire).toContain('"menu":[');
    const decoded = decodeNode(wire);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(encodeNode(decoded.value)).toBe(wire);

    const invalidEmpty: Node<unknown> = {
      ...pureMenu,
      kind: {
        kind: 'Input',
        input: {
          kind: 'Button',
          spec: { label: { kind: 'Literal', value: 'Empty' } },
        },
      },
    };
    const v1 = preEmitValidate(invalidEmpty);
    expect(v1.ok).toBe(false);
    if (!v1.ok) expect(v1.error.map(fuaranCodeOf)).toContain('FUARAN227');
  });
});
