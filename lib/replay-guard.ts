import { createClient, type Client } from '@libsql/client';

/**
 * Durable + in-flight replay protection for x402 EIP-3009 nonces and Stripe Checkout/PI receipts.
 * Uses Turso (@libsql/client) when DATABASE_URL is configured (atomic PRIMARY KEY insert),
 * with a bounded in-memory Set + in-flight mutex preventing same-instance TOCTOU races.
 */

const MAX_MEM_KEYS = 25000;

export class ReplayStorageError extends Error {
  readonly cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'ReplayStorageError';
    this.cause = cause;
  }
}

declare global {
  var _x402ConsumedMem: Set<string> | undefined;
  var _x402InFlightMem: Set<string> | undefined;
  var _x402TursoClient: Client | undefined;
  var _x402TursoReady: Promise<void> | undefined;
}

const memConsumed = globalThis._x402ConsumedMem || new Set<string>();
globalThis._x402ConsumedMem = memConsumed;

const memInFlight = globalThis._x402InFlightMem || new Set<string>();
globalThis._x402InFlightMem = memInFlight;

function getTurso(): Client | null {
  const url = (process.env.DATABASE_URL || process.env.NEXT_PUBLIC_TURSO_API_URL || '').trim();
  if (!url) return null;
  if (!globalThis._x402TursoClient) {
    const authToken = (process.env.DATABASE_AUTH_TOKEN || process.env.NEXT_PUBLIC_TURSO_API_KEY || '').trim() || undefined;
    globalThis._x402TursoClient = createClient({ url, authToken });
  }
  return globalThis._x402TursoClient;
}

async function ensureTable(client: Client): Promise<void> {
  if (!globalThis._x402TursoReady) {
    globalThis._x402TursoReady = client
      .execute(
        `CREATE TABLE IF NOT EXISTS x402_consumed_receipts (
           receipt_key TEXT PRIMARY KEY,
           endpoint TEXT NOT NULL,
           created_at TEXT NOT NULL
         )`
      )
      .then(() => undefined)
      .catch((err) => {
        // Clear cached promise so transient DB failures can recover on next request
        globalThis._x402TursoReady = undefined;
        throw err;
      });
  }
  return globalThis._x402TursoReady;
}

function recordMem(key: string) {
  if (memConsumed.size >= MAX_MEM_KEYS) {
    const oldest = memConsumed.values().next().value;
    if (oldest) memConsumed.delete(oldest);
  }
  memConsumed.add(key);
}

export function acquireInFlightLock(key: string): boolean {
  if (memConsumed.has(key) || memInFlight.has(key)) return false;
  memInFlight.add(key);
  return true;
}

export function releaseInFlightLock(key: string): void {
  memInFlight.delete(key);
}

export async function isReceiptConsumed(key: string): Promise<boolean> {
  if (memConsumed.has(key)) return true;
  const db = getTurso();
  if (!db) return false;
  try {
    await ensureTable(db);
    const res = await db.execute({
      sql: 'SELECT 1 FROM x402_consumed_receipts WHERE receipt_key = ? LIMIT 1',
      args: [key],
    });
    if (res.rows.length > 0) {
      recordMem(key);
      return true;
    }
    return false;
  } catch (err) {
    // Fail-closed BEFORE settlement: callers must return 503 and NOT call /settle
    throw new ReplayStorageError('Durable replay protection read failed', err);
  }
}

/**
 * Atomically marks a payment receipt consumed.
 * Returns false if already consumed (genuine replay detected).
 * Throws ReplayStorageError if durable storage fails unexpectedly (callers decide whether to record in-memory).
 */
export async function consumeReceiptAtomically(key: string, endpoint: string): Promise<boolean> {
  if (memConsumed.has(key)) return false;
  const db = getTurso();
  if (db) {
    try {
      await ensureTable(db);
      const res = await db.execute({
        sql: 'INSERT OR IGNORE INTO x402_consumed_receipts (receipt_key, endpoint, created_at) VALUES (?, ?, ?)',
        args: [key, endpoint, new Date().toISOString()],
      });
      if ((res.rowsAffected || 0) === 0) {
        recordMem(key);
        return false;
      }
      recordMem(key);
      return true;
    } catch (err) {
      throw new ReplayStorageError('Durable replay protection write failed', err);
    }
  }
  recordMem(key);
  return true;
}

export function markReceiptConsumedInMemory(key: string): void {
  recordMem(key);
}
