// ============================================================================
//  @fuaran-ui/renderer/context — the RenderContext bundle + action interpreter
//  + fragment collection / namespacing. Ports the F# renderer's RenderContext
//  record, runAction, containsUnwiredAction, collectFragments and namespaceNode.
// ============================================================================

import {
  MAX_NODES,
  MAX_SKELETON_ROWS,
  type Action,
  type Binding,
  type FileReadEncoding,
  type FragmentId,
  type HashStrictness,
  type JsonValue,
  type Node,
  type NodeId,
} from '@fuaran-ui/schema';
import { ChildReach, children, mapChildren } from '@fuaran-ui/ops';
import type { FuaranTelemetrySink } from '@fuaran-ui/telemetry';

import { type BindingSources, renderText, resolve, tryResolveTextSource } from './bindings.js';
import {
  type ActionDescriptor,
  describeActionDescriptor,
  type FuaranRuntime,
} from './customRegistry.js';
import type { ChartTablePolicy } from './chartTable.js';
import type { MarkSurfacePolicy } from './drawingScene.js';
import type { ReaderExportPolicy } from './readerExport.js';
import { checkDestination, describeEgressVerdict, type EgressPolicy } from './egress.js';

/**
 * Renderer-wide dependencies threaded through every recursive render call.
 * `TMsg` flows through `dispatch`; `sources` + `runtime` are msg-agnostic.
 */
export interface RenderContext<TMsg> {
  readonly sources: BindingSources;
  readonly runtime: FuaranRuntime;
  readonly dispatch: (msg: TMsg) => void;
  /** Phase 61 fragment registry: `FragmentId` → the decl body. */
  readonly fragments: ReadonlyMap<string, Node<TMsg>>;
  /** Phase 61 cycle-guard: ids currently expanding. */
  readonly expandingFragments: ReadonlySet<string>;
  /** Phase 60: true under an active ErrorBoundary child subtree (suspends the per-node guard). */
  readonly inErrorBoundary: boolean;
  /**
   * Phase 1037 — the AMBIENT destination policy (WIRE_FORMAT §14.1). Every
   * emission site that reaches a destination — a `Link` href, an `Image` src, a
   * DataGrid link column, an `Action.Navigate` route, the markdown body —
   * consults THIS field rather than a per-call argument, so a host cannot get
   * the policy by forgetting to pass one.
   *
   * **The default is `denyNonLocalEgress` at every convenience entry point**:
   * an emission cannot declare its own egress, so absent a host's declaration
   * it gets none. `permissiveEgress` is reached BY NAME, so a grep for
   * `permissive` finds every host that has opted back out — the permissive
   * choice is visible in the host's own source instead of inherited silently.
   *
   * Two consequences a host meets on adoption, both deliberate. A `mailto:` /
   * `tel:` href is REFUSED under the default (`allowNonNetwork: false`): those
   * are egress channels with no host for a rule to name, so they can only be
   * permitted wholesale, and permitting them by omission is the failure this
   * default exists to prevent. And same-origin destinations are ALLOWED
   * (`allowLocal: true`), so ordinary in-app links and assets render unchanged
   * — the default denies leaving, not linking.
   *
   * A refused destination RENDERS as a refusal (`egressRefusalUrl` +
   * `egressRefusalAttribute`), never as a silent neuter: "nothing happened" and
   * "this was refused" are different facts, and only one of them is debuggable.
   */
  readonly egressPolicy: EgressPolicy;
  /**
   * Phase 1021 — the host's DECLARED `NodeKind.Custom` content-hash floor (the
   * Phase 783 posture, ported). A tree's own declared strictness may raise it,
   * never lower it. Under an enforcing floor a `Custom` node whose declared hash
   * MISMATCHES the registered renderer's is refused, as is one declaring a hash
   * the registry recorded none for; a node declaring no hash at all is refused
   * only under `'StrictReplay'` — the floor governs mismatch, not absence.
   *
   * **Absent means the shipped DEFAULT, which ENFORCES since Phase 1856**
   * (`defaultCustomHashFloor = 'Enforced'`, porting the reference host's Phase
   * 1550). The declaration and the default are different facts: a present
   * declaration REPLACES the default, so `'AdvisoryWarning'` — the permissive
   * posture, a mismatch warns and renders — is reachable, and only by naming it.
   * A `Mount` guest inherits this declaration and cannot state its own. Read it
   * through `customHashFloorOf`, never directly.
   */
  readonly customHashFloor?: HashStrictness;
  /**
   * Phase 2074 — the in-flight DataGrid row drag, one cell per renderer
   * instance. HTML5 `dataTransfer` is unreadable during `dragover`, so a drop
   * target decides whether a drag is its own from this cell; held per renderer
   * (not per module) so two renderers on one page cannot consume each other's
   * drags. `<FuaranRenderer>` always supplies it and every derived context
   * inherits it; a hand-built context without one renders no drag source, and
   * its rows reorder by keyboard only.
   */
  readonly gridDrag?: GridDragCell;
  /**
   * Phase 2804 — whether a lowered chart offers its data table (host chrome,
   * never wire). Absent means `'Offer'`; `'Off'` renders the drawing alone,
   * byte for byte as before.
   */
  readonly chartTable?: ChartTablePolicy;
  /**
   * Phase 3059 — whether an `exportable` grid or chart draws its export control
   * (host chrome, never wire). Absent means `'Allow'`; `'Refuse'` draws the grid
   * or the chart alone, as the reference client does under the same policy.
   */
  readonly readerExport?: ReaderExportPolicy;
  /**
   * Phase 3125 — what a lowered chart with many marks is drawn on (host chrome,
   * never wire). Absent means a canvas above `CANVAS_MARK_THRESHOLD` marks;
   * `'SvgOnly'` draws every chart as an `<svg>`.
   */
  readonly markSurface?: MarkSurfacePolicy;
  /**
   * Phase 2920 — where a render failure is recorded: the sink the host handed
   * `<FuaranRenderer telemetrySink>`, inherited by every derived context. Each
   * failure route (the per-node guard, an `ErrorBoundary` node, a registered
   * `Custom` renderer that throws) records the failure it shows once, through
   * `recordRenderFailure`. Absent, or a sink without that member, records
   * nothing and renders exactly as before.
   */
  readonly telemetrySink?: FuaranTelemetrySink;
  /**
   * Phase 2931 — the host's opaque correlation map, handed to
   * `<FuaranRenderer sessionContext>` and inherited by every derived context.
   * Read for `"promptId"` and `"userId"` only, whose values are stamped onto
   * every render-failure record, as the reference host reads its
   * `RenderContext.SessionContext`; never shown, hashed or put on the wire.
   * Absent, or without a key, leaves that field off the record.
   */
  readonly sessionContext?: Readonly<Record<string, string>>;
  /** §21: 1-based tree nesting depth during a render pass (capped at MAX_NODE_DEPTH). */
  readonly nodeDepth?: number;
  /** §21: shared per-render-pass budget for expanded fragment nodes & cumulative Skeleton rows. */
  readonly renderBudget?: RenderBudget;
}

/** Shared per-render-pass budget counters for expanded FragmentRef nodes and cumulative Skeleton rows (§21). */
export interface RenderBudget {
  expandedNodes: number;
  skeletonRows: number;
}

export const createRenderBudget = (): RenderBudget => ({
  expandedNodes: 0,
  skeletonRows: 0,
});

export const hasExpandedNodeBudget = (budget: RenderBudget | undefined): boolean =>
  budget === undefined || budget.expandedNodes < MAX_NODES;

export const tryEnterExpandedNode = (budget: RenderBudget | undefined): boolean => {
  if (budget === undefined) return true;
  if (budget.expandedNodes >= MAX_NODES) return false;
  budget.expandedNodes += 1;
  return true;
};

export const consumeSkeletonRows = (
  budget: RenderBudget | undefined,
  requested: number,
): { readonly count: number; readonly truncated: boolean } => {
  const clamped = Math.max(0, Math.floor(requested));
  if (budget === undefined) {
    const allowed = Math.min(clamped, MAX_SKELETON_ROWS);
    return { count: allowed, truncated: clamped > allowed };
  }
  const remaining = Math.max(0, MAX_SKELETON_ROWS - budget.skeletonRows);
  const allowed = Math.min(clamped, remaining);
  budget.skeletonRows += allowed;
  return { count: allowed, truncated: clamped > allowed };
};

/** Phase 2074 — a renderer instance's in-flight grid drag: the grid's node id and the dragged row. */
export interface GridDragCell {
  current: readonly [gridNodeId: string, rowIndex: number] | undefined;
}

// ─── Unwired-action detection (UX hint only) ─────────────────────────────────

/** True when any branch of an action reaches a substrate-routed kind. */
export const containsUnwiredAction = <TMsg>(action: Action<TMsg>): boolean => {
  switch (action.kind) {
    case 'Dispatch':
    case 'CommitLocal':
    case 'WriteToClipboard':
    // Phase 1124 — `Print` asks the reader's own platform to print the rendered
    // document. It routes through no runtime substrate, so it is not the
    // unwired shape this hint exists to warn about.
    case 'Print':
    // Phase 1537 — `window.confirm()` and `.focus()` are the browser's own, so
    // neither routes through a runtime substrate a host could fail to wire.
    case 'Focus':
    case 'ReadFileBody':
      return false;
    // A `Confirm` is "unwired" exactly when its own CONTINUATIONS are: the
    // dialogue always works, so what the reader would be asking for is whatever
    // the yes branch would do. `onCancel` counts too — a cancel branch that
    // reaches no substrate is as inert as a confirm one.
    case 'Confirm':
      return (
        containsUnwiredAction(action.onConfirm) ||
        (action.onCancel !== undefined && containsUnwiredAction(action.onCancel))
      );
    case 'Chain':
      return action.actions.some(containsUnwiredAction);
    // Phase 2107 — control flow runs on the bounded program loop only, and this
    // interpreter is not it (Phase 2105 moves this renderer onto that loop): a
    // gesture carrying either arm is refused whole, so it reaches no substrate.
    case 'Choose':
    case 'Require':
      return true;
    case 'Call':
    case 'Notify':
    case 'Navigate':
    case 'SetState':
    case 'AiTool':
    case 'Invoke':
      return true;
  }
};

// ─── Action interpretation ───────────────────────────────────────────────────

const warn = (ctx: RenderContext<unknown>, message: string): void => {
  if (ctx.runtime.warn) ctx.runtime.warn(message);
  // No fallback console noise — an unwired port is a host choice.
};

/**
 * Phase 159 — consult the optional `canDispatch` policy gate before a gated
 * effect runs. The TS mirror of the F# `applyDispatchGate` (Phase 119): an
 * absent gate allows (the effect runs); a gate returning `false` denies — emit
 * a diagnostic via `warn` and skip the effect.
 *
 * Every host-observable effect routes through here. Phase 1652 closed the five
 * that did not — `Notify`, `SetState`, `WriteToClipboard`, `CommitLocal` and
 * `Print` — which the reference client had gated and this one had not, so one
 * `canDispatch` policy meant two different things depending on the tier. The
 * ungated remainder is `Dispatch` and `Chain`, neither of which is an effect: a
 * dispatch hands a message to the host's own update loop, and a chain performs
 * its members, each meeting its own descriptor here. See `ActionDescriptor`.
 */
export const applyDispatchGate = <TMsg>(
  ctx: RenderContext<TMsg>,
  descriptor: ActionDescriptor,
  effect: () => void,
): void => {
  if (ctx.runtime.canDispatch && !ctx.runtime.canDispatch(descriptor)) {
    warn(
      ctx as RenderContext<unknown>,
      `dispatch denied by policy gate: ${describeActionDescriptor(descriptor)}`,
    );
    return;
  }
  effect();
};

/**
 * Phase 1037 — consult the ambient destination policy for a route before any
 * navigation happens. Exported so a host (and this package's tests) can pin the
 * decision without a browser render; the TS port of the F#
 * `Render.treeNavigateOutcome`.
 *
 * Returns `undefined` when the route was allowed and `navigate` ran with the
 * SANITISED route, or the log-safe refusal reason when it did not. The reason
 * names the class and — where there is one — the host, never the path or query,
 * which is exactly where an exfiltrated payload would be sitting. The `warn`
 * may carry the raw route because a diagnostic a developer reads in their own
 * console is a different surface from a record that outlives the session.
 */
export const treeNavigate = <TMsg>(
  ctx: RenderContext<TMsg>,
  route: string,
  navigate: (safeRoute: string) => void,
): string | undefined => {
  const verdict = checkDestination(ctx.egressPolicy, 'route', route);
  if (verdict.kind === 'allowed') {
    navigate(verdict.url);
    return undefined;
  }
  const reason = describeEgressVerdict(verdict);
  warn(ctx as RenderContext<unknown>, `Action.Navigate refused — ${reason}: ${route}`);
  return reason;
};

/**
 * Phase 2107 — whether `action` reaches `Choose` or `Require` anywhere (a
 * `Chain` member, a `Confirm` continuation, a `Choose` arm). Control flow is the
 * bounded program core's alone (WIRE_FORMAT.md §3.6.34), and this interpreter
 * does not run on it, so such a gesture is refused WHOLE: refusing only the arm
 * would run the members after an unevaluated guard, the guard failing open.
 */
export const reachesControlFlow = <TMsg>(action: Action<TMsg>): boolean => {
  switch (action.kind) {
    case 'Choose':
    case 'Require':
      return true;
    case 'Chain':
      return action.actions.some(reachesControlFlow);
    case 'Confirm':
      return (
        reachesControlFlow(action.onConfirm) ||
        (action.onCancel !== undefined && reachesControlFlow(action.onCancel))
      );
    default:
      return false;
  }
};

/** Interpret an action: Dispatch/Chain/CommitLocal are native; the rest route through the runtime. */
export const runAction = <TMsg>(ctx: RenderContext<TMsg>, action: Action<TMsg>): void => {
  if (reachesControlFlow(action)) {
    warn(
      ctx as RenderContext<unknown>,
      'this gesture carries Action.Choose / Action.Require, which run on the bounded program loop only — refused whole, nothing ran.',
    );
    return;
  }
  switch (action.kind) {
    case 'Choose':
    case 'Require':
      // Unreachable: refused above, before any member runs.
      return;
    case 'Dispatch':
      ctx.dispatch(action.msg);
      return;
    case 'Chain':
      for (const a of action.actions) runAction(ctx, a);
      return;
    case 'Call':
      // Phase 428: a present `onResult` closure wins (exactly the pre-428
      // behaviour); the declarative `into` target writes the response to the
      // host state / query seam. Both absent is a fire-and-forget command
      // call. A failed call never reaches the callback — the host's `call`
      // implementation surfaces it and the target slot stays unwritten, so
      // readers keep their loading surface rather than a silent wrong value.
      applyDispatchGate(ctx, { kind: 'Call', endpoint: action.endpoint }, () => {
        if (!ctx.runtime.call) {
          warn(
            ctx as RenderContext<unknown>,
            `Action.Call to '${action.endpoint}' — no runtime.call wired.`,
          );
          return;
        }
        const onResult = action.onResult;
        const into = action.into;
        if (onResult !== undefined) {
          ctx.runtime.call(action.endpoint, (raw) => ctx.dispatch(onResult(raw)));
        } else if (into !== undefined) {
          ctx.runtime.call(action.endpoint, (raw) => {
            if (into.kind === 'State') {
              if (ctx.runtime.setState) ctx.runtime.setState(into.key, raw as JsonValue);
              else
                warn(
                  ctx as RenderContext<unknown>,
                  `Call into $state.${into.key} — no runtime.setState wired.`,
                );
            } else if (ctx.runtime.setQueryResult) {
              ctx.runtime.setQueryResult(into.name, raw as JsonValue);
            } else {
              warn(
                ctx as RenderContext<unknown>,
                `Call into query '${into.name}' — no runtime.setQueryResult wired.`,
              );
            }
          });
        } else {
          ctx.runtime.call(action.endpoint, () => {});
        }
      });
      return;
    case 'Notify':
      applyDispatchGate(ctx, { kind: 'Notify', channel: action.channel }, () => {
        if (ctx.runtime.notify) ctx.runtime.notify(action.channel, action.payload);
        else
          warn(
            ctx as RenderContext<unknown>,
            `Action.Notify on '${action.channel}' — no runtime.notify wired.`,
          );
      });
      return;
    case 'Navigate': {
      // Phase 1037 — the ambient destination policy runs BEFORE the dispatch
      // gate, in the `Route` class. A refusal performs NO navigation at all and
      // warns: unlike an `href`, where the anchor must stay structurally valid,
      // a navigation the author never asked for is not an improvement on a
      // refused one. Port of the F# `treeNavigateOutcome`.
      //
      // Phase 1536 — RESOLVE, THEN GATE, and the order is the whole point. The
      // route is a `TextSource`, so it may be computed from what the reader is
      // looking at; the policy and the gate then judge the RESOLVED string.
      // Gating the template would consult the policy about a URL nobody
      // navigates to while the string the router receives went unexamined.
      //
      // A route that does not resolve navigates nowhere. It must NOT degrade to
      // the empty string the way a bound label does: `''` is a real navigation.
      // The EMPTY resolution is refused beside the absent one, and on the same
      // reasoning rather than as a tidy-up: a `State` binding carrying a
      // declared default of `''` RESOLVES, to a string that is not a
      // destination. Both arrive here as "there is nothing to navigate to".
      const resolved = tryResolveTextSource(ctx.sources, action.route);
      if (resolved === undefined || resolved.trim() === '') {
        warn(
          ctx as RenderContext<unknown>,
          'Action.Navigate route did not resolve to a destination — no navigation performed. A bound route whose source is absent or empty, or an i18n key with no translation, is not a destination.',
        );
        return;
      }
      treeNavigate(ctx, resolved, (safe) => {
        applyDispatchGate(ctx, { kind: 'Navigate', route: safe }, () => {
          if (action.target === 'Blank') {
            // Phase 1536 — a fresh browsing context, opened by the RENDERER
            // rather than through `runtime.navigate`. Two reasons, and the
            // second is load-bearing: a host router wired to `navigate` cannot
            // open a second context at all, so handing it a `Blank` would
            // silently navigate in place; and `noopener,noreferrer` is a
            // SECURITY property of this case — without noopener the opened
            // document holds a live `window.opener` handle back into the host
            // page, without noreferrer the destination is told where the reader
            // came from. A property every host must remember to apply is owned
            // by nobody.
            //
            // The gate is unchanged and unbypassed: this runs inside the
            // allowed branch, so the policy and `canDispatch` have judged
            // `safe`.
            if (typeof window !== 'undefined') window.open(safe, '_blank', 'noopener,noreferrer');
            else
              warn(
                ctx as RenderContext<unknown>,
                `Action.Navigate to '${safe}' with target Blank — no window to open it in.`,
              );
          } else if (ctx.runtime.navigate) ctx.runtime.navigate(safe);
          else
            warn(
              ctx as RenderContext<unknown>,
              `Action.Navigate to '${safe}' — no runtime.navigate wired.`,
            );
        });
      });
      return;
    }
    case 'SetState': {
      // Phase 818 — `valueFrom` (value XOR valueFrom, decode-enforced)
      // evaluates AT DISPATCH TIME against the render pass's sources. An
      // unresolved / errored source performs NO write and warns — a derived
      // write must never silently write a wrong value.
      let payload: JsonValue | undefined = action.value;
      if (action.valueFrom !== undefined) {
        const r = resolve<JsonValue>(ctx.sources, action.valueFrom);
        if (r.kind === 'Resolved') {
          payload = r.value;
        } else {
          const why =
            r.kind === 'NotResolved'
              ? 'did not resolve'
              : r.kind === 'Errored'
                ? `errored: ${r.message}`
                : `is an unresolved i18n key '${r.key}'`;
          warn(
            ctx as RenderContext<unknown>,
            `Action.SetState '${action.key}' valueFrom ${why} — no write performed.`,
          );
          return;
        }
      }
      if (payload === undefined) return;
      // Phase 1652 — gated, matching the reference client. The gate runs AFTER
      // the `valueFrom` resolution above, because the resolution can decide
      // there is no write to make at all, and asking a policy about a write
      // that is not going to happen would have it deny or allow a phantom.
      const write = payload;
      applyDispatchGate(ctx, { kind: 'SetState', key: action.key }, () => {
        if (ctx.runtime.setState) ctx.runtime.setState(action.key, write);
        else
          warn(
            ctx as RenderContext<unknown>,
            `Action.SetState '${action.key}' — no runtime.setState wired.`,
          );
      });
      return;
    }
    case 'AiTool':
      applyDispatchGate(ctx, { kind: 'AiTool', toolName: action.toolName }, () => {
        if (ctx.runtime.invokeAiTool) ctx.runtime.invokeAiTool(action.toolName, action.args);
        else
          warn(
            ctx as RenderContext<unknown>,
            `Action.AiTool '${action.toolName}' — no runtime.invokeAiTool wired.`,
          );
      });
      return;
    case 'CommitLocal':
      // Dispatch a DOM CustomEvent the Local-bound input's effect listener drains.
      // Phase 1652 — gated, matching the reference client: a CustomEvent on the
      // host's own window is a host-observable effect, whether or not a runtime
      // port backs it.
      applyDispatchGate(ctx, { kind: 'CommitLocal', nodeId: action.nodeId }, () => {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new CustomEvent(`fuaran-commit-local-${action.nodeId}`));
        }
      });
      return;
    case 'WriteToClipboard': {
      // Phase 1126 — the payload is a `TextSource`, and it is resolved HERE, at
      // DISPATCH time, through the same binding resolution the renderer draws
      // text slots with — so what is copied is what the reader was looking at.
      // Resolving at decode time would freeze the value at the moment the
      // document arrived, which for the shapes this widening exists for is the
      // wrong value. An unresolvable binding resolves to the empty string, as it
      // does at every other text slot.
      const payload = renderText(ctx.sources, action.text);
      // Phase 1652 — gated, matching the reference client. The DESCRIPTOR
      // carries no payload even though the payload is resolved right here: it
      // is the reader's own data, and a gate that logged its descriptor would
      // log it. The gate decides whether this tree may write the clipboard at
      // all, which is the only question a policy can usefully answer about it.
      applyDispatchGate(ctx, { kind: 'WriteToClipboard' }, () => {
        if (ctx.runtime.writeToClipboard) ctx.runtime.writeToClipboard(payload);
        else if (typeof navigator !== 'undefined' && navigator.clipboard) {
          void navigator.clipboard.writeText(payload);
        }
      });
      return;
    }
    case 'Print':
      // Phase 1124 — raise the platform's own print dialogue, and NOTHING is
      // reported back: no value, no callback, no event. A host must not tell the
      // tree whether the reader printed, cancelled, or what they chose. A host
      // with no interactive print path performs nothing rather than refusing.
      //
      // Phase 1652 — gated, matching the reference client. A denied print is
      // indistinguishable to the tree from a host with no print path, which is
      // the correct shape: neither tells it anything.
      applyDispatchGate(ctx, { kind: 'Print' }, () => {
        if (typeof window !== 'undefined' && typeof window.print === 'function') window.print();
      });
      return;
    case 'Confirm': {
      // Phase 1537 — ONE dispatch path, gated twice, and the ordering is the
      // whole of the security argument.
      //
      // The FIRST gate is this one: may this tree raise a dialogue at all. The
      // SECOND is not written here, and that is the point — on acceptance the
      // continuation re-enters `runAction` from the top, so a `Navigate` inside
      // it meets its own egress check and its own descriptor. There is no
      // branch here that performs an effect directly, so a confirm cannot carry
      // an action past a gate that would have refused it standing alone.
      //
      // A refusal of the dialogue performs NEITHER branch: the reader was never
      // asked, so neither answer happened. The prompt resolves at DISPATCH time
      // through the same binding resolution the tree renders its labels with.
      const prompt = renderText(ctx.sources, action.prompt);
      applyDispatchGate(ctx, { kind: 'Confirm', prompt }, () => {
        const accepted =
          typeof window !== 'undefined' && typeof window.confirm === 'function'
            ? window.confirm(prompt)
            : false;
        if (accepted) runAction(ctx, action.onConfirm);
        else if (action.onCancel !== undefined) runAction(ctx, action.onCancel);
      });
      return;
    }
    case 'Focus':
      // Phase 1537 — renderer-native, and gated all the same: moving the
      // reader's caret (and, on most engines, scrolling the element into view)
      // is host-observable even though no runtime port backs it. A node id that
      // addresses nothing WARNS and moves nothing — a `Switch` branch may
      // legitimately have removed the target from the flow, so throwing there
      // would take the whole gesture down.
      applyDispatchGate(ctx, { kind: 'Focus', nodeId: action.nodeId }, () => {
        if (typeof document === 'undefined') return;
        const selector = `[data-fuaran-node-id="${action.nodeId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`;
        const el = document.querySelector(selector);
        if (el === null)
          warn(
            ctx as RenderContext<unknown>,
            `Action.Focus('${action.nodeId}') addressed no rendered node — focus unchanged.`,
          );
        else (el as HTMLElement).focus();
      });
      return;
    case 'ReadFileBody': {
      // Phase 136. Prefer the wired runtime port; otherwise fall back to a
      // browser FileReader read of file.handle. onRead fires from the async
      // callback (the typed dispatch surface stays callback-shaped). Phase 159:
      // gated — a denied read runs neither the port nor the FileReader fallback.
      applyDispatchGate(ctx, { kind: 'ReadFileBody', fileId: action.file.id }, () => {
        const dispatchBody = (body: string): void => ctx.dispatch(action.onRead(body));
        if (ctx.runtime.readFileBody) {
          ctx.runtime.readFileBody(action.file, action.encoding, dispatchBody);
        } else {
          readFileBlob(action.file.handle, action.encoding, dispatchBody, (m) =>
            warn(ctx as RenderContext<unknown>, m),
          );
        }
      });
      return;
    }
    case 'Invoke':
      // Phase 283/284 — dispatch a host-registered capability as an effect.
      // Default-deny by shape (FGP 3): gate before dispatch, reusing the `AiTool`
      // descriptor (the closest gate surface for a named host invocation, as in
      // the F# `runAction` Invoke arm). When wired, the host seam dispatches +
      // journals Phase-27 replay; when absent, warn rather than silently drop.
      applyDispatchGate(ctx, { kind: 'AiTool', toolName: action.capabilityId }, () => {
        if (ctx.runtime.invokeCapability)
          ctx.runtime.invokeCapability(action.capabilityId, action.args);
        else
          warn(
            ctx as RenderContext<unknown>,
            `Action.Invoke '${action.capabilityId}' — no runtime.invokeCapability wired.`,
          );
      });
      return;
  }
};

/**
 * Phase 426 — the control write-back default. When a covered control's event
 * handler is omitted (the declarative / AI-authored shape), the renderer
 * writes the changed value back to the control's own value binding — but ONLY
 * when that binding is directly a writable store binding: `State` (→ the host
 * state seam, `runtime.setState`) or `Filter` (→ the Phase 423 filter seam,
 * `runtime.setFilter`). Any other shape means no write (the FUARAN069
 * inert-control condition — a validate-time warning, not a render-time one).
 * `undefined` (a cleared choice) clears the slot: the filter seam's documented
 * `undefined`-clears contract, and `null` on the state seam (whose payload is
 * a `JsonValue`), so readers fall back to their binding default either way.
 * A present handler dispatches through `runAction` and never touches a seam.
 */
export const writeBackTo = <TMsg>(
  ctx: RenderContext<TMsg>,
  // Structurally-minimal view of `Binding<T>` (only the discriminator + the
  // State key / Filter name are read) — `Binding<T>` itself is invariant in
  // `T` through the Local case's `onCommit`, so a typed `Binding<string>`
  // would not assign to `Binding<unknown>`.
  binding: { readonly kind: string; readonly key?: string; readonly name?: string },
  value: JsonValue | undefined,
): void => {
  if (binding.kind === 'State' && binding.key !== undefined) {
    if (ctx.runtime.setState) ctx.runtime.setState(binding.key, value ?? null);
    else
      warn(
        ctx as RenderContext<unknown>,
        `write-back to $state.${binding.key} — no runtime.setState wired.`,
      );
  } else if (binding.kind === 'Filter' && binding.name !== undefined) {
    if (ctx.runtime.setFilter) ctx.runtime.setFilter(binding.name, value);
    else
      warn(
        ctx as RenderContext<unknown>,
        `write-back to $filters.${binding.name} — no runtime.setFilter wired.`,
      );
  }
};

/**
 * Browser FileReader fallback for `Action.ReadFileBody` when no `readFileBody`
 * runtime port is wired (Phase 136). Reads `handle` (the browser `File`) per
 * the requested encoding and invokes `cb` from the load callback; warns and
 * never calls back when there is no blob / FileReader available.
 */
const readFileBlob = (
  handle: unknown,
  encoding: FileReadEncoding,
  cb: (body: string) => void,
  onWarn: (message: string) => void,
): void => {
  if (typeof FileReader === 'undefined' || !(handle instanceof Blob)) {
    onWarn(
      'Action.ReadFileBody — no browser File blob / FileReader available; onRead will not fire.',
    );
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const res = reader.result == null ? '' : String(reader.result);
    if (encoding === 'Base64') {
      const i = res.indexOf(',');
      cb(i >= 0 ? res.slice(i + 1) : res);
    } else {
      cb(res);
    }
  };
  reader.onerror = () => onWarn('Action.ReadFileBody — FileReader error.');
  if (encoding === 'Text') reader.readAsText(handle);
  else reader.readAsDataURL(handle);
};

// ─── Fragment collection + namespacing (Phase 61) ────────────────────────────

// Both walks fold over the shared child enumeration at `ChildReach.lookup`: the
// kind-held positions plus `state.onLoading` / `state.onEmpty`, which render in
// place of their node and so can declare, reference and render fragments too.

/** One-shot pre-render walk collecting every reachable FragmentDecl body. */
export const collectFragments = <TMsg>(
  acc: Map<string, Node<TMsg>>,
  node: Node<TMsg>,
): Map<string, Node<TMsg>> => {
  if (node.kind.kind === 'FragmentDecl') acc.set(node.kind.spec.name, node.kind.spec.body);
  for (const child of children(node, ChildReach.lookup)) collectFragments(acc, child);
  return acc;
};

/** Rewrite every interior NodeId of a fragment body by prepending `prefix`. */
export const namespaceNode = <TMsg>(prefix: string, node: Node<TMsg>): Node<TMsg> => ({
  ...mapChildren(node, ChildReach.lookup, (c) => namespaceNode(prefix, c)),
  id: (prefix + node.id) as NodeId,
});

/** The FragmentId-keyed string for a fragment name (the brand is structurally a string). */
export const fragmentKey = (name: FragmentId): string => name;
