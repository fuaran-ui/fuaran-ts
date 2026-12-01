// ============================================================================
//  @fuaran-ui/renderer/render/Custom — NodeKind.Custom bounded escape (Phase 70).
//  Dispatches to the per-instance custom-renderer registry, with:
//    0. an UNREGISTERED renderer is the placeholder, whatever the node declares
//       (Phase 2898): with no registered body there is nothing to refuse, so
//       the hash verdict, the refusal and state.onError are not reached.
//    1. content-hash verification (pre-dispatch), under the HOST'S FLOOR
//       (`customHash.ts`, Phase 1021): Match / NoTreeHash → render;
//       RegistryNoHash / MismatchAdvisory → warn + render; MismatchStrict /
//       Unverifiable → warn + route through state.onError (or the refusal
//       element when absent).
//    2. post-paint DOM walk for declared exposedNodeIds (browser only) — warns
//       when a declared interior id never appears in the rendered subtree.
//    3. a registered React component that THROWS reaches the render-failure
//       route (Phase 2916): the enclosing ErrorBoundary's fallback when one
//       encloses the node, else the per-node guard's failure element,
//       recorded through the host's telemetry sink as the guard's (Phase 2920).
//
//  Phase 1021 removed the TREE-RECORD-AUTHORITATIVE strictness read that used to
//  live here (`treeHash.strictness === 'StrictReplay' ? … : …`). Strictness is
//  a host floor a tree may only TIGHTEN; the join lives in `customHash.ts` so
//  this arm and the reference host reach the same verdict from the same rule.
//
//  Phase 2898 — the markup is the reference host's (its `RenderParity` module,
//  which both of its renderers emit): the wrapper around a registered body
//  (exposed ids declared, or an advisory mismatch), the unregistered
//  placeholder and the strict refusal element. A page a server rendered
//  hydrates here without its Custom markup being discarded. The pinned goldens
//  are `test/customMarkupParity.test.tsx`.
//
//  Phase 2916 — the refusal's text names the verdict's reason, a mismatch or a
//  hash the enforcing floor cannot verify, never a policy; every plan builds its
//  per-component class from the ids sanitised as the node's kind class is, and
//  keeps the raw ids in its data attributes and text.
// ============================================================================

import { useEffect } from 'react';
import type { ReactElement, ReactNode } from 'react';

import type { ContentHash, NodeKind, StateBehaviour } from '@fuaran-ui/schema';

import { sanitiseClassFragment } from '../classNames.js';
import type { RenderContext } from '../context.js';
import { classifyCustomHashUnder, customHashFloorOf } from '../customHash.js';
import type { CustomHashOutcome } from '../customHash.js';
import { GenericErrorBoundary } from './ErrorBoundary.js';
import { deterministicCorrelationId, nodeKindName, renderFailure, renderNode } from './core.js';

type CustomKind<TMsg> = Extract<NodeKind<TMsg>, { kind: 'Custom' }>;

const renderHash = (h: ContentHash | undefined): string =>
  h ? `${h.algorithm}:${h.hash}` : '(none)';

const formatHashMismatchPayload = (
  moduleId: string,
  componentId: string,
  expected: ContentHash | undefined,
  actual: ContentHash | undefined,
): string =>
  `{ "kind": "FuaranCustomHashMismatch", "moduleId": "${moduleId}", "componentId": "${componentId}", "expected": "${renderHash(
    expected,
  )}", "actual": "${renderHash(actual)}" }`;

// ─── The reference host's plans (`RenderParity`, Phases 2885 and 2897) ──────

/** The per-component class, from the ids sanitised as `kindClass` sanitises
 *  them (Phase 2916), so it names the component as the node wrapper does. */
const customClass = (moduleId: string, componentId: string): string =>
  `fuaran-custom-${sanitiseClassFragment(moduleId)}-${sanitiseClassFragment(componentId)}`;

/** The placeholder for an unregistered renderer: identity only, since this
 *  tier holds no contract-card store. */
const CustomPlaceholder = ({
  moduleId,
  componentId,
}: {
  moduleId: string;
  componentId: string;
}): ReactElement => (
  <div
    className={`fuaran-kind-custom-placeholder ${customClass(moduleId, componentId)}`}
    data-fuaran-custom-module={moduleId}
    data-fuaran-custom-component={componentId}
  >
    {`[fuaran:custom ${moduleId}.${componentId}]`}
  </div>
);

/** The element in place of a registered body whose content hash is refused.
 *  Its text names the verdict's reason (`customStrictRefusalText`): a hash the
 *  enforcing floor cannot verify, or a mismatch. */
const CustomStrictRefusal = ({
  moduleId,
  componentId,
  verdict,
}: {
  moduleId: string;
  componentId: string;
  verdict: CustomHashOutcome;
}): ReactElement => (
  <div
    className={`fuaran-custom-hash-mismatch ${customClass(moduleId, componentId)}`}
    data-fuaran-custom-hash-mismatch="strict"
  >
    {`[fuaran:custom ${moduleId}.${componentId} — ${
      verdict === 'Unverifiable'
        ? 'content hash unverifiable under the enforcing floor'
        : 'content-hash mismatch'
    }]`}
  </div>
);

/** The wrapper around a registered body: emitted when the node declares exposed
 *  ids or the body renders past an ADVISORY mismatch, and never otherwise.
 *  Exposed ids come first, then the advisory marker. */
const wrapBody = (
  moduleId: string,
  componentId: string,
  exposedNodeIds: readonly string[],
  advisoryMismatch: boolean,
  body: ReactNode,
): ReactNode => {
  if (exposedNodeIds.length === 0 && !advisoryMismatch) return body;
  return (
    <div
      className={`fuaran-custom-wrapper ${customClass(moduleId, componentId)}`}
      {...(exposedNodeIds.length > 0
        ? { 'data-fuaran-exposed-node-ids': exposedNodeIds.join(' ') }
        : {})}
      {...(advisoryMismatch ? { 'data-fuaran-custom-hash-mismatch': 'advisory' } : {})}
    >
      {body}
    </div>
  );
};

export const renderCustom = <TMsg,>(
  ctx: RenderContext<TMsg>,
  parentNodeId: string,
  state: StateBehaviour<TMsg>,
  kind: CustomKind<TMsg>,
): ReactElement => (
  <CustomNodeView ctx={ctx} parentNodeId={parentNodeId} state={state} kind={kind} />
);

function CustomNodeView<TMsg>({
  ctx,
  parentNodeId,
  state,
  kind,
}: {
  ctx: RenderContext<TMsg>;
  parentNodeId: string;
  state: StateBehaviour<TMsg>;
  kind: CustomKind<TMsg>;
}): ReactElement {
  const { moduleId, componentId, props, contentHash, exposedNodeIds } = kind;
  const entry = ctx.runtime.registry?.get(moduleId, componentId);

  // Post-paint exposed-NodeIds verification (browser only; no-op under SSR / .NET parity).
  // Phase 2074 — it runs when what it checks can have changed: the node's
  // declared ids, its wrapper id, the registered renderer that emits them, or
  // the runtime whose warn port it reports to. It used to run after EVERY render, a timeout
  // and a subtree query per Custom node per state change.
  const runtime = ctx.runtime;
  useEffect(() => {
    if (exposedNodeIds.length === 0 || typeof document === 'undefined') return;
    const id = window.setTimeout(() => {
      const wrapper = document.querySelector(`[data-fuaran-node-id="${parentNodeId}"]`);
      if (!wrapper) return;
      const present = new Set(
        Array.from(wrapper.querySelectorAll('[data-fuaran-node-id]'))
          .map((el) => el.getAttribute('data-fuaran-node-id'))
          .filter((s): s is string => s !== null && s !== parentNodeId),
      );
      for (const expected of exposedNodeIds) {
        if (!present.has(expected) && runtime.warn) {
          runtime.warn(
            `Phase 70 exposed-NodeIds verification: Custom '${parentNodeId}' declared exposed-id '${expected}' but no matching data-fuaran-node-id was emitted.`,
          );
        }
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [exposedNodeIds, parentNodeId, entry, runtime]);

  // Phase 2898 — the unregistered check precedes any hash verdict, as on the
  // reference host: a declared hash an empty registry cannot verify reaches
  // neither the refusal element nor the `onError` slot.
  if (entry === undefined) {
    return <CustomPlaceholder moduleId={moduleId} componentId={componentId} />;
  }
  const outcome = classifyCustomHashUnder(customHashFloorOf(ctx), contentHash, entry.contentHash);

  /**
   * The registered component, rendered where a throw reaches the render-failure
   * route, as the reference host routes it (Phase 2916): inside an
   * ErrorBoundary the throw propagates to it and its fallback shows; outside
   * one, the per-node guard's failure element shows. React renders the
   * component after `renderNode` has returned, so the guard's own try/catch
   * cannot see the throw and this boundary emits the guard's element for it.
   */
  const dispatchToRenderer = (advisoryMismatch: boolean): ReactNode => {
    const Comp = entry.render;
    // The failure element replaces the wrapper too: the reference client's
    // guard replaces the node's whole body, wrapper included.
    const body = wrapBody(
      moduleId,
      componentId,
      exposedNodeIds,
      advisoryMismatch,
      <Comp moduleId={moduleId} componentId={componentId} props={props} />,
    );
    return ctx.inErrorBoundary ? (
      body
    ) : (
      <GenericErrorBoundary
        fallback={(error) => renderFailure(parentNodeId, nodeKindName(kind), error, ctx)}
      >
        {body}
      </GenericErrorBoundary>
    );
  };

  /**
   * Refuse the node: warn, then route through `state.onError` when the consumer
   * supplied one, else the reference host's refusal element, so the failure stays visible
   * rather than becoming a blank box. The registered renderer is NOT invoked.
   */
  const refuse = (verdict: CustomHashOutcome, reason: string): ReactElement => {
    if (ctx.runtime.warn)
      ctx.runtime.warn(
        formatHashMismatchPayload(moduleId, componentId, contentHash, entry.contentHash),
      );
    if (state.onError !== undefined) {
      return (
        <>
          {renderNode(
            ctx,
            state.onError({
              kind: 'BindingResolution',
              message: `Custom node ${moduleId}.${componentId} refused: ${reason}`,
              // The reference host's seed (Phase 2929): the node id and the
              // refusal's slot discriminator.
              correlationId: deterministicCorrelationId(`${parentNodeId}|custom-hash`),
            }),
          )}
        </>
      );
    }
    return <CustomStrictRefusal moduleId={moduleId} componentId={componentId} verdict={verdict} />;
  };

  switch (outcome) {
    case 'Match':
    case 'NoTreeHash':
      return <>{dispatchToRenderer(false)}</>;
    case 'RegistryNoHash':
    case 'MismatchAdvisory':
      if (ctx.runtime.warn)
        ctx.runtime.warn(
          formatHashMismatchPayload(moduleId, componentId, contentHash, entry.contentHash),
        );
      // Only a MISMATCH is marked, as on the reference host: a registry-side
      // absence renders unmarked on both of its tiers.
      return <>{dispatchToRenderer(outcome === 'MismatchAdvisory')}</>;
    case 'MismatchStrict':
      return refuse(
        outcome,
        "the registered renderer's hash differs from the declared ContentHash",
      );
    // Phase 1021 — under an enforcing host floor, a hash that cannot be verified
    // is a refusal. Omitting the hash was the cheapest bypass: `NoTreeHash`
    // shared a branch with `Match` and rendered silently.
    case 'Unverifiable':
      return refuse(
        outcome,
        'the content hash could not be verified (the tree declared none, or the registry recorded none) and the host is enforcing',
      );
  }
}
