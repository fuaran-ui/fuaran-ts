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
//    3. OnError-routing when the registered React component throws, via a
//       wrapping error boundary that falls back to state.onError / placeholder.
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
// ============================================================================

import { useEffect } from 'react';
import type { ReactElement, ReactNode } from 'react';

import type { ContentHash, NodeKind, StateBehaviour } from '@fuaran-ui/schema';

import type { RenderContext } from '../context.js';
import { classifyCustomHashUnder, customHashFloorOf } from '../customHash.js';
import { GenericErrorBoundary } from './ErrorBoundary.js';
import { renderNode } from './core.js';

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

const customClass = (moduleId: string, componentId: string): string =>
  `fuaran-custom-${moduleId}-${componentId}`;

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

/** The element in place of a registered body whose content hash is refused. */
const CustomStrictRefusal = ({
  moduleId,
  componentId,
}: {
  moduleId: string;
  componentId: string;
}): ReactElement => (
  <div
    className={`fuaran-custom-hash-mismatch ${customClass(moduleId, componentId)}`}
    data-fuaran-custom-hash-mismatch="strict"
  >
    {`[fuaran:custom ${moduleId}.${componentId} — content-hash mismatch (StrictReplay)]`}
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

let counter = 0;
const correlationId = (): string => {
  counter += 1;
  return `c${counter.toString(36)}`;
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

  /** A registered renderer that THREW. Not one of the reference host's planned
   *  routes (it routes a throw through its per-node guard), so this keeps the
   *  labelled form it always had. */
  const rendererThrew = (): ReactElement => {
    const propKeys = Object.keys(props).join(', ');
    return (
      <div className="fuaran-custom-placeholder">
        <div className="fuaran-custom-label">{`Custom ${moduleId}.${componentId}`}</div>
        <div className="fuaran-custom-props">{`props: ${propKeys}`}</div>
      </div>
    );
  };

  const dispatchToRenderer = (advisoryMismatch: boolean): ReactNode => {
    const Comp = entry.render;
    return wrapBody(
      moduleId,
      componentId,
      exposedNodeIds,
      advisoryMismatch,
      <GenericErrorBoundary
        fallback={() => {
          if (state.onError !== undefined) {
            return renderNode(
              ctx,
              state.onError({
                kind: 'BindingResolution',
                message: `Custom renderer ${moduleId}.${componentId} threw during render.`,
                correlationId: correlationId(),
              }),
            );
          }
          return rendererThrew();
        }}
      >
        <Comp moduleId={moduleId} componentId={componentId} props={props} />
      </GenericErrorBoundary>,
    );
  };

  /**
   * Refuse the node: warn, then route through `state.onError` when the consumer
   * supplied one, else the reference host's refusal element, so the failure stays visible
   * rather than becoming a blank box. The registered renderer is NOT invoked.
   */
  const refuse = (reason: string): ReactElement => {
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
              correlationId: correlationId(),
            }),
          )}
        </>
      );
    }
    return <CustomStrictRefusal moduleId={moduleId} componentId={componentId} />;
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
        "the registered renderer's hash differs from the declared ContentHash (StrictReplay)",
      );
    // Phase 1021 — under an enforcing host floor, a hash that cannot be verified
    // is a refusal. Omitting the hash was the cheapest bypass: `NoTreeHash`
    // shared a branch with `Match` and rendered silently.
    case 'Unverifiable':
      return refuse(
        'the content hash could not be verified (the tree declared none, or the registry recorded none) and the host is enforcing',
      );
  }
}
