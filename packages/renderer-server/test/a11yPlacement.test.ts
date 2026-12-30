// ============================================================================
//  Phase 951 — WHERE the a11y projection lands, server tier.
//
//  The twin of @fuaran-ui/renderer's a11yPlacement suite, and of the F# SSR
//  parity corpus's placement tests. A node's Accessibility projection (and the
//  aria-* half of extraAttributes) is emitted on the node's semantic element —
//  Link (<a>), Button (<button>), Image (<img>) — while the data-* half stays
//  on the wrapper beside data-fuaran-node-id. Every other kind keeps the whole
//  projection on the wrapper.
//
//  The render-parity corpus next door compares the CLASS and node-id SETS, not
//  attribute placement, so a tier that emitted the projection on the wrapper
//  while its twin emitted it on the anchor would pass it. Hence this file.
// ============================================================================

import { describe, expect, it } from 'vitest';

import type { Node } from '@fuaran-ui/schema';
import { permissiveEgress } from '@fuaran-ui/renderer/egress';
import { fuaran, node } from '@fuaran-ui/ui';

import { renderToHtml } from '../src/index.js';

/** A node carrying every projection slot the placement rule routes. */
const withA11y = (n: Node<unknown>): Node<unknown> =>
  node.withExtraAttribute(
    'data-test-hook',
    'nav',
    node.withExtraAttribute(
      'aria-current',
      'page',
      node.withAccessibility({ role: 'link', label: { kind: 'Static', value: 'Home' } }, n),
    ),
  );

/** The wrapper's own open tag — everything up to its first `>`. */
const wrapperTag = (markup: string): string => markup.slice(0, markup.indexOf('>') + 1);

const openTag = (markup: string, tag: string): string => {
  const from = markup.slice(markup.indexOf(`<${tag}`));
  return from.slice(0, from.indexOf('>') + 1);
};

describe('Phase 951 — the a11y projection targets the semantic element (server tier)', () => {
  it('Link — role / aria-* land on the <a>; data-* stays on the wrapper', () => {
    const markup = renderToHtml(withA11y(fuaran.link({ id: 'lk', href: '/home', label: 'Home' })));
    const wrapper = wrapperTag(markup);

    expect(wrapper).not.toContain('role=');
    expect(wrapper).not.toContain('aria-label');
    expect(wrapper).not.toContain('aria-current');
    expect(wrapper).toContain('data-fuaran-node-id="lk"');
    expect(wrapper).toContain('data-test-hook="nav"');

    const anchor = openTag(markup, 'a');
    expect(anchor).toContain('role="link"');
    expect(anchor).toContain('aria-label="Home"');
    expect(anchor).toContain('aria-current="page"');
    expect(anchor).not.toContain('data-test-hook');
  });

  it('Button — the projection lands on the <button>', () => {
    const markup = renderToHtml(withA11y(fuaran.button({ id: 'btn', label: 'Go' })));

    expect(wrapperTag(markup)).not.toContain('aria-label');
    expect(openTag(markup, 'button')).toContain('aria-label="Home"');
  });

  it('Image — the projection lands on the <img>', () => {
    const markup = renderToHtml(withA11y(fuaran.image({ id: 'img', src: '/a.png', alt: 'Alt' })));

    expect(wrapperTag(markup)).not.toContain('aria-label');
    expect(openTag(markup, 'img')).toContain('aria-label="Home"');
  });

  it('a non-forwarding kind keeps the whole projection on the wrapper', () => {
    const wrapper = wrapperTag(renderToHtml(withA11y(fuaran.markdown('md', 'x'))));

    expect(wrapper).toContain('role="link"');
    expect(wrapper).toContain('aria-label="Home"');
    expect(wrapper).toContain('aria-current="page"');
    expect(wrapper).toContain('data-test-hook="nav"');
  });

  // The protected-email Link builds its anchor as an entity-encoded opaque
  // string, so the projection lands on the wrap <span> — the only element that
  // arm owns in every tier. A stated limit, pinned so it stays deliberate.
  it('protected-email Link — the projection lands on the wrap span', () => {
    // Phase 1037 — `permissiveEgress` by name: `mailto:` has no host for a rule
    // to name, so the DEFAULT policy refuses it (`allowNonNetwork: false`) and
    // the protected arm is unreachable. This test asks where the a11y
    // projection lands, not what the policy decides — the policy has its own
    // corpus in `egressAmbient.test.ts`.
    const markup = renderToHtml(
      withA11y(
        fuaran.link({ id: 'plk', href: 'mailto:u@e.com', label: 'u@e.com', protection: 'email' }),
      ),
      { egressPolicy: permissiveEgress },
    );

    expect(wrapperTag(markup)).not.toContain('aria-label');
    expect(openTag(markup, 'span')).toContain('aria-label="Home"');
  });

  // Phase 2877 — blocking Modal forwards a11y onto `.fuaran-modal-dialog` and
  // names it via heading when no explicit label is given; Popover is unchanged.
  it('Phase 2877 — open modal exposes a single named dialog on .fuaran-modal-dialog', () => {
    const markup = renderToHtml(
      fuaran.modal({
        id: 'confirm-modal',
        heading: 'Confirm',
        open: { kind: 'Static', value: true },
        children: [fuaran.markdown('confirm-body', 'Updated hourly.')],
      }),
    );

    expect(wrapperTag(markup)).not.toContain('role=');
    expect(wrapperTag(markup)).not.toContain('aria-modal');
    expect(markup.match(/role="dialog"/g)?.length).toBe(1);
    expect(markup.match(/aria-modal="true"/g)?.length).toBe(1);
    expect(markup).toContain(
      '<div class="fuaran-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-modal-heading">',
    );
    expect(markup).toContain(
      '<h2 id="confirm-modal-heading" class="fuaran-modal-heading">Confirm</h2>',
    );
  });

  it('Phase 2877 — confirm modal with node-level Accessibility avoids nested dialogs', () => {
    const markup = renderToHtml(
      node.withExtraAttribute(
        'data-test-hook',
        'confirm',
        node.withExtraAttribute(
          'aria-describedby',
          'confirm-desc',
          node.withAccessibility(
            { role: 'dialog', label: { kind: 'Static', value: 'Confirm deletion' } },
            fuaran.modal({
              id: 'del-modal',
              heading: 'Confirm',
              open: { kind: 'Static', value: true },
              children: [fuaran.markdown('del-body', 'This cannot be undone.')],
            }),
          ),
        ),
      ),
    );

    const wrapper = wrapperTag(markup);
    expect(wrapper).toContain('data-fuaran-node-id="del-modal"');
    expect(wrapper).toContain('data-test-hook="confirm"');
    expect(wrapper).not.toContain('role=');
    expect(wrapper).not.toContain('aria-label');
    expect(wrapper).not.toContain('aria-describedby');
    expect(wrapper).not.toContain('aria-modal');

    expect(markup.match(/role="dialog"/g)?.length).toBe(1);
    expect(markup.match(/aria-modal="true"/g)?.length).toBe(1);
    expect(markup).toContain(
      '<div class="fuaran-modal-dialog" role="dialog" aria-modal="true" aria-label="Confirm deletion" aria-describedby="confirm-desc">',
    );
    expect(markup).toContain('<h2 class="fuaran-modal-heading">Confirm</h2>');
  });

  it('Phase 2877 — Popover is unchanged', () => {
    const markup = renderToHtml(
      fuaran.modal({
        id: 'pop-1',
        heading: 'Details',
        modality: 'Popover',
        anchor: 'trigger-1',
        open: { kind: 'Static', value: true },
        children: [fuaran.markdown('pop-body', 'Body')],
      }),
    );

    expect(markup).toContain('<div class="fuaran-popover-surface" role="dialog">');
    expect(markup).not.toContain('aria-modal');
    expect(markup).toContain('<h2 class="fuaran-popover-heading">Details</h2>');
  });
});
