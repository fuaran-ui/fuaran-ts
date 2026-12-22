// @fuaran-ui/ops — canonical-JSON codec + tree-op apply engine for the Fuaran
// UI wire format.
//
// Canonical import:
//   import { encodeNode, decodeNode, encodeOp, decodeOp, decodeOps, apply } from '@fuaran-ui/ops';
//   import type { TreeOp, DecodeError } from '@fuaran-ui/ops';
//
// A conformant TypeScript host of the language-neutral wire-format contract in
// fuaran-dotnet/docs/WIRE_FORMAT.md, verified byte-for-byte against the workspace
// ../wire-format-fixtures/ corpus. Operates on the typed shapes from
// @fuaran-ui/schema (a peer dependency).

export { encodeNode, encodeOp, encodeOpKept } from './encode.js';
export { encodeRows, RowCellRefusedError, type RowCellRefusalCode } from './encode.js';
export { encodeDataSource, encodeCell, encodeColExpr, encodePipeline } from './encode.js';
// Phase 2207 — a schema entry's field metadata (unit, label, description, ext): the entry's and
// the schema delta's canonical bytes, the unit algebra's canonical text, and the schema operations.
export { encodeSchemaEntry, encodeSchemaDelta } from './encode.js';
export {
  canonicalUnit,
  unitRefusalText,
  type UnitRefusal,
  classifySchemaDelta,
  diffSchema,
  patchSchema,
  schemaFingerprint,
  type FieldChange,
  type SchemaCompat,
  type SchemaDelta,
  type SchemaError,
} from './dataframe.js';
export {
  evalPipeline,
  evalPipelineWith,
  evalPipelineInEnv,
  evalPipelineWithInEnv,
  evalSource,
  noResolve,
  cellString,
  evalErrorString,
  stepParams,
  pipelineParams,
  substituteListParams,
  type SourceResolver,
  type EvalEnv,
  decimalCompare,
  cellAt,
  columnCells,
  columnLength,
  columnOfCells,
  isPresentAt,
  type ColumnResult,
} from './dataframe.js';
// Phase 2006 — a row's exact decimal formats from its digits.
export { formatDecimal } from './decimalFormat.js';
export {
  decodeNode,
  decodeNodeFromAst,
  decodeNodeWithDefects,
  orderDefects,
  decodeOp,
  decodeOpKept,
  decodeOps,
  coerce,
  liveValueToTable,
  // The dataframe half of the structural decoder. Public since the transform
  // reference vectors made the need concrete: a host given a canonical
  // `DataSource` / pipeline string (a corpus vector, a stored query, a peer's
  // payload) had no way to reach the decoder that already handles it. Both take
  // a `JsonAst` from the exported `parse`.
  decodeDataSource,
  decodePipelineCore as decodePipeline,
  type DecodeError,
  type DecodeErrorCode,
} from './decode.js';
export {
  // Deliberate repair of malformed canonical JSON (WIRE_FORMAT.md §28). The
  // decoder above is strict; `repair` is the separate, named act a caller invokes,
  // and every repair it performs is named by a stable catalogue id.
  repair,
  REPAIR_CATALOGUE,
  REPAIR_CATALOGUE_VERSION,
  MAX_OVER_CLOSE_LENGTH,
  type RepairId,
  type RepairOutcome,
  type RepairRefusal,
} from './repair.js';
export {
  // The canonical capability DECLARATION codec. `Placement` is re-exported as
  // `CapabilityPlacement` because this package already exports an unrelated
  // `Placement` — the tree-op placement target of `placeOp` / `moveOp` above.
  // Renaming either in place would break consumers, so the collision is
  // resolved at the export rather than at the declaration.
  encodeCapabilityDeclaration,
  decodeCapabilityDeclaration,
  type CapabilityDeclResult,
} from './capabilityDecl.js';
export type {
  Capability,
  CapabilitySigEntry,
  CapabilitySignature,
  IslandKind,
  Placement as CapabilityPlacement,
} from '@fuaran-ui/schema';
export {
  apply,
  applyKept,
  type ApplyError,
  type ApplyErrorCode,
  type ApplyResult,
  type OpApplyTelemetryRecord,
} from './apply.js';
export type { StyleDelta, TreeOp } from './treeOp.js';
// Phase 2881 — a decoded op's own kept members (WIRE_FORMAT.md §15.8) ride beside it.
export { keptOp, type KeptOp } from './treeOp.js';
export {
  // The one child enumeration (Phase 2046): what a node's children are, with
  // the reach a walker means stated explicitly.
  children,
  mapChildren,
  findNode,
  Reach as ChildReach,
  type Position as ChildPosition,
} from './children.js';
export {
  // Placement helpers — placed insert / move / nudge + the clone verbs.
  // Every helper emits ops built from the existing TreeOp vocabulary
  // (InsertChild / MoveNode / ReorderChildren / Batch): no new op case, no
  // wire-format change.
  canPlace,
  placeOp,
  moveOp,
  nudgeOp,
  duplicateOp,
  duplicateOpWith,
  pasteOp,
  pasteOpWith,
  derivedFreshIds,
  sequentialFreshIds,
  type Placement,
  type PlaceTarget,
  type PlaceError,
  type FreshIds,
} from './placement.js';
export { parse, field as jsonField, type JsonAst, type ParseError } from './parse.js';
export {
  encodeDagRecord,
  decodeDagRecord,
  type DagOpRecord,
  type DagResultEnvelope,
  type DagActor,
} from './dag.js';
// Merge by fold (WIRE_FORMAT.md section 34) — the op DAG's only merge since
// Phase 2645 (the three-way tree merge retired, Phase 2646): the base-aware op
// footprint, Core's conflict report over two deltas, and the reconciliation
// policy over it.
export {
  conflictsIn,
  emptyFootprint,
  footprintEachIn,
  footprintIn,
  footprintOf,
  unionFootprint,
  type Footprint,
  type OpConflict,
  type OpConflictShape,
  type Slot,
} from './footprint.js';
export {
  applyHeld,
  encodeFoldEnvelope,
  reconcileFold,
  reconcileFoldGated,
  sortFoldRefusals,
  type FoldFault,
  type FoldReconciled,
  type FoldRefusal,
  type FoldRefusalClass,
  type FoldResult,
  type FoldSide,
} from './reconcile.js';
export { renderAstCanonical } from './encode.js';
export {
  // Wire versioning + forward-compat (WIRE_FORMAT.md §15).
  renderProfile,
  tryParseProfile,
  coreV1,
  negotiate,
  PAYLOAD_KEY,
  PROFILE_KEY,
  REQUIRED_PROFILE_KEY,
  encodeEnvelope,
  decodeEnvelope,
  decodeEnvelopeAst,
  decodeTolerant,
  reencodeNode,
  decodeNodeTolerant,
  negotiateEnvelope,
  liftFallback,
  behindView,
  type BehindView,
  type Profile,
  type Compatibility,
  type Envelope,
  type UnknownKind,
  type Decoded,
  type EnvelopeError,
  type EnvelopeErrorCode,
} from './versioning.js';
export {
  // Elicitation envelope — question-as-UI with a typed answer contract
  // (WIRE_FORMAT.md §18).
  ELICITATION_KEY,
  ELICITATION_VERSION,
  encodeElicitation,
  decodeElicitation,
  encodeElicitationOutcome,
  decodeElicitationOutcome,
  validateAnswer,
  validateAnswerAt,
  validateAnswerDocument,
  type AnswerSpace,
  type AnswerField,
  type AnswerContract,
  type AnswerValue,
  type Answer,
  type ElicitationEnvelope,
  type ElicitationOutcome,
  type ElicitationOutcomeEnvelope,
  type ElicitationError,
  type ElicitationErrorCode,
} from './elicitation.js';

// Phase 1075 — the `Binding.State` seeding pass (the shared-data-source
// charter's O1). Both renderers lay a tree's declared defaults under the
// host's own sources through `withStateSeeds`.
export { collectStateSeeds, withStateSeeds, HOST_RESERVED_PREFIX } from './seeds.js';
// Phase 2474 — a static table's designed selection, laid under the host's
// `selections` by both renderers, and the static row record a click publishes.
export {
  collectSelectionSeeds,
  withSelectionSeeds,
  staticRowRecord,
  staticKeyColumn,
} from './seeds.js';

// The `Binding.Local` edit-buffer codec (WIRE_FORMAT.md Section 3.3.3) and the
// failure a decoded host-only projection raises. Exported so a host that builds
// a `Local` in process can use the same identity the decoder does, rather than
// inventing a second one that renders numbers differently.
export {
  identityFormat,
  tryNumberText,
  scalarOfText,
  fixedText,
  numberText,
  WireSurvivabilityError,
  DECODED_COMPUTED_MESSAGE,
} from './localCodec.js';

// Grid edits as columnar ops (WIRE_FORMAT.md Section 3.2, "Edits as column ops -
// GridEdit"): the codec, the op's application and inverse, the row delta it
// induces under a declared row identity, and an edit history (apply, undo, redo).
export {
  applyColumnOp,
  cellToken,
  decodeColumnOpJson,
  decodeGridEdit,
  decodeGridEditJson,
  deltaOf,
  encodeColumnOp,
  encodeGridEdit,
  encodeTableDelta,
  GridEditHistory,
  invertColumnOp,
  type ColumnOp,
  type ColumnOpResult,
  type ColumnRefusal,
  type GridEdit,
  type GridEditDecode,
  type HistoryRefusal,
  type HistoryResult,
  type RowChange,
  type TableDelta,
} from './gridEdit.js';

// Phase 2553 — stored page documents (WIRE_FORMAT.md §32), demanded read-set
// projection, ECDSA P-256 signature verification, page/projection rules,
// projection evaluation, and page-aware op application.
export {
  ATTESTATION_ALGORITHM_ECDSA_P256_SHA256_V1,
  CONTENT_ADDRESS_PREFIX,
  ecdsaP256ClaimVerifier,
  isContentAddress,
  sha256Hex,
  verifyEcdsaP256Claim,
  type AttestationReceipt,
  type AttestationSink,
  type ClaimVerifier,
  type KeyDirectoryEntry,
} from '@fuaran-ui/core-twins';
export {
  PAGE_DOCUMENT_KIND,
  PAGE_DOCUMENT_VERSION,
  PAGE_REQUEST_KIND,
  applyOpsToPageDocument,
  chartSeriesColumns,
  chartsById,
  checkPageRequest,
  decodePageDocument,
  decodePageRequestAst,
  defaultRowsReader,
  derivedChartSeries,
  encodePageDocument,
  encodePageRequest,
  encodePageRequests,
  evaluatePageProjection,
  formatCorePath,
  isChartDerivedSeries,
  isSourceRefusal,
  nodeKindWireName,
  pageApplyBreaches,
  pageDocumentDefects,
  pageDocumentParameterDependents,
  pageDocumentProjections,
  pageDocumentRequestsHash,
  pageDocumentRuleDefects,
  pageDocumentTreeHash,
  pageQueryReads,
  pageRequestProjection,
  pageRequestReach,
  pageRuleDefects,
  projectPageDocument,
  projectionRuleDefects,
  sourceRefusal,
  validatePageDocumentShape,
  type CoreDecodeCode,
  type CoreDecodeError,
  type CorePathSegment,
  type PageApplyRefusal,
  type PageDocument,
  type PageDocumentDefect,
  type PageProjection,
  type PageProvenance,
  type PageRefusal,
  type PageRequest,
  type PageRule,
  type PageRuleBreach,
  type PageRuleDefect,
  type ProjectionKind,
  type ProjectionOperand,
  type RequestReach,
  type RowsReader,
  type SourceOutcome,
  type SourceRefusal,
} from './pageDocument.js';
export {
  DEMANDED_PAGE_KIND,
  DEMANDED_PAGE_VERSION,
  EMPTY_DEMANDED_PAGE,
  SIGNED_PAGE_KIND,
  SIGNED_PAGE_VERSION,
  checkDemandedPageCoverage,
  decodeDemandedPage,
  decodeSignedPage,
  demandedPageExcess,
  demandedPageOfDocument,
  demandedPagesEqual,
  encodeDemandedPage,
  encodeSignedPage,
  isDemandedPageEmpty,
  normaliseDemandedPage,
  pageVerifyRefusalName,
  signPageDocument,
  signedPagePreimage,
  verifySignedPage,
  type DemandedPage,
  type DemandedRead,
  type PageDrift,
  type PageSignRefusal,
  type PageVerifyRefusal,
  type SignedPage,
  type VerifiedPage,
} from './demandedPage.js';
