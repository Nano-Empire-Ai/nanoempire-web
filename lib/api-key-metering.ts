import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';

export type MeteredTier = 'sandbox' | 'pilot_299' | 'pro_499' | 'retainer_999' | 'enterprise_2400';

export type MeteredScope = 'verify' | 'shred' | 'mcp' | 'a2a';

export interface ApiKeyClaims {
  v: 1;
  kid: string;
  sub: string;
  tier: Exclude<MeteredTier, 'sandbox'>;
  scopes: MeteredScope[];
  limit_per_day: number;
  iat: number;
  exp: number;
}

export interface MeteringResult {
  ok: boolean;
  status: 200 | 401 | 403 | 429;
  error?: string;
  tier: MeteredTier;
  key_id: string | null;
  subject: string | null;
  limit: number;
  used: number;
  remaining: number;
  reset_utc: string;
  upgrade_url: string;
  is_paid: boolean;
}

export const TIER_DAILY_LIMITS: Record<MeteredTier, Record<MeteredScope, number>> = {
  sandbox: { verify: 25, shred: 5, mcp: 100, a2a: 25 },
  pilot_299: { verify: 5000, shred: 500, mcp: 10000, a2a: 5000 },
  pro_499: { verify: 25000, shred: 2500, mcp: 50000, a2a: 25000 },
  retainer_999: { verify: 100000, shred: 10000, mcp: 200000, a2a: 100000 },
  enterprise_2400: { verify: 250000, shred: 25000, mcp: 500000, a2a: 250000 },
};

const KEY_PREFIX = 'ne_live_';
const MAX_BUCKETS = 10000;
const dailyUsage = new Map<string, number>();

function resolveSigningSecret(overrideSecret?: string): Buffer {
  const raw =
    overrideSecret ||
    process.env.NANOEMPIRE_API_KEY_SECRET ||
    process.env.ATTESTATION_ED25519_PRIVATE_KEY_PEM ||
    'nanoempire-dev-local-fallback-key';
  return createHash('sha256').update(`nanoempire-api-key-v1:${raw}`).digest();
}

export function mintApiKey(
  claims: Omit<ApiKeyClaims, 'v' | 'iat' | 'limit_per_day'> & { iat?: number; limit_per_day?: number },
  overrideSecret?: string,
): string {
  const iat = claims.iat ?? Math.floor(Date.now() / 1000);
  const fullClaims: ApiKeyClaims = {
    v: 1,
    kid: claims.kid,
    sub: claims.sub,
    tier: claims.tier,
    scopes: claims.scopes,
    limit_per_day: claims.limit_per_day ?? TIER_DAILY_LIMITS[claims.tier].verify,
    iat,
    exp: claims.exp,
  };
  const payloadB64 = Buffer.from(JSON.stringify(fullClaims), 'utf8').toString('base64url');
  const sigB64 = createHmac('sha256', resolveSigningSecret(overrideSecret))
    .update(payloadB64)
    .digest('base64url');
  return `${KEY_PREFIX}${payloadB64}.${sigB64}`;
}

export function verifyApiKey(
  rawKey: string,
  overrideSecret?: string,
  nowSec = Math.floor(Date.now() / 1000),
): { valid: true; claims: ApiKeyClaims } | { valid: false; reason: string } {
  if (!rawKey || !rawKey.startsWith(KEY_PREFIX)) {
    return { valid: false, reason: 'Invalid API key prefix (expected ne_live_)' };
  }
  const body = rawKey.slice(KEY_PREFIX.length);
  const dot = body.indexOf('.');
  if (dot <= 0 || dot === body.length - 1) {
    return { valid: false, reason: 'Malformed API key format' };
  }
  const payloadB64 = body.slice(0, dot);
  const sigB64 = body.slice(dot + 1);
  const expectedSig = createHmac('sha256', resolveSigningSecret(overrideSecret))
    .update(payloadB64)
    .digest('base64url');

  const gotBuf = Buffer.from(sigB64, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (gotBuf.length !== expBuf.length || !timingSafeEqual(gotBuf, expBuf)) {
    return { valid: false, reason: 'Invalid API key signature' };
  }

  let claims: ApiKeyClaims;
  try {
    claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as ApiKeyClaims;
  } catch {
    return { valid: false, reason: 'Corrupt API key payload' };
  }

  if (claims.v !== 1 || !claims.sub || !claims.tier || !Array.isArray(claims.scopes)) {
    return { valid: false, reason: 'Incomplete API key claims' };
  }
  if (typeof claims.exp === 'number' && claims.exp > 0 && nowSec > claims.exp) {
    return { valid: false, reason: 'API key expired' };
  }
  return { valid: true, claims };
}

export function extractApiKeyFromRequest(req: NextRequest): string | null {
  const xApiKey = req.headers.get('x-api-key')?.trim();
  if (xApiKey) return xApiKey;
  const auth = req.headers.get('authorization')?.trim();
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token.startsWith(KEY_PREFIX)) return token;
  }
  return null;
}

function nextUtcMidnightIso(now: Date): string {
  const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  return tomorrow.toISOString();
}

function getCallerIdentityHash(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'anonymous';
  const ip = xff.split(',')[0].trim() || 'anonymous';
  return createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

export function meterRequest(
  req: NextRequest,
  scope: MeteredScope,
  options?: { upgradeUrl?: string; overrideSecret?: string; now?: Date },
): MeteringResult {
  const now = options?.now ?? new Date();
  const dayKey = now.toISOString().slice(0, 10);
  const resetUtc = nextUtcMidnightIso(now);
  const upgradeUrl =
    options?.upgradeUrl ||
    process.env.NEXT_PUBLIC_DELIVERABLE_GATE_STRIPE_URL ||
    'https://www.nanoempireai.com/verify#founding-pilot';

  const rawKey = extractApiKeyFromRequest(req);

  if (rawKey) {
    const verified = verifyApiKey(rawKey, options?.overrideSecret, Math.floor(now.getTime() / 1000));
    if (!verified.valid) {
      return {
        ok: false,
        status: 401,
        error: verified.reason,
        tier: 'sandbox',
        key_id: null,
        subject: null,
        limit: 0,
        used: 0,
        remaining: 0,
        reset_utc: resetUtc,
        upgrade_url: upgradeUrl,
        is_paid: false,
      };
    }
    const { claims } = verified;
    if (!claims.scopes.includes(scope)) {
      return {
        ok: false,
        status: 403,
        error: `API key missing required scope: ${scope}`,
        tier: claims.tier,
        key_id: claims.kid,
        subject: claims.sub,
        limit: 0,
        used: 0,
        remaining: 0,
        reset_utc: resetUtc,
        upgrade_url: upgradeUrl,
        is_paid: true,
      };
    }
    const limit = Math.max(1, claims.limit_per_day || TIER_DAILY_LIMITS[claims.tier][scope]);
    const bucketKey = `key:${claims.kid}:${scope}:${dayKey}`;
    const nextCount = incrementBucket(bucketKey);
    const remaining = Math.max(0, limit - nextCount);
    if (nextCount > limit) {
      return {
        ok: false,
        status: 429,
        error: `Daily quota exceeded for ${claims.tier} key (${limit}/${scope}/day). Resets at ${resetUtc}.`,
        tier: claims.tier,
        key_id: claims.kid,
        subject: claims.sub,
        limit,
        used: nextCount,
        remaining: 0,
        reset_utc: resetUtc,
        upgrade_url: upgradeUrl,
        is_paid: true,
      };
    }
    return {
      ok: true,
      status: 200,
      tier: claims.tier,
      key_id: claims.kid,
      subject: claims.sub,
      limit,
      used: nextCount,
      remaining,
      reset_utc: resetUtc,
      upgrade_url: upgradeUrl,
      is_paid: true,
    };
  }

  // Unauthenticated sandbox tier
  const limit = TIER_DAILY_LIMITS.sandbox[scope];
  const callerHash = getCallerIdentityHash(req);
  const bucketKey = `sbx:${callerHash}:${scope}:${dayKey}`;
  const nextCount = incrementBucket(bucketKey);
  const remaining = Math.max(0, limit - nextCount);
  if (nextCount > limit) {
    return {
      ok: false,
      status: 429,
      error: `Sandbox daily quota exceeded (${limit} ${scope} calls/day). Upgrade to a metered Founding Pilot API/MCP key ($299/mo, 5,000 calls/day).`,
      tier: 'sandbox',
      key_id: null,
      subject: null,
      limit,
      used: nextCount,
      remaining: 0,
      reset_utc: resetUtc,
      upgrade_url: upgradeUrl,
      is_paid: false,
    };
  }
  return {
    ok: true,
    status: 200,
    tier: 'sandbox',
    key_id: null,
    subject: null,
    limit,
    used: nextCount,
    remaining,
    reset_utc: resetUtc,
    upgrade_url: upgradeUrl,
    is_paid: false,
  };
}

function incrementBucket(key: string): number {
  if (dailyUsage.size >= MAX_BUCKETS) {
    const oldest = dailyUsage.keys().next().value;
    if (oldest) dailyUsage.delete(oldest);
  }
  const count = (dailyUsage.get(key) ?? 0) + 1;
  dailyUsage.set(key, count);
  return count;
}

export function resetMeteringBucketsForTest(): void {
  dailyUsage.clear();
}

export function attachMeteringHeaders(res: NextResponse, meter: MeteringResult): NextResponse {
  res.headers.set('X-Metered-Tier', meter.tier);
  res.headers.set('X-RateLimit-Limit', String(meter.limit));
  res.headers.set('X-RateLimit-Remaining', String(meter.remaining));
  res.headers.set('X-RateLimit-Reset', meter.reset_utc);
  if (!meter.is_paid) {
    res.headers.set('X-Upgrade-Url', meter.upgrade_url);
  }
  const existing = res.headers.get('Access-Control-Expose-Headers') || '';
  const extra = ['X-Metered-Tier', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset', 'X-Upgrade-Url'];
  const merged = new Set(
    existing
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  for (const h of extra) merged.add(h);
  res.headers.set('Access-Control-Expose-Headers', Array.from(merged).join(', '));
  return res;
}
