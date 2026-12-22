import { NextResponse } from 'next/server';
import { getActivePublicJwk, type PublicEd25519Jwk } from '@/lib/attestation';

// Pinned production Ed25519 verification oracle public key (public half only — zero secrets)
const PINNED_ORACLE_JWK: PublicEd25519Jwk = {
  kty: 'OKP',
  crv: 'Ed25519',
  alg: 'EdDSA',
  use: 'sig',
  kid: 'nanoempire-oracle-2026-12-534e2329',
  x: 'U04jKcXPxAWHSusOVTA5LeMTxfHNxkcJS4Oxp7ttHNQ',
  public_key_hex: '534e2329c5cfc405874aeb0e5530392de313c5f1cdc647094b83b1a7bb6d1cd4',
  status: 'active',
  valid_from: '2026-12-22',
};

// Historical SkillProof Ed25519 public key for previously signed repo trust manifests
const HISTORICAL_SKILLPROOF_JWK: PublicEd25519Jwk = {
  kty: 'OKP',
  crv: 'Ed25519',
  alg: 'EdDSA',
  use: 'sig',
  kid: 'skillproof-2026-10',
  x: Buffer.from('69b8d23e35b02a04aa370924c8493781527179c9078bf85f77362b2fc1da3f82', 'hex').toString('base64url'),
  public_key_hex: '69b8d23e35b02a04aa370924c8493781527179c9078bf85f77362b2fc1da3f82',
  status: 'historical',
  valid_from: '2026-10-28',
};

export async function GET() {
  const active = getActivePublicJwk() || PINNED_ORACLE_JWK;
  const keys: PublicEd25519Jwk[] = [active];
  if (active.kid !== HISTORICAL_SKILLPROOF_JWK.kid) {
    keys.push(HISTORICAL_SKILLPROOF_JWK);
  }

  return NextResponse.json(
    {
      issuer: 'https://www.nanoempireai.com',
      organization: 'Nano Empire AI (Ontario Sole Proprietorship BIN 1001588531)',
      purpose:
        'Offline Ed25519 public key set (RFC 8037 OKP JWKS) for verifying X-Agent-Proof JWS receipts, /api/verify-deliverable attestations, ERC-8004 Validation Oracle verdicts, and SkillProof Trust Manifests.',
      erc8004_validation_oracle: true,
      rfc_compatibility: ['RFC-8037', 'RFC-7515', 'A2A-ESCROW-RFC-v0.1'],
      keys,
    },
    {
      status: 200,
      headers: {
        'Content-Type': 'application/jwk-set+json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=300',
      },
    },
  );
}
