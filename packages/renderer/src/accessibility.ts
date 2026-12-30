// ============================================================================
//  @fuaran-ui/renderer/accessibility — project a Node's Accessibility trait
//  into the (attr-name, attr-value) pairs the outer wrapper emits as DOM
//  attributes. Port of the F# renderer's `accessibilityAttributes` helper
//  (Phase 12.I). Kept as a pure function so it is testable in isolation.
//
//  aria-labelledby / aria-describedby carry the referenced node's HTML id
//  (the NodeId's inner string), matching what the renderer emits as `id`.
//
//  WHERE the projection lands is a separate question from what it contains, and
//  `forwardsToSemanticElement` below is the answer — a kind whose body IS the
//  node's semantic element carries it there instead of on the wrapper. Port of
//  the F# tier's predicate; the two must not diverge or the emitted DOM forks
//  by host.
// ============================================================================

import type { Accessibility, NodeKind } from '@fuaran-ui/schema';

import {
  type BindingSources,
  cellToText,
  fieldUnitText,
  resolveScalarBool,
  resolveScalarWithFieldWith,
  withUnit,
} from './bindings.js';

/**
 * Project an optional `Accessibility` (resolved against the supplied sources)
 * into ordered `[name, value]` attribute pairs. Order matches the F# helper:
 * label, labelledby, describedby, role, live, hidden.
 */
export const accessibilityAttributes = (
  sources: BindingSources,
  a11y: Accessibility | undefined,
): Array<readonly [string, string]> => {
  if (a11y === undefined) return [];
  const pairs: Array<readonly [string, string]> = [];

  // Phase 1665 — the SCALAR resolver on `label`, closing the asymmetry with
  // `hidden` that the note below recorded as a deliberate deferral.
  // `tryResolve`'s `Transform` arm is ROW-shaped, and on an erased host `unbox`
  // is the identity, so the rows array reached the attribute: this tier emitted
  // `aria-label="[object Object]"` for the one wire spelling of "name this
  // region after what is in it". (The reference host's cast throws and is caught
  // into an errored resolution, so IT emitted no name at all — two different
  // wrong renderings of one document, neither reported, on the one trait with no
  // visible output to notice.) `tryResolveScalarText` reads the 1x1 result cell
  // through the same coercion every other text slot uses; every other binding
  // case resolves exactly as before, so no shipped document changes what it
  // renders. Pinned by `nodes/a11y-wrapper-transform-label` and the `behaviour`
  // vectors in the corpus's `a11y-contract.json`.
  //
  // Phase 2209 — a name read from a `Transform` is a VALUE read from a field, so
  // it says what the value measures: the bound field's unit text follows it
  // (WIRE_FORMAT §3.6.27, read site 4). The empty-name filter runs first, so a
  // unit never rescues an empty name. Mirrors the reference's projection.
  if (a11y.label !== undefined) {
    const { resolution, field } = resolveScalarWithFieldWith(cellToText, sources, a11y.label);
    // An empty accessible name is worse than none: it silences the content that
    // would otherwise have named the node.
    if (resolution.kind === 'Resolved' && resolution.value !== '') {
      const unit = field === undefined ? undefined : fieldUnitText(field);
      pairs.push(['aria-label', withUnit(unit, resolution.value)]);
    }
  }
  if (a11y.labelledBy !== undefined) pairs.push(['aria-labelledby', a11y.labelledBy]);
  if (a11y.describedBy !== undefined) pairs.push(['aria-describedby', a11y.describedBy]);
  if (a11y.role !== undefined) pairs.push(['role', a11y.role]);
  if (a11y.liveRegion !== undefined) pairs.push(['aria-live', a11y.liveRegion]);
  // Phase 1535 — the SCALAR resolver on `hidden`. `tryResolve`'s `Transform`
  // arm is row-shaped, so a pipeline yielding the 1x1 bool cell an author
  // obviously meant here ("hide it when the grid is empty") could never resolve.
  // `resolveScalarBool` reads the lone cell through the same coercion every
  // other scalar slot uses; every other binding case resolves exactly as before,
  // so no shipped document changes what it renders.
  //
  // `label` takes the same scalar path since Phase 1665 — the asymmetry this
  // note used to record as deliberate is closed, and the two adjacent
  // `Binding` slots of one trait now resolve by one rule. See the block above
  // it and `WIRE_FORMAT.md`'s accessibility-trait render obligations.
  if (a11y.hidden !== undefined) {
    const hidden = resolveScalarBool(sources, a11y.hidden);
    if (hidden.kind === 'Resolved' && hidden.value) pairs.push(['aria-hidden', 'true']);
  }

  return pairs;
};

/**
 * Does this kind render a body that IS the node's semantic element — so the
 * a11y projection belongs on the body, not on the wrapper `<div>`?
 *
 * Three conditions, all required (the F# tier's `docs/DECISIONS.md` D4):
 *
 *  1. the body is a SINGLE root element — not a container of siblings, not a
 *     label-wrapped control;
 *  2. that element carries native semantics of its own (an interactive role, or
 *     a graphic), so `role` / `aria-*` on an ancestor `<div>` is announced
 *     against the wrong node;
 *  3. the element IS the node — nothing else in the body competes for the
 *     accessible name.
 *
 * `Link` (`<a>`), `Button` (`<button>`) and `Image` (`<img>`) satisfy all three.
 * The form-field kinds deliberately do NOT: `Select` renders
 * `<label><span>…</span><select></label>`, so the control is not the body root
 * (1) and the wrapping `<label>` already supplies an accessible name (3).
 *
 * Kind-level by construction: the wrapper must decide before the body is
 * rendered, and the only thing it has then is the `NodeKind`. Where an arm has a
 * runtime branch (the protected-email `Link`), the ARM owns placement within its
 * own body.
 */
export const forwardsToSemanticElement = (kind: NodeKind<unknown>): boolean => {
  switch (kind.kind) {
    case 'Display':
      return kind.display.kind === 'Link' || kind.display.kind === 'Image';
    case 'Input':
      return kind.input.kind === 'Button';
    case 'Layout':
      // Phase 2877 — a blocking Modal's `.fuaran-modal-dialog` IS the single
      // semantic dialog element; forwarding avoids a nested dialog on the outer
      // `.fuaran-node` wrapper. Popovers stay unchanged.
      return kind.layout.kind === 'Modal' && kind.layout.spec.modality !== 'Popover';
    default:
      return false;
  }
};

/**
 * Split already-sanitised `extraAttributes` into the half that stays on the
 * wrapper and the half that follows the a11y projection: `[data-*, aria-*]`.
 *
 * `data-*` is ADDRESSING — it sits beside `data-fuaran-node-id`, which layout
 * observers, DOM-snapshot hooks and the in-page introspection surface scan for,
 * so moving it would move the node's address. An `aria-*` hatch is an
 * accessibility attribute and belongs wherever the accessibility attributes go.
 *
 * Only consulted for a kind that forwards — elsewhere both halves land on the
 * wrapper, exactly as before.
 */
export const partitionExtraAttributes = (
  attrs: Record<string, string>,
): [Record<string, string>, Record<string, string>] => {
  const data: Record<string, string> = {};
  const aria: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('aria-')) aria[k] = v;
    else data[k] = v;
  }
  return [data, aria];
};

// --- The node-level tooltip trait (Phase 1112) -------------------------------
//
// A tooltip is a DESCRIPTION of the node, revealed by the renderer's own hover /
// focus / long-press affordance and announced through `aria-describedby`. One
// principle decides both placement questions, and getting either wrong makes the
// hint reach nobody: THE ELEMENT THAT CARRIES `aria-describedby` MUST BE THE
// ELEMENT THAT TAKES FOCUS. A node whose body is not a focus stop therefore needs
// one -- `tabindex="0"` on the wrapper -- or the hint is pointer-only (WCAG
// 2.1.1).

/**
 * Does a node-level tooltip's `aria-describedby` ride the kind's own semantic
 * element (rather than the wrapper)? True exactly when the projection forwards
 * AND the forwarded-to element is a native focus stop.
 *
 * `Image` forwards its projection and `<img>` takes no focus, so an image with a
 * hint takes the wrapper description AND the wrapper focus stop -- the pair, or
 * neither. That is the case that shows this is not simply
 * `forwardsToSemanticElement`.
 *
 * Composed over `forwardsToSemanticElement` rather than restating its arms, so a
 * kind added there (`Media` and `Embed` are the two this tier still owes) is
 * picked up here by the same edit.
 */
export const tooltipRidesSemanticElement = (kind: NodeKind<unknown>): boolean => {
  if (!forwardsToSemanticElement(kind)) return false;
  switch (kind.kind) {
    // `<button>`, `<a href>`, `<video controls>` / `<audio controls>` and
    // `<iframe>` are each a native focus stop.
    case 'Input':
      return kind.input.kind === 'Button';
    case 'Display':
      return (
        kind.display.kind === 'Link' ||
        kind.display.kind === 'Media' ||
        kind.display.kind === 'Embed'
      );
    default:
      return false;
  }
};

/**
 * The DOM id of the hint element a node's tooltip renders as. Derived from the
 * node id so every host computes the same string without carrying a second
 * identifier on the wire.
 */
export const tooltipHintId = (nodeId: string): string => `${nodeId}-tooltip`;

/**
 * Merge a tooltip's hint id into an attribute map's `aria-describedby`.
 *
 * Appended, never substituted: `aria-describedby` is an ID LIST, and a node that
 * declares `accessibility.describedBy` AND carries a hint has said two different
 * things a reader is owed both of.
 */
export const withTooltipDescribedBy = (hintId: string, attrs: Record<string, string>): void => {
  const existing = attrs['aria-describedby'];
  attrs['aria-describedby'] = existing === undefined ? hintId : `${existing} ${hintId}`;
};
