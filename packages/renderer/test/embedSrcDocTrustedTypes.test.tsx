// ============================================================================
//  @fuaran-ui/renderer — an inline-document Embed under a Trusted Types CSP
//  (Phase 3179 follow-up).
//
//  A host serving `require-trusted-types-for 'script'; trusted-types
//  fuaran-renderer` makes the browser refuse a plain string at an iframe's
//  `srcdoc`, through `setAttribute` and the property alike. React stringifies
//  every attribute value before `setAttribute`, so a `srcDoc` prop is refused
//  whatever was minted, inside React's commit, and the whole mounted tree
//  unmounts. The renderer therefore assigns the minted value to the frame's
//  `srcdoc` PROPERTY from a ref.
//
//  jsdom has no Trusted Types, so this suite emulates the enforcement at that
//  one sink: a `trustedTypes` factory whose policies mint `TrustedHTML`, and a
//  `setAttribute` / `srcdoc` setter that refuse anything else. `TrustedHTML`
//  extends `String` only so a minted value still reads as its markup.
// ============================================================================

import { act } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Node } from '@fuaran-ui/schema';
import { fuaran } from '@fuaran-ui/ui';

import { FuaranRenderer, permissiveEgress } from '../src/index.js';
import { resetTrustedTypesPolicyForTests } from '../src/trustedTypes.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class TrustedHTML extends String {}

const REFUSAL = "Failed to set 'srcdoc': This document requires 'TrustedHTML' assignment.";

const srcdocDescriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
const nativeSetAttribute = Element.prototype.setAttribute;
const holder = globalThis as { trustedTypes?: unknown };

/** Every value the frame's `srcdoc` property was assigned, in order. */
let assigned: unknown[] = [];

const enforceTrustedTypes = (): void => {
  holder.trustedTypes = {
    createPolicy: (name: string, rules: { createHTML(input: string): string }) => ({
      name,
      createHTML: (input: string) => new TrustedHTML(rules.createHTML(input)),
    }),
    isHTML: (value: unknown) => value instanceof TrustedHTML,
  };
  Element.prototype.setAttribute = function (this: Element, name: string, value: string): void {
    if (name.toLowerCase() === 'srcdoc' && !((value as unknown) instanceof TrustedHTML)) {
      throw new TypeError(REFUSAL);
    }
    nativeSetAttribute.call(this, name, value);
  };
  Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
    ...srcdocDescriptor,
    set(this: HTMLIFrameElement, value: unknown) {
      if (!(value instanceof TrustedHTML)) throw new TypeError(REFUSAL);
      assigned.push(value);
      srcdocDescriptor!.set!.call(this, String(value));
    },
  });
  resetTrustedTypesPolicyForTests();
};

const liftEnforcement = (): void => {
  delete holder.trustedTypes;
  Element.prototype.setAttribute = nativeSetAttribute;
  Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', srcdocDescriptor!);
  resetTrustedTypesPolicyForTests();
};

const embed = (srcDoc: string): Node<unknown> =>
  fuaran.embedHtml({ id: 'doc', srcDoc, title: 'Briefing' });

let root: Root | undefined;
let host: HTMLDivElement;
let errors: unknown[] = [];

beforeEach(() => {
  expect(srcdocDescriptor?.set).toBeTypeOf('function');
  assigned = [];
  errors = [];
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host.remove();
  liftEnforcement();
  vi.restoreAllMocks();
});

const mount = (tree: Node<unknown>): void => {
  root = createRoot(host, { onUncaughtError: (e) => errors.push(e) });
  act(() => root!.render(<FuaranRenderer tree={tree} egressPolicy={permissiveEgress} />));
};

const frame = (): HTMLIFrameElement | null => host.querySelector('iframe.fuaran-embed');

describe('an inline-document Embed under Trusted Types enforcement at the srcdoc sink', () => {
  it('the emulation refuses a plain string, so the cases below can fail', () => {
    enforceTrustedTypes();
    const probe = document.createElement('iframe');
    expect(() => probe.setAttribute('srcdoc', '<p>x</p>')).toThrow(REFUSAL);
    expect(() => {
      probe.srcdoc = '<p>x</p>';
    }).toThrow(REFUSAL);
  });

  it('mounts, keeps sandbox="", and carries the minted document', () => {
    enforceTrustedTypes();
    mount(embed('<p>Inline briefing</p>'));

    expect(errors.map(String)).toEqual([]);
    const f = frame();
    expect(f).not.toBeNull();
    expect(f!.getAttribute('sandbox')).toBe('');
    expect(f!.getAttribute('srcdoc')).toBe('<p>Inline briefing</p>');
    expect(assigned).toHaveLength(1);
    expect(assigned[0]).toBeInstanceOf(TrustedHTML);
  });

  it('still applies the sanitisation floor to the document', () => {
    enforceTrustedTypes();
    mount(embed('<p onclick="alert(1)">Ok</p><script>evil()</script>'));

    const doc = frame()?.getAttribute('srcdoc') ?? '';
    expect(doc).toContain('Ok');
    expect(doc).not.toContain('<script');
    expect(doc).not.toContain('onclick');
  });

  it('does not re-assign an unchanged document on a re-render, and does assign a changed one', () => {
    enforceTrustedTypes();
    mount(embed('<p>One</p>'));
    expect(assigned.map(String)).toEqual(['<p>One</p>']);

    act(() =>
      root!.render(<FuaranRenderer tree={embed('<p>One</p>')} egressPolicy={permissiveEgress} />),
    );
    expect(assigned.map(String)).toEqual(['<p>One</p>']);

    act(() =>
      root!.render(<FuaranRenderer tree={embed('<p>Two</p>')} egressPolicy={permissiveEgress} />),
    );
    expect(assigned.map(String)).toEqual(['<p>One</p>', '<p>Two</p>']);
    expect(frame()?.getAttribute('srcdoc')).toBe('<p>Two</p>');
  });

  it('also mounts where the browser has no Trusted Types API', () => {
    mount(embed('<p>Plain</p>'));
    expect(errors.map(String)).toEqual([]);
    expect(frame()?.getAttribute('srcdoc')).toBe('<p>Plain</p>');
  });

  it('hydrates server markup that carries the document, with no mismatch, and keeps it', () => {
    const tree = embed('<p>Served</p>');
    const served = renderToStaticMarkup(
      <FuaranRenderer tree={tree} egressPolicy={permissiveEgress} />,
    );
    expect(served).toContain('srcDoc="&lt;p&gt;Served&lt;/p&gt;"');
    host.innerHTML = served;

    enforceTrustedTypes();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const recoverable: unknown[] = [];
    act(() => {
      root = hydrateRoot(host, <FuaranRenderer tree={tree} egressPolicy={permissiveEgress} />, {
        onUncaughtError: (e) => errors.push(e),
        onRecoverableError: (e) => recoverable.push(e),
      });
    });

    expect(errors.map(String)).toEqual([]);
    expect(recoverable.map(String)).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
    expect(frame()?.getAttribute('srcdoc')).toBe('<p>Served</p>');
  });
});
