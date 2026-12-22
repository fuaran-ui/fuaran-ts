// ============================================================================
//  @fuaran-ui/ops — the demanded projection of a page & the signed read-set
//  (Phase 2553, WIRE_FORMAT §32.4–32.5).
//
//  TypeScript twin of `Fuaran.UI.DemandedPage` and `Fuaran.UI.SignedPage`.
//
//  `demandedPageOfDocument` is a pure, total function of a valid `PageDocument`
//  so any verifier recomputes it from the page alone. `verifySignedPage`
//  recomputes before checking the signature and names every refusal distinctly:
//  NoKey, ForeignKey, InvalidDocument, PageRulesBroken, Drift, BadSignature.
// ============================================================================

import type { Node, Result } from '@fuaran-ui/schema';
import { isContentAddress, type AttestationSink, type ClaimVerifier } from '@fuaran-ui/core-twins';

import { children, Reach } from './children.js';
import { encodeNode, str } from './encode.js';
import { parse, type JsonAst } from './parse.js';
import {
  astKindName,
  checkClosed,
  compareOrdinal,
  decodeNonEmptyString,
  decodeUniqueNames,
  encodeJsonObject,
  makeCoreError,
  nodeKindWireName,
  pageDocumentRequestsHash,
  pageDocumentRuleDefects,
  pageDocumentTreeHash,
  pageRequestReach,
  requireField,
  validatePageDocumentShape,
  type CoreDecodeError,
  type CorePathSegment,
  type PageDocument,
  type PageRefusal,
  type PageRuleDefect,
  type RequestReach,
} from './pageDocument.js';

// ─── Constants ───────────────────────────────────────────────────────────────

export const DEMANDED_PAGE_KIND = 'demandedPage';
export const DEMANDED_PAGE_VERSION = 1;

export const SIGNED_PAGE_KIND = 'signedPage';
export const SIGNED_PAGE_VERSION = 1;

// ─── Types ───────────────────────────────────────────────────────────────────

export interface DemandedRead {
  readonly table: string;
  readonly metrics: readonly string[];
  readonly levels: readonly string[];
}

export interface DemandedPage {
  readonly reads: readonly DemandedRead[];
  readonly verbs: readonly string[];
  readonly kinds: readonly string[];
  readonly capabilities: readonly string[];
  readonly endpoints: readonly string[];
  readonly requestKinds: readonly string[];
}

export interface SignedPage {
  readonly treeHash: string;
  readonly requestsHash: string;
  readonly demanded: string;
  readonly keyId: string;
  readonly signature: string;
}

export type PageSignRefusal =
  | { readonly refusal: 'InvalidDocument'; readonly reason: PageRefusal }
  | { readonly refusal: 'PageRulesBroken'; readonly defects: readonly PageRuleDefect[] }
  | { readonly refusal: 'SinkDeclined' }
  | { readonly refusal: 'SinkAnsweredForAnotherHead' };

export interface PageDrift {
  readonly excess: DemandedPage;
  readonly shortfall: DemandedPage;
  readonly unreadable?: CoreDecodeError;
}

export type PageVerifyRefusal =
  | { readonly refusal: 'NoKey' }
  | { readonly refusal: 'ForeignKey'; readonly signedBy: string; readonly offered: string }
  | { readonly refusal: 'InvalidDocument'; readonly reason: PageRefusal }
  | { readonly refusal: 'PageRulesBroken'; readonly defects: readonly PageRuleDefect[] }
  | { readonly refusal: 'Drift'; readonly drift: PageDrift }
  | {
      readonly refusal: 'BadSignature';
      readonly carriedTreeHash: string;
      readonly recomputedTreeHash: string;
      readonly carriedRequestsHash: string;
      readonly recomputedRequestsHash: string;
    };

export interface VerifiedPage {
  readonly treeHash: string;
  readonly requestsHash: string;
  readonly demanded: DemandedPage;
  readonly keyId: string;
}

// ─── Normalisation & equality ────────────────────────────────────────────────

export const EMPTY_DEMANDED_PAGE: DemandedPage = {
  reads: [],
  verbs: [],
  kinds: [],
  capabilities: [],
  endpoints: [],
  requestKinds: [],
};

const normStrings = (xs: readonly string[]): readonly string[] =>
  [...new Set(xs)].sort(compareOrdinal);

const normReads = (reads: readonly DemandedRead[]): readonly DemandedRead[] => {
  const byTable = new Map<string, { metrics: string[]; levels: string[] }>();
  for (const r of reads) {
    let entry = byTable.get(r.table);
    if (entry === undefined) {
      entry = { metrics: [], levels: [] };
      byTable.set(r.table, entry);
    }
    entry.metrics.push(...r.metrics);
    entry.levels.push(...r.levels);
  }
  return [...byTable.keys()].sort(compareOrdinal).map((table) => {
    const entry = byTable.get(table)!;
    return {
      table,
      metrics: normStrings(entry.metrics),
      levels: normStrings(entry.levels),
    };
  });
};

export const normaliseDemandedPage = (d: DemandedPage): DemandedPage => ({
  reads: normReads(d.reads),
  verbs: normStrings(d.verbs),
  kinds: normStrings(d.kinds),
  capabilities: normStrings(d.capabilities),
  endpoints: normStrings(d.endpoints),
  requestKinds: normStrings(d.requestKinds),
});

const stringListsEqual = (a: readonly string[], b: readonly string[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
};

export const demandedPagesEqual = (a: DemandedPage, b: DemandedPage): boolean => {
  const na = normaliseDemandedPage(a);
  const nb = normaliseDemandedPage(b);
  if (na.reads.length !== nb.reads.length) return false;
  for (let i = 0; i < na.reads.length; i += 1) {
    const ra = na.reads[i]!;
    const rb = nb.reads[i]!;
    if (
      ra.table !== rb.table ||
      !stringListsEqual(ra.metrics, rb.metrics) ||
      !stringListsEqual(ra.levels, rb.levels)
    ) {
      return false;
    }
  }
  return (
    stringListsEqual(na.verbs, nb.verbs) &&
    stringListsEqual(na.kinds, nb.kinds) &&
    stringListsEqual(na.capabilities, nb.capabilities) &&
    stringListsEqual(na.endpoints, nb.endpoints) &&
    stringListsEqual(na.requestKinds, nb.requestKinds)
  );
};

// ─── Derivation (§32.4) ──────────────────────────────────────────────────────

const collectKinds = <TMsg>(acc: string[], node: Node<TMsg>): void => {
  acc.push(nodeKindWireName(node.kind));
  for (const child of children(node, Reach.all)) {
    collectKinds(acc, child);
  }
};

/**
 * Walk the canonical encoded tree AST for `Mount.capabilities`,
 * `Invoke.capabilityId`, and `Call.endpoint` — mirrors `DemandedPage.reachOf`.
 */
const reachOfTreeAst = (
  ast: JsonAst,
): { readonly capabilities: readonly string[]; readonly endpoints: readonly string[] } => {
  const capabilities: string[] = [];
  const endpoints: string[] = [];

  const walk = (v: JsonAst): void => {
    if (v.kind === 'JObject') {
      const tag = v.fields.get('$type');
      if (tag?.kind === 'JString') {
        if (tag.value === 'Mount') {
          const caps = v.fields.get('capabilities');
          if (caps?.kind === 'JArray') {
            for (const item of caps.items) {
              if (item.kind === 'JString') capabilities.push(item.value);
            }
          }
        } else if (tag.value === 'Invoke') {
          const id = v.fields.get('capabilityId');
          if (id?.kind === 'JString') capabilities.push(id.value);
        } else if (tag.value === 'Call') {
          const ep = v.fields.get('endpoint');
          if (ep?.kind === 'JString') endpoints.push(ep.value);
        }
      }
      for (const child of v.fields.values()) walk(child);
    } else if (v.kind === 'JArray') {
      for (const item of v.items) walk(item);
    }
  };

  walk(ast);
  return { capabilities, endpoints };
};

/**
 * Derive the demanded document of a valid `PageDocument` (§32.4). Pure and
 * total over every valid document so verifiers recompute it from the page alone.
 */
export const demandedPageOfDocument = <TMsg>(
  doc: PageDocument<TMsg>,
): Result<DemandedPage, PageRefusal> => {
  const valid = validatePageDocumentShape(doc);
  if (!valid.ok) return valid;

  const reaches: RequestReach[] = [];
  const requestKinds: string[] = [];
  for (const key of Object.keys(doc.requests).sort(compareOrdinal)) {
    const req = doc.requests[key]!;
    requestKinds.push(req.kind);
    const reach = pageRequestReach(req);
    if (reach.ok && reach.value !== undefined) {
      reaches.push(reach.value);
    }
  }

  const kinds: string[] = [];
  collectKinds(kinds, doc.tree);

  const treeAst = parse(encodeNode(doc.tree));
  const { capabilities, endpoints } = treeAst.ok
    ? reachOfTreeAst(treeAst.value)
    : { capabilities: [], endpoints: [] };

  return {
    ok: true,
    value: normaliseDemandedPage({
      reads: reaches.map((r) => ({ table: r.table, metrics: r.metrics, levels: r.levels })),
      verbs: reaches.flatMap((r) => r.verbs),
      kinds,
      capabilities,
      endpoints,
      requestKinds,
    }),
  };
};

// ─── Wire codec for DemandedPage ─────────────────────────────────────────────

const encodeStrArray = (xs: readonly string[]): string => `[${xs.map((s) => str(s)).join(',')}]`;

/** Canonical CrossHost bytes of a `DemandedPage` (§32.4). */
export const encodeDemandedPage = (d: DemandedPage): string => {
  const n = normaliseDemandedPage(d);
  const reads = `[${n.reads
    .map((r) =>
      encodeJsonObject([
        ['levels', encodeStrArray(r.levels)],
        ['metrics', encodeStrArray(r.metrics)],
        ['table', str(r.table)],
      ]),
    )
    .join(',')}]`;

  return encodeJsonObject([
    ['capabilities', encodeStrArray(n.capabilities)],
    ['endpoints', encodeStrArray(n.endpoints)],
    ['kind', str(DEMANDED_PAGE_KIND)],
    ['kinds', encodeStrArray(n.kinds)],
    ['reads', reads],
    ['requestKinds', encodeStrArray(n.requestKinds)],
    ['verbs', encodeStrArray(n.verbs)],
    ['version', String(DEMANDED_PAGE_VERSION)],
  ]);
};

const DEMANDED_READ_ALLOWED = new Set(['levels', 'metrics', 'table']);
const DEMANDED_DOC_ALLOWED = new Set([
  'capabilities',
  'endpoints',
  'kind',
  'kinds',
  'reads',
  'requestKinds',
  'verbs',
  'version',
]);

const decodeDemandedRead = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<DemandedRead, CoreDecodeError> => {
  if (ast.kind !== 'JObject') {
    return { ok: false, error: makeCoreError('WrongKind', path, 'an object', astKindName(ast)) };
  }
  const closed = checkClosed(ast.fields, DEMANDED_READ_ALLOWED, path);
  if (!closed.ok) return closed;

  const tableField = requireField(ast.fields, 'table', path);
  if (!tableField.ok) return tableField;
  const table = decodeNonEmptyString(tableField.value, [...path, 'table']);
  if (!table.ok) return table;

  const metricsField = requireField(ast.fields, 'metrics', path);
  if (!metricsField.ok) return metricsField;
  const metrics = decodeUniqueNames(metricsField.value, false, [...path, 'metrics']);
  if (!metrics.ok) return metrics;

  const levelsField = requireField(ast.fields, 'levels', path);
  if (!levelsField.ok) return levelsField;
  const levels = decodeUniqueNames(levelsField.value, false, [...path, 'levels']);
  if (!levels.ok) return levels;

  return { ok: true, value: { table: table.value, metrics: metrics.value, levels: levels.value } };
};

/** Decode a `DemandedPage` from JSON (§32.4). */
export const decodeDemandedPage = (json: string): Result<DemandedPage, CoreDecodeError> => {
  const parsed = parse(json);
  if (!parsed.ok) {
    return {
      ok: false,
      error: makeCoreError('InvalidJson', [], 'valid JSON', parsed.error.message),
    };
  }
  const ast = parsed.value;
  if (ast.kind !== 'JObject') {
    return { ok: false, error: makeCoreError('WrongKind', [], 'an object', astKindName(ast)) };
  }

  const kindField = requireField(ast.fields, 'kind', []);
  if (!kindField.ok) return kindField;
  if (kindField.value.kind !== 'JString') {
    return {
      ok: false,
      error: makeCoreError('WrongKind', ['kind'], 'a string', astKindName(kindField.value)),
    };
  }
  if (kindField.value.value !== DEMANDED_PAGE_KIND) {
    return {
      ok: false,
      error: makeCoreError(
        'UnknownTag',
        ['kind'],
        `'${DEMANDED_PAGE_KIND}'`,
        `'${kindField.value.value}'`,
      ),
    };
  }

  const versionField = requireField(ast.fields, 'version', []);
  if (!versionField.ok) return versionField;
  if (versionField.value.kind !== 'JNumber' || !Number.isInteger(versionField.value.value)) {
    return {
      ok: false,
      error: makeCoreError('WrongKind', ['version'], 'an integer', astKindName(versionField.value)),
    };
  }
  if (versionField.value.value !== DEMANDED_PAGE_VERSION) {
    return {
      ok: false,
      error: makeCoreError(
        'OutOfRange',
        ['version'],
        String(DEMANDED_PAGE_VERSION),
        String(versionField.value.value),
      ),
    };
  }

  const closed = checkClosed(ast.fields, DEMANDED_DOC_ALLOWED, []);
  if (!closed.ok) return closed;

  const readsField = requireField(ast.fields, 'reads', []);
  if (!readsField.ok) return readsField;
  if (readsField.value.kind !== 'JArray') {
    return {
      ok: false,
      error: makeCoreError('WrongKind', ['reads'], 'an array', astKindName(readsField.value)),
    };
  }
  const reads: DemandedRead[] = [];
  for (let i = 0; i < readsField.value.items.length; i += 1) {
    const r = decodeDemandedRead(readsField.value.items[i]!, ['reads', i]);
    if (!r.ok) return r;
    reads.push(r.value);
  }

  const decodeList = (name: string): Result<readonly string[], CoreDecodeError> => {
    const f = requireField(ast.fields, name, []);
    if (!f.ok) return f;
    return decodeUniqueNames(f.value, false, [name]);
  };

  const verbs = decodeList('verbs');
  if (!verbs.ok) return verbs;
  const kinds = decodeList('kinds');
  if (!kinds.ok) return kinds;
  const capabilities = decodeList('capabilities');
  if (!capabilities.ok) return capabilities;
  const endpoints = decodeList('endpoints');
  if (!endpoints.ok) return endpoints;
  const requestKinds = decodeList('requestKinds');
  if (!requestKinds.ok) return requestKinds;

  return {
    ok: true,
    value: normaliseDemandedPage({
      reads,
      verbs: verbs.value,
      kinds: kinds.value,
      capabilities: capabilities.value,
      endpoints: endpoints.value,
      requestKinds: requestKinds.value,
    }),
  };
};

// ─── Coverage (§32.4) ────────────────────────────────────────────────────────

const exceptStrings = (xs: readonly string[], ys: readonly string[]): readonly string[] => {
  const ySet = new Set(ys);
  return xs.filter((x) => !ySet.has(x));
};

/** Everything `a` reaches that `b` does not, as a `DemandedPage`. */
export const demandedPageExcess = (a: DemandedPage, b: DemandedPage): DemandedPage => {
  const na = normaliseDemandedPage(a);
  const nb = normaliseDemandedPage(b);
  const bByTable = new Map(nb.reads.map((r) => [r.table, r]));

  const reads: DemandedRead[] = [];
  for (const r of na.reads) {
    const o = bByTable.get(r.table);
    if (o === undefined) {
      reads.push(r);
    } else {
      const metrics = exceptStrings(r.metrics, o.metrics);
      const levels = exceptStrings(r.levels, o.levels);
      if (metrics.length > 0 || levels.length > 0) {
        reads.push({ table: r.table, metrics, levels });
      }
    }
  }

  return {
    reads,
    verbs: exceptStrings(na.verbs, nb.verbs),
    kinds: exceptStrings(na.kinds, nb.kinds),
    capabilities: exceptStrings(na.capabilities, nb.capabilities),
    endpoints: exceptStrings(na.endpoints, nb.endpoints),
    requestKinds: exceptStrings(na.requestKinds, nb.requestKinds),
  };
};

export const isDemandedPageEmpty = (d: DemandedPage): boolean =>
  demandedPagesEqual(d, EMPTY_DEMANDED_PAGE);

/** Check a page's demanded document against a host's declared coverage (§32.4). */
export const checkDemandedPageCoverage = (
  coverage: DemandedPage,
  demanded: DemandedPage,
): Result<undefined, DemandedPage> => {
  const over = demandedPageExcess(demanded, coverage);
  return isDemandedPageEmpty(over) ? { ok: true, value: undefined } : { ok: false, error: over };
};

// ─── Signed read-set (§32.5) ─────────────────────────────────────────────────

const signedMembers = (
  treeHash: string,
  requestsHash: string,
  demanded: string,
): (readonly [string, string])[] => [
  ['demanded', str(demanded)],
  ['kind', str(SIGNED_PAGE_KIND)],
  ['requestsHash', str(requestsHash)],
  ['treeHash', str(treeHash)],
  ['version', String(SIGNED_PAGE_VERSION)],
];

/** Canonical preimage the signer signs and the verifier recomputes (§32.5). */
export const signedPagePreimage = (
  treeHash: string,
  requestsHash: string,
  demanded: string,
): string => encodeJsonObject(signedMembers(treeHash, requestsHash, demanded));

/** Sign a page's read-set through a host-supplied `AttestationSink` (§32.5). */
export const signPageDocument = <TMsg>(
  sink: AttestationSink,
  doc: PageDocument<TMsg>,
): Result<SignedPage, PageSignRefusal> => {
  const demanded = demandedPageOfDocument(doc);
  if (!demanded.ok) {
    return { ok: false, error: { refusal: 'InvalidDocument', reason: demanded.error } };
  }
  const broken = pageDocumentRuleDefects(doc);
  if (broken.length > 0) {
    return { ok: false, error: { refusal: 'PageRulesBroken', defects: broken } };
  }

  const demandedBytes = encodeDemandedPage(demanded.value);
  const treeHash = pageDocumentTreeHash(doc);
  const requestsHash = pageDocumentRequestsHash(doc);
  const head = signedPagePreimage(treeHash, requestsHash, demandedBytes);

  const receipt = sink.sign(head);
  if (receipt === undefined) {
    return { ok: false, error: { refusal: 'SinkDeclined' } };
  }
  if (receipt.head !== head) {
    return { ok: false, error: { refusal: 'SinkAnsweredForAnotherHead' } };
  }

  return {
    ok: true,
    value: {
      treeHash,
      requestsHash,
      demanded: demandedBytes,
      keyId: receipt.keyId,
      signature: receipt.signature,
    },
  };
};

const driftOf = (recomputed: DemandedPage, signedDemandedBytes: string): PageDrift | undefined => {
  const decoded = decodeDemandedPage(signedDemandedBytes);
  if (!decoded.ok) {
    return {
      excess: recomputed,
      shortfall: EMPTY_DEMANDED_PAGE,
      unreadable: decoded.error,
    };
  }
  if (demandedPagesEqual(decoded.value, recomputed)) return undefined;
  return {
    excess: demandedPageExcess(recomputed, decoded.value),
    shortfall: demandedPageExcess(decoded.value, recomputed),
  };
};

/**
 * Verify a signed page by recomputation under an offered public key (§32.5).
 * Refusals are distinct and checked in exact spec order:
 *   1. NoKey
 *   2. ForeignKey
 *   3. InvalidDocument
 *   4. PageRulesBroken
 *   5. Drift
 *   6. BadSignature
 */
export const verifySignedPage = async <TKey, TMsg = unknown>(
  verifier: ClaimVerifier<TKey>,
  key: TKey | undefined,
  doc: PageDocument<TMsg>,
  signed: SignedPage,
): Promise<Result<VerifiedPage, PageVerifyRefusal>> => {
  if (key === undefined) {
    return { ok: false, error: { refusal: 'NoKey' } };
  }
  const offeredId = verifier.keyId(key);
  if (offeredId !== signed.keyId) {
    return {
      ok: false,
      error: { refusal: 'ForeignKey', signedBy: signed.keyId, offered: offeredId },
    };
  }

  const demanded = demandedPageOfDocument(doc);
  if (!demanded.ok) {
    return { ok: false, error: { refusal: 'InvalidDocument', reason: demanded.error } };
  }

  const broken = pageDocumentRuleDefects(doc);
  if (broken.length > 0) {
    return { ok: false, error: { refusal: 'PageRulesBroken', defects: broken } };
  }

  const drift = driftOf(demanded.value, signed.demanded);
  if (drift !== undefined) {
    return { ok: false, error: { refusal: 'Drift', drift } };
  }

  const treeHash = pageDocumentTreeHash(doc);
  const requestsHash = pageDocumentRequestsHash(doc);
  // Always verify over the RECOMPUTED preimage — never the carried bytes.
  const head = signedPagePreimage(treeHash, requestsHash, encodeDemandedPage(demanded.value));
  const ok = await verifier.verify(head, signed.signature, key);
  if (ok) {
    return {
      ok: true,
      value: {
        treeHash,
        requestsHash,
        demanded: demanded.value,
        keyId: offeredId,
      },
    };
  }

  return {
    ok: false,
    error: {
      refusal: 'BadSignature',
      carriedTreeHash: signed.treeHash,
      recomputedTreeHash: treeHash,
      carriedRequestsHash: signed.requestsHash,
      recomputedRequestsHash: requestsHash,
    },
  };
};

/** The §32.5 canonical refusal token name. */
export const pageVerifyRefusalName = (refusal: PageVerifyRefusal): string => refusal.refusal;

/** Canonical CrossHost encoding of a `SignedPage` record (§32.5). */
export const encodeSignedPage = (signed: SignedPage): string =>
  encodeJsonObject([
    ...signedMembers(signed.treeHash, signed.requestsHash, signed.demanded),
    ['keyId', str(signed.keyId)],
    ['signature', str(signed.signature)],
  ]);

const SIGNED_PAGE_ALLOWED = new Set([
  'demanded',
  'keyId',
  'kind',
  'requestsHash',
  'signature',
  'treeHash',
  'version',
]);

const decodeContentAddress = (
  ast: JsonAst,
  path: readonly CorePathSegment[],
): Result<string, CoreDecodeError> => {
  if (ast.kind !== 'JString') {
    return { ok: false, error: makeCoreError('WrongKind', path, 'a string', astKindName(ast)) };
  }
  if (!isContentAddress(ast.value)) {
    return {
      ok: false,
      error: makeCoreError('OutOfRange', path, "a 'sha256:' content address", `'${ast.value}'`),
    };
  }
  return { ok: true, value: ast.value };
};

/** Decode a `SignedPage` record from JSON (§32.5). */
export const decodeSignedPage = (json: string): Result<SignedPage, CoreDecodeError> => {
  const parsed = parse(json);
  if (!parsed.ok) {
    return {
      ok: false,
      error: makeCoreError('InvalidJson', [], 'valid JSON', parsed.error.message),
    };
  }
  const ast = parsed.value;
  if (ast.kind !== 'JObject') {
    return { ok: false, error: makeCoreError('WrongKind', [], 'an object', astKindName(ast)) };
  }

  const kindField = requireField(ast.fields, 'kind', []);
  if (!kindField.ok) return kindField;
  if (kindField.value.kind !== 'JString') {
    return {
      ok: false,
      error: makeCoreError('WrongKind', ['kind'], 'a string', astKindName(kindField.value)),
    };
  }
  if (kindField.value.value !== SIGNED_PAGE_KIND) {
    return {
      ok: false,
      error: makeCoreError(
        'UnknownTag',
        ['kind'],
        `'${SIGNED_PAGE_KIND}'`,
        `'${kindField.value.value}'`,
      ),
    };
  }

  const versionField = requireField(ast.fields, 'version', []);
  if (!versionField.ok) return versionField;
  if (versionField.value.kind !== 'JNumber' || !Number.isInteger(versionField.value.value)) {
    return {
      ok: false,
      error: makeCoreError('WrongKind', ['version'], 'an integer', astKindName(versionField.value)),
    };
  }
  if (versionField.value.value !== SIGNED_PAGE_VERSION) {
    return {
      ok: false,
      error: makeCoreError(
        'OutOfRange',
        ['version'],
        String(SIGNED_PAGE_VERSION),
        String(versionField.value.value),
      ),
    };
  }

  const closed = checkClosed(ast.fields, SIGNED_PAGE_ALLOWED, []);
  if (!closed.ok) return closed;

  const treeHashField = requireField(ast.fields, 'treeHash', []);
  if (!treeHashField.ok) return treeHashField;
  const treeHash = decodeContentAddress(treeHashField.value, ['treeHash']);
  if (!treeHash.ok) return treeHash;

  const requestsHashField = requireField(ast.fields, 'requestsHash', []);
  if (!requestsHashField.ok) return requestsHashField;
  const requestsHash = decodeContentAddress(requestsHashField.value, ['requestsHash']);
  if (!requestsHash.ok) return requestsHash;

  const decodeStrField = (name: string): Result<string, CoreDecodeError> => {
    const f = requireField(ast.fields, name, []);
    if (!f.ok) return f;
    if (f.value.kind !== 'JString') {
      return {
        ok: false,
        error: makeCoreError('WrongKind', [name], 'a string', astKindName(f.value)),
      };
    }
    return { ok: true, value: f.value.value };
  };

  const demanded = decodeStrField('demanded');
  if (!demanded.ok) return demanded;
  const keyId = decodeStrField('keyId');
  if (!keyId.ok) return keyId;
  const signature = decodeStrField('signature');
  if (!signature.ok) return signature;

  return {
    ok: true,
    value: {
      treeHash: treeHash.value,
      requestsHash: requestsHash.value,
      demanded: demanded.value,
      keyId: keyId.value,
      signature: signature.value,
    },
  };
};
