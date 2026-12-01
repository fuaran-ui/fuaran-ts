// @fuaran-ui/telemetry — the telemetry record contract.
//
// The TypeScript mirror of the F# `Fuaran.UI.Telemetry.Abstractions` package:
// the structured records a host's sink receives, and the sink interface itself.
// Field names are camelCase per TS convention and map 1:1 onto the F# record's
// PascalCase fields — the same mirroring the client's `RecoverableError` uses.
//
// The sink is FIRE-AND-FORGET by contract: an implementation must not throw and
// must not gate the operation being recorded. Telemetry is evidence that policy
// was enforced, never part of enforcing it.

/** One structured record per denied dispatch.
 *
 *  `activeModule` / `activePage` / `promptId` are optional for the same reason
 *  the op record's prompt id is: an operator-initiated call (a DevTools console
 *  mutation, say) legitimately belongs to no module, page, or prompt. They are
 *  omitted rather than fabricated.
 *
 *  Mirrors F# `DenyTelemetry` — `ToolName`/`Reason`/`ActiveModule`/`ActivePage`/
 *  `PromptId`/`UserId`/`Timestamp`. */
export interface DenyTelemetry {
  /** What was denied. A stable identifier, not free text. */
  readonly toolName: string;
  /** The deny diagnostic — the same text the caller's deny envelope carries. */
  readonly reason: string;
  readonly activeModule?: string;
  readonly activePage?: string;
  readonly promptId?: string;
  /** The audit subject the denial is attributed to. */
  readonly userId: string;
  /** When the denial happened, as an ISO-8601 instant. */
  readonly timestamp: string;
}

/** The seam that caught a render failure. Mirrors F# `RenderFailureSource`,
 *  spelled as its `RenderFailureSource.name` wire names:
 *
 *  - `per-node-guard` — the per-node render guard caught a throw inside the
 *    node's body and rendered the failure element in its place, so siblings
 *    stay live;
 *  - `error-boundary` — an `ErrorBoundary` node caught a throw inside its child
 *    subtree and rendered its fallback. */
export type RenderFailureSource = 'per-node-guard' | 'error-boundary';

/** One structured record per render-time failure (Phase 2920).
 *
 *  `correlationId` is the id the failure carries on the page — the reference
 *  host's `renderFailureCorrelationId` of the node id and kind name — so a
 *  record joins the element that showed it. `promptId` / `userId` are optional
 *  and omitted rather than fabricated: a renderer has no inherent session
 *  identity.
 *
 *  Mirrors F# `RenderFailureTelemetry`
 *  (`Fuaran.UI.Telemetry.Abstractions/RenderFailureTelemetry.fs`) —
 *  `NodeId`/`NodeKindName`/`ErrorMessage`/`CaughtBy`/`CorrelationId`/
 *  `PromptId`/`UserId`/`Timestamp`. */
export interface RenderFailureTelemetry {
  /** The id of the node the failure is recorded against. */
  readonly nodeId: string;
  /** The node's kind, projected as "Display.Markdown" / "ErrorBoundary" / … */
  readonly nodeKindName: string;
  /** The thrown error's message, verbatim. */
  readonly errorMessage: string;
  readonly caughtBy: RenderFailureSource;
  /** The correlation id the failure carries on the page. */
  readonly correlationId: string;
  readonly promptId?: string;
  readonly userId?: string;
  /** When the failure was recorded, as an ISO-8601 instant. */
  readonly timestamp: string;
}

/** The host's telemetry sink. Mirrors F# `IFuaranTelemetrySink`; the deny and
 *  render-failure legs are modelled so far — further records are added as their
 *  emitters land.
 *
 *  A leg added after the first is an OPTIONAL member, so a sink written before
 *  it still satisfies the interface; an emitter reads an absent member as "this
 *  sink does not take that record" and records nothing.
 *
 *  Implementations MUST NOT throw and MUST NOT block: a slow or failing sink
 *  must never change what the caller observes. */
export interface FuaranTelemetrySink {
  readonly recordDeny: (telemetry: DenyTelemetry) => void;
  /** Phase 2920 — a render failure, from the renderer's failure routes. */
  readonly recordRenderFailure?: (telemetry: RenderFailureTelemetry) => void;
}

/** A sink that retains records in memory — for tests and dev tooling. */
export class InMemoryTelemetrySink implements FuaranTelemetrySink {
  readonly #denies: DenyTelemetry[] = [];
  readonly #renderFailures: RenderFailureTelemetry[] = [];

  /** Every deny record received, in arrival order. */
  get denyRecords(): readonly DenyTelemetry[] {
    return this.#denies;
  }

  readonly recordDeny = (telemetry: DenyTelemetry): void => {
    this.#denies.push(telemetry);
  };

  /** Every render-failure record received, in arrival order. */
  get renderFailureRecords(): readonly RenderFailureTelemetry[] {
    return this.#renderFailures;
  }

  readonly recordRenderFailure = (telemetry: RenderFailureTelemetry): void => {
    this.#renderFailures.push(telemetry);
  };

  clear(): void {
    this.#denies.length = 0;
    this.#renderFailures.length = 0;
  }
}

/** A sink that drops everything — the backward-compatible default for a host
 *  that has not wired telemetry. Mirrors F# `NoOpTelemetrySink`. */
export const noOpTelemetrySink: FuaranTelemetrySink = {
  recordDeny: () => {
    /* intentionally empty */
  },
  recordRenderFailure: () => {
    /* intentionally empty */
  },
};

// ── The DevTools-console narration sink ──────────────────────────────────────
//
// A presentational sink that renders the records above as grouped,
// severity-tagged console output. Mirrors F# `ConsoleDevToolsSink`. It consumes
// only the contract declared above — no new record type, no new telemetry
// contract — so it is a pure read-projection of the canonical stream.

export type {
  DevToolsLevel,
  DevToolsRow,
  DevToolsRecord,
  DevToolsConsoleWriter,
  DevToolsConsoleTarget,
  ConsoleDevToolsOptions,
  ConsoleDisclosure,
} from './consoleDevToolsSink.js';

export {
  ConsoleDevToolsSink,
  ConsoleRedaction,
  createConsoleDevToolsSink,
  createConsoleDevToolsWriter,
  consoleDevToolsDefaults,
  consoleDevToolsDenialsAndFailuresOnly,
  devToolsLevelRank,
  devToolsHeaderLine,
  formatDeny,
  formatRenderFailure,
} from './consoleDevToolsSink.js';
