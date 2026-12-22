// ============================================================================
//  @fuaran-ui/core-twins — this host's twins of the Fuaran.Core reference
//  subsystems, behind one internal boundary (Phase 1861).
//
//  PRIVATE and unpublished. The published packages re-export these names from
//  the modules they always exported them from (@fuaran-ui/ops, @fuaran-ui/ui,
//  @fuaran-ui/op-stream) and bundle the implementation into their own dist, so
//  no public import path names this package.
//
//  THE BOUNDARY (held by test/boundary.test.ts, not by convention): nothing in
//  src/ imports from the host's domain packages. The one admitted edge is
//  `import type` of a pinned allowlist of @fuaran-ui/schema types — the type
//  declarations the twins range over — which is erased at build time. No
//  runtime value crosses the boundary inward.
//
//  It mirrors Fuaran.Core, the reference these twins certify against, so a
//  future per-language Core package is a copy of this directory (plus the
//  allowlisted type declarations), not an untangling.
// ============================================================================

export { formatFiniteDouble, num } from './canonFloat.js';

export {
  civilFromDays,
  daysFromCivil,
  daysInMonth,
  DAY_MS,
  isLeapYear,
  parseIsoDay,
  parseIsoInstant,
  type CivilDate,
} from './civil.js';

export {
  columnTypeWidens,
  compareInstantText,
  timestampDigits,
  timestampTypeOfText,
} from './columnType.js';

export {
  decimalAdd,
  decimalCanonical,
  decimalCompare,
  decimalToFloat,
  isCanonicalDecimal,
} from './decimalText.js';

export {
  cellAt,
  columnCells,
  columnLength,
  columnOfCells,
  dataCellAt,
  dateDays,
  dateText,
  instantParts,
  instantText,
  isInt32,
  isPresentAt,
  nullColumn,
  takeRows,
  validityOfMask,
  type ColumnResult,
  type InstantParts,
} from './column.js';

export {
  aggregateCells,
  cellString,
  evalErrorString,
  evalPipeline,
  evalPipelineInEnv,
  evalPipelineWith,
  evalPipelineWithInEnv,
  evalSource,
  noResolve,
  pipelineParams,
  stepParams,
  substituteListParams,
  type EvalEnv,
  type SourceResolver,
} from './dataframe.js';

export {
  admissionOf,
  canonicalValue,
  capabilityDeterminismTag,
  capabilitySpaceSubsumes,
  coversDeterminism,
  createCapability,
  describeInvokeError,
  determinismOf,
  determinismTag,
  emptyRegistry,
  enumerate,
  fnv1a,
  invocationKey,
  joinDeterminism,
  mirroredCoreVersion,
  register,
  registryOf,
  spaceFault,
  spaceValidate,
  toJsonSchema,
  tryDeterminismOfTag,
  tryFind,
  typeCheckPipeline,
  validateArgs,
  type CapabilityPipeline,
  type CapabilityRegistry,
  type DeclarationFault,
  type InvokeError,
  type PipelineArg,
  type PipelineArgSource,
  type PipelineError,
  type PipelineNode,
} from './capability.js';

export {
  compose,
  emptyFunctionRegistry,
  findBySignature,
  functionRegistryOf,
  registerFunction,
  registrySignatureShape,
  spaceSubsumes,
  type ComposeResult,
  type ComposeStep,
  type FunctionEntry,
  type FunctionRegistry,
  type MatchMode,
  type RegisterError,
  type RegistryHoleKind,
  type RegistrySigEntry,
  type SignatureQuery,
} from './function.js';

export { actorId, encodeActor, humanActor, jsonString, type Actor } from './actor.js';

export {
  DIMENSIONLESS,
  canonicalUnit,
  compatibleUnits,
  conversionFactor,
  divUnit,
  mulUnit,
  parseUnit,
  powUnit,
  ratioToFloat,
  renderUnit,
  sameUnit,
  unitRefusalText,
  type UnitFactor,
  type UnitOfMeasure,
  type UnitRatio,
  type UnitRefusal,
} from './unit.js';

export {
  classifySchemaDelta,
  diffSchema,
  fieldHasMetadata,
  patchSchema,
  schemaFingerprint,
  type FieldChange,
  type SchemaCompat,
  type SchemaDelta,
  type SchemaError,
} from './schema.js';

export { CONTENT_ADDRESS_PREFIX, isContentAddress, sha256Hex } from './sha256.js';

export {
  ATTESTATION_ALGORITHM_ECDSA_P256_SHA256_V1,
  decodeStrictBase64,
  ecdsaP256ClaimVerifier,
  verifyEcdsaP256Claim,
  type AttestationReceipt,
  type AttestationSink,
  type ClaimVerifier,
  type KeyDirectoryEntry,
} from './attestation.js';
