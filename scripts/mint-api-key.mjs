#!/usr/bin/env node
/**
 * Zero-DB Metered API & MCP Key Provisioner for Nano Empire AI.
 *
 * Usage:
 *   node scripts/mint-api-key.mjs --sub acme-corp --tier pilot_299 --days 30
 *
 * Reads NANOEMPIRE_API_KEY_SECRET (or ATTESTATION_ED25519_PRIVATE_KEY_PEM) from env.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';

const args = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const sub = getArg('--sub', '');
const tier = getArg('--tier', 'pilot_299');
const days = Number(getArg('--days', '30'));
const scopesArg = getArg('--scopes', 'verify,shred,mcp,a2a');
const customLimit = getArg('--limit', '');

const LIMITS = {
  pilot_299: 5000,
  pro_499: 25000,
  retainer_999: 100000,
  enterprise_2400: 250000,
};

if (!sub || !LIMITS[tier]) {
  console.error(
    'Usage: node scripts/mint-api-key.mjs --sub <customer_slug> --tier <pilot_299|pro_499|retainer_999|enterprise_2400> [--days 30] [--scopes verify,shred,mcp,a2a]',
  );
  process.exit(1);
}

const rawSecret =
  process.env.NANOEMPIRE_API_KEY_SECRET || process.env.ATTESTATION_ED25519_PRIVATE_KEY_PEM;
if (!rawSecret) {
  console.error('ERROR: Set NANOEMPIRE_API_KEY_SECRET or ATTESTATION_ED25519_PRIVATE_KEY_PEM in env before minting production keys.');
  process.exit(1);
}

const secret = createHash('sha256').update(`nanoempire-api-key-v1:${rawSecret}`).digest();
const nowSec = Math.floor(Date.now() / 1000);
const claims = {
  v: 1,
  kid: `key_${randomBytes(6).toString('hex')}`,
  sub,
  tier,
  scopes: scopesArg.split(',').map((s) => s.trim()).filter(Boolean),
  limit_per_day: customLimit ? Number(customLimit) : LIMITS[tier],
  iat: nowSec,
  exp: nowSec + Math.max(1, days) * 86400,
};

const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
const sigB64 = createHmac('sha256', secret).update(payloadB64).digest('base64url');
const apiKey = `ne_live_${payloadB64}.${sigB64}`;

console.log(
  JSON.stringify(
    {
      kid: claims.kid,
      sub: claims.sub,
      tier: claims.tier,
      scopes: claims.scopes,
      limit_per_day: claims.limit_per_day,
      expires_utc: new Date(claims.exp * 1000).toISOString(),
      api_key: apiKey,
      usage_headers: {
        rest: `Authorization: Bearer ${apiKey}`,
        alt: `X-API-Key: ${apiKey}`,
      },
    },
    null,
    2,
  ),
);
