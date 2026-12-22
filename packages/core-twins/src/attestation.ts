// ============================================================================
//  @fuaran-ui/core-twins — attestation verification primitives (Phase 2553).
//
//  Platform-native ECDSA P-256 / SHA-256 (`ecdsa-p256-sha256-v1`) verification
//  through WebCrypto (`globalThis.crypto.subtle`), mirroring the F# reference
//  host's `EcdsaP256.claimVerifier` (Phase 2570). Runs identically in Node 22+
//  and browsers with zero Node-only imports.
// ============================================================================

/** The registered ECDSA P-256 / SHA-256 attestation algorithm identifier. */
export const ATTESTATION_ALGORITHM_ECDSA_P256_SHA256_V1 = 'ecdsa-p256-sha256-v1';

/** One public key entry in a host's attestation key directory. */
export interface KeyDirectoryEntry {
  readonly keyId: string;
  readonly algorithm: string;
  /** Base64-encoded DER SubjectPublicKeyInfo (SPKI). */
  readonly publicKeySpki: string;
}

/** Receipt returned by a host-supplied attestation signer (`AttestationSink`). */
export interface AttestationReceipt {
  readonly head: string;
  readonly keyId: string;
  readonly signature: string;
}

/** Host-supplied attestation signing seam (mirrors `Fuaran.Core.IAttestationSink`). */
export interface AttestationSink {
  readonly sign: (head: string) => AttestationReceipt | undefined;
}

/** Host-supplied claim signature verification seam (mirrors `ClaimVerifier<'Key>`). */
export interface ClaimVerifier<TKey> {
  readonly keyId: (key: TKey) => string;
  readonly verify: (payload: string, signature: string, key: TKey) => Promise<boolean>;
}

const base64Value = (code: number): number => {
  if (code >= 65 && code <= 90) return code - 65; // 'A'-'Z'
  if (code >= 97 && code <= 122) return code - 71; // 'a'-'z'
  if (code >= 48 && code <= 57) return code + 4; // '0'-'9'
  if (code === 43) return 62; // '+'
  if (code === 47) return 63; // '/'
  return -1;
};

/**
 * Decode standard RFC 4648 base64 strictly (no whitespace, valid length, valid
 * padding bits). Returns `undefined` on any malformed input.
 */
export const decodeStrictBase64 = (input: string): Uint8Array | undefined => {
  const len = input.length;
  if (len === 0 || len % 4 !== 0) return undefined;

  let pad = 0;
  if (input[len - 1] === '=') pad += 1;
  if (input[len - 2] === '=') pad += 1;
  const outLen = (len / 4) * 3 - pad;
  const out = new Uint8Array(outLen);

  let outPos = 0;
  for (let i = 0; i < len; i += 4) {
    const c0 = input.charCodeAt(i);
    const c1 = input.charCodeAt(i + 1);
    const c2 = input.charCodeAt(i + 2);
    const c3 = input.charCodeAt(i + 3);
    const v0 = base64Value(c0);
    const v1 = base64Value(c1);
    if (v0 < 0 || v1 < 0) return undefined;

    const isLast = i + 4 === len;
    const p2 = isLast && c2 === 61; // '='
    const p3 = isLast && c3 === 61; // '='
    if (p2 && !p3) return undefined;

    const v2 = p2 ? 0 : base64Value(c2);
    const v3 = p3 ? 0 : base64Value(c3);
    if (v2 < 0 || v3 < 0) return undefined;

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[outPos++] = (triple >>> 16) & 0xff;
    if (!p2) out[outPos++] = (triple >>> 8) & 0xff;
    if (!p3) out[outPos++] = triple & 0xff;
  }

  return out;
};

/**
 * Verify a base64 IEEE P1363 `r||s` ECDSA P-256 / SHA-256 signature over the
 * UTF-8 bytes of `payload` under a `KeyDirectoryEntry`'s SPKI public key.
 *
 * Every refusal — foreign algorithm id, non-P-256 curve (e.g. secp256k1),
 * explicit curve parameters, malformed SPKI or base64, wrong signature length —
 * returns `false` rather than throwing.
 */
export const verifyEcdsaP256Claim = async (
  payload: string,
  signature: string,
  key: KeyDirectoryEntry,
): Promise<boolean> => {
  if (key.algorithm !== ATTESTATION_ALGORITHM_ECDSA_P256_SHA256_V1) return false;
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) return false;

  const spkiBytes = decodeStrictBase64(key.publicKeySpki);
  const sigBytes = decodeStrictBase64(signature);
  if (spkiBytes === undefined || sigBytes === undefined) return false;
  // IEEE P1363 r||s for P-256 is exactly 64 bytes (32 + 32).
  if (sigBytes.length !== 64) return false;

  try {
    const imported = await subtle.importKey(
      'spki',
      spkiBytes as BufferSource,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const data = new TextEncoder().encode(payload);
    return await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      imported,
      sigBytes as BufferSource,
      data as BufferSource,
    );
  } catch {
    return false;
  }
};

/**
 * Published `ecdsa-p256-sha256-v1` `ClaimVerifier` (mirrors `UiWitness.ecdsaP256`).
 */
export const ecdsaP256ClaimVerifier: ClaimVerifier<KeyDirectoryEntry> = {
  keyId: (key) => key.keyId,
  verify: verifyEcdsaP256Claim,
};
