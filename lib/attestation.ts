import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  KeyObject,
  sign,
  verify,
} from 'crypto';

/**
 * Shared Ed25519 attestation & RFC 8037 EdDSA JWS signer.
 *
 * If ATTESTATION_ED25519_PRIVATE_KEY_PEM is set (Vercel env), every receipt and
 * X-Agent-Proof compact JWS is signed with that pinned production key, whose
 * public JWK is published live at /.well-known/jwks.json (and mirrored in
 * /.well-known/skillproof-pubkey.json) so any agent, escrow arbiter, or
 * ERC-8004 validator can verify receipts offline with zero platform lock-in.
 *
 * If it is NOT set (e.g., local dev), we fall back to an ephemeral per-request
 * key and label the receipt `key_binding: "ephemeral_unanchored"`.
 */
export type AttestationKeyBinding = 'pinned_published' | 'ephemeral_unanchored';

export const JWKS_URI = 'https://www.nanoempireai.com/.well-known/jwks.json';

// SPKI DER prefix for a 32-byte raw Ed25519 public key (RFC 8410)
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export interface PublicEd25519Jwk {
  kty: 'OKP';
  crv: 'Ed25519';
  alg: 'EdDSA';
  use: 'sig';
  kid: string;
  x: string;
  public_key_hex: string;
  status: 'active' | 'historical';
  valid_from: string;
}

let cached: {
  priv: KeyObject;
  pubHex: string;
  xB64u: string;
  kid: string;
  binding: AttestationKeyBinding;
} | null = null;

function loadKey() {
  if (cached) return cached;
  const pem = process.env.ATTESTATION_ED25519_PRIVATE_KEY_PEM?.replace(/\\n/g, '\n');
  if (pem && pem.includes('PRIVATE KEY')) {
    const priv = createPrivateKey(pem);
    const rawPub = createPublicKey(priv).export({ type: 'spki', format: 'der' }).subarray(-32);
    const pubHex = rawPub.toString('hex');
    const xB64u = rawPub.toString('base64url');
    const kid = `nanoempire-oracle-2026-12-${pubHex.slice(0, 8)}`;
    cached = { priv, pubHex, xB64u, kid, binding: 'pinned_published' };
    return cached;
  }
  return null;
}

export function getActivePublicJwk(): PublicEd25519Jwk | null {
  const pinned = loadKey();
  if (!pinned) return null;
  return {
    kty: 'OKP',
    crv: 'Ed25519',
    alg: 'EdDSA',
    use: 'sig',
    kid: pinned.kid,
    x: pinned.xB64u,
    public_key_hex: pinned.pubHex,
    status: 'active',
    valid_from: '2026-12-22',
  };
}

export function signAttestation(payload: Buffer): {
  algorithm: 'Ed25519';
  kid: string;
  public_key_hex: string;
  signature_hex: string;
  key_binding: AttestationKeyBinding;
  jwks_uri: string | null;
  verification_key_url: string | null;
} {
  const pinned = loadKey();
  if (pinned) {
    return {
      algorithm: 'Ed25519',
      kid: pinned.kid,
      public_key_hex: pinned.pubHex,
      signature_hex: sign(null, payload, pinned.priv).toString('hex'),
      key_binding: pinned.binding,
      jwks_uri: JWKS_URI,
      verification_key_url: JWKS_URI,
    };
  }
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pubHex = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
  return {
    algorithm: 'Ed25519',
    kid: `ephemeral-${pubHex.slice(0, 8)}`,
    public_key_hex: pubHex,
    signature_hex: sign(null, payload, privateKey).toString('hex'),
    key_binding: 'ephemeral_unanchored',
    jwks_uri: null,
    verification_key_url: null,
  };
}

export function signCompactJws(claims: Record<string, unknown>): {
  jws: string;
  alg: 'EdDSA';
  kid: string;
  public_key_hex: string;
  key_binding: AttestationKeyBinding;
  jwks_uri: string | null;
} {
  const pinned = loadKey();
  let priv: KeyObject;
  let pubHex: string;
  let kid: string;
  let key_binding: AttestationKeyBinding;
  let jwks_uri: string | null;

  if (pinned) {
    priv = pinned.priv;
    pubHex = pinned.pubHex;
    kid = pinned.kid;
    key_binding = pinned.binding;
    jwks_uri = JWKS_URI;
  } else {
    const kp = generateKeyPairSync('ed25519');
    priv = kp.privateKey;
    pubHex = kp.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
    kid = `ephemeral-${pubHex.slice(0, 8)}`;
    key_binding = 'ephemeral_unanchored';
    jwks_uri = null;
  }

  const headerB64 = Buffer.from(
    JSON.stringify({ alg: 'EdDSA', typ: 'avp+jwt', kid }),
    'utf8',
  ).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigB64 = sign(null, Buffer.from(signingInput, 'utf8'), priv).toString('base64url');

  return {
    jws: `${signingInput}.${sigB64}`,
    alg: 'EdDSA',
    kid,
    public_key_hex: pubHex,
    key_binding,
    jwks_uri,
  };
}

export function verifyCompactJws(jws: string, publicKeyHex: string): {
  valid: boolean;
  header?: Record<string, unknown>;
  payload?: Record<string, unknown>;
} {
  const parts = String(jws || '').split('.');
  if (parts.length !== 3) return { valid: false };
  const [h, p, s] = parts;
  try {
    const rawPub = Buffer.from(publicKeyHex, 'hex');
    if (rawPub.length !== 32) return { valid: false };
    const pubKey = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, rawPub]),
      format: 'der',
      type: 'spki',
    });
    const ok = verify(null, Buffer.from(`${h}.${p}`, 'utf8'), pubKey, Buffer.from(s, 'base64url'));
    if (!ok) return { valid: false };
    return {
      valid: true,
      header: JSON.parse(Buffer.from(h, 'base64url').toString('utf8')),
      payload: JSON.parse(Buffer.from(p, 'base64url').toString('utf8')),
    };
  } catch {
    return { valid: false };
  }
}
