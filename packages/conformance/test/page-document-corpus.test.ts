// ============================================================================
//  Phase 2553 — the `page-document/` corpus family (WIRE_FORMAT.md §32) and
//  signed-page ECDSA P-256 attestation vectors (`attestation/page-corpus.json`).
//
//  Certifies every vector of the self-enumerated `page-document/` family:
//    - accept      — byte-identical codec round-trip, demanded document,
//                    treeHash, requestsHash, and signing preimage (§32.1–32.5)
//    - reject      — exact Core decode code/path or Unbound defect list (§32.3)
//    - rules       — page rules (FUARAN166/167) & projection rules (FUARAN181–183)
//    - validate    — full page-document validator mode (§32.6)
//    - project     — derived projections over resolved source rows (§32.10)
//    - drift       — recomputed drift detection with canonical excess & shortfall
//    - applyAccept — page-aware op application byte-identical result (§32.9)
//    - applyReject — page-aware op refusal leaving document unchanged (§32.9)
//
//  Also certifies every vector in `attestation/page-corpus.json` through the
//  WebCrypto `ecdsa-p256-sha256-v1` verifier (Verified, NoKey, ForeignKey,
//  Drift, BadSignature including tree-moved, forged, impostor, and non-P-256
//  secp256k1 key).
// ============================================================================

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  applyOpsToPageDocument,
  decodeOp,
  decodePageDocument,
  decodeSignedPage,
  demandedPageOfDocument,
  ecdsaP256ClaimVerifier,
  encodeDemandedPage,
  encodePageDocument,
  encodeSignedPage,
  pageDocumentRequestsHash,
  pageDocumentRuleDefects,
  pageDocumentTreeHash,
  pageVerifyRefusalName,
  projectPageDocument,
  signedPagePreimage,
  verifySignedPage,
  type ClaimVerifier,
  type KeyDirectoryEntry,
  type PageRuleDefect,
  type SignedPage,
} from '@fuaran-ui/ops';
import { preEmitValidatePageTree } from '@fuaran-ui/ui';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

interface AcceptVector {
  readonly id: string;
  readonly canonical: string;
  readonly demanded: string;
  readonly treeHash: string;
  readonly requestsHash: string;
  readonly preimage: string;
}

interface RejectExpectedMalformed {
  readonly refusal: 'Malformed';
  readonly code: string;
  readonly path: string;
}

interface RejectExpectedUnbound {
  readonly refusal: 'Unbound';
  readonly defects: readonly {
    readonly defect: string;
    readonly key: string;
    readonly nodeId?: string;
  }[];
}

interface RejectVector {
  readonly id: string;
  readonly input: string;
  readonly expected: RejectExpectedMalformed | RejectExpectedUnbound;
}

interface RulesVector {
  readonly id: string;
  readonly input: string;
  readonly expectedDefects: readonly Record<string, string>[];
}

interface ValidateVector {
  readonly id: string;
  readonly input: string;
}

interface ProjectSource {
  readonly columns: readonly string[];
  readonly rows: readonly Readonly<Record<string, unknown>>[];
}

interface ProjectExpectedItem {
  readonly key: string;
  readonly value?: unknown;
  readonly refused?: string;
}

interface ProjectVector {
  readonly id: string;
  readonly document: string;
  readonly sources: Readonly<Record<string, ProjectSource>>;
  readonly expected: readonly ProjectExpectedItem[];
}

interface DriftVector {
  readonly id: string;
  readonly document: string;
  readonly signedDemanded: string;
  readonly excess: string;
  readonly shortfall: string;
}

interface ApplyAcceptVector {
  readonly id: string;
  readonly document: string;
  readonly ops: readonly unknown[];
  readonly expected: string;
}

interface ApplyRejectVector {
  readonly id: string;
  readonly document: string;
  readonly ops: readonly unknown[];
  readonly expected:
    | { readonly refusal: 'PageInvalid'; readonly breaches: readonly Record<string, string>[] }
    | { readonly refusal: 'OpRefused'; readonly index: number; readonly code: string }
    | {
        readonly refusal: 'RulesBroken';
        readonly index: number;
        readonly breaches: readonly Record<string, string>[];
      };
}

interface PageDocumentVectors {
  readonly version: number;
  readonly accept: readonly AcceptVector[];
  readonly reject: readonly RejectVector[];
  readonly rules: readonly RulesVector[];
  readonly validate: readonly ValidateVector[];
  readonly project: readonly ProjectVector[];
  readonly drift: readonly DriftVector[];
  readonly applyAccept: readonly ApplyAcceptVector[];
  readonly applyReject: readonly ApplyRejectVector[];
}

interface AttestationKeyEntry extends KeyDirectoryEntry {
  readonly name: string;
}

interface AttestationPageVector {
  readonly id: string;
  readonly document: string;
  readonly signed: string;
  readonly key?: string;
  readonly expect: string;
}

interface AttestationPageCorpus {
  readonly version: number;
  readonly keys: readonly AttestationKeyEntry[];
  readonly pages: readonly AttestationPageVector[];
}

const here = dirname(fileURLToPath(import.meta.url));
const bundledFile = join(here, '..', 'corpus', 'page-document', 'page-document-vectors.json');
const corpusRoot = wireCorpusRoot();
const authorityFile = join(corpusRoot, 'page-document', 'page-document-vectors.json');
const vectorsFile = existsSync(authorityFile) ? authorityFile : bundledFile;
const vectors = JSON.parse(readFileSync(vectorsFile, 'utf8')) as PageDocumentVectors;

// WIRE_FORMAT.md §32.8 / §32.10: `kind: "pipeline"`, `kind: "notes"`, and
// `kind: "complete"` on a `projection` request (Phases 3368 and 3369, including
// rule code FUARAN225) are pending Phase 3015 on TypeScript; top-level
// `kind: "pipeline"` requests (`pipeline-page`) and chart-grounded projections
// (`sum`, `distinct`, `difference`) remain active and covered.
const hasPendingPipelineProjection = (
  rawJson: string,
  expectedDefects?: readonly Record<string, string>[],
): boolean => {
  if (expectedDefects?.some((d) => d['code'] === 'FUARAN225')) return true;
  try {
    const parsed = JSON.parse(rawJson) as { requests?: Record<string, unknown> };
    if (!parsed || typeof parsed !== 'object' || !parsed.requests) return false;
    for (const req of Object.values(parsed.requests)) {
      if (!req || typeof req !== 'object') continue;
      const r = req as { kind?: unknown; payload?: unknown };
      if (r.kind !== 'projection' || !r.payload || typeof r.payload !== 'object') continue;
      const pk = (r.payload as { kind?: unknown }).kind;
      if (pk === 'pipeline' || pk === 'notes' || pk === 'complete') return true;
    }
    return false;
  } catch {
    return false;
  }
};

const projectRuleDefect = (d: PageRuleDefect): Record<string, string> => {
  switch (d.code) {
    case 'FUARAN166':
    case 'FUARAN167':
      return { code: d.code, nodeId: d.nodeId, slot: d.slot };
    case 'FUARAN181':
      return { code: d.code, key: d.key, nodeId: d.nodeId, source: d.source };
    case 'FUARAN182':
    case 'FUARAN183':
      return { code: d.code, key: d.key, nodeId: d.nodeId, field: d.field };
  }
};

describe('page-document/ corpus family (WIRE_FORMAT.md §32)', () => {
  it('bundles the page-document snapshot byte-identically beside the authority', () => {
    expect(existsSync(bundledFile)).toBe(true);
    if (existsSync(authorityFile)) {
      expect(readFileSync(bundledFile, 'utf8')).toBe(readFileSync(authorityFile, 'utf8'));
    }
    expect(vectors.accept.length).toBeGreaterThanOrEqual(4);
    expect(vectors.reject.length).toBeGreaterThanOrEqual(12);
    expect(vectors.rules.length).toBeGreaterThanOrEqual(11);
    expect(vectors.validate.length).toBeGreaterThanOrEqual(2);
    expect(vectors.project.length).toBeGreaterThanOrEqual(6);
    expect(vectors.drift.length).toBeGreaterThanOrEqual(1);
    expect(vectors.applyAccept.length).toBeGreaterThanOrEqual(1);
    expect(vectors.applyReject.length).toBeGreaterThanOrEqual(7);
  });

  describe('accept — byte-identical round-trip, demanded projection, hashes & preimage', () => {
    for (const v of vectors.accept) {
      it.skipIf(hasPendingPipelineProjection(v.canonical))(v.id, () => {
        const decoded = decodePageDocument(v.canonical);
        if (!decoded.ok) {
          throw new Error(`${v.id}: refused: ${JSON.stringify(decoded.error)}`);
        }
        expect(encodePageDocument(decoded.value)).toBe(v.canonical);

        const demanded = demandedPageOfDocument(decoded.value);
        if (!demanded.ok) {
          throw new Error(`${v.id}: demanded refused: ${JSON.stringify(demanded.error)}`);
        }
        const demandedBytes = encodeDemandedPage(demanded.value);
        expect(demandedBytes).toBe(v.demanded);

        const treeHash = pageDocumentTreeHash(decoded.value);
        const requestsHash = pageDocumentRequestsHash(decoded.value);
        expect(treeHash).toBe(v.treeHash);
        expect(requestsHash).toBe(v.requestsHash);
        expect(signedPagePreimage(treeHash, requestsHash, demandedBytes)).toBe(v.preimage);
      });
    }
  });

  describe('reject — Malformed code/path and Unbound binding defects', () => {
    for (const v of vectors.reject) {
      it.skipIf(hasPendingPipelineProjection(v.input))(v.id, () => {
        const decoded = decodePageDocument(v.input);
        expect(decoded.ok).toBe(false);
        if (decoded.ok) return;

        if (v.expected.refusal === 'Malformed') {
          expect(decoded.error.refusal).toBe('Malformed');
          if (decoded.error.refusal !== 'Malformed') return;
          expect(decoded.error.error.code).toBe(v.expected.code);
          expect(decoded.error.error.path).toBe(v.expected.path);
        } else {
          expect(decoded.error.refusal).toBe('Unbound');
          if (decoded.error.refusal !== 'Unbound') return;
          expect(decoded.error.defects).toEqual(v.expected.defects);
        }
      });
    }
  });

  describe('rules — page rules (FUARAN166–167) and projection rules (FUARAN181–183)', () => {
    for (const v of vectors.rules) {
      it.skipIf(hasPendingPipelineProjection(v.input, v.expectedDefects))(v.id, () => {
        const decoded = decodePageDocument(v.input);
        if (!decoded.ok) {
          throw new Error(`${v.id}: unexpected decode refusal: ${JSON.stringify(decoded.error)}`);
        }
        const got = pageDocumentRuleDefects(decoded.value).map(projectRuleDefect);
        expect(got).toEqual(v.expectedDefects);
      });
    }
  });

  describe('validate — full page-document validator mode (§32.6)', () => {
    for (const v of vectors.validate) {
      it.skipIf(hasPendingPipelineProjection(v.input))(v.id, () => {
        const decoded = decodePageDocument(v.input);
        if (!decoded.ok) {
          throw new Error(`${v.id}: unexpected decode refusal: ${JSON.stringify(decoded.error)}`);
        }
        const ordinary = preEmitValidatePageTree(decoded.value.tree);
        expect(ordinary.ok ? [] : ordinary.error).toEqual([]);
        expect(pageDocumentRuleDefects(decoded.value)).toEqual([]);
      });
    }
  });

  describe('project — derived projections over resolved rows (§32.10)', () => {
    for (const v of vectors.project) {
      it.skipIf(hasPendingPipelineProjection(v.document))(v.id, () => {
        const decoded = decodePageDocument(v.document);
        if (!decoded.ok) {
          throw new Error(`${v.id}: unexpected decode refusal: ${JSON.stringify(decoded.error)}`);
        }
        const outcomes = projectPageDocument(decoded.value, v.sources);
        expect(outcomes.length).toBe(v.expected.length);
        for (let i = 0; i < v.expected.length; i += 1) {
          const exp = v.expected[i]!;
          const got = outcomes[i]!;
          if (exp.refused !== undefined) {
            expect(got.ok).toBe(false);
            if (!got.ok) {
              expect(got.refusal.source).toBe(exp.key);
              expect(got.refusal.reason.length).toBeGreaterThan(0);
            }
          } else {
            expect(got.ok).toBe(true);
            if (got.ok) {
              expect(got.key).toBe(exp.key);
              expect(got.value).toEqual(exp.value);
            }
          }
        }
      });
    }
  });

  describe('drift — recomputed demanded document drift naming excess & shortfall (§32.5)', () => {
    const stubVerifier: ClaimVerifier<string> = {
      keyId: (k) => k,
      verify: async () => true,
    };

    for (const v of vectors.drift) {
      it(v.id, async () => {
        const decoded = decodePageDocument(v.document);
        if (!decoded.ok) {
          throw new Error(`${v.id}: unexpected decode refusal: ${JSON.stringify(decoded.error)}`);
        }
        const signed: SignedPage = {
          treeHash: pageDocumentTreeHash(decoded.value),
          requestsHash: pageDocumentRequestsHash(decoded.value),
          demanded: v.signedDemanded,
          keyId: 'page-key',
          signature: 'unused-stops-at-drift',
        };
        const res = await verifySignedPage(stubVerifier, 'page-key', decoded.value, signed);
        expect(res.ok).toBe(false);
        if (res.ok) return;
        expect(res.error.refusal).toBe('Drift');
        if (res.error.refusal !== 'Drift') return;
        expect(encodeDemandedPage(res.error.drift.excess)).toBe(v.excess);
        expect(encodeDemandedPage(res.error.drift.shortfall)).toBe(v.shortfall);
      });
    }
  });

  describe('applyAccept — page-aware op application (§32.9)', () => {
    for (const v of vectors.applyAccept) {
      it(v.id, () => {
        const decoded = decodePageDocument(v.document);
        if (!decoded.ok) {
          throw new Error(`${v.id}: unexpected decode refusal: ${JSON.stringify(decoded.error)}`);
        }
        const ops = v.ops.map((raw, i) => {
          const op = decodeOp(typeof raw === 'string' ? raw : JSON.stringify(raw));
          if (!op.ok) {
            throw new Error(
              `${v.id}: unexpected op[${String(i)}] decode refusal: ${JSON.stringify(op.error)}`,
            );
          }
          return op.value;
        });
        const applied = applyOpsToPageDocument(ops, decoded.value);
        if (!applied.ok) {
          throw new Error(`${v.id}: unexpected apply refusal: ${JSON.stringify(applied.error)}`);
        }
        expect(encodePageDocument(applied.value)).toBe(v.expected);
      });
    }
  });

  describe('applyReject — page-aware op refusal leaves document unchanged (§32.9)', () => {
    for (const v of vectors.applyReject) {
      it(v.id, () => {
        const decoded = decodePageDocument(v.document);
        if (!decoded.ok) {
          throw new Error(`${v.id}: unexpected decode refusal: ${JSON.stringify(decoded.error)}`);
        }
        const before = encodePageDocument(decoded.value);
        const ops = v.ops.map((raw, i) => {
          const op = decodeOp(typeof raw === 'string' ? raw : JSON.stringify(raw));
          if (!op.ok) {
            throw new Error(
              `${v.id}: unexpected op[${String(i)}] decode refusal: ${JSON.stringify(op.error)}`,
            );
          }
          return op.value;
        });
        const applied = applyOpsToPageDocument(ops, decoded.value);
        expect(applied.ok).toBe(false);
        expect(encodePageDocument(decoded.value)).toBe(before);
        if (applied.ok) return;

        const stripBreach = (b: {
          readonly code: string;
          readonly key?: string;
          readonly nodeId?: string;
          readonly slot?: string;
        }): Record<string, string> => {
          const out: Record<string, string> = { code: b.code };
          if (b.key !== undefined) out['key'] = b.key;
          if (b.nodeId !== undefined) out['nodeId'] = b.nodeId;
          if (b.slot !== undefined) out['slot'] = b.slot;
          return out;
        };

        if (v.expected.refusal === 'PageInvalid') {
          expect(applied.error.refusal).toBe('PageInvalid');
          if (applied.error.refusal !== 'PageInvalid') return;
          expect(applied.error.breaches.map(stripBreach)).toEqual(v.expected.breaches);
        } else if (v.expected.refusal === 'OpRefused') {
          expect(applied.error.refusal).toBe('OpRefused');
          if (applied.error.refusal !== 'OpRefused') return;
          expect(applied.error.index).toBe(v.expected.index);
          expect(applied.error.error.code).toBe(v.expected.code);
        } else {
          expect(applied.error.refusal).toBe('RulesBroken');
          if (applied.error.refusal !== 'RulesBroken') return;
          expect(applied.error.index).toBe(v.expected.index);
          expect(applied.error.breaches.map(stripBreach)).toEqual(v.expected.breaches);
        }
      });
    }
  });
});

// ─── Signed-page ECDSA P-256 attestation vectors (Phase 2570) ────────────────

const attestationFile = join(corpusRoot, 'attestation', 'page-corpus.json');
const hasAttestation = existsSync(attestationFile);
const attestation = hasAttestation
  ? (JSON.parse(readFileSync(attestationFile, 'utf8')) as AttestationPageCorpus)
  : undefined;

describe.skipIf(!hasAttestation)(
  'attestation/page-corpus.json — ECDSA P-256 signed page verification (§32.5)',
  () => {
    const keysByName = new Map((attestation?.keys ?? []).map((k) => [k.name, k]));

    it('contains all expected signed-page vectors', () => {
      expect(attestation?.pages.length ?? 0).toBeGreaterThanOrEqual(9);
    });

    for (const v of attestation?.pages ?? []) {
      it(`${v.id} -> ${v.expect}`, async () => {
        const doc = decodePageDocument(v.document);
        if (!doc.ok) throw new Error(`${v.id}: doc decode failed: ${JSON.stringify(doc.error)}`);
        const signed = decodeSignedPage(v.signed);
        if (!signed.ok) {
          throw new Error(`${v.id}: signed decode failed: ${JSON.stringify(signed.error)}`);
        }
        expect(encodeSignedPage(signed.value)).toBe(v.signed);

        const offered = v.key !== undefined ? keysByName.get(v.key) : undefined;
        const verdict = await verifySignedPage(
          ecdsaP256ClaimVerifier,
          offered,
          doc.value,
          signed.value,
        );
        const label = verdict.ok ? 'Verified' : pageVerifyRefusalName(verdict.error);
        expect(label).toBe(v.expect);
      });
    }
  },
);
