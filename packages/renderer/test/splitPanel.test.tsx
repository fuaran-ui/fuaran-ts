// ============================================================================
//  @fuaran-ui/renderer — interactive resizable and collapsible `SplitPanel`
//  (Phase 3342, D119): WAI-ARIA `role="separator"`, `aria-orientation`,
//  `aria-valuemin`/`aria-valuemax`/`aria-valuenow`, pointer-capture drag,
//  keyboard `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown`/`Home`/`End`/
//  `Enter`/`Space`, collapse toggle, `host.` refusal + `canDispatch` gate,
//  `FUARAN228` pre-emit validation, and static `SplitPanel` byte-identity.
// ============================================================================

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import type { JsonValue, Node } from '@fuaran-ui/schema';
import { fuaran, fuaranCodeOf, preEmitValidate } from '@fuaran-ui/ui';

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
  root = undefined;
  container?.remove();
  container = undefined;
});

const mkInteractive = (): Node<unknown> =>
  fuaran.splitPanel({
    id: 'wb-split',
    weight: 0.35,
    weightStateKey: 'wb.weight',
    collapsedStateKey: 'wb.collapsed',
    minWeight: 0.2,
    maxWeight: 0.8,
    children: [
      fuaran.markdown('pane-left', 'Explorer'),
      fuaran.markdown('pane-right', 'Inspector'),
    ],
  });

describe('Phase 3342 (D119) — interactive resizable and collapsible SplitPanel', () => {
  it('keeps static SplitPanel wire JSON and rendered DOM unchanged', async () => {
    const node = fuaran.splitPanel({
      id: 'static-sp',
      weight: 0.6,
      children: [fuaran.markdown('sl', 'Left'), fuaran.markdown('sr', 'Right')],
    });
    const wire = encodeNode(node);
    expect(wire).not.toContain('weightStateKey');
    expect(wire).not.toContain('collapsedStateKey');
    expect(wire).not.toContain('minWeight');
    expect(wire).not.toContain('maxWeight');

    const el = await mount(node, { canDispatch: () => true });
    expect(el.querySelector('[role="separator"]')).toBeNull();
    expect(el.querySelector('.fuaran-split-interactive')).toBeNull();
    expect(el.querySelector('.fuaran-split-collapse-toggle')).toBeNull();
  });

  it('renders WAI-ARIA separator, supports keyboard resize/Home/End and collapse toggle through canDispatch', async () => {
    const setState = vi.fn<(key: string, value: JsonValue | undefined) => void>();
    const runtime: FuaranRuntime = {
      canDispatch: () => true,
      setState,
    };
    const el = await mount(mkInteractive(), runtime);
    const sep = el.querySelector<HTMLDivElement>('[role="separator"]');
    expect(sep).not.toBeNull();
    expect(sep!.getAttribute('aria-orientation')).toBe('vertical');
    expect(sep!.getAttribute('aria-valuemin')).toBe('20');
    expect(sep!.getAttribute('aria-valuemax')).toBe('80');
    expect(sep!.getAttribute('aria-valuenow')).toBe('35');
    expect(sep!.getAttribute('tabindex')).toBe('0');

    await act(async () => {
      sep!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(setState).toHaveBeenLastCalledWith('wb.weight', 0.4);

    await act(async () => {
      sep!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(setState).toHaveBeenLastCalledWith('wb.weight', 0.3);

    await act(async () => {
      sep!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(setState).toHaveBeenLastCalledWith('wb.weight', 0.2);

    await act(async () => {
      sep!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(setState).toHaveBeenLastCalledWith('wb.weight', 0.8);

    const toggle = el.querySelector<HTMLButtonElement>('.fuaran-split-collapse-toggle');
    expect(toggle).not.toBeNull();
    expect(toggle!.getAttribute('aria-expanded')).toBe('true');

    await act(async () => {
      toggle!.click();
    });
    expect(setState).toHaveBeenLastCalledWith('wb.collapsed', true);
  });

  it('clamps pointer drag to [minWeight, maxWeight] and honours collapsed state', async () => {
    const setState = vi.fn<(key: string, value: JsonValue | undefined) => void>();
    const el = await mount(
      mkInteractive(),
      { canDispatch: () => true, setState },
      { state: { 'wb.weight': 0.5, 'wb.collapsed': false } },
    );
    const panel = el.querySelector<HTMLDivElement>('.fuaran-layout-split-panel')!;
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 0,
      right: 1100,
      bottom: 400,
      width: 1000,
      height: 400,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    });

    const sep = el.querySelector<HTMLDivElement>('[role="separator"]')!;
    await act(async () => {
      sep.dispatchEvent(new MouseEvent('pointerdown', { clientX: 600, bubbles: true }));
    });
    expect(setState).toHaveBeenLastCalledWith('wb.weight', 0.5);

    await act(async () => {
      sep.dispatchEvent(new MouseEvent('pointermove', { clientX: 1200, bubbles: true }));
    });
    expect(setState).toHaveBeenLastCalledWith('wb.weight', 0.8);

    await act(async () => {
      sep.dispatchEvent(new MouseEvent('pointermove', { clientX: 110, bubbles: true }));
    });
    expect(setState).toHaveBeenLastCalledWith('wb.weight', 0.2);

    await act(async () => {
      sep.dispatchEvent(new MouseEvent('pointerup', { clientX: 110, bubbles: true }));
    });
  });

  it('refuses state writes when canDispatch denies or key starts with host.', async () => {
    const setState = vi.fn<(key: string, value: JsonValue | undefined) => void>();
    const deniedEl = await mount(mkInteractive(), { canDispatch: () => false, setState });
    const sep = deniedEl.querySelector<HTMLDivElement>('[role="separator"]')!;
    await act(async () => {
      sep.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(setState).not.toHaveBeenCalled();

    const hostNode = fuaran.splitPanel({
      id: 'host-sp',
      weight: 0.5,
      weightStateKey: 'host.split',
      collapsedStateKey: 'host.nav',
      children: [fuaran.markdown('hl', 'L'), fuaran.markdown('hr', 'R')],
    });
    const hostEl = await mount(hostNode, { canDispatch: () => true, setState });
    const hostSep = hostEl.querySelector<HTMLDivElement>('[role="separator"]')!;
    await act(async () => {
      hostSep.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      hostEl.querySelector<HTMLButtonElement>('.fuaran-split-collapse-toggle')!.click();
    });
    expect(setState).not.toHaveBeenCalled();
  });

  it('flags FUARAN228 in preEmitValidate and refuses invalid wire documents', () => {
    const invalid = fuaran.splitPanel({
      id: 'bad-sp',
      weight: 0.5,
      weightStateKey: 'host.split',
      minWeight: 0.7,
      maxWeight: 0.3,
      children: [],
    });
    const res = preEmitValidate(invalid);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const codes = res.error.map(fuaranCodeOf);
      expect(codes).toContain('FUARAN228');
    }

    const decoded = decodeNode(
      '{"id":"r","kind":{"$type":"SplitPanel","children":[],"maxWeight":0.3,"minWeight":0.7,"weight":0.5,"weightStateKey":"pane.w"}}',
    );
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) {
      expect(decoded.error.code).toBe('WRONG_TYPE');
      expect(decoded.error.path).toBe('$.kind.maxWeight');
    }
  });
});
