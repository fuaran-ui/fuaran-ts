// ============================================================================
//  @fuaran-ui/renderer/render/core — the recursive node renderer.
//
//  Mirrors the F# reference renderer's `render` + `renderKind` functions: every
//  node renders to an outer wrapper `<div>` carrying `id`, `data-fuaran-node-id`,
//  the kind+style className, projected aria-* attributes, and sanitised
//  extra-attributes; the per-kind body renders as its single child. The
//  per-node render guard catches a throwing body so sibling nodes stay live
//  (suspended under an active ErrorBoundary, which wants the fallback subtree).
//
//  Class-name + ARIA parity with the F# renderer is the load-bearing property —
//  see classNames.ts.
// ============================================================================

import { createContext, useContext, useEffect, useRef } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';

import {
  type Binding,
  defaults,
  MAX_NODE_DEPTH,
  type Node,
  type NodeKind,
  type SemanticStyle,
  type StateBehaviour,
} from '@fuaran-ui/schema';
import type { FuaranTelemetrySink, RenderFailureSource } from '@fuaran-ui/telemetry';

import {
  type BindingSources,
  isNodeVisible,
  readState,
  renderText,
  type Resolution,
  resolve,
  selectSwitchCase,
  tryResolveFieldValue,
  tryResolveScalarText,
} from '../bindings.js';
import { collectFragments, createRenderBudget, tryEnterExpandedNode } from '../context.js';
import { deriveGuestPrivilege } from '../guestPrivilege.js';
import { mountBoundaryReanchorDeclarations } from '../theme.js';
import {
  accessibilityAttributes,
  forwardsToSemanticElement,
  tooltipHintId,
  tooltipRidesSemanticElement,
  withTooltipDescribedBy,
  partitionExtraAttributes,
} from '../accessibility.js';
import { motionVar, nodeClassName, textDirectionAttr } from '../classNames.js';
import type { RenderContext } from '../context.js';
import { sanitizeExtraAttributes } from '../sanitize.js';
import { deterministicCorrelationId } from '../treeModel.js';
import { renderCustom } from './Custom.js';
import { renderDisplay } from './Display.js';
import { ErrorBoundaryRenderer } from './ErrorBoundary.js';
import { renderFragmentRef } from './Fragment.js';
import { renderInput } from './Input.js';
import { renderLayout } from './Layout.js';
import { renderVis } from './Visualisation.js';

/** `resolve` for a slot that shows a figure or a list of its own: the rows of a calculation are
 * neither, so they are an error there, as in the reference host (Phase 3306). */
export const resolveHeld = <T,>(sources: BindingSources, binding: Binding<T>): Resolution<T> => {
  const resolution = resolve(sources, binding);
  return resolution.kind === 'Resolved' &&
    typeof resolution.value === 'object' &&
    tryResolveFieldValue((held) => held as T, sources, binding) === undefined
    ? { kind: 'Errored', message: 'the binding holds the rows of a calculation' }
    : resolution;
};

/** Project a NodeKind to "Layout.Stack" / "Display.KPI" / … for failure telemetry. */
export const nodeKindName = (kind: NodeKind<unknown>): string => {
  switch (kind.kind) {
    case 'Layout':
      return `Layout.${kind.layout.kind}`;
    case 'Display':
      return `Display.${kind.display.kind}`;
    case 'Input':
      return `Input.${kind.input.kind}`;
    case 'Visualisation':
      return `Visualisation.${kind.visualisation.kind}`;
    case 'Custom':
      return `Custom.${kind.moduleId}.${kind.componentId}`;
    case 'ErrorBoundary':
      return 'ErrorBoundary';
    case 'Switch':
      return 'Switch';
    case 'FragmentDecl':
      return 'FragmentDecl';
    case 'FragmentRef':
      return 'FragmentRef';
    case 'Mount':
      return `Mount.${kind.spec.scopeId}`;
  }
};

/** Render a list of child nodes with stable React keys. */
export const renderChildren = <TMsg,>(
  ctx: RenderContext<TMsg>,
  nodes: readonly Node<TMsg>[],
): ReactElement[] => nodes.map((child, i) => renderNode(ctx, child, `${child.id}:${i}`));

/** Per-`NodeKind` dispatch to the family sub-renderers. */
export const renderKind = <TMsg,>(
  ctx: RenderContext<TMsg>,
  parentNodeId: string,
  state: StateBehaviour<TMsg>,
  kind: NodeKind<TMsg>,
  // Phase 951 — the node's a11y projection, for the kinds that carry it on
  // their own semantic element. `{}` for every other kind.
  semanticAttrs: Record<string, string> = {},
  style: SemanticStyle = defaults.style,
): ReactNode => {
  switch (kind.kind) {
    case 'Layout':
      return renderLayout(ctx, parentNodeId, kind.layout, semanticAttrs);
    case 'Display':
      return renderDisplay(ctx, parentNodeId, state, kind.display, semanticAttrs, style);
    case 'Input':
      return renderInput(ctx, kind.input, semanticAttrs, style, parentNodeId);
    case 'Visualisation':
      return renderVis(ctx, parentNodeId, state, kind.visualisation);
    case 'ErrorBoundary':
      return <ErrorBoundaryRenderer ctx={ctx} parentNodeId={parentNodeId} spec={kind.spec} />;
    case 'Switch': {
      // State-bound conditional child (Phase 392). Resolve the state value at
      // `stateKey` from the (snapshot) sources, match its string form against
      // each case in order (first-match-wins), and render that case's child —
      // else the default. State transitions arrive as ordinary Action.SetState
      // (via runtime.setState); the host re-renders with an updated sources.state
      // and the switch re-selects — no bespoke dispatch path (FGP 3). SSR reads
      // the same initial state, so server + client first render match (hydration
      // parity, docs/SSR.md).
      // Phase 768 — the selector is any Binding. The State form keeps the
      // direct state-bag read (hydration-parity path, unchanged) with the
      // 768-form defaultValue seeding the un-written key; other bindings
      // resolve through the standard resolver (decoded Selection accessors
      // already project their field, the Phase 427/632 fix).
      const on = kind.spec.on;
      let raw: unknown;
      if (on.kind === 'State') {
        raw = readState(ctx.sources, on.key);
        if (raw === undefined) raw = on.defaultValue;
      } else {
        // Phase 1535 — the SCALAR resolver. `resolve`'s `Transform` arm is
        // row-shaped and cannot serve a string slot, so a computed selector fell
        // through to `default` on every host with nothing saying why. Every
        // other binding case resolves exactly as before.
        raw = tryResolveScalarText(ctx.sources, on);
      }
      const valueStr = raw === undefined || raw === null ? '' : String(raw);
      // Phase 1535 — first-match-wins over both kinds of case, through the one
      // shared definition, so this renderer and the server cannot drift on the
      // order or on what a predicate that fails to resolve means.
      const matched = selectSwitchCase(ctx.sources, valueStr, kind.spec.cases);
      return renderNode(ctx, matched ?? kind.spec.default);
    }
    case 'Custom':
      return renderCustom(ctx, parentNodeId, state, kind);
    case 'FragmentDecl':
      // The decl renders nothing visible — its body is the template the refs expand.
      return null;
    case 'FragmentRef':
      return renderFragmentRef(ctx, parentNodeId, kind.spec);
    case 'Mount': {
      // Isolation/embedding boundary (§4o), mirroring the reference renderer's
      // Mount arm (never a throw). The scope id is carried as a data attribute
      // so the boundary stays addressable across the isolation seam.
      //
      // Phase 1021 — THIS IS THE ONLY CALL TO `loadGuest` IN THE RENDERER, and
      // it derives the guest's privilege in the same expression that resolves
      // the guest. A host supplies a loader; it never constructs the guest's
      // context, so it cannot construct a privileged one. With no `guestSeam`
      // wired the guest is UNPRIVILEGED and its channel is clamped to `OutOnly`
      // — see `guestPrivilege.ts` for the whole contract and why the clamp
      // precedes every read.
      const spec = kind.spec;
      const guestTree = ctx.runtime.loadGuest?.(spec.scopeId);
      if (guestTree === undefined) {
        // No loader wired (the default / standalone / server case): a Mount is
        // inert. When no ancestor Box.themeScope is active this stays
        // byte-identical to the pre-1021 placeholder; when an ancestor
        // Box.themeScope is active, Phase 3343 re-anchors `--fuaran-*` tokens.
        const placeholderDecls = mountBoundaryReanchorDeclarations({
          rootTheme: ctx.rootTheme,
          activeThemeScope: ctx.activeThemeScope,
        });
        const placeholderStyle: CSSProperties | undefined =
          placeholderDecls.length > 0
            ? (Object.fromEntries(placeholderDecls) as CSSProperties)
            : undefined;
        return (
          <div
            className="fuaran-mount-placeholder"
            data-fuaran-mount-scope={spec.scopeId}
            {...(placeholderStyle !== undefined ? { style: placeholderStyle } : {})}
          >
            {`[fuaran:mount '${spec.scopeId}' — guest loader not attached]`}
          </div>
        );
      }

      const privilege = deriveGuestPrivilege(
        spec,
        ctx.runtime,
        // The raw bubble: a guest dispatch reaches the host ONLY here, tagged
        // with its scope, so the host's own TMsg stays behind the boundary. An
        // unwired port swallows it — inert, exactly like an unwired `onBubble`.
        (action) => ctx.runtime.bubbleGuestAction?.(spec.scopeId, action),
        ctx.runtime.guestSeam,
      );

      const reanchorDecls = privilege.inheritTheme
        ? privilege.guestTheme !== undefined
          ? mountBoundaryReanchorDeclarations({ guestTheme: privilege.guestTheme })
          : []
        : mountBoundaryReanchorDeclarations({
            guestTheme: privilege.guestTheme,
            rootTheme: ctx.rootTheme,
            activeThemeScope: ctx.activeThemeScope,
          });
      const boundaryStyle: CSSProperties | undefined =
        reanchorDecls.length > 0 ? (Object.fromEntries(reanchorDecls) as CSSProperties) : undefined;
      const effectiveGuestRootTheme = privilege.guestTheme ?? ctx.rootTheme;

      const guestCtx: RenderContext<unknown> = {
        sources: ctx.sources,
        runtime: privilege.runtime,
        dispatch: privilege.dispatch,
        fragments: collectFragments(new Map<string, Node<unknown>>(), guestTree),
        expandingFragments: new Set<string>(),
        inErrorBoundary: false,
        // The guest INHERITS the host's egress policy and hash floor. A guest
        // tree is composed by a host-side loader but is not thereby more trusted
        // than the tree that mounted it, and a guest able to WIDEN either would
        // make the ambient default reachable around. Narrowing for a guest is a
        // host act, available through `GuestSeam.wrapRuntime`.
        egressPolicy: ctx.egressPolicy,
        ...(ctx.customHashFloor !== undefined ? { customHashFloor: ctx.customHashFloor } : {}),
        // Phase 2074 — the guest is inside this renderer, so it shares its drag cell.
        ...(ctx.gridDrag !== undefined ? { gridDrag: ctx.gridDrag } : {}),
        ...(ctx.nodeDepth !== undefined ? { nodeDepth: ctx.nodeDepth } : {}),
        ...(ctx.renderBudget !== undefined ? { renderBudget: ctx.renderBudget } : {}),
        ...(privilege.inheritTheme && ctx.activeThemeScope !== undefined
          ? { activeThemeScope: ctx.activeThemeScope }
          : {}),
        ...(effectiveGuestRootTheme !== undefined ? { rootTheme: effectiveGuestRootTheme } : {}),
        ...(ctx.overlayPortalContainer !== undefined
          ? { overlayPortalContainer: ctx.overlayPortalContainer }
          : {}),
      };

      return (
        <div
          className="fuaran-mount-boundary"
          data-fuaran-mount-scope={spec.scopeId}
          {...(privilege.inheritTheme ? { 'data-fuaran-theme-inherit': 'true' } : {})}
          {...(boundaryStyle !== undefined ? { style: boundaryStyle } : {})}
        >
          {renderNode(guestCtx, guestTree)}
        </div>
      );
    }
  }
};

/**
 * Render a Fuaran `Node<TMsg>` to a React element against an explicit context.
 *
 * Phase 2074 — every node renders through `NodeView`, a component that is
 * skipped outright when its node, its context and every state key its subtree
 * READ are unchanged (see "The memo boundary" below). The element returned here
 * is cheap: no binding resolves until React renders it.
 */
export const renderNode = <TMsg,>(
  ctx: RenderContext<TMsg>,
  node: Node<TMsg>,
  key?: string,
): ReactElement => (
  <NodeView key={key} ctx={ctx as RenderContext<unknown>} node={node as Node<unknown>} />
);

/** The body of one node: its wrapper, its kind's body and its tooltip hint. */
const renderNodeBody = <TMsg,>(ctx: RenderContext<TMsg>, node: Node<TMsg>): ReactElement | null => {
  const id = node.id;
  const depth = ctx.nodeDepth ?? 1;
  const budget = ctx.renderBudget ?? createRenderBudget();

  if (depth > MAX_NODE_DEPTH) {
    if (ctx.runtime.warn) {
      ctx.runtime.warn(
        `[Fuaran] node '${id}' [subtree omitted: nesting exceeds the wire limit MaxDepth = ${MAX_NODE_DEPTH}]`,
      );
    }
    return (
      <div
        id={id}
        data-fuaran-node-id={id}
        data-fuaran-depth-exceeded={String(MAX_NODE_DEPTH)}
        className="fuaran-depth-exceeded"
        role="note"
      >
        {`[subtree omitted: nesting exceeds the wire limit MaxDepth = ${MAX_NODE_DEPTH}]`}
      </div>
    );
  }

  if (ctx.expandingFragments.size > 0 && !tryEnterExpandedNode(budget)) {
    let fragName = '';
    for (const f of ctx.expandingFragments) fragName = f;
    return (
      <div
        className="fuaran-depth-exceeded"
        data-fuaran-fragment-budget="exceeded"
        data-fuaran-fragment={fragName}
      >
        {`[fuaran:fragment budget exceeded '${fragName}']`}
      </div>
    );
  }

  const childCtx: RenderContext<TMsg> = { ...ctx, nodeDepth: depth + 1, renderBudget: budget };

  // Phase 1535 — CONDITIONAL PRESENCE, before anything else is computed. A
  // resolved `false` on `node.visible` removes the node entirely: no element,
  // no placeholder, no `aria-hidden`, nothing in the layout and nothing in the
  // accessibility tree. Absence, an unresolved predicate and an errored one all
  // render — a missing source silently hiding content is the one failure a
  // reader cannot see, cannot report and cannot work around.
  //
  // The rule is `isNodeVisible`, shared with the server renderer, and the guard
  // sits on this one function rather than at every call site that produces a
  // child, so a kind added tomorrow inherits it without anyone remembering to.
  if (!isNodeVisible(ctx.sources, node)) return null;

  let className = nodeClassName(node.kind, node.style);
  if (node.motion !== undefined) className += ` fuaran-motion-${motionVar(node.motion)}`;

  // Phase 1112 -- the node-level tooltip trait. An EMPTY resolved hint emits
  // nothing at all: a declared hint that says nothing is markup that reveals an
  // empty box on hover, and the wrapper class / focus stop / describedby would
  // then advertise a description that is not there.
  const resolvedHint =
    node.tooltip === undefined ? undefined : renderText(ctx.sources, node.tooltip);
  const tooltipText =
    resolvedHint !== undefined && resolvedHint.trim() !== '' ? resolvedHint : undefined;
  if (tooltipText !== undefined) className += ' fuaran-has-tooltip';

  // Phase 951 — route the projection. A kind whose body IS the node's semantic
  // element takes the a11y attributes (plus the `aria-*` half of
  // extraAttributes) onto that element; the wrapper keeps only the `data-*`
  // addressing half, beside data-fuaran-node-id. Every other kind is unchanged:
  // a11y first, then extras (extras override), on the wrapper. Parity-locked
  // with the F# tiers via the same predicate — see forwardsToSemanticElement.
  const attrs: Record<string, string> = {};
  const semanticAttrs: Record<string, string> = {};
  // Phase 1472 / Phase 1696 — the DECLARED direction rides the wrapper, first
  // among the attributes that follow `class`, exactly as the server renderer
  // emits it: the served DOM and the hydrated one must carry the same attribute
  // or hydration finds markup it did not produce. The `fuaran-dir-*` class in
  // `className` isolates the run (§3.1 rule 2); this states which way it reads
  // (rule 1).
  const direction = textDirectionAttr(node.style.direction);
  if (direction !== undefined) attrs['dir'] = direction;
  const forwards = forwardsToSemanticElement(node.kind);
  const target = forwards ? semanticAttrs : attrs;
  for (const [k, v] of accessibilityAttributes(ctx.sources, node.accessibility)) target[k] = v;
  if (node.extraAttributes !== undefined) {
    const extras = sanitizeExtraAttributes(node.extraAttributes);
    if (forwards) {
      const [dataHalf, ariaHalf] = partitionExtraAttributes(extras);
      Object.assign(attrs, dataHalf);
      Object.assign(semanticAttrs, ariaHalf);
    } else {
      Object.assign(attrs, extras);
    }
  }

  // Phase 1112 -- route the hint's description and, where the wrapper is the
  // described element, its focus stop. The two travel together by construction:
  // see `tooltipRidesSemanticElement`. Emitted attribute-for-attribute as the
  // server renderer emits them, so the hydrated DOM matches the served one.
  if (tooltipText !== undefined) {
    const hintId = tooltipHintId(id);
    if (tooltipRidesSemanticElement(node.kind)) {
      withTooltipDescribedBy(hintId, semanticAttrs);
    } else {
      withTooltipDescribedBy(hintId, attrs);
      attrs['tabIndex'] = '0';
    }
    ensureTooltipDismissal();
  }

  let kindBody: ReactNode;
  try {
    kindBody = renderKind(childCtx, id, node.state, node.kind, semanticAttrs, node.style);
  } catch (ex) {
    if (ctx.inErrorBoundary) throw ex;
    kindBody = renderFailure(id, nodeKindName(node.kind), ex, ctx);
  }

  // The hint element itself -- a sibling of the body inside the wrapper, which is
  // what makes it HOVERABLE: the pointer moving from the node onto the hint never
  // leaves the wrapper, so the `:hover` that revealed it still holds (WCAG
  // 1.4.13). Placed after the body so the reading order is thing-then-description.
  return (
    <div id={id} data-fuaran-node-id={id} className={className} {...attrs}>
      {kindBody}
      {tooltipText !== undefined && (
        <span id={tooltipHintId(id)} className="fuaran-tooltip" role="tooltip">
          {tooltipText}
        </span>
      )}
    </div>
  );
};

// --- The memo boundary (Phase 2074 / Phase 1765) ------------------------------
//
// A node re-renders when, and only when, one of three things moved:
//
//   1. the node itself — `apply` rebuilds only the spine above an edit, so an
//      unchanged subtree keeps its identity and identity is a sound test;
//   2. the context, compared field by field (a derived context such as
//      `{ ...ctx, inErrorBoundary: true }` is a new object each render but the
//      same context), with every BindingSources member outside the four reactive
//      channel bags (`state`, `filters`, `selections`, `queryResults`) compared
//      by identity;
//   3. a `state`, `filters`, `selections` or `queryResults` key the node's
//      SUBTREE read on an earlier render (including transitive `Query.dependsOn`
//      filter reads, and every `state` write for `Binding.Computed` and
//      `NodeKind.Custom` per WIRE_FORMAT.md §27.8.2).
//
// What a subtree reads is RECORDED per channel: the node renders against
// recording channel views that note every key looked up through them, and each
// note propagates to every ancestor node, because an ancestor that skips also
// skips its descendants. Enumerating a bag (`Object.keys`, a spread,
// `JSON.stringify`) marks the reader as depending on ALL of that bag.
//
// Handlers and effects outlive the render that created them, and a skipped
// node keeps its old ones. They read channels through the same views, which are
// RETARGETED to the newest bags whenever the node is skipped (and pass that
// to every descendant that shares the bag), so a handler acting at dispatch
// time sees the channels of the latest render, exactly as before memoisation.

type ChannelBag = Readonly<Record<string, unknown>>;

class BagReads {
  /** The bag this node last rendered with, or was carried forward to. */
  raw: ChannelBag | undefined;
  /** Every key this node's subtree has read. */
  readonly keys = new Set<string>();
  /** True once the subtree has enumerated the bag (or holds an opaque reader). */
  all = false;
  /** The descendants that render against this node's bag unchanged. */
  readonly sharers = new Set<BagReads>();

  constructor(readonly parent: BagReads | undefined) {}

  note(key: string): void {
    // Every ancestor already holds a key its descendant holds, so the walk can
    // stop at the first one that has it.
    for (let r: BagReads | undefined = this; r !== undefined && !r.keys.has(key); r = r.parent) {
      r.keys.add(key);
    }
  }

  noteAll(): void {
    for (let r: BagReads | undefined = this; r !== undefined && !r.all; r = r.parent) {
      r.all = true;
    }
  }

  retarget(raw: ChannelBag | undefined): void {
    if (this.raw === raw) return;
    this.raw = raw;
    for (const s of this.sharers) s.retarget(raw);
  }

  /** Would this subtree read the same values from `next` as from its current bag? */
  unchangedIn(next: ChannelBag | undefined): boolean {
    const prev = this.raw;
    if (prev === next) return true;
    if (this.all) return false;
    for (const key of this.keys) {
      const hadPrev = prev !== undefined && Object.prototype.hasOwnProperty.call(prev, key);
      const hadNext = next !== undefined && Object.prototype.hasOwnProperty.call(next, key);
      if (hadPrev !== hadNext) return false;
      if (hadPrev && !Object.is(prev![key], next![key])) return false;
    }
    return true;
  }
}

interface ChannelReads {
  readonly state: BagReads;
  readonly filters: BagReads;
  readonly selections: BagReads;
  readonly queryResults: BagReads;
}

/** The recording views handed out, and whose reads each one notes. */
const viewOwners = new WeakMap<object, BagReads>();

const recordingView = (reads: BagReads): ChannelBag => {
  const view = new Proxy({} as Record<string, unknown>, {
    get: (_t, key) => {
      if (typeof key !== 'string') return undefined;
      reads.note(key);
      return reads.raw?.[key];
    },
    has: (_t, key) => {
      if (typeof key !== 'string') return false;
      reads.note(key);
      return reads.raw !== undefined && key in reads.raw;
    },
    getOwnPropertyDescriptor: (_t, key) => {
      if (typeof key !== 'string') return undefined;
      reads.note(key);
      const raw = reads.raw;
      if (raw === undefined || !Object.prototype.hasOwnProperty.call(raw, key)) return undefined;
      return { value: raw[key], writable: false, enumerable: true, configurable: true };
    },
    ownKeys: () => {
      reads.noteAll();
      return reads.raw === undefined ? [] : Reflect.ownKeys(reads.raw);
    },
    set: () => false,
    defineProperty: () => false,
    deleteProperty: () => false,
  });
  viewOwners.set(view, reads);
  return view;
};

/** The nearest enclosing node's channel records — where a node's reads propagate to. */
const ReadsContext = createContext<ChannelReads | undefined>(undefined);

const sameMembers = (a: object, b: object, ...skips: string[]): boolean => {
  if (a === b) return true;
  const skipSet = new Set(skips);
  const ak = Object.keys(a).filter((k) => !skipSet.has(k));
  const bk = Object.keys(b).filter((k) => !skipSet.has(k));
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
      return false;
  }
  return true;
};

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
};

/** The context unchanged in everything outside the four per-key tracked channel bags. */
const sameContextBesideTrackedSources = (
  a: RenderContext<unknown>,
  b: RenderContext<unknown>,
): boolean =>
  a === b ||
  (sameMembers(a, b, 'sources', 'renderBudget') &&
    // `expandingFragments` is a fresh Set per expansion; its CONTENT is the fact.
    sameSet(a.expandingFragments, b.expandingFragments) &&
    sameMembers(a.sources, b.sources, 'state', 'filters', 'selections', 'queryResults'));

/** The raw bag behind a (possibly recording) channel bag, and the record that owns it. */
const unwrapBag = (
  bag: ChannelBag | undefined,
): { readonly raw: ChannelBag | undefined; readonly owner: BagReads | undefined } => {
  if (bag === undefined) return { raw: undefined, owner: undefined };
  const owner = viewOwners.get(bag);
  return owner === undefined ? { raw: bag, owner: undefined } : { raw: owner.raw, owner };
};

interface ChannelOwners {
  state: BagReads | undefined;
  filters: BagReads | undefined;
  selections: BagReads | undefined;
  queryResults: BagReads | undefined;
}

interface ChannelViews {
  readonly state: ChannelBag;
  readonly filters: ChannelBag;
  readonly selections: ChannelBag;
  readonly queryResults: ChannelBag;
}

interface NodeViewMemo {
  readonly reads: ChannelReads;
  readonly views: ChannelViews;
  readonly owners: ChannelOwners;
  node: Node<unknown> | undefined;
  ctx: RenderContext<unknown> | undefined;
  element: ReactElement | null;
}

const syncSharer = (
  owners: ChannelOwners,
  slot: keyof ChannelOwners,
  reads: BagReads,
  nextOwner: BagReads | undefined,
): void => {
  if (nextOwner !== owners[slot]) {
    owners[slot]?.sharers.delete(reads);
    nextOwner?.sharers.add(reads);
    owners[slot] = nextOwner;
  }
};

function NodeView({
  ctx,
  node,
}: {
  readonly ctx: RenderContext<unknown>;
  readonly node: Node<unknown>;
}): ReactElement | null {
  const parent = useContext(ReadsContext);
  const memoRef = useRef<NodeViewMemo | undefined>(undefined);
  if (memoRef.current === undefined) {
    const reads: ChannelReads = {
      state: new BagReads(parent?.state),
      filters: new BagReads(parent?.filters),
      selections: new BagReads(parent?.selections),
      queryResults: new BagReads(parent?.queryResults),
    };
    memoRef.current = {
      reads,
      views: {
        state: recordingView(reads.state),
        filters: recordingView(reads.filters),
        selections: recordingView(reads.selections),
        queryResults: recordingView(reads.queryResults),
      },
      owners: {
        state: undefined,
        filters: undefined,
        selections: undefined,
        queryResults: undefined,
      },
      node: undefined,
      ctx: undefined,
      element: null,
    };
  }
  const memo = memoRef.current;
  const { reads } = memo;
  const stateBag = unwrapBag(ctx.sources.state);
  const filtersBag = unwrapBag(ctx.sources.filters);
  const selectionsBag = unwrapBag(ctx.sources.selections);
  const queryResultsBag = unwrapBag(ctx.sources.queryResults);

  // A descendant rendering against this node's bags unchanged is retargeted
  // with them, so its handlers see the newest bags even while it is skipped.
  syncSharer(memo.owners, 'state', reads.state, stateBag.owner);
  syncSharer(memo.owners, 'filters', reads.filters, filtersBag.owner);
  syncSharer(memo.owners, 'selections', reads.selections, selectionsBag.owner);
  syncSharer(memo.owners, 'queryResults', reads.queryResults, queryResultsBag.owner);

  useEffect(
    () => () => {
      memo.owners.state?.sharers.delete(reads.state);
      memo.owners.filters?.sharers.delete(reads.filters);
      memo.owners.selections?.sharers.delete(reads.selections);
      memo.owners.queryResults?.sharers.delete(reads.queryResults);
    },
    [memo, reads],
  );

  if (
    ctx.expandingFragments.size === 0 &&
    memo.node === node &&
    memo.ctx !== undefined &&
    sameContextBesideTrackedSources(memo.ctx, ctx) &&
    reads.state.unchangedIn(stateBag.raw) &&
    reads.filters.unchangedIn(filtersBag.raw) &&
    reads.selections.unchangedIn(selectionsBag.raw) &&
    reads.queryResults.unchangedIn(queryResultsBag.raw)
  ) {
    reads.state.retarget(stateBag.raw);
    reads.filters.retarget(filtersBag.raw);
    reads.selections.retarget(selectionsBag.raw);
    reads.queryResults.retarget(queryResultsBag.raw);
    memo.ctx = ctx;
    // The same element: React skips this subtree without rendering it.
    return memo.element;
  }

  // Rendering: only THIS record moves to the new bags. Its sharers are compared
  // (and moved) as React reaches them; moving them here would make every
  // descendant look unchanged against the very bag it is about to be judged on.
  reads.state.raw = stateBag.raw;
  reads.filters.raw = filtersBag.raw;
  reads.selections.raw = selectionsBag.raw;
  reads.queryResults.raw = queryResultsBag.raw;
  // WIRE_FORMAT.md §27.8.2 — a Custom node's host renderer may read any state
  // key, so every state write makes it stale while filter, selection and query
  // writes leave it clean.
  if (node.kind.kind === 'Custom') reads.state.noteAll();

  const tracked: RenderContext<unknown> = {
    ...ctx,
    sources: {
      ...ctx.sources,
      state: memo.views.state,
      filters: memo.views.filters,
      selections: memo.views.selections,
      queryResults: memo.views.queryResults,
    },
  };
  const body = renderNodeBody(tracked, node);
  const element = <ReadsContext.Provider value={reads}>{body}</ReadsContext.Provider>;
  memo.node = node;
  memo.ctx = ctx;
  memo.element = element;
  return element;
}

// --- The tooltip dismissal listener (Phase 1112) ------------------------------
//
// WCAG 1.4.13 asks that content revealed on hover or focus be DISMISSIBLE without
// moving the pointer or the focus. The reveal itself is pure CSS -- the reference
// stylesheet shows `.fuaran-tooltip` on `:hover` / `:focus-within` of its
// `.fuaran-has-tooltip` wrapper -- so the only thing script has to add is Escape,
// and it adds it by writing `data-fuaran-tooltip-dismissed` on the wrapper, which
// the stylesheet's last rule reads.
//
// ONE DOCUMENT-LEVEL LISTENER, not a per-node handler, for two reasons that are
// not stylistic. A per-node handler only fires when focus is already inside that
// node, so a POINTER user hovering a hint -- the commonest case there is -- could
// never dismiss it; the key event goes to the document. And the node renderer is
// not a component, so it cannot hold an effect of its own.
//
// Installed lazily on the first hint rendered, and idempotent. It writes and
// clears one attribute and touches nothing React owns, so a re-render never
// fights it. Parity-locked with the F# client renderer's twin.
let tooltipDismissalInstalled = false;

const clearDismissedTooltips = (): void => {
  for (const el of Array.from(document.querySelectorAll('[data-fuaran-tooltip-dismissed]'))) {
    if (!el.matches(':hover') && !el.matches(':focus-within')) {
      el.removeAttribute('data-fuaran-tooltip-dismissed');
    }
  }
};

const ensureTooltipDismissal = (): void => {
  if (tooltipDismissalInstalled || typeof document === 'undefined') return;
  tooltipDismissalInstalled = true;

  document.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key !== 'Escape') return;
    // The hints currently showing are exactly the wrappers under the pointer or
    // holding focus -- the same selector the stylesheet reveals on, so the two
    // can never disagree about which hint Escape is aimed at.
    const showing = document.querySelectorAll(
      '.fuaran-has-tooltip:hover, .fuaran-has-tooltip:focus-within',
    );
    for (const el of Array.from(showing)) {
      el.setAttribute('data-fuaran-tooltip-dismissed', '');
    }
  });

  document.addEventListener('pointerout', clearDismissedTooltips);
  document.addEventListener('focusout', clearDismissedTooltips);
};

// Canonical React-free definition lives in `../treeModel.js` (Phase 2045);
// re-exported here so existing callers keep working.
export { deterministicCorrelationId };

/** The message a render failure shows and records: the error's own, else its string form. */
const failureMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** What a failure route needs to record the failure it shows (Phase 2920). */
export interface RenderFailureReport {
  readonly sink: FuaranTelemetrySink | undefined;
  readonly warn: ((message: string) => void) | undefined;
  /** The host's session context, whose two ids every record carries (Phase 2931). */
  readonly sessionContext: Readonly<Record<string, string>> | undefined;
}

/** The report a context carries: its host's sink, warn port and session context. */
export const renderFailureReportOf = <TMsg,>(ctx: RenderContext<TMsg>): RenderFailureReport => ({
  sink: ctx.telemetrySink,
  warn: ctx.runtime.warn,
  sessionContext: ctx.sessionContext,
});

// The session-context keys a record's `promptId` / `userId` are read under,
// spelled as the reference host's `promptIdKey` / `userIdKey` (Phase 2931).
const promptIdKey = 'promptId';
const userIdKey = 'userId';

/**
 * The record's ids from the host's session context, as the reference host's
 * `Map.tryFind`: a key that is absent (or an empty map, or no map) leaves its
 * field off the record rather than fabricating one; any other key is ignored.
 */
const sessionIds = (
  sessionContext: Readonly<Record<string, string>> | undefined,
): { promptId?: string; userId?: string } => {
  const promptId = sessionContext?.[promptIdKey];
  const userId = sessionContext?.[userIdKey];
  return {
    ...(typeof promptId === 'string' ? { promptId } : {}),
    ...(typeof userId === 'string' ? { userId } : {}),
  };
};

interface RenderFailureRecorderProps {
  readonly report: RenderFailureReport;
  readonly nodeId: string;
  readonly kindName: string;
  readonly message: string;
  readonly caughtBy: RenderFailureSource;
}

/**
 * Records one render failure through the host's sink, as the reference host's
 * `emitRenderFailureWithContext` does, and renders nothing.
 *
 * It records from an EFFECT, never from the render that caught the failure:
 * React may render a component, and call a boundary's fallback, more than once
 * for one failure shown (StrictMode, a retried render, a re-render of a parent),
 * and the record is of the failure the page shows, once. The ref keys the
 * failure, so StrictMode's second effect pass, and a later render of the same
 * failure, record nothing; a different failure at the same place records again.
 *
 * A sink that throws is isolated: telemetry must never turn a render failure
 * into a render crash. It is warned about rather than swallowed silently, as
 * on the reference host, because the record it lost is the one anybody was
 * going to read.
 */
function RenderFailureRecorder({
  report,
  nodeId,
  kindName,
  message,
  caughtBy,
}: RenderFailureRecorderProps): null {
  const recorded = useRef<string | undefined>(undefined);
  useEffect(() => {
    const key = `${caughtBy}|${nodeId}|${kindName}|${message}`;
    if (recorded.current === key) return;
    recorded.current = key;
    const record = report.sink?.recordRenderFailure;
    if (record === undefined) return;
    try {
      record({
        nodeId,
        nodeKindName: kindName,
        errorMessage: message,
        caughtBy,
        correlationId: deterministicCorrelationId(`${nodeId}|${kindName}`),
        ...sessionIds(report.sessionContext),
        timestamp: new Date().toISOString(),
      });
    } catch (ex) {
      report.warn?.(
        `the telemetry sink threw while recording a render failure for '${nodeId}': ${String(ex)}`,
      );
    }
  }, [report, nodeId, kindName, message, caughtBy]);
  return null;
}

/**
 * The recorder for one failure, or nothing when the host's sink does not take
 * render failures (no sink, or one written before the member): the page is then
 * the element tree it was before Phase 2920, node for node.
 */
export const recordRenderFailure = (
  report: RenderFailureReport,
  nodeId: string,
  kindName: string,
  error: unknown,
  caughtBy: RenderFailureSource,
): ReactElement | null =>
  report.sink?.recordRenderFailure === undefined ? null : (
    <RenderFailureRecorder
      report={report}
      nodeId={nodeId}
      kindName={kindName}
      message={failureMessage(error)}
      caughtBy={caughtBy}
    />
  );

/**
 * The per-node guard's element for a node whose render threw (the reference
 * host's `ElementPlan.renderFailure`, its text `RenderParity.renderFailureText`,
 * Phase 2041). The guard in `renderNode` emits it for a kind that throws while
 * it renders; the `Custom` arm emits it for a registered component that throws
 * when React renders it, which is after `renderNode` has returned. Its
 * correlation id is the reference host's `RenderParity.renderFailureCorrelationId`
 * of the node id and kind name, so the same failure carries the same id on
 * every render and on both tiers (Phase 2919). The failure is recorded through
 * `ctx`'s telemetry sink as a `per-node-guard` failure carrying that id (Phase
 * 2920).
 */
export const renderFailure = <TMsg,>(
  id: string,
  kindName: string,
  error: unknown,
  ctx: RenderContext<TMsg>,
): ReactElement => (
  <div
    className="fuaran-node-fallback"
    data-fuaran-render-failed="true"
    data-fuaran-render-correlation={deterministicCorrelationId(`${id}|${kindName}`)}
  >
    {`[fuaran: render failed for '${id}' (${kindName}) — ${failureMessage(error)}]`}
    {recordRenderFailure(renderFailureReportOf(ctx), id, kindName, error, 'per-node-guard')}
  </div>
);
