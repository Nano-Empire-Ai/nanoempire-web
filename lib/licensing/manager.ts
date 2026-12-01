/**
 * License Manager — Durable, Revocation-Safe Self-Serve Data Licensing ($2,400/yr RecallGuard Core)
 *
 * Security & Reliability Guarantees:
 * - Zero hardcoded signing secrets; keys are high-entropy random tokens stored ONLY as SHA-256 hashes.
 * - Zero plaintext keys in Turso: keys are minted lazily and atomically on first POST /api/licensing/credentials claim.
 * - Multi-instance safe: when Turso (@libsql/client) is configured, ALL reads/writes/revocations go directly to Turso
 *   (never served from TTL-less in-memory Maps). Usage increments NEVER overwrite status or api_key_hash.
 * - Strictly locked pricing: only approved tiers (recallradar-core $2,400/yr) are enabled for self-serve checkout.
 */

import { createHash, randomBytes } from 'crypto';
import { createClient, type Client } from '@libsql/client';

export interface LicenseTier {
  id: string;
  name: string;
  priceUsd: number;
  interval: 'year' | 'month';
  approved: boolean;
  products: string[];
  rateLimit: { requests: number; window: 'hour' | 'day' };
  formats: ('json' | 'csv' | 'parquet')[];
  support: 'email' | 'priority' | 'dedicated';
  sla: string;
}

export const LICENSE_TIERS: Record<string, LicenseTier> = {
  'recallradar-core': {
    id: 'recallradar-core',
    name: 'Enterprise Data License (RecallRadar Corpus)',
    priceUsd: 2400,
    interval: 'year',
    approved: true,
    products: ['recallradar-core'],
    rateLimit: { requests: 10000, window: 'day' },
    formats: ['json', 'csv'],
    support: 'email',
    sla: '99.5% uptime, 24h response',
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
  var _licTursoClient: Client | undefined;
  var _licTursoReady: Promise<void> | undefined;
}

function getTursoUrlAndToken(): { url: string; authToken?: string } | null {
  if (process.env.LICENSING_FORCE_MEMORY === '1') return null;
  const url = (process.env.DATABASE_URL || process.env.NEXT_PUBLIC_TURSO_API_URL || '').trim();
  if (!url) return null;
  const authToken = (process.env.DATABASE_AUTH_TOKEN || process.env.NEXT_PUBLIC_TURSO_API_KEY || '').trim() || undefined;
  return { url, authToken };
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

export class LicenseManager {
  // In-memory store is used ONLY when Turso DATABASE_URL is unset (single-process local dev/test).
  private memLicenses = new Map<string, License>();
  private memKeyHashIndex = new Map<string, string>();
  private memSessionIndex = new Map<string, string>();
  private memSubIndex = new Map<string, string>();
  private memWebhookEvents = new Set<string>();
  private instanceDb: Client | null = null;
  private instanceReady: Promise<void> | undefined;
  private readonly useGlobalClient: boolean;

  constructor(useGlobalClient: boolean = true) {
    this.useGlobalClient = useGlobalClient;
  }

  private getDb(): Client | null {
    const cfg = getTursoUrlAndToken();
    if (!cfg) return null;
    if (this.useGlobalClient) {
      if (!globalThis._licTursoClient) {
        globalThis._licTursoClient = createClient({ url: cfg.url, authToken: cfg.authToken });
      }
      return globalThis._licTursoClient;
    }
    if (!this.instanceDb) {
      this.instanceDb = createClient({ url: cfg.url, authToken: cfg.authToken });
    }
    return this.instanceDb;
  }

  private async ensureSchema(db: Client): Promise<void> {
    const runInit = async () => {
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
    };

    if (this.useGlobalClient) {
      if (!globalThis._licTursoReady) {
        globalThis._licTursoReady = runInit().catch((err) => {
          globalThis._licTursoReady = undefined;
          throw err;
        });
      }
      return globalThis._licTursoReady;
    }

    if (!this.instanceReady) {
      this.instanceReady = runInit().catch((err) => {
        this.instanceReady = undefined;
        throw err;
      });
    }
    return this.instanceReady;
  }

  generateApiKey(livemode: boolean = false): string {
    const prefix = livemode ? 'sk_live_rr_' : 'sk_test_rr_';
    return `${prefix}${randomBytes(28).toString('base64url')}`;
  }

  hashApiKey(apiKey: string): string {
    return createHash('sha256').update(apiKey).digest('hex');
  }

  resetForTests(): void {
    this.memLicenses.clear();
    this.memKeyHashIndex.clear();
    this.memSessionIndex.clear();
    this.memSubIndex.clear();
    this.memWebhookEvents.clear();
    if (this.useGlobalClient) {
      globalThis._licTursoClient = undefined;
      globalThis._licTursoReady = undefined;
    } else {
      this.instanceDb = null;
      this.instanceReady = undefined;
    }
  }

  async isWebhookEventProcessed(eventId: string): Promise<boolean> {
    const db = this.getDb();
    if (db) {
      await this.ensureSchema(db);
      const res = await db.execute({
        sql: 'SELECT 1 FROM license_webhook_events WHERE event_id = ? LIMIT 1',
        args: [eventId],
      });
      return res.rows.length > 0;
    }
    return this.memWebhookEvents.has(eventId);
  }

  async markWebhookEventProcessed(eventId: string, eventType: string): Promise<void> {
    const db = this.getDb();
    if (db) {
      await this.ensureSchema(db);
      await db.execute({
        sql: 'INSERT OR IGNORE INTO license_webhook_events (event_id, event_type, processed_at) VALUES (?, ?, ?)',
        args: [eventId, eventType, new Date().toISOString()],
      });
      return;
    }
    this.memWebhookEvents.add(eventId);
  }

  async findBySessionId(sessionId: string): Promise<License | null> {
    const db = this.getDb();
    if (db) {
      await this.ensureSchema(db);
      const res = await db.execute({
        sql: 'SELECT * FROM data_licenses WHERE stripe_session_id = ? LIMIT 1',
        args: [sessionId],
      });
      return res.rows.length > 0 ? rowToLicense(res.rows[0]) : null;
    }
    const id = this.memSessionIndex.get(sessionId);
    return id ? this.memLicenses.get(id) || null : null;
  }

  async findBySubscriptionId(subId: string): Promise<License | null> {
    const db = this.getDb();
    if (db) {
      await this.ensureSchema(db);
      const res = await db.execute({
        sql: 'SELECT * FROM data_licenses WHERE stripe_subscription_id = ? LIMIT 1',
        args: [subId],
      });
      return res.rows.length > 0 ? rowToLicense(res.rows[0]) : null;
    }
    const id = this.memSubIndex.get(subId);
    return id ? this.memLicenses.get(id) || null : null;
  }

  async findByApiKeyHash(hash: string): Promise<License | null> {
    const db = this.getDb();
    if (db) {
      await this.ensureSchema(db);
      const res = await db.execute({
        sql: 'SELECT * FROM data_licenses WHERE api_key_hash = ? LIMIT 1',
        args: [hash],
      });
      return res.rows.length > 0 ? rowToLicense(res.rows[0]) : null;
    }
    const id = this.memKeyHashIndex.get(hash);
    return id ? this.memLicenses.get(id) || null : null;
  }

  /**
   * Idempotently provisions a license record from a paid Stripe Checkout session.
   * Zero plaintext keys are stored in the database; the API key is minted lazily on first claim.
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
    if (!tier || !tier.approved) throw new Error(`Tier not approved: ${params.tierId}`);

    const existingBySession = await this.findBySessionId(params.stripeSessionId);
    if (existingBySession) return { license: existingBySession, duplicate: true };
    if (params.stripeSubscriptionId) {
      const existingBySub = await this.findBySubscriptionId(params.stripeSubscriptionId);
      if (existingBySub) return { license: existingBySub, duplicate: true };
    }

    const now = new Date();
    const expiresAt = new Date(now);
    if (tier.interval === 'year') expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    else expiresAt.setMonth(expiresAt.getMonth() + 1);

    const licenseId = `lic_${randomBytes(12).toString('base64url')}`;
    const placeholderHash = `PENDING_CLAIM:${licenseId}`;

    const license: License = {
      id: licenseId,
      apiKeyHash: placeholderHash,
      apiKeyPreview: 'pending_first_claim',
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

    const db = this.getDb();
    if (db) {
      await this.ensureSchema(db);
      const ins = await db.execute({
        sql: `INSERT OR IGNORE INTO data_licenses (
                id, api_key_hash, api_key_preview, tier_id, customer_email,
                stripe_customer_id, stripe_subscription_id, stripe_session_id,
                livemode, status, created_at, expires_at, last_used_at,
                credentials_delivered_at, rotated_at, refund_requested_at, refund_reason, usage_json
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          null,
          null,
          null,
          null,
          null,
          JSON.stringify(license.usage),
        ],
      });
      if ((ins.rowsAffected || 0) === 0) {
        const winner = await this.findBySessionId(params.stripeSessionId);
        return { license: winner || license, duplicate: true };
      }
      return { license, duplicate: false };
    }

    this.memLicenses.set(license.id, license);
    this.memSessionIndex.set(license.stripeSessionId, license.id);
    if (license.stripeSubscriptionId) this.memSubIndex.set(license.stripeSubscriptionId, license.id);
    return { license, duplicate: false };
  }

  /**
   * Atomically mints and delivers the API key ONCE per paid checkout session.
   * Plaintext is never persisted; concurrent or repeat calls see alreadyDelivered=true.
   */
  async claimCredentialsBySession(sessionId: string): Promise<CredentialClaimResult> {
    const license = await this.findBySessionId(sessionId);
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
    if (license.credentialsDeliveredAt) {
      return {
        found: true,
        delivered: false,
        alreadyDelivered: true,
        license: safeLicense,
      };
    }

    const newApiKey = this.generateApiKey(license.livemode);
    const newHash = this.hashApiKey(newApiKey);
    const newPreview = maskPreview(newApiKey);
    const deliveredAt = new Date().toISOString();

    const db = this.getDb();
    if (db) {
      await this.ensureSchema(db);
      const upd = await db.execute({
        sql: `UPDATE data_licenses
              SET api_key_hash = ?, api_key_preview = ?, credentials_delivered_at = ?
              WHERE stripe_session_id = ? AND status IN ('active', 'trialing') AND credentials_delivered_at IS NULL`,
        args: [newHash, newPreview, deliveredAt, sessionId],
      });
      if ((upd.rowsAffected || 0) !== 1) {
        const latest = await this.findBySessionId(sessionId);
        const safeLatest = latest ? (({ apiKeyHash: _h, ...rest }) => rest)(latest) : safeLicense;
        return {
          found: true,
          delivered: false,
          alreadyDelivered: true,
          license: safeLatest,
        };
      }
      return {
        found: true,
        delivered: true,
        alreadyDelivered: false,
        license: { ...safeLicense, apiKeyPreview: newPreview, credentialsDeliveredAt: deliveredAt },
        apiKey: newApiKey,
      };
    }

    // In-memory atomic equivalent (single JS tick)
    license.apiKeyHash = newHash;
    license.apiKeyPreview = newPreview;
    license.credentialsDeliveredAt = deliveredAt;
    this.memKeyHashIndex.set(newHash, license.id);
    return {
      found: true,
      delivered: true,
      alreadyDelivered: false,
      license: { ...safeLicense, apiKeyPreview: newPreview, credentialsDeliveredAt: deliveredAt },
      apiKey: newApiKey,
    };
  }

  /**
   * Authenticates an API key against authoritative storage (never serves auth from stale cache
   * when Turso is configured, and NEVER overwrites status or api_key_hash on usage update).
   */
  async validateApiKey(apiKey: string): Promise<LicenseValidationResult> {
    const trimmed = String(apiKey || '').trim();
    if (!trimmed || (!trimmed.startsWith('sk_live_rr_') && !trimmed.startsWith('sk_test_rr_'))) {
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
      const db = this.getDb();
      if (db) {
        await db.execute({
          sql: `UPDATE data_licenses SET status = 'canceled' WHERE id = ? AND status IN ('active', 'trialing')`,
          args: [license.id],
        });
      } else {
        license.status = 'canceled';
      }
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

    const db = this.getDb();
    if (db) {
      // Targeted UPDATE ONLY on usage_json + last_used_at, gated on active/trialing/refund_requested (NEVER resurrects revoked/rotated keys!)
      const upd = await db.execute({
        sql: `UPDATE data_licenses
              SET usage_json = ?, last_used_at = ?
              WHERE id = ? AND api_key_hash = ? AND status IN ('active', 'trialing', 'refund_requested')`,
        args: [JSON.stringify(license.usage), license.lastUsedAt, license.id, hash],
      });
      if ((upd.rowsAffected || 0) === 0) {
        return { valid: false, statusCode: 403, error: 'License revoked or rotated during validation' };
      }
    }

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
   * Immediately rotates an active license's API key and invalidates the old key hash atomically.
   * Rejects rotation when status is refund_requested, refunded, canceled, or past_due.
   */
  async rotateApiKey(currentApiKey: string): Promise<{ ok: boolean; newApiKey?: string; licenseId?: string; error?: string; statusCode?: number }> {
    const check = await this.validateApiKey(currentApiKey);
    if (!check.valid || !check.license) {
      return { ok: false, error: check.error || 'Unauthorized', statusCode: check.statusCode || 401 };
    }
    const lic = check.license;
    if (lic.status === 'refund_requested') {
      return { ok: false, error: 'Cannot rotate API key while refund request is pending', statusCode: 403 };
    }

    const oldHash = lic.apiKeyHash;
    const newKey = this.generateApiKey(lic.livemode);
    const newHash = this.hashApiKey(newKey);
    const newPreview = maskPreview(newKey);
    const rotatedAt = new Date().toISOString();

    const db = this.getDb();
    if (db) {
      const upd = await db.execute({
        sql: `UPDATE data_licenses
              SET api_key_hash = ?, api_key_preview = ?, rotated_at = ?
              WHERE id = ? AND api_key_hash = ? AND status IN ('active', 'trialing')`,
        args: [newHash, newPreview, rotatedAt, lic.id, oldHash],
      });
      if ((upd.rowsAffected || 0) !== 1) {
        return { ok: false, error: 'License state changed concurrently; rotation rejected', statusCode: 409 };
      }
      return { ok: true, newApiKey: newKey, licenseId: lic.id, statusCode: 200 };
    }

    this.memKeyHashIndex.delete(oldHash);
    lic.apiKeyHash = newHash;
    lic.apiKeyPreview = newPreview;
    lic.rotatedAt = rotatedAt;
    this.memKeyHashIndex.set(newHash, lic.id);
    return { ok: true, newApiKey: newKey, licenseId: lic.id, statusCode: 200 };
  }

  async requestRefund(currentApiKey: string, reason: string): Promise<{ ok: boolean; licenseId?: string; status?: LicenseStatus; error?: string; statusCode?: number }> {
    const check = await this.validateApiKey(currentApiKey);
    if (!check.valid || !check.license) {
      return { ok: false, error: check.error || 'Unauthorized', statusCode: check.statusCode || 401 };
    }
    const lic = check.license;
    const requestedAt = new Date().toISOString();
    const safeReason = String(reason || 'Buyer requested refund').slice(0, 500);

    const db = this.getDb();
    if (db) {
      await db.execute({
        sql: `UPDATE data_licenses
              SET status = 'refund_requested', refund_requested_at = ?, refund_reason = ?
              WHERE id = ? AND status IN ('active', 'trialing', 'refund_requested')`,
        args: [requestedAt, safeReason, lic.id],
      });
    } else {
      lic.status = 'refund_requested';
      lic.refundRequestedAt = requestedAt;
      lic.refundReason = safeReason;
    }

    return { ok: true, licenseId: lic.id, status: 'refund_requested', statusCode: 200 };
  }

  async updateLicenseStatusBySubscription(subId: string, status: LicenseStatus): Promise<License | null> {
    const db = this.getDb();
    if (db) {
      await this.ensureSchema(db);
      const upd = await db.execute({
        sql: 'UPDATE data_licenses SET status = ? WHERE stripe_subscription_id = ?',
        args: [status, subId],
      });
      if ((upd.rowsAffected || 0) === 0) return null;
      return this.findBySubscriptionId(subId);
    }
    const lic = await this.findBySubscriptionId(subId);
    if (!lic) return null;
    lic.status = status;
    return lic;
  }

  async revokeByCustomerId(customerId: string, status: 'refunded' | 'canceled' = 'refunded'): Promise<number> {
    const db = this.getDb();
    if (db) {
      await this.ensureSchema(db);
      const upd = await db.execute({
        sql: 'UPDATE data_licenses SET status = ? WHERE stripe_customer_id = ?',
        args: [status, customerId],
      });
      return Number(upd.rowsAffected || 0);
    }
    let count = 0;
    for (const lic of this.memLicenses.values()) {
      if (lic.stripeCustomerId === customerId) {
        lic.status = status;
        count++;
      }
    }
    return count;
  }

  async recordEndpointUsage(apiKey: string, endpoint: string): Promise<void> {
    const hash = this.hashApiKey(apiKey);
    const lic = await this.findByApiKeyHash(hash);
    if (!lic) return;
    lic.usage.endpoints[endpoint] = (lic.usage.endpoints[endpoint] || 0) + 1;
    const db = this.getDb();
    if (db) {
      await db.execute({
        sql: `UPDATE data_licenses SET usage_json = ? WHERE id = ? AND api_key_hash = ?`,
        args: [JSON.stringify(lic.usage), lic.id, hash],
      });
    }
  }
}

export const licenseManager = new LicenseManager(true);
