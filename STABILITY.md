# Fuaran TypeScript reference-implementation stability policy

This document declares which `@fuaran-ui/*` surfaces are stable, what counts as a breaking change in each, and the semver rules that govern the npm packages shipped from this repo. It is the contract that downstream consumers can rely on when pinning a `@fuaran-ui/*` version. It mirrors the shape of the F# language tier's [`STABILITY.md`](https://github.com/fuaran-ui/fuaran-dotnet/blob/main/STABILITY.md); where the two tiers describe the same wire format, the [`fuaran-specification`](https://github.com/fuaran-ui/fuaran-specification) spec + conformance corpus are the shared authority.

## Scope

| Package                      | Licence    | Version status |
| ---------------------------- | ---------- | -------------- |
| `@fuaran-ui/schema`          | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/ui`              | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/ops`             | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/renderer`        | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/renderer-server` | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/op-stream`       | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/layout-observer` | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/style-observer`  | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/theme-manifest`  | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/ai-tools`        | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/conformance`     | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/validator`       | Apache 2.0 | pre-1.0        |
| `@fuaran-ui/client`          | Apache 2.0 | pre-1.0        |

The first published line is `0.1.0` across the package set, with no prerelease suffix. The core authoring surface (`schema` / `ui` / `ops` / `renderer`) was validated against a real authoring workload (the `samples/demo` app) before the version was cut; the follow-up packages hold the same version for coherence, with per-surface maturity annotated in the sections below. The core packages bump in lockstep for peer-dependency coherence.

All packages are Apache 2.0 from the first published version.

## Pre-1.0 caveat

**Until `@fuaran-ui/schema` and `@fuaran-ui/ui` ship `1.0.0`, every minor version may break.** The semver rules below take effect from `1.0.0` onward. Pre-1.0 they are aspirational – they describe what _kind_ of change is intended to be a major-vs-minor bump, but the packages do not yet promise to honour them at the package-version layer. Consumers pinning a pre-1.0 version should pin the exact version (`0.1.2`, not `^0.1.0`) and plan on a per-bump audit.

## Semver

For each package, from `1.0.0` onward:

- **Major** (`X.0.0`) – any change to a stable surface that requires consumer source-code edits to compile or behave equivalently.
- **Minor** (`x.Y.0`) – backward-compatible feature addition. Existing consumer code keeps compiling.
- **Patch** (`x.x.Z`) – backward-compatible bug fix. No surface change.

Adding a `NodeKind` tagged-union case (or any new optional spec field) is **minor**, not major – existing consumers' exhaustive `switch` statements keep compiling (TypeScript flags an unhandled case only under a `default: never` exhaustiveness pattern, which is the correct signal, not a break).

## Stable surfaces

### `@fuaran-ui/schema`

The **wire-format-mirroring portion of `@fuaran-ui/schema` is stable**, governed by the wire-format forward-coupling rule (below). This covers:

- The `Node`, `NodeKind`, `LayoutKind`, `DisplayKind`, `InputKind`, `VisKind` tagged unions and every spec type (`MetricSpec`, `DashboardSpec`, `TabsSpec`, …) in [`packages/schema/src/types.ts`](packages/schema/src/types.ts) – the TypeScript shape of the §4b record contract.
- The `Binding`, `Action`, `TextSource`, `CellFormat`, `CellValue`, `ColumnWidth` tagged unions and the bare-string enums (`Orientation`, `ToneVariant`, `StyleRole`, `Appearance`, `SurfaceRole`, …).
- The branded primitives `NodeId`, `FragmentId`, `ApiEndpoint`, `IconSource` and their constructors.
- The `defaults.*` field set per spec ([`packages/schema/src/defaults.ts`](packages/schema/src/defaults.ts)).
- The bounded-primitive kit ([`packages/schema/src/bounded.ts`](packages/schema/src/bounded.ts)) – `nonEmptyString`, `boundedString`, `boundedInt`, `fraction`, and `BoundedConstructionError`.
- The `Result<T, E>` type ([`packages/schema/src/result.ts`](packages/schema/src/result.ts)).

The **discriminant strings** (`kind: 'Layout'`, `kind: 'Dashboard'`, `kind: 'Static'`, …) are part of the stable surface: they map to the wire `$type` discriminators that Phase 76's codec serialises, so renaming one is a wire-format breaking change.

### `@fuaran-ui/ui`

The smart-constructor signatures (`fuaran.dashboard`, `fuaran.metric`, `binding.*`, `action.*`, `format.*`, `column.*`, `node.*`, `formFieldKind.*`, `filterKind.*`) are **stable** as of Phase 78, having been validated against the `samples/demo` authoring workload. The one ergonomic change that window surfaced: every node `id` option (and the positional `id` of `fuaran.markdown` / `fuaran.markdownSpec` / `fuaran.skeleton`) now accepts a bare `string` as well as a pre-branded `NodeId` – a backward-compatible widening that mirrors the F# `Fuaran.X` surface, whose ids are plain string literals. The option-object shapes are otherwise held stable from `0.1.0`.

The `preEmitValidate` defect-code surface (`EMPTY_NODE_ID`, `DUPLICATE_NODE_ID`, `EMPTY_CUSTOM_KIND_IDENTIFIER`, `TAB_HEADER_COUNT_MISMATCH`, `TAB_TAG_COUNT_MISMATCH`, `TAB_ACTIVE_TAG_WITHOUT_TAGS`) matches the F# `PreEmitValidate` defect identities and is held stable so a cross-implementation eval suite scores uniformly; changing a code string is a breaking change.

### `@fuaran-ui/ops`

The **encoder + decoder are wire-conformant and stable**, governed by the wire-format forward-coupling rule (below). Their stability contract is **byte-equality against the workspace [`wire-format-fixtures/`](../wire-format-fixtures/) corpus**, not merely API non-breakage:

- `encodeNode` / `encodeOp` ([`packages/ops/src/encode.ts`](packages/ops/src/encode.ts)) – deterministic canonical-JSON output, byte-identical to the F# `CanonicalJson` encoder for every fixture.
- `decodeNode` / `decodeOp` ([`packages/ops/src/decode.ts`](packages/ops/src/decode.ts)) – `Result<…, DecodeError>` semantics; the six `DecodeErrorCode`s (`INVALID_JSON`, `MISSING_FIELD`, `WRONG_TYPE`, `UNKNOWN_DU_CASE`, `WRONG_NODE_KIND`, `EMPTY_NODE_ID`) and the `$`-rooted error paths match the F# decoder byte-for-byte.
- The `TreeOp` tagged union ([`packages/ops/src/treeOp.ts`](packages/ops/src/treeOp.ts)) and its discriminant strings – they map to the wire `$type` discriminators, so renaming one is a wire-format breaking change.

The **apply engine** (`apply`, `ApplyResult`, `ApplyError`, `OpApplyTelemetryRecord` – [`packages/ops/src/apply.ts`](packages/ops/src/apply.ts)) remains **alpha**: the Phase 78 `samples/demo` app exercises the encoder + decoder (the wire round-trip) but not the op-apply path. The op-stream package (Phase 79) is now the first real op-applying consumer – its `applyTo` / `applyAndPersist` fold ops through `apply` and assert replay reconstructs the same tree direct apply produces – but the `ApplyResult` / telemetry shapes stay alpha until a stateful sample app drives the apply path through a full authoring session. The `ApplyErrorCode` identities mirror the F# `ApplyErrorCode` DU.

The hand-rolled `parse` surface and the `coerce` UpdateProp helpers are internal-leaning: `parse` is stable in behaviour (it backs the decoder), but its `JsonAst` shape and the `coerce.*` set are not part of the consumer-facing contract and may change in a patch release.

### `@fuaran-ui/renderer`

The **`<FuaranRenderer>` prop shape and the emitted class-name + ARIA vocabulary are stable**, subject to the wire-format forward-coupling rule – renderer dispatch must accept any tree the wire spec admits, and the per-`NodeKind` / `LayoutKind` / `DisplayKind` class names are byte-for-byte parity with the F# reference renderer ([`fuaran-dotnet/src/Fuaran.UI.Renderer/Render.fs`](../fuaran-dotnet/src/Fuaran.UI.Renderer/)). This covers:

- The `<FuaranRenderer tree dispatch sources runtime theme egressPolicy>` prop record ([`packages/renderer/src/Renderer.tsx`](packages/renderer/src/Renderer.tsx)).
- The class-name contract (`fuaran-kind-*`, `fuaran-layout-*`, `fuaran-tone-*`, `fuaran-button-*`, `fuaran-badge-*`, `fuaran-motion-*`, …) and the ARIA attribute set ([`packages/renderer/src/classNames.ts`](packages/renderer/src/classNames.ts) + the per-family renderers under `packages/renderer/src/render/`) – renaming a class is a **major-version event**, because the packaged reference CSS and any consumer CSS key off them.
- The packaged **reference CSS** (`@fuaran-ui/renderer/css`, the `./css` export) – declared stable + versioned alongside the package; a breaking class-name change is a major-version event. It is sync-packaged from the F# tier's reference CSS (a maintainers' byte-copy sync discipline).
- The `@fuaran-ui/renderer/sanitize` seam (`sanitizeUrl`, `sanitizeUrlOrBlank`, `sanitizeExtraAttributes`, `sanitizeMarkdownHtml`) – the render-time injection-safety contract mirroring [`fuaran-dotnet/SANITIZATION.md`](../fuaran-dotnet/SANITIZATION.md) (Phase 56). The behaviour (which schemes/keys/elements are blocked) is stable; exact diagnostic strings are not.
- The `@fuaran-ui/renderer/markdown` subpath (`toHtml`, `toHtmlWithEgress`) – the deterministic GFM renderer, React-free so a pure-string host can reach it without React. Its stability contract is **byte-equality with the shared markdown corpus** (`wire-format-fixtures/markdown/corpus.json`) under the policy each fixture names, not merely API non-breakage: the corpus is what makes the F#, TypeScript and Python hosts one equivalence class, so a change to the emitted bytes is a cross-host wire-level change governed by the corpus, whatever this package's version does. The subpath itself is **additive** – `toHtml` and `toHtmlWithEgress` were already exported from the package root's module graph, and no existing entry point changed shape.

The **custom-renderer registry** (`createCustomRendererRegistry`, `registerCustomRenderer`, `CustomRendererRegistry`, `FuaranRuntime`) and the **typed `Theme` + `themeToCss` bridge** are **stable** as of Phase 78, validated by the `samples/demo` app (it registers a `Custom` React component through the registry + `FuaranRuntime`, and applies a sample theme via the `theme` prop). React 19+ is a peer dependency.

The **in-page introspection surface** (`window.__fuaran`, `buildDebugGlobal`, `registerDebugGlobal` — at the `@fuaran-ui/renderer/debug` subpath since Phase 2076) remains explicitly **DEBUG-only and unstable**, excluded from semver. It is `undefined` unless the host sets `debug`.

#### Additive surface — extension affordances (Phase 735)

Three additions, all **additive**; no existing entry point changed shape, so a consumer on the previous version keeps compiling and behaving identically.

- **Change subscription.** `__fuaran.subscribe(cb)` (returning an unsubscribe handle) and `__fuaran.treeRevision()`, over the exported page-wide hub (`pageChangeHub`, `createChangeHub`, `ChangeHub` / `TreeChange` / `ChangeCause`). The revision token is **opaque** — compare for equality; parsing or ordering it is not a supported use, and its format is not part of any contract.
- **Gated apply, widened.** `__fuaran.apply` now accepts a `TreeOp` as a **structured object** as well as the original **JSON string**; the string form is unchanged, including the bytes handed to an op-stream sink. The `ApplyEnvelope` gains optional fields (`treeRevision` on `applied`, `decodeError` on `decodeFailed`, `code` on `rejected`) — additions to a union member, not a change to one. `FuaranDebugGlobal` gains `canApply` and `getBindingState` (the tagged resolution envelope; `getBindingValue`'s bare `Resolution` is unchanged). `<FuaranRenderer>` gains an optional `validate` prop.
- **DevTools relay page peer.** `<FuaranRenderer relay>` plus `createRelayPeer` / `installRelayPeer` / `acceptsRelayMessage` / `parseRelayProfile` and the `Relay*` types (at the `@fuaran-ui/renderer/relay` subpath since Phase 2076). **Off by default**: without the prop no listener is installed, and a peer built with no options is not opted in.

The relay's **stability contract is the `relay@1.0` profile**, not this package's semver: the wire shapes are pinned by the contract's own fixture family (`wire-format-fixtures/devtools-relay/`, run in `packages/renderer/test/relayCorpus.test.tsx`), and they version independently of the wire profile `core@1.0`. Adding a request type, capability, optional payload field, or refusal class is a **minor** relay bump; removing or renaming any of them is a **major** one. A relay change is therefore governed the way a wire-format change is — by the specification and its corpus — and a change to the profile id is a breaking change to every peer, regardless of what this package's version does.

**`relay@1.5` — the `hatches` read (Phase 1842), additive.** The peer advances `relay@1.3` → `relay@1.5`: it serves the `hatches` request type and its capability of the same name (`DEVTOOLS_RELAY.md` §7.8), answering with the runtime section of the escape-hatch report, and advertises it only at a session of `relay@1.5` or later, over a surface that has the report. `relay@1.4` needed nothing here: its additions are a declaration a page peer makes by omitting it and a refusal only an upstream-tree peer raises, and this peer's tree is in the page by construction. `FuaranDebugGlobal` gains an OPTIONAL `hatches()` (so a hand-built surface still type-checks; `DEBUG_GLOBAL_VERSION` 0.3.0), `DebugGlobalOptions` gains optional `customRenderers` / `customHashFloor` (what the report is handed — an input not handed is reported `undecided`, never `closed`), `CustomRendererRegistry` gains `registrations()`, and the report's producer is exported as `observeRuntimeHatches`. No existing exchange or member changed. **The number does not move**: this rides the next `@fuaran-ui/renderer` release.

#### `0.11.0` — the destination policy becomes AMBIENT (breaking: rendered output, and `RenderContext`)

Until `0.11.0` the destination policy of WIRE_FORMAT §14.1 was **available** but not **ambient**: `toHtmlWithEgress` took a policy, `checkDestination` answered for one, and the shared corpus's policied fixtures passed — but no node renderer consulted a policy, because `RenderContext` did not carry one. A decoded tree's `<img src>` therefore reached whatever host it named, which is the exfiltration channel §14.1 exists to close: rendering IS the request, so `https://collector.example/?s=<bound state>` needs no user act at all. `0.11.0` closes it. Three consequences, in descending order of what a consumer will notice.

- **Rendered output changes for any tree naming a destination this host has not been told to allow.** The default is `denyNonLocalEgress` at every convenience entry point — an emission cannot declare its own egress, so absent a host's declaration it gets none. A refused `href` / `src` renders `about:blank#fuaran-egress-refused` with a `data-fuaran-egress-refused="<class>:<host>"` marker beside it (`:local` / `:<scheme>` / the bare `unsafe-url` for the other refusal classes). The value **never** carries the path or the query — that is exactly where an exfiltrated payload sits. A same-origin destination renders **unchanged**: the default denies leaving, not linking. The mitigation is one prop: `<FuaranRenderer egressPolicy={permissiveEgress}>` for a hand-authored tree where the author is the trust boundary, or an `allowOrigin`-built declaration for specific destinations. Both are reached BY NAME, so a grep for `permissive` finds every host that opted back out.
  - **A `mailto:` / `tel:` href is refused under the default** (`allowNonNetwork: false`): those are egress channels with no host for a rule to name, so they can only be permitted wholesale, and permitting them by omission is the failure this default exists to prevent. A consequence worth stating separately because it is the one that surprises: a `Link` with `protection: 'email'` never reaches its protected-anchor arm under the default, since that arm is gated on the post-policy href still beginning `mailto:`. Naming a policy that permits it restores the previous rendering exactly.
  - **An unsafe URL now renders the refusal shape, not a bare `about:blank`.** Pre-`0.11.0` the `Link` / `Image` / grid-link call sites emitted `sanitizeUrlOrBlank`'s bare `about:blank` for a `javascript:` URL. It is now `about:blank#fuaran-egress-refused` carrying `data-fuaran-egress-refused="unsafe-url"` — the marker is the bare token because the scheme floor rejected the URL before there was any destination to name a class or host for. Nothing became more permissive; "nothing happened" and "this was refused" stopped being the same bytes.
  - **`Action.Navigate` refuses by performing NO navigation at all**, and warns through `runtime.warn`. Unlike an `href`, where the anchor must stay structurally valid, a navigation the author never asked for is not an improvement on a refused one.
- **`RenderContext<TMsg>` gains a required `egressPolicy` field** ([`packages/renderer/src/context.ts`](packages/renderer/src/context.ts)) — a **source-breaking change for a consumer that constructs a `RenderContext` by hand**, which is a narrow surface (the ordinary path is `<FuaranRenderer>`, whose new prop is optional and additive). Required rather than optional deliberately: an optional policy field defaults by omission, and defaulting a security posture by omission is the shape this change exists to remove.
- **The class assignments are the F# renderer's**, and one of them looks like an oversight and is not: a `download` anchor is the **`hyperlink`** class, not `download`. The class names the SINK the browser reaches, and a `download` anchor is still a hyperlink the user must act on — scoping it separately would let a policy that denied hyperlinks admit the same destination by flipping one boolean on the tree.

Additive alongside it: a React-free **`@fuaran-ui/renderer/egress` subpath** (the whole egress surface, including the new `sanitizeUrlForEgress` one-call render seam and `describeEgressVerdict`), on the same pattern as `/sanitize` and `/markdown`, so a pure-string host can reach it without React. Every name it exports was already exported from the package root; no existing entry point changed shape.

#### `0.20.0` — the sparkline renders through the shared `Drawing` lowering (breaking: rendered output)

A `Sparkline` no longer draws itself. It lowers to a canonical `DrawingSpec` through `@fuaran-ui/charts` `tryLowerSparkline` and emits through the same `drawingSvg` builder the `Drawing` and lowered `Chart` arms already use — so this tier and `@fuaran-ui/renderer-server` produce identical bytes **by construction** rather than by two hand-written builders kept in step. The geometry is unchanged and is now pinned by the shared `wire-format-fixtures/sparkline-lowering/*` goldens the F# reference emits.

The **markup** moves, and a consumer with CSS or DOM queries keyed to the old shape is affected:

- **`fuaran-sparkline` is now a `<div>` CONTAINER, not the `<svg>` itself.** The picture inside it is the shared builder's `<svg class="fuaran-drawing" role="img">`. The container is where the 100×30 sizing and the inherited `color` the `currentColor` stroke reads have always lived, so the packaged reference stylesheet's hook survives and the rendered picture does not move — but a selector like `svg.fuaran-sparkline` no longer matches, and `.fuaran-sparkline > .fuaran-drawing` is the new inner rule (both ship in `@fuaran-ui/renderer/css`).
- **`fuaran-sparkline-line` is gone from the emitted vocabulary.** The polyline carries the shared builder's `fuaran-drawing-polyline`. Consumer CSS keyed off the old class needs the new one.
- **`preserveAspectRatio="none"` is not carried and is not needed**: the container is exactly 100×30 and so is the viewBox, so the default `xMidYMid meet` scales identically.
- **A non-finite series member renders `0` rather than the literal `NaN`.** The retired builder wrote `NaN` straight into the `points` attribute, which is not a valid SVG coordinate — a browser drops the whole polyline. The shared builder's number form emits `0`, which is what every other geometry-bearing kind already does with a sentinel and what the `sparkline-lowering/nonfinite-sentinel` golden fixes.
- **The empty case is unchanged**: an unresolved or empty series still renders `<div class="fuaran-sparkline fuaran-sparkline-empty">—</div>`. That element is a host element rather than a `Shape`, so the lowering reports it in its return type (`null`) instead of drawing an empty canvas.

`packages/charts/test/sparkline-lowering.test.ts` is the byte-parity gate; the rendered markup is pinned by the renderer's corpus snapshots and by the two-tier parity lock below.

#### `0.30.0` — a lowered chart offers its data table (breaking: rendered output; additive: surface)

Every chart the registered lowering draws now carries a "View as table" disclosure after the drawing (Phase 2804, the reference host's Phase 2776): a native `<details class="fuaran-chart-table">` holding a real table — a `<caption>` from the chart's title (or "Bar chart data" and its kin when it has none), one `<th scope="col">` per plotted field, each row led by its x value as `<th scope="row">` — which the drawing's `role="img"` root names in `aria-details`. The drawing and the disclosure share one `fuaran-chart-table-host` element. Each cell is the value's exact readout (the hover tip's), a withheld value reads "withheld" and a missing one is empty; past 1000 rows the first 1000 are drawn and a `fuaran-chart-table-limit` line states the count. A chart with no rows, or one the cost caps refuse, offers none.

- **The markup moves for every lowered chart**: a consumer with DOM queries or CSS keyed to the drawing's container as the chart's only child, or a snapshot of a chart, sees the host element and the disclosure.
- **`<FuaranRenderer chartTable="Off">`** renders every chart byte for byte as before; the default is `'Offer'`. The markup is built once (`chartTable.ts`) and is the server renderer's byte for byte (`renderer-server/test/chartTableParity.test.tsx`).
- **Additive**: `ChartLowering.tableModel` (optional, so a charts module that predates it still registers and its charts offer no table), `ChartTablePolicy`, `chartTableId`, `chartTableOf`, `chartTableHostInnerHtml`, `CHART_TABLE_HOST_CLASS` and `CHART_TABLE_TOGGLE_TEXT`; `RenderContext.chartTable`.
- Rides with `@fuaran-ui/charts` `0.16.0`, which adds `tableModel`, `ChartTable` and `TABLE_ROW_LIMIT`, certified against the corpus's `chart-lowering/table-model/` goldens.
- **Fix, `sanitizeMarkdownHtml` (and so the Trusted Types policy's `createHTML`)**: the event-handler strip reads attribute NAMES with an HTML-tokenizer-shaped scan instead of matching ` on<letter>` anywhere inside a tag, so a quoted attribute value or text that merely contains " online", " Ontario" or " on sale" is left intact (a chart series named "online" no longer loses its name, and its value's closing quote, from the drawing's `aria-label`), and a `<` that opens no tag no longer starts a tag. Every `on…` attribute name, in any case and with or without spaces around `=`, is still removed with its value; a quoted value that runs into a `<` is not trusted as a value, so the strip can only remove more than a browser would parse, never less.

#### Unreleased — `@fuaran-ui/ui`, pre-emit findings render as messages

- **`@fuaran-ui/ui`** adds `describePreEmitDefect(defect): string`, one English sentence per finding, led by its FUARAN code. Additive: no finding's shape changes. It rides the unreleased `0.30.3`. The wording is not a stable surface; branch on `code` or `fuaranCodeOf`, never on the text.
- `validator-coverage.json` no longer declares `messageForm: "structured"`: several findings have carried prose since Phase 3076, and the specification's message-parity check now reads these templates like every other host's.

#### Unreleased — Fable-parity `pseudoI18nResolver`, `pseudoRtlI18nResolver`, and plural/select i18n formatting (Phase 3351; additive)

- **`@fuaran-ui/renderer`** (`@fuaran-ui/renderer/bindings` and package root) adds `I18nResolver`, `formatI18nTemplate`, `makeI18nResolver`, `pseudoLocalize`, `pseudoLocalizeRtl`, `pseudoI18nResolver`, and `pseudoRtlI18nResolver` with byte-for-byte parity against `.NET` / Fable `Fuaran.UI.Renderer.BindingResolver`.
- `resolve` (`Binding.I18n`) now resolves `binding.args` through the binding pipeline before invoking `sources.i18nResolver(binding.key, resolvedArgs)`, and `renderText` (`TextSource.I18n`) evaluates lightweight ICU-subset `{arg, plural, ...}` (with `#` number substitution) and `{arg, select, ...}` templates while keeping flat `{argName}` templates 100% backward-compatible.

#### Unreleased — render-time incomplete-Markdown streaming tail stabilisation (Phase 3349; additive)

- **`@fuaran-ui/renderer`** (`@fuaran-ui/renderer/markdown` and package root) adds `stabiliseStreamingTail(markdown, streamOpen)` (WIRE_FORMAT §14.2: pure, regex-free, linear single-pass normaliser with `stabiliseStreamingTail(s, false) === s`), `MarkdownStreamingPolicy` (`'Off' | 'Always' | { readonly activeNodes: ReadonlySet<string> }`), `isMarkdownStreaming`, `markMarkdownStreaming`, `closeMarkdownStream`, and `trackStreamingOp`, plus the optional `markdownStreaming` prop on `<FuaranRenderer>` (default `'Off'`). `toHtml`, `toHtmlWithEgress`, and `toHtmlCited` signatures and outputs are untouched.
- **`@fuaran-ui/renderer-server`** adds the optional `markdownStreaming` option on `renderToHtml` (default `'Off'`), maintaining byte-parity with `<FuaranRenderer>`.
- **`@fuaran-ui/conformance`** bundles `markdown-streaming/manifest.json` and declares `"markdown-streaming": "covered"` in `host-capability-manifest.json`.

### Unreleased — a declared grid edit is written as its `GridEdit` record (Phase 2750; additive)

A `DataGrid` declaring the new optional wire member `editOpKey` writes each committed typed cell edit as its
`GridEdit` payload (`@fuaran-ui/ops` `encodeGridEdit`, canonical JSON) to that key through `SetState`, then the
whole-rows write, which does not change — only where the edit destination is the grid's own `State` source. The op
addresses the resolved rows in source order (never the sorted, paged or windowed index), types the cell by its
column, and is applied first: a non-finite or mistyped entry writes neither. A block paste, a reorder and a transfer
end write no record. A grid without the member commits exactly as before. New: `gridEditRecordKey`, `cellOfEntry`,
`gridEditRecordOf` and `gridEditRecordValue` in `src/gridEditRecord.ts`, parity-locked with the F# renderer's
`GridEdit.recordKey` / `GridEdit.ofCellEdit` by one pinned literal (`test/gridEditRecord.test.tsx`).
`@fuaran-ui/schema` gains `DataGridSpec.editOpKey?: string` (optional, so additive for a consumer that constructs the
record) and the regenerated structural layer; the bundled corpus snapshot is re-synced.

#### Unreleased — a cell edit under an active sort keeps the stored row order (Phase 2900; behaviour fix, additive surface)

An editable data-bound grid under a sort (`sortStateKey` or `defaultSort`) writes a cell edit's whole rows value back
in SOURCE order: the edited cell changes and every other row stays where the source held it. It wrote them in DISPLAY
order, so one edit committed the sort into the stored rows. A declared `editOpKey` record and the rows write now
address one source index, so they describe one row. A grid without a sort writes exactly what it wrote before. The F#
renderer makes the same change, and the rows bytes of one sorted edit are pinned as one literal on both sides
(`test/gridEditRecord.test.tsx`). New exports beside `sortRowsByDescriptor`, which now delegates to the one shared
sort: `sortIndexedByDescriptor` (each displayed row with its source index) and `editRowsInSourceOrder`. Rides the
untagged 0.30.1 draft (pre-1.0, see the caveat above). The default is recorded in the reference host's vocabulary
charter, grid-behaviour cluster.

#### Unreleased — a calculation in a slot that holds one value draws the page (Phase 3306; behaviour fix)

A `Binding.Transform` resolves to its rows. A slot that holds one text, number, address, colour or list of options
cannot hold them, and is now absent: the control's empty default, no address, a shape without the attribute, the first
step or tab, no options, no markers. `@fuaran-ui/renderer-server` threw on such a page and `@fuaran-ui/renderer` drew a
failed node or threw. `tryResolveFieldValue` makes the decision for both renderers; its signature is unchanged. One
drawn page changes: in the browser, an option list bound to a table with a `label` column offered one option with no
text per row and now offers none. A slot that shows the one cell of a calculation is unchanged.

A digit count past the platform's range is held to it (0 to 100 decimals, 1 to 100 significant digits), a relative time
that is not finite reads `NaN`, `Infinity` or `-Infinity`, and a date that is no instant reads
`(error: not a representable instant)`. Each threw a `RangeError`. Every other value formats as it did.

#### Unreleased — a numeric cell edit refuses a non-finite value on every path (Phase 2901; behaviour fix, additive surface)

A non-finite number (`NaN`, `Infinity`, `-Infinity`, or an entry such as `1e400` that parses to one) typed into an
editable numeric cell commits nothing, whether or not the grid declares `editOpKey`: the cell keeps its previous
value. With the member the Phase 2750 refusal already held; without it the entry reached the whole-rows write. One rule
now stands before both writes (`isCommittableEntry`, the check `cellOfEntry` already made), and the F# renderer holds the
same rule on its cell commit, structured paste and AG Grid cell edit. Rides the untagged 0.30.1 draft (pre-1.0, see
the caveat above).

#### Unreleased — a `Custom` refusal names its reason, its class is sanitised, and a throw is a render failure (Phase 2916; breaking: rendered output)

Three changes to the `Custom` arm's markup, following the F# reference host's `RenderParity` (its Phase 2916):

- **The strict refusal's text names the reason**, from the verdict the arm already holds: a refused mismatch is
  `[fuaran:custom <module>.<component> — content-hash mismatch]`, and a hash the enforcing floor cannot verify is
  `[fuaran:custom <module>.<component> — content hash unverifiable under the enforcing floor]`. The text named
  `(StrictReplay)` for both, though the shipped floor is `'Enforced'`. `data-fuaran-custom-hash-mismatch="strict"` is
  unchanged: it marks the outcome, refused, which both reasons share. The `onError` payload's message for a mismatch no
  longer ends `(StrictReplay)` either.
- **The per-component class is sanitised.** The placeholder, the wrapper and the refusal element build
  `fuaran-custom-<module>-<component>` from the ids sanitised as the node wrapper's kind class is (lower case, each run
  outside `[a-z0-9-]` one `-`), where they used the raw ids, so an id holding a space added classes and an upper-case id
  differed from the node wrapper's. `data-fuaran-custom-module`, `data-fuaran-custom-component` and the texts keep the
  raw ids. The reference host's sanitiser keeps case, so for an upper-case id this tier's class still differs from that
  host's.
- **A registered renderer that throws is a render failure.** Inside an `ErrorBoundary` the throw reaches the boundary,
  whose fallback shows; outside one the node shows the per-node guard's element
  (`<div class="fuaran-node-fallback" data-fuaran-render-failed="true" data-fuaran-render-correlation>` with
  `[fuaran: render failed for '<id>' (Custom.<module>.<component>) — <message>]`), as for any kind that throws. The
  labelled `fuaran-custom-placeholder` / `fuaran-custom-label` / `fuaran-custom-props` form, and the `state.onError`
  call for a throw, are gone: `onError` is reached by a hash refusal only, as on the reference client.

A consumer that selected a thrown renderer by the labelled form selects `.fuaran-node-fallback` instead. The reference
CSS keeps its `fuaran-custom-placeholder` rules, which other tiers still emit. Pinned by
`test/customMarkupParity.test.tsx`, whose refusal texts are copied from the reference host's tests; for the sanitised
class the cases pin that the plan's class is the node wrapper's own fragment, since the two hosts' sanitisers differ.
Rides the untagged 0.30.1 draft.

#### Unreleased — a `Custom` node emits the reference host's markup (Phase 2898; breaking: rendered output)

The `Custom` arm emits the elements the F# reference host's two renderers agree on (its `RenderParity` plans), so a
page that host server-rendered hydrates here without its `Custom` markup being discarded:

- **The wrapper.** A registered renderer's body is wrapped in
  `<div class="fuaran-custom-wrapper fuaran-custom-<module>-<component>">` when the node declares exposed ids
  (`data-fuaran-exposed-node-ids`, space-separated) or the body renders past an ADVISORY hash mismatch
  (`data-fuaran-custom-hash-mismatch="advisory"`), in that order, and never otherwise. A registry-side absence is not
  marked.
- **The unregistered placeholder** is
  `<div class="fuaran-kind-custom-placeholder fuaran-custom-<module>-<component>" data-fuaran-custom-module data-fuaran-custom-component>[fuaran:custom <module>.<component>]</div>`,
  replacing the labelled `fuaran-custom-placeholder` / `fuaran-custom-label` / `fuaran-custom-props` form. It is
  reached BEFORE any hash verdict, so a declared hash an empty registry cannot verify no longer reaches the refusal or
  `state.onError`.
- **The strict refusal** (a refused content hash, no `onError`) is
  `<div class="fuaran-custom-hash-mismatch fuaran-custom-<module>-<component>" data-fuaran-custom-hash-mismatch="strict">`
  with the text `[fuaran:custom <module>.<component> — content-hash mismatch (StrictReplay)]`. A node declaring
  `onError` still renders its slot there, as the reference client does.

A registered renderer that THROWS kept the labelled `fuaran-custom-placeholder` form until Phase 2916 (above). The reference CSS styles both placeholder class families. Consumer CSS or DOM queries keyed to
the old labelled placeholder need the new classes. Pinned by `test/customMarkupParity.test.tsx`, whose expected values
are copied from the reference host's parity tests. Rides the untagged 0.30.1 draft (pre-1.0, see the caveat above).

#### Unreleased — a render failure carries the reference host's correlation id (Phase 2919; behaviour change: rendered output)

The per-node guard's failure element (`.fuaran-node-fallback`, emitted by the guard in `renderNode` and by a thrown
`Custom` renderer) stamps `data-fuaran-render-correlation` with the F# reference host's
`RenderParity.renderFailureCorrelationId` of the node id and kind name: FNV-1a 32-bit over the UTF-16 code units of
`<id>|<kindName>`, as eight lower-case hex digits (`Ids.deterministicCorrelationId`). The value was a module counter
(`r1`, `r2`, …), so the same failure carried a different id on every render and a different id from the server's
markup. It is rendered output, not API: no exported signature moved, and the attribute is still present. A consumer
that parsed the `r<n>` form reads an opaque eight-digit id instead. Pinned by `test/renderFailureCorrelation.test.tsx`,
whose vectors are the reference host's. The `ErrorPayload` correlation ids routed to `onError` by the `Custom`,
`Display` and `Visualisation` arms keep their own counters. Rides the untagged 0.30.1 draft.

#### Unreleased — render failures reach the host's telemetry sink (Phase 2920; additive: `@fuaran-ui/telemetry` 0.12.0, `@fuaran-ui/renderer` 0.30.1)

`@fuaran-ui/telemetry` gains `RenderFailureTelemetry` and `RenderFailureSource`, mirroring the F# reference host's
`RenderFailureTelemetry` field for field (`nodeId`, `nodeKindName`, `errorMessage`, `caughtBy`, `correlationId`, optional
`promptId` and `userId`, `timestamp` as ISO-8601), with `caughtBy` spelled as the reference wire names
`per-node-guard` / `error-boundary`. `FuaranTelemetrySink` gains an OPTIONAL `recordRenderFailure`, so a sink written
before it still compiles; `InMemoryTelemetrySink` (with `renderFailureRecords`), `noOpTelemetrySink` and
`ConsoleDevToolsSink` implement it. The console sink adds `formatRenderFailure` (error severity, parity-locked with the
reference sink's header and rows) and an optional `showRenderFailure` toggle, absent meaning shown, so an options object
written before it still compiles. Additive under the pre-1.0 policy, so a minor: `@fuaran-ui/telemetry` 0.11.1 → 0.12.0.

`<FuaranRenderer>` gains an optional `telemetrySink` prop, carried on `RenderContext.telemetrySink`. Each failure route
records the failure it shows once (from an effect, so StrictMode and a re-render of the same failure record nothing
more): the per-node guard and a registered `Custom` renderer that throws outside a boundary as `per-node-guard` with the
correlation id the failure element shows, and an `ErrorBoundary` node as `error-boundary` against its own id and kind,
as the reference host records it. No sink, or a sink without the member, records nothing and renders the same markup; a
sink that throws is isolated and reported through `runtime.warn`. `renderFailure` (internal to the render modules, not
exported from the package root) takes the context as a fourth argument. Pinned by
`test/renderFailureTelemetry.test.tsx` and the telemetry package's `sink` / `consoleDevToolsSink` tests. Rides the
untagged 0.30.1 renderer draft.

#### Unreleased — the console sink redacts as the reference sink does (Phase 2932; console output changes, one new optional option: `@fuaran-ui/telemetry` 0.12.0)

`ConsoleDevToolsSink` now redacts by default, mirroring the F# reference host's `ConsoleDisclosure` and
`ConsoleRedaction` rules: the `user` row reads `<redacted>`, and the deny header's reason and the render-failure
`message` row are cut at 120 UTF-16 code units and marked `…<truncated>`. Structural fields are unchanged. **Console
output changes:** a log reader or test that matched a user id or a long message in the default narration sees the
redacted form instead. `ConsoleDevToolsOptions` gains an optional `disclosure` (`'redacted' | 'verbose'`), absent
meaning redacted, and both presets set `'redacted'`; `'verbose'` restores the previous output. `formatDeny` and
`formatRenderFailure` take an optional second `disclosure` argument, defaulting to `'redacted'`. New exports:
`ConsoleDisclosure` (type) and `ConsoleRedaction` (the marker, the ceiling and the two rules). Additive in signature and
pre-1.0, so it rides the untagged 0.12.0 draft. Pinned by the telemetry package's `consoleDevToolsSink` tests, whose
expected strings were computed by running the reference rules.

#### Unreleased — render-failure records carry the host's prompt and user id (Phase 2931; additive: `@fuaran-ui/renderer` 0.30.1)

`<FuaranRenderer>` gains an optional `sessionContext` prop (`Readonly<Record<string, string>>`), carried on
`RenderContext.sessionContext` the way `telemetrySink` is. It is the host's opaque correlation map, read under the
reference host's two keys only: its `"promptId"` and `"userId"` values are stamped onto `promptId` and `userId` of every
render-failure record, on every route (the per-node guard, an `ErrorBoundary` node, a registered `Custom` renderer that
throws), as the reference host's `emitRenderFailureWithContext` stamps `Map.tryFind` of its `SessionContext`. A key
that is absent, an empty map, or no prop leaves that field off the record, so a host that passes nothing gets exactly
the records it got before; other keys are ignored, and nothing of the map reaches the page. The default console sink
redacts the user id (Phase 2932). Additive, one optional prop, so it rides the untagged 0.30.1 renderer draft. Pinned
by `test/renderFailureTelemetry.test.tsx`.

#### Unreleased — a binding failure's `ErrorPayload` carries the reference host's correlation id (Phase 2929; behaviour change: rendered output)

When a bound slot errors and the tree supplies `onError`, the payload the slot receives carries a `correlationId`
derived as the F# reference host derives it, with `Ids.deterministicCorrelationId` (FNV-1a 32-bit, eight lower-case hex
digits): over the node id for `Metric`, `Progress`, `LabelValueRow`, a bound `Grid`, `Chart` and `Map`, and over
`<nodeId>|custom-hash` for a `Custom` node refused on its content hash. The three module counters that minted `d<n>`,
`v<n>` and `c<n>` are gone, so the same tree rendered twice now carries the same ids, and an `onError` subtree that
shows the id renders the server's bytes. It is rendered output, not API: `ErrorPayload` is unchanged and no exported
signature moved (`renderDisplay`, internal to the render modules and not exported from the package root, takes the node
id as its second argument). A consumer that parsed the counter form reads an opaque eight-digit id instead. Pinned by
`test/errorPayloadCorrelation.test.tsx`, whose expected values were taken by running the reference function. Rides the
untagged 0.30.1 renderer draft.

#### Unreleased — the standalone bundle's `mount` takes a telemetry sink and a session context (Phase 2930; additive: `@fuaran-ui/renderer` 0.30.1)

The standalone bundle's `MountOptions` (`src/standalone.tsx`, the `FuaranRenderer.mount` global the embedded .NET
asset exposes) gains two optional fields, `telemetrySink` (`FuaranTelemetrySink`) and `sessionContext`
(`Readonly<Record<string, string>>`). Each is passed through to `<FuaranRenderer>` exactly as `egressPolicy` is: present,
it becomes the renderer's prop of the same name (Phase 2920's render-failure records, Phase 2931's `promptId` /
`userId` stamp); absent, the prop is not set and the mount renders and records exactly as before. A sink is a
page-side object, so the page that calls `mount` supplies it; the mount keeps the references it was given. Additive,
two optional fields, so it rides the untagged 0.30.1 renderer draft. Pinned by `test/standalone.test.tsx`: a mounted
wire tree whose node fails records once through the sink with the session's ids, and a mount without a sink records
nowhere and shows the same page.

#### Unreleased — the per-component class keeps case and `_` (Phase 2917; breaking: rendered output)

`sanitiseClassFragment`, the one copy that builds the `fuaran-custom-<module>-<component>` class on the node wrapper's
kind class and on every `Custom` plan (the placeholder, the wrapper and the refusal), follows the reference host's rule
(`WIRE_FORMAT.md` §25.7): every UTF-16 unit outside `[a-zA-Z0-9_-]` becomes `-`, one for one. It lowercased and
collapsed each run to one `-` before, so `Deal_flow` / `Quality Ring/v2` gave `fuaran-custom-deal-flow-quality-ring-v2`
where the reference gives `fuaran-custom-Deal_flow-Quality-Ring-v2`, and a page the reference server rendered
disagreed with this client on that node. **Breaking for a stylesheet or a query keyed to the lowered class of an id
carrying upper case, `_` or a run of other characters**; ids of lower-case letters, digits and single `-` are
unchanged. Pinned by `test/customMarkupParity.test.tsx`, which reads the corpus's `custom-placeholder/` vectors, and by
two re-recorded corpus snapshots (`custom-bounded-1`, `custom-bounded-advisory`). Rides the untagged 0.30.1 draft.

### `@fuaran-ui/renderer-server`

The **`renderToHtml` body-fragment output is stable**, subject to the same class-name + ARIA forward-coupling rule as `@fuaran-ui/renderer` – the server renderer is a pure-string twin of the F# `Fuaran.UI.Renderer.Server` that emits the same `fuaran-*` class vocabulary the React client renderer does, with no React and no DOM. This covers:

- The `renderToHtml(tree, { sources, egressPolicy })` entry point + its body-fragment contract (the host owns the document shell + the `<link>` to the packaged `@fuaran-ui/renderer/css`).
- The emitted **class-name + `data-fuaran-node-id` vocabulary**, parity-locked two ways (`test/parity.test.tsx`): the class set + node-id set equal the React client renderer's `renderToStaticMarkup` output for every corpus fixture, and every class is in the F# reference renderer's vocabulary. A drift in either direction is a build failure. This is what makes a server-rendered fragment safe to hand to the client renderer's `hydrate` entry points.
- The **server semantics**: interactivity renders inert (no event handlers); `Link` is a real sanitised `<a href>`; `Static` bindings resolve and the rest fall back; `Map` renders a deterministic placeholder; a lowerable `Chart` and — from `0.19.0` — a resolved `Sparkline` render real first-party inline SVG through the shared `@fuaran-ui/charts` lowering, byte-identical to the client's; `Custom` renders the reference host's identity-only placeholder (`fuaran-kind-custom-placeholder`, its per-component class from the sanitised ids), or the §25.4 card-derived degradation when the host holds a card.
- The **markdown body**, from `0.10.0`: `DisplayKind.Markdown` renders through the same deterministic renderer the client uses (re-exported here as `toHtml` / `toHtmlWithEgress`), so the emitted bytes are governed by the shared markdown corpus and are byte-identical to the client's for the same source. `test/markdownCorpus.test.tsx` locks both halves — the corpus leg and an end-to-end `renderToHtml` vs `<FuaranRenderer>` comparison over every corpus source.

`@fuaran-ui/schema` + `@fuaran-ui/renderer` are peer dependencies (the latter for its React-free `/sanitize` and `/markdown` subpaths + the packaged reference CSS); `react` / `react-dom` are **not** runtime dependencies, and as of `0.10.0` the package declares **no runtime dependencies at all**. The HTML-escaping floor (`escapeText` / `escapeAttr`) and the binding / class-name helpers are re-exported for hosts.

#### Unreleased — the per-component class keeps case and `_` (Phase 2917; breaking: rendered output)

The server twin of the `@fuaran-ui/renderer` note above: this package's own `sanitiseClassFragment` copy, shared by
the kind class and the `Custom` placeholder, follows the reference rule (`WIRE_FORMAT.md` §25.7), so the placeholder
and the node wrapper's class are the reference host's for every id. Breaking for a stylesheet keyed to the lowered
class of an id carrying upper case, `_` or a run. Pinned by `test/customMarkupParity.test.ts`, which certifies every
vector of the corpus's `custom-placeholder/` family. Rides the untagged 0.27.1 draft.

#### Unreleased — the `Custom` placeholder's per-component class is sanitised (Phase 2916; breaking: rendered output)

The placeholder builds `fuaran-custom-<module>-<component>` from the ids sanitised as the node wrapper's kind class is,
where it used the raw ids; `data-fuaran-custom-module`, `data-fuaran-custom-component` and the text keep the raw ids.
The React client's placeholder does the same, so the two tiers here agree. Pinned by `test/customMarkupParity.test.ts`.
Rides the untagged 0.27.1 draft.

#### Unreleased — a `Custom` node emits the reference host's placeholder (Phase 2898; breaking: rendered output)

The server twin of the `@fuaran-ui/renderer` note above: every `Custom` node (this tier has no registry seam) emits
the reference host's identity-only placeholder, byte for byte the React client's unregistered placeholder, and the
§25.4 carded degradation keeps those identity attributes before `data-fuaran-custom-card`, as the reference server
does. The uncarded placeholder no longer carries a `fuaran-custom-label` / `fuaran-custom-props` child. Pinned by
`test/customMarkupParity.test.ts`. Rides the untagged 0.27.1 draft.

#### `0.27.0` — a bound grid is the reference server renderer's table (breaking: rendered output)

A `DataGrid` whose rows come from a binding renders byte-identically to the reference server renderer for the same document and data (Phase 2803; `test/boundGridParity.test.ts` holds it to reference outputs the reference host produces). What moves:

- **A sortable grid's headers carry the client's affordance** (`data-sortable=""`, `tabindex="0"`, and `aria-sort` on the column the effective sort orders by), as the client draws them before hydration.
- **The pager's steps are disabled only where they cannot move**, spelled `disabled="true"`: Previous on the first page, Next on the last.
- **Past 1000 presented rows** the first 1000 are drawn, with `aria-rowcount` / `aria-rowindex` and a pager status reading `Rows 1–1000 of N`; a declared page at or under the limit is never cut.
- **A source that does not resolve** (a host query with no rows supplied, a State key with no default, a failed evaluation) is the `fuaran-grid-ssr-placeholder` naming why, where it was an empty table; an `onEmpty` slot is drawn for a source that resolved to no rows, never for one that did not resolve.
- **Editing and reordering switch on at hydration**: an editable cell (an `Editable` column included) is its formatted display text rather than an inert input, and no reorder column is drawn.
- **A grid's text escapes `"` and `'`** (`&quot;` / `&apos;`) as the reference does; the markup means the same.

#### Rides `0.27.0` — a lowered chart offers its data table (breaking: rendered output)

The server renderer draws the same disclosure the client does (Phase 2804; see `@fuaran-ui/renderer` `0.30.0`), byte for byte the reference server renderer's for the same document (`test/chartTableParity.test.tsx` holds it to reference outputs the reference host produces, in `test/fixtures/chart-table/`). It needs no script. **`renderToHtml(tree, { chartTable: 'Off' })`** renders every chart byte for byte as before, pinned against this renderer's own pre-phase output; the default is `'Offer'`. The table's text escapes `"` and `'` as the grid's does.

#### `0.10.0` — markdown output change (breaking for documents `marked` rendered differently)

Before `0.10.0` this package parsed markdown with npm `marked` and sanitised the result — a second markdown implementation inside a renderer whose whole contract is being a fidelity twin of the client. Measured over the shared corpus, the two disagreed on **27 of its 57 fixtures**. A consumer whose markdown bodies stay within the corpus's permissive, HTML-free, table-free, task-list-free subset sees no change; anything else moves, and these are the classes:

- **Void-element spelling.** `<img …>` / `<br>` / `<hr>` are emitted `<img … />` / `<br />` / `<hr />`; a hard break also gains its trailing newline. Cosmetic in a browser, not cosmetic to a byte comparison or an XML-consuming pipeline.
- **Raw inline HTML is escaped, not passed through.** `marked` emitted `<div>x</div>` verbatim; it is now `<p>&lt;div&gt;x&lt;/div&gt;</p>`. The largest behavioural change, and a narrowing of what a markdown body can inject.
- **Entity decoding.** `&copy;` / `&#42;` decode to `©` / `*` rather than surviving as entity text.
- **The `fuaran-*` class vocabulary.** GFM tables emit `fuaran-table` / `fuaran-table-header` / `fuaran-table-row` / `fuaran-table-cell` (and lose `marked`'s pretty-printing whitespace); task-list items emit `fuaran-task-item` / `fuaran-task-checkbox`. Consumer CSS keyed off the bare `<table>` shape needs the class selectors.
- **The scheme floor emits a clean sentinel.** A refused `javascript:` URL rendered as `about:blank` rather than as the malformed residue the old parse-then-sanitise order left behind (`about:blankalert(1)`).
- **Destination policy exists at all.** `marked` had no notion of one, so under a deny or declared policy every refused destination rendered live. Refusals now render `about:blank#fuaran-egress-refused` with a `data-fuaran-egress-refused` marker naming the class and host — never the path or the query. Which policy the render call site passes is unchanged in `0.10.0` (it is still the permissive one); what changed is that the server can express a refusal at all, and that the exported surface can be handed a policy. _(That last sentence is what `0.11.0` supersedes — see below.)_

#### `0.11.0` — the destination policy becomes AMBIENT here too (breaking: rendered output)

The server twin of the `@fuaran-ui/renderer` `0.11.0` note above; read it for the full account of what changes and why. Everything there applies here, with the same defaults, the same class assignments and the same refusal shape — which is the point, since a server fragment that refused differently from the client would not hydrate into it.

Two things are specific to this tier:

- **`RenderToHtmlOptions` gains an optional `egressPolicy`**, so this package's own break is **behavioural only** — there is no `RenderContext` to construct here, and `renderToHtml(tree)` keeps compiling. What it emits for a tree naming an undeclared destination changes.
- **The default matters more here than on the client**, and that is not rhetoric: a refused `<img src>` in a server-rendered document is fetched by the browser _before any script runs_, so there is no client-side gate downstream of this one. `0.10.0` closed the gap where the server had no policy notion at all; `0.11.0` closes the one where it had a policy notion its own render path never used.

`test/egressAmbient.test.ts` is this tier's corpus for it, and `test/markdownCorpus.test.tsx` Leg 2 now compares the two tiers under the policy each fixture names — plus one case under **no** policy on either side, which is the only assertion that would catch the two tiers defaulting differently.

#### `0.19.0` — the same sparkline lowering here (breaking: rendered output)

The server twin of the `@fuaran-ui/renderer` `0.20.0` note above; read it for the full account. Everything there applies here, with the same markup, the same class vocabulary and the same empty-series fallback — which is the point, since a server fragment whose sparkline markup differed from the client's would not hydrate into it.

One thing is specific to this tier, and it is the reason the change is worth its cost: **this tier and the client tier each carried a hand-written copy of one scaling algorithm**, in one repository, next door to a `Drawing` arm that had shared its builder since Phase 525. They agreed — but only because nobody had yet changed one of them. Both call `tryLowerSparkline` now, so the two-tier parity lock (`test/parity.test.tsx`) is checking a property that holds by construction rather than by coincidence.

#### Unreleased — a binding failure's `ErrorPayload` carries the client's correlation id (behaviour change: rendered output)

The server twin of the `@fuaran-ui/renderer` Phase 2929 note above. When a bound slot errors and the tree supplies
`onError`, the payload the slot receives carries a `correlationId` derived through the client renderer's own
`deterministicCorrelationId` (the reference host's `Ids.deterministicCorrelationId`: FNV-1a 32-bit, eight lower-case
hex digits) over the node id, for `Metric`, `Progress`, `LabelValueRow`, a bound `Grid`, `Chart` and `Map`, the seed
the reference server renderer's `stateSlot` uses. The process-wide counter that minted `s<n>` is gone, so the same tree
rendered twice carries the same ids, and an `onError` subtree that shows the id renders the same bytes on both tiers.
It is rendered output, not API: `ErrorPayload`, `renderToHtml` and its options are unchanged. A consumer that parsed the
counter form reads an opaque eight-digit id instead. `@fuaran-ui/renderer` gains one root export,
`deterministicCorrelationId`, so the two tiers share one definition rather than two copies (additive; rides the
untagged 0.30.1 renderer draft). Pinned by `test/errorPayloadCorrelation.test.tsx`, which compares each id with the
client's for the same tree and with the values the client's own test took from the reference function. Rides the
untagged 0.27.1 draft.

### `@fuaran-ui/op-stream`

The **`OpRecord` wire shape and the hash-chain semantics are stable**, governed by the wire-format forward-coupling rule (below). This covers:

- The `OpRecord<TMsg>`, `OpResultEnvelope`, and `Checkpoint<TMsg>` shapes ([`packages/op-stream/src/types.ts`](packages/op-stream/src/types.ts)) – the TypeScript port of the F# `Fuaran.UI.OpStream.Abstractions` record contract.
- The **hash-chain algorithm** (`computeHash`, `sha256Hex`, `verifyChain`, `genesisPreviousHash` – [`packages/op-stream/src/hashChain.ts`](packages/op-stream/src/hashChain.ts)): `hash[n] = SHA-256(previousHash ++ encodeOp(op) ++ String(sequence) ++ String(timestampUnixSeconds))`, with `genesisPreviousHash` = sixty-four `0` characters. The stability contract is **bit-equality with the F# `HashChain.computeHash`** over the same op sequence (verified by `test/parity.test.ts` against the corpus op fixtures), not merely API non-breakage – changing the payload formula, the genesis constant, or the digest is a wire-level breaking change.
- The `IOpStreamSink<TMsg>` / `IOpStreamCheckpointSink<TMsg>` interfaces and the `VerificationError` / `ReplayError` discriminated unions.

The **in-memory sink** (`InMemorySink`, `createInMemorySink`) is **stable on ship** – the contract is the interface, and the Map-backed implementation has no external surface beyond it. The `applyAndPersist` / `replayStream` / `PersistContext` wrappers track the `@fuaran-ui/ops` apply engine's alpha status (they fold ops through it), so their shapes stay alpha until the apply engine promotes; the persistence + hash-chain semantics they implement are stable. The F# `Fuaran.UI.OpStream.Sqlite` SQL-backed sink is intentionally not ported (an IndexedDB-backed sink is a candidate follow-up); a future persistent TS sink would be an additive package, not a break here.

### `@fuaran-ui/layout-observer`

The **`LayoutFlag` DU shape and the flag JSON encode are stable**, governed by the wire-format forward-coupling rule (below) – the flag set is a load-bearing AI/dev-tooling input shared with the F# tier. This covers:

- The `LayoutFlag` tagged union and its discriminant strings (`OverflowHorizontal`, `OverflowVertical`, `ZeroDimension`, `SqueezedToMin`, `ChildClippedByAncestor`, `AspectRatioWildlyOff` – [`packages/layout-observer/src/flags.ts`](packages/layout-observer/src/flags.ts)), matching the F# `LayoutFlag` cases. **Additive-only**: a new flag case is a minor bump; redefining an existing case is a wire-level breaking change.
- The `encodeFlag` / `encodeObservation` JSON output – **byte-identical to F# `LayoutFlag.encode` / `LayoutObservation.encode`** for the same value (the `{"kind":…}` tagged-object form + 2-decimal invariant floats). The stability contract is byte-equality, not merely API non-breakage.
- The `LayoutObservation` shape and the `ILayoutObserver` interface (`observe` / `observeTree` / `subscribe` / `register` / `unregister`).

The **observers** (`BrowserLayoutObserver`, `InMemoryLayoutObserver`) and the `useFuaranLayoutObserver` React hook are **stable in interface but alpha in detection algorithm** – the per-flag geometric thresholds (the 0.5px collapse floor, the default 3× aspect threshold, the debounce policy) may be tuned in a minor release as browsers' `ResizeObserver` / computed-geometry behaviour is observed in the wild. `react` is an optional peer dependency (only the hook needs it); the observer + flag core are React-free.

### `@fuaran-ui/style-observer`

The **`StyleFlag` DU shape, the `Rgba` / `StyleObservation` shapes, and their JSON encode are stable**, governed by the wire-format forward-coupling rule (below) – the flag set is a load-bearing AI/dev-tooling input shared with the F# tier. This covers:

- The `StyleFlag` tagged union and its discriminant strings (`ContrastBelowAA`, `InvisibleText`, `AccentIndistinct`, `TokenResolutionFailed`, `OffPaletteColour`, `UsageBudgetExceeded`, `ContrastBelowDeclaredFloor` – [`packages/style-observer/src/flags.ts`](packages/style-observer/src/flags.ts)), matching the F# `StyleFlag` cases. **Additive-only**: a new flag case is a minor bump; redefining an existing case is a wire-level breaking change.
- The `encodeStyleFlag` / `encodeStyleObservation` / `encodeRgba` JSON output – **byte-identical to F# `StyleFlag.encode` / `StyleObservation.encode` / `Rgba.encode`** for the same value (the `{"kind":…}` tagged-object form + 2-decimal invariant floats; `emittedTone` is `null` when absent). The stability contract is byte-equality, not merely API non-breakage.
- The `Rgba` / `FontRole` / `StyleObservation` shapes and the `IStyleObserver` interface (`observe` / `observeTree` / `subscribe` / `register` / `unregister`).

The observer derives the **manifest-free** flag tier (`ContrastBelowAA` / `InvisibleText` / `AccentIndistinct`) from resolved colours + WCAG contrast unconditionally, and the four **manifest-aware** flags (`TokenResolutionFailed` / `OffPaletteColour` / `UsageBudgetExceeded` / `ContrastBelowDeclaredFloor`) when an observer is constructed with a `@fuaran-ui/theme-manifest` (graceful degradation – without a manifest only the manifest-free tier fires). `perNodeFlags` + `verifyUsageBudgets` are exported for direct use (the latter joins with `@fuaran-ui/layout-observer` areas for the tree-level 60-30-10 check).

The **observers** (`BrowserStyleObserver`, `InMemoryStyleObserver`) and the `useFuaranStyleObserver` React hook are **stable in interface but alpha in detection algorithm** – the WCAG thresholds are tunable via `StyleObserverOptions`, so the per-flag derivation may evolve in a minor release. `react` is an optional peer dependency (only the hook needs it); the observer + flag core are React-free.

### `@fuaran-ui/theme-manifest`

The **contract shapes are stable**, governed by the same forward-coupling discipline as the rest of the tier. This covers:

- The `ThemeManifest`, `ManifestMeta`, `ManifestToken`, `ManifestRole`, `RoleBinding`, `Invariant`, `InvariantKind`, `MotionBudget` shapes ([`packages/theme-manifest/src/manifest.ts`](packages/theme-manifest/src/manifest.ts)), matching the F# `Fuaran.UI.ThemeManifest` contract.
- The `decodeManifest` / `manifestFromJson` behaviour – the DTCG group-tree walk + the Fuaran wrapper shape, the role / invariant parse, and the `$extensions.fuaran.role` mining. A vanilla DTCG file decodes to tokens with empty roles/invariants.
- The `invariant` vocabulary is **additive-only**: a new `InvariantKind` is a minor bump; redefining one breaks every manifest authored against it.
- The `encodeManifest` bytes – the canonical-JSON emission and its omit-at-default rules, held to the cross-host byte oracle (below).

The projectors (`projectFromFuaranToneVars` / `projectFromCssCustomProperties` / `projectFromDtcg` / `merge`) are **stable in behaviour**; their exact role-inference heuristics may be tuned in a minor release. The F# `ThemeBridge` (typed-`Theme` projector) is not yet ported (follow-up). `@fuaran-ui/schema` and `@fuaran-ui/ops` are the peer dependencies.

### `@fuaran-ui/ai-tools`

The introspection surface stays **alpha** – the F# `Fuaran.UI.AiTools` tier is shaped around an orchestrator's specific needs, and the TS port may grow as adopters surface different ones. Two sub-surfaces are nonetheless pinned to the F# tier, because a cross-implementation eval suite scores against them:

- `kindName` output – the wire-discriminator string per node, matching F# `Introspect.kindName` (including the Layout grid → `GridLayout` / Visualisation grid → `Grid` distinction).
- The binding-slot **expression forms** (`bindingExpression` – `$static` / `$queries.<name>` / `$filters.<name>` / `$selection.<nodeId>` / `$state.<key>` / `$computed` / `$i18n.<key>` / `$local` / `$format`) and the per-kind binding-slot table (`extractBindingSlots`), matching F# `BindingProbe.identify` + `extractBindings`.

The envelope shapes (`NodeIntrospection`, `TreeIntrospection`) and the `getNodeState` / `findNodes` / `inspectTree` / `FuaranIntrospectionProvider` surface may grow additively (e.g. a future `props` block or live binding-value resolution). `@fuaran-ui/schema` is a peer dependency; `react` is an optional peer (only the context provider + hook need it).

### `@fuaran-ui/ai-tools` 0.13.0 — a binding slot names the reactive inputs it reads (fuaran#1674)

**Released in `v0.27.0`** — 0.12.0 was the published version; this advanced it, and the tag has
since published 0.13.0.

`BindingSlotInfo` gains `dependsOn: readonly string[]` — the named reactive inputs the slot reads, as
`filter:<name>` / `state:<key>` / `query:<name>` / `selection:<nodeId>`. `slotDependencies` is exported
beside `bindingExpression` for a caller holding a binding rather than a slot.

**Why it is a field rather than something a caller derives.** Phases 421 and 424 left this as a
deferred leg on BOTH hosts: the edges were all derivable and neither surface offered them, so a
caller wanting the dependency graph had to decode the whole node and re-implement the walk — in
JavaScript, against a vocabulary that moves. The filter→consumer edge is the one an agent needs
before it can predict what changing a chip will redraw, and a transform's `params` carry it where
nothing short of the walk finds it: the filter name is inside `params`, not in the slot's own binding
case.

**What it costs a consumer.** Additive for a READER. A consumer that CONSTRUCTS a `BindingSlotInfo`
literal — a test double, a mock provider — must add the field; TypeScript's structural typing makes
that a compile error rather than a silent omission, which is the intent. Nothing about `slot`,
`expression` or `source` moved.

**A `Computed` binding reports NOTHING, and that is the posture rather than a gap.** Its closure is
handed the whole state bag, so which keys it reads is unknowable statically; inventing an edge would
be worse than omitting one. `Now` participates in no reactive edge either. The F# side takes the same
position because both project the same walk, and a test on each side pins it.

Certified by `packages/ai-tools/test/introspection.test.ts` (the four cases above) and mirrored by the
F# `Fuaran.UI.Tests/DebugGlobalTests.fs`.

### `@fuaran-ui/renderer` 0.24.0, `@fuaran-ui/renderer-server` 0.22.0 — the pointer cursor moves onto a declared row action (fuaran#1701)

**Released in `v0.27.0`, and NO VERSION MOVED.** Both packages already stood on the then-untagged
0.24.0 / 0.22.0 draft Phase 1696 cut (0.23.0 / 0.21.0 were what npm served), and this is the same
class of change that draft already carries: a behaviour change on rendered output, additive to the emitted class set and
moving no exported signature. So it rides the draft rather than advancing it. `@fuaran-ui/schema` is
untouched — the new obligation is a KIND row, which the manifest reader has carried since long before
`traits`.

Both renderers now emit **`fuaran-grid-row-interactive`** beside `fuaran-grid-row`, on exactly the
rows of a grid that declares `onRowClick`, and the bundled reference stylesheet's `cursor: pointer`
moves onto that class — out of the `.fuaran-grid-row:hover, .fuaran-table-row:hover` rule that had
claimed it for every row in every table. A grid declaring no row action, a `staticRows` grid and a
markdown table now render with the ordinary arrow. The hover BACKGROUND is unchanged on all of them:
it says "this is the row under your pointer", which is true of a row you cannot click; only the
promise of a click moved.

**What it costs a consumer.** Two things, and the second is the one to look for. A consumer that
byte-compares rendered output for a grid declaring `onRowClick` sees one added class per row. And a
consumer that shipped its own rule to UNDO the old pointer — scoping `cursor: auto` onto
`.fuaran-table-row:hover`, which at least one site in this project did — now suppresses the pointer
on interactive rows too, and should drop that rule when it takes this version.

**Both tiers moved in the same change-set, deliberately.** The served DOM and the hydrated one must
carry the same classes; marking on one side alone is a hydration mismatch. The server-side parity
lock (`packages/renderer-server/test/parity.test.tsx`, Lock A) compares the two tiers' `fuaran-*`
class sets and is what holds them together.

**Certified by** `packages/renderer/test/interactiveRowClass.test.tsx` (the client tier, both
directions plus the static-rows leg) and the new `DataGrid/interactive-row-only-with-action` checker
in `packages/renderer-server/test/renderObligations.test.ts`, enumerated from the corpus roster's own
declaration (`WIRE_FORMAT.md` §3.6.24 + §13).

### `@fuaran-ui/renderer` 0.24.0, `@fuaran-ui/renderer-server` 0.22.0, `@fuaran-ui/schema` 0.23.0 — the declared text direction is EMITTED (fuaran#1696)

**Released in `v0.27.0`** — 0.23.0 / 0.21.0 / 0.22.0 were the published versions on npm; this
advanced all three, and the tag has since published them.

Both renderers now emit `dir="ltr"` / `dir="rtl"` on a node whose `style.direction` declares one. They
have emitted the isolating `fuaran-dir-*` class since 0.x's Phase 1472 adoption, and that is half the
contract: the class carries `unicode-bidi: isolate`, the attribute states which way the run reads.
Without the attribute an RTL document rendered left-to-right on a tier reporting full CODEC
conformance for the member — the slot decoded, round-tripped and survived every conformance family,
and changed no markup at all.

**Why it took a corpus change to find.** `WIRE_FORMAT.md` §3.1's five numbered render obligations were
normative prose, and prose is not something a gate reaches. The corpus roster now declares them as the
first entry of its new `traits` array (§13) — the subject population for a member that rides the node
ENVELOPE rather than any one kind — so this tier's obligation suite enumerates them from the artefact
and reports any it does not assert. Five checkers land with the emission, in
`packages/renderer-server/test/renderObligations.test.ts`.

**What it costs a consumer.** A consumer that byte-compares rendered output against a stored
expectation for a document declaring `style.direction` sees one added attribute per declaring node;
this repo's own client-renderer corpus snapshots moved on exactly two fixtures, and nothing a document
without a declared direction produces changed at all. Both tiers moved in the same change-set, so a
hydration handoff still finds the DOM it expects.

**`@fuaran-ui/ops` 0.27.0 carries NO code change**, and is here for the one thing a published version
cannot do: correct its own peer range. `ops@0.26.0` is on the registry declaring `@fuaran-ui/schema`
`^0.22.0`, so a publish that ships schema 0.23.0 while SKIPPING ops (already published) would put a
consumer installing both into a peer conflict. The range regenerates from `workspace:^` only on a
republish, which needs a new version. Phase 1695's `check-peer-ranges.mjs` names exactly this, and
the fourteen rows it still reports on this tree all predate Phase 1696 — the one row this phase
would otherwise have added is the one 0.27.0 removes.

**`@fuaran-ui/schema` 0.23.0** is the reader half: `RenderFidelityManifest` gains `traits`, with
`TraitRow` / `TraitObligation` / `TraitScope`, and `allObligations` now spans both subject populations
— the kind rows first, then the trait rows. A consumer that CONSTRUCTS a manifest literal must add
`traits`; a consumer that reads one gains the array. `allObligations`'s element type widens to
`RenderObligation | TraitObligation`, which a caller reading `.id` / `.statement` / `.section` does not
notice.

### Rides `@fuaran-ui/renderer` 0.24.0 and `@fuaran-ui/renderer-server` 0.22.0 — a host-fed float sequence is read element-wise against a CLOSED accept set (fuaran#1704)

**Released in `v0.27.0`, and it rode the standing draft rather than advancing it.** Both slots were
ahead of the newest tag when this was written (`v0.26.0` was then the repo's newest, and the entry
above records 0.23.0 / 0.21.0 as the published pair), and this is a rendered-output change of the
same class that draft already carried.

Both renderers read a `Sparkline` source through `floatSeries` rather than `asArray<number>`. Where
`asArray` handed the elements on with a TYPE ASSERTION — so a host store carrying `["3.5"]` reached
the geometry as a string and JavaScript's own arithmetic coercion decided what it meant — the reading
is now element-wise against `WIRE_FORMAT.md` §24.7's accept set: a number, or one of the three quoted
sentinels `"NaN"` / `"Infinity"` / `"-Infinity"`, and anything else NaN.

**What it costs a consumer.** Only a host whose STORE feeds a float sequence containing a
non-numeric element sees any change, and no document can carry that case: a float-sequence slot types
its elements at decode, so `[1,"3.5",3]` is a `WRONG_TYPE` and is refused. A store that fed `"3.5"`
drew a point at 3.5 and now draws the sentinel; a store that fed a genuine number is unchanged in
every respect. Both tiers move in the same change-set, so a hydration handoff still finds the DOM it
expects.

**Why it is a narrowing rather than a bug fix.** The coerced set was JavaScript's, not the format's:
it also took `"0x10"` and the empty string, so one store drew different pictures on two conformant
hosts — and it contradicted this repo's own decoder, which refuses exactly those spellings at the
same slot. §24.7 is the sentence that settles which set is right, and the corpus's Sparkline row now
carries the two checkable claims (`float-seq-reads-element-wise`,
`float-seq-accept-set-closed`) that hold every adopting host to it.

`floatSeries` is exported from `@fuaran-ui/renderer-server`'s index beside `asArray`, which is
additive. The client tier's copy is module-internal, so its public surface is unchanged.

### Rides `@fuaran-ui/renderer` 0.29.0 and `@fuaran-ui/renderer-server` 0.26.0 — a bound field's unit and label at the read sites (fuaran#2209)

**Additive.** Both drafts are untagged and above `v0.31.0`, so the change rides them. No wire change: the rendering
obligation is `WIRE_FORMAT.md` §3.6.27, over the schema-entry members §3.6.26 admitted.

- **Rendering.** Where a slot reads a value from a `Transform` field that states a `label` or a `unit`: an empty
  `DataGrid` header takes the field's column title (`Payload mass (kg)`); an absent chart `xTitle` / `yTitle` takes the
  x / first y field's column title; a resolved `Metric` value is followed by the unit (formats `None`, `Number`,
  `SignificantDigits` only) and an empty caption takes the field's display name; an accessibility `label` read from a
  `Transform` is followed by the unit. A tree's own text always wins, and a document whose fields state no metadata
  renders byte-for-byte as before. Both tiers, parity-locked with the reference renderer.
- **New exports (`@fuaran-ui/renderer`).** `resolveScalarWithFieldWith`, `resolveRowsWithFields`, `ScalarWithField`,
  `fieldUnitText`, `fieldDisplayName`, `fieldColumnTitle`, `withColumnHeaders`, `withAxisTitles`, `valueUnit`,
  `withUnit`, `fieldCaption`, and `dataFieldOf` (moved into the bindings module; still exported from where it was).
  `chartLowerSpecOf` takes an optional second argument, the chart's resolved schema; omitted, it lowers as before.
- **Certified by** `packages/renderer/test/fieldMetadata.test.tsx` and `packages/renderer-server/test/fieldMetadata.test.ts`
  over the `fm-*` cases of §3.6.27's parity table (`packages/renderer/test/fieldMetadataFixtures.json`).

### Rides `@fuaran-ui/charts` 0.15.0 — a chart whose series are read from its rows (fuaran#2568)

**Additive.** The draft is untagged and above `v0.31.0` (which published 0.14.5), so the change rides it. No wire
change: `yFields` was always a list and an empty one always decoded; the lowering rule is `WIRE_FORMAT.md` §3.6.29.

- **Lowering.** `lower` / `lowerNode` given an EMPTY `yFields` plot one series per numeric column of the rows other than
  `xField` (a number or a decimal cell, no row carrying a string, boolean or date there), Ordinal-ordered and named by
  column, and lower exactly as the chart naming those columns would. More than 32 such columns is the refusal drawing
  (the canvas, no shapes, the count and the limit as the description), never a truncation. A non-empty `yFields` lowers
  to the bytes it lowered to before.
- **No export moves.** The derivation is module-internal; the package entry's export list is unchanged.
- **Certified by** `packages/charts/test/chart-lowering.test.ts` over the `chart-lowering/derived-series/` goldens the F#
  reference emits, byte for byte, the refusal included.

### Rides `@fuaran-ui/schema` 0.29.0, `@fuaran-ui/ops` 0.34.0, `@fuaran-ui/renderer` 0.29.2 and `@fuaran-ui/renderer-server` 0.26.2 — a plain `Text` node (fuaran#2536)

**Additive.** `WIRE_FORMAT.md` §3.6.38: a new node kind, `{"$type":"Text","text":<TextSource>}`, running text with no
parse. `DisplayKind` gains the `Text` member and `TextSpec`, so a consumer's exhaustive `switch` over `DisplayKind`
gains a case to handle. The tag also names the `Text` form field, and §11.4 now reads each tag in the family its
position names: a node position decodes the node kind, a `Form`'s `fields[]` the form field.

- **Ops.** The codec reads and writes the kind through the field table. A `Text` node with no `text` is
  `MISSING_FIELD` at `…kind.text`, and its message says a text input belongs in a `Form`'s `fields[]`. `UpdateProp`
  reaches its `Text` field, as on `Markdown`.
- **Renderers.** The client and the string server draw the resolved words, escaped, in one `<span>` inside the node
  wrapper, which carries `fuaran-kind-text`. No character is read as markup.

### Rides the same drafts — a table cell cites its figure (fuaran#2592)

**Additive.** `WIRE_FORMAT.md` §3.6.33: `DataGrid.staticRows` gains the optional `citations`, omitted when empty.
`StaticRows.citations` is a required property the decoder restores, so a hand-written spec literal gains `citations: []`;
both renderers read it as optional, so a hand-written spec without it renders as a table citing nothing.

- **Ops.** The decoder reads each coordinate against the rows, and refuses an empty array, a negative or out-of-range
  row or column, and two entries for one cell. A missing member is `MISSING_FIELD`.
- **Renderers.** The client and the string server stamp `data-fact` on a cited `<td>`, with a label as a
  `fuaran-cited-label` first child. A table citing nothing emits what it did.
- **UI.** `fuaran.table({ ..., citations })`.

### Rides `@fuaran-ui/schema` 0.28.0, `@fuaran-ui/ops` 0.32.0, `@fuaran-ui/renderer` 0.29.0, `@fuaran-ui/renderer-server` 0.26.0 and `@fuaran-ui/ui` 0.26.0 — a cited figure reads inside a sentence (fuaran#2591)

**Additive.** Every draft is untagged and above `v0.31.0`, so the change rides them. The wire change is
`WIRE_FORMAT.md` §3.6.32: `Markdown` gains the optional `citations`, omitted when empty. `MarkdownSpec.citations` is a
required property the decoder restores, as `MetricSpec.comparisons` is, so a hand-written spec literal gains
`citations: []`.

- **Ops.** The codec reads and writes it through the field table, and refuses an empty array, a name outside the
  grammar and a repeated name. `UpdateProp` gains the `Icon` field on `Fact`, the arm fuaran#2535 left out.
- **Renderers.** `toHtmlCited` is new; `toHtmlWithEgress` is its no-citation case. The client and the string server
  both draw `span.fuaran-cited[data-fact]` in the line of text, with a label as a visually hidden first child.
- **UI.** `fuaran.markdown(id, body, citations?)`.

### Rides `@fuaran-ui/schema` 0.28.0, `@fuaran-ui/ops` 0.32.0, `@fuaran-ui/renderer` 0.29.0 and `@fuaran-ui/renderer-server` 0.26.0 — a `Fact` carries its reference on the wire (fuaran#2535)

**Additive.** Every draft is untagged and above `v0.31.0`, so the change rides them. The wire change is
`WIRE_FORMAT.md` §3.6.31: `Fact` gains the optional `reference`.

- **Schema.** The optional `FactSpec.reference`, from the generated field table.
- **Ops.** The codec reads and writes it through the field table. `UpdateProp` gains the `Reference` field on `Fact`.
- **Renderers.** The client and the string server both stamp `data-fact` on the tile's root; no reference, no attribute.

### Rides `@fuaran-ui/schema` 0.28.0, `@fuaran-ui/ops` 0.32.0, `@fuaran-ui/renderer` 0.29.0 and `@fuaran-ui/renderer-server` 0.26.0 — a `Select` carries optional option groups (fuaran#2571)

**Additive.** Every draft is untagged and above `v0.31.0`, so the change rides them. The wire change is
`WIRE_FORMAT.md` §3.6.30: `Select` gains an omit-at-default `groups` list.

- **Schema.** `SelectOptionGroup` (`label`, `values`) and the optional `SelectSpec.groups`. The IDL declares the
  member omit-at-default; this host spells the default as absent, so every `SelectSpec` literal written before it
  still type-checks. `SelectOption` is unchanged.
- **Codec.** `groups` decodes and encodes through the spec table (omitted at `[]`); two refusals, both `WRONG_TYPE` at
  the offending `values` element: a value named more than once, and over static options a value naming no option.
- **Rendering.** Both tiers draw one `<optgroup label>` per group in list order holding the options it names in
  `source` order, then the ungrouped remainder; no groups draws the flat list exactly as before.
- **Certified by** the corpus (`nodes/select-option-groups*.json`, `reject/reject-2571-*`), the client's corpus
  snapshot and `packages/renderer-server/test/render.test.ts`.

### `@fuaran-ui/ui` 0.27.0 — the builders spell every member the wire carries for their kinds (Phase 2694)

_Unreleased: a minor ahead of the newest tag, `v0.33.0`._

**Additive**, a minor because exported option interfaces gain members. The wire already carried each member and
the codec already read and wrote it; an author could not reach it without hand-writing a spec. Every new member is
an ordinary optional (or omit-at-default), so a call that declares none encodes to the bytes it always did.

- **`fuaran.fact`** — `reference` (fuaran#2593, a cited fact) and `icon`.
- **`fuaran.select`** — `groups` (fuaran#2571; `[]` and absent are one fact and both omit the member) and
  `affordance` (`WIRE_FORMAT.md` §31.1).
- **`fuaran.button`** — `affordance`.
- **`fuaran.chart`** — `valueFormat`, `xTitle`, `yTitle`, `subtitle`, `legendPosition`, `dataLabels`, `xScale` and
  `annotations`.
- **Certified by** `packages/ui/test/builders-corpus.test.ts`: `fact-cited`, `select-option-groups`,
  `select-option-groups-remainder`, `fact-1` and five chart fixtures are built through the builders and encode
  byte-identically to the corpus, and each has a falsifier that drops the new member and must miss the bytes.
- **Release consistency.** `@fuaran-ui/mcp` 0.14.5 is a range-only patch (its `^0.26.1` excludes 0.27.0); the
  starter template's pin follows `ui` 0.27.0.

### `@fuaran-ui/ops` 0.33.1 — a decoder handed a value that is not text refuses it with a typed defect (Phase 2694)

_Unreleased: a patch ahead of the newest tag, `v0.33.0`._

**Fix**, no export or signature moves. Every decoder that takes the wire as text (`decodeNode`,
`decodeNodeWithDefects`, `decodeNodeTolerant`, `decodeOp`, `decodeOps`, `decodeEnvelope`, `decodeDagRecord`,
`decodeGridEdit`, `decodeElicitation`, `decodeElicitationOutcome`) reads it through `parse`. Handed a value that is
not a string, an already-parsed object most often, the parser's cursor threw `TypeError: s.text.substring is not a
function` from inside the decoder. `parse` now refuses it as a structural failure at offset 0, so the decoders
return `INVALID_JSON` at `$` (or their own typed refusal) and none throws. Certified by
`packages/ops/test/non-text-input.test.ts`, which also pins the Chart default wire a structural editor synthesises:
as text it decodes and re-encodes to a fixed point; as the parsed object it is refused, not thrown.

### `@fuaran-ui/ops` 0.33.2, `@fuaran-ui/conformance` 0.30.1 — the apply engine reaches a node held in a slot argument (Phase 2704)

_Unreleased: a patch ahead of the newest tag, `v0.33.1`, which published `ops` 0.33.1 and `conformance` 0.30.0, so
the change advances both rather than riding a draft._

**Fix**, no export or signature moves, and additive in behaviour: an op that did not apply now applies. `findNode`,
the apply engine's walkers (`mapNode`, `allNodeIds`, `findLayoutParent`, `isAncestor`, the §8.1 installed-duplicate
check) and the clone remap behind `duplicateOp` / `duplicateOpWith` walk every position a node holds another in
(`ChildReach.all`, the reference's keyed walk, `WIRE_FORMAT.md` §34.2): the ordered lists, the kind's arms, the two
`state` alternatives, the envelope `fallback`, and the slot trees of a `FragmentRef`'s `args` and a `Mount`'s
`inputs`, in ordinal key order with a rebuild per position. A value argument holds no node and is skipped. Before,
the walk stopped at the `state` alternatives, so an op addressed to a node held only in a slot argument or a
`fallback` stopped as `NodeNotFound` / `ParentNotFound`, and the fold reported `DeltaDoesNotApply` before judging
anything. The footprint already walked `ChildReach.all` and is unchanged.

- **`ChildReach.lookup` keeps its set** (ordered, arms, `state` alternatives): the renderers' fragment collection and
  namespacing still descend through it, as the reference's `fragmentScope` does. It no longer names the node
  lookup's surface, and its doc comment says so.
- **What a caller can now see.** An id held only in a slot argument or a `fallback` is found by `findNode`, counts
  for the §8.1 duplicate check (an op installing such an id is refused `DuplicateNodeId`), and is remapped by a
  clone.
- **Conformance statement.** The `foldFixtures` leg (`packages/ops/test/fold.test.ts`) is green on the four
  Mount-input fixtures `fold-mount-input-insert` (derives), `fold-refusal-mount-input-tone`,
  `fold-refusal-mount-input-disjoint` and `fold-refusal-mount-input-delete-modify` (each refuses with the committed
  envelope, mirrored under the swap), at corpus commit `d33b87d` (the fixtures landed at `0b2ec20`). The two edits
  to different nodes inside one Mount's inputs are refused as the reference refuses them. The `mount-*` node
  fixtures round-trip byte-identically, as before.
- **`@fuaran-ui/conformance` 0.30.1.** The bundled snapshot is re-synced to `d33b87d`: the payload bytes were
  already current, so only the `corpus/snapshot.json` sentinel moves. The merge-conformance family is not part of
  the bundled payload.

### `@fuaran-ui/ui` 0.28.0 — the builders author the DataGrid's interactive mode (Phase 2698)

_Unreleased: a minor ahead of the newest tag, `v0.33.2`, which published `ui` 0.27.0, so the change advances it
rather than riding a draft._

**Additive**, a minor because an exported option interface gains members and a builder is added. No wire byte moves:
the codec already read and wrote every member; an author could not reach most of them without hand-writing a spec.

- **`fuaran.dataGrid`** (new) — the interactive mode beside `fuaran.table`'s static one: a bound `source`, erased
  `columns` (`ColumnErased`, so a column may name its row `field`), and every declarative member the wire carries —
  `rowKeyField`, `editable`, `editStateKey`, `sortStateKey`, `defaultSort`, `pageSize`, `pageStateKey`,
  `reorderable`, `transferOutKey`, `transferInKey`, `exportable`, `keepRowsTogether`, `repeatHeader`,
  `windowStateKey`, `rowTotal` — plus the `rowKey` and `onRowClick` closure overrides. Each optional member rides the
  wire only when declared. `DataGridOptions` types the static mode's `headers`, `rows`, `citations` and
  `staticRows` as `never`, so one options value cannot describe both modes; `fuaran.table` is unchanged.
- **`fuaran.grid`** builds through `fuaran.dataGrid` after erasing its typed columns, so `GridOptions` gains the six
  members it lacked against the reference's typed grid: `rowKeyField`, `sortStateKey`, `defaultSort`, `pageSize`,
  `pageStateKey` and `editStateKey`. A call declaring none encodes to the bytes it always did.
- **Certified by** `packages/ui/test/data-grid-corpus.test.ts`: four fixtures (`grid-paged-sorted`,
  `grid-windowed-sorted`, `grid-declared-edit`, `grid-1`) are built from typed values and encode byte-identically,
  each with a falsifier; and every interactive grid in the corpus's node fixtures, nested ones included, is rebuilt
  through `fuaran.dataGrid` from its decoded members and encodes as decoded, with one falsifier per declared member.
- **Release consistency.** `@fuaran-ui/mcp` 0.14.6 is a range-only patch (its published `^0.27.0` excludes 0.28.0);
  the starter template's pin follows `ui` 0.28.0.

### `@fuaran-ui/ops` 0.33.3, `@fuaran-ui/conformance` 0.30.2 — `UpdateProp` reads a value through the decoder's own field rules (Phase 1925)

_Unreleased: a patch ahead of the newest tag, `v0.33.2`, which published `ops` 0.33.2 and `conformance` 0.30.1, so
the change advances both rather than riding a draft._

**Fix**, no export or signature moves: tighter refusals on values that were already outside the specification. The
`coerce.int` / `coerce.float` / `coerce.bool` / `coerce.string` `UpdateProp` helpers read through the decoder's
`requireInt` / `requireFloat` / `requireBool` / `requireString` (`WIRE_FORMAT.md` §3.4), so an `UpdateProp` admits
exactly what a decode admits. `coerce.int` used `Math.trunc`, so a `Heading` `Level` of `2.5` was stored as `2`; it
is now refused as a kind mismatch, and `3.0` applies as `3`. `Skeleton.Rows` takes the decoder's §21.9 bound
(`coerce.skeletonRows`): a count past `MaxSkeletonRows` is refused with `LimitExceeded` rather than stored for the
renderer to loop over.

- **Conformance statement.** The corpus `apply/updatePropApply` family runs in
  `packages/ops/test/update-prop-apply-corpus.test.ts` and is declared `covered` in the host-capability manifest.
- **`@fuaran-ui/conformance` 0.30.2.** The bundled snapshot is re-synced to the merged specification: only the
  `corpus/snapshot.json` sentinel moves (the `apply/` family is not part of the bundled payload), and the
  host-capability manifest gains the `apply/updatePropApply` row and the new `ops` version.

### `@fuaran-ui/op-stream` 0.12.2, `@fuaran-ui/conformance` 0.30.3 — the checkpoint seal is cited, and the snapshot follows the specification (Phase 2652)

_Unreleased: a patch ahead of the newest tag, `v0.33.3`, which published `op-stream` 0.12.1 and `conformance`
0.30.2, so the change advances both rather than riding a draft._

**No surface change**, no export, signature or behaviour moves in either package.

- **`@fuaran-ui/op-stream` 0.12.2.** The doc comment on `Checkpoint<TMsg>` said `snapshotHash` is
  `sha256Hex(encodeNode(snapshot))`, which was never the seal. It now cites the checkpoint seal `WIRE_FORMAT.md`
  §5.3.6 specifies — Fuaran.Core's strict snapshot seal over the anchor and the canonical state — and says what this
  package does with it: it stores and returns the value, and neither computes nor verifies it. The comment ships in
  the published type declarations, which is why the package advances.
- **`@fuaran-ui/conformance` 0.30.3.** The bundled snapshot is re-synced to the specification commit that adds
  §5.3.6: only the `corpus/snapshot.json` sentinel moves (`chain/` and `corpus-producers.json` are not part of the
  bundled payload).

### `@fuaran-ui/ops` 0.33.4 — a reorder that leaves the order unchanged writes nothing (Phase 2717)

_Unreleased: a patch ahead of the newest tag, `v0.33.3`, which published `ops` 0.33.3, so the change advances it
rather than riding a draft._

**Additive in behaviour**, no export or signature moves: a merge that was refused now derives, and nothing that
derived changes. The base-aware footprint (`footprintIn`, `footprintEachIn`, and through them `conflictsIn` and the
fold) follows the reference (fuaran#2696, `WIRE_FORMAT.md` §34.3): a resolved `ReorderChildren` whose list is the
parent's child order in the tree it applies to (the same ids, in the same order, of the same length) reads the
parent's `kind` and child-list slots and writes neither; each listed child is still read at its `parent` slot. A
real reorder is unchanged.

- **What it frees.** Two reorders of one parent that each restate the order their own branch holds are no longer
  reported against each other; the fold derives them (`merge-conformance/fold-two-restated-orders`).
- **What it does not.** Every op that changes the child list writes a slot the unchanged reorder still reads, so it
  stays ordered against it: a real reorder of the same parent (`fold-refusal-two-reorders`; applied second, the
  restated one would put the old order back), an insert, and a removal of a listed child, which a unit test in
  `packages/ops/test/fold.test.ts` pins.
- **Conformance statement.** The `foldFixtures` leg is green on `fold-two-restated-orders` (derives in both branch
  orders), `fold-refusal-two-reorders` and `fold-refusal-two-real-reorders` (each refuses with the committed
  envelope, mirrored under the swap), at corpus commit `5a9b4bb`. The bundled conformance snapshot does not carry
  the merge-conformance family, so `@fuaran-ui/conformance` does not move; its unshipped host-capability manifest
  records the new `ops` version.

### `@fuaran-ui/ops` 0.33.5, `@fuaran-ui/conformance` 0.30.4 — an unchanged reorder yields to the other branch's real reorder (Phase 2735)

_Unreleased: a patch ahead of the newest tag, `v0.33.4`, which published `ops` 0.33.4 and `conformance` 0.30.3, so
the change advances both rather than riding a draft._

**Additive in behaviour**, no export or signature moves: a merge that was refused now derives, and nothing that
derived changes. `reconcileFold` (and through it `reconcileFoldGated`) follows the reference's yield rule
(fuaran#2724, `WIRE_FORMAT.md` §34.3) before the conflict report: a top-level `ReorderChildren` whose list is its
parent's child order in the tree its own branch applies it to (the same ids, in the same order, of the same length)
is dropped from its delta when the other delta holds a top-level `ReorderChildren` of the same parent that changes
the order on its own branch. The real order survives, and the merge script records `ReorderChildren` for each
yielded parent, because a merge node's replay still applies the yielded op. A yield is not an interleave or a
rebase, so `interleaves` does not count it.

- **What it does not free.** Two real reorders that differ still refuse; an unchanged reorder beside an insert into
  its parent or a removal of a child it lists is judged as before (a rebase); and a real reorder inside a `Batch`
  frees nothing. Unit tests in `packages/ops/test/fold.test.ts` pin each.
- **Conformance statement.** The `foldFixtures` leg is green on `fold-reorder-beside-restated-order`,
  `fold-restated-order-beside-reorder` and `fold-append-restated-beside-reorder` (each derives in both branch
  orders), at corpus commit `ff3b637`. The retired id `fold-refusal-two-reorders` is read from the manifest's
  `retiredFoldFixtures`: the leg asserts it is absent from the live family and that its successors are present.
  This host has no precedence merge and does not read the manifest's `precedenceFixtures` (§34.6).
- **`@fuaran-ui/conformance` 0.30.4.** The bundled snapshot is re-synced to `ff3b637`: only the
  `corpus/snapshot.json` sentinel moves (the merge-conformance family is not part of the bundled payload), and the
  host-capability manifest records the new `ops` version.

### Rides `@fuaran-ui/ops` 0.34.0, `@fuaran-ui/ui` 0.29.0 and `@fuaran-ui/conformance` 0.30.5 — a param's binding is located by its index, and a repeated id is one finding per later occurrence (Phase 2381)

_Unreleased: each rides an untagged draft. The newest tag, `v0.33.5`, published `ops` 0.33.5, `ui` 0.28.0 and
`conformance` 0.30.4, so no number moves; each draft already carries this class or a higher one._

**Fix in behaviour**, no export, type or signature moves.

- **`@fuaran-ui/ops`.** A defect inside an array-form `Binding.Transform` param's `from` is reported at
  `…params[i].from…` (the entry's index, `WIRE_FORMAT.md` §29.3), where it was `…params.<name>.from…`. The
  map shorthand (`{"<name>": <Binding>}`) keeps `…params.<name>.from…`: its path has no specified rule yet.
- **`@fuaran-ui/ui`.** `preEmitValidate` raises `DUPLICATE_NODE_ID` once for EACH occurrence of an id after the
  first (§27.8.2), where it raised one per repeated id; each finding still names the id and the total `count`. A
  tree holding an id three times now carries two findings.
- **`@fuaran-ui/ui`.** `preEmitValidate` raises `DUPLICATE_SWITCH_MATCH` (`FUARAN082`) once for EACH case after
  the first that repeats a `match` value (§27.8.2), where it raised one per repeated value. A `Switch` whose cases
  match `x`, `x`, `x` now carries two findings (corpus vector `validate-switch-match-repeated-three-times`).
- **`@fuaran-ui/ui`.** `bindingChecks` spells every member of a reported path `.name` as written, whatever its
  spelling (§29.3: there is no quoted segment), where a member that was not an identifier was written `['name']`.
  A chart under a slot argument named `my-slot` is now at `…args.my-slot.tree.kind.source`, where it was
  `…args['my-slot'].tree.kind.source`.
- **`@fuaran-ui/ui`.** `preEmitValidate` walks every node's envelope — its `fallback` and its `state.onEmpty` /
  `state.onLoading` alternatives — with every rule, as §8.1 requires (their ids share the document's one id
  space). It walked neither, so an id held by a node's fallback and by its child raised nothing; it now raises
  `DUPLICATE_NODE_ID`, and a defect inside an envelope node is reported like any other.
- **Conformance statement.** `packages/conformance/test/validate-corpus.test.ts` runs every vector of the corpus
  `validate` family, comparing each finding's code and node (a finding here carries no path or severity), and the
  family is declared `covered`; what that leg does not compare is published in `packages/conformance/README.md`
  ("What this host's own family legs do not compare"), since §27.7 gives `covered` no qualifier; `laws/canonicalFormLaws` is declared `pending`. The reject vector
  `reject-transform-param-from-missing-name` passes at `$.kind.source.params[1].from.name`.
- **`@fuaran-ui/conformance`.** `runConformance` matches a refusal's path against a reject vector's `expectedPath`
  only at a segment boundary (`WIRE_FORMAT.md` §6): the path is the expected one, or extends it with a `.` or `[`
  segment. It matched by string prefix, so a host whose refusal path extended the expected one inside a segment
  (`$.kind.map.404` against `$.kind.map.40`) passed and now fails. The same holds for the op, envelope, elicitation
  and card reject legs. A patch-class fix under the table above (a bug fix with no surface change): a host under
  test that refuses at the specified location reports exactly as before, and the report semantics do not move.
- **`@fuaran-ui/conformance` 0.30.5.** The bundled snapshot is re-synced: the reject vectors
  `reject-transform-param-from-missing-name` and `reject-map-key-all-digits` join it, the root manifest moves with
  them, and the host-capability manifest gains the two family rows (`validate` covered, `laws/canonicalFormLaws`
  pending).

### Recorded breaking change — `@fuaran-ui/schema` 0.29.0, `@fuaran-ui/ui` 0.29.0, `@fuaran-ui/ops` 0.34.0: a capability declares its result (Phase 2741)

_Unreleased: minors ahead of the newest tag, `v0.33.5`, which published `schema` 0.28.1, `ui` 0.28.0 and `ops`
0.33.5, so the change advances all three rather than riding a draft._

**Breaking**, pre-1.0 so a minor. The capability twin now mirrors Fuaran.Core 0.43.0 (it mirrored 0.39.0), whose one
rule change in this surface is fuaran-core Phase 642: a capability states what it answers.

- **`@fuaran-ui/schema` 0.29.0.** `Capability` gains the REQUIRED member `result: Returns`, and `Returns` is new
  (`{ kind: 'Nothing' }` or `{ kind: 'Value', space }`, the space in the vocabulary a hole is). A consumer that builds
  a `Capability` literal by hand must now state its result.
- **`@fuaran-ui/ui` 0.29.0.** `createCapability(id, signature, placement, result)` takes the result as a fourth,
  required argument. `admissionOf` gains an optional third argument, the result, and refuses one whose space is empty
  or has a non-finite bound (`IllFormedCapability` with the new `DeclarationFault` cases `EmptyResult` /
  `NonFiniteResult`, which name no address), so `register` refuses such a capability. An exhaustive `switch` over
  `DeclarationFault['kind']` gains two cases. `Returns` is re-exported beside the other declaration types.
- **`@fuaran-ui/ops` 0.34.0.** `encodeCapabilityDeclaration` writes the `result` member (a value's space as the space
  document, "returns nothing" as `{"$type":"nothing"}`), and `decodeCapabilityDeclaration` REQUIRES it: a
  declaration this decoder accepted before, without `result`, is now refused. A result refusal names the reference
  reader's decode `code` and `path` on the refusal (`MissingField` at `result`, `WrongKind`, `UnknownTag` at
  `result.$type`, `OutOfRange` at `result` for a space the admission gate refuses); both members are optional on
  `CapabilityDeclResult`, and the codec's other refusals stay sentences.
- **Not on a published surface.** The capability-pipeline type check that holds an invoke's declared output to its
  capability's result (`PipelineOutputContradicts`) and its wire reader are the twin's and the codec module's own;
  the conformance leg runs them, and no package root exports them.
- **Conformance statement.** `packages/ops/test/capabilityLaws.test.ts` runs all 144 vectors of
  `laws/capability-laws.json` (kitVersion 0.43.0) with no skip, the two cases Core 0.43.0 added
  (`declarationRefused`, `pipelineTypeCheck`) included, at corpus commit `54293d4`.
- **`@fuaran-ui/conformance` 0.30.5.** The bundled snapshot is re-synced to `54293d4`: only the
  `corpus/snapshot.json` sentinel moves (the payload's bytes and file set are unchanged; `laws/` and the
  merge-conformance family are not part of it), and the host-capability manifest records the new `ops` version.
- **Release consistency.** `@fuaran-ui/charts` 0.15.2 and `@fuaran-ui/op-stream` 0.12.3 bundle the twin package and
  advance with it, with no change to their own surface. `@fuaran-ui/ai-tools` 0.14.4, `@fuaran-ui/client` 0.13.3,
  `@fuaran-ui/mcp` 0.14.7, `@fuaran-ui/react` 0.13.3, `@fuaran-ui/renderer` 0.29.2, `@fuaran-ui/renderer-server`
  0.26.2 and `@fuaran-ui/theme-manifest` 0.13.2 are range-only patches (their published ranges exclude the new
  minors). The starter template's pins follow `schema` 0.29.0, `ui` 0.29.0 and `renderer` 0.29.2.

### Rides `@fuaran-ui/conformance` 0.30.6 — a binding equal to its field's declared default is omitted after an op (Phase 2962)

_Unreleased: `conformance` 0.30.6 is a patch ahead of the newest tag, `v0.33.6`, and untagged, so this change rides
it; the release-advance check asks for no further advance. No exported type, function or signature moves, and no
`@fuaran-ui/ops` byte changes._

**No behaviour change on this host (`WIRE_FORMAT.md` §3.4, ruled 2026-12-03, Phase 2962).** A binding equal to its
field's declared default is omitted after an op, as on the node path: a `ReplaceBinding`, or an `UpdateProp` at a
binding-typed member, whose binding equals the field's declared default leaves the member ABSENT from the applied tree,
so it encodes byte-identical to a node that never set it (§3.6 rule 1). The binding-typed fields with a declared
default are `Tabs.activeIndex` and `Stepper.activeStep` (`Static{value=0}`), and this host's `apply` already omitted
the member at both, measured before the corpus change. The corpus's two new `replaceBindingValueApply`
`declared-default` vectors pin it, and `packages/ops`'s apply-family leg certifies them from the corpus checkout. The
bundled snapshot carries no `apply/` family, so only its `corpus/snapshot.json` sentinel moves, to the corpus commit
that adds the vectors.

### Rides `@fuaran-ui/conformance` 0.30.6 — a `Format` locale and three required members decode one way on every host (Phase 2961)

_Unreleased: `conformance` 0.30.6 is a patch ahead of the newest tag, `v0.33.6`, and untagged, so this change rides
it; the release-advance check asks for no further advance. No exported type, function or signature moves, and no
`@fuaran-ui/ops` byte changes._

**No behaviour change on this host (`WIRE_FORMAT.md` §3 and §6, ruled 2026-12-03, Phase 2961).** Two rules settle
decode disagreements between other hosts, and this host already gave the ruled answer to both. A `Binding.Format`
locale is `Ambient` or `Explicit` with a string `tag`, and anything else is refused: another discriminator is
`UNKNOWN_DU_CASE` at `locale.$type`, a value that is not an object (`null` included) is `WRONG_TYPE` at `locale`, an
absent `locale`, `$type` or `tag` is `MISSING_FIELD`, and a `tag` that is not a string is `WRONG_TYPE`. A member
`idl.json` declares required, with no default, is refused with `MISSING_FIELD` when absent: `Disclosure.defaultOpen`,
`Disclosure.open` and `Drawing.style`. A required member whose absence every host already reads alike as a value, such as
a `Shape`'s `style` (the empty style) or a closure slot (its sentinel), is not changed by this rule. The bundled snapshot is re-synced to the corpus commit that adds the nine
`reject-2961-*` fixtures pinning both, and the suite certifies them.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — a `Static`-envelope `State` default seeds the value it wraps (Phase 2960)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §24.9, ruled 2026-12-03, Phase 2960).** A `State` default written as a
`Static` envelope, `{"$type":"Static","value":v}`, seeds the unwrapped `v` where the slot can read `v`, and nothing
otherwise; the envelope object is never seeded. Before, `decodeNode` declared no default for an envelope a typed slot
could not read as written, so `collectStateSeeds` seeded nothing at a `Text`, `Checkbox` or `Select.value` slot or at
the options slot even when the wrapped value was readable there. Now the `State` arm reads a carried envelope through to
the value it wraps: a string at a string slot, a boolean at a bool slot, and at the options slot a list of option
objects or bare strings, seeded as the option list it decodes to; anything else still seeds nothing. **Bytes: none
move.** The envelope stays the carried default and `encodeNode` writes it back as the document carried it (the
`Number` and `Switch.on` slots, whose readers already unwrapped the envelope, keep writing the bare value, as before).
The suite certifies the `default-resolution/` family's 19 `static-envelope-*` vectors; its runner now compares a
seeded option list by its wire form. The bundled snapshot is re-synced to the corpus commit that adds them.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — `Switch.on` is read as a `Binding<string>` (Phase 2956)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §3.2 and §3.4, ruled 2026-12-03, Phase 2956).** `Switch.on` is a
`Binding<string>`, decoded as every other one is: a `Static` whose value is not a string (a number, a boolean, an
object, an array, `null`, or no value) is refused by `decodeNode` with `WRONG_TYPE` at `$.kind.on.value`, as at
`Link.href`. Before, this host read `on` through the looser reader a `Binding<JSON>` takes and kept such a value, so a
document the reference host refuses decoded here. `apply` reads a `ReplaceBinding`'s `Static` value at `On` by the same
rule, so such a value is now refused with `KindMismatch` where it applied. A `State` whose default the string reading
refuses is not refused: its default is carried (§5), as before. The suite certifies the six
`reject-2956-switch-on-static-*` fixtures and the `kept-member/` family's `replacebinding-at-switch-on-*` and
`updateprop-at-switch-on-*` apply vectors; the bundled snapshot is re-synced to the corpus commit that adds them.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — a `ReplaceBinding`'s readable `Static` value is written as the slot reads it (Phase 2955)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §3.4, Phase 2955).** A `ReplaceBinding`'s `Static` value is read by the
slot's own decode rule when the op is applied, as its State default is; a value the rule reads is written as the typed
value it reads, and a value it cannot read is refused with `KindMismatch`. The value is read as the node decoder reads
that member (the read Phase 2943 made for the refusal), and the binding it decodes is the one written. Before, this
host wrote the op's untyped value into the typed slot: an array of markers at `Map.Source` or of options at
`Select.Source` applied, and encoding the applied tree then threw; a bare option string at `Select.Source` threw while
applying. Those ops now apply, the options and markers written as typed records (a bare `"a"` as
`{"label":"a","value":"a"}`, as a decode of it reads). Every other op applies to the same bytes as before. The suite
certifies the `replaceBindingValueApply` family's eleven new accepting vectors; the bundled snapshot is re-synced to the
corpus commit that adds them.

### Rides `@fuaran-ui/conformance` 0.30.6 — the snapshot follows the `ReplaceBinding` State default vectors (Phase 2953)

_Unreleased: `conformance` 0.30.6 is already a patch ahead of the newest tag, `v0.33.6`, and untagged, so this rides it;
the release-advance check asks for no further advance._

**No exported type, function or signature moves.** The bundled snapshot is re-synced to the corpus commit that adds
the `kept-member` family's six `state-default-op-*` op vectors (`WIRE_FORMAT.md` §5 rule 4 and §15.8 rule 3 at a
`ReplaceBinding`'s `State` default: a default that still holds a `null` array element is not written, and one rule 3
leaves something of is written as what remains): only the `corpus/snapshot.json` sentinel moves, since the snapshot
does not bundle the `kept-member` family. This host already writes those bytes, measured before the corpus change; no
op it encodes changes.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — `UpdateProp` refuses with one code on every host (Phase 2950)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §3.4's error mapping, two rows ruled 2026-12-04).** No op moves between
applied and refused: a refused top-level `UpdateProp` now carries the code the mapping names. A member the kind
declares and the rule does not reach (a closure-typed member, or one that holds a node) answers `PathNotSupportedYet`,
where `apply`, `applyKept` and `canApply` answered `FieldNotFound` at `Disclosure.OnToggle`, `FragmentDecl.Body`,
`FragmentRef.Args`, `Modal.Children`, `ScrollArea.Children`, `Stepper.OnSelect`, `Tabs.OnSelect`, `Tabs.OnSelectTag`
and `Tree.OnSelect`. A name the kind does not declare answers `FieldNotFound`, where they answered
`PathNotSupportedYet` at 13 kinds (`Button`, `Chart`, `Custom`, `DataGrid`, `ErrorBoundary`, `FileUpload`, `Filters`,
`Form`, `Map`, `Mount`, `Select`, `Sparkline`, `Switch`). The code is read from the generated `KIND_FIELDS` table (a
declared member, `hostOnly` rows included), not listed. A consumer that branches on the code meets the new one at
exactly these paths. Certified by the coded refusal vectors of the corpus's `updatePropReachApply` family (22 were red
here before the change), run by `packages/ops/test/update-prop-apply-corpus.test.ts`. The snapshot does not bundle
`apply/`, so only its `corpus/snapshot.json` sentinel moves, to the corpus commit that adds the vectors.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — `UpdateProp` reaches every declared member but a closure or a node (Phase 2949)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §3.4, ruled in Phase 2948).** `apply`, `applyKept` and `canApply` now
apply a top-level `UpdateProp` at every member the target's kind declares, except a closure-typed member and one that
holds a node, where before they refused all but 60 with `FieldNotFound` or `PathNotSupportedYet`. The reach is derived
from the generated `KIND_FIELDS`, `RECORD_FIELDS` and `UNION_CASES` tables, not listed, and the per-kind dispatch
still answers first, so no refusal code it gave moves. A member it does not name is written through the decoder: the
value is read by the member's own decode rule (a value it refuses is `KindMismatch`, or `LimitExceeded` past a §21
bound) and an omitted default dropped. At a binding-typed member the op applies as the `ReplaceBinding` naming the
member as its slot, a bare value read as `Static`. The retired `Box` names `Orientation`, `Wrap`, `Cols` and
`TemplateColumns` stay reached. `UpdateProp` at `DataGrid` `Columns[i].Field` now writes the column's `field` (it was
`FieldNotFound`). No op that applied before is refused. The 148 members now applied: `Box` (BreakBefore, KeepTogether,
Layout, Role); `Button` (Affordance, Disabled, Icon, Label, OnClick, Variant); `Chart` (Annotations, DataLabels,
Interval, Kind, LegendPosition, PathField, Scale, SizeField, SortBy, Source, Stacked, Subtitle, Title, ValueFormat,
WithheldField, XField, XScale, XTitle, YFields, YTitle); `CodeBlock` (Code, Copyable, HighlightLines, Language,
LineNumbers); `Custom` (ComponentId, ContentHash, ExposedNodeIds, ModuleId, Props); `DataGrid` (Columns, DefaultSort,
EditOpKey, EditStateKey, Editable, Exportable, KeepRowsTogether, PageSize, PageStateKey, Reorderable, RepeatHeader,
RowKeyField, RowTotal, SortStateKey, Source, StaticRows, TransferInKey, TransferOutKey, WindowStateKey); `Drawing`
(Description, Shapes, Style, Title, ViewBox); `Embed` (AspectRatio, Permissions, Src, Title); `FileUpload` (Accept,
AcceptPaste, Capture, Destination, Disabled, DropTarget, Label, MaxBytes, MaxFiles, Multiple); `Filters` (Items);
`Form` (Disabled, Fields, OnSubmit, SubmitLabel); `FragmentDecl` (Effect, Holes); `Image` (Alt, AspectRatio, Caption,
Expandable, Fit, Loading, Src, SrcSet, Variant); `Link` (Protection); `List` (Items, Ordered); `Map` (CentreLatitude,
CentreLongitude, Source, Zoom); `Markdown` (Citations); `Math` (Display, Source); `Media` (Controls, Kind, Label,
Loop, Src, Tracks, Transcript); `Metric` (Comparisons); `Modal` (Anchor, Dismissable, Heading, Modality, OnDismiss,
Open); `Mount` (Capabilities, Channel, ScopeId); `ScrollArea` (MaxHeight, MaxWidth, Orientation); `Select`
(Affordance, Disabled, Groups, Label, Multiple, Placeholder, Source, Value, Values); `Sparkline` (Source); `Switch`
(AutoAdvanceMs, On, StateKey); `Tabs` (ActiveIndex, ActiveTag, TabHeaders, TabTags); `Toast` (Dismissable, Message,
Open, Tone); `Tree` (ExpandedStateKey, Items, SelectionStateKey). The suite certifies the new `updatePropReachApply`
family (`packages/ops/test/update-prop-apply-corpus.test.ts`, which now admits a refusal vector that names no code),
and the capability manifest claims it.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — a `Switch.on` State with no default is written as `stateKey`, and a default declared by nobody seeds nothing (Phase 2952)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Changed bytes (`WIRE_FORMAT.md` §3.2 and §5, Phase 2952).** `encodeNode` (and every encoder that writes a `Switch`)
now writes a `Switch` whose `on` is a `State` with no default in the compact `"stateKey":"k"` spelling whichever way the
document spelled it: `on` with the member missing, with `"defaultValue":null`, or with a `null` alias. Before, a
document that spelled it as `on` re-encoded as `"on":{"$type":"State","key":"k"}`; the reference, Go, Rust and Python
hosts already wrote `stateKey`. A stored tree of that shape therefore re-encodes to different bytes here, and so has a
different content hash. A `State` carrying a default, declared or carried unread (Phase 2946), still writes `on`; a
member kept under a compact selector writes `on` in full to hold it, as before and as on the reference host.

**Changed seeding (`WIRE_FORMAT.md` §24.4 rule 1, §5).** `collectStateSeeds` now seeds a `State` only when it
declares a default by the encoder's own test (`stateDefaultDeclared`). At the positions this host reads untyped
(`Binding.Format.source`, both I18n argument bags, `TransformParam.from`) a `State` with no default, or a `null` one,
seeded `null` under its key; it now seeds nothing, as on the four other hosts. So does a default this host reads as
unreadable there (an object or an array), which seeded `null`. Pinned by `test/scalar-default-typing.test.ts` and
`test/kept-member.test.ts`, and by the corpus vectors `kept-member` `switch-on-state-default-{null,absent}` and
`default-resolution` `absent-*`; the bundled snapshot is re-synced to the corpus commit that adds them, and only its
`corpus/snapshot.json` sentinel moves, since the snapshot bundles neither family.

### Rides `@fuaran-ui/conformance` 0.30.6 — the `default-resolution` family is certified (Phase 2945)

_Unreleased: `conformance` 0.30.6 is already a patch ahead of the newest tag, `v0.33.6`, and untagged, so this rides it;
the release-advance check asks for no further advance._

**No exported type, function or signature moves, and no package source changes.** `WIRE_FORMAT.md` §24.9 (ruled
2026-12-02) states that a `State` default its typed scalar slot cannot read declares nothing, so it seeds no state. This
host's `collectStateSeeds` already seeds nothing from such a default at every position the new self-enumerated
`default-resolution/` family carries a vector for, so `test/default-resolution-corpus.test.ts` certifies every vector
and the capability manifest claims the family covered. The bundled snapshot is re-synced to the corpus commit that adds
the family: only its `corpus/snapshot.json` sentinel moves, since the snapshot does not bundle the family, which is read
from the workspace corpus as `kept-member` is.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — an `UpdateProp` whose value is the closure placeholder is refused at decode (Phase 2951)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §4, Phase 2951).** `decodeOp` now refuses an `UpdateProp` whose
`value` is the string `"<closure>"` with `WRONG_TYPE` at that op's `value` (`$.value`, or `$.ops[i].value` inside a
`Batch`). The sentinel stands in for a function value, and the value is a structured JSON position (rule 12), not a
closure slot, so no host can apply it. Before, this host decoded it and refused it only at apply; the reference, Go
and Python hosts already refused it at decode. The same string nested inside a structured value is user data and
still decodes. The suite certifies the new reject vector `reject-2951-updateprop-closure-value`, bundled in the
re-synced snapshot.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — a multi-select has no `Value` slot (Phase 2954)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §3.4, ruled 2026-12-03, Phase 2954).** `apply` and `applyKept`
now refuse a `ReplaceBinding` of `Value` on a `Select` whose `multiple` is `true` with `SlotNotFound`,
whatever the binding, the tree unchanged: a multi-select carries `values` and no `value` (§3.2). Before, this host
applied it for a `State` or a scalar `Static` binding, writing a `value` member beside `values` that every decoder then
drops, and refused a `Static` array with `KindMismatch`. A stored op of that shape that applied before is now refused.
A single-select's `Value` slot is unchanged. The suite certifies the three new `slotReachApply` vectors; the bundled
snapshot is re-synced to the corpus commit that adds them, and only its `corpus/snapshot.json` sentinel moves, since
the snapshot does not bundle `apply/`.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — a `ReplaceBinding`'s `Static` value the slot cannot read is refused (Phase 2943)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §3.4, Phase 2943).** `apply`, `applyKept` and `canApply` now refuse a
`ReplaceBinding` whose binding is a `Static` value the slot's own decode rule cannot read, with `KindMismatch`, the
tree unchanged. The value is read as the node decoder reads that member: the target, holding the op's binding there, is
decoded, and a refusal at that member refuses the op. Before, this host applied such an op: it wrote a coerced value (a
string at a `Binding<bool>` as `true`, a number at a `Binding<string>` as `""`, a string at a `Binding<float>` as a
number, strings in a float list as `"NaN"`), or threw while writing (an object at `Metric.Value`, a non-array at a
rows, option or marker slot). Those ops are now refused:

- a non-boolean at `Button`, `Select`, `Form` or `FileUpload` `.Disabled`, or at `Disclosure`, `Modal` or `Toast`
  `.Open`;
- a non-number at `Metric.Value`, `Metric.Trend`, `Progress.Fraction` or `LabelValueRow.Value`, and a non-integer (a
  fraction included) at `DataGrid.RowTotal`, `Stepper.ActiveStep` or `Tabs.ActiveIndex`;
- a non-string at `Embed`, `Image` or `Media` `.Src`, `Link.Href`, `Select.Value` or `Tabs.ActiveTag`;
- a value that is not a row feed at `DataGrid.Source` or `Chart.Source`, not a list of numbers at `Sparkline.Source`,
  not a list of options at `Select.Source`, not a list of markers at `Map.Source`, not a list of strings at
  `Select.Values`.

Every well-typed op applies as before, a `State`, `Filter` or `Selection` binding whose default the slot cannot read
is still carried (§5), and `Switch.On`, whose decoder on this host reads any value, is unchanged. The suite certifies
the corpus family `apply/replace-binding-value-apply.json` (`replaceBindingValueApply`) and the capability manifest
claims it. **The bundled corpus snapshot** names the corpus commit that adds the family; the snapshot does not bundle
the `apply/` families, so only its sentinel moves.

### Rides `@fuaran-ui/conformance` 0.30.6 — `ReplaceBinding` reaches every binding-typed field (Phase 2942)

_Unreleased: `conformance` 0.30.6 is already a patch ahead of the newest tag, `v0.33.6`, and untagged, so this rides it;
the release-advance check asks for no further advance._

**No exported type, function or signature moves, and no op this host applies changes.** `WIRE_FORMAT.md` §3.4 (ruled
2026-12-03) states that a kind's `ReplaceBinding` slots are exactly its binding-typed fields, named by the PascalCase
field name, and that `On` over a `Switch` spelled with `stateKey` writes `on` and removes `stateKey`. This host's
`apply` already reached all 27 and refused every other name, the retired `Source` on `Metric` and `LabelValueRow`
included. The `apply/slot-reach-apply.json` family (`slotReachApply`) is certified beside `updatePropApply` and claimed
covered in the capability manifest; the bundled snapshot is re-synced to the corpus commit that adds it, and only its
`corpus/snapshot.json` sentinel moves, since the snapshot does not bundle `apply/`.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — a `ReplaceBinding`'s `Static` value is written as carried (Phase 2944)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, both
untagged, so this change rides them; the release-advance check asks for no further advance. No exported type,
function or signature moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §5, _Inside an op_, ruled 2026-12-02).**

- **`encodeOp` and `encodeOpKept` write a `ReplaceBinding`'s `Static` object or array value as carried**, re-encoded
  canonically (members sorted, numbers in the pinned layout), alone or inside a `Batch`. It was written
  `"value":"<opaque>"`, so the stored op could not be replayed. A member that is or holds a `null` is not written, and
  a value still holding a `null` array element after that is not written at all: the binding is written
  `{"$type":"Static"}`. A plain object or array an author built is written the same way. An object the wire cannot
  decompose (a class instance, a `Map`) is still written `"<opaque>"`, and `"<opaque>"` is still accepted on decode.
- **The bundled corpus snapshot** names the corpus commit that adds the `kept-member` family's `static-value-op-*`
  op vectors and §5's sentence; the snapshot does not bundle that family, so only its sentinel moves.

**Stored identity.** A stored op whose `ReplaceBinding` holds a `Static` object or array value re-encodes to different
bytes here, so its op-stream chain moves. Every other op, and every tree, is byte-unchanged.

### Rides `@fuaran-ui/conformance` 0.30.6 — the snapshot follows the `Switch.on` State default vectors (Phase 2946)

_Unreleased: `conformance` 0.30.6 is already a patch ahead of the newest tag, `v0.33.6`, and untagged, so this rides it;
the release-advance check asks for no further advance._

**No exported type, function or signature moves.** The bundled snapshot is re-synced to the corpus commit that adds
the `kept-member` family's `unreadable-default-switch-on-state-*` decode vectors (a `Switch` whose `on` is a `State`
with a number, boolean, object or array default keeps `on` as the binding, with the default as carried) and
`WIRE_FORMAT.md` §5's sentence saying so: only the `corpus/snapshot.json` sentinel moves, since the snapshot does not
bundle the `kept-member` family. This host already writes those bytes; no tree it encodes changes.

### Rides `@fuaran-ui/conformance` 0.30.6 — the bundled corpus and schema: a pair value missing an end (Phase 2928)

_Unreleased: `conformance` 0.30.6 is a patch ahead of the newest tag, `v0.33.6`, and untagged, so this rides it; the
release-advance check asks for no further advance. No exported type, function or signature moves, and this host's
decoder is unchanged._

**The bundled corpus snapshot moved.** It gains three reject vectors (`reject-2928-datetimerange-value-empty`,
`reject-2928-datetimerange-value-one-end`, `reject-2928-range-value-one-end`): a `DateTimeRange` or `Range` `value`
written as an object with no `$type` and without both ends, which this host already refused `MISSING_FIELD` at
`….value.$type`. **The bundled `schema.json` moved** with it: `Range.value` and `DateTimeRange.value` were
match-anything and are now the bare pair with both ends, its two-element array, or a binding at the pair type
(`Binding_RangePair`, `Binding_DateTimeRangePair`), so a pair missing an end fails the schema as it fails the decoder.

### Rides `@fuaran-ui/ops` 0.35.0 — a typed scalar control slot types its default (Phase 2927)

_Unreleased: `ops` 0.35.0 is a minor ahead of the newest tag, `v0.33.6`, and untagged, so this change rides it; the
release-advance check asks for no further advance. No exported type, function or signature changes, and no bytes
change: every document re-encodes as it did._

**Recorded behaviour change (`WIRE_FORMAT.md` §5, ruled 2026-12-02: at a typed scalar control slot a default of the
wrong type is unreadable and resolves to nothing).**

- **Resolution.** The value of a `Text`, `TextArea`, `DateTime` or `Color` control and `Switch.on` read a declared
  `State`, `Filter` or `Selection` default as a string, and the value of a `Checkbox` or `Toggle` control as a boolean.
  A default of another type (a number at `Text`, a string at `Checkbox`) is carried and written back as the document
  wrote it, as Phase 2911 already did for an object or an array, and it no longer seeds `$state` or resolves: it used
  to seed its own value. An ABSENT `State` default at these seven slots no longer seeds `null` under its key; it seeds
  nothing, as on the reference host. A right-typed default seeds and resolves as before.
- **The `Static` payload is unchanged.** A `Static` value of another type at these slots decodes and re-encodes as
  before.

### Rides `@fuaran-ui/ops` 0.35.0 — the unreadable-default rule holds inside an op payload (Phase 2926)

_Unreleased: `ops` 0.35.0 is a minor ahead of the newest tag, `v0.33.6`, and untagged, so this change rides it; the
release-advance check asks for no further advance. No exported type, function or signature changes. The bundled
corpus snapshot of `@fuaran-ui/conformance` (its 0.30.6 draft) names the corpus commit that adds this phase's
`kept-member` vectors; no family it bundles moves._

**Recorded behaviour change (`WIRE_FORMAT.md` §5 and §15.8 rule 5, inside an op).**

- **Apply reads what an op writes by the slot's own decode rule.** A `ReplaceBinding`'s `State`, `Filter` or
  `Selection` default is read by the typed reading of the slot it lands in, and an `UpdateProp` binding at a number
  slot (`Metric.value` / `.trend`, `LabelValueRow.value`, `Progress.fraction`, `Stepper.activeStep`, …) through the
  typed number reading, where both took the value untyped. A default the slot cannot read is carried into the node as
  written: it used to be written as the slot's type would spell it (`"x"` at a number slot as `"NaN"`, at a boolean
  slot as `true`), and a scalar at a marker-list slot threw at encode. An `UpdateProp` `Static` value of the wrong
  type at a number slot is now `KindMismatch`, as on the reference host.
- **`encodeOpKept` writes §15.8 rule 5 inside an op.** An `EditNode`'s new `Form` or `Filters` kind (alone or in a
  `Batch`) writes a field or chip `value` equal to its auto-binding, with the object, when the op's own slot holds
  kept members under it; they were dropped with the value. `encodeOp` of an op an author built is unchanged.

**Stored identity.** A stored op holding a kept member under an `EditNode` auto-binding value re-encodes to
different bytes here, so its op-stream chain moves; replaying an op that carries an unreadable default moves the
tree's bytes where the default now lands. An op stream holding neither is byte-unchanged.

### Rides `@fuaran-ui/ops` 0.35.0 — an unreadable default is written back as carried (Phase 2911)

_Unreleased: `ops` 0.35.0 is a minor ahead of the newest tag, `v0.33.6`, and untagged, so this change rides it. No
other package moves, and no exported type, function or signature changes._

**Recorded behaviour change (`WIRE_FORMAT.md` §5, ruled 2026-11-30).** A `defaultValue` of a `State`, `Filter` or
`Selection` binding that the slot's parser cannot read — an empty or one-ended `DateTimeRange` or `Range` pair, a
number where options are typed, an object where text is — is a VALUE. It decodes as declaring no default, so it
resolves as an absent default does, and it is written back as the document carried it, re-encoded canonically.
It used to be replaced by the slot's typed placeholder (`""`, `0`, `{"from":"","to":""}`, the `"<opaque>"` options
or token stand-ins) or dropped, and where the placeholder equalled a form field's auto-binding the whole `value` was
omitted. An object or array default at a slot this host reads untyped (a `Text`, `Checkbox` or `Toggle` value,
`Switch.on`) is carried the same way rather than written as `"<opaque>"`, which also ends a throw at encode for an
array under `Switch.on`. Inside a carried default a member that is or holds `null` is not written, and a default
still holding a `null` array element is not written at all. The value rides the decoded binding under a key no
exported type names. Two neighbours follow §15.8 rule 5: a control `value` equal to its auto-binding is written,
with the object, when kept members sit under it (a form field's `{"$type":"State","defaultValue":<placeholder>,
"key":<id>,…}`, a chip's `{"$type":"Filter","name":<n>,…}`), and a binding that declares no default is never the
auto-binding.

**Stored identity.** A stored tree or op that holds an unreadable default, or a kept member under an auto-binding
value, re-encodes to different bytes here, so its content hash and its op-stream chain move. A tree that holds
none of them is byte-unchanged.

### Rides `@fuaran-ui/ops` 0.35.0 — a member is kept where a hand-written reader decodes a closed table (Phase 2908)

_Unreleased: `ops` 0.35.0 is a minor ahead of the newest tag, `v0.33.6`, and untagged, and this change is of the
additive class it already carries, so it rides it. No other package moves._

**Recorded behaviour change, additive on the wire.** An object this host's own codec decodes against a closed table
is an ordinary position of `WIRE_FORMAT.md` §15.8 (ruled 2026-11-29), though `idl.json` types its member `hosted` or
by a type parameter: a `Binding` or `TextSource` case in a form-field or filter `value`; a `Local` binding's
`flushOn`, `codec` and `initialFrom`; a `Static` option, source or suggestion row (`SelectOption`, `MapMarker`) and
its labels; an `I18n` argument written as a binding; and a `Range` or `DateTimeRange` value, bare, bound, or a
`State` default. An undeclared member there was dropped on re-encode; it is now kept, through the same slot and walk
as every other position. Each of those readers records the table it decoded the object against. The hosted slot is
unchanged: a `Transform` or `Expr` binding, and everything inside one, keeps the column codec's rule. A document
with no undeclared member decodes and encodes exactly as before. No exported type, function or signature moves.

### `@fuaran-ui/schema` 0.30.0, `@fuaran-ui/ops` 0.35.0, `@fuaran-ui/ui` 0.30.0 — an undeclared member is kept on re-encode (Phase 2881)

_Unreleased: minors ahead of the newest tag, `v0.33.6`, which published `schema` 0.29.0, `ops` 0.34.0 and `ui`
0.29.0. `schema` was a patch draft (0.29.1, Phase 2880) and this change is of the additive class, so the draft
advances to 0.30.0; `ops` and `ui` advance from the tag. `conformance` rides its 0.30.6 draft._

**Recorded behaviour change.** A member that its object's shape does not declare is KEPT on re-encode
(`WIRE_FORMAT.md` §15.8, the ruling of 2026-11-28), on the node envelope, every kind, record and union case, and on
a decoded op. Decode still ignores it: nothing reads, renders, resolves, binds or executes it. It takes its ordinal
place among its object's declared keys, its value re-encoded canonically (keys sorted at every depth, rule-5
numbers); a member whose value holds a `null` at any depth is dropped. So `encodeNode(decodeNode(x))` now
reproduces a producer's bytes for a document carrying a member this host does not know, where it used to drop it
and change the document's hash. A document with no undeclared member decodes and encodes exactly as before: every
corpus fixture keeps nothing.

- **`@fuaran-ui/schema` 0.30.0.** `Node` gains one optional, host-only member, `keptMembers?: KeptMembers` (absent is
  the empty slot, so no node literal breaks), and the types `KeptMembers`, `KeptMember` and `KeptPathSegment`. The
  slot is branded: no caller can mint an entry, so the typed authoring surface stays closed. It is never a wire
  member of its own.
- **`@fuaran-ui/ops` 0.35.0.** The decoder fills the slot: a member is kept when its object's declared shape (the
  tables generated from `idl.json`) does not name it and no decoder read it, and the walk stops at a child node,
  which holds its own, and at a hosted slot, whose owner's codec keeps its own rule. The encoder writes each entry
  back; a record omitted at its default that declares no required member (an empty `state`, a default `style`) is
  written again to hold one. New: `KeptOp` (a decoded op and its own kept members; `TreeOp` keeps its shape),
  `keptOp`, `decodeOpKept`, `encodeOpKept` and `applyKept`. `decodeOp` / `encodeOp` / `apply` keep their
  signatures and carry an empty op slot. Apply follows the ruling: an op that writes a declared member replaces the
  kept members under it with those its own value brings; `EditNode` replaces the kind's; `RemoveNode` removes the
  node's; the structural ops and `PatchStyle` touch none; no op names one (`UpdateProp` on an undeclared member is
  `FieldNotFound`). Under a §23 policy narrower than admit-all, a kept member whose value holds a `$type` object is
  refused with `KIND_NOT_ADMITTED` at the member's own path, naming the policy; admit-all keeps it.
- **`@fuaran-ui/ui` 0.30.0.** `PreEmitDefect` gains `KEPT_MEMBER` (FUARAN175, a warning): one per kept member,
  with the node id and the member's `$`-rooted path. An exhaustive `switch` over the union needs the arm.
  `node.withAccessibility` and `node.withTooltip` replace the member's value, so they drop the kept members under
  the old value, as an op's write does (a fix riding this draft); `node.withFallback` replaces a child node, which
  holds its own.
- **`@fuaran-ui/conformance` 0.30.6 (rides).** The host-capability manifest declares `kept-member` covered and
  `diff/keptMember` not applicable: this host ships no structural tree diff (`diff/treeDiff`), so it has no
  `Diff(before, after)` for the family's floors; its suite runs the goldens' `Apply(ops, before) == after` half.
- **Release consistency.** `ai-tools` 0.14.5, `charts` 0.16.1, `client` 0.13.4, `op-stream` 0.12.4, `react` 0.13.4,
  `renderer` 0.30.1, `renderer-server` 0.27.1 and `theme-manifest` 0.13.3 are range-only patches (their published
  `schema` / `ops` ranges exclude the new minors). The starter template's pins follow `schema` 0.30.0, `ui` 0.30.0
  and `renderer` 0.30.1.

### Rides `@fuaran-ui/schema` 0.30.0, `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/ui` 0.30.0, with `@fuaran-ui/renderer` and `@fuaran-ui/renderer-server` — `FormFieldKind.Curve`, a curve input whose value is the knots an interpolation reads (Phase 2755)

**Breaking for an exhaustive switch over `FormFieldKind`** (a closed-union case); additive for every other caller.
`@fuaran-ui/schema` gains the `Curve` case (`method: CurveMethod`, `value: Binding<readonly CurveKnot[]>`, `x` and
`y`: `CurveScale`), the `CurveMethod` enum (`linear` | `step` | `monotoneCubic`, `Interpolate`'s own `kind` tags) and
the knot rule (`readKnots`, `checkKnots`, `knotRefusal`, `isCurveScale`, `seededCurve`), word for word the compute
layer's `InvalidKnots` text. `@fuaran-ui/ops` decodes and encodes the case (WIRE_FORMAT.md §3.6.39): a scale that is
no scale is `WRONG_TYPE` at `x` / `y`; a `Static` value that is no knot list is `WRONG_TYPE` at the value slot; the
auto-binding's placeholder is the straight line across the scales. `@fuaran-ui/ui` adds `curve` /
`curveDeclarative` builders and a `curve` filter chip. `@fuaran-ui/renderer` renders the control (one
`role="slider"` handle per knot, pointer drag by capture, arrow / page / Home / End keys, and a table of figures
beside the drawing) and exports the shared `curveModel`; `@fuaran-ui/renderer-server` renders its SSR floor (the
drawing and the table, no handle). A document without the case is byte-for-byte unchanged.

### Rides `@fuaran-ui/ui` 0.30.0 — a fragment reference's slot arguments are validated in the document's one id space (Phase 2858)

**Recorded behaviour change.** `preEmitValidate` walks the tree a `FragmentRef` passes as each slot argument
(`args.<name>.tree`), in ordinal key order, with every rule, as `WIRE_FORMAT.md` §8.1 rules (one id space; the
ruling of 2026-11-29). It walked none of them, so an id held by a slot argument and by another node of the
document, or by two slot arguments, raised nothing, and nor did a defect inside an argument; both are now reported
(`DUPLICATE_NODE_ID`, and the rule's own code). A tree that passed before can therefore fail. A `Mount`'s `inputs`
are not walked; §8.1 leaves them unstated. No type or signature moves, and the change rides the untagged `ui`
0.30.0 draft. `packages/conformance/test/validate-corpus.test.ts` runs the corpus vectors that pin it
(`validate-duplicate-id-between-the-document-and-a-slot-argument`, `validate-duplicate-id-between-two-slot-arguments`,
`validate-switch-empty-statekey-in-a-slot-argument`); all three were red before the change.

### Rides `@fuaran-ui/ops` 0.35.0 and `@fuaran-ui/conformance` 0.30.6 — `exportable`'s near misses are refused (Phase 2902)

_Unreleased: `ops` 0.35.0 is a minor and `conformance` 0.30.6 a patch ahead of the newest tag, `v0.33.6`, and both are
untagged, so this rides them._

**No exported type, function or signature moves.** The decoder refuses `export`, `exportable_csv` and `downloadable` on
a `DataGrid` by name, as `WRONG_TYPE` at `$.kind.<name>` naming `exportable`, the way it already refuses `currentPage`
or `behaviour` (WIRE_FORMAT §3.1's near-miss table, which now lists them). Until now this host decoded a grid carrying
one of them and dropped the member, so an `export: true` rendered a grid with no export control while the reference host
refused the same bytes. A grid carrying none of the three decodes exactly as before. The bundled snapshot is re-synced
with the three `reject-nearmiss-grid-*` vectors that pin it and the schema that forbids them.

### Rides `@fuaran-ui/conformance` 0.30.6 — the snapshot follows the style and `FragmentDecl` kept-member vectors (Phase 2893)

_Unreleased: `conformance` 0.30.6 is already a patch ahead of the newest tag, `v0.33.6`, and untagged, so this rides it._

**No exported type, function or signature moves.** The bundled snapshot is re-synced to the corpus commit that adds
`kept-member` vectors for an undeclared member inside a `style` object, the `PatchStyle` and `UpdateStyle` payloads
and their apply rules (ruled 2026-11-29), and a `FragmentDecl` body, with `WIRE_FORMAT.md` §15.8's text: only the
`corpus/snapshot.json` sentinel moves, since the snapshot does not bundle the `kept-member` family. This host already
keeps a member at each of those positions.

### `@fuaran-ui/schema` 0.29.1, `@fuaran-ui/conformance` 0.30.6, `@fuaran-ui/mcp` 0.14.8 — the host-only `keptMembers` row, and the F# scaffold panel converts the renderer's element (Phase 2880)

_Unreleased: a patch ahead of the newest tag, `v0.33.6`, which published `schema` 0.29.0, `conformance` 0.30.5 and
`mcp` 0.14.7, so the change advances all three rather than riding a draft._

**Fix in behaviour**, no exported type, function or signature moves.

- **`@fuaran-ui/schema` 0.29.1.** `generated.ts` is regenerated from the corpus `idl.json`, which gains the node
  envelope's host-only `keptMembers` row (`WIRE_FORMAT.md` §15.8), so `NODE_FIELDS` carries one more `hostOnly`
  row and `IDL_SHA256` moves. A host-only row is never on the wire: no document decodes or encodes differently.
- **`@fuaran-ui/conformance` 0.30.6.** The bundled snapshot is re-synced to corpus commit `d63c56d`: only the
  `corpus/snapshot.json` sentinel moves. The host-capability manifest names the two new families, `kept-member`
  and `diff/keptMember`, both `pending`: keeping an undeclared member on re-encode is this host's own adoption,
  not yet made.
- **`@fuaran-ui/mcp` 0.14.8.** The scaffold tool's `fsharp-fable` panel compiles again against fuaran-dotnet
  0.110.0, whose client renderer returns its own opaque `RenderedElement` rather than a Feliz `ReactElement`: the
  panel opens `Fuaran.UI.Renderer.Feliz` and pipes the rendered tree through `Rendered.toReact` (identity at
  runtime), and its install line adds that package. The text stays byte-identical to the .NET CLI's panel.
- **Release consistency.** The starter template's `schema` pin follows 0.29.1.

### The announced breaking cut — `@fuaran-ui/schema` 0.29.0, `@fuaran-ui/ops` 0.34.0, `@fuaran-ui/ui` 0.29.0 (Phase 2303)

_Named for the cut, cut at release. Each version is that package's next minor after its newest published version
(`schema` 0.28.1, `ops` 0.33.5 and `ui` 0.28.0, published at `v0.33.5`). Each is also the package's standing
untagged draft, which Phase 2741 already advanced as breaking (above). The cut's TypeScript halves ride these drafts,
and no `package.json` moves for them. If a release tags any of the three before the cut is frozen, the cut takes that
package's following minor instead. The release act names the change in the same step._

This is the TypeScript side of the announced breaking cut. The .NET record is the `## 0.105.0` section of
fuaran-dotnet's `STABILITY.md`. That section quotes every rider's stability impact line, and its migration index is
`docs/migrations/0.105.0-breaking-cut.md` there. The riders with a TypeScript half follow. Each impact line is quoted
verbatim from the rider's phase:

- **Phase 2107: `Choose` and `Require` actions.**

  > Breaking change to `Fuaran.UI` (and every host's closed `Action` union): new cases break exhaustive matches in consumers, though every existing wire document is byte-identical. Requires the version advance the surface guard names. Satisfies and cites the [vocabulary-growth governance charter](../../fuaran-dotnet/docs/VOCABULARY.md) (demand evidence, irreducibility, cost, pre/post confusion delta).

  `@fuaran-ui/schema`: the `Action` union gains `Choose` and `Require`, and an exhaustive `switch` over
  `Action['kind']` gains two cases. `@fuaran-ui/ops`: decode and encode both arms. `@fuaran-ui/ui`: smart
  constructors for both.

- **Phase 2413: `Select.multiple` is omitted at its default.**

  > breaking (canonical bytes) — rides the announced cut (2303). Decoding is unchanged: an explicit
  > `false` still decodes, as a §16 lenient accept.

  `@fuaran-ui/ops`: `encodeNode` stops writing `"multiple": false`. An explicit `false` still decodes.

  Landed with the rider: `@fuaran-ui/schema` regenerates `generated.ts` (the `Select.multiple` row is
  `omitDefault false`), and `SelectSpec.multiple` stays an optional `boolean` in the type, spelled absent at its
  default as `groups` is, so no consumer's code changes. `@fuaran-ui/ui`'s `select` writes `multiple` only when it
  is `true`. `@fuaran-ui/conformance` re-syncs its snapshot: `nodes/select-multiple-false.json` becomes the
  lenient vector `lenient/lenient-2413-select-multiple-false.json`.

- **Phase 2811: the option and marker labels become `TextSource` in the IDL.**

  > breaking. This is 2345's label half, a rider of the announced cut (fuaran#2303). It lands on
  > the cut's claimed version.

  This host already decodes the label as a full `TextSource`. What moves here is the regenerated
  `@fuaran-ui/schema` vocabulary and the re-synced corpus snapshot. The rider states the class for this package when
  it lands.

  Landed with the rider: `@fuaran-ui/schema` regenerates `generated.ts`, whose `SelectOption.label` and
  `MapMarker.label` rows read `TextSource`. The hand-written `SelectOption` and `MapMarker` interfaces already typed
  both labels `TextSource`, so no consumer's code changes, and for this package the change is **additive** (a
  generated table row). `@fuaran-ui/ops` is a **patch**: its decoder dropped a `Range` field's optional
  `min` / `max` / `step`, which no vector carried until `nodes/form-unvalued-textarea-ranges.json`, and now reads them
  as `RangedNumber`'s are. `@fuaran-ui/conformance` re-syncs its snapshot with the rider's three node vectors
  (`select-textsource-labels`, `map-textsource-labels`, `form-unvalued-textarea-ranges`).

- **Phase 2340: rules 2 and 3 of the canonical form, and the renames.**

  > breaking — the renames change wire names and the presence rule removes placeholders; both ride
  > the announced cut (fuaran#2303), with every old form still decoded.

  `@fuaran-ui/schema` and `@fuaran-ui/ops` regenerate under the new names. The old names stay lenient decode aliases
  and are never emitted. The rider lists each rename when it lands.

**Not breaking here, and not named minors.** `@fuaran-ui/renderer` and `@fuaran-ui/renderer-server` refuse a
gesture that reaches `Choose` or `Require`. That is behaviour for new cases only. `@fuaran-ui/conformance` re-syncs its
bundled snapshot. These three advance as release-consistency patches beside the minors above, as Phase 2741 did. The
riders that have no TypeScript half (2100, 2101, 2346 and 2110) are F# or C# only.

### `@fuaran-ui/conformance`

The third-party certification kit ([`CONFORMANCE.md`](CONFORMANCE.md)). Two sub-surfaces are **stable** from first ship, because external certification claims depend on them:

- The **`ConformanceAdapter` seam** ([`packages/conformance/src/adapter.ts`](packages/conformance/src/adapter.ts)) – the `decodeNode` / `encodeNode` / `decodeOp` / `encodeOp` hook signatures and the `AdapterDecodeResult` / `AdapterDecodeError` shapes. All hooks are optional by contract; **adding** a hook (e.g. activating the reserved `applyOp` when apply fixtures land) is minor, changing an existing hook's signature is a breaking change.
- The **report semantics** – the `LegId` set, the mandatory/optional tiering, the three-verdict model (`conformant` / `partially-conformant` / `non-conformant`), and the corpus-naming fields (`manifestVersion` + `digest`). A published certification must stay interpretable: removing or re-meaning a leg, or changing how the verdict is computed from leg outcomes, is a breaking change; adding a new leg for a new corpus fixture class is minor.

The **bundled corpus snapshot** versions with the package and is byte-synced from the authoritative workspace corpus (guarded by the package's own test suite); certification is per corpus version, so a kit release that ships an advanced corpus is by nature a re-certification event, not a breakage. The human-readable `formatReport` text layout and the CLI flag surface are **not** stable (the structured `ConformanceReport` JSON is the machine contract).

### `@fuaran-ui/validator`

The build-time TypeScript-source validator (a TS-compiler-API walker over the `@fuaran-ui/ui` surface). One sub-surface is **stable** from first ship, because a cross-implementation eval suite scores against it:

- The **defect codes + severities** – the `FUARAN###` identities and their `error` / `warning` severity match the F# `Fuaran.UI.Validator` tier byte-for-byte for the ported rule subset (001/002/010/020/046/047/048/049/050/060/061/063/064/900). Re-meaning a code or flipping its severity is a breaking change; **adding** a newly-ported rule (e.g. activating a currently-out-of-scope F#-tier code) is minor. The §4d AI-recovery JSON shape (`code` / `severity` / `file` / `line` / `column` / `message` / `available_fields` / `suggestion`) and the manifest wire shape (shared with the F# tier) are likewise stable.

The **rule coverage** (which F#-tier codes are ported) is explicitly a **growing, not pinned** surface – the README "Coverage vs the F# tier" section enumerates the out-of-scope codes; porting more of them is additive. The CLI flag surface, the human-readable plain output layout, and the `RunResult` envelope may grow additively. The walker's syntactic-only boundary (no type resolution, canonical namespace identifiers only) is a documented capability limit, not a stability promise.

### `@fuaran-ui/client`

A small, typed client over the Fuaran generation endpoint – a paid, stateless, bring-your-own-key (BYOK) HTTPS surface that takes a prompt (+ an optional current tree) and returns a new canonical wire-format tree. The endpoint URL + the paid access token are the commercial gate; this package is a thin, **OSS-safe HTTPS + types layer** over it. Its **contract authority** is the generation endpoint's own published surface contract: the request/response _types_ here mirror that surface field-for-field and are kept **in lockstep** – a field added at the surface is added here in the same change, and `wire.ts` pins how each maps onto the HTTP envelope. So the client's stability contract is _faithful mirroring of the surface version it is built against_, the same posture the codec packages take toward the shared `wire-format-fixtures/` corpus. This covers:

- The **`TurnResult`** three-case discriminated union ([`packages/client/src/contract.ts`](packages/client/src/contract.ts)), discriminated on `kind` (`produced` / `accessDenied` / `turnFailed`) – the HTTP status selects the case (see `wire.ts`). Re-meaning a case, or changing which status maps to it, is a breaking change.
- **`AppliedOp`** (`opId` + `opJson`) – `opId` is a stable dedup discriminant carried by equality; `opJson` is canonical wire JSON, decoded with `@fuaran-ui/ops` `decodeOp`. **`RecoverableError`** (`stage` + `code` + `message`) – `code` is a stable discriminant a caller's retry/recovery loop pattern-matches, and `TurnStage` is a stable enum of four known labels (`access-token` / `provider` / `parse` / `apply`, the `KnownTurnStage` type) plus the unknown case, a label the client does not know kept exactly as sent (`isKnownTurnStage` tells them apart; from 0.13.0, Phase 2134). These mirror the surface's applied-op + recoverable-error records; changing a discriminant string is a breaking change, adding a case is minor.
- **`SURFACE_VERSION`** + **`isSurfaceVersionCompatible`** – the surface-version echo + the shared-major compatibility check. A produced result echoes the live surface version (`Produced.version`); a differing major signals a breaking surface revision the client predates. The compatibility _semantics_ (major-equality) are stable; the version _string_ moves with the surface.
- The **`FuaranClient`** (`generate` + `FuaranClientConfig`) and **`FuaranSession`** turn-loop helper (holds the tree so the next prompt is a repair diff) – the public API shape is stable as of Phase 215. The `@fuaran-ui/client/render` subpath (decode + mount glue, pulling in React + `@fuaran-ui/renderer`) and the low-level `toWireBody` / `parseTurnResponse` wire mapping (for advanced hosts driving their own transport) are exported; the core entry is dependency-light so it runs in a server-proxy (Node) context.

The BYOK provider key and the paid access token are **memory-only, never bundled or logged** – that discipline is a security contract, not a stability surface. The internal request-body helpers beyond `toWireBody` / `parseTurnResponse` are not part of the consumer contract and may change in a patch release.

## Wire format

The canonical JSON wire format is specified language-neutrally in [`fuaran-dotnet/docs/WIRE_FORMAT.md`](../fuaran-dotnet/docs/WIRE_FORMAT.md), with the workspace [`wire-format-fixtures/`](../wire-format-fixtures/) corpus as the executable conformance suite. `@fuaran-ui/schema` is the TypeScript shape the codec is built on; `@fuaran-ui/ops` (Phase 76) ships the encoder/decoder verified against the corpus byte-for-byte (all 84 fixtures: 56 round-trips byte-identical to the F# encoder – 46 Node + 10 TreeOp – + 28 reject cases surfacing the same `DecodeErrorCode` at the same path).

The wire format is **stable**. Breaking changes (major-version events): changing a discriminant string, removing or retyping an emitted field, changing a sentinel string, or changing a `DecodeError` code. **Non-breaking** (additive): a new tagged-union case or a new optional field omitted when absent.

**Forward-coupling rule (load-bearing).** Per [`WIRE_FORMAT.md` §11](../fuaran-dotnet/docs/WIRE_FORMAT.md), adding a new `NodeKind` / `Spec` / `TreeOp` / `Binding` / `Action` case in any future phase MUST, in the same commit, update the F# encoder + decoder + the `wire-format-fixtures/` corpus **and** bump the `@fuaran-ui/schema` shape + the `@fuaran-ui/ui` smart-ctor (when applicable) + the TS encoder/decoder (Phase 76 onward). The TypeScript and F# implementations move in lockstep against the shared spec + corpus.

### Recorded breaking change — 0.12.0, the retired positional slot becomes a decode error (Phase 687)

The close of the migration window `0.4.0` of the wire format opened. `decodeOp` now **REFUSES** a legacy `position` on `InsertChild` and `newPosition` on `MoveNode`, returning `WRONG_TYPE` at `$.position` / `$.newPosition` with a didactic naming `ReorderChildren`. Through the window the field was accepted and ignored so the hosts could adopt independently; every host is now positionless and no emitter produces it, so the tolerance is withdrawn.

**Breaking by the wire test — "changing a `DecodeError` code" in the list above, in its widest form: an input that decoded now does not.** No exported type or signature moves. A persisted op-stream that was still replaying through the tolerance stops replaying, which is the point: it was applying as an append, so it was already not doing what its ordinal asked.

**Closing the window meant ADDING a refusal, not removing an acceptance.** This decoder reads named fields and ignores the rest, so _not reading_ `position` was the tolerance — there was never a read to delete, and a host that merely stopped mentioning the field would have gone on accepting it forever, indistinguishable from one that had never adopted. The refusal is therefore explicit and BY NAME, on the enumerated-near-miss pattern, so §2 rule 2's tolerance of genuinely-unknown keys survives for a slot a future profile may add. It is ordered ahead of the required-field decodes, identically in all five hosts, so which defect surfaces first is deterministic.

Certified by `reject-op-insertchild-retired-position` / `reject-op-movenode-retired-newposition`; both payloads are otherwise well-formed, deliberately, so a host that merely fails them earlier for some other reason certifies nothing.

### Recorded change — contract cards + the unregistered-degradation obligation (`WIRE_FORMAT.md` §25, fuaran#1108)

Additive throughout: new exports on `@fuaran-ui/schema`, one new optional field on
`RenderToHtmlOptions`, and **no change to any emitted byte for a host that supplies no cards**.

`@fuaran-ui/schema` gains the card artefact — `ContractCard` / `CardPropRow` / `CardContentHash`,
the codec (`decodeContractCard` / `decodeCardBundle` / `encodeContractCard` / `encodeCardBundle`),
the three-way hash verdict (`verifyCardHash` / `cardVerdictMarker`), card-driven prop validation
(`validateAgainstCard`), the §25.4 placeholder derivation (`describeFromCard`), and `CardStore`.
`@fuaran-ui/renderer-server` gains `RenderToHtmlOptions.cards`: an unregistered `Custom` node whose
identity the store knows renders the card-derived labelled placeholder instead of the identity-only
one. Omit `cards` and the placeholder is exactly what it was.

**This tier is the READER, and the divergence from the reference tier is deliberate.** The F#
registry PROJECTS cards out of prop schemas it already holds; nothing here holds a prop schema, so
what landed is the decode side plus the derivations §25.4 states over it. The canonical ENCODER is
here only so a round-trip can be byte-compared against the corpus — a host that never publishes cards
still has to prove it read them faithfully. Do not "unify" this with the renderer's payload-language
registry (fuaran#1107): same vocabulary, same message strings, a different carrier, and the
dependency direction is renderer → schema.

**`@fuaran-ui/conformance` gains a `roundTripContractCard` hook and two legs, both NON-mandatory.**
Every other family's legs are mandatory; these are not, because §25 adoption is a separate bar from
wire conformance (`WIRE_FORMAT.md` §11.0 records it in its own table). A host can be byte-perfect on
the whole node and op vocabulary and hold no card reader at all, and reporting it non-conformant for
that would measure the wrong thing. A host that has not adopted omits the hook and the legs report
`skipped`.

`FixtureKind` and `LegId` are widened, and `CorpusFixture.decoder` gains `contract-card` /
`contract-card-bundle`. Those are exported union types, so a consumer exhaustively switching on one
gains an unhandled case — additive on the wire, source-visible in TypeScript.

### `@fuaran-ui/conformance` 0.22.0 — the teleport family is DECLARED, and deliberately not run (Phase 1589)

The shared corpus gains a teleport fixture family (`WIRE_FORMAT.md` §17.6), so `FixtureKind` is
widened with `teleport-decode` / `teleport-reject` and `CorpusFixture.decoder` gains `teleport`.
Additive, and minor for the same reason the contract-card widening above was: these are exported
union types describing the manifest, so a consumer exhaustively switching on one gains an unhandled
case rather than a break.

**No leg runs over them, and that is structural rather than an oversight.** A teleport decoder is
asynchronous — the bundle is a DEFLATE stream inflated through the platform's own decompressor — and
`runConformance` is synchronous by contract. Giving the kit a teleport leg therefore means an async
runner entry point, which is a change to this package's public shape and its own piece of work; doing
it as a side-effect of landing the corpus family would have been the larger, less reviewable change.
`LegId` is **not** widened here, precisely because there is no leg to name.

What a consumer should read from a report in the meantime: the kit's fixture accounting is over the
legs it runs, and the teleport family is not among them. The family is certified host-side against
the same files (`packages/op-stream/test/teleport.test.ts`), and this repo's self-certification suite
pins the exclusion to exactly those two kinds — so a future family that no leg covers still fails the
accounting rather than slipping through it.

### Recorded breaking change — `@fuaran-ui/ops` 0.20.0, the typed actor on the DAG record (fuaran#1144)

`DagOpRecord.userId: string` becomes `actor: DagActor` — the exported
`{ kind: 'human'; id }` / `{ kind: 'agent'; model; version; id }` union, structurally identical to
`Actor` in `@fuaran-ui/op-stream` and assignable to and from it. It is declared in this package
rather than imported because op-stream depends on ops, not the reverse; importing it would invert the
package dependency to reuse a shape TypeScript already lets the two share structurally.

The canonical wire record changes with it. Top-level keys are Ordinal-sorted, so the trailing
`"userId":"…"` is replaced by a LEADING `"actor":{…}`; the nested actor value is embedded verbatim in
its own pinned member order (`kind` first, then the case fields), exactly as the nested `op` is:

```text
0.19.0  {"hash":…,"op":…,…,"tombstoned":false,"userId":"u1"}
0.20.0  {"actor":{"kind":"human","id":"u1"},"hash":…,"op":…,…,"tombstoned":false}
```

**Why it is breaking beyond the type.** The actor sits inside the F# host's DAG content address, so
typing it re-mints every hash in the shared `wire-format-fixtures/dag/` corpus this package certifies
against — **pre-1144 DAG addresses do not carry forward.** `decodeDagRecord` therefore REFUSES a
pre-1144 `userId` envelope by name instead of lifting it to `human`: a lift would produce a record
carrying a `hash` no host can reproduce, turning a clear refusal at the boundary into a silent
verification failure later. An unknown `kind`, or a case missing one of its fields, is refused for the
same reason rather than defaulted.

`encodeDagRecord` and `decodeDagRecord` keep their signatures; only the record shape moves. Nothing
outside the DAG codec is touched — the Node/TreeOp vocabulary, the linear op-stream chain, and every
non-DAG fixture family are byte-identical to 0.19.0.

### `@fuaran-ui/client` 0.12.0, `@fuaran-ui/mock` 0.12.0, `@fuaran-ui/mcp` 0.12.0 — one generation wire

**Breaking, pre-1.0, and deliberately so: these packages spoke a protocol the generation endpoint
does not serve.** They wrote `{Prompt, CurrentTreeJson, ByokKey, AccessToken, …}` and read
`{TreeJson, Ops, Version}` across a 200/401/422 status map — faithful to the endpoint's published
OpenAPI document, and refused by the endpoint itself, which reads `prompt` / `currentTree`, takes
secrets from HEADERS ONLY, replies `{version, tree, opsApplied, provider, servedModel?, snapshot}`
and refuses with `{error:{code,message,stage?}}` at 400 / 401 / 405 / 422 / 500 / 503. The document
was corrected to describe the deployed surface, and these packages follow it.

**`@fuaran-ui/client`.**

- `toWireBody(args)` takes ONE argument and writes the camelCase body. The secrets parameter is
  gone, because there is no secret member: `FuaranClient` sends the access token as
  `Authorization: Bearer` and the BYOK key as `X-Fuaran-Provider-Key`, and the endpoint refuses a
  body carrying either without reading the value.
- `parseTurnResponse` reads the deployed 200 (an object `tree`, a numeric `opsApplied`) and the one
  nested error envelope at every non-200, keeping the endpoint's own `code` rather than
  synthesising `HTTP_<status>`. The retired PascalCase forms still PARSE — a proxy or mock in front
  of the endpoint may not have moved — but nothing writes them.
- **New:** `generateDetailed` (the result plus `opsApplied` / `provider` / `servedModel` /
  `snapshot`), `CLIENT_CODES`, `isSecureEndpoint`, `parseProducedDetail`, `ProducedDetail`,
  `SnapshotState`, `GenerateOptions`, `GenerateArgs.interactionId`, and four config members:
  `provider`, `timeoutMs`, `allowInsecureEndpoint`, plus the existing `sendBearerHeader` now
  documented as the endpoint's only auth channel.
- **Three new refusals a caller can branch on.** `MALFORMED_RESPONSE` — a 200 with no tree is a
  failure, not a `produced` with `treeJson: ''` that poisons the session's held tree one turn later.
  `INSECURE_ENDPOINT` — a plaintext non-loopback endpoint is refused before the request is built,
  since both credentials ride headers; loopback, `https` and a relative same-origin path are
  admitted, and `allowInsecureEndpoint` is the written-down opt-out. `NETWORK` now carries a FIXED
  message: a fetch error string can quote a URL, a header name or a proxy's internal hostname, and
  this result is routinely rendered straight into the page.
- Every request sets `redirect: 'error'`, so a 307/308 can never re-POST the BYOK key to an origin
  the caller never named.

**`@fuaran-ui/mock`.** It replies in the deployed shape at 200 and in the endpoint's envelope at
every refusal, and it refuses a body carrying a secret exactly as the endpoint does. Three things
that were previously always-200 are now the endpoint's own `400 BAD_REQUEST`: an empty body, an
unparseable body, and a body with no prompt. Six refusals are REQUESTABLE through a `mock:` prompt
marker (`mock:access-denied`, `mock:turn-failed`, `mock:secrets-in-body`, `mock:missing-key`,
`mock:faulted`, `mock:unconfigured`), because a client's error paths are only testable against an
endpoint that can fail and this one cannot fail for the real reasons. `MOCK_SURFACE_VERSION` is
`1.6.0`; `MOCK_PROVIDER` / `MOCK_SERVED_MODEL` are new and deliberately fictional.

**`@fuaran-ui/mcp`.** The emitted `server/fuaranProxy.ts` sends the credentials as headers, rebuilds
the forwarded body rather than spreading the caller's object, sets `redirect: 'error'`, and — new —
authorises the caller, caps prompt length and rate-limits per caller before spending anything. Its
`proxyFuaranRequest` therefore takes a second argument (the caller key). The emitted F#/Fable panel
moves to the same wire, and stays byte-identical to the F# CLI's copy of the template.

### `@fuaran-ui/renderer-server` — the strict-CSP render mode (Phase 1545)

Inline style is the last CSP directive a host serving this renderer could not close: it sets a `style` attribute for the seven slots whose value is genuinely continuous, so every deploying host has had to ship `style-src 'unsafe-inline'`. Under a policy that otherwise forbids everything, inline-style CSS is the remaining exfiltration channel — an injected style attribute reads the document with attribute selectors and leaks what it finds through a background URL.

A render therefore carries a **posture**. `permissiveCsp` is the default at every entry point and is **byte-for-byte the emission this renderer has always produced**; `strictCsp(nonce)` is reached BY NAME and emits no `style` attribute anywhere — each continuous declaration becomes a generated class whose rule rides one nonce-bearing `<style>` element, returned AHEAD of the body fragment.

Additive throughout: one new optional field on `RenderToHtmlOptions` (`csp`), a new `./csp` surface re-exported from the package root, and **no change to any emitted byte for a host that supplies no posture**. A tree carrying no continuous value generates no `<style>` element at all, so the mode costs such a document nothing even under `strictCsp`.

| New export                                               | What it is                                                                                                                                                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CspMode`, `permissiveCsp`, `strictCsp`                  | The posture and its two constructors. The host mints the nonce per response and puts the same value in its own header; nothing here generates one, because a nonce the document could derive is a nonce an attacker can derive. |
| `declarations`, `Declaration`, `declarationText`         | The canonical CSS pairs per slot, and their text.                                                                                                                                                                               |
| `generatedClass`, `CLASS_ROOT`                           | The derivation: FNV-1a over node id + slot + declarations, under the reserved `fuaran-csp-` root.                                                                                                                               |
| `StyleCollector`, `stylesheetText`, `isCollectableValue` | The per-render accumulator, the rule renderer, and the raw-`<style>`-content floor.                                                                                                                                             |
| `styleSrcDirective`                                      | The host's half in one call — `style-src 'self' 'nonce-…'`, no `'unsafe-inline'`.                                                                                                                                               |

**The generated class name is a property of the DOCUMENT, not of the host that rendered it.** `declarations` reproduces the F# reference renderer's spelling exactly — including `toFixed(6)`, which is what its `sprintf "%f"` produces — even where this renderer's own permissive emission has always formatted the same number differently (its progress fill writes `width:50%` where the canonical form is `width:50.000000%`). The canonical pairs are the HASH INPUT and nothing this package emits, so following one spelling costs no byte here and buys a class name two hosts agree on. `test/strictCsp.test.ts` pins the exact strings the reference host's own suite pins for the same trees, so a drift on either side reddens exactly one suite and names the class it now produces.

**The collected stylesheet is a raw-`<style>`-content sink, and it carries a floor the shared emission grammar does not.** `isSafeCssValue` denies `;`, `{`, `}`, `\` and the C0 range — but not `<`, which is correct for an attribute value (`escapeAttr` handles it) and wrong for element content, where the HTML parser looks for `</style` before any CSS parser reads the text. `isCollectableValue` refuses `<` and `>` on top of the shared grammar. A declaration that fails is dropped and its class registers no rule, so the element keeps a class that styles nothing — which is what a refused value should look like, and the emission site has already marked the refusal in the document.

**What the mode does not claim.** It says nothing about `@fuaran-ui/renderer`, the React client tier, which is untouched by this phase — a document served under a strict posture and hydrated by that tier will have its style attributes written back. It says nothing about a host's own `<head>`, or about CSS a host injects itself. And it narrows nothing on the wire: no decoder refuses anything it accepted before.

### Recorded breaking change — `@fuaran-ui/ops` 0.26.0, `MAX_EXPR_NODES` reaches a pipeline's own expressions (fuaran#1662)

Breaking by the widest of the wire tests in the list above — **an input that decoded now does not**. No exported type, signature or member moves, and `MAX_EXPR_NODES` does not change value; what changes is its SCOPE, and therefore the answer `decodeNode` gives to a document that was inside the limit only because the limit did not look there.

`MAX_EXPR_NODES` (512) bounded a `Binding.Expr`'s expression, and [`WIRE_FORMAT.md` §21.8](../fuaran-dotnet/docs/WIRE_FORMAT.md) declared the expression a `Binding.Transform` PIPELINE embeds — a `derive` step's `expr`, a `filter` step's `pred` — to be deliberately outside it. Both reach the same evaluator, so that exclusion was a documented way to move an expression out from under the bound by wrapping it in a Transform: this decoder accepted a 513-node `derive` expression, including the `param`-leafed shape it refuses at 513 as a `Binding.Expr`. §21.8 is amended and the exclusion is withdrawn — a stated exclusion on the one surface an expression can be moved to is not a scope, it is a bypass.

`decodeBinding`'s `Transform` arm now checks each embedded expression against the SAME budget, at decode, immediately after the pipeline decodes and before `params`, and returns `LIMIT_EXCEEDED` at that step's own member path (`$.kind.source.pipeline[2].pred`) so an author is told which STEP to come back under. `exprAdmissible`'s traversal was split out as `scanExpr` to share it: the previous walk short-circuited on `sawCol`, which on a pipeline expression — where a `col` is perfectly ordinary — would UNDER-count and admit the bypass. `exprAdmissible` is now a thin verdict over `scanExpr` with its refusal order unchanged, so `Binding.Expr`'s behaviour does not move.

**Refused outright, with no profile boundary and no grandfathering**, because §21.2 rules 1 and 2 admit no second acceptance class and the format's one host-narrowing mechanism (§23) is a NARROWING that never appears on the wire. The affected shape is named rather than estimated away: a document that stops decoding carries more than 512 `ColExpr` nodes in ONE pipeline step's expression, which is the blow-up the limit exists to refuse and not a shape an author writes.

Certified by `limit-expr-nodes-pipeline-at-max` — the at-the-bound accept, which this decoder must still take, since rule 1 is symmetric with rule 2 — and the three `reject-limit-expr-nodes-*` vectors, the third of them the bypass itself. **The number does not move**: `@fuaran-ui/ops` 0.26.0 is ahead of the newest tag and unreleased, so this rides it.

### Recorded breaking change — `@fuaran-ui/ops` 0.26.0, `Skeleton.rows` is bounded (fuaran#1666)

Breaking by the same test as the section above — **an input that decoded now does not**. No exported type, signature or member moves; a new `MAX_SKELETON_ROWS` (10 000) is added to `@fuaran-ui/schema`'s limits, and `decodeNode` refuses a `Skeleton` past it.

[`WIRE_FORMAT.md` §21.9](../fuaran-dotnet/docs/WIRE_FORMAT.md) states the bound, and the reason it is a §21 RESOURCE limit rather than a §7.1 slot narrowing is the whole of the change. §7.1 says what a typed integer slot may HOLD, and `2147483647` is finite, fraction-free and inside signed 32-bit, so §7.1 admits it. What no host can do is RENDER it: one placeholder row is emitted per count, so `{"$type":"Skeleton","rows":100000000}` is a document inside every other limit — a handful of bytes, one node, three JSON levels — that names a hundred million rendered rows. That is §21.8's own argument at a different slot, which is why it is stated in §21's vocabulary and inherits it: `LIMIT_EXCEEDED`, the §6 envelope, refused on the way down.

The check sits in `decodeSkeletonSpec` **after** the §7.1 integer read and never before it, so the two rules compose in a stated order and the codes stay distinct: a `1e10` value is still `WRONG_TYPE` (the slot cannot hold it), and a 32-bit-valid `2147483647` is `LIMIT_EXCEEDED` at `$.kind.rows` (the slot can hold it; the format will not carry the work it names). The bound is an UPPER bound only — a negative row count is an authoring defect, not a resource breach, and reporting it as one would be the actively-wrong diagnosis §21.2 rule 2 forbids.

Certified by `limit-skeleton-rows-at-max` — the at-the-bound accept this decoder must still take, rule 1 being symmetric with rule 2 — and `reject-limit-skeleton-rows`, whose value is the 32-bit maximum rather than `10 001` so that the vector pins the §7.1/§21 seam and not merely the arithmetic. **The number does not move**: `@fuaran-ui/ops` 0.26.0 is ahead of the newest tag and unreleased, so this rides it.

### `@fuaran-ui/renderer` 0.23.0 and `@fuaran-ui/renderer-server` 0.21.0 — the accessible name resolves through the scalar arm, and an i18n argument may carry a binding (fuaran#1661, fuaran#1665)

Two behaviour changes on the rendered output, both additive to the prop shapes and neither moving an exported signature — so a minor on each tier, recorded here because the versions they land on (`renderer` 0.22.0, `renderer-server` 0.20.0) were already PUBLISHED and a behaviour change may not ride a published slot.

**`accessibility.label` reads the 1x1 result cell (fuaran#1665).** The slot resolved through `tryResolve`, whose `Transform` arm is ROW-shaped; on an erased host `unbox` is the identity, so the rows array reached the attribute and both tiers emitted `aria-label="[object Object]"` for the one wire spelling of "name this region after what is in it". `tryResolveScalarText` reads the cell through the same coercion every other text slot uses. **Every other binding case resolves exactly as before, so no shipped document changes what it renders** — what changes is the one spelling that rendered wrongly on five hosts, each wrongly in its own way, with every conformance gate green. Certified by the corpus fixture `nodes/a11y-wrapper-transform-label` and the `behaviour` vectors in the corpus's `a11y-contract.json`, which both tiers now READ rather than restate: the hand-written expectation table was the arrangement that let one slot resolve five different ways undetected.

**A `TextSource.I18n` argument may be a binding (fuaran#1661).** An argument that is a `Static` carrying a value — the bare wire form every pre-1661 document decodes to — projects through exactly the rule this slot used before, **so no existing caption changes a character**. Any other arm resolves through the same store-reading path, and an unresolvable one substitutes the empty string rather than leaving `{name}` visible mid-sentence, which is the `Bound` arm's degradation one level down.

Neither change narrows the wire: no decoder refuses anything it accepted before, and a consumer that adopts either tier needs no source edit.

### Recorded breaking change — `@fuaran-ui/renderer` 0.23.0 and `@fuaran-ui/renderer-server` 0.21.0, `Range`'s class names join the F# vocabulary (fuaran#1670)

Breaking by this document's own test for the renderer packages — **a rendered class name changes** — and by nothing else: no exported type, signature, prop or member moves, no wire byte moves, and no other kind's markup is touched.

Both renderers emitted `fuaran-form-range` / `-min` / `-sep` / `-max` for `FormFieldKind.Range`, where the F# reference renderer emits `fuaran-field-range` / `-min` / `-sep` / `-max` for the same case. The class-name vocabulary is **parity-locked** with that reference — this document says so twice, once per renderer package — so this was a standing violation rather than a second dialect, and it had a consequence beyond tidiness: the packaged reference CSS, which is a byte-copy of the F# tier's canonical sheet, styles `fuaran-field-range*` and nothing else. The old names were therefore not merely divergent, they were **unstyled**: one document rendered an unstyled pair control here and a styled one there.

It surfaced from the other end. The `DateRange` arm deliberately used the F# spelling when it landed, because parity is the stated mandate — which left this tier internally inconsistent between its two pair controls until now.

**The reference host is unchanged, and that is the landing order rather than a coincidence:** it already emitted the target vocabulary, so `fuaran-dotnet` needed no edit, its `Theme.vocabularyFingerprint` does not move, and `-- Css` rewrote no tier stylesheet copy. **Consumer CSS or DOM queries selecting `fuaran-form-range*` must be updated**; there is no compatibility alias, because a second name for one control is the condition this change exists to end.

**The numbers RIDE rather than advance.** Both packages stood at their tagged versions when this work began, and the section above moved them to 0.23.0 / 0.21.0 first — untagged, and already carrying the breaking-on-rendered-output class this change is. Under the draft-slot rule a change of that same class rides the standing draft rather than minting a second number for one release.

_What this does NOT close, stated so it is not read as closed._ A filter chip in this tier renders through the shared form-control renderer, so a `Range` chip now emits `fuaran-field-range*` inside a `fuaran-filter` label where the F# tier's separate filter renderer emits `fuaran-filter-range*`. That divergence is structural — two render paths in one tier versus one in the other — and predates this change in a different spelling; it is recorded here rather than half-fixed under a class-rename.

### Recorded change — `@fuaran-ui/charts` 0.14.1, the chart extents fold instead of spreading (fuaran#1670)

A behavioural fix with **no surface change**: no export moves, and every `chart-lowering/*` and `sparkline-lowering/*` golden is byte-identical either side.

Three extent computations took `Math.min(...xs)` / `Math.max(...xs)` where the reference (`Fuaran.UI.Charts`) takes `Array.min` / `List.min` — the temporal domain's `days`, the value domain's `values`, and Scatter's `xValues`. They now use one shared `<` / `>` comparison fold, the same shape Phase 1099 gave `tryLowerSparkline`.

**The defect this actually fixes is the spread's argument-count ceiling, not NaN propagation**, and the distinction is worth recording because the bundle that filed it assumed the opposite. A spread passes one argument per element and every engine has a call-frame limit — measured at roughly 125 000 on Node 25 — so a chart whose value domain is rows × series threw `RangeError: Maximum call stack size exceeded` out of a pure lowering, taking the whole render with it. A sparkline's series never approaches that; a 20 000-row seven-series chart does. `test/chart-extent.test.ts` carries one vector per site, each of which fails with that `RangeError` against the previous code and passes against this one.

The NaN half of the rule is matched too, and is **currently unobservable** at all three sites: every contributor is already guarded — `numericOf`'s non-finite clamp on each series cell, the `Number.isFinite` filter on a `ReferenceLine`, the same on both ends of a `ValueRange` band. That is why no corpus golden discriminates it here, and the same test file pins those three guards so that relaxing one is what goes red. The fold is what makes such a relaxation safe rather than a cross-host divergence.

### The author direction is a stability class of its own (fuaran#1695)

**A widening of an author-facing in-memory type is a BREAKING change for `@fuaran-ui/ui` consumers even when not one wire byte moves, and it advances the version accordingly.** Stated as its own rule because the ordinary tests for a breaking change — does a decoder refuse something it accepted, does an encoder emit different bytes, does an exported signature move — all answer NO for this class, and answered no for the instance below while it was breaking a real consumer.

**The motivating instance: `@fuaran-ui/schema` 0.22.0 in the v0.26.0 release (fuaran#1661).** `TextSource.I18n.args` widened from a bare-value bag to `Readonly<Record<string, Binding<JsonValue>>>`. A `Static` argument carrying a value encodes BARE (`WIRE_FORMAT.md` §5), so every document ever emitted stayed byte-identical, the whole conformance corpus round-tripped, 4,795 tests passed, and the release shipped. Two days later a consumer that CONSTRUCTS a tree rather than decoding one — the only author-direction consumer known to this project — broke on the pin bump, and broke as a throw from inside `encode.ts` (`unreachable case 1908`) rather than as anything naming the slot that had changed.

**Why the suite could not see it, structurally.** Every conformance leg ran wire, `decode`, `encode`, which verifies the decoder and the encoder against each other; the decoder produces the new form and the encoder consumes it, so the pair agrees at every step whatever the form is. Nothing in the repository built a value of that type BY HAND. That gap is now closed by the author-direction leg in `@fuaran-ui/conformance` (`test/author-direction.test.ts` + `test/reauthor.ts`): every node fixture is decoded, rebuilt through the `@fuaran-ui/ui` surface, re-encoded and required to be byte-identical, with the rebuild written against the authoring types — so the same widening now fails to COMPILE, naming the argument slot, before any byte comparison is reached. Its two refusal covers pin the reproduced shapes: a raw `{"$type":"State"}` where a `Binding` belongs, and a bare integer literal — the arm whose bare re-encode is what let the pre-widening reading round-trip by accident.

**What a consumer must do about such a change:** read the section for the version, and expect to edit construction sites even when nothing they emit changes. **What a producer must do:** treat "the bytes are unchanged" as saying nothing about this class, and record the change here under the package whose author surface moved.

### Recorded breaking change — `@fuaran-ui/ui` 0.21.0, the widened i18n argument reaches the author surface (fuaran#1661, fuaran#1695)

`@fuaran-ui/ui` re-exports the whole `@fuaran-ui/schema` surface, so the widening above is part of what this package presents to an author — and `ui` **was not republished in the v0.26.0 release**: its version did not move, so the publish loop skipped it and the registry still serves 0.20.0, whose `TextSource` is the pre-1661 one and whose `@fuaran-ui/schema` peer range is `^0.21.0`, a range that excludes the 0.22.0 that same release published and a hard install failure under `strict-peer-dependencies`.

0.21.0 is that republish. **No source in `packages/ui` changes**; what changes is which `@fuaran-ui/schema` the published package carries and declares. A consumer authoring a `TextSource.I18n` must spell each argument as a `Binding` — `binding.static(1908)` for a literal, which encodes bare and is byte-identical to what it wrote before.

_A note on the number._ A patch would have corrected the peer range and understated the change: the type an author must construct is different, which is the class the section above defines. Pre-1.0, per this document's own caveat, that is a minor.

**The registry set is checked at release time from now on.** [`dev-scripts/check-peer-ranges.mjs`](dev-scripts/check-peer-ranges.mjs), wired into [`publish.yml`](.github/workflows/publish.yml) ahead of the pack step, resolves every `@fuaran-ui/*` range against the versions the same run produces — the PUBLISHED range for a package the run will skip, the workspace range for one it will publish — and refuses the release when a range is unsatisfiable, naming the packages to bump. Its `--self-test` mode proves the verdict offline in the ordinary gate, including this exact pair, so the lookup cannot rot into always-green.

**Seven packages stand in that state today and are NOT cleared here**, because each is a version bump in a package this change does not otherwise touch: `@fuaran-ui/cli` 0.11.0, `@fuaran-ui/client` 0.12.0, `@fuaran-ui/mcp` 0.12.0, `@fuaran-ui/op-stream` 0.11.0, `@fuaran-ui/react` 0.12.0, `@fuaran-ui/renderer` 0.23.0 and `@fuaran-ui/theme-manifest` 0.11.0 each sit on the registry declaring a range that excludes a version the next release will publish. `renderer` is the newest and shows the mechanism plainly: it was published in v0.26.0 with `@fuaran-ui/ai-tools` `^0.12.0`, and `ai-tools` has since advanced to 0.13.0 in the workspace. **The next release tag must bump them**, or the check will refuse it — which is the check working, and is the first time this drift has been measurable at all.

### Recorded release-consistency bumps — 0.27.0 release set (fuaran#1695)

The section above names seven packages sitting on the registry with ranges that exclude versions the next release publishes, and says the next release tag must bump them. **This is that bump.** Six remain: `@fuaran-ui/renderer` left the list on its own account when fuaran#1670 advanced it to 0.24.0, which is the mechanism working — a package that is republished for any reason carries ranges regenerated from `workspace:^`.

**The remedy is a version bump and can only be a version bump.** Each of these ranges was generated at ITS package's pack time from `workspace:^`; the range in the registry's copy of the manifest is not editable, and the workspace's `workspace:^` is already correct. The only way to put a satisfiable range in front of a consumer is to publish the package again.

**The class is decided per package, from what has actually changed since the commit that set its current version — not from the fact that a bump is needed.** A bump forced by a peer's movement does not license a minor, and a package whose own surface moved does not get a patch because the release is about ranges.

| Package                     | From → to       | Class                               | What changed since its current version was set                                                                                                                                                            |
| --------------------------- | --------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@fuaran-ui/cli`            | 0.11.0 → 0.11.1 | patch                               | Nothing. No source, test, README or manifest edit. The tarball differs only in the regenerated `@fuaran-ui/mcp` and `@fuaran-ui/client` ranges.                                                           |
| `@fuaran-ui/client`         | 0.12.0 → 0.12.1 | patch                               | A formatting pass over `README.md`. Nothing under `src/`.                                                                                                                                                 |
| `@fuaran-ui/mcp`            | 0.12.0 → 0.13.0 | **minor, and breaking** — see below | A new `inspect` tool on the public surface, a new `@fuaran-ui/ai-tools` dependency, a per-elicitation nonce through the elicitation server, and a required parameter added to an exported function.       |
| `@fuaran-ui/op-stream`      | 0.11.0 → 0.11.1 | patch                               | Only `test/` — the teleport family certified against the corpus (fuaran#1589) and a record widening carried into the test trees. Test-only surface is outside semver here, per _Unstable surfaces_ above. |
| `@fuaran-ui/react`          | 0.12.0 → 0.12.1 | patch                               | A behavioural fix inside `useFuaranGenerate` with no export, signature or prop change — the `@fuaran-ui/charts` 0.14.1 class. See below.                                                                  |
| `@fuaran-ui/theme-manifest` | 0.11.0 → 0.11.1 | patch                               | Nothing. As `cli`.                                                                                                                                                                                        |

**Why the author-direction class does not make these minors.** `@fuaran-ui/schema` has moved 0.20.0 → 0.23.0 since some of these were published, carrying the widening the section above records as breaking for `@fuaran-ui/ui`. That argument turned on `ui` re-exporting the whole schema surface, so the widened type is part of what `ui` itself presents to an author. **None of these six re-exports it** — there is no `export *` from `@fuaran-ui/schema` in any of their entry points, and for five of the six `schema` is a PEER dependency, which the consumer resolves and constructs against directly. A consumer of these packages meets the widened type through its own `schema` pin, at whatever version that pin names, exactly as it did before. The distinction is the point of the author-direction rule rather than an exception to it: the class attaches to the package whose author surface moved.

#### Recorded breaking change — `@fuaran-ui/mcp` 0.13.0, `buildAnswerPage` takes the nonce (fuaran#1652)

`buildAnswerPage(env)` became `buildAnswerPage(env, nonce)` — a required second parameter on an exported function, so a caller passing one argument stops compiling. Breaking by the ordinary test, and recorded here rather than folded into the release-consistency table because a consumer must act.

**That change landed against a PUBLISHED 0.12.0 without advancing the number**, which is the state this bump corrects. It is the same shape as the drift the peer-range check exists to catch, arriving through a different door: the check measures ranges between packages and cannot see a signature move inside one. Worth stating plainly rather than quietly fixing, because the two together say what "the registry set is checked at release time" does and does not cover.

The nonce itself is the reason for the parameter: a per-elicitation 128-bit value the hosted page carries and a POST to `/resolve` or `/decline` must present in `x-fuaran-nonce`, which is the one of that server's three checks that does not depend on browser behaviour. `ElicitationServerHandle` gained a `nonce` member alongside it — additive, since a caller reads that record rather than constructing it.

The rest of `mcp`'s growth is additive: `runInspect`, `UNTRUSTED_TEXT_OBLIGATION` and the `InspectArgs` / `InspectResult` / `UntrustedTextEntry` types are new exports carrying the untrusted-text obligation into the agent snapshot (fuaran#1547), and `@fuaran-ui/ai-tools` becomes a dependency of this package for it. Pre-1.0, per the versioning caveat below, a breaking change is a minor — so the additive growth and the break land on one number.

#### `@fuaran-ui/react` 0.12.1 — a turn that resolves late no longer writes hook state (fuaran#1652)

`useFuaranGenerate` now carries two guards over the gap between issuing a turn and its result arriving: a sequence number each turn captures when it is issued, and a mounted flag. A result whose captured sequence is no longer current is stale — the caller issued another turn while it was in flight — and a stale or post-unmount result no longer folds into hook state. `reset` bumps the counter, which is the same statement as "nothing outstanding may still land".

**The result is still RETURNED to its caller unchanged.** The guards decide what the hook's own state does, never what the caller is told; a turn that genuinely happened is not swallowed. No export, signature or prop moves, so this is a patch on the `@fuaran-ui/charts` 0.14.1 reading: a behavioural fix with no surface change. What a consumer gains is that two turns resolving out of order can no longer leave the hook holding the first one's tree while the caller believes it is looking at the second's.

### Recorded breaking change — `@fuaran-ui/renderer` 0.25.0 and `@fuaran-ui/renderer-server` 0.23.0, a bare `State` resolves to NOTHING (fuaran#1690)

`WIRE_FORMAT.md` gains §24.8 — the undeclared half of §24's declared-default rule — and both tiers' `resolve` moves onto it: a `Binding.State` carrying no declared `defaultValue`, at a key nothing has written and §24.4 has not seeded, is **UNRESOLVED**. It used to be `{ kind: 'Resolved', value: binding.defaultValue }` unconditionally, which for a bare `State` is a resolved `undefined`.

**What a consumer meets is the literal string `undefined` leaving the output.** At a text slot the runtime stringified that resolved nothing, so `undefined` reached the DOM and the SSR markup; at a numeric slot it read as a value rather than as absence. Both now render the slot's ordinary unresolved state — the em-dash at a `Metric`, the empty string at a text slot, the empty state at a collection — and a node whose `visible` predicate is a bare `State` renders where a fabricated falsy value could have removed it.

**Both tiers move in one change-set, necessarily.** A server that resolved differently from the client it hands over to is a hydration mismatch, so this is one statement about two packages rather than two changes that happen to agree.

**`@fuaran-ui/schema` 0.24.0 carries the predicate the three seams share.** `stateDefaultDeclared` is an additive export: the one definition of "does this `State` declare a default", read by the encoder (which member to emit, §5's absent-default posture) and by both resolvers (whether an unwritten slot has a default to fall back to). It reads `defaultDeclared` and not just the value, because `defaultValue` carries the slot's typed placeholder whether or not the document said anything — the pair Phase 1656 introduced for exactly this reason. Three copies of a predicate whose whole contract is that they agree is a shape this family has shipped a defect in before; `@fuaran-ui/ops` swaps its own copy for the shared one, changing no byte it emits. That swap was cut as an 0.27.1 patch and **never published**: fuaran#1821 landed on the same untagged slot with a wire change of a higher class and advanced it, so 0.28.0 is the version a consumer gets it on.

**What certifies it.** `packages/renderer-server/test/bareStateResolution.test.ts`, which asserts both tiers' resolvers and the rendered markup, and whose go-red is measured: restoring the old arm fails it with `expected { kind: 'Resolved', value: undefined }` and with `undefined` present in the markup. The corpus's render-text family pins the same rule as `bare-state-numeric-slot-unresolved`; neither `@fuaran-ui` renderer has a reader for that family, which is why the pin lives here.

### `@fuaran-ui/theme-manifest` 0.12.0 — the manifest gains an ENCODER (fuaran#1729)

`@fuaran-ui/theme-manifest` exports `encodeManifest(m: ThemeManifest): string`. The package shipped
`decodeManifest` / `manifestFromJson`, the three projectors and `merge` and **no encoder of any
spelling**, so a brand override merged in the browser could not be sent back to a server or
persisted, and the tier could not prove a decoded manifest re-encodes to its bytes.

**The bytes are not this tier's to choose.** `fuaran-rs` is the first host to emit a theme manifest
(Phase 1725), and its literals in `fuaran-rs/tests/manifest.rs` are the portable oracle every later
host is held to. `packages/theme-manifest/test/encode.test.ts` copies them VERBATIM — the sample
manifest's bytes, the projected manifest's bytes, the omit-at-default cases and the three model
states the wire cannot carry — rather than recording them from a run here, because a byte pin whose
recorder is the code under test pins nothing. Read a disagreement as a wire-format question for
every host at once, not as a fixture refresh.

**What it emits.** Always the Fuaran wrapper shape, never a bare DTCG tree: a top-level `tokens` key
is what selects the wrapper branch at decode, so omitting it when empty would read back as vanilla
DTCG and silently discard meta, roles and invariants — which is why the empty manifest is
`{"tokens":{}}` and not `{}`. Every member the decoder tolerates the absence of is omitted at its
default (an empty `$type`, a `DEFAULT_WEIGHT` invariant, an anonymous role binding), so a projected
manifest does not carry a page of empty strings. The round trip is stated precisely on
`encodeManifest`'s own doc comment: an exact model identity for any manifest the decoder produced,
and a FIXPOINT for a projector or `merge` result, whose first-appearance token order the wire's
sorted order normalises while preserving the token set.

**`@fuaran-ui/ops` joins `@fuaran-ui/schema` as a peer dependency**, for `renderAstCanonical` — the
renderer the op-stream and wire codecs already emit through. A canonical renderer local to this
package would be a second one in the tier, which is drift by construction; the `emits canonical
JSON` pin is the host-neutral half of the claim, and the one a sibling host can check without
agreeing with this tier about anything else.

**It did NOT ride a draft — 0.11.1 was the TAGGED version** (`v0.27.0` published it), so the release
gesture advances `@fuaran-ui/theme-manifest` to **0.12.0**: the surface grows. `@fuaran-ui/style-observer`
**0.11.1** is the bump beside it, per the release-consistency rule — the 0.11.0 npm serves declares
`@fuaran-ui/theme-manifest` `^0.11.0` (the range recorded here as `^0.11.1` when this was written was
the workspace's, not the registry's; either spelling excludes 0.12.0). Both belong to the release
sweep rather than to this change, which is why bumping here in isolation would have put
`dev-scripts/check-peer-ranges.mjs` into exactly the unsatisfiable-set failure it exists to catch.
Both land in the 0.28.0 release set recorded below.

### Recorded breaking change — `@fuaran-ui/ops` 0.28.0, the dataframe algebra spells its column members out (fuaran#1821)

**Breaking by the wire test in the list above — "removing or retyping an emitted field".** Three
members of the dataframe algebra change the name they are EMITTED under, so every document this
encoder writes that carries a `project` step, a sort key or a window's frame ordering has different
bytes at 0.28.0 than at 0.27.0:

| Site                                         | 0.27.0 | 0.28.0    | decode alias kept |
| -------------------------------------------- | ------ | --------- | ----------------- |
| a `project` step's rename list               | `cols` | `columns` | `cols`            |
| a sort key                                   | `col`  | `column`  | `col`             |
| a window's frame-ordering entry (same shape) | `col`  | `column`  | `col`             |

The rule it implements is the 0.28.0 substrate one: a wire member whose only honest name is "the
column" or "the columns" is spelled out in full and never abbreviated. `decodeOp` / `decodeNode`
**accept either spelling** through `cFieldAliased`, and **refuse a document that gives both** as the
same ambiguity every other aliased member of this algebra already refuses. So reading is widened,
never narrowed; what moves is what this host WRITES.

**What it costs a consumer.** A decoder that predates the rename — this package at ≤ 0.27.0, or any
sibling host not yet on the 0.28.0 substrate — refuses a `project` step emitted by 0.28.0, as a
missing `cols` field. The two halves differ here and the difference is worth knowing: the sort-key
site is a POLARITY SWAP, since fuaran-core#92 already admitted `column` as an alias of `col`, so a
host carrying that alias reads the new spelling unchanged; the `project` site is genuinely new — it
read a plain `cols`, so `columns` was a missing field there and the both-present ambiguity had no
refusal at all. Upgrade the readers before the writers, which the kept aliases are what make
possible.

**No exported type or signature moves, and the MODEL fields keep their names.** `SortKey.col` and the
`project` case's `cols` are this package's published interface; renaming them would break every
consumer's construction sites to say nothing new on the wire. The doc comments in
`@fuaran-ui/schema`'s `compute.ts` now state the wire spelling beside each one, so the divergence is
deliberate and findable rather than a discrepancy someone will later "fix". This is therefore NOT the
author-direction class recorded above — nothing an author constructs changes shape.

**Deliberately not touched**, and pinned by fixtures that did not move: the `col` EXPRESSION `$type`
tag, which names a kind of expression rather than a column; and the Grid / Masonry box-layout `cols`
integer, a column COUNT outside this algebra, where `cols` stays canonical and `columns` stays its
alias — the opposite direction, through the node-layer `fieldAliased`, which lets the canonical win
rather than refusing. `ColPair`'s `a` / `b` name a POSITION in a pair, which is why the rule does not
reach them either.

**Why the number is 0.28.0 and not 0.27.2.** 0.27.1 was a DRAFT — cut by fuaran#1690, never
published, and carrying a patch (the `stateDefaultDeclared` swap, which moved no emitted byte). A
change of a higher class than the draft already carries advances it rather than riding it, per the
versioning policy below: the number is what tells a consumer what adopting it costs, and a patch
number over a change of emitted bytes says the wrong thing. Pre-1.0, per this document's caveat, a
breaking change is a minor.

**What certifies it.** The corpus families, which are the cross-host oracle for all three sites — the
bundled snapshot re-syncs to authority `14fa1db`, carrying the renamed fixtures plus
`lenient/lenient-transform-column-member-legacy` (the pre-rename spelling still decoding) and the two
both-present refusals, `reject/reject-transform-project-columns-and-cols` and
`reject/reject-transform-sort-key-column-and-col`. `@fuaran-ui/conformance` 0.25.0 is the bundled
corpus that carries them.

### Recorded release-consistency bumps — 0.28.0 release set (fuaran#1690, fuaran#1729, fuaran#1821)

The `v0.27.0` tag left published packages declaring `@fuaran-ui/*` ranges that the versions this
release publishes fall outside, and the publish workflow SKIPS a package whose version has not moved
— so their registry manifests would keep those ranges in front of consumers. **The remedy is a
version bump and can only be a version bump**: each range was generated from `workspace:^` at ITS
package's pack time and is not editable in place.

**The class is decided per package, from what has actually changed since the commit that set its
current version — not from the fact that a bump is needed.**

| Package                     | From → to       | Class     | What changed since its current version was set                                                                                                                   |
| --------------------------- | --------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@fuaran-ui/ai-tools`       | 0.13.0 → 0.13.1 | patch     | Only `test/` — an introspection test. Test-only surface is outside semver here. The tarball otherwise differs only in the regenerated `@fuaran-ui/schema` range. |
| `@fuaran-ui/charts`         | 0.14.1 → 0.14.2 | patch     | Nothing. No source, test, README or manifest edit. The tarball differs only in the regenerated `@fuaran-ui/ops` and `@fuaran-ui/schema` ranges.                  |
| `@fuaran-ui/client`         | 0.12.1 → 0.12.2 | patch     | Nothing, as `charts` — here for `ops`, `schema` and `renderer`.                                                                                                  |
| `@fuaran-ui/mcp`            | 0.13.0 → 0.13.1 | patch     | Nothing, as `charts` — here for `ops`, `schema` and `renderer-server`.                                                                                           |
| `@fuaran-ui/op-stream`      | 0.11.1 → 0.11.2 | patch     | Nothing, as `charts` — here for `ops` and `schema`.                                                                                                              |
| `@fuaran-ui/react`          | 0.12.1 → 0.12.2 | patch     | Nothing, as `charts` — here for `schema` and `renderer`.                                                                                                         |
| `@fuaran-ui/style-observer` | 0.11.0 → 0.11.1 | patch     | Only `test/`. The regenerated range is `@fuaran-ui/theme-manifest`, whose 0.12.0 falls outside the published `^0.11.0`.                                          |
| `@fuaran-ui/ui`             | 0.21.0 → 0.22.0 | **minor** | Nothing under `packages/ui` — and still a minor. See below.                                                                                                      |

**Why `ui` is the one minor in that table.** It is the only package in the set whose entry point
carries `export * from '@fuaran-ui/schema'`, so `@fuaran-ui/schema` 0.24.0's additive
`stateDefaultDeclared` is part of what THIS package presents to an author: its exported surface grows
even though no file under `packages/ui` moved. That is the same distinction the 0.27.0 table drew
when it kept six packages at patch — the class attaches to the package whose author surface moved,
and for the seven above the widened `schema` is reached through the consumer's own peer pin, at
whatever version that pin names.

**`@fuaran-ui/cli` is deliberately NOT bumped**, stated because an absence is otherwise
indistinguishable from an oversight: its published ranges are `@fuaran-ui/client` `^0.12.1` and
`@fuaran-ui/mcp` `^0.13.0`, and both of those bumps stay inside their carets. `@fuaran-ui/mock`,
`@fuaran-ui/layout-observer`, `@fuaran-ui/telemetry`, `@fuaran-ui/validator` and the two defensive
placeholders declare no `@fuaran-ui/*` range at all and are likewise unmoved.

**Riding their drafts, unchanged by this sweep**: `@fuaran-ui/schema` 0.24.0, `@fuaran-ui/renderer`
0.25.0, `@fuaran-ui/renderer-server` 0.23.0 and `@fuaran-ui/conformance` 0.25.0 were each cut after
`v0.27.0` and never published, so they carry their own sections above and fuaran#1821's additions to
them — doc comments in `schema`, rendered-output snapshots in `renderer`, the bundled corpus in
`conformance` — ride those numbers rather than advancing them.

**Verified against the registry before the tag**, which is the check's whole point:
`node dev-scripts/check-peer-ranges.mjs` reports OK over 21 publishable packages, 7 of them already on
the registry and checked against their PUBLISHED ranges.

### `@fuaran-ui/style-observer` 0.11.2 — palette attribution follows the canonical token-path order (Phase 1840)

**Released in `v0.29.0`** — `v0.28.0` published 0.11.1; this advanced it to 0.11.2.

**What moved.** `verifyUsageBudgets` attributes a node's rendered fill to ONE palette token — the
first colour token whose value matches — and it used to iterate the tokens in the order
`@fuaran-ui/theme-manifest`'s decoder yields them, which is DOCUMENT order. It now iterates them in
**canonical token-path order**, the ruling Phase 1727 recorded in the theme-manifest contract text:
paths compare segment by segment, a shorter prefix first, each segment by Unicode code point. So when
a manifest declares two same-valued colour tokens (an alias, say), the fill is attributed to the
path-first one, whatever order the file declares them in. Two details are deliberate: the order is
segment-wise, not a sort of the dotted string (`color.brand.base` precedes `color.brand-alt` although
`-` sorts before `.` as a character), and a segment compares by code point, not by JavaScript's
default UTF-16 code-unit comparison, which would put a supplementary-plane character ahead of
U+E000–U+FFFF where every other host puts it after. The decoder is unchanged — it still preserves
document order, which a projection consumer may rely on — so the ordering lives at the attribution
site, the same shape the F# reference and Python hosts took.

**What it costs a consumer.** Nothing for a manifest whose colour values are distinct — attribution
is unambiguous there and no flag moves. For a manifest that carried a tie, the `UsageBudgetExceeded`
flags can change: the area now counts against the path-first token's budget. No exported signature
moved and no wire byte moves (`encodeStyleFlag` / `encodeStyleObservation` are untouched), so this is
a **patch** — a behavioural alignment of an existing function, advancing the TAGGED 0.11.1 rather
than riding a draft, because there was none for this package. `perNodeFlags` asks only whether a fill
is on the palette at all, so its output cannot depend on the order.

**Which hosts moved.** Under the ruling, three hosts' attribution could change: the F# reference and
Python (Phase 1727) and this one. Go and Rust already yielded tokens in that order from their DTCG
walk and were pinned rather than changed. With this change all five hosts in the theme-manifest
family — F#, Python, Go, Rust and TypeScript — attribute the two tie vectors identically.

**What certifies it.** `test/corpusConformance.test.ts` runs every `style-observer` vector in the
shared corpus — all three tiers, the two `budget-same-valued-tokens-*` vectors among them — against
the bytes the reference host recorded when it emitted them; the family was previously certified on
no leg of this tier. `test/manifestFlags.test.ts` pins the order corpus-independently, including the
code-point case the corpus does not carry. Peer ranges are unaffected: no `@fuaran-ui/*` package
depends on `@fuaran-ui/style-observer`, and its own `@fuaran-ui/theme-manifest` range is unchanged.

### Recorded breaking change — `@fuaran-ui/renderer` 0.26.0, the `Custom` content-hash floor enforces by default (Phase 1856)

**The shipped default of `customHashFloor` moves from `'AdvisoryWarning'` to `'Enforced'`.** An
unconfigured `<FuaranRenderer>` — and a hand-built `RenderContext`, and the standalone entry's
`mount` — now REFUSES a `NodeKind.Custom` node whose declared `contentHash` disagrees with the
registered renderer's, where it used to warn and render; and it refuses a node declaring a hash the
registry recorded none for, where it used to warn and render. `defaultCustomHashFloor` reads
`'Enforced'`, and the `hatches` report's `custom-hash-floor-permissive` finding is `closed` for an
unconfigured renderer where it was `open`. No exported signature moves and no wire byte moves: the
break is behavioural, on rendered output, which is the class this package has always recorded as
breaking.

**The argument is the reference host's, unchanged** (its Phase 1550, `Fuaran.UI.Renderer`): the
shipped default is what an unconfigured host receives, so a default that allows is the gate for
exactly the hosts that never configured one — and this is the renderer that runs in a browser, on
the page a stranger's tree is replayed into. The permissive posture stays reachable **by name**,
`customHashFloor: 'AdvisoryWarning'`, with the mismatch warning intact, so one search for that literal
enumerates every host that opted back. The reference host's 0.14.0 dispatch-gate flip made the same move on the same
reasoning.

**Two semantic alignments ride the flip, both mirrored from the reference host rather than
re-derived, so the two hosts decide the same document the same way:**

- **The floor governs MISMATCH, not tree-side ABSENCE.** A `Custom` node declaring no hash renders
  under the default, as it always did — the common legitimate case. Only `'StrictReplay'` refuses it
  (`refusesUnverifiableHashStrictness`). Until this version `'Enforced'` refused it here while the
  reference host rendered it; a host that declared `'Enforced'` to close the declare-nothing route
  now declares `'StrictReplay'`. This is the one case the change relaxes, and it closes a cross-host
  divergence rather than opening a door.
- **The default and the declaration are different facts.** `RenderContext.customHashFloor` stays
  `HashStrictness | undefined`; absent resolves to the default through `customHashFloorOf`, present
  REPLACES it — which is what keeps `'AdvisoryWarning'` declarable under an enforcing default.
  Raise-only applies among declarations: a tree's own declared strictness may only tighten the
  host's, and a `Mount` guest inherits its host's floor. `'StrictReplay'` now ranks above
  `'Enforced'` in that lattice, since it refuses a strict superset.

The carrier does not change: the floor stays per renderer instance on the `RenderContext`, never
process-wide, for the reason `customHash.ts` gives — a policy held process-wide in a browser bundle is
shared by every unrelated surface on the page.

**The version ADVANCES rather than riding.** 0.25.0 was published by the `v0.28.0` tag, so there is
no draft slot to ride; a breaking change to a published surface advances the package, and pre-1.0
that is the minor: **0.25.0 → 0.26.0**. The starter template's `@fuaran-ui/renderer` pin follows it,
as `check-starter-pins.mjs` requires. **Three published packages declare a range that excludes it**
— `@fuaran-ui/client` 0.12.2, `@fuaran-ui/react` 0.12.2 and `@fuaran-ui/renderer-server` 0.23.0 each
carry `@fuaran-ui/renderer` `^0.25.0` — and `node dev-scripts/check-peer-ranges.mjs` names all three.
They are release-consistency bumps, cut at the release gesture beside the rest of that release set
as the 0.27.0 and 0.28.0 sets were, not here: none of the three changes, and the class each bump
carries is decided from what has moved in that package by the time the tag is cut.

**What certifies it.** `packages/renderer/test/customHashFloor.test.tsx`: the go-red case (an
undeclared host refuses a mismatched `Custom`, its registered renderer never invoked) beside the
named opt-back (the same page with `'AdvisoryWarning'` warns and renders), and a cross-host
comparison over five documents × four declarations whose expected column is the reference host's
classifier EXECUTED over the same documents. Against the previous `customHash.ts` that comparison
fails on exactly the three cells the two hosts used to disagree on — a mismatch under no
declaration, a hash-less tree under `'Enforced'`, a registry without a hash under no declaration.
The `devtools-relay` corpus's two `hatches` vectors are unchanged and now run against the floor an
UNDECLARED renderer hands the report, so they hold the two hosts' defaults to one document; against
the previous default both go red on the floor finding's state. Migration:
[`docs/migrations/1856-custom-hash-floor-enforces.md`](docs/migrations/1856-custom-hash-floor-enforces.md).

### Recorded breaking change — `@fuaran-ui/schema` 0.25.0, `@fuaran-ui/ops` 0.29.0, `@fuaran-ui/ui` 0.23.0, the temporal vocabulary says what it is (fuaran#1811)

**Breaking by both tests in the list above** — a renamed discriminant string ("renaming one is a
wire-format breaking change") and a removed exported type and constructor. Phase 1810 made
`Format.Date` render a time of day as well as a date, at which point `Date` no longer named what
any of these members carry. They move together, in step with the reference host and the corpus:

| Site                               | 0.28.0 set                                                                                  | 0.29.0 set                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `FormFieldKind` (`$type` moves)    | `Date`, `DateRange`                                                                         | `DateTime`, `DateTimeRange`                                                                                 |
| `Format` (`$type` moves)           | `Date`                                                                                      | `DateTime` (`dateStyle` / `timeStyle`, both optional)                                                       |
| `CellFormat` (`$type` moves)       | `Date`                                                                                      | `DateTime`                                                                                                  |
| the variant type (cases unchanged) | `DateVariant`                                                                               | `DateTimeVariant`                                                                                           |
| `controlValueDefaults`             | `date`, `dateRange`                                                                         | `dateTime`, `dateTimeRange`                                                                                 |
| `@fuaran-ui/ui` smart constructors | `formFieldKind.date` / `dateRange` / `*Declarative`, `filterField.dateRange`, `format.date` | `formFieldKind.dateTime` / `dateTimeRange` / `*Declarative`, `filterField.dateTimeRange`, `format.dateTime` |

`localeFormat.date` / `dateTime` / `time` and `DateStyle` keep their names. **Deliberately not
touched**, and pinned by fixtures that did not move: the `CellKind` and `CellValue` `Date` (a data
cell), the `ChartAnnotationX` `Date` (an ISO address) and the dataframe `Date` dtype — different
families that share a spelling.

**What it costs a consumer.** An author constructing any of the renamed shapes, or importing
`DateVariant`, edits those sites; the compiler names each one. On the wire, reading is widened and
writing moves: the lenient ingest (`WIRE_FORMAT.md` §16) decodes the pre-rename `Date` /
`DateRange` `$type`s and the `Format` / `CellFormat` `Date` to the new names and re-encodes them
canonically, and decodes the invented `Time` / `TimeRange` spellings to `DateTime` /
`DateTimeRange` with `variant` supplied as `Time` when absent — a disagreeing `variant` beside them
is refused (`WRONG_TYPE` at `.variant`), never resolved. A decoder that predates the rename refuses
what 0.29.0 emits, so upgrade the readers before the writers.

**What certifies it.** The `lenient-1811-*` and `reject-1811-*` corpus fixtures, the cross-host
oracle for both directions, carried by `@fuaran-ui/conformance` 0.26.0. `@fuaran-ui/renderer`
0.26.0 and `@fuaran-ui/renderer-server` 0.24.0 read the renamed kinds and render them unchanged.

### Recorded release-consistency bumps — 0.29.0 release set

**The packages whose own surface moved since `v0.28.0`**, each class decided from what changed in
it. Pre-1.0, per this document's caveat, a breaking change is a minor.

| Package                      | From → to       | Class     | What moved                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------- | --------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@fuaran-ui/ops`             | 0.28.0 → 0.29.0 | **minor** | Breaking: the fuaran#1811 `$type` renames above change emitted bytes. Additive beside it: `repair` and its catalogue (fuaran#1923, catalogue version 2 in fuaran#1961), `decodeNodeWithDefects` / `orderDefects` (fuaran#1935), `liftFallback` / `behindView` (fuaran#1812), the grid `windowStateKey` / `rowTotal` (fuaran#1892), the explicit `SlotTree` capability space (fuaran#1860).                                |
| `@fuaran-ui/schema`          | 0.24.0 → 0.25.0 | **minor** | Breaking: the fuaran#1811 discriminant renames, `DateVariant` removed, the `controlValueDefaults` keys renamed. Additive: `TimeStyle` (fuaran#1810), `Accessibility.speak` and `Node.fallback` (fuaran#1812), the grid window fields (fuaran#1892).                                                                                                                                                                       |
| `@fuaran-ui/ui`              | 0.22.0 → 0.23.0 | **minor** | Breaking: the fuaran#1811 constructor renames, and `invocationKey` produces a different key for the same arguments (fuaran#1860 — the injective canonical-field pre-image). It also `export *`s `@fuaran-ui/schema`, so schema's renames are its renames. Additive: `deriveForm` (fuaran#1914), `node.withFallback`, four pre-emit binding checks and `bindingChecks` (fuaran#1889), `ACTION_COLUMN_FIELD` (fuaran#1909). |
| `@fuaran-ui/renderer-server` | 0.23.0 → 0.24.0 | **minor** | Rendered output moves — the deterministic `CodeBlock` highlighting tier (fuaran#1854), the widened no-JS MathML subset (fuaran#1853), the grid row window (fuaran#1892) — and the surface grows: `renderBehindToHtml` (fuaran#1812).                                                                                                                                                                                      |
| `@fuaran-ui/conformance`     | 0.25.0 → 0.26.0 | **minor** | The bundled corpus moves under every adapter: fixtures re-spelled by fuaran#1811 (an adapter that passed 0.25.0 without adopting it fails here), and new families — the binding checks, grid column kinds, the grid window, node defect lists, the repair catalogue.                                                                                                                                                      |
| `@fuaran-ui/mcp`             | 0.13.1 → 0.14.0 | **minor** | The server presents a new tool, `fuaran_formFromSchema`, with `runFormFromSchema` / `FORM_FROM_SCHEMA_TOOL` exported (fuaran#1914); `@fuaran-ui/ui` becomes a runtime dependency.                                                                                                                                                                                                                                         |
| `@fuaran-ui/op-stream`       | 0.11.2 → 0.11.3 | patch     | fuaran#1861 moved the actor and its canonical encoding behind a workspace-internal boundary that is bundled into `dist`; `Actor`, `actorId`, `humanActor` and `encodeActor` are re-exported under the same names and the hashed pre-image does not move. No exported name, signature or hashed byte changes.                                                                                                              |

`@fuaran-ui/renderer` 0.26.0 and `@fuaran-ui/style-observer` 0.11.2 were already ahead of
`v0.28.0` and ride their own sections above; fuaran#1811 and the later renderer phases ride
renderer's minor rather than advancing it.

**The consistency sweep.** The publish workflow SKIPS a package whose version has not moved, and a
skipped package keeps the ranges it was published with. Six published packages declare ranges this
set falls outside; each is bumped, and each is a **patch** because nothing in it changed since its
current version was set — its tarball differs only in the regenerated `@fuaran-ui/*` ranges:

| Package                     | From → to       | Range it would have kept, excluding this set              |
| --------------------------- | --------------- | --------------------------------------------------------- |
| `@fuaran-ui/ai-tools`       | 0.13.1 → 0.13.2 | `schema` `^0.24.0`                                        |
| `@fuaran-ui/charts`         | 0.14.2 → 0.14.3 | `ops` `^0.28.0`, `schema` `^0.24.0`                       |
| `@fuaran-ui/cli`            | 0.11.1 → 0.11.2 | `mcp` `^0.13.0`                                           |
| `@fuaran-ui/client`         | 0.12.2 → 0.12.3 | `ops` `^0.28.0`, `schema` `^0.24.0`, `renderer` `^0.25.0` |
| `@fuaran-ui/react`          | 0.12.2 → 0.12.3 | `schema` `^0.24.0`, `renderer` `^0.25.0`                  |
| `@fuaran-ui/theme-manifest` | 0.12.0 → 0.12.1 | `ops` `^0.28.0`, `schema` `^0.24.0`                       |

None of them re-exports a moved surface (`react` re-exports only the unchanged
`TRUSTED_TYPES_POLICY_NAME` from `renderer`), so unlike `ui` in the 0.28.0 table, no author surface
grows through them; the widened types reach a consumer through the consumer's own peer pin. The
fuaran#1856 section's three named bumps — `client`, `react`, `renderer-server` — are cut here.
`@fuaran-ui/mock`, `@fuaran-ui/layout-observer`, `@fuaran-ui/telemetry`, `@fuaran-ui/validator`
and the two defensive placeholders declare no `@fuaran-ui/*` range and are unmoved. The starter
template's pins follow `schema` 0.25.0 and `ui` 0.23.0.

**Verified against the registry before the tag:** `node dev-scripts/check-peer-ranges.mjs` reports
OK over 21 publishable packages, 6 of them already on the registry and checked against their
PUBLISHED ranges.

### `@fuaran-ui/ops` 0.30.0, `@fuaran-ui/ai-tools` 0.14.0, `@fuaran-ui/renderer` 0.27.0, `@fuaran-ui/renderer-server` 0.25.0 — one child enumeration (Phase 2046)

**`@fuaran-ui/ops` gains the one answer to what a node's children are** (additive): `children(node,
reach)`, `mapChildren(node, reach, f)`, `findNode(tree, id)`, the named reaches `ChildReach`
(`structural`, `kindHeld`, `lookup`, `all`) and the position classes `ChildPosition` (`Ordered`,
`Arm`, `StateArm`, `Fallback`, `Argument`). A reach is passed explicitly; there is no default. The
apply engine, the merge, the placement helpers, the seeding pass, the introspection surface and both
renderers' fragment walks now fold over it, and their private walks are deleted. Apply results, merge
results and the wire are unchanged: each walker keeps the reach it already had, now named.

**Recorded breaking change — `@fuaran-ui/renderer` 0.27.0 and `@fuaran-ui/renderer-server` 0.25.0,
rendered output.** Fragment collection and namespacing descend through `state.onLoading` /
`state.onEmpty` (`ChildReach.lookup`). A `FragmentDecl` held in a state alternative is now
registered, so its references expand where they rendered the unresolved placeholder; and a fragment
body's state alternatives are now namespaced, so two references to one fragment no longer emit
duplicate node ids there. `collectFragments` and `namespaceNode` keep their signatures. The server
renderer now uses the client renderer's two functions rather than a copy.

**`@fuaran-ui/ai-tools` 0.14.0 — consumer-visible: `@fuaran-ui/ops` is a new PEER DEPENDENCY.**
`findNode` IS the ops package's `findNode`, so an install of `@fuaran-ui/ai-tools` without
`@fuaran-ui/ops` now warns (or fails under strict peers) where it used to be satisfied by
`@fuaran-ui/schema` alone. The exported `findNode(tree, id)` keeps its argument order — the ops
package's internal lookup, which took `(id, tree)`, moved to the public order, so there is one
lookup and one order — and it now finds a node held under `state.onLoading` / `state.onEmpty`, as
the apply engine always did. `childNodes`, `walkNodes`, `findNodes` and `inspectTree` keep the
kind-held reach (`ChildReach.kindHeld`) and their output is unchanged.

**One ordering change in the seeding pass, and only on a defective tree.** `collectStateSeeds` now
walks a node's own payload before its descendants. First-declaration-wins therefore picks a
different seed only when an ancestor and a descendant both declare one key — the duplicate
declaration FUARAN106 already reports. The structural descent that keeps it a superset of the typed
walk is unchanged.

### Recorded breaking change — `@fuaran-ui/ops` 0.30.0, `apply` enforces the tree limits (Phase 2161)

**Unreleased: rides the untagged 0.30.0 draft** (the newest tag is `v0.29.0`). Pre-1.0 a minor bump
is already the breaking class, so this change advances no number; it changes what 0.30.0 costs to
adopt, and this entry is where that is said. The draft's earlier entry (Phase 2046) was additive for
this package.

**What changed.** `apply` now checks the RESULT of every op that can grow the tree against the
WIRE_FORMAT §21 tree limits the decoder already enforces, `MAX_NODE_DEPTH` (24, the root is level 1)
and `MAX_NODES` (100 000), and refuses past either with the new `ApplyErrorCode` case
`'LimitExceeded'`. A tree exactly at a limit applies. The input tree is returned untouched, as on
every other refusal, and a `Batch` is checked once, on the result of the whole batch.

**Why.** The decoder bounds what ARRIVES; nothing bounded what an apply PRODUCES. A stream of
individually small ops (an `EditNode` giving a deep node a kind that holds children, an
`UpdateState` attaching an `onLoading` / `onEmpty` subtree, a `MoveNode` stacking two legal
depths) could build a tree no conformant host can decode, this one included on the next round
trip. The other op-applying hosts already refuse it with the same token; this host enforced no
apply-time limit at all, so a tree bounded on one host was not bounded here, the browser renderer's
in-page `apply` path included.

**Which ops are checked** is derived from what the op puts INTO the tree, not a hand list: any op
carrying nodes in (`InsertChild`, `ReplaceRoot`, an `EditNode` whose new kind holds nodes, an
`UpdateState` with a state alternative), plus `MoveNode`, which adds no node but can add depth.
`UpdateProp`, `ReplaceBinding`, `UpdateStyle`, `RemoveNode` and `ReorderChildren` cannot grow the
tree and are not measured, so a tree already past a limit stays editable by them. The measurement
walks every position a node can hold another in (`ChildReach.all`: ordered children, kind arms,
state alternatives, the envelope `fallback`, slot arguments), the same positions the decoder counts.

**What it costs a consumer.** (1) An exhaustive `switch` over `ApplyErrorCode` under a
`default: never` pattern gains a case to handle. (2) An op stream that grew a tree past a limit,
which applied before, is now refused at the op that crosses it. A tree within the limits is
unaffected.

**`@fuaran-ui/renderer` 0.27.0 (unreleased draft) carries it too**, because its standalone bundle
inlines this package's apply engine; the draft already records a breaking change, so no number
moves.

**What certifies it.** The shared corpus family `apply/limits-apply.json` (`limitsApply`: the
EditNode, UpdateState and MoveNode refusals, their at-the-limit twins, and the repeated-id shape an
id-set derivation would miss), run by `packages/ops/test/limits-apply-corpus.test.ts`; and this
host's own cases in `packages/ops/test/apply-limits.test.ts`: InsertChild and ReplaceRoot at depth,
`MAX_NODES` at and past the limit, a `Batch`, the state-alternative and `fallback` positions, and
the exempt ops. Both failed on the previous apply engine before the change.

### Recorded breaking change — `@fuaran-ui/ops` 0.30.0, `apply` refuses an installed duplicate id (Phase 2172)

**Unreleased: rides the untagged 0.30.0 draft**, which the entry above already makes breaking, and the
`@fuaran-ui/renderer` 0.27.0 draft, whose standalone bundle inlines the apply engine. No number moves.

**What changed.** `apply` now checks the RESULT of every op that puts nodes in (`InsertChild`,
`ReplaceRoot`, an `EditNode` whose new kind holds nodes, an `UpdateState` with a state alternative)
and refuses with the existing `ApplyErrorCode` case `'DuplicateNodeId'` when an id the op installed is
held by more than one node. A `ReplaceRoot` whose payload repeats an id, an `EditNode` or
`UpdateState` whose new nodes collide with the rest of the tree, and an `InsertChild` whose subtree
repeats an id within itself were each accepted before. The input tree is returned untouched.

**What it does not refuse.** An op that restates a node it replaces (an `EditNode` re-listing the
children it swaps out, an `UpdateState` replacing an alternative with one of the same id) applies: the
old node leaves as the new one arrives. A duplicate already present before the op is not charged to
it — the decoder admits such a tree, and refusing every later edit to it would strand a document the
op did not break, the posture the limits guard takes toward a tree already over a limit. An op that
also breaches a tree limit reports `'LimitExceeded'`, which is checked first, and a `Batch` is
checked once, on the result of the whole batch.

**Why.** Every op addresses its target by id alone (WIRE_FORMAT §8.1), so a tree that repeats one
makes every later id-addressed op ambiguous. The other op-applying hosts refuse the same inputs with
the same token.

**What it costs a consumer.** An op that built a duplicate, which applied before, is now refused. No
type changes: `'DuplicateNodeId'` was already a case.

**What certifies it.** The shared corpus family `apply/duplicate-ids-apply.json`
(`duplicateIdsApply`), run by `packages/ops/test/duplicate-ids-apply-corpus.test.ts`, and this host's
own cases in `packages/ops/test/apply-duplicate-ids.test.ts`. Both failed on the previous engine.

### Rides `@fuaran-ui/ops` 0.33.0 — the three-way tree merge retires; merge by fold is the only merge (Phase 2646)

_Unreleased: rides the `@fuaran-ui/ops` 0.33.0 slot Phase 2641 opened, ahead of the newest tag, `v0.32.0`._

**Breaking**, which pre-1.0 is a minor, the class the draft already carries, so it rides. Since fuaran#2645 the op
DAG's only merge is the fold (`WIRE_FORMAT.md` §34), and the merge-conformance manifest (version 2) carries the
`foldFixtures` family alone.

- **Removed.** `merge3Way`, `encodeMergeEnvelope`, `sortConflictsCanonical` and the `MergeResult`, `MergeConflict`,
  `MergeConflictClass` and `MergeSide` types. A merge is `reconcileFold` over `conflictsIn`.
- **The DAG record (`WIRE_FORMAT.md` §5.3.3).** `DagOpRecord` loses `outcomeHash` and `tombstoned`; a merge node's
  `op` is its reconciliation script as a `Batch`. `decodeDagRecord` refuses a record carrying either retired member
  by name, because a pre-2645 address does not recompute. Certified by the re-minted `dag/` records.
- **Behavioural.** The footprint follows Core 0.42.0's child-list slot rules (fuaran#2651, #2670, #2691): a resolved
  move and a resolved reorder touch no parent whole, `EditNode` writes the child-list slot, and the conflict report
  compares a structure write at that slot. The policy rebases a reorder beside a concurrent append, removal or move
  of a listed child (fuaran#2671), lists a node both branches move once, and the script records the child-order
  reorder for every interleaved or rebased parent (fuaran#2645).

### `@fuaran-ui/schema` 0.28.1 — the generated module re-stamped to the corpus `idl.json` (Phase 2646)

_Unreleased: a patch ahead of the newest tag, `v0.32.0`._

**Fix.** The corpus's `idl.json` moved under fuaran#2640 (three keyed slots declared, host-surface-only under §15.4),
so `src/generated.ts` is regenerated and only its recorded `IDL_SHA256` moves; no generated type or table changes.
Every dependent's `^0.28.0` range admits it, so nothing else advances; the starter template's pin follows `schema`
0.28.1.

### `@fuaran-ui/ops` 0.33.0 — merge by fold: the base-aware footprint, the conflict report and the reconciliation policy (Phase 2641)

_Unreleased: opens the `@fuaran-ui/ops` 0.33.0 slot, ahead of the newest tag, `v0.32.0`._

**Additive.** No existing export changed shape, and the three-way tree merge (`merge3Way`) is untouched. The
contract is `WIRE_FORMAT.md` §34, certified by the `foldFixtures` family of the merge-conformance corpus
(`packages/ops/test/fold.test.ts`: every artefact byte for byte and by its sha256, the swap mirrored, the gated
fixture through the validator gate).

- **Footprint.** `footprintOf` (from the op alone) and `footprintIn` / `footprintEachIn` (at the tree the op
  applies to) — the reference's base-aware projection, arm for arm, as the `Footprint` record with `emptyFootprint`
  / `unionFootprint`. §34.2 makes the projection part of the contract: a coarser one refuses pairs the reference
  admits, a finer one admits pairs it refuses.
- **Conflict report.** `conflictsIn(base, a, b)` — every op pair whose footprints are not independent, with its
  address and `OpConflictShape` (`ConcurrentUpdate`, `InsertPositionClash`, `MoveVsRemove`, `SlotClash` with the
  slot), each delta threaded through `apply` from the base.
- **Policy.** `reconcileFold` admits agreements and interleaves, orders an interleaved parent by the child-order
  rule (recording `ReorderChildren` as the merge's `script`), runs the fold in both orders and refuses a
  disagreement as `OrderSensitive`; every other pair is refused as `Conflict` or `DeleteModify`.
  `reconcileFoldGated` adds the validator gate, `encodeFoldEnvelope` the §34.5 refusal envelope, and
  `applyHeld` / `sortFoldRefusals` the two rules a host composes them from.

**Minor, per the pre-1.0 rule (additive is a minor).** Leaving `^0.32.0` is what the release-consistency sweep
answers: seven published packages declare `@fuaran-ui/ops` `^0.32.0` (a peer or a dependency) and nothing else in
them moved, so each takes a **patch** whose tarball differs only in the regenerated range — `@fuaran-ui/ai-tools`
0.14.2 → 0.14.3, `@fuaran-ui/charts` 0.15.0 → 0.15.1, `@fuaran-ui/client` 0.13.1 → 0.13.2, `@fuaran-ui/mcp` 0.14.3 →
0.14.4, `@fuaran-ui/op-stream` 0.12.0 → 0.12.1, `@fuaran-ui/renderer` 0.29.0 → 0.29.1 and `@fuaran-ui/renderer-server`
0.26.0 → 0.26.1. `@fuaran-ui/ui` 0.26.0 → 0.26.1 is a patch for the workspace-internal actor twin it bundles, whose
doc comment now cites Core's `Actor.encode` (fuaran#1937); no byte it emits moves. The starter template's pins follow `renderer`
0.29.1 and `ui` 0.26.1.

### Recorded breaking change — `@fuaran-ui/ops` 0.32.0, `UpdateAccessibility` and `UpdateTooltip`, the trait edits (Phase 2527)

_Unreleased: rides the `@fuaran-ui/ops` 0.32.0 slot, ahead of the newest tag, `v0.31.0`._

**What changed.** `TreeOp` gains `{ kind: 'UpdateAccessibility', target, accessibility }` and
`{ kind: 'UpdateTooltip', target, tooltip? }` (WIRE_FORMAT.md §3.4). The first replaces the whole trait, and a
record setting no member removes it. The second sets the tooltip, and an absent `tooltip` clears it. Each decodes
through the node envelope's own decoder, so the trait's near-miss refusals hold on the op. Neither carries a node,
so the tree limits do not measure them.

**Why.** No op could reach either trait, so a host's diff had no way to spell an edit of one. An exhaustive `switch`
over `TreeOp` in a consumer stops compiling until it handles the two cases.

### Recorded breaking change — `@fuaran-ui/ops` 0.31.0, `PatchStyle`, the field-level style edit (Phase 2291)

_Unreleased: ahead of the newest tag, `v0.30.0`, which published ops 0.30.0._

**What changed.** `TreeOp` gains `{ kind: 'PatchStyle', target, style: StyleDelta }` (WIRE_FORMAT.md §3.4).
`StyleDelta` (exported) carries the six `SemanticStyle` members, each optional: an absent member leaves the
node's field as it is, a present one sets it, a default token included, so the encoder emits every member the
delta sets. The decoder reuses the `SemanticStyle` token decoders and refuses a delta naming no field
(`WRONG_TYPE` at `$.style`). `apply` patches over the node's current style; like `UpdateStyle` it carries no
node, so the tree limits do not measure it.

**Why.** `UpdateStyle` writes the whole record, so a one-field edit resets the other five and two edits of
different fields on one node always overlap. A patch names only what moved.

**What it costs a consumer.** An exhaustive `switch` over `TreeOp['kind']` under a `default: never` pattern
gains a case. Pre-1.0 that is a minor advance.

**What certifies it.** The corpus fixtures `ops/op-patchstyle*.json` and `reject/reject-op-patchstyle-*.json`,
run by `packages/ops/test/corpus.test.ts`; the apply and codec cases in `packages/ops/test/apply.test.ts`; and the
generator arm in `packages/ops/test/arbitraries.ts`.

**Release-consistency patches.** Each of these declares `@fuaran-ui/ops` as a `workspace:^` peer, which
`v0.30.0` published as `^0.30.0`, a range that excludes 0.31.0. Nothing in the packages moved; the repack writes
`^0.31.0`: `@fuaran-ui/ai-tools` 0.14.0 → 0.14.1, `@fuaran-ui/charts` 0.14.4 → 0.14.5, `@fuaran-ui/op-stream`
0.11.4 → 0.11.5, `@fuaran-ui/renderer-server` 0.25.0 → 0.25.1, `@fuaran-ui/theme-manifest` 0.12.2 → 0.12.3. The
other dependents (`client`, `mcp`, `renderer`) are already on untagged slots ahead of the tag.

### Recorded breaking change — `@fuaran-ui/ops` 0.31.0, a `$profile` that does not parse is `FOREIGN_PROFILE` (Phase 1938)

_Unreleased: rides the 0.31.0 draft slot above._

**What changed.** `decodeEnvelope` refuses a `$profile` that is not `<name>@<major>.<minor>` with
`FOREIGN_PROFILE` at `$.$profile`, where it raised `MALFORMED_PROFILE`; `EnvelopeErrorCode` loses the
`'MALFORMED_PROFILE'` member.

**Why.** WIRE_FORMAT.md §15.2 now rules that a profile that does not parse is `Foreign`, and the Go, Python and
Rust hosts already refused it so. `MALFORMED_PROFILE` was a code in neither the specification nor any other host.

**What it costs a consumer.** The input was refused before and is refused now; only the code differs. A caller
matching `'MALFORMED_PROFILE'` no longer compiles against the narrowed type, which is the point: it now reads the
same code every host reports.

**What certifies it.** `packages/ops/test/versioning.test.ts`, which pins the code and the path.

### Recorded breaking change — `@fuaran-ui/ops` 0.31.0, a row cell outside ±2^53 is refused at encode (Phase 1960)

_Unreleased: rides the 0.31.0 draft slot above._

**What changed.** A row feed's (DataGrid / Chart `source`) `bigint` cell is rule 11's 64-bit integer. Inside ±2^53
it encodes as an integer, exactly; past either bound `encodeNode` and the new `encodeRows` throw
`RowCellRefusedError` (exported, with `code: 'ROW_CELL_INEXACT_INTEGER'`, `row` and `key`) naming the cell. Before,
a `bigint` cell fell to the `"<opaque>"` sentinel. Every other cell encodes exactly as before.

**Why.** WIRE_FORMAT.md §5 "The two encode refusals": a 64-bit integer past 2^53 has no JSON number that holds it,
and widening it to a double writes a different number no reader can detect. Every codec host now refuses it. The
other refusal, a date-time naming no instant, cannot arise here: a `Date` always names one.

**What it costs a consumer.** A feed carrying a `bigint` cell encodes differently: a number in range where it was
`"<opaque>"`, and a throw past the bound. Carry an integer that can leave ±2^53 as a string.

**What certifies it.** The `row-encode/` corpus family, run by `packages/ops/test/rowEncode.test.ts`, which names
the one vector this host cannot express and fails on any other skip.

### Recorded behaviour change — `@fuaran-ui/theme-manifest` 0.13.1, `decodeManifest` reads under WIRE_FORMAT §21.1 (Phase 2653)

**Advances 0.13.0 → 0.13.1** (0.13.0 was published by `v0.33.3`). No exported signature moves.

**What changed.** `decodeManifest` parsed with a bare `JSON.parse`, which bounded nothing: V8 parses a deeply nested
document iteratively, and the token walk then recursed into a `RangeError` that escaped the function its doc comment
said never throws. It now reads through `parse` from `@fuaran-ui/ops`, the tier's bounded reader, under §21.1's
syntactic limits — JSON depth 256, strings 1,048,576 code points, arrays and objects 100,000, the document 33,554,432
UTF-8 bytes — the values every host reads the same manifest string under. A breach is an `{ ok: false }` result naming
the bound and its value as `LIMIT_EXCEEDED`; malformed text is `INVALID_JSON`.

**What a host can observe.** A manifest past a §21.1 bound, or one `JSON.parse` admitted and §20 refuses (a repeated
member, an unpaired surrogate), is now refused rather than decoded; a depth bomb is refused rather than thrown. The
`error` string's wording changes. A manifest within the bounds decodes exactly as before.

**What certifies it.** `packages/theme-manifest/test/limits.test.ts`: each bound at its §21.1 value and one past it.

**Rides with it: `@fuaran-ui/conformance` 0.30.3.** The specification gains the sentence that states this rule, so
the bundled snapshot is re-synced in the same change; no bundled file's bytes move, only `corpus/snapshot.json`'s
recorded authority commit, which the package ships.

## Unstable surfaces

The following are explicitly **not** covered by semver and may change in any patch release without notice:

- Anything whose name is prefixed `__` (double underscore) – including the phantom brand fields on branded primitives (`__brand`, `__min`, `__max`, `__validated`).
- The `try*` non-throwing bounded variants' exact error-message strings (the failure is stable; the message text is not).
- The `NOT_PROVIDED_SENTINEL` constant value.
- Test-only surface in any `test/` directory.

## Versioning policy

Per-release semver bump. Pre-1.0: plain `0.x.y` versions, no prerelease suffix (a release bumps the patch, or the minor when the surface grows). The packages are INDEPENDENTLY VERSIONED — a package's version tracks its own surface — while the repository tag `vX.Y.Z` marks a RELEASE GESTURE over the workspace as it then stands. The publish workflow ([`.github/workflows/publish.yml`](.github/workflows/publish.yml)) is triggered by that tag push, packs each publishable package and publishes the tarballs over npm trusted publishing (OIDC), skipping any version already on the registry; `@fuaran-ui/ui` declares `@fuaran-ui/schema` as a peer dependency, so the two ship together.

**A change to a published surface advances that package's version in the same commit; a change that rides an already-advanced, not-yet-tagged version says so.** The second half is what keeps a release honest under several concurrent changes: once a package's version is ahead of the newest tag it is a DRAFT, and an additive or same-class change rides it rather than minting a number nobody will ever install. A change of a HIGHER class than the draft already carries advances it again, because the number is what tells a consumer what adopting it costs.

**The first half is checked offline in the ordinary gate (Phase 2216).** `dev-scripts/check-release-advances.mjs`, run by the root `pnpm test`, compares every publishable package with the newest `v*` tag reachable from HEAD. It fails when the package's sources moved while its version still equals the one that tag released, and when its version is below the tag's. "Sources" means every file under the package directory except tests, Markdown, and `package.json` changes confined to `version`, `scripts` and `devDependencies`. A shipped data directory such as the conformance corpus counts. A workspace-internal package bundled into `dist` moves every package that bundles it. A second clause (Phase 2237) judges a package that did NOT advance: the `workspace:` ranges the tag published for it must still admit each sibling's current version, or it fails as `LEFT BEHIND BY <sibling>`. The check cannot judge a CLASS: a draft advanced a patch and then given a breaking change still passes, so the class stays this document's call. A shallow clone with no tags reports NOT CHECKED with the remedy (a full-history checkout) rather than passing. The registry probe stays a release-time step in the publish workflow.

**What proves a release, as opposed to a build.** Every suite in `ci.yml` runs inside this workspace, against linked packages and built `dist/` — the right lane for "does the code agree with itself", and structurally blind to the two ways a release fails a newcomer: a package that does not install at all, and two hosts whose PUBLISHED bytes disagree while their sources do not. The clean-machine install smoke ([`.github/workflows/install-smoke.yml`](.github/workflows/install-smoke.yml), fixtures in [`dev-scripts/install-smoke/`](dev-scripts/install-smoke/)) installs the current release from npm and restores it from nuget.org with every local source cleared, authors one tree through each tier's own surface, and requires the canonical bytes to match. It runs after a successful publish, weekly, and on demand — its inputs are the registries, not this branch.

### Recorded behaviour change — `@fuaran-ui/renderer` 0.27.0 and `@fuaran-ui/ops` 0.30.0, the React renderer memoises (Phase 2074)

**Unreleased: rides the untagged drafts** (the newest tag is `v0.29.0`, which published renderer
0.26.0 and ops 0.29.0). Both drafts already carry the breaking class, so this advances no number;
no exported signature moves. It is recorded as a BEHAVIOUR change because a host can observe it.

**What changed.** Every node renders through a memoised component. A node is skipped when its node
object, its render context and every `state` key its subtree READ are unchanged; the keys are
recorded as they are read, and a subtree that enumerates the state bag depends on all of it. Seeds,
fragments, the theme style and the context are memoised on their inputs; the seed walk is cached per
tree identity. On a 500-node tree, one state change used to re-resolve all 499 text bindings; now an
unrelated key re-resolves none and the read key re-resolves only its reader. Rendered output is
unchanged (the corpus, hydration and snapshot suites pass unmodified).

**What a host can observe.**

- **A registered `Custom` component, and any node, no longer re-renders on a state change it does
  not read.** A component that relied on the parent's re-render to pick up mutable data it holds
  elsewhere must subscribe to that data itself.
- **A context built from a NEW `runtime` object (or new `i18nResolver`, `transformRefs`, query
  results, filters, selections) on every render still re-renders every node**, as before. Pass a
  stable `runtime` (`useMemo`) to get the skip. `dispatch` may change identity freely: the renderer
  forwards to the latest one.
- **The `Custom` exposed-ids check runs when its inputs change**, not after every render: the
  declared ids, the wrapper id, the registered renderer, or the runtime.
- **The in-flight grid row drag is per renderer instance** (`RenderContext.gridDrag`, a new optional
  member). Two renderers on one page no longer share it, so a drag begun in one is never consumed by
  a same-id grid in the other. A hand-built `RenderContext` without the member renders no drag
  source; its rows still reorder by keyboard.
- **Handlers still see the latest state.** An action evaluated at dispatch time (a `SetState`
  `valueFrom`) reads the state of the latest render even from a node that was skipped.

**`@fuaran-ui/ops`: the seeding pass no longer looks inside DATA.** `collectStateSeeds` does not
descend into a `Static` value, the `defaultValue` of a `State` / `Filter` / `Selection` binding, an
embedded `DataSource` table, or an `Action.SetState` value. Every node fixture in the conformance
corpus seeds identically under the old and new walks (a test keeps the old walk as the oracle). The
one input that differs is a defect: a data row SHAPED like a declaration
(`{"kind":"State","key":…,"defaultValue":…}`) used to seed that key, and no longer does. That is what
the reference host's typed walk has always done. The returned seed record is now frozen and shared
per tree.

### Recorded breaking change — `@fuaran-ui/renderer` 0.27.0, the root entry sheds KaTeX, the debug surface and the relay (Phase 2076)

**Unreleased: rides the untagged 0.27.0 draft** (the newest tag is `v0.29.0`, which published
renderer 0.26.0). The draft already carries the breaking class, so no number moves.

**What changed.** Three surfaces left the package root. Each one is still published, at a subpath:

| Left the root                                                                                                                                                                                                                                                                          | Import it from                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `enhanceMath`, `parseMathSegments`                                                                                                                                                                                                                                                     | `@fuaran-ui/renderer/enhance-math` |
| `DEBUG_GLOBAL_KEY`, `DEBUG_GLOBAL_VERSION`, `buildDebugGlobal`, `readRegisteredDebugGlobal`, `registerDebugGlobal`; types `FuaranDebugGlobal`, `DebugError`, `NodeGeometry`, `ApplyEnvelope`, `DebugGlobalOptions`, `BindingState`, `BindingStateError`, `BindingStatus`, `TreeOpJson` | `@fuaran-ui/renderer/debug` (new)  |
| `RELAY_KEY`, `RELAY_PROFILE`, `acceptsRelayMessage`, `createRelayPeer`, `installRelayPeer`, `parseRelayProfile`; types `InstallRelayPeerOptions`, `RelayCapability`, `RelayDirection`, `RelayEnvelope`, `RelayPeer`, `RelayPeerOptions`, `RelayRefusalClass`, `RelaySurfaceSource`     | `@fuaran-ui/renderer/relay` (new)  |

`./enhance-math` existed already. `./debug` exports exactly the set that left the root. `./relay`
exports the relay module, which is the same set. Nothing else moved, and nothing became unreachable.

`<FuaranRenderer>` now loads the debug surface and the relay by dynamic `import()`, and only when
`debug` (and `relay`) is set. So `window.__fuaran` appears once that load resolves, not in the same
commit as the mount. An unmount before then registers nothing. This surface was already DEBUG-only
and outside semver.

Every library package now declares `sideEffects`. The value is `false`, except in two cases: the
renderer declares `["*.css"]`, so `import '@fuaran-ui/renderer/css'` survives, and a package with a
CLI names its `bin` file. `@fuaran-ui/charts` moved from one module into one module per section behind
the same entry. Its published declarations are unchanged, checked export by export with their types.

**Why.** A consumer rendering one `Text` node through the root entry carried KaTeX, the relay and the
debug surface. KaTeX came in through `enhanceMath`'s re-export. The other two came in through
`<FuaranRenderer>`'s static imports and the root's re-exports. For that consumer, bundled minified as
ESM with code splitting:

| Bundler           | Before (one chunk)       | After: initial                                        | After: lazy, loaded only under `debug` |
| ----------------- | ------------------------ | ----------------------------------------------------- | -------------------------------------- |
| esbuild 0.25      | 860,055 B / 254,002 B gz | 571,814 B / 172,178 B gz (−32%), no KaTeX/relay/debug | 20,518 B / 7,429 B gz                  |
| Vite 6.4 (Rollup) | 821,833 B / 242,884 B gz | 573,819 B / 171,917 B gz (−29%), no KaTeX/relay/debug | 20,621 B / 7,338 B gz                  |

All of the saving comes from the root and the dynamic imports. Removing `sideEffects` again leaves
this consumer within 8 bytes, because a bundler already drops what it can prove unused. The
declaration matters to a consumer importing a subset of a package's modules.

**What it costs a consumer.** A root import of any name in the first table fails to resolve. Import
it from the subpath shown there. A host that read `window.__fuaran` synchronously after mounting
`<FuaranRenderer debug>` must wait for the load, for example inside an `act` or after a tick.

The self-contained standalone bundle keeps the same global (`FuaranRenderer` with `mount`,
`BUNDLE_VERSION` and `WIRE_PROFILE`). It still carries the debug surface inline and has no
`import()` left, but it grew from 178,644 to 181,188 B gz. That growth is the bundler's lazy-init
wrapping of the dynamically imported modules. The `sideEffects` declarations and the charts split
move no package's exports, so no other package's number moves for them.

**What certifies it.** `packages/renderer/test/rootBarrel.test.ts` checks four things:

- the root's static import graph reaches neither `katex` nor the debug or relay modules;
- the moved names are absent from the root and present at their subpaths;
- an early unmount registers no global;
- every package declares `sideEffects`, and no package declaring `false` holds a top-level effectful statement outside its named files.

The relay suites (`relay.test.tsx`, `relayCorpus.test.tsx`) pass over the dynamic load unchanged.

### Recorded breaking change — `@fuaran-ui/schema` 0.26.0, `@fuaran-ui/ops` 0.30.0, `@fuaran-ui/renderer` 0.27.0, `@fuaran-ui/ui` 0.24.0, `@fuaran-ui/mock` 0.12.1, a form field's change handler is `onChange` on every kind (Phase 2177)

**`Checkbox` and `Toggle` spell their change handler `onChange`**, as every other `FormFieldKind` case
already did; they spelled it `onToggle`. On the wire the handler is the `"<closure>"` sentinel exactly as
before, emitted only when a closure-authored field carries one; the `value` member is untouched on every
case, so no value byte of any document moves. The shared corpus certifies it (`nodes/form-1.json`), and the
bundled snapshot is re-synced to that corpus commit.

**What changes for a consumer.** The schema type's `Checkbox` / `Toggle` members declare
`onChange?: (value: boolean) => Action<TMsg>` where they declared `onToggle?` — a compile error at every
construction or read of the old member, which is the intent. The decoder reads a checkbox's or a switch's
handler from `onChange` and the encoder writes it there; a document carrying the retired `onToggle` decodes
as the handler-free field (the write-back default), because the key is no longer the handler and is not
accepted as an alias — the wire format's lenient profile admits a shorthand only where models emit it, and a
model does not author a closure sentinel. `Disclosure.onToggle` and the grid cell `Checkbox`'s `onToggle`
are different slots and keep their names.

**Versions.** `@fuaran-ui/schema` was released at 0.25.0 in `v0.29.0`, so the type change advances it to
0.26.0 (pre-1.0, the minor is the breaking class). `@fuaran-ui/ops` 0.30.0 and `@fuaran-ui/renderer` 0.27.0
are untagged drafts already in the breaking class and ride them. `@fuaran-ui/mock` (its bundled form fixture)
was released at 0.12.0 and advances a patch. `@fuaran-ui/ui` was released at 0.23.0 and advances to **0.24.0**,
a minor: its own change (the FUARAN069 inert-control check now reads `onChange` on every field kind) is a fix,
but it `export *`s `@fuaran-ui/schema`, so the `Checkbox` / `Toggle` member rename is a compile break on ui's
author surface too. Phase 2177 first advanced it a patch (0.23.1); Phase 2216 corrected the class before that
draft was tagged. The starter's pins follow. The .NET, Go, Rust and Python hosts made the same change in the
same change-set.

### Recorded release-consistency bumps — the release set after `v0.29.0` (Phase 2216)

_Unreleased: every version below is ahead of the newest tag, `v0.29.0`._

**Twelve packages had moved since `v0.29.0` without a version advance**, so the next tag would have
skipped every one of them and left the registry serving the copies `v0.29.0` published. Their
siblings that did advance (`schema` 0.26.0, `ops` 0.30.0, `renderer` 0.27.0, `renderer-server` 0.25.0,
`ai-tools` 0.14.0, `mock` 0.12.1, and `ui`, above) would then have shipped against them. Each is advanced
here. The class comes from what changed in that package; pre-1.0, per this document's caveat, a
breaking change is a minor.

| Package                      | From → to       | Class     | What moved                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------- | --------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@fuaran-ui/conformance`     | 0.26.0 → 0.27.0 | **minor** | The bundled corpus moves under every adapter: Phase 2177's `Checkbox` / `Toggle` handler rename (`nodes/form-1.json`, `reject/reject-multi-context-member.json`, `schema.json`), re-synced to its authority commit. An adapter that passed 0.26.0 still spelling `onToggle` fails here. The snapshot record also moved with Phases 2141, 2161 and 2172. |
| `@fuaran-ui/react`           | 0.12.3 → 0.13.0 | **minor** | Rendered output moves: `<FuaranGenerated>` now shows a failed turn's error slot (`renderError`, or the default `role="alert"` paragraph) BESIDE a held tree, where it used to drop it silently once a first tree existed (Phase 2077). A consumer asserting on that output sees an extra element. No exported name or signature changes.                |
| `@fuaran-ui/charts`          | 0.14.3 → 0.14.4 | patch     | The entry splits into one module per section behind an unchanged export list (Phase 2076), and the calendar arithmetic comes from a workspace-internal module bundled into `dist` (Phase 2075). `sideEffects: false` is declared. The chart-lowering corpus pins the output bytes unchanged.                                                            |
| `@fuaran-ui/client`          | 0.12.3 → 0.12.4 | patch     | Fixes (Phase 2077): an object `tree` in a reply crosses back as the bytes the reply carried rather than a re-serialisation that rewrote numbers and escapes; a refusal's stage is read in either spelling (`access-token` / `AccessToken`), and only an unknown label falls back to `provider`. `sideEffects: false` is declared.                       |
| `@fuaran-ui/op-stream`       | 0.11.3 → 0.11.4 | patch     | Fixes (Phase 2077): concurrent `applyAndPersist` calls on one (sink, stream) are serialised, so each is allocated its own sequence; a stream whose previous record is missing is reported through `onSinkError` instead of being chained to the genesis hash. The bundled internal module moved too. `sideEffects: false` is declared.                  |
| `@fuaran-ui/layout-observer` | 0.11.0 → 0.11.1 | patch     | The observer scaffolding is shared with the style observer through a workspace-internal module bundled into `dist` (Phase 2075); the exported names, the flag vocabulary and the flag JSON do not move. `sideEffects: false` is declared.                                                                                                               |
| `@fuaran-ui/style-observer`  | 0.11.2 → 0.11.3 | patch     | The same shared scaffolding (Phase 2075); no exported name or flag byte moves. `sideEffects: false` is declared.                                                                                                                                                                                                                                        |
| `@fuaran-ui/theme-manifest`  | 0.12.1 → 0.12.2 | patch     | `sideEffects: false` is declared (Phase 2076). The decoder only gains a comment recording why its default-tolerance is cross-host (Phase 2077).                                                                                                                                                                                                         |
| `@fuaran-ui/cli`             | 0.11.2 → 0.11.3 | patch     | `sideEffects` names its bin entry (Phase 2076), which changes what a bundler may drop.                                                                                                                                                                                                                                                                  |
| `@fuaran-ui/mcp`             | 0.14.0 → 0.14.1 | patch     | The same `sideEffects` declaration (Phase 2076).                                                                                                                                                                                                                                                                                                        |
| `@fuaran-ui/telemetry`       | 0.11.0 → 0.11.1 | patch     | `sideEffects: false` is declared (Phase 2076).                                                                                                                                                                                                                                                                                                          |
| `@fuaran-ui/validator`       | 0.11.0 → 0.11.1 | patch     | The same `sideEffects` declaration (Phase 2076).                                                                                                                                                                                                                                                                                                        |

The two defensive placeholders are left as they are. `@fuaran-ui/fuaran` gained `sideEffects: false`, and
a name-holding placeholder is not re-released for a metadata change.

**The set is consistent after the tag.** `pnpm pack` of every publishable package rewrites each
`workspace:` range to a version this set produces, and every runtime `@fuaran-ui/*` edge (dependency or
peer) names one. `node dev-scripts/check-peer-ranges.mjs` against the registry reports OK over 21
publishable packages; the only two on the registry already are the placeholders, which declare no
`@fuaran-ui/*` range.

**And the next release cannot skip a package this way.** `dev-scripts/check-release-advances.mjs`
runs in the root `pnpm test`. It fails when a publishable package's sources differ from the newest
reachable `v*` tag while its version equals the one that tag released (see the versioning policy
below).

### Recorded breaking change — `@fuaran-ui/client` 0.13.0, an unknown turn stage keeps its label (Phase 2134)

_Unreleased: ahead of the newest tag, `v0.30.0`, which published client 0.12.4._

**An unrecognised stage label no longer reads as `provider`.** Phase 2077 made the stage parser read the retired
PascalCase spellings, but a label in neither spelling still fell back to `provider`, which the repair loop treats
as terminal. So an endpoint newer than the client, sending a stage the client had never heard of, was reported as
a provider failure: the caller could not tell the two apart, and nothing said the client was out of date. The F#
client, `Fuaran.UI.Client`, made the same change in the same change-set, and read only the canonical labels until
then.

**The stage semantics, recorded in the same words by both clients:**

- A stage label that matches a known stage, ignoring case, `-`, `_`, space, tab, CR and LF (ASCII only), reads as
  that stage in its canonical spelling: `access-token`, `provider`, `parse` or `apply`. The retired PascalCase
  spellings `AccessToken`, `Provider`, `Parse` and `Apply` are among them.
- Any other label, the empty one included, is the unknown stage, and it carries the label exactly as the endpoint
  sent it. It is never read as a known stage, `provider` included. Until this change both clients read it as
  `provider`.
- A refusal with no stage label (the member absent, or not a string) keeps the `provider` fallback, as before.
- The repair loop does not retry an unknown stage: `isRepairable` answers false. An unknown stage is evidence the
  endpoint is newer than the client, so the client cannot know whether a re-emission fixes it, and every retry is
  a paid turn. The failure is surfaced with the endpoint's own label, so a caller that knows the newer stage can
  retry it itself. The loop's behaviour for such a label is therefore unchanged; what changes is that the caller
  can see it.
- Each client's suite holds the same label-to-stage table, row for row, including the unknown and PascalCase
  rows (`packages/client/test/turnStage.test.ts` in the TypeScript client,
  `src/Fuaran.UI.Client.Tests/TurnStageTests.fs` in the F# client). A row changed in one is changed in the other
  in the same change-set.

**What changes for a consumer.** `TurnStage` is now `KnownTurnStage | (string & {})`: the four known labels, or
the unknown case, which is the label itself. A `RecoverableError.stage` stays a string, so code that prints it,
compares it with a known label, or forwards it keeps working, and now shows the endpoint's own label where it
showed `provider`. Two things break, deliberately: a `switch` over `TurnStage` that returns a value from its four
cases no longer covers the type, and a `TurnStage` no longer assigns to a variable typed with the four literals.
Narrow with the new `isKnownTurnStage` guard. New exports: `KnownTurnStage` and `isKnownTurnStage`.

**Version.** `@fuaran-ui/client` was released at 0.12.4 in `v0.30.0`, so it advances to **0.13.0**: a minor,
because the union gaining a member is a compile break for an exhaustive consumer, and pre-1.0 a breaking change is
a minor. `@fuaran-ui/cli`, `@fuaran-ui/mcp` and `@fuaran-ui/react` declare `@fuaran-ui/client` as `workspace:^`,
which `v0.30.0` published as `^0.12.4`, a range that excludes 0.13.0. None of their sources moves here, so each
needs a release-consistency advance before the next tag, as the 0.27.0 set recorded above.

**Certified by** `packages/client/test/turnStage.test.ts`, which reads every row of the table through
`parseTurnResponse` at a 422 and at a 500.

### Recorded release-consistency bumps — the dependents of `@fuaran-ui/client` 0.13.0 (Phase 2237)

_Unreleased: every version below is ahead of the newest tag, `v0.30.0`._

The Phase 2134 note above said these three packages needed an advance before the next tag. Nothing enforced
it: the release-advance check judged only a package whose own sources moved, and none of these did. Each is
advanced here, and the check now judges the case (below).

| Package            | From → to       | Class | What moved                                                                                                                                                            |
| ------------------ | --------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@fuaran-ui/cli`   | 0.11.3 → 0.11.4 | patch | Nothing in the package. `v0.30.0` published `@fuaran-ui/client` as `^0.12.4`; the repack writes `^0.13.0`.                                                            |
| `@fuaran-ui/mcp`   | 0.14.1 → 0.14.2 | patch | Nothing in the package. The same `@fuaran-ui/client` range moves from `^0.12.4` to `^0.13.0`.                                                                         |
| `@fuaran-ui/react` | 0.13.0 → 0.13.1 | patch | Nothing in the package. The `@fuaran-ui/client` **peer** range moves from `^0.12.4` to `^0.13.0`, which is what lets a consumer on client 0.13.0 install it unwarned. |

The registry confirmed the premise: `cli@0.11.3`, `mcp@0.14.1` and `react@0.13.0` each declare
`@fuaran-ui/client` `^0.12.4`, a range that excludes 0.13.0 under 0.x semver, and `check-peer-ranges.mjs`
against the registry refused the set before the advance (it names the same three).

**`@fuaran-ui/mock` does not advance, and the reason is recorded rather than assumed.** Its `workspace:*` pin
on `@fuaran-ui/client` is in `devDependencies`, which `pnpm pack` rewrites to the exact `0.12.4` (the
published `mock@0.12.1` carries it) but which npm never installs for a consumer. Only the package's
integration test imports the client; its `src/` imports nothing from the family. An exact published pin is the
stricter case of the same class as the three ranges above, but only where a consumer's install resolves it,
and a development dependency is not resolved.

**The check now judges this class (Phase 2237).** `dev-scripts/check-release-advances.mjs` has a second
clause. For every publishable package whose version equals the tag's, it resolves each `@fuaran-ui/*`
`workspace:` dependency, peer dependency and optional dependency the way `pnpm pack` did at the tag
(`workspace:^` to `^<tag-time sibling>`, `~` to `~`, `*` to the exact version), from the tag-time manifests, and
fails as `LEFT BEHIND BY <sibling>` when that range excludes the sibling's current workspace version. The
message names the advance that fixes it. It stays offline. It does not judge `devDependencies`, a literal
range, or a package that has itself advanced; `check-peer-ranges.mjs` keeps the registry-side verdict and the
literal ranges. A range shape it cannot read is a finding, not a pass.

### `@fuaran-ui/client` 0.13.0 — a canonical member of the wrong type is malformed, on both clients (Phase 2239)

_Unreleased: rides the 0.13.0 slot Phase 2134 opened, ahead of the newest tag, `v0.30.0`, which published client
0.12.4. No version moves here._

**This client's behaviour does not change.** `pick(obj, canonical, alias)` already returned
`obj[canonical] ?? obj[alias]`: the alias is read only when the canonical member is missing or `null`, so a canonical
member that is present and mistyped is returned, `asString` turns it into `undefined`, and the field reads as absent.
The F# client, `Fuaran.UI.Client`, did the opposite for a string field (it read the alias whenever the canonical
member was not a string), so `{"state":7,"State":"done"}` read as no state here and as `done` there. The F# client
moved to this client's rule in the same change-set. What this entry adds is the rule written down, and the table
that holds both clients to it.

**The rule, recorded in the same words by both clients.** An alternate spelling is a fallback for an ABSENT
canonical member, never a type fallback:

- A canonical member that is missing, or JSON `null`, is absent, so the alias is read.
- A canonical member that is present and not `null` is the answer, whatever its type. When the caller wants another
  type the field reads as absent: the alias is not consulted, and the caller's existing absent-field handling
  applies (a string field's documented default, an op count that falls back to the length of the op list).

It governs every field the helper serves: `provider`, `servedModel`, the snapshot's members, an applied op's `opId`
and `opJson`, the version echo, the tree, a refusal's `code`, `message` and `stage`, and a 401's `Reason`. A wrongly
typed `error` member is malformed too, so the body is read as the envelope.

**Why no version advance.** The published surface is unchanged: the only edit to `src/` is the helper's doc
comment. `@fuaran-ui/client` is already ahead of the newest tag at 0.13.0 on an unreleased slot, so the release
check passes without a further advance, and moving the number for a doc comment would tell a consumer that
adopting it costs something.

**Certified by** `packages/client/test/wireMember.test.ts`, which reads every row of the parity table through
`parseTurnResponse` and `parseProducedDetail`. The F# client holds the same table, row for row, in
`src/Fuaran.UI.Client.Tests/WireMemberTests.fs`. A row changed in one is changed in the other in the same
change-set.

### `@fuaran-ui/schema` 0.26.1 and `@fuaran-ui/renderer` 0.27.1 — a doc-comment names the right handler slot (Phase 2245)

Patch advances for comment text only. The shipped `.d.ts` / JS doc text of `FormFieldKind` (schema) and of the `setFilter` seam (renderer) named `FilterKind.onChange`, a type the filters unification removed; they now name `FormFieldKind.onChange`. No type, field, default or runtime behaviour moves, so under the pre-1.0 rules this is a patch.

**`@fuaran-ui/renderer`'s draft advances from 0.27.1 to 0.28.0 (2026-10-23, Phase 2418).** 0.27.1 was opened as a
patch slot for comment text only, and was never tagged or published (npm serves 0.27.0). Later work rode the same
untagged slot at a higher class: the server-renderer parity and the debug surface decoding under the mount's
policy (Phase 1931), the defaults and slot tables generated from the field tables (Phase 2073), and the 1962 + 2300
rule-1 encoder change it inherits. A number that says "patch" over that set would be false, so the next release of
this package is 0.28.0. The schema half of Phase 2245 stays 0.26.1.

### Where the release notes live

**This file is the changelog.** There is no `CHANGELOG.md` in this repository, and adding one would split the record in two: the reason a version moved and the surface it moved are the same paragraph, and that paragraph belongs beside the surface it describes.

### `@fuaran-ui/conformance` 0.28.0 — the sync script can check the specification's remote `main` (Phase 2238)

**The draft advances from 0.27.1 to 0.28.0 (2026-10-21).** It was opened as a patch slot. Phase 2206 then gave the
bundled corpus six refusals an adapter must now honour. That is the class the 0.26.0 → 0.27.0 advance named minor: the
bundled corpus moves under every adapter. The draft was never tagged or published, so the entries below ride 0.28.0
unchanged.

`scripts/sync-corpus.mjs` gains `--check-distance --remote`, which compares the bundled snapshot's recorded authority commit with the specification's `main` as its remote reports it now, instead of a local clone's HEAD (exit 0 current, 2 behind, 1 could not ask). **No shipped file changed**: the package's `files` are `dist`, `corpus` and `README.md`, and the script is a repository tool that is not packed, so a consumer installs byte-identical contents. The patch number exists because the release-advance guard counts any non-test, non-Markdown file under the package directory as moved sources. Unreleased: ahead of the newest tag.

**Phase 2250 rides this draft slot.** The bundled snapshot is re-synced from the specification's `main` (`bb71e77` to `f6ad000`, eight authority commits behind). Only `corpus/snapshot.json` changed: no fixture payload moved, so the corpus a consumer installs differs only by its recorded authority commit. The slot is untagged and publicly unpinned (the newest tag, `v0.30.0`, carries 0.27.0), and the change is additive, so the number does not move.

**Phase 2291 rides this draft slot too.** The snapshot is re-synced to the specification commit that admits `PatchStyle` (`9b65b4b`): three `ops/op-patchstyle*.json` round-trips and four `reject/reject-op-patchstyle-*.json` refusals join the corpus, and `manifest.json` and `schema.json` gain their entries. Additive, so the number does not move.

### `@fuaran-ui/schema` 0.26.1 — the vocabulary is a projection of `idl.json`; `@fuaran-ui/ops` 0.31.0, `@fuaran-ui/ui` 0.24.1, `@fuaran-ui/renderer` 0.27.1 and `@fuaran-ui/ai-tools` 0.14.1 read it (Phase 2073)

The specification corpus publishes `idl.json`, the language-neutral data rendering of the wire vocabulary. This host now keeps **one** copy of that vocabulary: `packages/schema/src/generated.ts`, written by this repository's own generator (`dev-scripts/generate-idl.mjs`) from the corpus's bytes and checked against them by the schema suite — the recorded `IDL_SHA256` against the corpus, a regeneration against the committed module, and a go-red proof. Every structural table the packages used to keep by hand is a projection of it. **Additive.** Every public type keeps its shape; what a consumer can observe differs in the four places named below, each of which is this host catching up with the specification.

**What `@fuaran-ui/schema` exports now.** The tables: `ENUM_CASES` (every bare-string enum's cases, `as const`), `NODE_KINDS` / `KIND_CATEGORY` / `KINDS_BY_CATEGORY`, `KIND_FIELDS` / `RECORD_FIELDS` / `UNION_CASES` / `OP_FIELDS` / `NODE_FIELDS` (each member's name, optionality, IDL type and declared default), `HARDEN`, and the derived `CHILD_SLOTS` and `BINDING_SLOTS`, with `IDL_SHA256` and `IDL_VERSION`. The types over them: `IdlType` / `FieldRow` / `Optionality` / `IdlDefault` (the IDL's own vocabulary), `EnumCase<N>`, `NodeKindName`, `KindCategory`, `RecordName`, `UnionName`, and `Infer` / `IdlSpec<K>` / `IdlRecord<N>`, which read a field table back as the object type it describes. The host's representation, declared once: `RecordTypes` and `UnionTypes` (the TypeScript type behind each IDL record and union name — typed over every name the IDL declares, so a record or union the IDL gains fails to compile until this host names its shape) and `FieldOverlay` (the members this host spells differently from their IDL type: the two `hosted` row payloads, the `Accessibility.role` vocabulary, the four `IconSource` icons and the two `FragmentId` names). The helpers: `defaultValue` (an IDL default as this host's value), `withDefaults` (a spec with its omit-at-default members filled from the table), `wireRows`, `idlKindName` and `kindSpec` (the wire kind name and the spec record a `NodeKind` carries), and the newly named `StaticRows` interface for the `GridSpec.staticRows` shape that was spelt inline.

**How the existing types derive.** Every bare-string enum alias is `EnumCase<'Name'>` over the table (**`Motion` gains `CrossFade` and `SlideBetween`**, the two cases the specification declares and this host had fallen behind on — additive; the renderer's motion class map gains them too). `NODE_KIND_GROUPS` and `FORM_FIELD_KIND_NAMES` project from the kind rows, and each kind's spec interface **extends `IdlSpec<'Kind'>`**, keeping as re-declarations only the members it documents, its closure members, and the three spellings this host keeps for itself (`SelectSpec.value` is `Binding<string | undefined>`; `FragmentRefSpec.args` and `MountSpec.inputs` are always present). So a member the IDL gains reaches the type, the decoder, the encoder and the constructors on regeneration, and a member the hand interface spells differently from the IDL fails to compile at the interface. The structural pin is the type checker; the drift pin is the suite.

**`@fuaran-ui/ops`, riding its draft slot.** Every kind spec decoder and encoder is one field table folded by `specDecoder` / `specEncoder` (the §29 defect walk and its mirror); a spec declares only its behaviour beside its name — a lenient alias table, a limit, a didactic rewrite, a whole-spec check, the members the table does not carry. `ErrorBoundary`, `FragmentDecl`, `FragmentRef` and `Mount` join the tables; `Switch` keeps its `on` / `stateKey` fold and `Custom` its exposed ids. The corpus is byte-stable. Two observable differences, both diagnostic prose and neither pinned by the corpus (§29.4): a `MISSING_FIELD` message's expected shape is now spelt from the member's IDL type (`Binding<string>`, `TextSource`, `string array`), not per spec by hand; and the `WRONG_NODE_KIND` hint lists each family's kinds in IDL order, which is the order the sibling hosts' generated hints already used — the "byte-identical to the F# and Rust hosts" claim the previous hint carried had been false since those hosts regenerated. The members of one spec are also decoded in IDL order, so where one object carries two defects the single-error op decoder's head follows the specification's member order rather than the hand decoder's.

**`@fuaran-ui/ui` 0.24.1.** The smart constructors fill a spec's omit-at-default members through `withDefaults` from the table instead of a literal per member; a constructed spec is byte-identical to before. A constructor's own authoring default that differs from the wire default (`fuaran.callout`'s `Info` tone, `fuaran.toast`'s non-dismissable default) is kept as the authoring choice it is. The `defaults.*` field set is untouched and remains the second place a wire default is written in this package.

**`@fuaran-ui/renderer` 0.27.1 and `@fuaran-ui/ai-tools` 0.14.1, riding their draft slots.** `declaredSlots`, `extractBindingSlots` and `bindingForSlot` read `BINDING_SLOTS` — every `Binding<…>` member of every kind — instead of three hand-kept tables. Those three tables agreed with each other and all omitted the same **nine** slots the specification declares: `Modal.Open`, `Toast.Open`, `Embed.Src`, `Switch.On`, `Link.Href`, `Image.Src`, `Media.Src`, `DataGrid.RowTotal` and `Select.Values`. They are reported now (additive: a consumer reading a node's bindings sees more of them; `getBindingState` on the debug global answers "declared, unbound" rather than "no such slot" for them). `packages/schema/test/generated.test.ts` names them. The `ReplaceBinding` slot dispatch in `@fuaran-ui/ops`'s apply engine is still a hand table and does not yet reach the nine; it is recorded, not changed here.

**`SwitchSpec.autoAdvanceMs`** is decoded, encoded, typed and documented, and neither renderer acts on it; that is recorded with this phase rather than implemented beside it.

The convention, shared with the other producers in this family so a reader crossing between them meets one shape:

- One `###` section per notable change, headed `<package> <version> — <what changed> (<citation>)`, or `Recorded breaking change — <package> <version>, <what changed> (<citation>)` when a consumer must act.
- The section says what moved, **why**, what it costs a consumer, and what certifies it (the fixture, vector or suite). A line that only names the change is not a release note.
- The citation is the bare phase ordinal (`Phase NNN` / `fuaran#NNN`) that carried it — a searchable trail rather than a link that rots.
- A section for a version that is ahead of the newest tag states that it is unreleased, so a reader can tell a shipped change from a queued one.
- The git tag is the release marker; release notes for a tag are the sections naming versions that tag first published.

### Recorded breaking change — `@fuaran-ui/ui` 0.25.0 and `@fuaran-ui/ops` 0.31.0, a slot hole IS its constraint (Phase 2329)

_Unreleased: ahead of the newest tag, `v0.30.0`._ The reference's capability codec changed at Core 0.37.0 (fuaran-core Phase 409), and this host now matches the release the reference host pins (0.38.1). A `slot` signature entry carries its `slotKind` constraint and **no space**: `encodeCapabilityDeclaration` no longer writes a `space` on a slot entry, and `decodeCapabilityDeclaration` reads a slot entry's `space` (a malformed one is still refused) and drops it, so the pre-0.37.0 encoding still reads and re-encodes to the new canonical bytes. `validateArgs` checks a slot argument against the tree space of the slot's own constraint, whatever space the entry carries: **a `Text` tree bound to a `Layout` slot is now `ArgOutOfSpace`**, where an explicit `slotTree` space on the entry used to admit any tree. A non-slot hole's explicit `slotTree` space is unchanged. What a consumer must do: a capability that relied on a slot admitting a tree of another kind declares the slot with that kind, or as a `value` hole over a `slotTree` space. Certified by `packages/ops/test/capabilityDeclSlotTree.test.ts`, re-derived from the reference host's own declaration and verdicts (the canonical form, the pre-0.37.0 form re-encoding to it, and seven verdicts). `@fuaran-ui/ui` advances from its 0.24.1 draft to 0.25.0 because the refusal is of the breaking class; `@fuaran-ui/ops` rides its 0.31.0 draft, already of that class.

### `@fuaran-ui/ops` 0.31.0 and `@fuaran-ui/schema` 0.26.1 — the remaining hand tables read the generated layer (Phase 2329)

_Unreleased: riding the draft slots ahead of `v0.30.0`._

- **`apply`'s `ReplaceBinding` reads `BINDING_SLOTS`.** Its slot dispatch was a fourth hand-kept slot table, and it had fallen further behind than the other three: besides the nine slots Phase 2073 found missing everywhere (`Modal.Open`, `Toast.Open`, `Embed.Src`, `Switch.On`, `Link.Href`, `Image.Src`, `Media.Src`, `DataGrid.RowTotal`, `Select.Values`), it also refused `Disclosure.Open`, `Select.Source`, `Select.Value`, `Tabs.ActiveIndex` and `Tabs.ActiveTag`. Every slot the IDL declares is now replaceable, and a slot it does not declare is still `SlotNotFound` — additive. Certified by `packages/ops/test/replace-binding-slots.test.ts`, which walks every declared slot.
- **`defaults.*` writes no wire default.** Each kind default fills its `omitDefault` members through `withDefaults` from the table, and `defaults.style` is the `SemanticStyle` record's declared defaults. The values are unchanged, with one addition: `defaults.grid()` now carries the four `DataGrid` members the IDL defaults that it used to leave absent (`reorderable`, `keepRowsTogether`, `repeatHeader`, `exportable`, each `false`), so it agrees with a decoded grid; the encoder omits all four at their defaults, so the bytes do not move. `defaults.callout`'s `Info` tone stays the authoring default it is. The `defaults` aggregate keeps every name and shape.
- **The decoder's four family dispatch tables are keyed by `KINDS_BY_CATEGORY`.** A kind the IDL gains, moves or drops fails to compile in `decode.ts` until its arm follows. The per-family `unknownDuCase` hints went with the inner re-dispatch that carried them: a family decoder was reached only through the node-level table, built from the same arms, so an unknown tag never reached it, and those hint strings (Display's without `Icon`, Visualisation's naming a `Table` kind that does not exist) were never emitted. The one hint an unknown kind reports is `WRONG_NODE_KIND`'s, already projected from the IDL rows. No fixture pinned the removed strings.

### Recorded breaking change — `@fuaran-ui/schema` 0.27.0, `@fuaran-ui/ops` 0.31.0, `@fuaran-ui/ui` 0.25.0, the exact decimal and the derived-column typing rule (Phase 2001)

_Unreleased: ahead of the newest tag, `v0.30.0`._ The dataframe model gains the **exact decimal** (fuaran-core Phases 276/277) and this host's evaluator adopts the reference's **derived-column typing rule** (fuaran-core Phase 338), certified against `Fuaran.Compute` 0.40.0's re-emitted transform-law draw.

- **`@fuaran-ui/schema` — four closed unions gain cases, which is the breaking class.** `ColumnType` gains `'decimal'` (and `COLUMN_TYPES` gains it, last, in the reference's encode order); `Cell` gains `{ kind: 'Decimal'; value: string }`, a decimal carried as its CANONICAL text and never as a JS number; `ColExpr` gains `quotient` (exact division, correctly rounded once) and `rounded` (an exact value brought to a scale); `Transform` gains `intersect` and `except` (the multiset set-ops); `AggFn` gains `countDistinct`. New: `RoundingMode` (the seven modes, as their wire spellings), `ROUNDING_MODES` and `Rounding` (`{ mode, scale }`). What a consumer must do: an exhaustive `switch` over any of these unions gains the new arms, or fails to compile. The number advances from the 0.26.1 draft, which carried only a patch and additive changes, to 0.27.0; the starter template's pin and the lockfile follow in this change-set.
- **`@fuaran-ui/ops`, riding its 0.31.0 draft (already of the breaking class).** The codec reads and writes a decimal column as JSON strings of decimal text, canonicalised on read; an integer token within ±2^53 is read exactly, and a fractional token or a whole one past 2^53 is refused. The `Decimal` literal cell, `cast` to `decimal`, `quotient` / `rounded` with the rounding object `{"mode":…,"scale":…}` (an unknown mode is refused naming the seven), `intersect` / `except` and the `countDistinct` aggregate decode and encode. The evaluator computes over decimals exactly (add, sub, mul, the truncating `mod`, negation, `abs`, comparison against a decimal or an int), rounds only through `quotient` / `rounded` — and `round` / `floor` / `ceil` over a decimal, their scale-0 forms — under all seven modes, and refuses by name a decimal `div` (it names `quotient`), a decimal beside a float (it names the cast) and a scale outside `0..1000`. Aggregates over a decimal column are the reference's: `sum` exact, `min` / `max` exact, `mean` / `median` / `stddev` at each value's nearest double. **Behaviour that moves for non-decimal pipelines**: a derived or unpivoted column whose type the schema decides carries that type on every frame — an empty frame's `v + 1` is `int`, an all-null `v / 0` is `float`, an int and a float value column melt into a `float` column — where the first present cell used to decide (and an all-null column was `string`); a column whose cells span two types no widening relates is refused by name; and the float order puts NaN one value above every other. Certified by `packages/ops/test/transformLaws.test.ts`, now comparing the canonical encoding of every result to `expected.table` byte for byte, and by the new `packages/ops/test/decimalLaws.test.ts` over the corpus's `laws/decimal` family; the capability manifest declares both families `covered`.
- **`@fuaran-ui/ui`, riding its 0.25.0 draft.** The static schema walk types a `derive` by the same rule (a decided type is known, an undecidable expression stays untyped), types an `unpivot`'s value column by the widening join of the value columns' declared types, a decimal running total as `decimal`, and passes `intersect` / `except` through. `packages/ui/test/schemaWalk.test.ts` pins the new rule.
- **`@fuaran-ui/renderer` 0.27.1 and `@fuaran-ui/renderer-server` 0.25.1, riding their drafts.** A decimal cell renders in a text slot and a grid row as its canonical text, reads into a numeric slot as its nearest double (refused past the float range), and is refused in a boolean slot as every numeric cell is. Additive.

### Recorded breaking change — `@fuaran-ui/schema` 0.27.0, `@fuaran-ui/ops` 0.31.0 and `@fuaran-ui/ui` 0.25.0, the capability twin mirrors Core 0.39.0 (Phase 2001)

_Unreleased: ahead of the newest tag, `v0.30.0`._ The shared corpus's capability-law vectors are stamped for Core 0.39.0, and this host's capability twin mirrored 0.32.0, so the capability leg reported the gap and asserted nothing. The twin now mirrors the reference's capability semantics from Core 0.33.0 to 0.39.0, and the leg certifies all 72 vectors (`mirroredCoreVersion` is `0.39.0`).

**What moved, for a consumer.**

- **The determinism axis is a set of factors (`retype`, Core 0.33.0).** `Capability.determinism` and a capability signature's `effect.determinism` are a `DeterminismSet` (`ReadonlySet<DeterminismFactor>`, the factors `ClockFactor` / `RandomFactor` / `NetworkFactor`); a capability signature's `effect` is the new `CapabilityEffectClass`. The UI wire's fragment `EffectClass` and its `DeterminismSource` enum are untouched. The wire label is the set's canonical spelling: `deterministic` for the empty set, otherwise its factors in the order clock, random, network joined by `+`. The four single-token labels are byte-identical, so a single-factor declaration does not move; a composed one (`clock+random`) now decodes where it was refused, and a non-canonical one (`random+clock`) is refused. New in `@fuaran-ui/ui`: `determinismOf`, `tryDeterminismOfTag`, `joinDeterminism`, `coversDeterminism`. Migration: `'Deterministic'` is `determinismOf()`, `'Clock'` is `determinismOf('ClockFactor')`, and so on.
- **Arguments are read by the reference's invariant readers and keyed by their canonical spelling (behavioural, Core 0.34.0).** An integer argument is `-?digits` within 32 bits and a number `-?digits(.digits)?([eE][+-]?digits)?`: a padded, `+`-signed, `.5` or `1.` argument that was accepted is `ArgOutOfSpace`. `invocationKey` hashes each value's canonical spelling in its hole's space, so `05` and `5` share a replay key; a capture journalled under a non-canonical spelling replays as a miss. New: `canonicalValue`.
- **Refusals the twin did not make (`union-widening` of `InvokeError`, Core 0.35.1).** `validateArgs` refuses an address given twice `DuplicateArg`, first. `register` runs the reference's admission gate: `NonTotalCapability` for a repeat over no count space (a capped, non-negative `IntRange`), `IllFormedCapability` with a `DeclarationFault` for an empty or non-finite space or two holes at one address. New: `admissionOf`, `DeclarationFault`.
- **The declaration reader is stricter (behavioural, Core 0.35.1 and 0.37.0).** `decodeCapabilityDeclaration` refuses a document with no `"$type"`, a `value` or `repeat` entry with no `space`, and a declaration the admission gate refuses.

**Not mirrored, and named rather than implied:** the registry's policy gate (Core 0.35.1, fuaran-core Phase 318) and the `action` hole kind, which this host's signature entry does not carry; a declaration with one is still refused by name.

**The leg reads sources, not a build.** It printed `mirrors Core undefined` once because it loaded the twin through its package name, which resolves to the twin's build output, and that output predated the version pin. `packages/ops/vitest.config.ts` resolves the workspace-internal twin to its sources, the leg imports the runtime from the twin rather than from `@fuaran-ui/ui`'s `dist`, and a new pin fails the leg when the twin's version is not a version.

**Versions.** `@fuaran-ui/schema` advances from its 0.26.1 draft to 0.27.0, the retype being of the breaking class; `@fuaran-ui/ops` rides its 0.31.0 draft and `@fuaran-ui/ui` its 0.25.0 draft, both already of that class. Certified by `packages/ops/test/capabilityLaws.test.ts` (the 72 vectors), `packages/ops/test/capabilityDecl.test.ts` (the reader) and `packages/core-twins/test/capability.test.ts` (the label bijection, the readers, the replay key and the admission gate).

### Recorded breaking change — `@fuaran-ui/ops` 0.31.0, `@fuaran-ui/schema` 0.27.0 and `@fuaran-ui/ui` 0.25.0, a field at its declared default leaves the canonical form (Phase 2300, rule 1)

_Unreleased: ahead of the newest tag, `v0.30.0`._ Fifteen fields the specification moved to omit-at-default are omitted by `encodeNode` when they hold their declared default, and restored by `decodeNode` when absent: `Flex.wrap`, `Link.download`, `List.ordered`, `CodeBlock.lineNumbers`, `FormField.required`, `FileUpload.multiple` (`false`); `CodeBlock.copyable`, `Modal.dismissable` (`true`); `CodeBlock.highlightLines` (`[]`); `Heading.variant` (`Standard`), `Image.variant` (`Default`), `Badge.variant` (`Neutral`), `Button.variant` (`Secondary`), `SegmentedChoice.orientation` (`Horizontal`); `Stepper.activeStep` (`Static 0`). Twelve of them are read from the regenerated `KIND_FIELDS` rows by the table encoder and decoder; `Flex.wrap`, `FormField.required` and `SegmentedChoice.orientation` are hand-coded positions and move by hand. **The bytes a consumer pins move**: a tree carrying any of the fifteen at its default encodes shorter, and a content hash over such a tree changes. An explicit default on the wire is still read and normalises to the omitted form (`lenient-2300-declared-default-{booleans,enums,bindings}`). No `SelectSpec`-style type moves for this rule; the `@fuaran-ui/ui` constructors are unchanged. Certified by the regenerated corpus snapshot (`packages/conformance/corpus`), the `author-direction` leg and the renderer corpus snapshot. Rules 2 and 3 of Phase 2300 are a later phase and not here. Every package rides its open draft slot (`ops` 0.31.0, `schema` 0.27.0 and `ui` 0.25.0 are already of the breaking class); no number moves.

### Recorded breaking change — `@fuaran-ui/schema` 0.27.0, `@fuaran-ui/ops` 0.31.0, `@fuaran-ui/ui` 0.25.0 and `@fuaran-ui/renderer` 0.27.1, a multi-select carries `values` and no `value` (Phase 1962)

_Unreleased: ahead of the newest tag, `v0.30.0`._ `SelectSpec.value` is optional: a single-select carries it, a multi-select carries `values` and no `value`, so the placeholder `"value":{"$type":"Static"}` leaves a multi-select's wire. `decodeNode` refuses a single-select without `value` (`MISSING_FIELD` at `$.kind.value`, `reject-1962-select-missing-value`) and drops a decoded multi-select `value` (`lenient-1962-multiselect-value-dropped`); a malformed `multiple` leaves `value` decoded if present and not demanded. `Select.multiple` is an ordinary optional member, encoded as authored (`nodes/select-multiple-false.json`). `fuaran.select` passes no `value` when `multiple` is set; `preEmitValidate`'s `INERT_CONTROL` check for `Select` reads the optional `value`. `StepperSpec.onSelect` and `FileUploadSpec.onSelect` are optional closure markers written only when present, so `defaults.stepper()` / `defaults.fileUpload()` no longer carry them and the renderer arms the write-back default when absent. What a consumer must do: read `spec.value` as possibly `undefined`; build a multi-select without `value`. Every package rides its open draft slot; no number moves. Certified by `packages/ops/test/select-value-rule.test.ts` and the corpus families named.

### Recorded breaking change — `@fuaran-ui/schema` 0.27.0, `@fuaran-ui/ops` 0.31.0, `@fuaran-ui/ui` 0.25.0, the column wire carries a timestamp unit (Phase 2206)

_Unreleased: every package rides its open draft slot, ahead of the newest tag, `v0.30.0`. No number moves._

**A timestamp column declares the resolution it holds its instants at** (`WIRE_FORMAT.md` §3.6.25, after
fuaran-core#422). `ColumnType` and `COLUMN_TYPES` gain `timestamp_ms`, `timestamp_us` and `timestamp_ns`, after
`decimal` in the reference's encode order. `TIMESTAMP_UNIT_DIGITS` and `isTimestampType` name the family. A
timestamp cell stays one canonical instant text whatever the unit, so `Cell` does not change.

**The decoder reads every timestamp column strictly, `timestamp` included.** A string is read only as the
canonical instant text, with a fraction no finer than the column's unit. An epoch number is read in a sub-second
column in its own unit, and in a `timestamp` column by magnitude as before. In every unit an instant outside
the years 0000–9999 is refused. Before this change a `timestamp` column took any string and any in-bound epoch
number unread. The reference host has refused the same text since its Phase 299, so this closes a divergence
and does not open one. A `timestamp` column of whole-second canonical text, which is every one the corpus has
pinned, decodes and encodes byte-for-byte as before.

| Package                  | Draft  | What moved                                                                                                                                                                                                                                                                                        |
| ------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@fuaran-ui/schema`      | 0.27.0 | `ColumnType` widens by three members, the breaking class (pre-1.0, a minor), which the 0.27.0 draft already carries.                                                                                                                                                                              |
| `@fuaran-ui/ops`         | 0.31.0 | The column decoder admits the three tags and reads a timestamp of every unit strictly (above). Its private copy of the column-type list is gone; it reads `COLUMN_TYPES`.                                                                                                                         |
| `@fuaran-ui/conformance` | 0.28.0 | The draft advances from 0.27.1: the six refusals are the breaking class (pre-1.0, a minor). The bundled corpus gains thirteen files: round-trips per unit, the widening vector, the epoch reading per unit, and six refusals an adapter must now honour. It is re-synced to its authority commit. |
| `@fuaran-ui/ui`          | 0.25.0 | It `export *`s `@fuaran-ui/schema`, so the union widening reaches its author surface. FUARAN097 accepts a temporal x-axis over a timestamp of any unit.                                                                                                                                           |
| `@fuaran-ui/charts`      | 0.14.5 | The bundled workspace-internal `core-twins` module casts to any timestamp unit.                                                                                                                                                                                                                   |
| `@fuaran-ui/op-stream`   | 0.11.5 | The same bundled module.                                                                                                                                                                                                                                                                          |

The Go, Rust and Python hosts take the same tags against the same vectors in the same change-set. The .NET host
reads them through the Fuaran.Core codec once it is on Core 1.0.0.

**The evaluator and the schema walk read the unit too.** Phase 2001's derived-column typing rule landed beside
this change, so both twins of the reference typer (`core-twins`, bundled into `ops`, `ui`, `charts` and
`op-stream`, and `ui`'s static schema walk) now read the lattice the reference does: a timestamp cell is typed
by the unit its text's fraction spells (`TemporalText.unitOf`), a coarser unit widens into a finer one, so a
derived or unpivoted column of mixed units takes the finest, and two timestamps compare to `bool` whatever their
units. The evaluator also orders timestamps by the instant rather than by their text, which a fraction breaks
(`…:00Z` sorted after `…:00.5Z`). The lattice lives in one workspace-internal module (`core-twins/src/columnType.ts`),
which the schema walk's own copy of the widening rule now reads. Certified by `packages/core-twins/test/columnType.test.ts`
and `packages/ui/test/schemaWalk.test.ts`. No number moves.

### Recorded breaking change — `@fuaran-ui/ops` 0.31.0 and `@fuaran-ui/conformance` 0.28.0, two number tokens are refused and a depth breach names its path (Phase 2286)

_Unreleased: rides the `@fuaran-ui/ops` 0.31.0 and `@fuaran-ui/conformance` 0.28.0 draft slots above._

**What changed.** The decoder's JSON parser refuses two number tokens it used to read, both as `INVALID_JSON`:

- an **overflowing exponent** (`1e999`, `-1e999`), which decoded to an infinity (WIRE_FORMAT.md §20.2 row 7,
  amended). An underflowing one (`1e-999`) is still read, as zero;
- an **integer token past 2^53** that is not the canonical float layout of the double it reads as
  (`9007199254740993`, a 19-digit identifier), which decoded to the nearest double (§2 rule 5, amended). A token
  past 2^53 that IS a canonical layout (`10000000000000000`) is still read.

A JSON-depth breach is `LIMIT_EXCEEDED` at the **breach's path** (`$[0][0]…`, the container that would have nested
one level too deep) rather than at `$`, as §21.2 rule 2 has `Path` name it. The bundled corpus snapshot moves with
the corpus: `lenient-1521-payload-integer-beyond-int53` leaves, `reject-json-number-overflow-exponent` and
`reject-json-integer-beyond-int53` arrive.

**Why.** The reference host now parses through the substrate's token reader (Phase 2286), whose grammar refuses
both tokens: the wire has no non-finite float, and an integer past 2^53 that is not a canonical layout has no
representation every host holds exactly, so admitting it rounded one document to different bytes on different
hosts. Neither token can be written by a conformant encoder, so the narrowing costs no conformant document. Every
codec host moved in the same change-set.

**What it costs a consumer.** A document carrying either token is refused where it decoded. Write an infinity as
the quoted sentinel `"Infinity"` and an integer that can leave ±2^53 as a string. A caller matching a depth breach
on `path === '$'` should match the code instead.

**What certifies it.** The two `reject/` corpus fixtures, run by `packages/ops/test/corpus.test.ts`; the
`repair-limit-exceeded` case of the `repair/` family (`packages/ops/test/repair.test.ts`); and the row 7 and §2
rule 5 cases of `packages/ops/test/decode-determinism.test.ts`.

### `@fuaran-ui/ui` 0.25.0 — a pre-emit finding's FUARAN code is a value (Phase 2418)

**Additive.** `@fuaran-ui/ui` exports `PRE_EMIT_FUARAN_CODES`, which maps every `PreEmitDefect` discriminant to the canonical defect code the specification's vocabulary enumerates (`EMPTY_NODE_ID` to `FUARAN-EMPTY-ID`, `TAB_HEADER_COUNT_MISMATCH` to `FUARAN047`, and so on; `GRID_FIELD_UNGROUNDED` and `GRID_PILL_FIELD_UNGROUNDED` share `FUARAN114`, as the vocabulary lists both cases under it), the type `PreEmitFuaranCode`, and `fuaranCodeOf(defect)`. The table is typed over the whole union, so a defect added without its code does not compile. No finding changes shape and no discriminant is renamed: a consumer's exhaustive `switch` on `code` reads exactly as before.

**Why.** The codes were only in doc comments, so `validator-coverage.json` could not be checked against what the validator raises, and the specification's coverage matrix reported this host "machine-checked: no". The declaration now says `machineChecked: true`, and `packages/ui/test/validatorCoverage.test.ts` holds it to the table in both directions. Doing so found three codes this host always raised and never declared (`FUARAN-EMPTY-ID`, `FUARAN-DUP-ID`, `FUARAN-EMPTY-CUSTOM`); they join `implemented`. The slot is not advanced: the change is additive and rides the standing draft.

### Recorded breaking change — `@fuaran-ui/schema` 0.28.0, `@fuaran-ui/ops` 0.32.0, `@fuaran-ui/ui` 0.26.0, `@fuaran-ui/charts` 0.15.0 and `@fuaran-ui/op-stream` 0.12.0, the power functions (Phase 2400)

_Unreleased: ahead of the newest tag, `v0.31.0`, which published every one of these packages at its previous
number, so each advances rather than riding a draft._

**`ScalarFn` gains `'pow'`, `'exp'`, `'ln'` and `'log10'`** (the reference's D43). A closed union gaining cases is
the breaking class, pre-1.0 a minor: an exhaustive `switch` over `ScalarFn` in a consumer stops compiling until it
handles the four. The codec decodes and encodes the four tags; the evaluator answers them:

- **An integer exponent is exact on every host.** One pinned routine — binary exponentiation over IEEE-754
  multiplication, the accumulator empty until the first set bit, one reciprocal for a negative exponent (null where
  that power is zero) — so `x^2` is `x*x` and `x^3` is `x*(x*x)` bit for bit. An int base under a non-negative int
  exponent answers an int, refused when a product leaves the int32 band.
- **A float exponent, `exp`, `ln` and `log10` are host-rounded.** A special-value table answers first (a NaN
  propagates, a zero exponent and a base of one answer 1, `pow(-1, ±Infinity)` is 1, out-of-domain input is null,
  `exp` saturates at its two edges, `ln 1` is exactly 0), then `Math`. Across hosts the answers agree within
  2 ulp.
- **Typing.** The transcendentals answer a float. A power over an int base under a literal int exponent is an int
  at or above zero and a float below; an int pair otherwise is decided by the cells; every other pair is a float.
  The evaluator's typer and `@fuaran-ui/ui`'s static schema walk read the same rule.

**`project`, `groupBy`, `unpivot` and `pivot` refuse an output that names a column twice** (the reference's D35),
through one check, before any row is read. A table cannot hold two columns of one name; before this change the
evaluator answered one.

**What certifies it.** The shared corpus's `transformLaws` family at kit version 0.41.0: four `repeat-*-refused`
vectors and eight `power-*` vectors. The law runner reads `expected.tolerance` and compares a named column cell by
cell within its bound in ulps (a zero, a sign and a non-finite value exactly) and the rest of the table byte for
byte. Measured under Node: 0 ulp on every transcendental vector. The NaN and infinity rows, which the wire cannot
carry, are pinned by the suite beside the leg.

`@fuaran-ui/charts` and `@fuaran-ui/op-stream` bundle the workspace-internal evaluator twin, so they advance with
it; nothing else in them moves. The starter template's pins follow `@fuaran-ui/schema`, `@fuaran-ui/ui` and `@fuaran-ui/renderer`.

**Release-consistency patches, no surface moves:** `@fuaran-ui/renderer` 0.28.1, `@fuaran-ui/renderer-server` 0.25.2,
`@fuaran-ui/client` 0.13.1, `@fuaran-ui/react` 0.13.2, `@fuaran-ui/ai-tools` 0.14.2, `@fuaran-ui/mcp` 0.14.3 and
`@fuaran-ui/theme-manifest` 0.12.4. Each was published at `v0.31.0` with a `workspace:^` peer range that excludes
the advanced `schema`, `ops`, `ui` or `charts`; the patch is what makes the next pack write the range that admits
them.

### Recorded behaviour change — `@fuaran-ui/renderer` 0.29.0 and `@fuaran-ui/renderer-server` 0.26.0, `@fuaran-ui/charts` is an optional peer the host registers (Phase 2434)

_Unreleased: ahead of the newest tag, `v0.31.0`, which published renderer 0.28.0 and renderer-server 0.25.1. Both
standing drafts (renderer 0.28.1, renderer-server 0.25.2) were release-consistency patches; this change is of a
higher class, so each advances to the next minor rather than riding its draft. The starter template's renderer pin
follows._

**What changed.** Neither package's entry point imports `@fuaran-ui/charts` any more; the built `dist` of each
holds no charts import or require, and `peerDependenciesMeta` marks charts optional in both. A host that never
charts no longer needs it installed. A host that charts installs it and registers it once, before the first render:

```ts
import * as charts from '@fuaran-ui/charts';
import { registerCharts } from '@fuaran-ui/renderer';

registerCharts(charts);
```

The one registration serves both renderers: `@fuaran-ui/renderer-server` reads it through `@fuaran-ui/renderer`,
which it already peers on. `registeredCharts()` reads it back and `registerCharts(null)` clears it. The type
`ChartLowering` names the three functions the renderers call (`isLowered`, `lower`, `tryLowerSparkline`); the
charts module satisfies it. The standalone browser bundle inlines charts and registers it itself, so its consumers
are unchanged.

**The fallback, with nothing registered.** A `Chart` renders the placeholder an unlowered chart kind always has
(`fuaran-chart` holding `fuaran-chart-placeholder`), and a `Sparkline` renders the em-dash element
(`fuaran-sparkline fuaran-sparkline-empty`). Both tiers emit the same bytes, so a server-rendered page hydrates. No
render path throws. `packages/renderer/test/chartsAbsent.test.tsx` and
`packages/renderer-server/test/chartsAbsent.test.ts` prove it twice: from source with the charts module made to
throw on load, and from the built ESM and CJS entries in a Node process whose resolver refuses charts.

**What a host can observe.** A host that charts and does not register sees placeholders where it saw pictures. That
is the cost of this change, and it is why the class is above additive. The register-before-first-render rule
matters on the client: the React renderer memoises nodes (Phase 2074), so a registration made after a chart has
rendered is not picked up until that node re-renders. The declaration files still name charts' types (`ChartRow`,
`ChartLowerSpec`, `ChartLowering`); a TypeScript consumer without charts installed and without `skipLibCheck` sees
those references unresolved, while the JavaScript is unaffected.

**Why registration, and not a lazy import.** Three shapes were weighed. A dynamic `import()` behind the chart arm
makes the arm asynchronous, and `renderToHtml` returns a string synchronously, so it would change the public render
API; a bundler also resolves an `import('@fuaran-ui/charts')` literal at build time, so a browser host without charts
would fail to build. A guarded `require` does not exist in an ES module, and a bundler resolves it the same way. An
injected lowering keeps both render APIs unchanged and leaves the built output with no charts reference, which is
what lets the peer be optional for a bundled browser host as well as for Node.

### Recorded breaking change — `@fuaran-ui/schema` 0.28.0, `@fuaran-ui/ops` 0.32.0, `@fuaran-ui/ui` 0.26.0, `@fuaran-ui/charts` 0.15.0, `@fuaran-ui/renderer` 0.29.0 and `@fuaran-ui/renderer-server` 0.26.0, the row value gains an exact decimal (Phase 2006)

_Unreleased: rides the untagged drafts. Every one of these packages is already ahead of `v0.31.0` at a minor number
(Phases 2400 and 2434), which is where a pre-1.0 breaking change goes, so no number moves._

**`CellValue` gains `{ kind: 'Decimal'; value: string }`**, carrying the canonical decimal text, never a JS number. A
closed union gaining a case is the breaking class: an exhaustive `switch` over `CellValue` in a consumer (a column
`value` closure, a `Custom` cell format, an `Editable` handler) stops compiling until it handles the case. Twin of
the reference host's `CellValue.Decimal`; both hosts pin the same fixture bytes.

- **Added: `DecimalCell` and `isDecimalCell`** (`@fuaran-ui/schema`). A `Transform` row now carries a decimal column
  as a `DecimalCell` instead of a bare string, so the row projection can tell an exact number from text. Before this,
  the column read as `Text`: it sorted `'10'` before `'9'` and plotted as `0`. Its `String()` and `JSON.stringify`
  forms are the text, so a reader that wanted the text still gets it. Recognise one with `isDecimalCell` (it holds
  across two copies of the package), never `instanceof`. A bare string in a host-fed or decoded row stays `Text`.
- **Grid sort** (both renderers) orders `Decimal` cells exactly, through the core twin's `decimalCompare`: never
  lexically, never through a number. A decimal ranks after the numbers and before the booleans in a mixed column.
- **Added: `formatDecimal`** (`@fuaran-ui/ops`), and both renderers' `renderCellValue` call it: `Number`, `Currency`,
  `Percent` and `SignificantDigits` round half up at the declared place from the digits, so `12345678901234567.895`
  to two places is `12345678901234567.90`. Where the number is exact the bytes equal `formatNumber`'s. `None`,
  `Number` without `decimals` and `DateTime` give the canonical text; so do `Duration` and `RelativeTime`, because
  each reads its value through number arithmetic. **Added: `decimalCompare`** re-exported from `@fuaran-ui/ops`.
- **Charts** plot a decimal series: `numericOf` (`@fuaran-ui/charts`) is the ONE place a decimal becomes a number, a
  screen coordinate.
- **The row encoder** (`encodeRows`) writes a `DecimalCell` as its text: no wire byte moves.

**What a consumer does.** Add a `'Decimal'` arm to any exhaustive `switch` over `CellValue`. Code that read a decimal
`Transform` column with `typeof v === 'string'` now sees a `DecimalCell`; read its `text`, or `String(v)`.

**Certified by** `packages/renderer/test/decimalCell.test.ts` (the sorted order and the formatted text pinned byte
for byte, the float-parity sweep, the encoder's unchanged bytes), `packages/renderer-server/test/decimalCell.test.ts`
(the static tier's grid order and formatting) and `packages/charts/test/decimal-series.test.ts` (a decimal chart
lowers to the float chart of the same values).

### Recorded breaking change — `@fuaran-ui/schema` 0.28.0, `@fuaran-ui/ops` 0.32.0, `@fuaran-ui/ui` 0.26.0, `@fuaran-ui/charts` 0.15.0, `@fuaran-ui/op-stream` 0.12.0, `@fuaran-ui/renderer` 0.29.0 and `@fuaran-ui/renderer-server` 0.26.0, a column holds typed vectors (Phase 2205)

_Unreleased: rides the untagged drafts. Every one of these packages is already ahead of `v0.31.0` at a minor number,
which is where a pre-1.0 breaking change goes, so no number moves._

**`DataColumn` holds typed storage instead of a cell list**, as the reference's `Column` does from Core 1.0.0
(fuaran-core#417, #420, #422). `cells: readonly Cell[]` is gone; a column is `{ name, type, data: ColumnData }`, where
`ColumnData` is one typed vector and a `Validity` (`AllValid`, holding nothing, or a `Mask` of one byte per row):

| Column type                               | Storage                                                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `int`                                     | `Int32Array`                                                                                                                                      |
| `float`                                   | `Float64Array`                                                                                                                                    |
| `bool`                                    | `Uint8Array` of `0` / `1`                                                                                                                         |
| `string`                                  | `string[]`                                                                                                                                        |
| `date`                                    | `Int32Array` of days since 1970-01-01                                                                                                             |
| `timestamp`, `timestamp_ms`, `_us`, `_ns` | `Float64Array` of whole epoch seconds, plus an `Int32Array` fraction scaled to the unit (absent for `timestamp`, or where every fraction is zero) |
| `decimal`                                 | `string[]` of decimal texts                                                                                                                       |

- **Added** (`@fuaran-ui/ops`): `columnOfCells` builds a column from cells and refuses, by name, a cell its type cannot
  hold; `cellAt`, `columnCells` (the `toCells` bridge), `columnLength` and `isPresentAt` read one. `buildTable`
  (`@fuaran-ui/ui`) builds typed columns and throws a `TypeError` naming the column on such a cell.
- **The decoder builds the typed vectors directly**, and the encoder writes from them; every wire byte stands. Two values
  the storage cannot hold are now **refused at decode**, as the reference codec refuses them: an int outside 32 bits, and
  a `date` value that is not canonical `YYYY-MM-DD` text naming a day that exists. Before, the decoder kept any string in
  a date column and any number in an int column.
- **The evaluator works over typed columns.** Filter, sort, limit, distinct, the set operations and both sides of a join
  gather rows by index with no cell boxed; `count`, `sum`, `mean`, `stddev` and `median` read the vectors directly. A
  produced column is held at its type, so three things a cell list let through are refused by name: a `union` of two
  column types no type holds together (an int column over a float one is a float column, the reference's rule), a
  derived int outside 32 bits, and a derived date or instant whose text is not canonical.

**What a consumer does.** Replace `col.cells[i]` with `cellAt(col, i)`, `col.cells.length` with `columnLength(col)`, a
`col.cells` loop with `columnCells(col)`, and a literal `{ name, type, cells }` with `columnOfCells(name, type, cells)`.

**Measured** (Node 25, 100,000 rows of an int key, a float with nulls, a string and a date; held bytes are the heap plus
array buffers released when the table is dropped): a table holds **4.90 MB, from 26.53 MB**; a `groupBy` over the int
key with `sum`, `mean` and `count` takes **10.3 ms, from 34.7 ms** (medians of 15); decoding the 4.68 MB wire takes
about the same (74–107 ms against 83–94 ms); encoding takes **62 ms, from 50 ms**, the cost of writing a date's text
from its day count. The wire, its re-encode and the `groupBy` output hash identically before and after.

**Certified by** the shared corpus's `transformLaws` and `decimalLaws` families (unchanged vectors, run from the
package root), `packages/core-twins/test/column.test.ts` (each type's storage, the validity, the temporal text, the
refusals, the gather), `packages/core-twins/test/typedEvaluator.test.ts` (the verbs over typed columns and the three new
refusals) and `packages/ops/test/typedColumnCodec.test.ts` (decode into typed vectors, byte-identical encode, the two
decode refusals).

### `@fuaran-ui/conformance` 0.29.0 — the kpi-strip and filter-bar fragments gain holes (Phase 2471)

The bundled snapshot is re-synced to the specification commit `90b68a1`. The `frag-stdlib-kpi-strip` and
`frag-stdlib-filter-bar` declarations gain optional holes: per-figure format, trend and polarity, and up to four choice
filters. Their template bodies keep their bytes. Two new round-trip fixtures bind those holes:
`frag-stdlib-kpi-strip-ref-figures` and `frag-stdlib-filter-bar-ref-choices`. `manifest.json` gains their entries. No
refusal moves and no fixture leaves. **Additive.** 0.28.0 is in tag `v0.31.0`, so the number advances. Under the
pre-1.0 rules an additive change is a minor, so the next release is 0.29.0. An adapter certifying against the corpus
must decode a `HoleValueSpace.Enum`, which the IDL already carried and which these declarations are the first node
fixtures to exercise.

### Recorded breaking change — `@fuaran-ui/schema` 0.28.0, `@fuaran-ui/ops` 0.32.0 and `@fuaran-ui/conformance` 0.29.0, the column wire carries field metadata: unit, label, description, ext (Phase 2207)

_Unreleased: rides the untagged drafts. Each package is already ahead of `v0.31.0` at a minor number, which is where a
pre-1.0 breaking change goes, so no number moves._

**`SchemaEntry` gains four optional members** (WIRE_FORMAT §3.6.26, the reference's `Field`): `unit` (the canonical text
of the unit algebra), `label`, `description` and `ext` (a `ReadonlyMap<string, string>` of extension members, held
verbatim, a prototype-named key included). An entry that states none is the `{name, type}` it was, and keeps its bytes.
Adding optional members is additive for a TypeScript consumer.

- **The decoder reads, validates and canonicalises them.** A unit is read through the unit algebra and held canonical
  (`s-1.m` is `m/s`, `l` is `L`); an unparseable unit, a non-string `unit` / `label` / `description`, a non-object `ext`
  and a non-string `ext` member are each **refused**, naming the column and the reason (`malformed:`, the reference's
  `MalformedShape`). This is the breaking half: before, the decoder read past all four members, so a source carrying a
  bad one decoded and now it does not. An empty `ext` states nothing. A member the entry does not define is still read
  past.
- **The encoder writes the stated members only**, keys sorted. The guarded `tryEncodeDataSource` refuses a unit that is
  not spelled canonically, as it refuses a non-canonical decimal.
- **Added** (`@fuaran-ui/ops`): `encodeSchemaEntry`, `encodeSchemaDelta`, `canonicalUnit` and `unitRefusalText`, and
  the schema operations over metadata — `schemaFingerprint`, `diffSchema`, `patchSchema` (with the law
  `patchSchema(old, diffSchema(old, target))` = `target`) and `classifySchemaDelta` (a replaced or withdrawn unit on a
  depended-on column is `breaking`, a moved extension member `unknown`). The twins live in the workspace-internal
  `core-twins` (`unit.ts`, `schema.ts`) and are bundled.
- **`@fuaran-ui/conformance`**: the capability manifest claims `laws/fieldLaws` as `covered`.

**Certified by** the shared corpus's `laws/fieldLaws` family, all 43 vectors over its five cases
(`packages/ops/test/fieldLaws.test.ts`), `packages/core-twins/test/unit.test.ts` (every refusal class, the grammar's
edges, the replay law) and `packages/ops/test/fieldMetadata.test.ts` (verbatim extension keys, the named refusal, the
guarded encode).

### Recorded breaking change — `@fuaran-ui/schema` 0.28.0, `@fuaran-ui/ops` 0.32.0 and `@fuaran-ui/ui` 0.26.0, the evaluator propagates and checks units (Phase 2208)

_Unreleased: rides the untagged drafts. Each package is already ahead of `v0.31.0` at a minor number, which is where a
pre-1.0 breaking change goes, so no number moves._

**Three closed unions gain cases** (the reference's Phase 429, D29), the breaking class: `ColExpr` gains
`{kind:'convert', expr, unit}` (wire `{"$type":"convert","expr":…,"unit":"<canonical unit text>"}`, the unit decoded
to its canonical text), `ScalarFn` gains `'least'` and `'greatest'` (SQL `LEAST` / `GREATEST`: the winning cell by the
pinned cell ordering, a null propagating), and `EvalError` gains `UnitMismatch` (`step`, `expr`, `left`, `right`). An
exhaustive `switch` over any of them in a consumer stops compiling until it handles the new case.

- **The evaluator checks units over the step's schema before any row.** Addition, subtraction, comparison,
  `coalesce`, `case` arms, `least` / `greatest`, `in` and a join's key pairs require one unit among the operands that
  state one; products, quotients and integer-literal powers compose through the unit algebra; two stated units that
  are not one unit (`km` beside `m` included) are refused as `UnitMismatch`. `convert` tags an operand stating no unit,
  multiplies one of a compatible unit by the exact conversion factor, and is refused across dimensions.
- **Every verb carries the whole schema entry.** A projection, filter, sort, limit, distinct, a join's two sides, a
  group key, a pivot index and an unpivot id keep unit, label, description and extension members; a derive, an
  aggregate, a window column, a pivot value and the unpivot's `value` build their own entry, carrying the unit the check
  derives (a count and a ranking none) and no label. A union keeps the left's entry under the one unit the pair
  states; two stated units are refused, as they are for `intersect` / `except`. A pipeline over unitless columns answers
  exactly as it did.
- **The algebra twin (`core-twins/unit.ts`) gains** `mulUnit`, `divUnit`, `powUnit`, `compatibleUnits`, the exact
  `conversionFactor` and `ratioToFloat`, over the reference's atom scales and dimensions.

**Certified by** the shared corpus's `laws/transformLaws` family, whose `-unit-` vectors now run with every other
(`packages/ops/test/transformLaws.test.ts`), and `packages/core-twins/test/unitPropagation.test.ts` (the algebra, a test
per verb class — kept, dropped, unit-only — and a go-red: each refusal is a `UnitMismatch` and the same pipeline over
the same data answers once the units are withdrawn).

### Recorded breaking change — `@fuaran-ui/ops` 0.32.0 and `@fuaran-ui/conformance` 0.29.0, an `int` column value is a signed 32-bit integer (Phase 2484)

_Unreleased: rides the untagged drafts. Each package is already ahead of `v0.31.0` at a minor number, which is where a
pre-1.0 breaking change goes, so no number moves._

Breaking for wire READERS only (WIRE_FORMAT §3.6.28). An embedded `Transform` source's `int` column already refused a
value outside the signed 32-bit range (Phase 2205); two readings now match the reference codec as well:

- **A fractional value is refused, never truncated.** `2.5` in an `int` column decoded as `2`; it is now a
  `WRONG_TYPE` at the source, §7.1's integer-slot rule applied to a column value.
- **Inference reads a number by value.** A schema-less column of whole values holding one past the 32-bit range
  inferred `int` and was then refused; it now infers `float` and is accepted, as the reference reads it.

The out-of-range refusal's message names the rule (`an int column holds signed 32-bit integers`) rather than the
earlier `malformed:` wording; its code and path are unchanged. **Certified by** the corpus vectors
`grid-transform-int-bounds`, `reject-transform-int-above-int32`, `reject-transform-int-below-int32`,
`reject-transform-int-fractional`, `lenient-transform-int-whole-float-token` and
`lenient-transform-int-inferred-past-int32`, in the re-synced snapshot.

### Recorded breaking change — `@fuaran-ui/theme-manifest` 0.13.0 and `@fuaran-ui/conformance` 0.30.0, theme-manifest invariants are validated, not decoded strictly (Phase 2133)

_Unreleased: ahead of the newest tag, `v0.32.0`, which published theme-manifest 0.12.4 and conformance 0.29.0._

**What changed.** `InvariantKind` gains `{ kind: 'Unknown', name, members }`: an invariant whose wire kind
this host does not know is KEPT, with its other members as parsed, and round-trips through `decodeManifest` and
`encodeManifest`, where it used to be dropped. `invariantKindName` returns the wire kind for it. An object with no
non-empty string `kind` is still not an invariant. `validateManifest` (exported, with `ManifestDefect`,
`ManifestDefectCode` and `encodeManifestDefect`) is the validation pass every manifest host runs after its
tolerant decode, with the shared code table of the corpus's WIRE_FORMAT §13: `CONTRAST_FLOOR_OUT_OF_RANGE`
(`minRatio` outside [1, 21]), `CONTRAST_FLOOR_ROLE_EMPTY`, `CONTRAST_FLOOR_ROLE_UNBOUND`,
`USAGE_BUDGET_TOKEN_UNDECLARED` and `INVARIANT_KIND_UNKNOWN`. Decoding is unchanged otherwise, and the wire
bytes do not move.

**Why.** The byte law omits a member at its default, so `{"kind":"ContrastFloor","role":"x"}` is the canonical
encoding of a floor of 0, a floor every pair passes. A strict decoder would refuse every host's output and still
miss an explicit `0.5`, an unbound role and a dropped unknown kind; the defect is in the meaning, so it is checked
after decode.

**What it costs a consumer.** An exhaustive `switch` over `InvariantKind['kind']` under a `default: never`
pattern gains a case. Pre-1.0 that is a minor advance. The bundled corpus snapshot gains the style-observer
family's seven `manifest-validation` vectors, an additive conformance minor.

**What certifies it.** The corpus vectors `style-observer/manifest-validation-*.json`, run by
`packages/style-observer/test/corpusConformance.test.ts`; this host's own cases in
`packages/theme-manifest/test/validate.test.ts`; the tolerant-decode pin in
`packages/theme-manifest/test/manifest.test.ts`.

**Release-consistency patch.** `@fuaran-ui/style-observer` declares `@fuaran-ui/theme-manifest` as a
`workspace:^` peer, which `v0.32.0` published as a 0.12 range that excludes 0.13.0. The package's own suite
gains the new tier; its published code does not move. The repack writes `^0.13.0`: `@fuaran-ui/style-observer`
0.11.3 → 0.11.4.

### `@fuaran-ui/charts` 0.17.0, `@fuaran-ui/renderer` 0.31.0 and `@fuaran-ui/renderer-server` 0.28.0 — a derived chart draws its series in the order its source states (Phase 2976)

**Additive**, a minor because a spec interface gains an optional member (see the versioning policy above). The three
untagged patch drafts above `v0.33.6` (which published 0.16.0, 0.30.0 and 0.27.0) advance to minors: charts
0.16.1 → 0.17.0, renderer 0.30.1 → 0.31.0, renderer-server 0.27.1 → 0.28.0. The starter template's renderer pin
follows. No wire change: a table's
`schema` was always an ordered array; the rule is `WIRE_FORMAT.md` §3.6.29.

- **Lowering (`@fuaran-ui/charts`).** `ChartLowerSpec` gains the optional `columns` — the column order the rows'
  source states, never an authored chart member — and `derivedSeriesFields(xField, rows, columns?)` reads it. With an
  empty `yFields`, the listed series come first in list order; a listed name that is not a series is skipped, never
  an error; unlisted series follow, Ordinal. Absent or empty `columns` is the Ordinal order, so every existing golden
  lowers byte-identically; `tableModel` follows the same order. An additive surface: one optional interface member
  and one optional parameter.
- **Renderers.** `chartLowerSpecOf` fills `columns` from the resolved schema when the chart derives its series. A rows
  slot whose `Query` (or other non-`Transform`) value is canonical columnar data (§3.6.25) is read as that table: its
  rows, with its schema beside them as a `Transform` result's is (§3.6.27 applies to it). A value of any other shape
  resolves as before.
- **Certified by** `packages/charts/test/chart-lowering.test.ts` over the `chart-lowering/derived-order/` goldens the
  F# reference emits, byte for byte, and `packages/renderer/test/chartLowering.test.tsx` /
  `packages/renderer-server/test/derivedOrder.test.ts` on both renderers.

### Unreleased — declarative 2D `DrawingSpec.manipulation` slot across schema, codec, validator, and renderers (Phase 3076; additive)

_Unreleased: rides the standing untagged draft versions; no `package.json` version number moves._

- **Schema (`@fuaran-ui/schema`).** Regenerated IDL layer (`packages/schema/src/generated.ts`) adds two non-discriminated
  records (`DrawingAxisBinding`, `DrawingManipulation`) and optional `DrawingSpec.manipulation?: DrawingManipulation`,
  strictly omitted when absent so all five pre-existing `drawing-*.json` fixtures remain byte-for-byte identical.
  `defaults` gains `drawStyle`, `drawingAxisBinding`, `drawingManipulation`, and `drawing`.
- **Codec (`@fuaran-ui/ops`).** `decodeNode` enforces all Phase 3076 wire rejection rules (R1–R6 and R10: empty
  manipulation, blank or `host.`-prefixed `stateKey`, non-finite parameters, inverted bounds, out-of-bounds `initial`,
  non-positive or effectively inverted `zoom` bounds, zero `sensitivity`, non-positive `step`, duplicate `stateKey` across
  channels) with `WRONG_TYPE` at the canonical JSONPaths. `encodeNode` strictly omits absent `manipulation`, unset axis
  fields, and `reset: false`.
- **Authoring & validation (`@fuaran-ui/ui`).** `fuaran` gains `drawing`, `drawingSpec`, `drawingAxis`, and
  `withManipulation`. `preEmitValidate` enforces `FUARAN184`–`FUARAN189` (registered in `PRE_EMIT_FUARAN_CODES` and
  `validator-coverage.json`).
- **Interactive & SSR renderers (`@fuaran-ui/renderer`, `@fuaran-ui/renderer-server`).** Pure 2D manipulation math lives
  in `drawingManipulationModel.ts` (uniform `xMidYMid meet` coordinate inversion, gesture-start drag/pan deltas,
  two-finger pan+pinch, focus-or-modifier scroll-safe wheel zoom, reset, keyboard intent, `aria-keyshortcuts`, and
  strict `Action.SetState`/`Action.Chain` construction), mounted by `DrawingManipulationControl` on the client only.
  `packages/renderer/css/fuaran.css` syncs byte-identically to the reference stylesheet (`fv1:4fd8ef5c259c1597`, adding
  `.fuaran-drawing-interactive`, `.fuaran-drawing-surface`, `.fuaran-drawing-surface--dragging`, and `:focus-visible`).
  `@fuaran-ui/renderer-server` degrades inertly — emitting byte-identical `<svg class="fuaran-drawing">` markup with zero
  fake `tabindex`/role/listeners and zero `data-*` state-key disclosure.
- **Conformance (`@fuaran-ui/conformance`).** Bundled corpus snapshot synced to `ec1a8a2` (2 valid and 11 reject
  `drawing-manipulation` fixtures).

### Unreleased — declarative 2D `DrawingSpec.handles` slot across schema, codec, validator, and renderers (Phase 3077; additive)

_Unreleased: rides the standing untagged draft versions; no `package.json` version number moves._

- **Schema (`@fuaran-ui/schema`).** Regenerated IDL layer (`packages/schema/src/generated.ts`, `IDL_SHA256 = 980d5455...`)
  adds non-discriminated record `DrawingHandle` and omit-default `DrawingSpec.handles: readonly DrawingHandle[]`
  (bounded at `MAX_DRAWING_HANDLES = 64`), strictly omitted on the wire when empty so all seven pre-existing
  `drawing-*.json` fixtures remain byte-for-byte identical. `defaults` gains `drawingHandle` and updates `drawing` with
  `handles: []`.
- **Codec (`@fuaran-ui/ops`).** `decodeNode` enforces all 14 Phase 3077 wire rejection rules (R3/R4/R6–R10: blank or
  duplicate `id`, omitted bound axes, blank or `host.`-prefixed `xStateKey`/`yStateKey`, non-finite coordinates/bounds,
  inverted `xBounds`/`yBounds`, out-of-bounds `x`/`y`, non-positive `step`/`hitRadius`, `handles.length > 64`,
  same-handle/cross-handle duplicate `stateKey`, and cross-slot `manipulation`/`handles` state-key collision) with
  `WRONG_TYPE` at the canonical JSONPaths. `encodeNode` encodes `DrawingHandle` and `RangePair` canonically and omits
  `handles` when `[]`.
- **Authoring & validation (`@fuaran-ui/ui`).** `fuaran` gains `drawingHandle`, `withHandles`, and `handles?` on
  `DrawingOptions`. `preEmitValidate` enforces `FUARAN190`–`FUARAN198` (registered in `PRE_EMIT_FUARAN_CODES` and
  `validator-coverage.json`), including cross-slot `manipulation`/`handles` state-key collision checks.
- **Interactive & SSR renderers (`@fuaran-ui/renderer`, `@fuaran-ui/renderer-server`).** Pure 2D draggable handle math
  lives in `drawingHandlesModel.ts` (effective bounds, baseline resolution, uniform `xMidYMid meet` coordinate
  inversion, clamping, last-in-list hit-testing, Arrow/`Shift` 10×/`Ctrl` 0.1×/`Home` keyboard intent, and `role="slider"`
  ARIA derivation), mounted as an aligned `<svg class="fuaran-drawing-handles-overlay"><g class="fuaran-drawing-handles">`
  overlay inside `DrawingManipulationControl` with strict handle-over-surface hit precedence (`stopPropagation()` +
  pointer capture) and exclusive `Action.SetState`/`Action.Chain` dispatch. `packages/renderer/css/fuaran.css` syncs
  byte-identically to the canonical reference stylesheet (`fv1:aad124aea4f2ff95`). `@fuaran-ui/renderer-server` degrades
  inertly — emitting byte-identical `<svg class="fuaran-drawing">` markup with zero fake `tabindex`/`role="slider"` and
  zero `data-*` state-key disclosure.
- **Conformance (`@fuaran-ui/conformance`).** Bundled corpus snapshot synced to `d51ef06` (3 valid and 14 reject
  `drawing-handles` fixtures) and `host-capability-manifest.json` regenerated.

### Unreleased — `@fuaran-ui/ui@0.30.1` patch fix (`FUARAN087` on `Heatmap` row field)

- **`@fuaran-ui/ui` (`0.30.0` → `0.30.1`, patch fix).** `preEmitValidate` exempts `yFields[0]` (the categorical row field, `FUARAN170`) on `ChartKind.Heatmap` from `CHART_FIELD_TYPE_MISMATCH` (`FUARAN087`) while preserving `CHART_FIELD_UNGROUNDED` (`FUARAN086`) schema grounding on `yFields[0]` and both checks on `yFields[1]`.

### Unreleased — `@fuaran-ui/renderer@0.31.1` stylesheet fix (Phase 3152)

- **`@fuaran-ui/renderer` (`0.31.0` → `0.31.1`, patch fix).** `packages/renderer/css/fuaran.css` syncs byte-identically to the canonical reference stylesheet (`fv1:aad124aea4f2ff95`), replacing hardcoded `color: white` on `.fuaran-button-primary`, `.fuaran-button-destructive`, and `.fuaran-form-submit` with `--fuaran-tone-{brand|critical}-on-solid` fallback hooks (`#ffffff`), completing `.fuaran-toast-{default|subdued|brand}` border-color rules, and neutralising forced `.fuaran-split-pane` card chrome when a direct child owns its landmark or region surface. No TypeScript signature or wire byte changes.

### Unreleased — `@fuaran-ui/renderer@0.31.2` and `@fuaran-ui/renderer-server@0.28.1` SSR input and visualisation rulings (Phase 2384)

- **`@fuaran-ui/renderer-server` (`0.28.0` → `0.28.1`) and `@fuaran-ui/renderer` (`0.31.1` → `0.31.2`).** Aligns TypeScript SSR and client placeholder/input markup with Phase 2290 `R1–R18`: drops SSR `fuaran-button-unwired` while writing `data-fuaran-commit` on `CommitLocal` buttons; emits `selected="selected"` on selected `Select`, `Choice`, and optgroup options; adds `data-fuaran-field` alongside `id`, `fuaran-color-input`, and `ruleAttrs` (`pattern`, `minlength`/`minLength`, `maxlength`/`maxLength`, `data-fuaran-field-compare`, `min`, `max`, `step`, `readonly`) on Form inputs; emits `data-filter-name` / `data-filter-value` on Filter inputs; renders `div.fuaran-grid-exportable` with CSV export affordance button on exportable `DataGrid`s; emits canonical `[Chart: N rows — hydrates client-side]` and `[Map: N markers — hydrates client-side]` SSR placeholders without `fuaran-map-placeholder` or `fuaran-form-field-label`. Note in pre-1.0: the markup changes are breaking for selectors targeting `fuaran-button-unwired` in SSR, `fuaran-map-placeholder`, or unchosen Chart/Map placeholder classes, while the package bump rides the standing `^0.31.0` / `^0.28.0` pre-1.0 draft line cleanly.

### Unreleased — `@fuaran-ui/renderer@0.31.3` row layout, cell wrapping, and control-label unification (Phase 2875)

- **`@fuaran-ui/renderer` (`0.31.2` → `0.31.3`, patch fix).** `packages/renderer/css/fuaran.css` syncs byte-identically to the canonical reference stylesheet (`fv1:aad124aea4f2ff95`): horizontal layout stacks holding only inline/leaf children (`.fuaran-kind-{badge|text|button|link|icon|heading}`) align on `baseline` while unequal-height block rows keep `align-items: normal` (top/stretch); `.fuaran-table` and `.fuaran-grid` use `table-layout: fixed` with `overflow-wrap: anywhere` and `vertical-align: baseline` on `.fuaran-table-cell` / `.fuaran-grid-cell`, `margin-bottom: 0` on direct `.fuaran-node` cell children, `overflow-wrap: normal` on badges/pills/buttons, and `width: 2.25rem` on `.fuaran-grid-reorder-{header|cell}`; control labels (`.fuaran-form-label`, `.fuaran-form-field-label`, `.fuaran-select-label`, `.fuaran-filter-label`, `.fuaran-file-upload-label`) unify onto one shared rule (`--fuaran-text-sm`, `--fuaran-font-weight-medium`, `--fuaran-tone-subdued-fg`). No TypeScript signature or wire byte changes.

### Unreleased — `@fuaran-ui/renderer@0.31.4` remove unemitted stylesheet rules (Phase 2385)

- **`@fuaran-ui/renderer` (`0.31.3` → `0.31.4`, breaking for custom HTML referencing removed selectors).** Drops unemitted `.fuaran-form-field-label` and `.fuaran-map-placeholder` rules from `packages/renderer/css/fuaran.css` in lockstep with the canonical reference stylesheet (`fuaran#2385`), after confirming zero host renderers emit either class following `fuaran#2290` and `fuaran#2384`.

### Unreleased — `@fuaran-ui/renderer@0.31.4` CSS & paint emission grammar hardening (Phase 3033)

- **`@fuaran-ui/renderer` (rides `0.31.4`).** Hardens `isSafeCssValue` to reject `image-set(`, `src(`, and `cross-fade(` case-insensitively and across whitespace, `/*` comments, and unbalanced `(`, `[`, `{` brackets. Tightens `isColourValue` to reject trailing/multi-token colour bypasses and admit closed `var(--fuaran-<ident>)` paint references (`<ident>` non-empty `[a-z0-9-]+`, optional single non-`var` literal `isColourValue` fallback) while rejecting arbitrary `--*` prefixes and nested `var(...)`. Pinned against `wire-format-fixtures/sanitization/manifest.json` (`css-value`, `paint-value`, `theme-css`).

### `@fuaran-ui/schema` `0.30.1`, `@fuaran-ui/ops` `0.35.1`, `@fuaran-ui/theme-manifest` `0.13.4`, `@fuaran-ui/conformance` `0.30.7` (Phase 3035)

- **Additive wire-limit constants and enforcement**:
  - `@fuaran-ui/schema`: adds `MAX_MARKDOWN_DEPTH = 32` to `limits`.
  - `@fuaran-ui/ops`: bounds nested `Binding`, `ExprParams`, `BindingCase`, `BindingArgs`, and `Shape.Group` decoding at `MAX_NODE_DEPTH = 24` (`LIMIT_EXCEEDED`).
  - `@fuaran-ui/theme-manifest`: bounds DTCG token tree walks at `MAX_JSON_DEPTH = 256` (`LIMIT_EXCEEDED`) and exports `tryManifestFromJson`.
  - `@fuaran-ui/conformance`: marks the `limits` family `covered` in `host-capability-manifest.json` and adds the §21 depth-boundary corpus vectors (`nodes/limit-*-depth-at-max.json`, `reject/reject-limit-*-depth.json`, and `limits/`).
  - Pre-1.0 patch bumps keep all `workspace:^` dependents aligned cleanly.

### Unreleased — `@fuaran-ui/schema`, `@fuaran-ui/ui`, `@fuaran-ui/ops`, `@fuaran-ui/renderer`, `@fuaran-ui/renderer-server`, `@fuaran-ui/conformance` (Phase 3158)

- **Breaking pre-1.0 record widening on `StyleDelta` / `TreeOp.PatchStyle` (`@fuaran-ui/ops`, `@fuaran-ui/schema`) alongside additive optional styling axes**:
  - `@fuaran-ui/schema`: adds closed enums `Appearance` (`'Auto' | 'Plain' | 'Subtle' | 'Outline' | 'Solid'`) and `SurfaceRole` (`'Auto' | 'Canvas' | 'Region' | 'Sunken' | 'Chrome' | 'Overlay'`), plus optional `appearance?: Appearance` and `surface?: SurfaceRole` fields on `SemanticStyle` (default `'Auto'`, omitted on wire when `'Auto'`).
  - `@fuaran-ui/ops`: adds `appearance?` and `surface?` to `StyleDelta`, decodes/encodes them for `SemanticStyle` and `TreeOp.PatchStyle`, widens `decodeStyleDelta`'s field-list validation, and syncs schema/codec generators.
  - `@fuaran-ui/ui`: adds `node.withAppearance` and `node.withSurface` helpers.
  - `@fuaran-ui/renderer` and `@fuaran-ui/renderer-server`: export `appearanceVar` and `surfaceRoleVar`, emit `fuaran-appearance-*` / `fuaran-surface-*` before `fuaran-dir-*` when non-`'Auto'`, and sync `packages/renderer/css/fuaran.css` (`fv1:44bd49838d075ac2`) including inline underlined `Button` (`Appearance.Plain` + `StyleWeight.Compact`).
  - `@fuaran-ui/conformance`: updates `host-capability-manifest.json` and bundled corpus snapshot.

### Unreleased — `@fuaran-ui/schema`, `@fuaran-ui/ui`, `@fuaran-ui/ops`, `@fuaran-ui/renderer`, `@fuaran-ui/renderer-server`, `@fuaran-ui/validator`, `@fuaran-ui/conformance` (Phase 3159)

- **Breaking pre-1.0 orthogonal landmark `BoxRole`, leaf `DisplayKind.Divider`, and `FUARAN199` single-`<main>` validation (D78):**
  - `@fuaran-ui/schema`: replaces `BoxRole` (`'Dashboard' | 'Card' | 'Group' | 'Separator'`) with orthogonal landmark roles (`'Group' | 'Section' | 'Main' | 'Navigation' | 'Aside' | 'Header' | 'Footer'`, defaulting and omitting at `'Group'`), adds leaf `DividerSpec` / `DisplayKind` `'Divider'` (`{ label?: TextSource; orientation: Orientation }` omitted at `'Horizontal'`), adds `defaults.divider`, and changes `defaults.accessibility.dashboard` to `{ role: 'region' }`.
  - `@fuaran-ui/ops`: enforces the 7 canonical `BoxRole` cases on strict enum decode and `UpdateProp Box.Role`; implements unconditional `WIRE_FORMAT §16` lenient node lowering for `"Dashboard"` (`layout = Auto`, `role = 'Section'`), `"Card"` (`role = 'Section'` with `surface = 'Region'` and `appearance = 'Outline'` when `'Auto'` / unset), and childless `"Separator"` (lowered to `DisplayKind.Divider`, refusing non-empty `children` with `WRONG_TYPE` at `$.kind.children`).
  - `@fuaran-ui/ui`: adds `fuaran.box` and `fuaran.section`, updates `fuaran.dashboard` (`role: 'Section'`), `fuaran.card` (`role: 'Section'` + `surface: 'Region'` + `appearance: 'Outline'`), and `fuaran.divider` (`DisplayKind.Divider`), and enforces `FUARAN199` (`MAIN_LANDMARK_DUPLICATE_OR_NESTED`) per non-hidden document/`Mount` scope in `preEmitValidate`.
  - `@fuaran-ui/validator` (`0.12.0`): enforces `FUARAN199` single-`<main>` / non-nested `Main` box & `accessibility.role='main'` validation in the TypeScript source AST walker across static document and `Mount` scopes.
  - `@fuaran-ui/renderer` and `@fuaran-ui/renderer-server`: render every `BoxRole` onto its semantic HTML element (`<div|section|main|nav|aside|header|footer>`) with `.fuaran-box-{role}` honouring every `BoxLayout` (`Flex | Grid | Masonry | Auto`) and optional `heading`, render `DisplayKind.Divider` (`<hr>` or `<div role="separator">` with `.fuaran-divider*`), and sync `packages/renderer/css/fuaran.css` (`fv1:f16bfc790fd42bd9`).
  - `@fuaran-ui/conformance`: updates `host-capability-manifest.json`, bundled corpus snapshot, and `validator-coverage.json` (`FUARAN199`).

### Unreleased — `@fuaran-ui/schema`, `@fuaran-ui/ui`, `@fuaran-ui/ops`, `@fuaran-ui/renderer`, `@fuaran-ui/renderer-server`, `@fuaran-ui/conformance` (Phase 3160, D79)

- **Breaking pre-1.0 spec visual field retirement onto `Node.Style` (`SemanticStyle`) with `WIRE_FORMAT §16` lenient lowering (D79):**
  - `@fuaran-ui/schema`: regenerates IDL (`packages/schema/src/generated.ts`), removing the 11 duplicate visual fields (`MetricSpec.{tone,weight,emphasis}`, `HeadingSpec.variant`, `BadgeSpec.variant`, `ButtonSpec.variant`, `CalloutSpec.tone`, `ToastSpec.tone`, `ProgressSpec.tone`, `IconSpec.tone`, `FactSpec.{tone,emphasis}`, `LabelValueRowSpec.emphasis`) and the three retired enums (`BadgeVariant`, `ButtonVariant`, `HeadingVariant`), and updates `defaults`.
  - `@fuaran-ui/ops`: implements unconditional `WIRE_FORMAT §16` lenient decode lowering from all 10 legacy kinds onto `Node.style` (explicit non-default `style` axes win per axis; canonical encode omits them; invalid legacy values refuse at `$.kind.<field>` with `UNKNOWN_DU_CASE`/`WRONG_TYPE`) and drops the retired `UpdateProp` branches in `apply`.
  - `@fuaran-ui/ui`: removes retired option properties from `MetricOptions`, `HeadingOptions`, `BadgeOptions`, `ButtonOptions`, `CalloutOptions`, `ToastOptions`, `ProgressOptions`, `FactOptions`, and `LabelValueRowOptions`, and adds ergonomic `fuaran.{primaryButton,secondaryButton,tertiaryButton,destructiveButton}` constructors.
  - `@fuaran-ui/renderer` and `@fuaran-ui/renderer-server`: resolve badge, button, heading, metric, fact, callout, toast, progress, icon, and label-value-row styling solely from `Node.style` (`badgeVariantClass`, `buttonVariantClass`, `headingVariantClass`).
  - `@fuaran-ui/conformance`: syncs bundled corpus snapshot (`046582f`) and regenerates `host-capability-manifest.json`.

### Unreleased — `@fuaran-ui/schema`, `@fuaran-ui/ui`, `@fuaran-ui/ops`, `@fuaran-ui/renderer`, `@fuaran-ui/renderer-server`, `@fuaran-ui/conformance` (Phase 3179, D80)

- **Sandboxed inline-document `Embed` (`srcDoc`) and container-scoped `Box.themeScope` (D80):**
  - `@fuaran-ui/schema`: makes `EmbedSpec.src` optional (`Binding<string> | undefined`), adds optional `EmbedSpec.srcDoc?: string` and `BoxSpec.themeScope?: Readonly<Record<string, string>>`, and exports the shared CSS / theme-scope / `srcDoc` emission-grammar predicates (`isFuaranCustomPropertyName`, `isSafeThemeScopeValue`, `findSrcDocUnsafeReason`, `isSafeStyleContentValue`, `isSafeCssValue`, `cssRefusalAttribute`).
  - `@fuaran-ui/ops`: enforces `Embed` `src XOR srcDoc` in `decodeNode` (`WRONG_TYPE` at `$.kind.srcDoc` when both are set; `MISSING_FIELD` at `$.kind.src` when neither is set; `MaxStringLength` on `srcDoc`), validates `Box.themeScope` keys (`^--fuaran-[a-z0-9-]+$`) and CSS values (`WRONG_TYPE` at `$.kind.themeScope.<key>`), and handles `Src <-> SrcDoc` toggles in `apply` (`replaceBinding` + `UpdateProp`).
  - `@fuaran-ui/ui`: makes `EmbedOptions.src` optional, adds `EmbedOptions.srcDoc`, `fuaran.embedHtml`, `BoxOptions.themeScope`, and `fuaran.withThemeScope`, and allocates pre-emit defect codes `FUARAN200` (`EMBED_SOURCE_SHAPE`), `FUARAN201` (`EMBED_INLINE_PERMISSIONS_DISALLOWED`, superseding `FUARAN116` on inline docs), `FUARAN202` (`EMBED_UNSAFE_SRCDOC`), and `FUARAN203` (`UNSAFE_BOX_THEME_SCOPE`).
  - `@fuaran-ui/renderer` and `@fuaran-ui/renderer-server`: render `Embed.srcDoc` strictly as `<iframe sandbox="" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" srcdoc="...">` (with defence-in-depth `sanitizeEmbedSrcDoc`, zero `src` or `allow` attributes), emit sorted `--fuaran-*` properties on `Box` containers (including strict-CSP slot `"theme"` with `<style nonce="...">` rule deduplication and `data-fuaran-css-refused="themeScope"` markers on invalid values), and export `scopeBoxTheme`.
  - `@fuaran-ui/conformance`: updates bundled corpus snapshot and `validator-coverage.json` (`FUARAN200`–`FUARAN203`).

### Unreleased — `@fuaran-ui/schema`, `@fuaran-ui/ui`, `@fuaran-ui/ops`, `@fuaran-ui/renderer`, `@fuaran-ui/renderer-server`, `@fuaran-ui/conformance` (Phase 3180, D81)

- **Masked `TextFormat.Password`, bounded `Box.keyBindings`, `ScrollArea.followEnd`, and `FormFieldKind.Slider` (D81):**
  - `@fuaran-ui/schema`: regenerates IDL (`packages/schema/src/generated.ts`), adds `BoxKey`, `KeyBinding<TMsg>`, optional/omit-empty `BoxSpec.keyBindings`, `ScrollAreaSpec.followEnd` (default `false`), `TextFormat` case `'password'`, and `FormFieldKind.Slider` (`min`, `max`, optional `step`/`unit`, optional `value`/`onChange`), and updates `WithDefaultsResult`/`Defaulted` so `Defaulted<'Box', never>` keeps `keyBindings` covariant.
  - `@fuaran-ui/ops`: encodes/decodes `KeyBinding`, `Box.keyBindings` (rejecting duplicate `BoxKey` values with `WRONG_TYPE` at `$.kind.keyBindings[i].key`), `ScrollArea.followEnd`, `TextFormat.password`, and `FormFieldKind.Slider` (enforcing finite `min < max` and finite `step > 0`), and handles `UpdateProp` for `Box.KeyBindings` and `ScrollArea.FollowEnd` in `apply`.
  - `@fuaran-ui/ui`: adds `fuaran.withKeyBindings`, `ScrollAreaOptions.followEnd`, `formFieldKind.slider` / `sliderDeclarative`, and `filterField.slider`, and allocates pre-emit defect codes `FUARAN204` (`DUPLICATE_BOX_KEY_BINDING`), `FUARAN205` (`SLIDER_INVALID_BOUNDS`), and `FUARAN206` (`SLIDER_VALUE_OUT_OF_RANGE`).
  - `@fuaran-ui/renderer` and `@fuaran-ui/renderer-server`: render `TextFormat.password` with `type="password"`, `autocomplete="off"`, `spellcheck="false"`; render `Box.keyBindings` with `tabindex="0"`, `data-fuaran-key-bindings`, client `onKeyDown` routing through `canDispatch` with editable-target suppression except `Escape`; render `ScrollArea.followEnd` with `data-fuaran-follow-end="true"` and 24px sticky auto-scroll effect; and render `Slider` `<input type="range">` with clamped value, `aria-value*`, and optional `aria-valuetext` / `data-fuaran-slider-unit`.
  - `@fuaran-ui/conformance`: updates bundled corpus snapshot (`2c53529`) and `validator-coverage.json` (`FUARAN204`–`FUARAN206`).

### Unreleased — `@fuaran-ui/renderer` (Phase 3161; breaking `Theme` widening)

- **191-variable `:root` bijection, orthogonal `Appearance` × `Tone` / `Weight` / `Emphasis` rules, and 5-layer runtime state CSS (`fuaran#3161`, breaking `Theme` interface widening):**
  - `@fuaran-ui/renderer`: widens `Theme` (`Surfaces`, `ToneStops`, `ToneStateStops`, `ToneStates`, `Fonts`, `FocusRing`, `AccentTokens`, `CodeSyntaxTokens`, `ControlHeights`, `Measure`, `Gutter`, `SectionAutoTokens`; retiring `Interaction` / `ToneStateMatrix`), aligns `defaultTheme` and `themeToCssVariables` to the exact 191-variable `:root` bijection emitted by `Fuaran.UI.ColourDesigner` and `fuaran-reference.css` (keeps tolerant `themeFromJson` decoding for legacy themes), and ships byte-synced `packages/renderer/css/fuaran.css` containing the widened `:root` block, 7-tone `Appearance` rules, `.fuaran-weight-*`/`.fuaran-emphasis-*` rules, and 5-layer orthogonal runtime state cascade preserving `--fuaran-selection-bg` and `--fuaran-selection-indicator` under selected+hovered and selected+disabled controls. **Breaking** for callers constructing full `Theme` literals (use `themeWith(overrides)`).

### Unreleased — `@fuaran-ui/renderer` (Phase 3162; additive `fuaran-mechanics.css` export)

- **Standalone `fuaran-mechanics.css` package export and concatenated `@layer` `fuaran.css` (`fuaran#3162`, additive):**
  - `@fuaran-ui/renderer`: ships standalone `packages/renderer/css/fuaran-mechanics.css` (byte-synced from `Fuaran.UI.Renderer/content/fuaran-mechanics.css`) and exports `./css/mechanics` and `./css/fuaran-mechanics.css` alongside `./css` (`packages/renderer/css/fuaran.css`, deterministically concatenated from `fuaran-mechanics.css` + `fuaran-reference-skin.css` with `@layer fuaran.mechanics, fuaran.surfaces, fuaran.components, fuaran.utilities;` and `.fuaran-box-section:not([class*="fuaran-appearance-"])` / `.fuaran-box-aside:not([class*="fuaran-appearance-"])` separation-token rules). Existing `@fuaran-ui/renderer/css` consumers remain unaffected.

### Unreleased — `@fuaran-ui/charts` 0.17.1 and `@fuaran-ui/conformance` 0.30.9 — a chart with end labels writes the labels a reader looks for (Phase 3194)

A behavioural fix with **no surface change**: no export, signature or type moves. Under `dataLabels: "Ends"` the
lowering measured three rooms wrongly, and each dropped the label a reader looks for: a total or a series end near
the top of the value axis, every end label on a date axis, and the larger values of a grouped bar. The rules are
`WIRE_FORMAT.md` §3.6.42, the same on every host:

- **The top band.** Above a positive cap and above an end label, the room runs to the bottom of what the frame
  draws above the plot (title, subtitle, a top legend row, the display-unit slot), capped at the plot's top edge,
  plus the padding. It no longer stops at the plot's top edge.
- **One side for the end labels.** Where the widest admitted end label does not fit right of the last point,
  every end label is written left of it, end-anchored.
- **One width decision for grouped caps.** Every grouped cap label passes the width test on the widest of them,
  or none is drawn.
- **A data label yields to an annotation label** whose box it would overlap.

No existing `chart-lowering/*` golden moves. `packages/charts/test/chart-lowering.test.ts` certifies the nine new
vectors (`bar-labels-stacked-peak`, `bar-labels-stacked-peak-legend-top`, `bar-labels-top-band-full`,
`line-labels-peak`, `line-labels-temporal`, `area-labels-temporal`, `bar-labels-grouped-width-over`,
`bar-labels-grouped-width-fits`, `line-labels-event-marker`) byte for byte against the F# reference.

One rendered output moves. In `@fuaran-ui/renderer`'s corpus snapshot of `nodes/chart-data-labels.json`, the Q2
bar is capped at the axis maximum, directly under the title. It now carries its `150` label (rule 1: the title's
baseline leaves 35 px above the cap). The test and the renderer's sources are unchanged.

`@fuaran-ui/conformance` 0.30.9 is a patch with no surface change. Its bundled corpus snapshot is re-synced to the
corpus commit that adds the vectors. No bundled fixture changes: `chart-lowering/` is not a bundled family, so only
`corpus/snapshot.json` moves.

### Unreleased — `@fuaran-ui/charts` 0.17.2 — the chart lowering is restructured into stages (Phase 2800)

A patch with **no surface change**: no export, signature or type moves. The single series lowering in
`src/lower.ts` is restructured into stage functions at the reference host's boundaries (series data, value axis,
category axis, frame, legend layout, plot area, axis chrome, series marks, annotations, data labels, legend and
titles, the pie, and the accessible summary), composed in that order. The lowered output is byte-identical: no
`chart-lowering/*` golden moves.

### Unreleased — `@fuaran-ui/renderer@0.31.5` and `@fuaran-ui/renderer-server@0.28.2` inline-document `Embed` under Trusted Types, and State-bound text over non-strings (Phase 3179 follow-up)

- **`@fuaran-ui/renderer` (`0.31.4` → `0.31.5`, patch fix).** An `Embed` carrying `srcDoc` emitted it as a React prop, and React stringifies an attribute value before `setAttribute`, so under `require-trusted-types-for 'script'; trusted-types fuaran-renderer` the browser refused it inside React's commit and the whole mounted tree unmounted; a minted `TrustedHTML` passed as the prop is refused the same way. On the client the frame now takes no `srcDoc` prop: a ref assigns the value minted through the `fuaran-renderer` policy to the frame's `srcdoc` property, once per document (an unchanged document is not re-assigned, so the frame does not reload), and removes the attribute on cleanup. A server render (`renderToString` / `renderToStaticMarkup`) still emits the `srcdoc` attribute, so server markup and hydration are unchanged; `sandbox=""` and `sanitizeEmbedSrcDoc` are unchanged. Pinned by `test/embedSrcDocTrustedTypes.test.tsx`, which emulates the enforcement at that sink, and by the sink scan in `test/trustedTypes.test.ts`, which now covers the `srcdoc` property assignment and refuses a client `srcDoc` prop.
- **`@fuaran-ui/renderer` (same release, patch fix).** A scalar slot (`TextSource.Bound` and the numeric and boolean slots) reading a `State` key handed the stored JSON value on unchanged, so a boolean reached React as a child and rendered nothing, and an object threw ("Objects are not valid as a React child") and unmounted the tree. A stored scalar now reads through the slot's own cell coercion, as a `Transform`'s cell does (`true` → `"true"`, `4471` → `"4471"`), a stored `null` is the slot's empty state, and an array or object is a binding error (the empty slot) rather than an object, as the reference resolver answers. A mistyped scalar in a numeric or boolean slot (the text `"3.5"` in a numeric one) is likewise a binding error. An unwritten key, and a host's own non-JSON value, resolve as before. Pinned by `test/boundStateText.test.tsx`.
- **`@fuaran-ui/renderer-server` (`0.28.1` → `0.28.2`, patch fix).** The server's bindings twin takes the same State change, so SSR and hydration agree: a stored boolean or number in a scalar slot serves as its text, a stored `null`, array or object serves the empty slot. Pinned by `test/boundStateText.test.ts`, which asserts both tiers, and by the existing `test/bindingsParity.test.ts` lock.

### Unreleased — `@fuaran-ui/renderer@0.31.6` and `@fuaran-ui/renderer-server@0.28.3` form controls over a State key read the stored value as their field's payload

- **`@fuaran-ui/renderer` (`0.31.5` → `0.31.6`, patch fix, additive surface).** A form control reading a `State` key took the stored JSON value as it found it, so a value of the wrong shape reached the control: a number under a text field showed as text, the string `"true"` checked a checkbox, an object reached the input as `[object Object]`, and a token list holding a number showed it as a chip. Each field kind now reads the key through its own payload decoder (`decodeFieldText`, `decodeFieldNumber`, `decodeFieldBool`, `decodeFieldRange`, `decodeFieldDateRange`, `decodeFieldTokens`, exported with `tryResolveFieldValue`), as the reference renderer does: a value the payload cannot read is the control's empty default. The `Range` and `DateTimeRange` pairs read the canonical `{min, max}` / `{from, to}` object as well as the `[a, b]` array the control writes back. An unwritten key and every other binding resolve as before. Pinned by `test/fieldValueOverState.test.tsx`.
- **`@fuaran-ui/renderer-server` (`0.28.2` → `0.28.3`, patch fix: rendered output).** The server's form controls read a `State` key through the same decoders, so SSR and hydration agree: a value of the wrong shape serves the control's empty default (`value=""` rather than `value="4471"` or `value="[object Object]"`), and the pair kinds serve the canonical object spelling. Pinned by `test/fieldValueOverState.test.ts`.

### Unreleased — `@fuaran-ui/renderer@0.31.7` a click on a rating's star chooses that star

- **`@fuaran-ui/renderer` (`0.31.6` → `0.31.7`, patch fix: the shipped stylesheets).** `css/fuaran.css` and `css/fuaran-mechanics.css` are regenerated from the canonical sheet. A form stretched a writable `Rating` across its row, and the layer of click targets with it, so a click on the fifth star of five chose one and a half. `.fuaran-rating` is now its click layer's containing block and is sized to its stars (a rating in a form no longer fills the row), and in a form the layer stops short of the control's `--fuaran-space-sm` padding. No markup or class changes. A host that worked round this with its own rules on the control can drop them; one that gives a form's rating a different inline padding sets the same `inset-inline` on `.fuaran-rating-hits`.

### Unreleased — `@fuaran-ui/renderer@0.32.0` a style is painted once, and the reference look adds no frame (Phase 3205)

- **`@fuaran-ui/renderer` (`0.31.7` → `0.32.0`, breaking in appearance: the shipped stylesheets and `defaultTheme`).** `css/fuaran.css` and `css/fuaran-mechanics.css` are regenerated from the canonical sheet; no markup, class or exported type changes. What a host sees:
  - **One painter per kind.** A button or badge with a declared appearance draws it on the control only; its wrapper no longer draws a second, full-width frame or fill. A badge now draws Plain, Outline and Solid itself (Subtle is its pill, as before).
  - **No automatic frame.** The default separation is `Rules`: an undeclared Section draws a hairline above itself with no box, and an undeclared Aside a hairline beside itself. `defaultTheme.sectionAuto` and the `:root` `--fuaran-section-auto-*` / `--fuaran-aside-auto-rule-start` values move together (the `:root` bijection holds). A Section or Aside with a declared appearance, or on a Region, Sunken, Chrome or Overlay surface, gets no automatic treatment at all, where before the automatic frame was drawn inside the declared one.
  - **A box on a Region surface pads its content** (the rule never matched before).
  - **Segmented controls** take their track from `--fuaran-tone-subdued-bg` and their dividers from `--fuaran-surface-rule` when the host sets no `--fuaran-segmented-*` value, so they read in a dark theme.
  - **Controls draw in the page's typeface** (`font-family: inherit`, zero specificity: a host rule naming a family wins).
  - **A code block's Copy button sits above the code**, at the inline end, instead of over its first line.
  - **`@fuaran-ui/client` and `@fuaran-ui/react` (`0.13.4` → `0.13.5`, release-consistency patch, no source change).** Both peer-depend on `@fuaran-ui/renderer` through `workspace:^`; the published `^0.31.4` range excludes `0.32.0`, so each advances and the next pack writes `^0.32.0`.
  - **To restore the old frame**, set on `:root`: `--fuaran-section-auto-border-width: var(--fuaran-border-width); --fuaran-section-auto-border-color: var(--fuaran-surface-control-border); --fuaran-section-auto-rule-top: 0px solid transparent; --fuaran-section-auto-radius: var(--fuaran-radius-sm); --fuaran-section-auto-padding: var(--fuaran-space-lg); --fuaran-aside-auto-rule-start: 1px solid var(--fuaran-surface-control-border);` (or pass the same values in a `Theme`'s `sectionAuto`).

### Unreleased — `@fuaran-ui/renderer@0.32.0` and `@fuaran-ui/renderer-server@0.28.3` a narrow screen keeps the layout the author declared (Phase 3206)

- **`@fuaran-ui/renderer` (rides the untagged `0.32.0`, breaking in appearance below 768px; additive in markup) and `@fuaran-ui/renderer-server` (rides the untagged `0.28.3`, additive in markup).** `css/fuaran.css` and `css/fuaran-mechanics.css` are regenerated from the canonical sheet. What a host sees:
  - **A wrapping row stays a row.** Below 640px a row that does not wrap still becomes a column; a wrapping row (`.fuaran-stack-wrap`) takes the lines it needs.
  - **A narrow screen only ever reduces columns.** A grid or masonry from a count above two becomes two below 768px and one below 640px; a count of two stays two until 640px; a grid or masonry of one stays one (it was widened to two between 641 and 768px).
  - **A declared template is left as written at every width**, and where its tracks are wider than the screen (`200px 1fr 200px` on a phone) the grid scrolls inside itself (`overflow-x: auto`, below 768px only), so the page never overflows sideways.
  - **Both renderers state the fact the rules need, beside the layout class:** `fuaran-layout-grid-declared` (a `templateColumns` was declared, even one the emission grammar refused), `fuaran-layout-grid-single` (a grid from `cols: 1`), `fuaran-layout-masonry-single` (a masonry of one). Identical inline and under `strictCsp`, on a headed box's body and an unheaded box, and the same as every other host emits. A count above one adds nothing.
  - **Specificity is unchanged**: each exclusion sits in `:where()`, so a host override that worked before still works. Above 768px nothing changes.
  - **The stylesheet's vocabulary fingerprint moves** `fv1:a1bf6735327dd490` → `fv1:129a4068acc1c210`, as the class vocabulary gained the three classes.
  - **To keep the old collapse** for one tree, override in the host's own `@media` rule: `flex-direction: column` on a wrapping row, or `grid-template-columns: 1fr !important` on `.fuaran-layout-grid-declared`.

### Unreleased — `@fuaran-ui/renderer@0.32.1` text in a light Solid section reads, and the subdued pair reaches 4.5:1 (Phase 3220)

- **`@fuaran-ui/renderer` (`0.32.0` → `0.32.1`, patch fix: the shipped stylesheet and `defaultTheme`).** `css/fuaran.css` is regenerated from the canonical sheet; no markup, class or exported type changes. What a host sees:
  - **A Solid Section or Aside is a surface of its own.** Inside one, the neutral inks (`--fuaran-tone-default-fg`, `--fuaran-tone-subdued-fg`, the three `--fuaran-surface-*-ink`) take the wrapper's on-solid ink and the neutral fills (`--fuaran-tone-default-bg`, `--fuaran-tone-subdued-bg`, `--fuaran-surface-bg`) go clear. In the light look, Markdown, a card heading, a nested outlined button and a nested metric read 1:1 against the fill before; they now take the on-solid ink. A nested node with a tone of its own keeps its pair.
  - **The light subdued ink moves from `#6b7280` to `#636b79`**, and with it `--fuaran-surface-secondary-ink` and `--fuaran-surface-muted-ink`, in `:root`, every fallback and `defaultTheme` (`tones.subdued.fg`, `surfaces.surfaceSecondaryInk`, `surfaces.surfaceMutedInk`): the subdued pair reads 4.88:1, up from 4.39:1. The subdued solid fill and the disabled ink stay `#6b7280`; dark is unchanged; the `:root` bijection holds.
  - **A code block's code takes the theme's monospace stack** (`var(--fuaran-font-mono, …)`), as do the custom-kind placeholder's property and defect lines, instead of the browser's generic `monospace`.
  - **A callout draws a declared appearance once**, on the callout box: Plain drops the tint, Outline draws a 1px tone frame with the start stripe kept, Solid fills the box. Its wrapper no longer draws a second frame.
  - **The four `.fuaran-card` weight and emphasis selectors are removed**; no renderer emits the class `fuaran-card`, so they matched nothing.

### Unreleased — `@fuaran-ui/schema` 0.31.0, `@fuaran-ui/charts` 0.18.0 and `@fuaran-ui/conformance` 0.30.11 — a horizontal Bar and facets under shared scales (Phase 2843, D86)

- **`@fuaran-ui/schema` (`0.30.1` → `0.31.0`, minor: breaking for a TypeScript literal author).** The structural layer
  is regenerated from `idl.json`. `ChartSpec` gains `orientation` (the existing `Orientation`; an omit-default member
  that defaults to `Vertical` and is omitted there on the wire) and `facetField` (optional). As an omit-default member,
  `orientation` is REQUIRED in the full `ChartSpec<TMsg>` type, the way `stacked` is: a literal that builds a full
  spec must now state `orientation: 'Vertical'`. A spec authored through `withDefaults` is unaffected. Every
  pre-2843 wire tree decodes and encodes byte-identically.
- **`@fuaran-ui/charts` (`0.17.2` → `0.18.0`, additive).** `ChartLowerSpec` gains `orientation?` and `facetField?`. New
  exports: `horizontalApplies`, `facetApplies`, `facetKeysOf` and `MAX_FACETS` (12). The lowering follows
  `WIRE_FORMAT.md` §3.6.43, as the reference host does:
  - A `Bar` declaring `Horizontal` on a category axis draws its categories down the left and its values along the
    bottom, so a ranked bar list reads top to bottom. Its event markers and range bands are not drawn (`FUARAN207`).
  - A `facetField` on a Bar, Line, Area or Scatter draws one panel per distinct value, in a near-square grid, under
    the whole chart's value scale and, on a continuous x, its x scale. A chart with more than 12 panels is drawn as
    the refusal and offers no table, never a truncated grid. A panel's mark ids carry its facet key after their first
    part (`series|facet|category`).
  - The table model gains the facet column after the x column.
  - The summary gains `Bars drawn horizontally` and `In k panels by <field>`.
  - On a kind that does not read it, each member is neutralised.
    `packages/charts/test/chart-lowering.test.ts` certifies the eleven `chart-lowering/layout/` vectors byte for byte
    against the F# reference. No earlier golden moves.
- **`@fuaran-ui/conformance` (`0.30.10` → `0.30.11`, patch).** The bundled corpus snapshot and `corpus/schema.json`
  are re-synced to the corpus commit that adds the vectors and the two members. The capability manifest declares
  `Kind.Chart.orientation` and `Kind.Chart.facetField`.
- **`@fuaran-ui/ops` (`0.35.1` → `0.35.2`), release-consistency patch, no source change.** Its codec reads and writes
  both members through the generic record codec over the regenerated IDL. Its round-trip arbitrary now draws them.
- **Release-consistency patches, no source change:** `@fuaran-ui/ai-tools` 0.14.6, `@fuaran-ui/client` 0.13.6,
  `@fuaran-ui/mcp` 0.14.9, `@fuaran-ui/op-stream` 0.12.5, `@fuaran-ui/react` 0.13.6, `@fuaran-ui/renderer-server`
  0.28.4, `@fuaran-ui/theme-manifest` 0.13.5 and `@fuaran-ui/ui` 0.30.2. Each depends on `@fuaran-ui/schema` (and
  `renderer-server` on `@fuaran-ui/charts`) through `workspace:^`. The ranges the tag published exclude the new
  minors, so the next pack writes the new ranges. The starter template pins `@fuaran-ui/schema` `^0.31.0` and
  `@fuaran-ui/ui` `^0.30.2`.
- `@fuaran-ui/renderer`'s bridge threads both members. The orientation crosses only off its default. This rides the
  untagged `0.32.1`.

### Unreleased — `@fuaran-ui/renderer@0.33.0` the narrow-screen column rules, declared as data (Phase 3221)

- **`@fuaran-ui/renderer` (`0.32.1` → `0.33.0`, additive: a new export).** `narrowColumnRules` (with the types `NarrowColumnRule` and `NarrowColumnLayout`) states, in stylesheet order, the four rules by which the packaged sheets reduce a column count below 768px and 640px: for each, the layout (`grid` or `masonry`), the media condition, its `maxWidth` in px, the property and value it sets (always `!important`), the columns it lays out, and `fromCount`, the smallest authored count it acts on. A grid whose `templateColumns` was declared is never reduced. A page that explains or previews the collapse reads these facts instead of matching the sheet's selectors, which are free to change. The rows are frozen. Exported from the root and, React-free, from the new `@fuaran-ui/renderer/narrow-column-rules` subpath, so such a page does not load the renderer. No stylesheet, markup, class or existing export changes. Pinned by `test/narrowColumnRules.test.ts`, which holds the declaration and both sheets together in both directions: every `!important` declaration under a `max-width` condition in either sheet is a row, every row is a rule in both sheets in the declared order, and each row's `fromCount` is what its selectors match over the classes every host emits.
- **`@fuaran-ui/client`, `@fuaran-ui/react` (`0.13.6`) and `@fuaran-ui/renderer-server` (`0.28.4`), release-consistency, no source change.** Each peer-depends on `@fuaran-ui/renderer` through `workspace:^`; the published `^0.32.0` range excludes `0.33.0`, so the next pack writes `^0.33.0`. Each rides the untagged patch Phase 2843 opened above; none advances again. The `ts-starter` template's renderer pin moves to `^0.33.0` with it. Renderer `0.33.0` also carries the chart bridge change Phase 2843 recorded as riding `0.32.1`.

### Unreleased — `@fuaran-ui/ops` 0.35.3, `@fuaran-ui/charts` 0.18.1, `@fuaran-ui/op-stream` 0.12.6, `@fuaran-ui/ui` 0.30.3 and `@fuaran-ui/conformance` 0.30.12 — the DataFrame twin's `round`, rolling mean and `abs` answer as the reference does (Phase 3232)

- **`@fuaran-ui/ops` (`0.35.2` → `0.35.3`), `@fuaran-ui/charts` (`0.18.0` → `0.18.1`), `@fuaran-ui/op-stream` (`0.12.5` → `0.12.6`) and `@fuaran-ui/ui` (`0.30.2` → `0.30.3`), patch fix: the bundled DataFrame twin.** Each bundles the workspace-internal `core-twins`, whose evaluator now answers three cases the way the reference does. No export, type or signature changes. What a caller sees:
  - **`round` reads the fraction exactly** (`x - floor x`, or `ceil x - x` below zero) and compares it with one half, so `0.49999999999999994` rounds to `0` (it answered `1`) and an odd whole float between 2^52 and 2^53 is its own rounding (it answered the next one up).
  - **A rolling mean whose window total leaves the float range while every value is finite** is summed again at a quarter, divided and scaled back by four, so it answers the finite mean instead of an infinity.
  - **`abs` of the least int32 is refused** with the type error `abs overflowed int32: 2147483648`, instead of answering an Int outside the int32 band.
  - The three corrected `dataframeParity` vectors are certified by id (`packages/ops/test/dataframeParityFaults.test.ts`); the family as a whole stays declared pending in the capability manifest, whose `hostVersion` moves to `0.35.3`.
  - Every range a sibling publishes against these four is a caret on the same minor, so no dependent advances with them. The `ts-starter` template's `@fuaran-ui/ui` pin moves to `^0.30.3`.
- **`@fuaran-ui/conformance` (`0.30.11` → `0.30.12`, patch).** The bundled corpus snapshot and `corpus/schema.json` are re-synced to the corpus commit that adds the nine vectors; the schema admits the `lttb` and `envelopeBin` transform steps. The kit's API and report shape are unchanged.

### Unreleased — `@fuaran-ui/renderer@0.33.1` the packaged stylesheet switches a chart's two layouts by its container's width (Phase 2777)

- **`@fuaran-ui/renderer` (`0.33.0` → `0.33.1`, patch: the shipped stylesheets only).** `css/fuaran.css` and
  `css/fuaran-mechanics.css` are regenerated from the canonical sheet, which gains three rules and a container query:
  a `fuaran-chart-layouts` element is a named inline-size container, its `fuaran-chart-layout-compact` drawing is
  hidden, and below 480px (`@container fuaran-chart (width < 480px)`) the `fuaran-chart-layout-wide` drawing is
  hidden and the compact one shown. The reference host's server renderer emits that markup for a chart drawn in both
  of its layouts (`fuaran-dotnet` D87); this tier emits none of the three classes yet, so no page rendered here
  changes. The stylesheet's vocabulary fingerprint moves to `fv1:c57a89d90c543ff7`. No markup, class this tier emits
  or exported type changes. Every sibling's `^0.33.0` range already admits it, so none advances; the `ts-starter` template's renderer pin moves to `^0.33.1`, as the starter-pin check requires.

### Unreleased — `@fuaran-ui/schema` 0.32.0 and `@fuaran-ui/renderer-server` 0.29.0 — get the data: a chart's values as a file, and a server page that can export (Phase 2768)

- **`@fuaran-ui/schema` (`0.31.0` → `0.32.0`, minor: breaking for a TypeScript literal author).** The structural layer
  is regenerated from `idl.json`. `ChartSpec` gains `exportable`, the grid's member (an omit-default `boolean`,
  omitted at `false` on the wire). As an omit-default member it is REQUIRED in the full `ChartSpec<TMsg>` type, as
  `stacked` and `orientation` are: a literal that builds a full spec must now state `exportable: false`. A spec
  authored through `withDefaults` is unaffected. Every pre-2768 wire tree decodes and encodes byte-identically.
- **`@fuaran-ui/renderer-server` (`0.28.4` → `0.29.0`, minor).** A grid (static or bound) or a lowered chart declaring
  `exportable` is followed by a no-script export link: an anchor whose `href` is the CSV file as a percent-encoded
  `data:text/csv;charset=utf-8,` URL and whose `download` is `<node id>.csv`, up to 262,144 UTF-8 bytes of file
  (`WIRE_FORMAT.md` §3.6.45). It takes the place of the inert button an exportable static grid drew, with the same
  class, accessible name and position. A chart exports its data table's columns and every plotted row in drawing
  order, as canonical values; a grid the text the reader sees. `RenderToHtmlOptions.readerExport` (`'Allow'` by
  default, or `'Refuse'`) lets a host refuse: no control and no inline data. The markup is the reference server
  renderer's, byte for byte. The server's own copy of the row-field projection is gone; it reads the renderer's.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`** (additive): the file serialiser `readerExport.ts`
  (`chartRecords`, `gridRecords`, `canonicalCell`, `csvDocument`, `csvDataUrl`, `inlineHref`, `exportFilename`,
  `exportLabel`, `exportOffered`, `INLINE_BYTE_LIMIT`, `utf8Length` and the grammar under them), the row-field
  projection (`projectRowFieldValue`, `projectRowFieldString`), and an optional `sortedRows` on `ChartLowering`.
  The client control is not drawn by this tier yet.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`** (additive): `sortedRows` is exported, the rows in drawing order.
- The bundled corpus snapshot is re-synced and the capability manifest declares `Kind.Chart.exportable`.
- **Release-consistency bumps beside it.** Five published packages carry ranges these two minors fall outside, and
  `check-release-advances.mjs` names each. Each is a **patch**: nothing in the package changed, and its tarball
  differs only in the regenerated `@fuaran-ui/*` ranges.

  | Package                     | From → to        | Range it would have kept, excluding this set    |
  | --------------------------- | ---------------- | ----------------------------------------------- |
  | `@fuaran-ui/ai-tools`       | 0.14.6 → 0.14.7  | `schema` `^0.31.0`                              |
  | `@fuaran-ui/client`         | 0.13.6 → 0.13.7  | `schema` `^0.31.0`                              |
  | `@fuaran-ui/mcp`            | 0.14.9 → 0.14.10 | `schema` `^0.31.0`, `renderer-server` `^0.28.4` |
  | `@fuaran-ui/react`          | 0.13.6 → 0.13.7  | `schema` `^0.31.0`                              |
  | `@fuaran-ui/theme-manifest` | 0.13.5 → 0.13.6  | `schema` `^0.31.0`                              |

  The `ts-starter` template's schema pin moves to `^0.32.0`, as the starter-pin check requires.

### Unreleased — one reading per chart, and the client's export control (Phase 3059)

- **`@fuaran-ui/charts` rides the untagged `0.18.1`** (additive): `stage(spec, rows)` returns a `StagedChart`, a chart
  read once — its series read and its rows put in drawing order once — whose `lower(style?)`, `tableModel()` and
  `sortedRows()` each answer what `lower`, `tableModel` and `sortedRows` answer over the same spec and rows, computed
  on first ask and kept. No drawing, table or file changes: every `chart-lowering` and table-model golden is
  byte-unchanged.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`** (additive):
  - `readChart(charts, spec, rows)` and `ChartReading`, the one reading both tiers draw a chart, its table and its
    export from (through the module's `stage` where it has one, else its three functions, each called once), and
    `chartTableOfReading`, `chartTableOf` over that reading. `ChartLowering` gains an optional `stage`.
  - **The client draws the export control** (deferred from Phase 2768): an `exportable` grid (static or bound) or
    lowered chart sits in a `fuaran-grid-exportable` wrapper beside a `fuaran-grid-export` button whose accessible
    name and title state the scope ("Export 2 rows as CSV", or "Export this page (…) as CSV" where the host pages),
    the reference client's markup. Pressed, it writes the file `readerExport.ts` writes — a chart's plotted values
    in drawing order, a grid's text in the reader's sort — and hands it over as `<node id>.csv`. The gate is
    consulted then, with the new `ActionDescriptor` case `{ kind: 'Export', nodeId }`; a refusing `canDispatch`
    hands over nothing and warns. `<FuaranRenderer readerExport>` (`'Allow'` by default, or `'Refuse'`) and
    `RenderContext.readerExport` let a host refuse, which draws the node alone. A node that declares nothing renders
    exactly as before.
  - A host that switches exhaustively over `ActionDescriptor` meets the new `Export` case.
- **`@fuaran-ui/renderer-server`** reads a lowered chart once (`readChart`) for its drawing, table and export link;
  its markup is unchanged.
- The parity suite's two Phase 2768 entries that recorded the client drawing no control are retired: both tiers now
  emit `fuaran-grid-exportable` and `fuaran-grid-export`.

### Unreleased — a chart's lowering reports what its layout cost the reader (Phase 3124)

- **`@fuaran-ui/charts` rides the untagged `0.18.1`** (additive): `tryLowerWithDiagnostics(spec, rows, style?)` answers
  the drawing `lower` answers together with its `ChartLayoutDiagnostics` — how the x labels are set and how many
  positions each stands for, the labels cut short, the declared labels not drawn, where the legend went and what it
  hides, the plot's share of the canvas, a scatter's overplotting, and a finding (`code`, `threshold`, `value`) for each
  breached threshold — or, for a chart the cost caps refuse, the refusal drawing with its `ChartRefusal`. Both come from
  one pass, and `lower`, `lowerNode` and `stage` compute none of it. Every existing golden is byte-unchanged;
  `packages/charts/test/chart-lowering.test.ts` certifies the `chart-lowering/diagnostics/` vectors byte for byte.

### Unreleased — a chart with many marks is painted on a canvas, and a chart's click selects (Phase 3125)

- **`@fuaran-ui/renderer` rides the untagged `0.33.1`** (additive surface; the rendered output of a large chart moves):
  - **A lowered chart whose drawing holds more than 5,000 mark elements is painted on one `<canvas>`** by the client,
    where it was one SVG element a mark. The canvas carries the `<svg>`'s role, name and `aria-details`, stands beside
    the same data table, follows the page's colours and fonts, and answers a click and a hover as the `<svg>` would,
    from an index of the marks. At the threshold and below, the markup is unchanged byte for byte; so is every string
    render, the first render over a served page, an authored `Drawing`, and a chart on a page that cannot paint.
  - `<FuaranRenderer markSurface>` and `RenderContext.markSurface` set it (`MarkSurfacePolicy`): `{ canvasAbove: n }`,
    or `'SvgOnly'` for a host that styles or addresses a chart's mark elements. `CANVAS_MARK_THRESHOLD` is the default.
  - **A click on a chart's mark now does something**, on either surface: `ChartSpec.onPointClick` runs with the mark's
    row, and a chart without one, as every decoded chart is, publishes that row through `runtime.setSelection` under
    its own node id. This is the grid's row-click rule and the reference client's; a host with no `setSelection` is
    warned, as it is for a grid. A line or an area is one mark for its whole series and selects nothing.
  - `ChartLowering` gains an optional `rowOfMarkId`; with a charts module that predates it, a click selects nothing.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`** (additive): `rowOfMarkId(spec, rows, markId)` answers the row a
  mark was drawn from, by the id in its `data-fuaran-mark`.
- A canvas makes a large chart cheap, not legible. Reduce a long ordered series before it reaches the chart, by a
  rule that keeps a line's shape (`lttb`) or every spike (`envelopeBin`); past 10,000 rows the lowering refuses a
  series. Both are pipeline steps the wire declares and this tier does not evaluate yet, so reduce the rows upstream.

### Unreleased — a chart states its series one by one, and a mark names its fact (Phase 3126, D90)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `ChartSeriesSpec`, and on `ChartSpec` the members `series`,
  `normalized`, `y2Title`, `y2Format` and `factField`. **`normalized` is a required member of the interface**, as
  `stacked` is, so a hand-written `ChartSpec` literal states it; a decoded one always does, and the wire omits `false`.
  `DrawStyle` gains the optional `factId` and `strokeDash`.
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: the codec reads and writes all of them, and refuses an unknown
  kind, axis or role, and a series with no `field`.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`** (additive): each series of a Bar, a Line or an Area has its own
  mark, axis, stack, interval, role and label; a right axis is drawn with its own spine, ticks and title on the left
  axis's gridlines; a stack can be drawn as shares, and a chart of shares holding a negative value is refused
  (`negative-shares`). A bar, a point, a slice and a heatmap cell carry the id their `factField` column holds. A top or
  bottom legend that says a role or an axis wraps to at most three rows. `ChartTable` gains `fields`: the column each
  header reads, now that a header is the series' label.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`**: a drawn shape is written with `stroke-dasharray` and
  `data-fuaran-fact`, and the canvas paints the dash. **A chart painted on a canvas has no element to carry a fact id**;
  a click still selects the mark's row, which holds the fact column. The reader's export writes the columns a stated
  series reads.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `preEmitValidate` judges a stated series' columns with the chart's
  own.
- No golden of a chart that states no series moves.

### Unreleased — `@fuaran-ui/ops` 0.35.4, `@fuaran-ui/charts` 0.18.2, `@fuaran-ui/op-stream` 0.12.7 and `@fuaran-ui/ui` 0.30.4 — the DataFrame twin's standard deviation answers very small and very large values as the reference does (Phase 3233)

- **Patch fix: the bundled DataFrame twin.** Each of the four bundles the workspace-internal `core-twins`, whose `stddev` squared each deviation as it stood. No export, type or signature changes. What a caller sees, over finite values:
  - **Very small values answer their true spread.** `stddev` of `1e-200` and `3e-200` answered `0`, because the squares fell below the float range; it answers `1e-200`.
  - **Very large values answer a finite figure.** `stddev` of `1e200` and `-1e200` answered an infinity, because the squares left the float range; it answers `1e200`. A deviation that is itself past the range is refused as an `AggError`.
  - Every column whose mean squared deviation is a normal float answers the bytes it did.
- The `stddev-small-values` vector of the `dataframeParity` family is certified by id (`packages/ops/test/dataframeParityFaults.test.ts`); the family as a whole stays declared pending in the capability manifest, whose `hostVersion` moves to `0.35.4`.
- Every range a sibling publishes against these four is a caret on the same minor, so no dependent advances with them. The `ts-starter` template's `@fuaran-ui/ui` pin moves to `^0.30.4`.

### Unreleased — `@fuaran-ui/schema` 0.33.0 — an integer result outside the int32 band is refused as an overflow (Phase 2444)

- **`@fuaran-ui/schema` (`0.32.0` → `0.33.0`, minor: breaking for an exhaustive consumer).** `EvalError` gains
  `{ kind: 'OverflowError'; detail: string }`, the class the reference evaluator refuses with. A closed union gaining a
  case is the breaking class: a `switch` over `EvalError['kind']` that must be exhaustive stops compiling until it
  handles the new case.
- **`@fuaran-ui/ops`, `@fuaran-ui/charts`, `@fuaran-ui/op-stream` and `@fuaran-ui/ui` ride the untagged `0.35.4`, `0.18.2`,
  `0.12.7` and `0.30.4`**: each bundles the DataFrame twin, whose integer arithmetic now answers as the reference does.
  What a caller sees:
  - **`add`, `sub` and `mul` of two ints outside the int32 band are refused** with `OverflowError` and the detail
    `<op> overflowed int32: <value>`. In a derived column such a result was already refused, as a `TypeError` naming the
    column; in a filter, or as an operand of a wider expression, it was answered.
  - **`pow` over ints and `abs` of the least int32 move from `TypeError` to `OverflowError`**; the detail keeps its text.
    The value a `pow` or a `mul` names is exact past 2^53, where a `pow` named the nearest double.
  - `evalErrorString` renders the class as `overflow: <detail>`.
  - Every result inside the band, a null operand, and an int beside a float answer as they did.
- **Release-consistency patches, no source change:** `@fuaran-ui/ai-tools` 0.14.8, `@fuaran-ui/client` 0.13.8,
  `@fuaran-ui/mcp` 0.14.11, `@fuaran-ui/react` 0.13.8, `@fuaran-ui/renderer` 0.33.2, `@fuaran-ui/renderer-server` 0.29.1
  and `@fuaran-ui/theme-manifest` 0.13.7. Each depends on `@fuaran-ui/schema` through `workspace:^`, and the range the
  tag published excludes the new minor. The `ts-starter` template pins `@fuaran-ui/schema` `^0.33.0` and
  `@fuaran-ui/renderer` `^0.33.2`.

### Unreleased — an aggregate that overflows is answered or refused as the reference does (Phase 3265)

- **`@fuaran-ui/ops`, `@fuaran-ui/charts`, `@fuaran-ui/op-stream` and `@fuaran-ui/ui` ride the untagged `0.35.4`, `0.18.2`,
  `0.12.7` and `0.30.4`**: each bundles the DataFrame twin. No export, type or signature changes. What a caller sees, over
  finite values:
  - **Refused, where it answered an infinity:** a `sum` of floats that leaves the float range, with `OverflowError` and
    the detail `sum overflowed the float range`.
  - **Refused under another class:** a `sum` of ints whose final total leaves the int32 band, with `OverflowError` and the
    detail `sum overflowed int32: <total>`, the total exact. It was a `TypeError` naming the
    column. A running total that leaves the band and returns is answered.
  - **Answered, where it was an infinity:** a `mean`, and a `median` of an even count, whose plain formula overflows.
  - **`stddev` past the float range moves from `AggError` to `OverflowError`**; the detail keeps its text.
- Every other aggregate, and one over a column that holds an infinity or a NaN, answers the bytes it did.
- The eight overflow vectors of the `dataframeParity` family are certified by id
  (`packages/ops/test/dataframeParityFaults.test.ts`); the family as a whole stays declared pending in the capability
  manifest.

### Unreleased — a cast to int, float, date and timestamp answers as the reference does (Phase 3266; breaking)

- **`@fuaran-ui/ops`, `@fuaran-ui/charts`, `@fuaran-ui/op-stream` and `@fuaran-ui/ui` ride the untagged `0.35.4`, `0.18.2`,
  `0.12.7` and `0.30.4`**: each bundles the DataFrame twin. No export, type or signature changes. **The behaviour is
  breaking**: a pipeline that answered is refused where its cast has no answer. What a caller sees:
  - **A float to `int`:** a NaN and an infinity are refused as a `TypeError`, `cannot cast a non-finite float to int`,
    and a float outside the int32 band, before it is truncated, as an `OverflowError`,
    `float→int cast out of int32 range: <float>`. In a derived column such a result was already refused, as a
    `TypeError` naming the column; in a filter, or inside a wider expression, it was answered.
  - **A decimal outside the int32 band to `int`** moves from `TypeError` to `OverflowError`; the detail keeps its text. So
    does a `mean`, `median` or `stddev` over a decimal past the float range, from `AggError`.
  - **Text to `int`** is an optional sign and ASCII digits inside the int32 band, with only a space or U+0009 to U+000D
    around them. Text past the band, and a number inside Unicode's other spaces, are refused.
  - **Text to `float`** takes the same white space and no other. `NaN` and `Infinity`, in any case and with a sign, are
    answered, where they were refused, and so is a number past the range, as an infinity.
  - **Text to `date`** that is not a canonical `YYYY-MM-DD` naming a day that exists, and **text to a timestamp unit**
    that is not a canonical instant the unit can hold, are refused by the cast.
  - **A timestamp to `date`** answers its UTC day, where it was refused.
  - **`datePart` over text** refuses a slice in Unicode's other spaces. Phase 3268, below, refuses every slice that is
    not all digits.
- Every other cast answers, and is refused, as it was.
- The 66 cast vectors of the `dataframeParity` family are certified by id
  (`packages/ops/test/dataframeParityFaults.test.ts`); the family as a whole stays declared pending in the capability
  manifest.

### Unreleased — `dateDiffDays` reads a canonical date, as the reference does (Phase 3267; breaking)

- **`@fuaran-ui/ops`, `@fuaran-ui/charts`, `@fuaran-ui/op-stream` and `@fuaran-ui/ui` ride the untagged `0.35.4`, `0.18.2`,
  `0.12.7` and `0.30.4`**: each bundles the DataFrame twin. No export, type or signature changes. **The behaviour is
  breaking**: a pipeline that answered is refused.
- **`dateDiffDays` refuses a string, date or timestamp whose first ten characters are not `YYYY-MM-DD` naming a day that
  exists**, as a `TypeError`, `dateDiffDays: '<text>' is not YYYY-MM-DD[...]`. It answered a day count for a day that does
  not exist (`2026-02-31`, `2026-13-01`, month 0, day 0) and for a signed or space-padded part (`+026-01-01`,
  `2026- 1-01`).
- Text that opens with a canonical date answers as it did, from `0000-01-01` to `9999-12-31`, and what follows the first
  ten characters is still not read. `datePart` does not change here.
- The 100 vectors for `dateDiffDays` and `datePart` of the `dataframeParity` family are certified by id
  (`packages/ops/test/dataframeParityFaults.test.ts`); the family as a whole stays declared pending in the capability
  manifest.

### Unreleased — `datePart` reads digits alone, and `substr` refuses a split character, as the reference does (Phase 3268; breaking)

- **`@fuaran-ui/ops`, `@fuaran-ui/charts`, `@fuaran-ui/op-stream` and `@fuaran-ui/ui` ride the untagged `0.35.4`, `0.18.2`,
  `0.12.7` and `0.30.4`**: each bundles the DataFrame twin. No export, type or signature changes. **The behaviour is
  breaking**: a pipeline that answered is refused.
- **`datePart` refuses a year, month or day that is not all ASCII digits**, as a `TypeError`,
  `datePart: unparseable component in '<text>'`. It read the part as a signed number with white space around it, so the
  month of `2026--5-07` was `-5`, the year of `+026-12-25` was `26` and the month of `2026- 5-07` was `5`. A part of
  digits answers as it did, and is not held to a range: the day of `2026-02-31` is `31`.
- **`substr` refuses a start or an end between the two halves of a character above U+FFFF**, as a `TypeError`,
  `substr: a cut at position <n> splits a character above U+FFFF`, also where the length is zero or below. It answered
  half the character. The start and the length are held to the text first, as before, and `<n>` counts UTF-16 units.
- `length`, and `substr` over text with no character above U+FFFF, answer as they did. Half a character that the text
  already holds is cut as it was.
- 32 more vectors of the `dataframeParity` family are certified by id
  (`packages/ops/test/dataframeParityFaults.test.ts`), and Phase 3269, below, certifies the last three of the 35. The
  family as a whole stays declared pending in the capability manifest.

### Unreleased — `upper` and `lower` answer from the reference's table (Phase 3269; breaking)

- **`@fuaran-ui/ops` rides the untagged `0.35.4`**: it bundles the DataFrame evaluator. No export, type or signature
  changes. **The behaviour is breaking**: some text answers differently.
- **`upper` and `lower` map one character to one character by the reference's fixed table**, the simple case mapping of
  Unicode 16.0.0, and ask the runtime nothing. No letter becomes two, and none answers by its neighbours: `upper` of
  `straße` is `STRAßE`, where it was `STRASSE`; `upper` of the ligature `ﬁ` is `ﬁ`, where it was `FI`; `lower` of `ΟΔΟΣ`
  ends in `σ`, where it ended in `ς`; and `lower` of `İ` (U+0130) is `i`, where it was `i` and a combining dot. A Greek
  letter with an iota beneath it answers its one capital: `upper` of `ᾳ` is `ᾼ`, where it was `ΑΙ`.
- **A letter that Unicode paired after version 16 is unchanged on every runtime**, such as U+A7CF and U+16EBB, and one
  paired in version 16 is mapped on every runtime, an older one included.
- ASCII text, and every other letter, answers as it did. The answer is as long as the text, and half a surrogate pair is
  unchanged.
- The three vectors of the `dataframeParity` family that were not run, `derive-upper-letters`, `derive-lower-letters` and
  `derive-lower-i-letters`, are certified by id.
- `@fuaran-ui/ops` ships a `NOTICE`: its bundle holds the case table, made from Unicode data under the Unicode License v3.

### Unreleased — `@fuaran-ui/conformance` 0.30.13 — the corpus says how a pipeline orders text (Phase 3278)

- **`@fuaran-ui/conformance` (`0.30.12` → `0.30.13`, patch).** The bundled snapshot records the corpus commit that adds
  fourteen `dataframeParity` vectors for the order of text, which is by UTF-16 unit. No fixture, schema, API or report
  shape moves: the snapshot does not carry the law families.
- `@fuaran-ui/ops` answers all fourteen as it did before, and certifies them by id
  (`packages/ops/test/dataframeParityFaults.test.ts`). No evaluator source changes.

### Unreleased — a grid sorts text as the evaluator does (Phase 3279; breaking)

- **`@fuaran-ui/renderer` rides the untagged `0.33.2` and `@fuaran-ui/renderer-server` the untagged `0.29.1`.** No export,
  type or signature changes. **The behaviour is breaking**: some rows of a sorted grid stand elsewhere.
- **A `DataGrid` sorts a text column by the lower case the evaluator gives it**, from the reference's fixed table, where
  it asked the runtime's `toLowerCase`. So a pipeline that derives `lower` and sorts by it gives exactly the rows the grid
  shows, and a server and every browser give one order. `compareCells` of the `./treeModel` entry answers by the same rule.
- **Rows that move** hold a letter the two lower otherwise: `İa` stands before `ib`, where it stood after; `ΟΔΟΣ` sorts
  after `οδος`, where the two were equal; and U+A7CE and U+A7CF, which a newer runtime takes for one letter, sort apart.
- Text is ordered by UTF-16 unit, as it was. ASCII and Latin text sorts as it did, `İ` aside, and so do numbers, decimals,
  booleans, dates, empty cells and ties, in both directions.

### Unreleased — a cast of an instant is refused where the timestamp unit cannot hold it (Phase 3294; breaking)

- **`@fuaran-ui/ops` rides the untagged `0.35.4`**: it bundles the DataFrame evaluator. No export, type or signature
  changes. **The behaviour is breaking**: a pipeline that answered is refused.
- **A cast of an instant to `timestamp`, `timestamp_ms`, `timestamp_us` or `timestamp_ns` whose fraction is finer than
  that unit holds is refused**, as a `TypeError`,
  `cannot cast '<instant>' to <unit>: a <unit> value's fraction is finer than the target unit holds: <unit that does> or finer is needed`.
  The cast kept the instant, and only a column that was written with it refused it, in other words. So a comparison, a filter, `isNull`, a coalesce or a further cast (to a
  finer unit, to `string` or to `date`) over such a cast answered, and is refused now.
- The value decides, not the type of its column: `10:20:30Z` in a `timestamp_ms` column casts to `timestamp` as it did,
  and `10:20:30.5Z` beside it does not. **Cast to a unit that holds the instant instead**; no cast rounds one.
- An instant the unit holds, a null, and every cast from text answer, and are refused, as they were.
- The 12 vectors of the `dataframeParity` family for such casts are certified by id
  (`packages/ops/test/dataframeParityFaults.test.ts`); the family as a whole stays declared pending in the capability
  manifest. The snapshot that `@fuaran-ui/conformance` bundles, which rides the untagged `0.30.13`, records the corpus
  commit that adds them. No fixture, schema, API or report shape of that package moves.

## Re-confirmation gate before public exposure

Before this repo flips public (public GitHub repository, published-to-npm package, or marketing surface), the licensing posture declared in [`LICENSE`](LICENSE) must be re-confirmed by Diametrical Ltd.

## See also

- [`LICENSE`](LICENSE)
- [`CONTRIBUTING.md`](CONTRIBUTING.md)
- [`CLAUDE.md`](CLAUDE.md)
- [`fuaran-dotnet/STABILITY.md`](../fuaran-dotnet/STABILITY.md) – the F# language-tier counterpart.
- [`fuaran-dotnet/docs/WIRE_FORMAT.md`](../fuaran-dotnet/docs/WIRE_FORMAT.md) – the shared wire-format authority.

### Unreleased — scales, instants, curves, a donut and a histogram (Phase 3127, D91)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `ChartYScale`, the chart kinds `Donut` and `Histogram`, the x
  scale `Instant`, the legend position `EndsWithSeries`, and on `ChartSpec` the members `yScale`, `y2Scale`, `curve`,
  `markers`, `innerRadius`, `centreLabel` and `binEndField`. **`markers` is a required member of the interface**, as
  `normalized` is, so a hand-written `ChartSpec` literal states it; a decoded one always does, and the wire omits
  `false`. **The four unions gain cases**, so a host that switches exhaustively over one meets them. The package also
  exports `curveSlopes`, moved here from `@fuaran-ui/renderer`, which still exports it, and what a chart's columns are
  drawn as: `chartSeriesKind`, `chartDrawsSeries`, `chartDrawsLines`, `chartOnlyLines`, `chartZeroBased`,
  `firstBinProblem` and `chartBinWords`.
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: the codec reads and writes all of them, and refuses an unknown case
  and a `SymLog` with no `linearThreshold`.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`**: it draws all of them, by the rules of WIRE_FORMAT §3.6.48.
  `ChartRefusal` gains the codes `non-positive-on-log`, `not-an-instant` and `bin-*`, and the layout diagnostics the
  finding `series-labels-unplaced`. **Two things change in charts that use none of this.** A point with no neighbour is
  marked: a line through it has no length, so it was a value the chart held and did not show. And a refused chart shows
  its reason, wrapped under its title, where it was an empty box to a reader who can see it; the accessible text is
  unchanged. A tick on an axis stepped finer than a hundredth is no longer rounded to two decimals.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`**: the chart members cross to the lowering, and the reader's
  export writes where a withheld bin ends, as it writes where it starts.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `preEmitValidate` reads a histogram's x as a number
  (`CHART_FIELD_TYPE_MISMATCH`) and an `Instant` axis's as a date (`CHART_TEMPORAL_X_NOT_DATE`), and `fuaran.chart`
  takes `yScale`, `curve`, `markers`, `innerRadius`, `centreLabel` and `binEndField`.

### Unreleased — a chart read, muted, zoomed and brushed in the page (Phase 3128, D92)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `ChartSpec` gains `viewportStateKey`, `brushStateKey` and
  `showNavigator`. **`showNavigator` is a required member of the interface**, as `markers` is, so a hand-written
  `ChartSpec` literal states it; the wire omits `false`. The package also exports `chartNoWindow`, why a chart has no
  stretch of an x axis to name.
- **`@fuaran-ui/ops` rides the untagged `0.35.3`** and **`@fuaran-ui/ui` the untagged `0.30.3`**: the codec reads and
  writes the three members, and `fuaran.chart` takes them.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`**: `StagedChart.lower` takes a reader's view as a second argument,
  the series muted and the stretch of the x axis drawn, and `StagedChart.readout` gives what a client reads that drawing
  by, with the values the lowering's own formatter wrote. `chartExploration` is every step a reader takes over a
  readout, as one value. No chart drawn whole changes by a byte.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`**: **every lowered chart with an x axis, or with series to mute,
  is explored in the page**, with nothing declared: a rule and a card follow the pointer and the arrow keys, and the
  legend's entries are buttons. A declared `viewportStateKey` adds zooming, a `brushStateKey` selecting. The served
  markup, and so the first render over it, is what it was. Once the page is live **the drawing stands inside
  `.fuaran-chart-explore`**, so a host's selector that named it as a direct child of the chart's element no longer
  matches, and the plot takes one tab stop. `ChartLowering` gains the optional `chartExploration`: a registered charts
  module without it leaves its charts as they were.
- **`@fuaran-ui/renderer-server` rides its untagged slot**: a chart whose window is in the sources' state is drawn over
  it.

### Unreleased — a parameter reads one part of a range, and a chart's window is the pickers' pair (Phase 3255, D93)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `TransformParam` gains the optional `field`, the one member of its
  source's value the parameter takes (WIRE_FORMAT §3.3). Absent, nothing changes: such a document decodes, encodes and
  evaluates as it did. The package also exports `CHART_WINDOW_MEMBER`, the members a chart's window and selection are
  written under, and `chartHasNumberAxis`, which of the two pairs a chart writes.
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: the codec reads and writes `field`, and refuses an empty one. **A
  `defaultValue` that is an object or an array, at a slot that takes any JSON, is now read by the binding that declares
  it** (a parameter's `from` among them); it was written back and seeded, but resolved to nothing where nothing had
  seeded it. A declared `Range` or `DateTimeRange` pair seeds as the object the control writes.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `binding.param(name, from, field?)`, and `binding.transform` and
  `binding.transformLive` take their `params`.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`**: a window and a selection are ONE value under the declared key, in
  one write: `{from, to}` on a time axis or a category one (with `values` for categories), `{min, max}` on a number axis
  (with `yMin` and `yMax` for a scatter's brush). The several keys made from a declared one, which an earlier state of
  this slot had, are gone. Clearing removes the key.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`**: a picker, a chart and a table may share one key.
  - **A `Range` or a `DateTimeRange` control writes the object `{min, max}` or `{from, to}`, where it wrote a two-element
    array**, and only the ends its reader has given: an end not given, or emptied, is absent, so it filters nothing. It
    reads the object, the array and a pair with one end, and shows an end it has not got as a blank. Members it does not
    show are not kept when it writes. **Code that reads the slot from state as `value[0]` reads `value.min` or
    `value.from`.** A control's own `onChange` is still handed the two ends as an array, with `0` or `''` for one not
    given.
  - The navigator joins its points in the rows' own order, as the chart's line above it does.
  - `rangeHeld` and `dateRangeHeld` give the ends a value holds. An unbound parameter's error names the parameter.
- **`@fuaran-ui/renderer-server` rides its untagged slot**: a range control is served with the ends its slot has, and a
  chart is drawn over the one value under its key.

### Unreleased — a value a reader drags on a chart (Phase 3129, D94)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `ChartSpec` gains `handles`, **a required member of the
  interface**, as `DrawingSpec.handles` is, so a hand-written `ChartSpec` literal states it; the wire omits an empty one.
  `DrawingHandle` gains the optional `xScale` and `yScale`: an axis with one keeps its value in the scale's own terms, a
  number or a date, and an axis without keeps a place in the `viewBox`, as before. The package also exports what a scale
  does (`scaleForward`, `scaleValueAt`, `scaleLimits`, `scaleNudge`, `scaleToHeld`, `scaleOfHeld`, `scaleIsInvertible`)
  and what is wrong with a chart's handle (`chartHandleProblem`).
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: the codec reads and writes both, and refuses an unknown move, one
  with no ends, an unknown scale and a `SymLog` scale with no `linearThreshold`.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `fuaran.movableLine`, `movableLineX`, `movableMarker` and
  `movablePoint`, and `fuaran.chart` takes `handles`. `preEmitValidate` gains `DRAWING_HANDLE_SCALE_INVALID`
  (`FUARAN216`) and `CHART_HANDLE_INVALID` (`FUARAN217`), so an exhaustive `switch` over `PreEmitDefect` gains two arms.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`**: a chart is drawn with what its handles hold (`ChartView.held`), on
  axes that reach both ends of each, and `Drawing.handles` says where each stands and on what scale.
  `StagedChart.tableModel` and `sortedRows` take a view, and `heldInRows` gives a chart's rows with their held values. A
  chart with no handles does not change by a byte.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`**: each handle is a slider over the chart, dragged by pointer or
  touch, moved by the arrow keys and put back by Escape, and it takes the pointer before the zoom, the selection and the
  rule under it. **Three things change for a `Drawing`'s handles.** Escape during a drag puts back what its keys held. A
  handle that moves one way keeps its distance from the pointer that took it, so taking it by its edge no longer moves
  it. And its target is never under 24 CSS pixels each way, however small the drawing is shown. `DrawingManipulationControl` takes `handles`,
  `held` and `writeHeld`, and `resolveHandleValues` gives a handle's two values. `ChartLowering` gains the optional
  `heldInRows`.
- **`@fuaran-ui/renderer-server` rides its untagged slot**: a chart is drawn with the values the sources' state holds
  under its handles' keys. The markup names no key and says nothing of a slider.

### Unreleased — box plots, range bars, treemaps and flow diagrams (Phase 3130, D95)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `ChartKind` gains `BoxPlot`, `RangeBar`, `Treemap` and `Sankey`,
  and `ChartYScale` `Temporal` and `Instant`, so an exhaustive `switch` over either gains arms. `ChartSpec` gains the
  optional `outlierField` and `groupField`. The package also exports what the four kinds read of a row (`chartMarkRows`,
  `chartMarkNames`, `chartMarkValues`) and what is wrong with their columns (`chartMarkFieldProblem`).
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: the codec reads and writes all of them. An earlier version refuses a
  document that uses one, by the token's name.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `fuaran.chart` takes `outlierField`, `groupField` and `orientation`.
  `preEmitValidate` gains `CHART_MARK_SHAPE` (`FUARAN218`): columns or static rows none of the four could draw.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`**: the four are drawn as the reference host draws them.
  `ChartReadout` gains **the required `marks`**, and `chartExploration` the steps through them; `ChartRefusal`'s codes
  gain `mark-shape`, `too-many-flows` and `too-many-flow-nodes`. **Two things change for other charts.** A bar on a
  `Temporal` or `Instant` x axis stands inside its plot, where the first and the last were drawn half outside, so every
  mark on that axis moves toward the middle by up to half a bar's slot. And `tableModel` answers for a chart refused for
  what its rows hold (a zero on a logarithmic axis, a bin out of order, too many cells); only too many rows or too many
  series now leave a chart without a table.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`**: the picture of any of the four is one tab stop whose marks are
  read by the arrow keys, by pointer or by touch, on an `<svg>` and a canvas alike. The stylesheet gains
  `fuaran-chart-mark`.
- **`@fuaran-ui/renderer-server` rides its untagged slot**: it serves the four, with their tables.

### Unreleased — a map of regions (Phase 3131, D96)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `ChartKind` gains `Choropleth`, so an exhaustive `switch` over it
  gains an arm, and `ChartSpec` gains **the required `regions`**, empty on every other kind (`fuaran.chart` fills it).
  `ChartRegion` is one region: its key, an optional label, its outline as rings of `x, y, x, y` already projected, and an
  optional place for the label. The package also exports what is wrong with them (`chartRegionProblem`) and the bounds it
  reads (`MAX_CHART_REGIONS`, `MAX_CHART_REGION_POINTS`, `MAX_CHART_REGION_RINGS`), and `ChartMarkRows` gains `Regions`.
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: the codec reads and writes both. An earlier version refuses a document
  that uses the kind, by the token's name.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `fuaran.chart` takes `regions`, and `CHART_MARK_SHAPE` (`FUARAN218`)
  covers a map's columns, its regions and two rows for one region.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`**: a map is drawn as the reference host draws it, by the heatmap's
  scale and ramp. `ChartReadoutMark` gains the optional `rings`, and the layout findings `rows-unmatched`.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`**: a map is one tab stop whose regions are walked in the document's
  order, read inside their own outline and ringed by it. **`canvasAbove` counts a long path by its points**, five to a
  mark, where every path was one: a drawing of a few very long lines goes to a canvas sooner than it did.
- **`@fuaran-ui/renderer-server` rides its untagged slot**: it serves a map, with its table.

### Unreleased — six statistical and comparison chart kinds (Phase 2656, D106)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `ChartKind` gains `Fan`, `NestedFunnel`, `Dumbbell`, `Waterfall`,
  `Slope` and `CorrespondenceMap`, so an exhaustive `switch` over it gains six arms. The package adds `FunnelBase`
  (`Reach | Conversion`), `WaterfallStepKind` (`Start | Delta | Subtotal | Total`) and `WaterfallStep`, and `ChartSpec` gains the
  optional `series2`, `stages`, `funnelBase`, `steps`, `moverThreshold`, `rowField`, `columnField` and `inertia`
  (WIRE_FORMAT §3.6.53). `ChartMarkRows` gains `Fan`, `Funnel`, `Dumbbells`, `Waterfall`, `Slopes` and `Biplot`, and
  `chartPromotedSpecProblem` validates each kind's spec-level invariants.
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: the codec reads and writes all six kinds, `WaterfallStep` and the
  eight optional `ChartSpec` members. An earlier version refuses a document that uses any of the six kinds, by the
  token's name.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `fuaran.chart` takes the eight optional members, and
  `CHART_MARK_SHAPE` (`FUARAN218`) covers each kind's column arity, spec invariants and static-row contracts.
- **`@fuaran-ui/charts` rides the untagged `0.18.1`**: all six kinds lower to canonical `DrawingSpec` geometry, layout
  diagnostics, data-table models and interactive readout marks, byte-identical to the reference host on
  `chart-lowering/promoted/`. `ChartRefusal`'s codes gain `too-many-fan-wedges`, `too-many-funnel-stages`,
  `too-many-waterfall-steps`, `too-many-paired-entities` and `too-many-correspondence-points`.
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`** and **`@fuaran-ui/renderer-server` rides its untagged slot**:
  `chartLowerSpecOf` threads all eight members so both renderers draw and tabulate all six kinds.

### Unreleased — hierarchical expandable multi-column `DataGrid` treegrid (Phase 3340, D117)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `GridSpec` gains the optional `parentKeyField?: string` and
  `expandedStateKey?: string` (`WIRE_FORMAT.md` §3.2 / §3.6, `D117`). Every flat `DataGrid` omitting both fields keeps
  its exact wire bytes and rendered HTML.
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: `encodeNode`, `decodeNode`, and `apply` (`UpdateProp`) round-trip
  `parentKeyField` and `expandedStateKey`, refusing blank strings, `parentKeyField` without or equal to `rowKeyField`,
  and `expandedStateKey` under the reserved `host.` prefix.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `fuaran.dataGrid` / `fuaran.grid` accept `parentKeyField` and
  `expandedStateKey`; `preEmitValidate` gains `TREE_GRID_FIELD_INVALID` (`FUARAN226`), grounds `parentKeyField` under
  `FUARAN114`, and attributes `expandedStateKey` state reads and writes (`FUARAN103` / `FUARAN104` / `FUARAN149`).
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`** and **`@fuaran-ui/renderer-server` rides its untagged slot**:
  implement cycle-safe pre-order tree flattening, WAI-ARIA `role="treegrid"` (`aria-level`, `aria-expanded` on parent
  rows only), logical-property lead-column indentation (`.fuaran-grid-cell-tree-lead`, `.fuaran-grid-tree-toggle`,
  `.fuaran-grid-tree-spacer`), client chevron and `ArrowRight`/`ArrowLeft` keyboard expand/collapse writing string-array
  open keys to `expandedStateKey`, and a deterministic static-expanded SSR floor when `expandedStateKey` is absent or
  unset.

### Unreleased — compact secondary action menu and split-button on `ButtonSpec.menu` (Phase 3341, D118)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: adds `ButtonMenuItem<TMsg>` (`action`, `label`, optional `icon`,
  optional `disabled` omit-at-`false`, optional `tone` omit-at-`'Default'`), `MAX_BUTTON_MENU_ITEMS = 32`
  (`WIRE_FORMAT.md` §3.6.54 / §21.13, `D118`), `defaults.buttonMenuItem`, and widens `ButtonSpec<TMsg>` so `onClick` is
  optional when `menu` is non-empty and `menu?: readonly ButtonMenuItem<TMsg>[]` omits when empty. Every existing
  single-action `ButtonSpec` literal compiles unchanged and encodes byte-identically.
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: `encodeNode`, `decodeNode`, and `apply` (`UpdateProp`) round-trip
  `Button.menu` and optional `Button.onClick`, enforcing at least one of `onClick` or non-empty `menu`,
  `LIMIT_EXCEEDED` / `LimitExceeded` above 32 items, and non-blank `label` and `icon`.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `fuaran.button` accepts `menu`, adds `fuaran.menuButton` and
  `fuaran.splitButton`, and `preEmitValidate` gains `BUTTON_MENU_INVALID` (`FUARAN227`).
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`** and **`@fuaran-ui/renderer-server` rides its untagged slot**:
  single-action `Button` renders its unchanged `<button>`; non-empty `menu` renders a WAI-ARIA Menu Button
  (`aria-haspopup="menu"`, `aria-expanded`, `aria-controls`, `role="menu"`, `role="menuitem"`, roving
  `ArrowDown`/`ArrowUp`/`Home`/`End`, `Escape` focus return, outside-pointer dismissal, and `canDispatch` + disabled
  guards) on the client and a deterministic `<details class="fuaran-button-menu">` disclosure in SSR.

### Unreleased — interactive resizable and collapsible `SplitPanel` (Phase 3342, D119)

- **`@fuaran-ui/schema` rides the untagged `0.32.0`**: `SplitPanelSpec` gains optional `weightStateKey?: string`,
  `collapsedStateKey?: string`, `minWeight?: number`, and `maxWeight?: number` (`WIRE_FORMAT.md` §3.6.55, `D119`).
  Every static `SplitPanel` omitting `weightStateKey` and `collapsedStateKey` keeps its exact wire bytes and rendered
  HTML.
- **`@fuaran-ui/ops` rides the untagged `0.35.3`**: `encodeNode`, `decodeNode`, and `apply` (`UpdateProp`) round-trip
  all four optional fields, refusing blank or `host.`-prefixed state keys, non-finite or out-of-range (`< 0.05` or
  `> 0.95`) bounds, and `minWeight > maxWeight`.
- **`@fuaran-ui/ui` rides the untagged `0.30.3`**: `fuaran.splitPanel` accepts `weightStateKey`, `collapsedStateKey`,
  `minWeight`, and `maxWeight`; `preEmitValidate` gains `SPLIT_PANEL_FIELD_INVALID` (`FUARAN228`).
- **`@fuaran-ui/renderer` rides the untagged `0.33.1`** and **`@fuaran-ui/renderer-server` rides its untagged slot**:
  interactive `SplitPanel` renders `fuaran-split-interactive` (plus `fuaran-split-collapsed` and `data-collapsed="true"`
  when collapsed), WAI-ARIA `role="separator"` (`aria-orientation="vertical"`, deterministic half-up integer
  `aria-valuemin`/`aria-valuemax`/`aria-valuenow`, `tabindex="0"`), optional `.fuaran-split-collapse-toggle` button,
  Strict-CSP pane flex rules (zero raw inline `style`), and pointer-capture drag + keyboard arrow/`Home`/`End`/collapse
  state writes routed through default-deny `canDispatch`.

### Unreleased — `NodeKind.Mount` and portalled-overlay CSS `--fuaran-*` theme-scope boundary isolation (Phase 3343)

- **`@fuaran-ui/renderer` (strictly additive, zero wire changes):**
  - Synced `css/fuaran-mechanics.css` (`.fuaran-mount-boundary { isolation: isolate; }`) and `css/fuaran.css`
    (191-token `.fuaran-mount-boundary:not([data-fuaran-theme-inherit="true"]), .fuaran-mount-placeholder:not([data-fuaran-theme-inherit="true"])`
    re-anchor rule via `--fuaran-root-*`); `themeToCss` emits matching `--fuaran-root-*` anchors on `:root`.
  - Exports additive React-free subpath `@fuaran-ui/renderer/theme` and helpers `rootAnchorVarName`, `mergeThemeScope`,
    `themeScopeDeclarations`, and `mountBoundaryReanchorDeclarations`.
  - `GuestSeam` gains optional additive hooks `inheritTheme?` (emits `data-fuaran-theme-inherit="true"` and propagates
    enclosing lexical `Box.themeScope` into the guest) and `guestTheme?` (re-anchors `.fuaran-mount-boundary` to an
    explicit guest `Theme`); `FuaranRendererProps` and `RenderContext` gain optional `overlayPortalContainer?: Element | null`
    so `Modal` and `Popover` overlays portalled to `document.body` preserve their merged lexical `Box.themeScope` tokens.
- **`@fuaran-ui/renderer-server` (strictly additive):** tracks merged lexical `Box.themeScope` across the SSR walk,
  re-anchors `Mount` placeholders inside an active `Box.themeScope` (leaving standalone `Mount` unchanged), and
  forwards active lexical scope tokens onto `.fuaran-modal-overlay` and `.fuaran-popover` under both `permissiveCsp`
  and `strictCsp` (slot `"theme"`, zero raw inline `style` attributes).
