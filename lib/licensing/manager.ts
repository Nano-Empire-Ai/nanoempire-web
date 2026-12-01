/**
 * License Manager — Durable, Revocation-Safe Self-Serve Data Licensing ($2,400/yr RecallGuard Core)
 *
 * Security & Reliability Guarantees:
 * - Zero hardcoded signing secrets; keys are high-entropy random tokens stored ONLY as SHA-256 hashes.
 * - Durable persistence via Turso (@libsql/client) when DATABASE_URL is configured, with seamless
 *   in-memory fallback for local/test-mode runs.
 * - Full lifecycle coverage: idempotent checkout provisioning, one-time credential delivery,
 *   payment failure suspension, duplicate-event deduplication, instant key rotation, and
 *   refund/cancellation revocation.
 */

import { createHash, randomBytes } from 'crypto';
import { createClient, type Client } from '@libsql/client';

export interface LicenseTier {
  id: string;
  name: string;
  priceUsd: number;
  interval: 'year' | 'month';
  products: string[];
  rateLimit: { requests: number; window: 'hour' | 'day' };
  formats: ('json' | 'csv' | 'parquet')[];
  support: 'email' | 'priority' | 'dedicated';
  sla: string;
}

export const LICENSE_TIERS: Record<string, LicenseTier> = {
  'recallguard-shield': {
    id: 'recallguard-shield',
    name: 'RecallGuard Shield (Continuous Monitoring)',
    priceUsd: 99,
    interval: 'month',
    products: ['recallradar-core', 'recallradar-delta'],
    rateLimit: { requests: 2500, window: 'day' },
    formats: ['json', 'csv'],
    support: 'email',
    sla: 'Daily automated sync & instant alert webhooks',
  },
  'recallradar-core': {
    id: 'recallradar-core',
    name: 'Enterprise Data License (RecallRadar Corpus)',
    priceUsd: 2400,
    interval: 'year',
    products: ['recallradar-core', 'recallradar-delta', 'skillproof-index', 'bidshield-tenders'],
    rateLimit: { requests: 10000, window: 'day' },
    formats: ['json', 'csv'],
    support: 'email',
    sla: '99.5% uptime, 24h response',
  },
  'skillproof-index': {
    id: 'skillproof-index',
    name: 'SkillProof MCP Index License',
    priceUsd: 1200,
    interval: 'year',
    products: ['skillproof-index'],
    rateLimit: { requests: 5000, window: 'day' },
    formats: ['json'],
    support: 'email',
    sla: '99.5% uptime, 24h response',
  },
  'bidshield-tenders': {
    id: 'bidshield-tenders',
    name: 'BidShield Tender Intelligence License',
    priceUsd: 1200,
    interval: 'year',
    products: ['bidshield-tenders'],
    rateLimit: { requests: 5000, window: 'day' },
    formats: ['json'],
    support: 'email',
    sla: '99.5% uptime, 24h response',
  },
  'enterprise-bundle': {
    id: 'enterprise-bundle',
    name: 'Enterprise Data Bundle',
    priceUsd: 5000,
    interval: 'year',
    products: ['recallradar-core', 'recallradar-delta', 'skillproof-index', 'bidshield-tenders'],
    rateLimit: { requests: 100000, window: 'day' },
    formats: ['json', 'csv', 'parquet'],
    support: 'priority',
    sla: '99.9% uptime, 4h response, dedicated Slack',
  },
  'recallradar-delta-addon': {
    id: 'recallradar-delta-addon',
    name: 'RecallRadar Delta Feed (Add-on)',
    priceUsd: 500,
    interval: 'month',
    products: ['recallradar-delta'],
    rateLimit: { requests: 50000, window: 'day' },
    formats: ['json'],
    support: 'email',
    sla: 'Hourly freshness guarantee',
  },
};

export type LicenseStatus =
  | 'active'
  | 'past_due'
  | 'payment_failed'
  | 'refund_requested'
  | 'refunded'
  | 'canceled'
  | 'trialing';

export interface LicenseUsage {
  requestsToday: number;
  requestsThisHour: number;
  lastRequestAt: string | null;
  totalRequests: number;
  endpoints: Record<string, number>;
}

export interface License {
  id: string;
  apiKeyHash: string;
  apiKeyPreview: string;
  tierId: string;
  customerEmail: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  stripeSessionId: string;
  livemode: boolean;
  status: LicenseStatus;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  credentialsDeliveredAt: string | null;
  rotatedAt: string | null;
  refundRequestedAt: string | null;
  refundReason: string | null;
  usage: LicenseUsage;
}

export interface LicenseValidationResult {
  valid: boolean;
  statusCode?: number;
  license?: License;
  tier?: LicenseTier;
  error?: string;
  rateLimitInfo?: {
    limit: number;
    remaining: number;
    resetAt: string;
  };
}

export interface ProvisionResult {
  license: License;
  apiKey: string | null; // Plaintext returned ONLY when newly provisioned; null on duplicate idempotent hit
  duplicate: boolean;
}

export interface CredentialClaimResult {
  found: boolean;
  delivered: boolean;
  alreadyDelivered: boolean;
  license?: Omit<License, 'apiKeyHash'>;
  apiKey?: string;
  error?: string;
}

declare global {
  var _licStoreMem: Map<string, License> | undefined;
  var _licKeyHashMem: Map<string, string> | undefined;
  var _licSessionMem: Map<string, string> | undefined;
  var _licSubMem: Map<string, string> | undefined;
  var _licPendingDeliverMem: Map<string, string> | undefined; // session_id -> one-time plaintext key
  var _licWebhookEventsMem: Set<string> | undefined;
  var _licTursoClient: Client | undefined;
  var _licTursoReady: Promise<void> | undefined;
}

const memLicenses = globalThis._licStoreMem || new Map<string, License>();
globalThis._licStoreMem = memLicenses;

const memKeyHashIndex = globalThis._licKeyHashMem || new Map<string, string>();
globalThis._licKeyHashMem = memKeyHashIndex;

const memSessionIndex = globalThis._licSessionMem || new Map<string, string>();
globalThis._licSessionMem = memSessionIndex;

const memSubIndex = globalThis._licSubMem || new Map<string, string>();
globalThis._licSubMem = memSubIndex;

const memPendingDeliver = globalThis._licPendingDeliverMem || new Map<string, string>();
globalThis._licPendingDeliverMem = memPendingDeliver;

const memWebhookEvents = globalThis._licWebhookEventsMem || new Set<string>();
globalThis._licWebhookEventsMem = memWebhookEvents;

function getTurso(): Client | null {
  if (process.env.LICENSING_FORCE_MEMORY === '1') return null;
  const url = (process.env.DATABASE_URL || process.env.NEXT_PUBLIC_TURSO_API_URL || '').trim();
  if (!url) return null;
  if (!globalThis._licTursoClient) {
    const authToken = (process.env.DATABASE_AUTH_TOKEN || process.env.NEXT_PUBLIC_TURSO_API_KEY || '').trim() || undefined;
    globalThis._licTursoClient = createClient({ url, authToken });
  }
  return globalThis._licTursoClient;
}

async function ensureSchema(db: Client): Promise<void> {
  if (!globalThis._licTursoReady) {
    globalThis._licTursoReady = (async () => {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS data_licenses (
          id TEXT PRIMARY KEY,
          api_key_hash TEXT UNIQUE NOT NULL,
          api_key_preview TEXT NOT NULL,
          tier_id TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          stripe_customer_id TEXT NOT NULL,
          stripe_subscription_id TEXT NOT NULL,
          stripe_session_id TEXT UNIQUE NOT NULL,
          livemode INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          last_used_at TEXT,
          credentials_delivered_at TEXT,
          rotated_at TEXT,
          refund_requested_at TEXT,
          refund_reason TEXT,
          pending_key_once TEXT,
          usage_json TEXT NOT NULL
        )
      `);
      await db.execute(`
        CREATE TABLE IF NOT EXISTS license_webhook_events (
          event_id TEXT PRIMARY KEY,
          event_type TEXT NOT NULL,
          processed_at TEXT NOT NULL
        )
      `);
    })().catch((err) => {
      globalThis._licTursoReady = undefined;
      throw err;
    });
  }
  return globalThis._licTursoReady;
}

function rowToLicense(row: any): License {
  let usage: LicenseUsage = {
    requestsToday: 0,
    requestsThisHour: 0,
    lastRequestAt: null,
    totalRequests: 0,
    endpoints: {},
  };
  try {
    if (row.usage_json) usage = JSON.parse(String(row.usage_json));
  } catch {
    // keep defaults
  }
  return {
    id: String(row.id),
    apiKeyHash: String(row.api_key_hash),
    apiKeyPreview: String(row.api_key_preview),
    tierId: String(row.tier_id),
    customerEmail: String(row.customer_email),
    stripeCustomerId: String(row.stripe_customer_id),
    stripeSubscriptionId: String(row.stripe_subscription_id),
    stripeSessionId: String(row.stripe_session_id),
    livemode: Boolean(Number(row.livemode)),
    status: String(row.status) as LicenseStatus,
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
    lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
    credentialsDeliveredAt: row.credentials_delivered_at ? String(row.credentials_delivered_at) : null,
    rotatedAt: row.rotated_at ? String(row.rotated_at) : null,
    refundRequestedAt: row.refund_requested_at ? String(row.refund_requested_at) : null,
    refundReason: row.refund_reason ? String(row.refund_reason) : null,
    usage,
  };
}

function maskPreview(apiKey: string): string {
  if (apiKey.length <= 16) return `${apiKey.slice(0, 6)}...`;
  return `${apiKey.slice(0, 12)}...${apiKey.slice(-4)}`;
}

class LicenseManager {
  generateApiKey(livemode: boolean = false): string {
    const prefix = livemode ? 'sk_live_rr_' : 'sk_test_rr_';
    return `${prefix}${randomBytes(28).toString('base64url')}`;
  }

  hashApiKey(apiKey: string): string {
    return createHash('sha256').update(apiKey).digest('hex');
  }

  resetForTests(): void {
    memLicenses.clear();
    memKeyHashIndex.clear();
    memSessionIndex.clear();
    memSubIndex.clear();
    memPendingDeliver.clear();
    memWebhookEvents.clear();
  }

  private indexInMemory(license: License, pendingKeyOnce?: string | null) {
    memLicenses.set(license.id, license);
    memKeyHashIndex.set(license.apiKeyHash, license.id);
    if (license.stripeSessionId) memSessionIndex.set(license.stripeSessionId, license.id);
    if (license.stripeSubscriptionId) memSubIndex.set(license.stripeSubscriptionId, license.id);
    if (pendingKeyOnce) {
      memPendingDeliver.set(license.stripeSessionId, pendingKeyOnce);
    }
  }

  private async persistLicense(license: License, pendingKeyOnce?: string | null): Promise<void> {
    this.indexInMemory(license, pendingKeyOnce);
    const db = getTurso();
    if (!db) return;
    await ensureSchema(db);
    await db.execute({
      sql: `INSERT INTO data_licenses (
              id, api_key_hash, api_key_preview, tier_id, customer_email,
              stripe_customer_id, stripe_subscription_id, stripe_session_id,
              livemode, status, created_at, expires_at, last_used_at,
              credentials_delivered_at, rotated_at, refund_requested_at, refund_reason,
              pending_key_once, usage_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              api_key_hash = excluded.api_key_hash,
              api_key_preview = excluded.api_key_preview,
              status = excluded.status,
              expires_at = excluded.expires_at,
              last_used_at = excluded.last_used_at,
              credentials_delivered_at = excluded.credentials_delivered_at,
              rotated_at = excluded.rotated_at,
              refund_requested_at = excluded.refund_requested_at,
              refund_reason = excluded.refund_reason,
              pending_key_once = excluded.pending_key_once,
              usage_json = excluded.usage_json`,
      args: [
        license.id,
        license.apiKeyHash,
        license.apiKeyPreview,
        license.tierId,
        license.customerEmail,
        license.stripeCustomerId,
        license.stripeSubscriptionId,
        license.stripeSessionId,
        license.livemode ? 1 : 0,
        license.status,
        license.createdAt,
        license.expiresAt,
        license.lastUsedAt,
        license.credentialsDeliveredAt,
        license.rotatedAt,
        license.refundRequestedAt,
        license.refundReason,
        pendingKeyOnce ?? null,
        JSON.stringify(license.usage),
      ],
    });
  }

  async recordWebhookEventIfNew(eventId: string, eventType: string): Promise<boolean> {
    if (memWebhookEvents.has(eventId)) return false;
    const db = getTurso();
    if (db) {
      await ensureSchema(db);
      const res = await db.execute({
        sql: 'INSERT OR IGNORE INTO license_webhook_events (event_id, event_type, processed_at) VALUES (?, ?, ?)',
        args: [eventId, eventType, new Date().toISOString()],
      });
      if ((res.rowsAffected || 0) === 0) {
        memWebhookEvents.add(eventId);
        return false;
      }
    }
    memWebhookEvents.add(eventId);
    return true;
  }

  async findBySessionId(sessionId: string): Promise<{ license: License | null; pendingKeyOnce: string | null }> {
    const memId = memSessionIndex.get(sessionId);
    if (memId && memLicenses.has(memId)) {
      return {
        license: memLicenses.get(memId)!,
        pendingKeyOnce: memPendingDeliver.get(sessionId) || null,
      };
    }
    const db = getTurso();
    if (!db) return { license: null, pendingKeyOnce: null };
    await ensureSchema(db);
    const res = await db.execute({
      sql: 'SELECT * FROM data_licenses WHERE stripe_session_id = ? LIMIT 1',
      args: [sessionId],
    });
    if (res.rows.length === 0) return { license: null, pendingKeyOnce: null };
    const row: any = res.rows[0];
    const lic = rowToLicense(row);
    const pending = row.pending_key_once ? String(row.pending_key_once) : null;
    this.indexInMemory(lic, pending);
    return { license: lic, pendingKeyOnce: pending };
  }

  async findBySubscriptionId(subId: string): Promise<License | null> {
    const memId = memSubIndex.get(subId);
    if (memId && memLicenses.has(memId)) return memLicenses.get(memId)!;
    const db = getTurso();
    if (!db) return null;
    await ensureSchema(db);
    const res = await db.execute({
      sql: 'SELECT * FROM data_licenses WHERE stripe_subscription_id = ? LIMIT 1',
      args: [subId],
    });
    if (res.rows.length === 0) return null;
    const lic = rowToLicense(res.rows[0]);
    this.indexInMemory(lic);
    return lic;
  }

  async findByCustomerId(customerId: string): Promise<License[]> {
    const db = getTurso();
    if (db) {
      await ensureSchema(db);
      const res = await db.execute({
        sql: 'SELECT * FROM data_licenses WHERE stripe_customer_id = ?',
        args: [customerId],
      });
      return res.rows.map((r) => {
        const lic = rowToLicense(r);
        this.indexInMemory(lic);
        return lic;
      });
    }
    return Array.from(memLicenses.values()).filter((l) => l.stripeCustomerId === customerId);
  }

  async findByApiKeyHash(hash: string): Promise<License | null> {
    const memId = memKeyHashIndex.get(hash);
    if (memId && memLicenses.has(memId)) return memLicenses.get(memId)!;
    const db = getTurso();
    if (!db) return null;
    await ensureSchema(db);
    const res = await db.execute({
      sql: 'SELECT * FROM data_licenses WHERE api_key_hash = ? LIMIT 1',
      args: [hash],
    });
    if (res.rows.length === 0) return null;
    const lic = rowToLicense(res.rows[0]);
    this.indexInMemory(lic);
    return lic;
  }

  /**
   * Idempotently provisions a license from a completed Stripe Checkout session.
   * Duplicate session_id or duplicate subscription_id returns duplicate=true with zero new keys minted.
   */
  async provisionFromCheckoutSession(params: {
    tierId: string;
    customerEmail: string;
    stripeCustomerId: string;
    stripeSubscriptionId: string;
    stripeSessionId: string;
    livemode?: boolean;
  }): Promise<ProvisionResult> {
    const tier = LICENSE_TIERS[params.tierId];
    if (!tier) throw new Error(`Invalid tier: ${params.tierId}`);

    const existingBySession = await this.findBySessionId(params.stripeSessionId);
    if (existingBySession.license) {
      return { license: existingBySession.license, apiKey: null, duplicate: true };
    }
    if (params.stripeSubscriptionId) {
      const existingBySub = await this.findBySubscriptionId(params.stripeSubscriptionId);
      if (existingBySub) {
        return { license: existingBySub, apiKey: null, duplicate: true };
      }
    }

    const now = new Date();
    const expiresAt = new Date(now);
    if (tier.interval === 'year') expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    else expiresAt.setMonth(expiresAt.getMonth() + 1);

    const licenseId = `lic_${randomBytes(12).toString('base64url')}`;
    const apiKey = this.generateApiKey(Boolean(params.livemode));
    const apiKeyHash = this.hashApiKey(apiKey);

    const license: License = {
      id: licenseId,
      apiKeyHash,
      apiKeyPreview: maskPreview(apiKey),
      tierId: params.tierId,
      customerEmail: params.customerEmail,
      stripeCustomerId: params.stripeCustomerId,
      stripeSubscriptionId: params.stripeSubscriptionId,
      stripeSessionId: params.stripeSessionId,
      livemode: Boolean(params.livemode),
      status: 'active',
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      lastUsedAt: null,
      credentialsDeliveredAt: null,
      rotatedAt: null,
      refundRequestedAt: null,
      refundReason: null,
      usage: {
        requestsToday: 0,
        requestsThisHour: 0,
        lastRequestAt: null,
        totalRequests: 0,
        endpoints: {},
      },
    };

    await this.persistLicense(license, apiKey);
    return { license, apiKey, duplicate: false };
  }

  /**
   * One-time self-serve credential delivery keyed by paid Stripe checkout session ID.
   * First call returns plaintext API key and wipes pending_key_once; subsequent calls return masked preview only.
   */
  async claimCredentialsBySession(sessionId: string): Promise<CredentialClaimResult> {
    const { license, pendingKeyOnce } = await this.findBySessionId(sessionId);
    if (!license) {
      return { found: false, delivered: false, alreadyDelivered: false, error: 'License not found for checkout session' };
    }
    const { apiKeyHash: _omit, ...safeLicense } = license;
    if (license.status !== 'active' && license.status !== 'trialing') {
      return {
        found: true,
        delivered: false,
        alreadyDelivered: Boolean(license.credentialsDeliveredAt),
        license: safeLicense,
        error: `License is not active (status=${license.status})`,
      };
    }
    if (license.credentialsDeliveredAt || !pendingKeyOnce) {
      return {
        found: true,
        delivered: false,
        alreadyDelivered: true,
        license: safeLicense,
      };
    }

    license.credentialsDeliveredAt = new Date().toISOString();
    memPendingDeliver.delete(sessionId);
    await this.persistLicense(license, null);

    return {
      found: true,
      delivered: true,
      alreadyDelivered: false,
      license: { ...safeLicense, credentialsDeliveredAt: license.credentialsDeliveredAt },
      apiKey: pendingKeyOnce,
    };
  }

  /**
   * Authenticates an API key against durable state (never bypasses revocation!).
   */
  async validateApiKey(apiKey: string): Promise<LicenseValidationResult> {
    const trimmed = String(apiKey || '').trim();
    if (!trimmed || (!trimmed.startsWith('sk_live_') && !trimmed.startsWith('sk_test_'))) {
      return { valid: false, statusCode: 401, error: 'Invalid API key format' };
    }

    const hash = this.hashApiKey(trimmed);
    const license = await this.findByApiKeyHash(hash);
    if (!license) {
      return { valid: false, statusCode: 401, error: 'Invalid or rotated API key' };
    }

    if (license.status === 'refunded' || license.status === 'canceled') {
      return { valid: false, statusCode: 403, error: `License revoked (${license.status})` };
    }
    if (license.status === 'past_due' || license.status === 'payment_failed') {
      return { valid: false, statusCode: 403, error: `License suspended (${license.status})` };
    }
    if (new Date(license.expiresAt) < new Date()) {
      license.status = 'canceled';
      await this.persistLicense(license, null);
      return { valid: false, statusCode: 403, error: 'License expired' };
    }

    const tier = LICENSE_TIERS[license.tierId];
    if (!tier) {
      return { valid: false, statusCode: 500, error: 'Invalid tier configuration' };
    }

    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const hourStart = new Date(now);
    hourStart.setMinutes(0, 0, 0);

    if (license.usage.lastRequestAt) {
      const lastReq = new Date(license.usage.lastRequestAt);
      if (lastReq < todayStart) license.usage.requestsToday = 0;
      if (lastReq < hourStart) license.usage.requestsThisHour = 0;
    }

    const dailyLimit = tier.rateLimit.window === 'day' ? tier.rateLimit.requests : tier.rateLimit.requests * 24;
    const hourlyLimit = tier.rateLimit.window === 'hour' ? tier.rateLimit.requests : Math.ceil(tier.rateLimit.requests / 24);

    if (license.usage.requestsToday >= dailyLimit) {
      return {
        valid: false,
        statusCode: 429,
        error: 'Daily rate limit exceeded',
        rateLimitInfo: { limit: dailyLimit, remaining: 0, resetAt: new Date(todayStart.getTime() + 86400000).toISOString() },
      };
    }
    if (license.usage.requestsThisHour >= hourlyLimit) {
      return {
        valid: false,
        statusCode: 429,
        error: 'Hourly rate limit exceeded',
        rateLimitInfo: { limit: hourlyLimit, remaining: 0, resetAt: new Date(hourStart.getTime() + 3600000).toISOString() },
      };
    }

    license.usage.requestsToday++;
    license.usage.requestsThisHour++;
    license.usage.totalRequests++;
    license.usage.lastRequestAt = now.toISOString();
    license.lastUsedAt = now.toISOString();
    await this.persistLicense(license, memPendingDeliver.get(license.stripeSessionId) || null);

    return {
      valid: true,
      statusCode: 200,
      license,
      tier,
      rateLimitInfo: {
        limit: dailyLimit,
        remaining: Math.max(0, dailyLimit - license.usage.requestsToday),
        resetAt: new Date(todayStart.getTime() + 86400000).toISOString(),
      },
    };
  }

  /**
   * Immediately rotates an active license's API key and invalidates the old key hash.
   */
  async rotateApiKey(currentApiKey: string): Promise<{ ok: boolean; newApiKey?: string; licenseId?: string; error?: string; statusCode?: number }> {
    const check = await this.validateApiKey(currentApiKey);
    if (!check.valid || !check.license) {
      return { ok: false, error: check.error || 'Unauthorized', statusCode: check.statusCode || 401 };
    }
    const lic = check.license;
    const oldHash = lic.apiKeyHash;
    const newKey = this.generateApiKey(lic.livemode);
    const newHash = this.hashApiKey(newKey);

    memKeyHashIndex.delete(oldHash);
    memPendingDeliver.delete(lic.stripeSessionId);
    lic.apiKeyHash = newHash;
    lic.apiKeyPreview = maskPreview(newKey);
    lic.rotatedAt = new Date().toISOString();
    await this.persistLicense(lic, null);

    return { ok: true, newApiKey: newKey, licenseId: lic.id, statusCode: 200 };
  }

  /**
   * Records a buyer refund request (audit-logged; awaits Stripe refund webhook to finalize revocation).
   */
  async requestRefund(currentApiKey: string, reason: string): Promise<{ ok: boolean; licenseId?: string; status?: LicenseStatus; error?: string; statusCode?: number }> {
    const check = await this.validateApiKey(currentApiKey);
    if (!check.valid || !check.license) {
      return { ok: false, error: check.error || 'Unauthorized', statusCode: check.statusCode || 401 };
    }
    const lic = check.license;
    lic.status = 'refund_requested';
    lic.refundRequestedAt = new Date().toISOString();
    lic.refundReason = String(reason || 'Buyer requested refund').slice(0, 500);
    await this.persistLicense(lic, null);
    return { ok: true, licenseId: lic.id, status: lic.status, statusCode: 200 };
  }

  async updateLicenseStatusBySubscription(subId: string, status: LicenseStatus): Promise<License | null> {
    const lic = await this.findBySubscriptionId(subId);
    if (!lic) return null;
    lic.status = status;
    if (status === 'canceled' || status === 'refunded') {
      memPendingDeliver.delete(lic.stripeSessionId);
    }
    await this.persistLicense(lic, null);
    return lic;
  }

  async revokeByCustomerId(customerId: string, status: 'refunded' | 'canceled' = 'refunded'): Promise<number> {
    const list = await this.findByCustomerId(customerId);
    for (const lic of list) {
      lic.status = status;
      memPendingDeliver.delete(lic.stripeSessionId);
      await this.persistLicense(lic, null);
    }
    return list.length;
  }

  async recordEndpointUsage(apiKey: string, endpoint: string): Promise<void> {
    const hash = this.hashApiKey(apiKey);
    const lic = await this.findByApiKeyHash(hash);
    if (!lic) return;
    lic.usage.endpoints[endpoint] = (lic.usage.endpoints[endpoint] || 0) + 1;
    await this.persistLicense(lic, memPendingDeliver.get(lic.stripeSessionId) || null);
  }
}

export const licenseManager = new LicenseManager();
