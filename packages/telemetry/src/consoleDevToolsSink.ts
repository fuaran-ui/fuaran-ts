// ============================================================================
//  ConsoleDevToolsSink — the "passive narration" half of the live-debug console.
//
//  Pretty-prints every already-emitted telemetry beacon as a grouped,
//  severity-tagged record as it fires, so a developer watching a live Fuaran app
//  sees a running, human-scannable log of what the AI (or an in-page `apply`)
//  just did and whether it was allowed. The pull counterpart is the renderer's
//  `window.__fuaran` debug global; this is the push side.
//
//  Zero new contracts: it is a pure read-projection of the canonical telemetry
//  stream — it renders only the records that already ship through
//  `FuaranTelemetrySink`, and never gates the operation it observes.
//
//  The record-to-format mapping (`formatDeny` and its future siblings) is the
//  parity surface with the F# `Fuaran.UI.Telemetry.Default` sink of the same
//  name: identical severity classification, identical header text, identical
//  detail rows in identical order, and the same `-` placeholder for an omitted
//  optional. Console output is therefore host-agnostic — the same denial reads
//  the same way whichever tier narrated it. It is exported rather than kept
//  private precisely because it IS that contract.
//
//  Output goes through an injectable `DevToolsConsoleWriter` seam, never a raw
//  `console.*` call from the sink itself. The default writer renders a
//  collapsible `console.group` with a `console.table` of the detail rows where
//  the host console offers them, and degrades to an indented, `[fuaran.devtools]`
//  -prefixed line block where it does not — the same flat shape the F# default
//  writer emits, so a log filter written against one tier matches the other.
//
//  Coverage note: the TS record contract models the deny and render-failure
//  legs (see `./index.ts`), so this sink narrates those two. The severity
//  model, the writer seam, the filter knobs and the option presets mirror the F#
//  sink in full, so each further record type is one `format*` function and one
//  toggle when its record and its emitter land here.
//
//  Phase 2932 — REDACTED BY DEFAULT, as the F# sink is. Both legs carry the
//  reader's user id and free text that can quote tree content (an authorizer's
//  refusal reason, a render failure's message). `ConsoleDisclosure` and the two
//  `ConsoleRedaction` rules mirror fuaran-dotnet
//  src/Fuaran.UI.Telemetry.Default/ConsoleSink.fs; a host that wants the whole
//  record asks for `disclosure: 'verbose'` where it composes the sink.
// ============================================================================

import type { DenyTelemetry, FuaranTelemetrySink, RenderFailureTelemetry } from './index.js';

/** Severity classifier for a rendered record. Authorizer denials are `warn`
 *  and render failures `error`; successful operations narrate at `info` as
 *  that leg lands. Drives the `minSeverity` filter and the writer's per-level
 *  console method. */
export type DevToolsLevel = 'info' | 'warn' | 'error';

const LEVEL_RANK: Readonly<Record<DevToolsLevel, number>> = { info: 0, warn: 1, error: 2 };

/** Ascending rank — `info` < `warn` < `error` — for the `minSeverity` gate. */
export const devToolsLevelRank = (level: DevToolsLevel): number => LEVEL_RANK[level];

/** One `key: value` detail row beneath a record's header. */
export interface DevToolsRow {
  readonly key: string;
  readonly value: string;
}

/** One telemetry record, rendered: a severity, a header line, and its detail
 *  rows. This is the whole of what a writer receives — the mapping from a
 *  telemetry record to this shape is the host-agnostic part. */
export interface DevToolsRecord {
  readonly level: DevToolsLevel;
  readonly header: string;
  readonly rows: readonly DevToolsRow[];
}

/** The injectable console-group writer seam. One `group` call renders one
 *  telemetry record, so a host swaps the rendering (browser `console.group`, a
 *  plain line log, a test-capture shim) without touching the sink's
 *  record-to-format logic. */
export interface DevToolsConsoleWriter {
  readonly group: (record: DevToolsRecord) => void;
}

type ConsoleMethod = (...args: unknown[]) => void;

/** The structural slice of a console the default writer uses. Everything past
 *  `log` is optional and probed for: a host console without grouping or tables
 *  gets the flat fallback rather than a crash. Declared structurally rather
 *  than as the ambient `Console` so this package stays free of a DOM or Node
 *  lib dependency. */
export interface DevToolsConsoleTarget {
  readonly log: ConsoleMethod;
  readonly info?: ConsoleMethod;
  readonly warn?: ConsoleMethod;
  readonly error?: ConsoleMethod;
  readonly group?: ConsoleMethod;
  readonly groupCollapsed?: ConsoleMethod;
  readonly groupEnd?: () => void;
  // Narrower than `ConsoleMethod` on purpose: this is exactly how the writer
  // calls it, and the ambient `Console.table` declares a second, string-array
  // parameter that a permissive rest signature is not assignable from.
  readonly table?: (tabularData: Record<string, string>) => void;
}

const TAGS: Readonly<Record<DevToolsLevel, string>> = { info: '▸', warn: '⚠', error: '✖' };

/** The header line as the flat fallback prints it — prefixed `[fuaran.devtools]`
 *  so a log filter can target the sink without colliding with unrelated console
 *  callers, and tagged per severity. Parity-locked with the F# default writer. */
export const devToolsHeaderLine = (record: DevToolsRecord): string =>
  `[fuaran.devtools] ${TAGS[record.level]} ${record.header}`;

/** Default writer. Renders a collapsible group with a table of detail rows when
 *  the console offers `group`/`groupCollapsed` and `table`, and an indented line
 *  block otherwise. Best-effort throughout: a transiently-unusable console never
 *  poisons the path the sink observes. */
export const createConsoleDevToolsWriter = (
  target: DevToolsConsoleTarget = console,
): DevToolsConsoleWriter => ({
  group: (record: DevToolsRecord): void => {
    try {
      const line = devToolsHeaderLine(record);
      const levelled = target[record.level] ?? target.log;
      const open = target.groupCollapsed ?? target.group;

      if (open === undefined || target.groupEnd === undefined) {
        levelled.call(target, line);
        for (const row of record.rows) {
          levelled.call(target, `    ${row.key}: ${row.value}`);
        }
        return;
      }

      open.call(target, line);
      try {
        if (target.table !== undefined && record.rows.length > 0) {
          const table: Record<string, string> = {};
          for (const row of record.rows) {
            table[row.key] = row.value;
          }
          target.table.call(target, table);
        } else {
          for (const row of record.rows) {
            levelled.call(target, `    ${row.key}: ${row.value}`);
          }
        }
      } finally {
        // Always close the group we opened — leaving it open would indent every
        // unrelated console line that follows.
        target.groupEnd.call(target);
      }
    } catch {
      /* best-effort: telemetry rendering must never throw at its caller */
    }
  },
});

/** How much of a record the sink writes (Phase 2932; the F# `ConsoleDisclosure`
 *  in fuaran-dotnet src/Fuaran.UI.Telemetry.Default/ConsoleSink.fs).
 *
 *  `redacted` — the default: the user id is replaced by a fixed marker and free
 *  text is truncated; every structural field (node id, kind, correlation and
 *  prompt ids, timestamp) is written in full. `verbose` — everything verbatim,
 *  for a developer watching their own machine; never the default, asked for by
 *  name. */
export type ConsoleDisclosure = 'redacted' | 'verbose';

/** The two redaction rules, mirroring the F# `ConsoleRedaction` module in
 *  fuaran-dotnet src/Fuaran.UI.Telemetry.Default/ConsoleSink.fs: the same
 *  marker, the same ceiling, the same truncation marker. Lengths are UTF-16
 *  code units on both hosts (`String.Length` / `Substring` there, `length` /
 *  `slice` here), so the same input is cut at the same place. */
export const ConsoleRedaction = {
  /** What a redacted user id reads as — a fixed marker rather than a hash, since
   *  the records already carry prompt and correlation ids for correlation. */
  redactedUser: '<redacted>',
  /** The ceiling on a free-text field under `redacted`. */
  freeTextLimit: 120,
  /** Truncate a free-text field, MARKING the cut: a silently-cut message reads
   *  as a complete one. */
  freeText: (disclosure: ConsoleDisclosure, text: string): string =>
    disclosure === 'verbose' || text.length <= ConsoleRedaction.freeTextLimit
      ? text
      : `${text.slice(0, ConsoleRedaction.freeTextLimit)}…<truncated>`,
  /** The user id, or the fixed marker. */
  user: (disclosure: ConsoleDisclosure, userId: string): string =>
    disclosure === 'verbose' ? userId : ConsoleRedaction.redactedUser,
} as const;

/** Construction-time filter knobs. Toggle a record type off, and/or raise the
 *  `minSeverity` floor, so the sink runs noisily in dev (`consoleDevToolsDefaults`)
 *  and quietly in a near-prod diagnostic build
 *  (`consoleDevToolsDenialsAndFailuresOnly`). */
export interface ConsoleDevToolsOptions {
  readonly showDeny: boolean;
  /** Phase 2920. Optional so an options object written before the render-failure
   *  leg still compiles; absent means shown, as in both presets. */
  readonly showRenderFailure?: boolean;
  readonly minSeverity: DevToolsLevel;
  /** Phase 2932. Optional so an options object written before it still
   *  compiles; absent means `redacted`, as in both presets. */
  readonly disclosure?: ConsoleDisclosure;
}

/** Show everything at every severity — the dev default. Redacted: a sink is a
 *  two-line wiring change away from a production composition root. */
export const consoleDevToolsDefaults: ConsoleDevToolsOptions = {
  showDeny: true,
  showRenderFailure: true,
  minSeverity: 'info',
  disclosure: 'redacted',
};

/** Quiet diagnostic mode — only denials and failures narrate. The preset name
 *  and the `warn` floor are parity-locked with the F# sink, so a host's wiring
 *  reads the same across tiers; with only the deny (`warn`) and render-failure
 *  (`error`) legs modelled here it admits the same records the dev default
 *  does, and starts suppressing the moment an `info`-severity leg lands. */
export const consoleDevToolsDenialsAndFailuresOnly: ConsoleDevToolsOptions = {
  showDeny: true,
  showRenderFailure: true,
  minSeverity: 'warn',
  // Redacted here too, and deliberately: this is the preset a near-prod
  // diagnostic build reaches for.
  disclosure: 'redacted',
};

const optional = (value: string | undefined): string => value ?? '-';

/** The deny record's rendering. Warn severity; `-` for an omitted optional
 *  rather than a fabricated value, matching how the record itself omits them.
 *
 *  The timestamp is passed through verbatim: the record's contract already says
 *  ISO-8601, so re-parsing it through `Date` would only risk throwing on a
 *  malformed input inside a sink that must not throw.
 *
 *  The refusal reason is authorizer text that can quote the arguments it
 *  refused, so it is free text: truncated under `redacted`, as the user id is
 *  withheld (Phase 2932). */
export const formatDeny = (
  telemetry: DenyTelemetry,
  disclosure: ConsoleDisclosure = 'redacted',
): DevToolsRecord => ({
  level: 'warn',
  header: `deny tool=${telemetry.toolName} — ${ConsoleRedaction.freeText(disclosure, telemetry.reason)}`,
  rows: [
    { key: 'module', value: optional(telemetry.activeModule) },
    { key: 'page', value: optional(telemetry.activePage) },
    { key: 'prompt', value: optional(telemetry.promptId) },
    { key: 'user', value: ConsoleRedaction.user(disclosure, telemetry.userId) },
    { key: 'ts', value: telemetry.timestamp },
  ],
});

/** The render-failure record's rendering (Phase 2920). Error severity; the
 *  header names the node, its kind and the seam that caught it, and the rows
 *  carry the message, the correlation id that joins the record to the failure
 *  element on the page, and `-` for an omitted prompt or user id. Parity-locked
 *  with the F# sink's `Render.renderFailure`, the message and the user id
 *  redacted under the same `disclosure` (Phase 2932). */
export const formatRenderFailure = (
  telemetry: RenderFailureTelemetry,
  disclosure: ConsoleDisclosure = 'redacted',
): DevToolsRecord => ({
  level: 'error',
  header: `render-failure nodeId=${telemetry.nodeId} (${telemetry.nodeKindName}) [${telemetry.caughtBy}]`,
  rows: [
    { key: 'message', value: ConsoleRedaction.freeText(disclosure, telemetry.errorMessage) },
    { key: 'correlation', value: telemetry.correlationId },
    { key: 'prompt', value: optional(telemetry.promptId) },
    {
      key: 'user',
      value:
        telemetry.userId === undefined ? '-' : ConsoleRedaction.user(disclosure, telemetry.userId),
    },
    { key: 'ts', value: telemetry.timestamp },
  ],
});

/** A presentational `FuaranTelemetrySink` that narrates the telemetry stream as
 *  grouped, severity-tagged DevTools-console records. Never throws — telemetry
 *  is best-effort by contract, and that holds for a misbehaving writer too. */
export class ConsoleDevToolsSink implements FuaranTelemetrySink {
  readonly #options: ConsoleDevToolsOptions;
  readonly #writer: DevToolsConsoleWriter;
  readonly #disclosure: ConsoleDisclosure;

  constructor(
    options: ConsoleDevToolsOptions = consoleDevToolsDefaults,
    writer: DevToolsConsoleWriter = createConsoleDevToolsWriter(),
  ) {
    this.#options = options;
    this.#writer = writer;
    // Absent means redacted: an options object written before Phase 2932 must
    // not be the route by which a deployment discloses the whole record.
    this.#disclosure = options.disclosure ?? 'redacted';
  }

  // Bound property, not a method: a host hands `sink.recordDeny` to a caller
  // that knows nothing about the sink, and a plain method would lose `this`.
  readonly recordDeny = (telemetry: DenyTelemetry): void => {
    this.#emit(this.#options.showDeny, formatDeny(telemetry, this.#disclosure));
  };

  readonly recordRenderFailure = (telemetry: RenderFailureTelemetry): void => {
    this.#emit(
      this.#options.showRenderFailure ?? true,
      formatRenderFailure(telemetry, this.#disclosure),
    );
  };

  #emit(enabled: boolean, record: DevToolsRecord): void {
    if (!enabled) {
      return;
    }
    if (devToolsLevelRank(record.level) < devToolsLevelRank(this.#options.minSeverity)) {
      return;
    }
    try {
      this.#writer.group(record);
    } catch {
      // The writer is best-effort; a misbehaving writer must never poison the
      // dispatch path it observes.
    }
  }
}

/** Fresh sink with the dev defaults and the default console writer. Pass
 *  `options` to tune the filters, and `writer` to inject a different rendering
 *  (a test-capture shim, or a writer over a console other than the global). */
export const createConsoleDevToolsSink = (
  options: ConsoleDevToolsOptions = consoleDevToolsDefaults,
  writer: DevToolsConsoleWriter = createConsoleDevToolsWriter(),
): FuaranTelemetrySink => new ConsoleDevToolsSink(options, writer);
