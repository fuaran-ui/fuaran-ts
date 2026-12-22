// ============================================================================
//  @fuaran-ui/ops — the page document (Phase 2553, WIRE_FORMAT §32).
//
//  TypeScript twin of `Fuaran.UI.PageDocument`, `Fuaran.UI.PreEmitValidate`
//  page/projection rules (FUARAN166, FUARAN167, FUARAN181–183), and
//  `Fuaran.UI.Ops.Apply.PageDocument` (§32.9).
//
//  A stored page is a typed tree plus a request sidecar keyed by string and
//  provenance metadata. The codec is strict (one version, every undeclared
//  member refused, Core decode codes and `$["member"]` paths), enforces the
//  two-way binding rule (`DanglingRequestKey`, `UnnamedRequest`), evaluates
//  declared `projection` requests (§32.10), and supports page-aware op
//  application (§32.9).
// ============================================================================

import {
  isDecimalCell,
  type Binding,
  type ChartSpec,
  type Node,
  type NodeKind,
  type Result,
} from '@fuaran-ui/schema';
import { CONTENT_ADDRESS_PREFIX, sha256Hex } from '@fuaran-ui/core-twins';

import { apply, type ApplyError } from './apply.js';
import { children, Reach } from './children.js';
import {
  decodeNode,
  decodePipelineCore,
  type DecodeError,
  type DecodeErrorCode,
} from './decode.js';
import { encodeNode, encodePipeline, renderAstCanonical, str } from './encode.js';
import { parse, type JsonAst } from './parse.js';
import type { TreeOp } from './treeOp.js';

// ─── Constants & ordinal sorting ─────────────────────────────────────────────

export const PAGE_DOCUMENT_KIND = 'pageDocument';
export const PAGE_DOCUMENT_VERSION = 1;

export const PAGE_REQUEST_KIND = {
  Presentation: 'presentation',
  Pipeline: 'pipeline',
  Projection: 'projection',
} as const;

/** Ordinal (UTF-16 code-unit) string comparator — matches .NET String.CompareOrdinal. */
export const compareOrdinal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const sortOrdinal = (xs: readonly string[]): string[] => [...xs].sort(compareOrdinal);

const distinctSortedOrdinal = (xs: readonly string[]): string[] =>
  [...new Set(xs)].sort(compareOrdinal);

// ─── Core decode error surface (§32.3) ───────────────────────────────────────

export type CoreDecodeCode =
  | 'InvalidJson'
  | 'MissingField'
  | 'WrongKind'
  | 'UnknownTag'
  | 'OutOfRange'
  | 'UndeclaredMember';

export interface CoreDecodeError {
  readonly code: CoreDecodeCode;
  readonly path: string;
  readonly expected: string;
  readonly found: string;
  readonly message: string;
}

export type CorePathSegment = string | number;

/** Render a path in Core's `$["member"][index]` notation. */
export const formatCorePath = (segments: readonly CorePathSegment[]): string => {
  let out = '$';
  for (const seg of segments) {
    out += typeof seg === 'string' ? `[${str(seg)}]` : `[${String(seg)}]`;
  }
  return out;
};

export const makeCoreError = (
  code: CoreDecodeCode,
  segments: readonly CorePathSegment[],
  expected: string,
  found: string,
): CoreDecodeError => {
  const path = formatCorePath(segments);
  return {
    code,
    path,
    expected,
    found,
    message: `${code} at ${path}: expected ${expected}, found ${found}`,
  };
};

const mapUiDecodeCode = (code: DecodeErrorCode): CoreDecodeCode => {
  switch (code) {
    case 'INVALID_JSON':
      return 'InvalidJson';
    case 'MISSING_FIELD':
      return 'MissingField';
    case 'WRONG_TYPE':
      return 'WrongKind';
    case 'UNKNOWN_DU_CASE':
    case 'WRONG_NODE_KIND':
      return 'UnknownTag';
    case 'EMPTY_NODE_ID':
    case 'LIMIT_EXCEEDED':
    case 'KIND_NOT_ADMITTED':
      return 'OutOfRange';
  }
};

const uiPathToCoreSegments = (uiPath: string): CorePathSegment[] => {
  if (uiPath === '$' || uiPath === '') return [];
  const segs: CorePathSegment[] = [];
  let i = uiPath.startsWith('$') ? 1 : 0;
  while (i < uiPath.length) {
    if (uiPath[i] === '.') {
      i += 1;
      let end = i;
      while (end < uiPath.length && uiPath[end] !== '.' && uiPath[end] !== '[') end += 1;
      if (end > i) segs.push(uiPath.slice(i, end));
      i = end;
    } else if (uiPath[i] === '[') {
      const close = uiPath.indexOf(']', i + 1);
      if (close < 0) break;
      const inner = uiPath.slice(i + 1, close);
      if (/^\d+$/.test(inner)) {
        segs.push(Number.parseInt(inner, 10));
      } else if (inner.startsWith('"') && inner.endsWith('"')) {
        try {
          segs.push(JSON.parse(inner) as string);
        } catch {
          segs.push(inner.slice(1, -1));
        }
      } else {
        segs.push(inner);
      }
      i = close + 1;
    } else {
      i += 1;
    }
  }
  return segs;
};

const ofUiDecodeError = (prefix: readonly CorePathSegment[], err: DecodeError): CoreDecodeError => {
  const segs = [...prefix, ...uiPathToCoreSegments(err.path)];
  return makeCoreError(mapUiDecodeCode(err.code), segs, 'a valid node', err.message);
};

// ─── Document & Projection types ─────────────────────────────────────────────

/** One request in a page's sidecar (WIRE_FORMAT §32.1). */
export interface PageRequest {
  readonly kind: string;
  readonly payload: JsonAst;
  readonly dependsOn: readonly string[];
}

/** Provenance metadata carried beside the page (not covered by the signature). */
export interface PageProvenance {
  readonly author: string;
  readonly at: string;
  readonly seededFrom?: string;
  readonly opsHeads: Readonly<Record<string, string>>;
}

/** A stored page document: tree + request sidecar + provenance. */
export interface PageDocument<TMsg = unknown> {
  readonly tree: Node<TMsg>;
  readonly requests: Readonly<Record<string, PageRequest>>;
  readonly provenance: PageProvenance;
}

/** One binding-rule disagreement between the tree and the request sidecar (§32.3). */
export type PageDocumentDefect =
  | { readonly defect: 'DanglingRequestKey'; readonly nodeId: string; readonly key: string }
  | { readonly defect: 'UnnamedRequest'; readonly key: string };

/** Why a page document was refused at decode or shape validation. */
export type PageRefusal =
  | { readonly refusal: 'Malformed'; readonly error: CoreDecodeError }
  | { readonly refusal: 'Unbound'; readonly defects: readonly PageDocumentDefect[] };

/** One column a projection reads: either a field name or a 0-based series index. */
export type ProjectionOperand =
  | { readonly kind: 'Field'; readonly field: string }
  | { readonly kind: 'Series'; readonly series: number };

/** What a projection computes (§32.10). */
export type ProjectionKind =
  | { readonly kind: 'Sum'; readonly of: ProjectionOperand }
  | { readonly kind: 'Distinct'; readonly of: ProjectionOperand }
  | {
      readonly kind: 'Difference';
      readonly from: ProjectionOperand;
      readonly to: ProjectionOperand;
      readonly relative: boolean;
    };

/** A decoded `projection` request payload (§32.10). */
export interface PageProjection {
  readonly source: string;
  readonly node: string;
  readonly kind: ProjectionKind;
}

/** What a declared request kind (`presentation` or `pipeline`) reaches (§32.2). */
export interface RequestReach {
  readonly table: string;
  readonly metrics: readonly string[];
  readonly levels: readonly string[];
  readonly verbs: readonly string[];
}

/** Page rules (FUARAN166, FUARAN167) and projection rules (FUARAN181–183). */
export type PageRuleDefect =
  | {
      readonly code: 'FUARAN166';
      readonly rule: 'PageSourceNotRequest';
      readonly nodeId: string;
      readonly nodeKind: string;
      readonly slot: string;
      readonly found: string;
      readonly message: string;
    }
  | {
      readonly code: 'FUARAN167';
      readonly rule: 'PageInlineRows';
      readonly nodeId: string;
      readonly nodeKind: string;
      readonly slot: string;
      readonly message: string;
    }
  | {
      readonly code: 'FUARAN181';
      readonly rule: 'ProjectionSourceUnbound';
      readonly key: string;
      readonly nodeId: string;
      readonly source: string;
      readonly message: string;
    }
  | {
      readonly code: 'FUARAN182';
      readonly rule: 'ProjectionFieldUndeclared';
      readonly key: string;
      readonly nodeId: string;
      readonly field: string;
      readonly message: string;
    }
  | {
      readonly code: 'FUARAN183';
      readonly rule: 'ProjectionFieldNotNumeric';
      readonly key: string;
      readonly nodeId: string;
      readonly field: string;
      readonly projectionKind: string;
      readonly message: string;
    };

/** A named refusal stored in place of a query source result (never blank or zero). */
export interface SourceRefusal {
  readonly kind: 'SourceRefusal';
  readonly source: string;
  readonly reason: string;
}

export const sourceRefusal = (source: string, reason: string): SourceRefusal => ({
  kind: 'SourceRefusal',
  source,
  reason,
});

export const isSourceRefusal = (value: unknown): value is SourceRefusal =>
  value !== null &&
  typeof value === 'object' &&
  (value as Record<string, unknown>)['kind'] === 'SourceRefusal' &&
  typeof (value as Record<string, unknown>)['source'] === 'string' &&
  typeof (value as Record<string, unknown>)['reason'] === 'string';

/** Outcome of resolving or projecting one page source. */
export type SourceOutcome =
  | { readonly ok: true; readonly key: string; readonly value: unknown }
  | { readonly ok: false; readonly refusal: SourceRefusal };

/** Rule names reported by page-aware op application (§32.9). */
export type PageRule =
  | 'PageSourceNotRequest'
  | 'PageInlineRows'
  | 'DanglingRequestKey'
  | 'UnnamedRequest';

export interface PageRuleBreach {
  readonly code: PageRule;
  readonly nodeId?: string;
  readonly kind?: string;
  readonly slot?: string;
  readonly key?: string;
  readonly message: string;
}

export type PageApplyRefusal =
  | { readonly refusal: 'PageInvalid'; readonly breaches: readonly PageRuleBreach[] }
  | { readonly refusal: 'OpRefused'; readonly index: number; readonly error: ApplyError }
  | {
      readonly refusal: 'RulesBroken';
      readonly index: number;
      readonly breaches: readonly PageRuleBreach[];
    };

// ─── Wire kind name helper ───────────────────────────────────────────────────

/** The wire `$type` name of any `NodeKind` (matches `encodeNode` and F# `wireKindName`). */
export const nodeKindWireName = <TMsg>(k: NodeKind<TMsg>): string => {
  switch (k.kind) {
    case 'Layout':
      return k.layout.kind;
    case 'Display':
      return k.display.kind;
    case 'Input':
      return k.input.kind;
    case 'Visualisation':
      return k.visualisation.kind === 'Grid' ? 'DataGrid' : k.visualisation.kind;
    case 'Custom':
    case 'ErrorBoundary':
    case 'Switch':
    case 'FragmentDecl':
    case 'FragmentRef':
    case 'Mount':
      return k.kind;
  }
};

// ─── Chart columns & derived series (§3.6.29, §32.10) ────────────────────────

/** The chart's declared series columns: `series` when present, else `yFields`. */
export const chartSeriesColumns = <TMsg>(spec: ChartSpec<TMsg>): readonly string[] =>
  spec.series !== undefined ? spec.series.map((s) => s.field) : spec.yFields;

/** True when a chart reads its series off its rows (`series` absent and `yFields` empty). */
export const isChartDerivedSeries = <TMsg>(spec: ChartSpec<TMsg>): boolean =>
  spec.series === undefined && spec.yFields.length === 0;

type ClassifiedCell =
  | { readonly kind: 'Empty' }
  | { readonly kind: 'Numeric'; readonly value: number }
  | { readonly kind: 'Decimal'; readonly text: string }
  | { readonly kind: 'Text'; readonly value: string }
  | { readonly kind: 'Bool'; readonly value: boolean };

const classifyCell = (value: unknown): ClassifiedCell => {
  if (value === null || value === undefined) return { kind: 'Empty' };
  if (isDecimalCell(value)) return { kind: 'Decimal', text: value.text };
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { kind: 'Numeric', value } : { kind: 'Numeric', value };
  }
  if (typeof value === 'string') return { kind: 'Text', value };
  if (typeof value === 'boolean') return { kind: 'Bool', value };
  return { kind: 'Empty' };
};

const cellIdentityKey = (cell: ClassifiedCell): string => {
  switch (cell.kind) {
    case 'Empty':
      return 'E:';
    case 'Numeric':
      return `N:${String(cell.value)}`;
    case 'Decimal':
      return `D:${cell.text}`;
    case 'Text':
      return `T:${cell.value}`;
    case 'Bool':
      return `B:${String(cell.value)}`;
  }
};

/**
 * The numeric columns of `rows` other than `xField`, in `columns`' order and
 * then Ordinal (mirrors `ChartSeries.derivedIn`).
 */
export const derivedChartSeries = (
  columns: readonly string[],
  xField: string,
  rows: readonly Readonly<Record<string, unknown>>[],
): readonly string[] => {
  const numeric = new Set<string>();
  const disqualified = new Set<string>();

  for (const row of rows) {
    for (const column of Object.keys(row)) {
      if (column === xField) continue;
      const cell = classifyCell(row[column]);
      if (cell.kind === 'Numeric' || cell.kind === 'Decimal') {
        numeric.add(column);
      } else if (cell.kind !== 'Empty') {
        disqualified.add(column);
      }
    }
  }

  const series = new Set<string>();
  for (const col of numeric) {
    if (!disqualified.has(col)) series.add(col);
  }

  const listed: string[] = [];
  const listedSet = new Set<string>();
  for (const col of columns) {
    if (series.has(col) && !listedSet.has(col)) {
      listed.push(col);
      listedSet.add(col);
    }
  }

  const rest = [...series].filter((col) => !listedSet.has(col)).sort(compareOrdinal);
  return [...listed, ...rest];
};

// ─── Core JSON decoder combinators ───────────────────────────────────────────

export const astKindName = (ast: JsonAst): string => {
  switch (ast.kind) {
    case 'JNull':
      return 'null';
    case 'JBool':
      return 'a boolean';
    case 'JNumber':
      return 'a number';
    case 'JString':
      return 'a string';
    case 'JArray':
      return 'an array';
    case 'JObject':
      return 'an object';
  }
};

const requireObj = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<ReadonlyMap<string, JsonAst>, CoreDecodeError> =>
  ast.kind === 'JObject'
    ? { ok: true, value: ast.fields }
    : { ok: false, error: makeCoreError('WrongKind', path, 'an object', astKindName(ast)) };

export const checkClosed = (
  fields: ReadonlyMap<string, JsonAst>,
  allowed: ReadonlySet<string>,
  path: readonly CorePathSegment[],
): Result<undefined, CoreDecodeError> => {
  for (const key of fields.keys()) {
    if (!allowed.has(key)) {
      return {
        ok: false,
        error: makeCoreError('UndeclaredMember', [...path, key], 'a declared member', `'${key}'`),
      };
    }
  }
  return { ok: true, value: undefined };
};

export const requireField = (
  fields: ReadonlyMap<string, JsonAst>,
  name: string,
  path: readonly CorePathSegment[],
): Result<JsonAst, CoreDecodeError> => {
  const v = fields.get(name);
  if (v === undefined) {
    return {
      ok: false,
      error: makeCoreError('MissingField', [...path, name], `field '${name}'`, 'absent'),
    };
  }
  return { ok: true, value: v };
};

const decodeString = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<string, CoreDecodeError> =>
  ast.kind === 'JString'
    ? { ok: true, value: ast.value }
    : { ok: false, error: makeCoreError('WrongKind', path, 'a string', astKindName(ast)) };

export const decodeNonEmptyString = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<string, CoreDecodeError> => {
  const s = decodeString(ast, path);
  if (!s.ok) return s;
  if (s.value === '') {
    return {
      ok: false,
      error: makeCoreError('OutOfRange', path, 'a non-empty string', '""'),
    };
  }
  return s;
};

const decodeInt = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<number, CoreDecodeError> => {
  if (ast.kind !== 'JNumber') {
    return { ok: false, error: makeCoreError('WrongKind', path, 'an integer', astKindName(ast)) };
  }
  if (!Number.isInteger(ast.value) || !Number.isSafeInteger(ast.value)) {
    return {
      ok: false,
      error: makeCoreError('WrongKind', path, 'an integer', String(ast.value)),
    };
  }
  return { ok: true, value: ast.value };
};

export const decodeUniqueNames = (
  ast: JsonAst,
  atLeastOne: boolean,
  path: readonly CorePathSegment[],
): Result<readonly string[], CoreDecodeError> => {
  if (ast.kind !== 'JArray') {
    return { ok: false, error: makeCoreError('WrongKind', path, 'an array', astKindName(ast)) };
  }
  const out: string[] = [];
  for (let i = 0; i < ast.items.length; i += 1) {
    const r = decodeNonEmptyString(ast.items[i]!, [...path, i]);
    if (!r.ok) return r;
    out.push(r.value);
  }
  if (atLeastOne && out.length === 0) {
    return {
      ok: false,
      error: makeCoreError('OutOfRange', path, 'at least one name', 'an empty array'),
    };
  }
  const seen = new Set<string>();
  for (const name of out) {
    if (seen.has(name)) {
      return {
        ok: false,
        error: makeCoreError('OutOfRange', path, 'each name once', `'${name}' twice`),
      };
    }
    seen.add(name);
  }
  return { ok: true, value: out };
};

// ─── Request decoding & reach (§32.2, §32.10) ────────────────────────────────

const decodePipelineVerbs = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<readonly string[], CoreDecodeError> => {
  const decoded = decodePipelineCore(ast);
  if (!decoded.ok) {
    return {
      ok: false,
      error: makeCoreError(
        'OutOfRange',
        path,
        'a pipeline the reference evaluator reads',
        decoded.error,
      ),
    };
  }
  const verbs: string[] = [];
  for (const step of decoded.value) {
    const encoded = encodePipeline([step]);
    const parsed = parse(encoded);
    if (
      parsed.ok &&
      parsed.value.kind === 'JArray' &&
      parsed.value.items.length === 1 &&
      parsed.value.items[0]!.kind === 'JObject'
    ) {
      const tag = parsed.value.items[0]!.fields.get('$type');
      verbs.push(tag?.kind === 'JString' ? tag.value : '');
    } else {
      verbs.push('');
    }
  }
  return { ok: true, value: verbs };
};

const decodePresentationReach = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<RequestReach, CoreDecodeError> => {
  const obj = requireObj(ast, path);
  if (!obj.ok) return obj;
  const tableField = requireField(obj.value, 'tableId', path);
  if (!tableField.ok) return tableField;
  const table = decodeNonEmptyString(tableField.value, [...path, 'tableId']);
  if (!table.ok) return table;

  const metricsField = requireField(obj.value, 'metrics', path);
  if (!metricsField.ok) return metricsField;
  const metrics = decodeUniqueNames(metricsField.value, true, [...path, 'metrics']);
  if (!metrics.ok) return metrics;

  const levelField = obj.value.get('subjectLevel');
  const levels: string[] = [];
  if (levelField !== undefined) {
    const lvl = decodeNonEmptyString(levelField, [...path, 'subjectLevel']);
    if (!lvl.ok) return lvl;
    levels.push(lvl.value);
  }

  return {
    ok: true,
    value: { table: table.value, metrics: metrics.value, levels, verbs: [] },
  };
};

const decodePipelineReach = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<RequestReach, CoreDecodeError> => {
  const obj = requireObj(ast, path);
  if (!obj.ok) return obj;
  const tableField = requireField(obj.value, 'tableId', path);
  if (!tableField.ok) return tableField;
  const table = decodeNonEmptyString(tableField.value, [...path, 'tableId']);
  if (!table.ok) return table;

  const metricsField = requireField(obj.value, 'metrics', path);
  if (!metricsField.ok) return metricsField;
  const metrics = decodeUniqueNames(metricsField.value, true, [...path, 'metrics']);
  if (!metrics.ok) return metrics;

  const pipelineField = requireField(obj.value, 'pipeline', path);
  if (!pipelineField.ok) return pipelineField;
  const verbs = decodePipelineVerbs(pipelineField.value, [...path, 'pipeline']);
  if (!verbs.ok) return verbs;

  return {
    ok: true,
    value: { table: table.value, metrics: metrics.value, levels: [], verbs: verbs.value },
  };
};

const OPERAND_ALLOWED = new Set(['field', 'series']);

const decodeProjectionOperand = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<ProjectionOperand, CoreDecodeError> => {
  const obj = requireObj(ast, path);
  if (!obj.ok) return obj;
  const closed = checkClosed(obj.value, OPERAND_ALLOWED, path);
  if (!closed.ok) return closed;

  const keys = [...obj.value.keys()];
  if (keys.length === 1 && keys[0] === 'field') {
    const f = decodeNonEmptyString(obj.value.get('field')!, [...path, 'field']);
    return f.ok ? { ok: true, value: { kind: 'Field', field: f.value } } : f;
  }
  if (keys.length === 1 && keys[0] === 'series') {
    const s = decodeInt(obj.value.get('series')!, [...path, 'series']);
    if (!s.ok) return s;
    if (s.value < 0 || s.value > 2147483647) {
      return {
        ok: false,
        error: makeCoreError(
          'OutOfRange',
          [...path, 'series'],
          'an integer in [0, 2147483647]',
          String(s.value),
        ),
      };
    }
    return { ok: true, value: { kind: 'Series', series: s.value } };
  }
  return {
    ok: false,
    error: makeCoreError(
      'OutOfRange',
      path,
      "exactly one of 'field' and 'series'",
      keys.length === 0 ? 'neither' : 'both',
    ),
  };
};

const PROJECTION_SUM_ALLOWED = new Set(['kind', 'node', 'of', 'source']);
const PROJECTION_DIFF_ALLOWED = new Set(['from', 'kind', 'node', 'relative', 'source', 'to']);

const decodeProjectionPayload = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<PageProjection, CoreDecodeError> => {
  const obj = requireObj(ast, path);
  if (!obj.ok) return obj;

  const kindField = requireField(obj.value, 'kind', path);
  if (!kindField.ok) return kindField;
  const kind = decodeString(kindField.value, [...path, 'kind']);
  if (!kind.ok) return kind;

  if (kind.value !== 'sum' && kind.value !== 'distinct' && kind.value !== 'difference') {
    return {
      ok: false,
      error: makeCoreError(
        'UnknownTag',
        [...path, 'kind'],
        "'sum', 'distinct' or 'difference'",
        `'${kind.value}'`,
      ),
    };
  }

  const allowed = kind.value === 'difference' ? PROJECTION_DIFF_ALLOWED : PROJECTION_SUM_ALLOWED;
  const closed = checkClosed(obj.value, allowed, path);
  if (!closed.ok) return closed;

  const sourceField = requireField(obj.value, 'source', path);
  if (!sourceField.ok) return sourceField;
  const source = decodeNonEmptyString(sourceField.value, [...path, 'source']);
  if (!source.ok) return source;

  const nodeField = requireField(obj.value, 'node', path);
  if (!nodeField.ok) return nodeField;
  const node = decodeNonEmptyString(nodeField.value, [...path, 'node']);
  if (!node.ok) return node;

  if (kind.value === 'sum' || kind.value === 'distinct') {
    const ofField = requireField(obj.value, 'of', path);
    if (!ofField.ok) return ofField;
    const op = decodeProjectionOperand(ofField.value, [...path, 'of']);
    if (!op.ok) return op;
    return {
      ok: true,
      value: {
        source: source.value,
        node: node.value,
        kind:
          kind.value === 'sum' ? { kind: 'Sum', of: op.value } : { kind: 'Distinct', of: op.value },
      },
    };
  }

  const fromField = requireField(obj.value, 'from', path);
  if (!fromField.ok) return fromField;
  const from = decodeProjectionOperand(fromField.value, [...path, 'from']);
  if (!from.ok) return from;

  const toField = requireField(obj.value, 'to', path);
  if (!toField.ok) return toField;
  const to = decodeProjectionOperand(toField.value, [...path, 'to']);
  if (!to.ok) return to;

  let relative = false;
  const relField = obj.value.get('relative');
  if (relField !== undefined) {
    if (relField.kind !== 'JBool') {
      return {
        ok: false,
        error: makeCoreError(
          'WrongKind',
          [...path, 'relative'],
          'a boolean',
          astKindName(relField),
        ),
      };
    }
    if (!relField.value) {
      return {
        ok: false,
        error: makeCoreError(
          'OutOfRange',
          [...path, 'relative'],
          'true, or the member omitted',
          'false',
        ),
      };
    }
    relative = true;
  }

  return {
    ok: true,
    value: {
      source: source.value,
      node: node.value,
      kind: { kind: 'Difference', from: from.value, to: to.value, relative },
    },
  };
};

/** Decode a projection request's payload, or `undefined` for non-projection kinds. */
export const pageRequestProjection = (
  request: PageRequest,
  path: readonly CorePathSegment[] = [],
): Result<PageProjection | undefined, CoreDecodeError> => {
  if (request.kind !== PAGE_REQUEST_KIND.Projection) {
    return { ok: true, value: undefined };
  }
  return decodeProjectionPayload(request.payload, path);
};

/** What a request reaches by its declared kind, or `undefined` for opaque/projection kinds. */
export const pageRequestReach = (
  request: PageRequest,
  path: readonly CorePathSegment[] = [],
): Result<RequestReach | undefined, CoreDecodeError> => {
  switch (request.kind) {
    case PAGE_REQUEST_KIND.Presentation:
      return decodePresentationReach(request.payload, path);
    case PAGE_REQUEST_KIND.Pipeline:
      return decodePipelineReach(request.payload, path);
    case PAGE_REQUEST_KIND.Projection: {
      const p = pageRequestProjection(request, path);
      return p.ok ? { ok: true, value: undefined } : p;
    }
    default:
      return { ok: true, value: undefined };
  }
};

/** Check a request's declared payload and projection `dependsOn` constraint. */
export const checkPageRequest = (
  request: PageRequest,
  path: readonly CorePathSegment[] = [],
): Result<undefined, CoreDecodeError> => {
  const reach = pageRequestReach(request, [...path, 'payload']);
  if (!reach.ok) return reach;
  if (request.kind === PAGE_REQUEST_KIND.Projection && request.dependsOn.length > 0) {
    return {
      ok: false,
      error: makeCoreError(
        'OutOfRange',
        [...path, 'dependsOn'],
        'no dependsOn: a projection re-resolves with its source',
        'a parameter list',
      ),
    };
  }
  return { ok: true, value: undefined };
};

// ─── Binding rule (§32.3) ────────────────────────────────────────────────────

const skippedDataMemberOf = (obj: Record<string, unknown>): string | undefined => {
  switch (obj['kind']) {
    case 'Static':
      return 'value';
    case 'Custom':
      return 'props';
    case 'Grid':
      return 'staticRows';
    case 'Call':
      return 'into';
    default:
      return undefined;
  }
};

/**
 * Every `Binding.Query` read in `tree`, as `[readerNodeId, queryName]` in
 * depth-first pre-order (`Reach.all`), deduplicated preserving first occurrence.
 */
export const pageQueryReads = <TMsg>(tree: Node<TMsg>): readonly (readonly [string, string])[] => {
  const out: (readonly [string, string])[] = [];
  const seenPairs = new Set<string>();

  const record = (nodeId: string, name: string): void => {
    const key = `${nodeId}\u0000${name}`;
    if (!seenPairs.has(key)) {
      seenPairs.add(key);
      out.push([nodeId, name] as const);
    }
  };

  const visitValue = (
    nodeId: string,
    value: unknown,
    directChildren: ReadonlySet<unknown>,
    seen: Set<unknown>,
  ): void => {
    if (value === null || typeof value !== 'object') return;
    if (directChildren.has(value) || seen.has(value)) return;
    seen.add(value);

    if (Array.isArray(value)) {
      for (const item of value) visitValue(nodeId, item, directChildren, seen);
      return;
    }

    const obj = value as Record<string, unknown>;
    const k = obj['kind'];
    if (k === 'Embedded') return;
    if (k === 'Query' && typeof obj['name'] === 'string') {
      record(nodeId, obj['name']);
    }

    const skip = skippedDataMemberOf(obj);
    for (const [memberKey, member] of Object.entries(obj)) {
      if (memberKey === skip) {
        if (k === 'Static' && Array.isArray(member)) {
          for (const item of member) {
            if (
              item !== null &&
              typeof item === 'object' &&
              !Array.isArray(item) &&
              typeof (item as Record<string, unknown>)['label'] === 'object'
            ) {
              visitValue(nodeId, (item as Record<string, unknown>)['label'], directChildren, seen);
            }
          }
        }
        continue;
      }
      visitValue(nodeId, member, directChildren, seen);
    }
  };

  const walk = (n: Node<TMsg>): void => {
    const kids = children(n, Reach.all);
    const kidSet = new Set<unknown>(kids);
    const seen = new Set<unknown>();
    visitValue(n.id, n.kind, kidSet, seen);
    if (n.accessibility !== undefined) visitValue(n.id, n.accessibility, kidSet, seen);
    if (n.style !== undefined) visitValue(n.id, n.style, kidSet, seen);
    for (const child of kids) walk(child);
  };

  walk(tree);
  return out;
};

/**
 * Every disagreement between the tree's `Query` reads and the request sidecar:
 * dangling keys in tree order, then unnamed requests in Ordinal key order.
 */
export const pageDocumentDefects = <TMsg>(
  doc: PageDocument<TMsg>,
): readonly PageDocumentDefect[] => {
  const reads = pageQueryReads(doc.tree);
  const named = new Set(reads.map(([, key]) => key));
  const out: PageDocumentDefect[] = [];

  for (const [nodeId, key] of reads) {
    if (!Object.hasOwn(doc.requests, key)) {
      out.push({ defect: 'DanglingRequestKey', nodeId, key });
    }
  }
  for (const key of sortOrdinal(Object.keys(doc.requests))) {
    if (!named.has(key)) {
      out.push({ defect: 'UnnamedRequest', key });
    }
  }
  return out;
};

/**
 * Invert each request's `dependsOn` parameter list: parameter name → sorted
 * request keys that depend on it (§32.1).
 */
export const pageDocumentParameterDependents = <TMsg>(
  doc: PageDocument<TMsg>,
): Readonly<Record<string, readonly string[]>> => {
  const map = new Map<string, Set<string>>();
  for (const key of sortOrdinal(Object.keys(doc.requests))) {
    const req = doc.requests[key]!;
    for (const param of req.dependsOn) {
      let set = map.get(param);
      if (set === undefined) {
        set = new Set<string>();
        map.set(param, set);
      }
      set.add(key);
    }
  }
  const out: Record<string, readonly string[]> = {};
  for (const param of sortOrdinal([...map.keys()])) {
    out[param] = sortOrdinal([...map.get(param)!]);
  }
  return out;
};

// ─── Projections (§32.10) ────────────────────────────────────────────────────

/** All valid `projection` requests in `doc`, sorted Ordinal by key. */
export const pageDocumentProjections = <TMsg>(
  doc: PageDocument<TMsg>,
): readonly (readonly [string, PageProjection])[] => {
  const out: (readonly [string, PageProjection])[] = [];
  for (const key of sortOrdinal(Object.keys(doc.requests))) {
    const req = doc.requests[key]!;
    const p = pageRequestProjection(req);
    if (p.ok && p.value !== undefined) {
      out.push([key, p.value] as const);
    }
  }
  return out;
};

/** Every `Chart` of a tree indexed by node id (first chart wins on duplicate id). */
export const chartsById = <TMsg>(tree: Node<TMsg>): ReadonlyMap<string, ChartSpec<TMsg>> => {
  const map = new Map<string, ChartSpec<TMsg>>();
  const walk = (n: Node<TMsg>): void => {
    if (
      n.kind.kind === 'Visualisation' &&
      n.kind.visualisation.kind === 'Chart' &&
      !map.has(n.id)
    ) {
      map.set(n.id, n.kind.visualisation.spec);
    }
    for (const child of children(n, Reach.all)) walk(child);
  };
  walk(tree);
  return map;
};

/**
 * Evaluate one projection over its source's resolved rows and column order
 * (mirrors `PageProjection.evaluate`, §32.10).
 */
export const evaluatePageProjection = <TMsg>(
  key: string,
  chart: ChartSpec<TMsg>,
  columns: readonly string[],
  rows: readonly Readonly<Record<string, unknown>>[],
  projection: PageProjection,
): Result<number | readonly Readonly<Record<string, unknown>>[], string> => {
  const resolveColumn = (operand: ProjectionOperand): Result<string, string> => {
    if (operand.kind === 'Field') return { ok: true, value: operand.field };
    const series = isChartDerivedSeries(chart)
      ? derivedChartSeries(columns, chart.xField, rows)
      : chartSeriesColumns(chart);
    const name = series[operand.series];
    if (name === undefined) {
      return {
        ok: false,
        error: `the chart draws ${String(series.length)} series, and series ${String(operand.series)} is not one`,
      };
    }
    return { ok: true, value: name };
  };

  const readNumbers = (columnName: string): Result<readonly (number | undefined)[], string> => {
    const values: (number | undefined)[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const cell = classifyCell(rows[i]![columnName]);
      if (cell.kind === 'Numeric') {
        values.push(cell.value);
      } else if (cell.kind === 'Decimal') {
        values.push(Number.parseFloat(cell.text));
      } else if (cell.kind === 'Empty') {
        values.push(undefined);
      } else {
        return {
          ok: false,
          error: `column '${columnName}' holds a value that is not a number at row ${String(i)}`,
        };
      }
    }
    return { ok: true, value: values };
  };

  switch (projection.kind.kind) {
    case 'Sum': {
      const col = resolveColumn(projection.kind.of);
      if (!col.ok) return col;
      const nums = readNumbers(col.value);
      if (!nums.ok) return nums;
      let total = 0;
      for (const v of nums.value) {
        if (v !== undefined) total += v;
      }
      return { ok: true, value: total };
    }
    case 'Distinct': {
      const col = resolveColumn(projection.kind.of);
      if (!col.ok) return col;
      const colName = col.value;
      const seen = new Set<string>();
      const out: Readonly<Record<string, unknown>>[] = [];
      for (const row of rows) {
        const raw = row[colName];
        const cell = classifyCell(raw);
        if (cell.kind === 'Empty') continue;
        const id = cellIdentityKey(cell);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ [colName]: raw });
      }
      return { ok: true, value: out };
    }
    case 'Difference': {
      const fromCol = resolveColumn(projection.kind.from);
      if (!fromCol.ok) return fromCol;
      const toCol = resolveColumn(projection.kind.to);
      if (!toCol.ok) return toCol;
      const befores = readNumbers(fromCol.value);
      if (!befores.ok) return befores;
      const afters = readNumbers(toCol.value);
      if (!afters.ok) return afters;

      const out: Readonly<Record<string, unknown>>[] = [];
      for (let i = 0; i < rows.length; i += 1) {
        const before = befores.value[i];
        const after = afters.value[i];
        if (before === undefined || after === undefined) continue;
        const row = rows[i]!;
        const next: Record<string, unknown> = {
          [fromCol.value]: before,
          [toCol.value]: after,
        };
        if (Object.hasOwn(row, chart.xField) && row[chart.xField] !== undefined) {
          next[chart.xField] = row[chart.xField];
        }
        if (!projection.kind.relative) {
          next[key] = after - before;
        } else if (before !== 0) {
          next[key] = (after - before) / before;
        }
        out.push(next);
      }
      return { ok: true, value: out };
    }
  }
};

export type RowsReader = (raw: unknown) => Result<
  {
    readonly rows: readonly Readonly<Record<string, unknown>>[];
    readonly columns: readonly string[];
  },
  string
>;

/** Default row reader for plain row-object arrays or `{ rows, columns }` records. */
export const defaultRowsReader: RowsReader = (raw) => {
  if (Array.isArray(raw)) {
    const rows: Readonly<Record<string, unknown>>[] = [];
    for (const item of raw) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) {
        return { ok: false, error: 'expected an array of row objects' };
      }
      rows.push(item as Readonly<Record<string, unknown>>);
    }
    return { ok: true, value: { rows, columns: [] } };
  }
  if (
    raw !== null &&
    typeof raw === 'object' &&
    Array.isArray((raw as Record<string, unknown>)['rows'])
  ) {
    const rec = raw as Record<string, unknown>;
    const rawRows = rec['rows'] as readonly unknown[];
    const rows: Readonly<Record<string, unknown>>[] = [];
    for (const item of rawRows) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) {
        return { ok: false, error: 'expected rows to be an array of row objects' };
      }
      rows.push(item as Readonly<Record<string, unknown>>);
    }
    const rawCols = rec['columns'];
    const columns = Array.isArray(rawCols)
      ? rawCols.filter((c): c is string => typeof c === 'string')
      : [];
    return { ok: true, value: { rows, columns } };
  }
  return { ok: false, error: 'value is not a row collection' };
};

/**
 * Compute every projection whose source `results` holds (mirrors
 * `PageDocument.project`, §32.10).
 */
export const projectPageDocument = <TMsg>(
  doc: PageDocument<TMsg>,
  results: Readonly<Record<string, unknown>>,
  rowsOf: RowsReader = defaultRowsReader,
): readonly SourceOutcome[] => {
  const charts = chartsById(doc.tree);
  const outcomes: SourceOutcome[] = [];

  for (const [key, proj] of pageDocumentProjections(doc)) {
    if (!Object.hasOwn(results, proj.source)) continue;
    const raw = results[proj.source];
    if (isSourceRefusal(raw)) {
      outcomes.push({
        ok: false,
        refusal: sourceRefusal(key, `its source '${proj.source}' was refused: ${raw.reason}`),
      });
      continue;
    }
    const chart = charts.get(proj.node);
    if (chart === undefined) {
      outcomes.push({
        ok: false,
        refusal: sourceRefusal(key, `no chart '${proj.node}' draws its source '${proj.source}'`),
      });
      continue;
    }
    const parsedRows = rowsOf(raw);
    if (!parsedRows.ok) {
      outcomes.push({
        ok: false,
        refusal: sourceRefusal(
          key,
          `its source '${proj.source}' does not read as rows: ${parsedRows.error}`,
        ),
      });
      continue;
    }
    const evaluated = evaluatePageProjection(
      key,
      chart,
      parsedRows.value.columns,
      parsedRows.value.rows,
      proj,
    );
    if (evaluated.ok) {
      outcomes.push({ ok: true, key, value: evaluated.value });
    } else {
      outcomes.push({ ok: false, refusal: sourceRefusal(key, evaluated.error) });
    }
  }

  return outcomes;
};

// ─── Page rules (FUARAN166, FUARAN167) & Projection rules (FUARAN181–183) ────

const bindingFoundLabel = <T>(b: Binding<T>): string => {
  switch (b.kind) {
    case 'Static':
      return 'an empty Static binding';
    case 'Query':
      return `a Query on '${b.name}', which names no request in the sidecar`;
    default:
      return b.kind;
  }
};

const pageSlotDefects = <TMsg>(
  requestKeys: ReadonlySet<string>,
  n: Node<TMsg>,
): readonly PageRuleDefect[] => {
  const nodeKind = nodeKindWireName(n.kind);
  const out: PageRuleDefect[] = [];

  const judge = <T>(slot: string, b: Binding<T>): void => {
    if (b.kind === 'Query' && requestKeys.has(b.name)) return;
    if (b.kind === 'Static' && b.value !== undefined && b.value !== null) {
      out.push({
        code: 'FUARAN167',
        rule: 'PageInlineRows',
        nodeId: n.id,
        nodeKind,
        slot,
        message: `${nodeKind} '${n.id}' carries inline data at '${slot}' inside a page document (FUARAN167)`,
      });
      return;
    }
    const found = bindingFoundLabel(b);
    out.push({
      code: 'FUARAN166',
      rule: 'PageSourceNotRequest',
      nodeId: n.id,
      nodeKind,
      slot,
      found,
      message: `${nodeKind} '${n.id}' slot '${slot}' is ${found}, not a Query naming a request in the sidecar (FUARAN166)`,
    });
  };

  if (n.kind.kind === 'Visualisation') {
    if (n.kind.visualisation.kind === 'Chart') {
      judge('source', n.kind.visualisation.spec.source);
    } else if (n.kind.visualisation.kind === 'Grid') {
      const spec = n.kind.visualisation.spec;
      if (spec.staticRows !== undefined) {
        out.push({
          code: 'FUARAN167',
          rule: 'PageInlineRows',
          nodeId: n.id,
          nodeKind,
          slot: 'staticRows',
          message: `DataGrid '${n.id}' carries inline staticRows inside a page document (FUARAN167)`,
        });
      } else {
        judge('source', spec.source);
      }
      if (spec.rowTotal !== undefined) {
        judge('rowTotal', spec.rowTotal);
      }
    }
  } else if (n.kind.kind === 'Display') {
    if (n.kind.display.kind === 'Sparkline') {
      judge('source', n.kind.display.spec.source);
    } else if (n.kind.display.kind === 'Metric') {
      const spec = n.kind.display.spec;
      judge('value', spec.value);
      if (spec.trend !== undefined) judge('trend', spec.trend);
      for (let i = 0; i < spec.comparisons.length; i += 1) {
        judge(`comparisons[${String(i)}].value`, spec.comparisons[i]!.value);
      }
    }
  }

  return out;
};

/**
 * The two page-document rules (FUARAN166, FUARAN167), over every node in
 * depth-first pre-order (`Reach.all`), matching `PreEmitValidate.pageRuleDefects`.
 */
export const pageRuleDefects = <TMsg>(
  requestKeys: ReadonlySet<string>,
  tree: Node<TMsg>,
): readonly PageRuleDefect[] => {
  const out: PageRuleDefect[] = [];
  const walk = (n: Node<TMsg>): void => {
    out.push(...pageSlotDefects(requestKeys, n));
    for (const child of children(n, Reach.all)) walk(child);
  };
  walk(tree);
  return out;
};

/**
 * The projection rules (FUARAN181–183), in Ordinal projection key order,
 * matching `PreEmitValidate.projectionDefects`.
 */
export const projectionRuleDefects = <TMsg>(
  nonProjectionRequestKeys: ReadonlySet<string>,
  projections: readonly (readonly [string, PageProjection])[],
  tree: Node<TMsg>,
): readonly PageRuleDefect[] => {
  const charts = chartsById(tree);
  const out: PageRuleDefect[] = [];

  const kindLabel = (k: ProjectionKind): string => {
    switch (k.kind) {
      case 'Sum':
        return 'sum';
      case 'Distinct':
        return 'distinct';
      case 'Difference':
        return 'difference';
    }
  };

  const sorted = [...projections].sort(([a], [b]) => compareOrdinal(a, b));
  for (const [key, p] of sorted) {
    const chart = charts.get(p.node);
    const bound =
      chart !== undefined &&
      chart.source.kind === 'Query' &&
      chart.source.name === p.source &&
      nonProjectionRequestKeys.has(p.source)
        ? chart
        : undefined;

    if (bound === undefined) {
      out.push({
        code: 'FUARAN181',
        rule: 'ProjectionSourceUnbound',
        key,
        nodeId: p.node,
        source: p.source,
        message: `projection '${key}' names chart '${p.node}' and source '${p.source}', which that chart does not draw as a non-projection request (FUARAN181)`,
      });
      continue;
    }

    const series = chartSeriesColumns(bound);
    const judge = (numeric: boolean, operand: ProjectionOperand): void => {
      if (operand.kind === 'Field') {
        if (operand.field === bound.xField && !series.includes(operand.field)) {
          if (numeric) {
            out.push({
              code: 'FUARAN183',
              rule: 'ProjectionFieldNotNumeric',
              key,
              nodeId: p.node,
              field: operand.field,
              projectionKind: kindLabel(p.kind),
              message: `projection '${key}' (${kindLabel(p.kind)}) reads chart '${p.node}' axis xField '${operand.field}' as a number (FUARAN183)`,
            });
          }
          return;
        }
        if (!series.includes(operand.field)) {
          out.push({
            code: 'FUARAN182',
            rule: 'ProjectionFieldUndeclared',
            key,
            nodeId: p.node,
            field: operand.field,
            message: `projection '${key}' names field '${operand.field}', which chart '${p.node}' does not declare (FUARAN182)`,
          });
        }
        return;
      }
      if (series.length > 0 && operand.series >= series.length) {
        const field = `series[${String(operand.series)}]`;
        out.push({
          code: 'FUARAN182',
          rule: 'ProjectionFieldUndeclared',
          key,
          nodeId: p.node,
          field,
          message: `projection '${key}' names '${field}', past the ${String(series.length)} series chart '${p.node}' declares (FUARAN182)`,
        });
      }
    };

    switch (p.kind.kind) {
      case 'Sum':
        judge(true, p.kind.of);
        break;
      case 'Distinct':
        judge(false, p.kind.of);
        break;
      case 'Difference':
        judge(true, p.kind.from);
        judge(true, p.kind.to);
        break;
    }
  }

  return out;
};

/**
 * Page rules (FUARAN166, FUARAN167) followed by projection rules (FUARAN181–183),
 * matching `PageDocument.ruleDefects`.
 */
export const pageDocumentRuleDefects = <TMsg>(
  doc: PageDocument<TMsg>,
): readonly PageRuleDefect[] => {
  const allKeys = new Set(Object.keys(doc.requests));
  const nonProjectionKeys = new Set(
    Object.keys(doc.requests).filter((k) => doc.requests[k]!.kind !== PAGE_REQUEST_KIND.Projection),
  );
  return [
    ...pageRuleDefects(allKeys, doc.tree),
    ...projectionRuleDefects(nonProjectionKeys, pageDocumentProjections(doc), doc.tree),
  ];
};

// ─── Wire encoding (§32.1) ───────────────────────────────────────────────────

const encodeStringArray = (items: readonly string[]): string =>
  `[${items.map((s) => str(s)).join(',')}]`;

export const encodeJsonObject = (entries: readonly (readonly [string, string])[]): string => {
  const sorted = [...entries].sort(([a], [b]) => compareOrdinal(a, b));
  return `{${sorted.map(([k, v]) => `${str(k)}:${v}`).join(',')}}`;
};

/** Encode one request in canonical CrossHost JSON (`requests.<key>`). */
export const encodePageRequest = (request: PageRequest): string => {
  const fields: (readonly [string, string])[] = [
    ['kind', str(request.kind)],
    ['payload', renderAstCanonical(request.payload)],
  ];
  const deps = distinctSortedOrdinal(request.dependsOn);
  if (deps.length > 0) {
    fields.push(['dependsOn', encodeStringArray(deps)]);
  }
  return encodeJsonObject(fields);
};

/** Encode the `requests` sidecar object in canonical CrossHost JSON. */
export const encodePageRequests = (requests: Readonly<Record<string, PageRequest>>): string =>
  encodeJsonObject(
    Object.keys(requests).map((key) => [key, encodePageRequest(requests[key]!)] as const),
  );

const encodeProvenance = (p: PageProvenance): string => {
  const fields: (readonly [string, string])[] = [
    ['at', str(p.at)],
    ['author', str(p.author)],
  ];
  if (p.seededFrom !== undefined) {
    fields.push(['seededFrom', str(p.seededFrom)]);
  }
  const headKeys = Object.keys(p.opsHeads);
  if (headKeys.length > 0) {
    fields.push([
      'opsHeads',
      encodeJsonObject(headKeys.map((k) => [k, str(p.opsHeads[k]!)] as const)),
    ]);
  }
  return encodeJsonObject(fields);
};

/** Canonical CrossHost wire encoding of a `PageDocument` (§32.1). */
export const encodePageDocument = <TMsg>(doc: PageDocument<TMsg>): string =>
  encodeJsonObject([
    ['kind', str(PAGE_DOCUMENT_KIND)],
    ['provenance', encodeProvenance(doc.provenance)],
    ['requests', encodePageRequests(doc.requests)],
    ['tree', encodeNode(doc.tree)],
    ['version', String(PAGE_DOCUMENT_VERSION)],
  ]);

/** Content address of `doc.tree`: `sha256:` + 64 lowercase hex digits. */
export const pageDocumentTreeHash = <TMsg>(doc: PageDocument<TMsg>): string =>
  CONTENT_ADDRESS_PREFIX + sha256Hex(encodeNode(doc.tree));

/** Content address of `doc.requests`: `sha256:` + 64 lowercase hex digits. */
export const pageDocumentRequestsHash = <TMsg>(doc: PageDocument<TMsg>): string =>
  CONTENT_ADDRESS_PREFIX + sha256Hex(encodePageRequests(doc.requests));

// ─── Wire decoding (§32.1–32.3) ──────────────────────────────────────────────

const isDigits = (s: string, start: number, count: number): boolean => {
  for (let i = start; i < start + count; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
};

const twoDigits = (s: string, start: number): number =>
  (s.charCodeAt(start) - 48) * 10 + (s.charCodeAt(start + 1) - 48);

const decodeUtcInstant = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<string, CoreDecodeError> => {
  const s = decodeString(ast, path);
  if (!s.ok) return s;
  const v = s.value;
  const shaped =
    v.length === 20 &&
    isDigits(v, 0, 4) &&
    v[4] === '-' &&
    isDigits(v, 5, 2) &&
    v[7] === '-' &&
    isDigits(v, 8, 2) &&
    v[10] === 'T' &&
    isDigits(v, 11, 2) &&
    v[13] === ':' &&
    isDigits(v, 14, 2) &&
    v[16] === ':' &&
    isDigits(v, 17, 2) &&
    v[19] === 'Z';

  if (
    shaped &&
    twoDigits(v, 5) >= 1 &&
    twoDigits(v, 5) <= 12 &&
    twoDigits(v, 8) >= 1 &&
    twoDigits(v, 8) <= 31 &&
    twoDigits(v, 11) < 24 &&
    twoDigits(v, 14) < 60 &&
    twoDigits(v, 17) < 60
  ) {
    return s;
  }
  return {
    ok: false,
    error: makeCoreError('OutOfRange', path, 'a UTC instant YYYY-MM-DDTHH:MM:SSZ', `'${v}'`),
  };
};

const decodeStringMap = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<Readonly<Record<string, string>>, CoreDecodeError> => {
  const obj = requireObj(ast, path);
  if (!obj.ok) return obj;
  const out: Record<string, string> = {};
  for (const [k, v] of obj.value.entries()) {
    const val = decodeNonEmptyString(v, [...path, k]);
    if (!val.ok) return val;
    out[k] = val.value;
  }
  return { ok: true, value: out };
};

const PROVENANCE_ALLOWED = new Set(['at', 'author', 'opsHeads', 'seededFrom']);

const decodeProvenance = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<PageProvenance, CoreDecodeError> => {
  const obj = requireObj(ast, path);
  if (!obj.ok) return obj;
  const closed = checkClosed(obj.value, PROVENANCE_ALLOWED, path);
  if (!closed.ok) return closed;

  const authorField = requireField(obj.value, 'author', path);
  if (!authorField.ok) return authorField;
  const author = decodeNonEmptyString(authorField.value, [...path, 'author']);
  if (!author.ok) return author;

  const atField = requireField(obj.value, 'at', path);
  if (!atField.ok) return atField;
  const at = decodeUtcInstant(atField.value, [...path, 'at']);
  if (!at.ok) return at;

  let seededFrom: string | undefined;
  const seededField = obj.value.get('seededFrom');
  if (seededField !== undefined) {
    const sf = decodeNonEmptyString(seededField, [...path, 'seededFrom']);
    if (!sf.ok) return sf;
    seededFrom = sf.value;
  }

  let opsHeads: Readonly<Record<string, string>> = {};
  const headsField = obj.value.get('opsHeads');
  if (headsField !== undefined) {
    const hm = decodeStringMap(headsField, [...path, 'opsHeads']);
    if (!hm.ok) return hm;
    opsHeads = hm.value;
  }

  return {
    ok: true,
    value:
      seededFrom === undefined
        ? { author: author.value, at: at.value, opsHeads }
        : { author: author.value, at: at.value, seededFrom, opsHeads },
  };
};

const REQUEST_ALLOWED = new Set(['dependsOn', 'kind', 'payload']);

export const decodePageRequestAst = (
  ast: JsonAst,
  path: readonly CorePathSegment[] = [],
): Result<PageRequest, CoreDecodeError> => {
  const obj = requireObj(ast, path);
  if (!obj.ok) return obj;
  const closed = checkClosed(obj.value, REQUEST_ALLOWED, path);
  if (!closed.ok) return closed;

  const kindField = requireField(obj.value, 'kind', path);
  if (!kindField.ok) return kindField;
  const kind = decodeNonEmptyString(kindField.value, [...path, 'kind']);
  if (!kind.ok) return kind;

  const payloadField = requireField(obj.value, 'payload', path);
  if (!payloadField.ok) return payloadField;

  let dependsOn: readonly string[] = [];
  const depsField = obj.value.get('dependsOn');
  if (depsField !== undefined) {
    const deps = decodeUniqueNames(depsField, false, [...path, 'dependsOn']);
    if (!deps.ok) return deps;
    dependsOn = sortOrdinal(deps.value);
  }

  const req: PageRequest = {
    kind: kind.value,
    payload: payloadField.value,
    dependsOn,
  };
  const checked = checkPageRequest(req, path);
  if (!checked.ok) return checked;
  return { ok: true, value: req };
};

const decodeRequests = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<Readonly<Record<string, PageRequest>>, CoreDecodeError> => {
  const obj = requireObj(ast, path);
  if (!obj.ok) return obj;
  const out: Record<string, PageRequest> = {};
  for (const [k, v] of obj.value.entries()) {
    if (k === '') {
      return {
        ok: false,
        error: makeCoreError('OutOfRange', [...path, k], 'a non-empty request key', '""'),
      };
    }
    const req = decodePageRequestAst(v, [...path, k]);
    if (!req.ok) return req;
    out[k] = req.value;
  }
  return { ok: true, value: out };
};

const ROOT_ALLOWED = new Set(['kind', 'provenance', 'requests', 'tree', 'version']);

const decodeDocumentAst = (ast: JsonAst): Result<PageDocument<unknown>, CoreDecodeError> => {
  const obj = requireObj(ast, []);
  if (!obj.ok) return obj;

  // `kind` and `version` are checked FIRST (§32.1).
  const kindField = requireField(obj.value, 'kind', []);
  if (!kindField.ok) return kindField;
  const kind = decodeString(kindField.value, ['kind']);
  if (!kind.ok) return kind;
  if (kind.value !== PAGE_DOCUMENT_KIND) {
    return {
      ok: false,
      error: makeCoreError('UnknownTag', ['kind'], `'${PAGE_DOCUMENT_KIND}'`, `'${kind.value}'`),
    };
  }

  const versionField = requireField(obj.value, 'version', []);
  if (!versionField.ok) return versionField;
  const version = decodeInt(versionField.value, ['version']);
  if (!version.ok) return version;
  if (version.value !== PAGE_DOCUMENT_VERSION) {
    return {
      ok: false,
      error: makeCoreError(
        'OutOfRange',
        ['version'],
        String(PAGE_DOCUMENT_VERSION),
        String(version.value),
      ),
    };
  }

  const closed = checkClosed(obj.value, ROOT_ALLOWED, []);
  if (!closed.ok) return closed;

  const treeField = requireField(obj.value, 'tree', []);
  if (!treeField.ok) return treeField;
  const treeDecoded = decodeNode(renderAstCanonical(treeField.value));
  if (!treeDecoded.ok) {
    return { ok: false, error: ofUiDecodeError(['tree'], treeDecoded.error) };
  }

  const requestsField = requireField(obj.value, 'requests', []);
  if (!requestsField.ok) return requestsField;
  const requests = decodeRequests(requestsField.value, ['requests']);
  if (!requests.ok) return requests;

  const provenanceField = requireField(obj.value, 'provenance', []);
  if (!provenanceField.ok) return provenanceField;
  const provenance = decodeProvenance(provenanceField.value, ['provenance']);
  if (!provenance.ok) return provenance;

  return {
    ok: true,
    value: {
      tree: treeDecoded.value,
      requests: requests.value,
      provenance: provenance.value,
    },
  };
};

/**
 * Validate a constructed `PageDocument` against the codec's declared-request
 * checks and the binding rule (mirrors `PageDocument.validate`).
 */
export const validatePageDocumentShape = <TMsg>(
  doc: PageDocument<TMsg>,
): Result<undefined, PageRefusal> => {
  for (const key of sortOrdinal(Object.keys(doc.requests))) {
    const checked = checkPageRequest(doc.requests[key]!, ['requests', key]);
    if (!checked.ok) {
      return { ok: false, error: { refusal: 'Malformed', error: checked.error } };
    }
  }
  const defects = pageDocumentDefects(doc);
  if (defects.length > 0) {
    return { ok: false, error: { refusal: 'Unbound', defects } };
  }
  return { ok: true, value: undefined };
};

/**
 * Decode a `PageDocument` from JSON: strict shape + declared request kinds +
 * two-way binding rule (`DanglingRequestKey`, `UnnamedRequest`).
 */
export const decodePageDocument = (json: string): Result<PageDocument<unknown>, PageRefusal> => {
  const parsed = parse(json);
  if (!parsed.ok) {
    return {
      ok: false,
      error: {
        refusal: 'Malformed',
        error: makeCoreError('InvalidJson', [], 'valid JSON', parsed.error.message),
      },
    };
  }
  const doc = decodeDocumentAst(parsed.value);
  if (!doc.ok) {
    return { ok: false, error: { refusal: 'Malformed', error: doc.error } };
  }
  const defects = pageDocumentDefects(doc.value);
  if (defects.length > 0) {
    return { ok: false, error: { refusal: 'Unbound', defects } };
  }
  return doc;
};

// ─── Page-aware op application (§32.9) ───────────────────────────────────────

const breachOfPageDefect = (d: PageRuleDefect): PageRuleBreach | undefined => {
  if (d.code === 'FUARAN166' || d.code === 'FUARAN167') {
    return {
      code: d.rule,
      nodeId: d.nodeId,
      kind: d.nodeKind,
      slot: d.slot,
      message: d.message,
    };
  }
  return undefined;
};

const breachOfUnbound = (d: PageDocumentDefect): PageRuleBreach => {
  if (d.defect === 'DanglingRequestKey') {
    return {
      code: 'DanglingRequestKey',
      nodeId: d.nodeId,
      key: d.key,
      message: `node '${d.nodeId}' reads the Query '${d.key}', and the page's sidecar holds no such request`,
    };
  }
  return {
    code: 'UnnamedRequest',
    key: d.key,
    message: `the page's sidecar holds the request '${d.key}', and no Query in the tree names it`,
  };
};

/**
 * Every breach of the page rules (FUARAN166/167, walk order) and the binding
 * rule (`DanglingRequestKey`, `UnnamedRequest`) — empty for a clean page.
 */
export const pageApplyBreaches = <TMsg>(doc: PageDocument<TMsg>): readonly PageRuleBreach[] => {
  const keys = new Set(Object.keys(doc.requests));
  const out: PageRuleBreach[] = [];
  for (const d of pageRuleDefects(keys, doc.tree)) {
    const b = breachOfPageDefect(d);
    if (b !== undefined) out.push(b);
  }
  for (const d of pageDocumentDefects(doc)) {
    out.push(breachOfUnbound(d));
  }
  return out;
};

/**
 * Apply `ops` in order to a stored page document, holding every step to the
 * page rules and binding rule (§32.9). Refuses on the first breach and leaves
 * `doc` unchanged.
 */
export const applyOpsToPageDocument = <TMsg>(
  ops: readonly TreeOp<TMsg>[],
  doc: PageDocument<TMsg>,
): Result<PageDocument<TMsg>, PageApplyRefusal> => {
  const initial = pageApplyBreaches(doc);
  if (initial.length > 0) {
    return { ok: false, error: { refusal: 'PageInvalid', breaches: initial } };
  }

  let current = doc;
  for (let index = 0; index < ops.length; index += 1) {
    const applied = apply(current.tree, ops[index]!);
    if (!applied.ok) {
      return { ok: false, error: { refusal: 'OpRefused', index, error: applied.error } };
    }
    const next: PageDocument<TMsg> = { ...current, tree: applied.value.newTree };
    const breaches = pageApplyBreaches(next);
    if (breaches.length > 0) {
      return { ok: false, error: { refusal: 'RulesBroken', index, breaches } };
    }
    current = next;
  }

  return { ok: true, value: current };
};
