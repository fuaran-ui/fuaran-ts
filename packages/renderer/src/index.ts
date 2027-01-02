// @fuaran-ui/renderer — React renderer + reference CSS + custom-renderer
// registry for the Fuaran UI typed Node tree.
//
// Canonical import:
//   import { FuaranRenderer, registerCustomRenderer, createCustomRendererRegistry } from '@fuaran-ui/renderer';
//   import '@fuaran-ui/renderer/css';
//
// A conformant TypeScript host of the language-neutral wire-format contract in
// fuaran-dotnet/docs/WIRE_FORMAT.md — renders any tree @fuaran-ui/ui authors or
// @fuaran-ui/ops decodes, with class-name + ARIA parity to the F# renderer.
// The sanitisation seam is also published as the @fuaran-ui/renderer/sanitize
// subpath, the deterministic markdown renderer as @fuaran-ui/renderer/markdown,
// and the binding / class-name / accessibility / tree-model seams as
// @fuaran-ui/renderer/{bindings,classNames,accessibility,treeModel} — all
// React-free, so a pure-string host can reach them without pulling React in
// through this entry point.

export { FuaranRenderer, FuaranBehindRenderer, type FuaranRendererProps } from './Renderer.js';
export {
  FuaranPageRenderer,
  preparePageTree,
  resolvePageSources,
  resolvePageSourcesSync,
  type FuaranPageRendererProps,
  type PageRequestResolver,
  type PageRequestResolvers,
  type PageResolveContext,
  type PageResolverResult,
  type PageResolvers,
  type PageSourceStatus,
  type ResolvedPageSources,
  type SyncPageRequestResolver,
  type SyncPageResolvers,
} from './pageRenderer.js';

// The in-page introspection REPL — `window.__fuaran` (DEBUG-only) — is NOT
// exported from this entry (Phase 2076): its builder and register helpers live
// at the `@fuaran-ui/renderer/debug` subpath. `<FuaranRenderer debug>` loads it
// by dynamic import, so a page that never sets `debug` never ships it.

// The wiring section of that surface (Phase 1844) — the reference host's wiring
// DTO, read strictly and rendered to the same bytes on both hosts.
export {
  WIRING_INTROSPECTION_FORMAT,
  canonicalWiringIntrospection,
  decodeWiringIntrospection,
  describeWiringIntrospection,
  encodeWiringIntrospection,
  isWiringDecodeError,
  type WiringChannel,
  type WiringConsumerEntry,
  type WiringConsumerKind,
  type WiringControlEntry,
  type WiringControlKind,
  type WiringDecodeError,
  type WiringEdgeEntry,
  type WiringIntrospection,
  type WiringUnresolvedEntry,
} from './wiringIntrospection.js';

// Committed-tree-change signal — what `__fuaran.subscribe(cb)` is built on, and
// what a non-renderer host commits its own tree changes to.
export {
  createChangeHub,
  pageChangeHub,
  type ChangeCause,
  type ChangeHub,
  type ChangeListener,
  type TreeChange,
} from './changeHub.js';

export { declaredSlots, isDeclaredSlot } from './declaredSlots.js';

// The DevTools relay page peer — OFF by default; installing it is a deliberate
// host act (see `relay.ts` and the relay contract's opt-in section). Like the
// debug global it lives at its own subpath, `@fuaran-ui/renderer/relay`, and
// `<FuaranRenderer debug relay>` loads it by dynamic import (Phase 2076).

export {
  CustomRendererRegistry,
  createCustomRendererRegistry,
  registerCustomRenderer,
  emptyRuntime,
  describeActionDescriptor,
  type CustomRenderer,
  type CustomRendererProps,
  type CustomRendererRegistration,
  type FuaranRuntime,
  type ActionDescriptor,
} from './customRegistry.js';

// The RUNTIME section of the escape-hatch report (Phase 1842): which of the
// places arbitrary behaviour can enter this deployment are open on this host —
// three states, never two. `__fuaran.hatches()` reports it in the page, and the
// relay's `hatches` read (`relay@1.5`) carries the same document to a client.
export {
  CUSTOM_HASH_FLOOR_PERMISSIVE,
  CUSTOM_RENDERER_REGISTERED,
  DEVELOPMENT_SURFACE_HATCH,
  DEVELOPMENT_SURFACE_LIVE,
  GUEST_BOUNDARY_HATCH,
  HATCH_SECTION_KIND,
  HATCH_SECTION_VERSION,
  RUNTIME_SECTION,
  observeRuntimeHatches,
  type HatchFinding,
  type HatchSectionDocument,
  type HatchState,
  type RuntimeHatchInputs,
} from './runtimeHatches.js';

// A registered component's prop can declare an INNER wire format (Phase 1107) —
// the string is a language with its own decoder and its own gate. This tier can
// say the language exists and name the gate; it cannot RUN one, so what it
// reports is an OBLIGATION, never a verdict.
export {
  payloadAttribution,
  payloadGateStamp,
  payloadObligationsFor,
  payloadTag,
  type CustomPayloadCard,
  type CustomPayloadObligation,
  type PayloadGate,
  type PayloadGateVerdict,
  type PayloadLanguage,
  type PayloadLanguages,
  type PayloadObligationKind,
  type PayloadUpdateProvenance,
} from './payloadLanguage.js';

// The `NodeKind.Custom` content-hash FLOOR (Phase 1021, porting the Phase 783
// posture). `ContentHash` is drift detection, never authentication — the tree
// supplies its own record — so strictness is a host floor a tree may only
// TIGHTEN, and under an enforcing floor an unverifiable hash is a refusal.
export {
  classifyCustomHashUnder,
  customHashFloorOf,
  defaultCustomHashFloor,
  isEnforcingHashStrictness,
  type CustomHashOutcome,
} from './customHash.js';

// The `NodeKind.Mount` guest-privilege contract (Phase 1021). No seam means
// UNPRIVILEGED, the channel is clamped to `OutOnly` before anything reads it,
// and `TwoWay` is a host grant with a warned downgrade. The renderer's Mount arm
// owns the only call to `FuaranRuntime.loadGuest`, so a future loader inherits
// this rather than bypassing it.
export {
  deriveGuestPrivilege,
  unprivilegedGuestRuntime,
  type GuestMountDeclaration,
  type GuestPrivilege,
  type GuestSeam,
  type GuestSeamContext,
} from './guestPrivilege.js';

export {
  type BindingSources,
  type I18nResolver,
  type Resolution,
  emptySources,
  resolve,
  tryResolve,
  renderText,
  formatI18nTemplate,
  makeI18nResolver,
  pseudoLocalize,
  pseudoLocalizeRtl,
  pseudoI18nResolver,
  pseudoRtlI18nResolver,
  formatNumber,
  renderCellValue,
  tryResolveFieldValue,
} from './bindings.js';

// Phase 1765 — UI-tree dependency map + dirty-set propagation (WIRE_FORMAT.md
// §27.8.2) and bounded per-site Transform reuse.
export {
  bindingGraphOfTree,
  bindingInputId,
  dependencyMapOfRecord,
  dirtyBindings,
  dirtyFromChangedIds,
  propagationEval,
  propagationEvalFrom,
  propagationSort,
  type BindingGraph,
  type BindingInput,
  type BindingSite,
  type DependencyMap,
  type DirtyVerdict,
  type NodeEvaluator,
  type OpaqueRead,
  type PropagationError,
  type PropagationOrder,
  type PropagationOutcome,
  type PropagationResult,
} from './bindingGraph.js';

export {
  DEFAULT_TRANSFORM_CACHE_CAPACITY,
  closePipelineOverEnv,
  createTransformCache,
  siteChannelOf,
  tablesEqual,
  type TransformCache,
  type TransformCacheOptions,
  type TransformCacheStats,
  type TransformEvaluationRecord,
} from './transformCache.js';

// A form field's stored State value, read as the field's own payload. The string
// server renderer reads its field values through the same decoders, so a server
// render and a hydrated client show one value.
export {
  type FieldDecoder,
  decodeFieldBool,
  decodeFieldDateRange,
  decodeFieldNumber,
  decodeFieldRange,
  decodeFieldText,
  decodeFieldTokens,
  dateRangeHeld,
  rangeHeld,
} from './fieldValue.js';

// Phase 2209 — a bound field's unit and label at the read sites (WIRE_FORMAT
// §3.6.27): the pure display rule over a resolved schema, and the resolvers that
// read the bound field from the evaluation a slot already performs. The string
// server renderer reads the display rule from here, so the two tiers share one
// definition of it.
export {
  type ScalarWithField,
  dataFieldOf,
  fieldCaption,
  fieldColumnTitle,
  fieldDisplayName,
  fieldUnitText,
  resolveRowsWithFields,
  resolveScalarWithFieldWith,
  valueUnit,
  withAxisTitles,
  withColumnHeaders,
  withUnit,
} from './bindings.js';

export { type RenderContext, runAction } from './context.js';
export { collectFragments, namespaceNode, containsUnwiredAction } from './treeModel.js';

export {
  nodeClassName,
  kindClass,
  toneVar,
  motionVar,
  styleClassName,
  styleRoleVar,
  fontVoiceVar,
  appearanceVar,
  surfaceRoleVar,
} from './classNames.js';
export { accessibilityAttributes } from './accessibility.js';
export { drawingSvg } from './drawingSvg.js';
// Phase 3076 — pure 2D surface manipulation math for `DrawingSpec.manipulation`.
export {
  DEFAULT_ZOOM_MAX,
  DEFAULT_ZOOM_MIN,
  DEFAULT_ZOOM_STEP_FACTOR,
  applyLinearDelta,
  ariaKeyShortcuts,
  cancelRestoreUpdates,
  clampChannel,
  clientDeltaToViewBox,
  clientToViewBox,
  currentChannelValue,
  dragUpdates,
  effectiveBounds,
  effectiveLinearStep,
  effectiveSensitivity,
  effectiveSign,
  hasPointerDrag,
  hasSecondaryPan,
  isWheelArmed,
  keyIntent,
  pointerDragMode,
  resetUpdates,
  resolveInitial,
  snapshotChannels,
  twoFingerUpdates,
  uniformScale,
  updatesToAction,
  wheelZoomNext,
  type DragMode,
  type KeyModifiers,
  type KeyOutcome,
  type ManipulationRect,
} from './drawingManipulationModel.js';
// Phase 3077 — pure 2D draggable handle math for `DrawingSpec.handles`.
export {
  accessibleHandleHitRadius,
  dragHandleUpdates,
  effectiveHandleHitRadius,
  effectiveHandleStep,
  effectiveXBounds,
  effectiveYBounds,
  handleAriaAttributes,
  handleAriaKeyShortcuts,
  handleKeyIntent,
  hasExplicitHandleBaseline,
  hitTestHandlesClient,
  hitTestHandlesViewBox,
  homeResetHandleUpdates,
  moveHandleToViewBoxUpdates,
  resolveHandleBaselineX,
  resolveHandleBaselineY,
  handleUpdatesToHeld,
  readHeldHandles,
  resolveHandleCoords,
  resolveHandleValues,
  snapshotHandles,
  type HandleAria,
  type HandleKeyOutcome,
} from './drawingHandlesModel.js';
// Phase 2755 — the curve control's model, shared with renderer-server's SSR floor.
export {
  curveFigure,
  curveFromView,
  curveHeight,
  curveKeyIntent,
  curveKnotLabel,
  curvePad,
  curvePath,
  curveSlopes,
  curveToView,
  curveValueText,
  curveWidth,
  moveKnot,
  shownKnots,
} from './curveModel.js';
export { mathMl } from './mathMl.js';
// Phase 1854 — the deterministic CodeBlock highlighting tier, shared with renderer-server.
export {
  CODE_HIGHLIGHT_TIER,
  codeGrammarFor,
  codeHighlight,
  codeHighlightWith,
  FSHARP,
  FSTAR,
  type CodeGrammar,
} from './codeHighlight.js';
// The `Chart` node → chart-lowering bridge. Exported for the same reason
// `drawingSvg` is: the string server renderer must lower from the SAME declared
// fields this renderer does, and a second copy of that decision is how the two
// surfaces come to draw different pictures from one tree.
export { chartLowerSpecOf } from './chartLowerSpec.js';
// Phase 2434 — `@fuaran-ui/charts` is an optional peer: the host registers it
// once, and both renderers read the one slot.
export { registerCharts, registeredCharts, type ChartLowering } from './chartLowering.js';
// Phase 2804 — a lowered chart's data-table alternative, drawn by both tiers
// from this one module (the server renderer reads it from here).
export {
  CHART_TABLE_HOST_CLASS,
  CHART_TABLE_TOGGLE_TEXT,
  type ChartTablePolicy,
  chartTableHostInnerHtml,
  chartTableId,
  chartTableOf,
  // Phase 3059 — a chart read once by both tiers, for its drawing, table and export.
  type ChartReading,
  chartTableOfReading,
  readChart,
} from './chartTable.js';
// Phase 3125 — what a lowered chart with many marks is drawn on.
export { CANVAS_MARK_THRESHOLD, type MarkSurfacePolicy } from './drawingScene.js';
// Phase 2768 — the reader's copy of a grid's or a chart's data: the file both
// tiers write (the server renderer carries it inline in its no-script link) and
// the row-field projection it reads cells through.
export {
  type ExportRecords,
  INLINE_BYTE_LIMIT,
  type ReaderExportPolicy,
  WITHHELD_VALUE,
  canonicalCell,
  chartRecords,
  csvDataUrl,
  csvDocument,
  escapeField,
  exportFilename,
  exportLabel,
  exportOffered,
  gridRecords,
  inlineHref,
  isPlainNumber,
  neutraliseFormula,
  serialise,
  utf8Length,
} from './readerExport.js';
export {
  type RowButtonState,
  evalRowButton,
  projectRowFieldString,
  projectRowFieldValue,
} from './rowCells.js';
// Phase 1892 / Phase 2045 — the grid's row-window rule. Canonical definitions
// live in the React-free `./treeModel` subpath so the server renderer imports
// them without pulling the React barrel.
export {
  declaredPageCount,
  gridHostWindows,
  gridPage,
  gridWindow,
  presentWindow,
  readWindowDescriptor,
  resolveRowTotal,
  rowTotalOfValue,
  sourceHostWindowsOn,
  windowOfValue,
  windowRowCount,
  windowRowIndex,
  type GridPage,
  type PresentedWindow,
  type RowWindow,
} from './treeModel.js';
// The reference host's correlation-id derivation (Phase 2929 / Phase 2045).
// Canonical React-free definition lives in `./treeModel`.
export { deterministicCorrelationId } from './treeModel.js';
// Phase 3221 — the reference stylesheet's narrow-screen column rules, declared
// as data, so a page that explains the collapse need not match selector text.
// Also at the React-free `@fuaran-ui/renderer/narrow-column-rules` subpath.
export {
  narrowColumnRules,
  type NarrowColumnLayout,
  type NarrowColumnRule,
} from './narrowColumnRules.js';

// Isomorphic hydration: in-browser decode (@fuaran-ui/ops) + React hydrateRoot.
export {
  hydrate,
  hydrateEmbedded,
  hydrationScriptId,
  type HydrateEmbeddedOptions,
  type HydrateEmbeddedResult,
} from './hydrate.js';

export {
  type ColorValue,
  type SurfaceBaselines,
  type Theme,
  type Tones,
  type ToneStops,
  type ToneStateStops,
  type ToneStates,
  type Fonts,
  type Spacing,
  type FontScale,
  type FontWeight,
  type LineHeight,
  type Radius,
  type ButtonSize,
  type FocusRing,
  type ChartTokens,
  type AccentTokens,
  type CodeSyntaxTokens,
  type ControlHeights,
  type SectionAutoTokens,
  themeToCss,
  themeToCssVariables,
  themeToStyle,
  scopeBoxTheme,
  rootAnchorVarName,
  mergeThemeScope,
  themeScopeDeclarations,
  mountBoundaryReanchorDeclarations,
  defaultTheme,
} from './theme.js';

// Re-export the sanitisation seam from the barrel as well as the subpath.
export {
  sanitizeUrl,
  sanitizeUrlOrBlank,
  sanitizeEmbedSrc,
  sanitizeEmbedSrcDoc,
  sanitizeThemeScope,
  sanitizeExtraAttributes,
  sanitizeMarkdownHtml,
  isAllowedExtraAttributeKey,
  isSafeExtraAttributeValue,
  isFuaranCustomPropertyName,
  isSafeThemeScopeValue,
} from './sanitize.js';

// Phase 1546 — the Trusted Types policy every raw-HTML sink in this renderer
// mints through. `TRUSTED_TYPES_POLICY_NAME` is what a host writes into its
// `trusted-types` CSP directive, beside `require-trusted-types-for 'script'`;
// `trustedHtml` is exported so a host-registered custom renderer reaching a
// raw-HTML sink of its own can mint through the same policy rather than a
// second one.
export { TRUSTED_TYPES_POLICY_NAME, createHtml, trustedHtml } from './trustedTypes.js';

// The destination policy (WIRE_FORMAT §14.1) — the second, orthogonal gate the
// scheme floor above does not provide: a scheme allowlist says what a URL may
// BE, an origin allowlist says where it may GO. Host-constructed only; there is
// deliberately no decoder, because a policy that can arrive as data is a policy
// a hostile emission can widen.
export {
  allowOrigin,
  checkDestination,
  classifyDestination,
  denyNonLocalEgress,
  describeEgressVerdict,
  egressClasses,
  egressRefusalAttribute,
  egressRefusalMarker,
  egressRefusalUrl,
  isDeclaredOrigin,
  permissiveEgress,
  sanitizeUrlForEgress,
  sanitizeEmbedSrcForEgress,
  type Destination,
  type EgressClass,
  type EgressOrigin,
  type EgressPolicy,
  type EgressRule,
  type EgressVerdict,
} from './egress.js';

// Phase 293 — the client-only KaTeX math enhancement is reached ONLY through the
// `@fuaran-ui/renderer/enhance-math` subpath (Phase 2076). It statically imports
// `katex`, so re-exporting it here put KaTeX in every consumer's bundle, a
// one-Text-node page included; a host that wants the pass imports it by name.

// Phase 1079 — the client-only expandable-image overlay (also at the
// `@fuaran-ui/renderer/enhance-expandable` subpath for React-free consumers).
// Unlike the math pass this one refines an affordance that ALREADY works: the
// renderers emit a real `<a href>` to the full-size asset, so a reader with no
// JavaScript reaches the picture regardless.
export { enhanceExpandable, closeExpanded } from './enhanceExpandable.js';

// Phase 3349 — render-time streaming-tail stabilisation (WIRE_FORMAT §14.2) and
// opt-in per-node streaming policy helpers.
export {
  closeMarkdownStream,
  isMarkdownStreaming,
  markMarkdownStreaming,
  stabiliseStreamingTail,
  trackStreamingOp,
  type MarkdownStreamingPolicy,
  type StreamingOpLike,
} from './markdown.js';

export {
  flattenTreeRows,
  flattenTreeRowsOn,
  nextTreeGridExpandedValue,
  readTreeGridExpandedOverride,
  type TreeGridRow,
} from './treeModel.js';
