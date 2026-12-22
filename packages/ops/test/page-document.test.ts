// ============================================================================
//  @fuaran-ui/ops — PageDocument, DemandedPage, and SignedPage unit tests
//  (Phase 2553, WIRE_FORMAT.md §32).
// ============================================================================

import { describe, expect, it } from 'vitest';

import {
  ATTESTATION_ALGORITHM_ECDSA_P256_SHA256_V1,
  EMPTY_DEMANDED_PAGE,
  checkDemandedPageCoverage,
  decodeDemandedPage,
  decodePageDocument,
  decodeSignedPage,
  demandedPageOfDocument,
  ecdsaP256ClaimVerifier,
  encodeDemandedPage,
  encodePageDocument,
  encodeSignedPage,
  pageDocumentParameterDependents,
  pageDocumentRequestsHash,
  pageDocumentTreeHash,
  signPageDocument,
  verifySignedPage,
  type AttestationSink,
  type DemandedPage,
  type KeyDirectoryEntry,
} from '../src/index.js';

const PRESENTATION_PAGE =
  '{"kind":"pageDocument","provenance":{"at":"2026-10-30T09:00:00Z","author":"team-admin","opsHeads":{"platform":"sha256:0000000000000000000000000000000000000000000000000000000000000001"},"seededFrom":"sales/overview@1.0.0"},"requests":{"revenue-by-store-30d":{"dependsOn":["range"],"kind":"presentation","payload":{"kind":"trend","metrics":["revenue","orders"],"period":{"day":"2026-10-30","rangeDays":30},"subjectLevel":"store","tableId":"sales.store"}},"revenue-today":{"kind":"presentation","payload":{"kind":"comparison","metrics":["revenue"],"period":{"day":"2026-10-30","rangeDays":1},"tableId":"sales.store"}}},"tree":{"id":"page","kind":{"$type":"Box","children":[{"id":"revenue-today","kind":{"$type":"Metric","label":"Revenue today","value":{"$type":"Query","name":"revenue-today"}}},{"id":"revenue-trend","kind":{"$type":"Chart","kind":"Line","source":{"$type":"Query","dependsOn":["range"],"name":"revenue-by-store-30d"},"title":"Revenue by store","xField":"day","yFields":["revenue","orders"]}}],"layout":{"$type":"Flex","direction":"Vertical"}}},"version":1}';

describe('PageDocument codec & helpers', () => {
  it('round-trips byte-identically and derives parameter dependents', () => {
    const d = decodePageDocument(PRESENTATION_PAGE);
    if (!d.ok) throw new Error(JSON.stringify(d.error));
    expect(encodePageDocument(d.value)).toBe(PRESENTATION_PAGE);
    expect(pageDocumentParameterDependents(d.value)).toEqual({
      range: ['revenue-by-store-30d'],
    });
  });

  it('refuses unknown kind, bad UTC instant, duplicate dependsOn, and invalid JSON', () => {
    const badJson = decodePageDocument('{');
    expect(badJson.ok).toBe(false);
    if (!badJson.ok && badJson.error.refusal === 'Malformed') {
      expect(badJson.error.error.code).toBe('InvalidJson');
    }

    const badKind = decodePageDocument(PRESENTATION_PAGE.replace('"pageDocument"', '"other"'));
    expect(badKind.ok).toBe(false);
    if (!badKind.ok && badKind.error.refusal === 'Malformed') {
      expect(badKind.error.error.code).toBe('UnknownTag');
      expect(badKind.error.error.path).toBe('$["kind"]');
    }

    const badAt = decodePageDocument(
      PRESENTATION_PAGE.replace('2026-10-30T09:00:00Z', '2026-13-30T09:00:00Z'),
    );
    expect(badAt.ok).toBe(false);
    if (!badAt.ok && badAt.error.refusal === 'Malformed') {
      expect(badAt.error.error.code).toBe('OutOfRange');
      expect(badAt.error.error.path).toBe('$["provenance"]["at"]');
    }

    const dupDeps = decodePageDocument(PRESENTATION_PAGE.replace('["range"]', '["range","range"]'));
    expect(dupDeps.ok).toBe(false);
    if (!dupDeps.ok && dupDeps.error.refusal === 'Malformed') {
      expect(dupDeps.error.error.code).toBe('OutOfRange');
      expect(dupDeps.error.error.path).toBe('$["requests"]["revenue-by-store-30d"]["dependsOn"]');
    }
  });
});

describe('DemandedPage & coverage checking', () => {
  it('round-trips DemandedPage and names every excess beyond host coverage', () => {
    const doc = decodePageDocument(PRESENTATION_PAGE);
    if (!doc.ok) throw new Error(JSON.stringify(doc.error));
    const dem = demandedPageOfDocument(doc.value);
    if (!dem.ok) throw new Error(JSON.stringify(dem.error));

    const encoded = encodeDemandedPage(dem.value);
    const decoded = decodeDemandedPage(encoded);
    if (!decoded.ok) throw new Error(JSON.stringify(decoded.error));
    expect(encodeDemandedPage(decoded.value)).toBe(encoded);

    // Self-coverage passes.
    expect(checkDemandedPageCoverage(dem.value, dem.value).ok).toBe(true);

    // Narrower coverage reports exact excess.
    const narrow: DemandedPage = {
      ...EMPTY_DEMANDED_PAGE,
      reads: [{ table: 'sales.store', metrics: ['revenue'], levels: ['store'] }],
      kinds: ['Box', 'Metric'],
      requestKinds: ['presentation'],
    };
    const checked = checkDemandedPageCoverage(narrow, dem.value);
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.error.reads).toEqual([
        { table: 'sales.store', metrics: ['orders'], levels: [] },
      ]);
      expect(checked.error.kinds).toEqual(['Chart']);
    }
  });
});

describe('SignedPage sign & verify over real WebCrypto ECDSA P-256 keys', () => {
  it('verifies a fresh signature and distinguishes NoKey, ForeignKey, Drift, and BadSignature', async () => {
    const doc = decodePageDocument(PRESENTATION_PAGE);
    if (!doc.ok) throw new Error(JSON.stringify(doc.error));

    const pair = await globalThis.crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify'],
    );
    const spki = new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', pair.publicKey));
    const pubKey: KeyDirectoryEntry = {
      keyId: 'host-key-1',
      algorithm: ATTESTATION_ALGORITHM_ECDSA_P256_SHA256_V1,
      publicKeySpki: Buffer.from(spki).toString('base64'),
    };

    // Pre-sign through WebCrypto so the sync AttestationSink seam can hand back the real P1363 signature.
    const dem = demandedPageOfDocument(doc.value);
    if (!dem.ok) throw new Error(JSON.stringify(dem.error));
    const demBytes = encodeDemandedPage(dem.value);
    const preimage = JSON.stringify({
      demanded: demBytes,
      kind: 'signedPage',
      requestsHash: pageDocumentRequestsHash(doc.value),
      treeHash: pageDocumentTreeHash(doc.value),
      version: 1,
    });
    const rawSig = new Uint8Array(
      await globalThis.crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        pair.privateKey,
        new TextEncoder().encode(preimage),
      ),
    );
    const sigB64 = Buffer.from(rawSig).toString('base64');

    const sink: AttestationSink = {
      sign: (head) => ({ head, keyId: pubKey.keyId, signature: sigB64 }),
    };

    const signed = signPageDocument(sink, doc.value);
    if (!signed.ok) throw new Error(JSON.stringify(signed.error));

    // SignedPage wire round-trip
    const encodedSigned = encodeSignedPage(signed.value);
    const decodedSigned = decodeSignedPage(encodedSigned);
    if (!decodedSigned.ok) throw new Error(JSON.stringify(decodedSigned.error));
    expect(encodeSignedPage(decodedSigned.value)).toBe(encodedSigned);

    // 1. Valid verification
    const okRes = await verifySignedPage(ecdsaP256ClaimVerifier, pubKey, doc.value, signed.value);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.value.keyId).toBe('host-key-1');
    }

    // 2. NoKey refusal
    const noKey = await verifySignedPage(
      ecdsaP256ClaimVerifier,
      undefined,
      doc.value,
      signed.value,
    );
    expect(noKey).toEqual({ ok: false, error: { refusal: 'NoKey' } });

    // 3. ForeignKey refusal
    const foreign = await verifySignedPage(
      ecdsaP256ClaimVerifier,
      { ...pubKey, keyId: 'other-key' },
      doc.value,
      signed.value,
    );
    expect(foreign).toEqual({
      ok: false,
      error: { refusal: 'ForeignKey', signedBy: 'host-key-1', offered: 'other-key' },
    });

    // 4. Drift refusal (unreadable signed demanded bytes)
    const drift = await verifySignedPage(ecdsaP256ClaimVerifier, pubKey, doc.value, {
      ...signed.value,
      demanded: '{"kind":"notDemanded"}',
    });
    expect(drift.ok).toBe(false);
    if (!drift.ok) {
      expect(drift.error.refusal).toBe('Drift');
      if (drift.error.refusal === 'Drift') {
        expect(drift.error.drift.unreadable?.code).toBe('UnknownTag');
      }
    }

    // 5. BadSignature (tree moved without changing reach -> carriedTreeHash !== recomputedTreeHash)
    const retitled = decodePageDocument(
      PRESENTATION_PAGE.replace('Revenue by store', 'Store revenue'),
    );
    if (!retitled.ok) throw new Error(JSON.stringify(retitled.error));
    const moved = await verifySignedPage(
      ecdsaP256ClaimVerifier,
      pubKey,
      retitled.value,
      signed.value,
    );
    expect(moved.ok).toBe(false);
    if (!moved.ok && moved.error.refusal === 'BadSignature') {
      expect(moved.error.carriedTreeHash).not.toBe(moved.error.recomputedTreeHash);
      expect(moved.error.carriedRequestsHash).toBe(moved.error.recomputedRequestsHash);
    }

    // 6. SinkDeclined refusal
    const declined = signPageDocument({ sign: () => undefined }, doc.value);
    expect(declined).toEqual({ ok: false, error: { refusal: 'SinkDeclined' } });
  });
});
