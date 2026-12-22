import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  ATTESTATION_ALGORITHM_ECDSA_P256_SHA256_V1,
  CONTENT_ADDRESS_PREFIX,
  decodeStrictBase64,
  ecdsaP256ClaimVerifier,
  isContentAddress,
  sha256Hex,
  type KeyDirectoryEntry,
} from '../src/index.js';

describe('sha256Hex — matches node:crypto', () => {
  it.each(['', 'hello', 'fuaran-page-document', 'é€😀', 'a'.repeat(1000)])(
    'digests %j identically to node:crypto',
    (payload) => {
      const expected = createHash('sha256').update(payload, 'utf8').digest('hex');
      expect(sha256Hex(payload)).toBe(expected);
      expect(isContentAddress(`${CONTENT_ADDRESS_PREFIX}${expected}`)).toBe(true);
    },
  );

  it('rejects malformed content addresses', () => {
    expect(isContentAddress('sha256:short')).toBe(false);
    expect(isContentAddress('sha256:' + 'A'.repeat(64))).toBe(false);
    expect(isContentAddress('md5:' + '0'.repeat(64))).toBe(false);
  });
});

describe('ecdsaP256ClaimVerifier', () => {
  it('verifies a fresh P-256 signature and refuses tampered bytes, wrong algorithm, or malformed base64', async () => {
    const pair = await globalThis.crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify'],
    );
    const spki = new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', pair.publicKey));
    const spkiB64 = Buffer.from(spki).toString('base64');

    const payload = '{"kind":"signedPage","version":1}';
    const sigBuf = new Uint8Array(
      await globalThis.crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        pair.privateKey,
        new TextEncoder().encode(payload),
      ),
    );
    const sigB64 = Buffer.from(sigBuf).toString('base64');

    const key: KeyDirectoryEntry = {
      keyId: 'test-key',
      algorithm: ATTESTATION_ALGORITHM_ECDSA_P256_SHA256_V1,
      publicKeySpki: spkiB64,
    };

    expect(ecdsaP256ClaimVerifier.keyId(key)).toBe('test-key');
    expect(await ecdsaP256ClaimVerifier.verify(payload, sigB64, key)).toBe(true);
    expect(await ecdsaP256ClaimVerifier.verify(payload + ' ', sigB64, key)).toBe(false);
    expect(
      await ecdsaP256ClaimVerifier.verify(payload, sigB64, { ...key, algorithm: 'ed25519-v1' }),
    ).toBe(false);
    expect(await ecdsaP256ClaimVerifier.verify(payload, 'not!base64', key)).toBe(false);
    expect(decodeStrictBase64('')).toBeUndefined();
    expect(decodeStrictBase64('abc')).toBeUndefined();
  });
});
