import { recoverTypedDataAddress } from 'viem';

export const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;
export const DEFAULT_PAY_TO = '0x90E23A7b6F6494A879d05DDC4278D0e55Dec1e01' as const;
export const DEFAULT_FACILITATOR = 'https://facilitator.payai.network';
export const BASE_CHAIN_ID = 8453;
export const MAX_PAYMENT_HEADER_BYTES = 8192;

const ZERO_ADDR = '0x0000000000000000000000000000000000000000';
const UINT256_MAX = (BigInt(1) << BigInt(256)) - BigInt(1);
// EIP-2 / Circle Base USDC ECRecover.sol canonical low-s upper bound (secp256k1n / 2)
const SECP256K1_HALF_N = BigInt('0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0');
const DEFAULT_EXPIRY_BUFFER_SEC = 5;

const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const SIG_RE = /^0x[0-9a-fA-F]{130}$/;
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const CANONICAL_UINT_RE = /^(0|[1-9]\d{0,77})$/;

const EIP3009_TYPES = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
} as const;

export interface X402Requirements {
  scheme: 'exact';
  network: 'base';
  maxAmountRequired: string;
  resource: string;
  description: string;
  mimeType: string;
  payTo: string;
  maxTimeoutSeconds: number;
  asset: string;
  extra: { name: string; version: string };
}

export interface X402RequirementsV2Accept {
  scheme: 'exact';
  network: 'eip155:8453';
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: { name: string; version: string };
}

export interface Eip3009VerifyResult {
  ok: boolean;
  code?: string;
  reason?: string;
  payer?: string | null;
  amount?: string;
  nonceKey?: string;
  x402Version?: 1 | 2;
}

export function resolvePayTo(): `0x${string}` {
  const envVal = (process.env.X402_PAY_TO || process.env.EMPIRE_TREASURY_WALLET || '').trim();
  return (ADDR_RE.test(envVal) ? envVal : DEFAULT_PAY_TO) as `0x${string}`;
}

export function resolveFacilitatorUrl(): string {
  return (process.env.X402_FACILITATOR_URL || DEFAULT_FACILITATOR).trim().replace(/\/+$/, '');
}

export function buildFacilitatorHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const apiKey = (process.env.X402_FACILITATOR_API_KEY || '').trim();
  if (apiKey) {
    headers.Authorization = apiKey.startsWith('Bearer ') ? apiKey : `Bearer ${apiKey}`;
  }
  return headers;
}

function parseCanonicalUint256(raw: unknown): bigint | null {
  const s = String(raw ?? '').trim();
  if (!CANONICAL_UINT_RE.test(s)) return null;
  const v = BigInt(s);
  return v <= UINT256_MAX ? v : null;
}

export function decodeXPaymentHeader(header: string | null): any | null {
  if (!header || header.length > MAX_PAYMENT_HEADER_BYTES) return null;
  try {
    const obj = JSON.parse(Buffer.from(header, 'base64').toString('utf8'));
    return obj && typeof obj === 'object' ? obj : null;
  } catch {
    return null;
  }
}

export async function verifyEip3009Locally(
  paymentPayload: any,
  reqs: X402Requirements,
  nowSec = Math.floor(Date.now() / 1000),
  expiryBufferSec = DEFAULT_EXPIRY_BUFFER_SEC
): Promise<Eip3009VerifyResult> {
  if (!paymentPayload || typeof paymentPayload !== 'object') {
    return { ok: false, code: 'malformed_payload', reason: 'Invalid payment payload' };
  }
  const version = Number(paymentPayload.x402Version);
  if (version !== 1 && version !== 2) {
    return { ok: false, code: 'unsupported_version', reason: 'Expected x402Version 1 or 2' };
  }
  if (version === 1) {
    if (paymentPayload.scheme !== 'exact' || paymentPayload.network !== 'base') {
      return { ok: false, code: 'unsupported_scheme', reason: 'Expected x402Version 1, scheme exact, network base' };
    }
  } else {
    const acc = paymentPayload.accepted;
    if (!acc || typeof acc !== 'object') {
      return { ok: false, code: 'missing_accepted', reason: 'x402 v2 payload missing accepted requirements object' };
    }
    if (acc.scheme !== 'exact' || acc.network !== 'eip155:8453') {
      return { ok: false, code: 'unsupported_scheme', reason: 'Expected x402Version 2, scheme exact, network eip155:8453' };
    }
    if (String(acc.payTo || '').toLowerCase() !== reqs.payTo.toLowerCase()) {
      return { ok: false, code: 'accepted_payto_mismatch', reason: 'x402 v2 accepted.payTo does not match server offer' };
    }
    if (String(acc.asset || '').toLowerCase() !== reqs.asset.toLowerCase()) {
      return { ok: false, code: 'accepted_asset_mismatch', reason: 'x402 v2 accepted.asset does not match server offer' };
    }
    if (String(acc.amount ?? acc.maxAmountRequired ?? '') !== reqs.maxAmountRequired) {
      return { ok: false, code: 'accepted_amount_mismatch', reason: 'x402 v2 accepted.amount does not match server offer' };
    }
  }
  const inner = paymentPayload.payload;
  const auth = inner?.authorization;
  if (!inner || !auth || typeof auth !== 'object') {
    return { ok: false, code: 'missing_authorization', reason: 'Missing EIP-3009 payload.authorization' };
  }

  const from = String(auth.from || '').trim();
  const to = String(auth.to || '').trim();
  const nonce = String(auth.nonce || '').trim();
  const sig = String(inner.signature || '').trim();

  if (!ADDR_RE.test(from)) return { ok: false, code: 'invalid_from', reason: 'Invalid authorization.from address' };
  if (from.toLowerCase() === ZERO_ADDR) return { ok: false, code: 'zero_address_from', reason: 'from cannot be zero address' };
  if (!ADDR_RE.test(to)) return { ok: false, code: 'invalid_to', reason: 'Invalid authorization.to address', payer: from };
  if (!BYTES32_RE.test(nonce)) return { ok: false, code: 'invalid_nonce', reason: 'Invalid 32-byte nonce', payer: from };
  if (!SIG_RE.test(sig)) return { ok: false, code: 'invalid_signature_format', reason: 'Invalid 65-byte ECDSA signature', payer: from };

  const rVal = BigInt(`0x${sig.slice(2, 66)}`);
  const sVal = BigInt(`0x${sig.slice(66, 130)}`);
  const vByte = parseInt(sig.slice(130, 132), 16);
  if (rVal === BigInt(0) || sVal === BigInt(0) || sVal > SECP256K1_HALF_N) {
    return {
      ok: false,
      code: 'invalid_signature_s_malleable',
      reason: 'Non-canonical ECDSA signature (requires 0 < s <= secp256k1n/2 per EIP-2)',
      payer: from,
    };
  }
  if (vByte !== 27 && vByte !== 28) {
    return { ok: false, code: 'invalid_signature_v', reason: `Non-canonical ECDSA v=${vByte} (requires 27 or 28)`, payer: from };
  }

  const reqAmount = parseCanonicalUint256(reqs.maxAmountRequired);
  const value = parseCanonicalUint256(auth.value);
  const validAfter = parseCanonicalUint256(auth.validAfter);
  const validBefore = parseCanonicalUint256(auth.validBefore);
  if (reqAmount === null || value === null || validAfter === null || validBefore === null) {
    return { ok: false, code: 'invalid_uint256', reason: 'Non-canonical or out-of-range uint256 field', payer: from };
  }

  if (to.toLowerCase() !== reqs.payTo.toLowerCase()) {
    return { ok: false, code: 'wrong_recipient', reason: `Recipient mismatch: expected ${reqs.payTo}`, payer: from };
  }
  if (value < reqAmount) {
    return { ok: false, code: 'underpaid_amount', reason: `Underpaid: required >= ${reqAmount.toString()}`, payer: from };
  }

  if (!Number.isFinite(nowSec) || !Number.isFinite(expiryBufferSec)) {
    return { ok: false, code: 'invalid_clock', reason: 'Non-finite verification timestamp', payer: from };
  }
  const nowBig = BigInt(Math.floor(nowSec));
  const bufBig = BigInt(Math.max(0, Math.floor(expiryBufferSec)));
  if (validBefore <= validAfter) {
    return { ok: false, code: 'invalid_time_window', reason: 'validBefore must be > validAfter', payer: from };
  }
  if (nowBig <= validAfter) {
    return { ok: false, code: 'not_yet_valid', reason: 'Authorization not yet valid (requires now > validAfter)', payer: from };
  }
  if (nowBig + bufBig >= validBefore) {
    return { ok: false, code: 'expired_authorization', reason: 'Authorization expired or inside settlement buffer', payer: from };
  }

  try {
    const recovered = await recoverTypedDataAddress({
      domain: {
        name: 'USD Coin',
        version: '2',
        chainId: BASE_CHAIN_ID,
        verifyingContract: USDC_BASE,
      },
      types: EIP3009_TYPES,
      primaryType: 'TransferWithAuthorization',
      message: {
        from: from as `0x${string}`,
        to: to as `0x${string}`,
        value,
        validAfter,
        validBefore,
        nonce: nonce as `0x${string}`,
      },
      signature: sig as `0x${string}`,
    });

    if (!recovered || recovered.toLowerCase() !== from.toLowerCase()) {
      return { ok: false, code: 'signer_mismatch', reason: 'EIP-712 recovered signer does not match authorization.from', payer: from };
    }

    return {
      ok: true,
      payer: recovered,
      amount: value.toString(),
      nonceKey: `eip3009:${recovered.toLowerCase()}:${nonce.toLowerCase()}`,
      x402Version: version as 1 | 2,
    };
  } catch (err: any) {
    return { ok: false, code: 'invalid_eip3009_signature', reason: String(err?.message || 'EIP-712 recovery failed').slice(0, 140), payer: from };
  }
}

export async function callFacilitatorVerify(
  paymentPayload: any,
  paymentRequirements: X402Requirements | X402RequirementsV2Accept,
  x402Version: 1 | 2 = 1
): Promise<{ ok: boolean; payer?: string; reason?: string }> {
  try {
    const res = await fetch(`${resolveFacilitatorUrl()}/verify`, {
      method: 'POST',
      headers: buildFacilitatorHeaders(),
      body: JSON.stringify({ x402Version, paymentPayload, paymentRequirements }),
      signal: AbortSignal.timeout(15000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || json.isValid !== true) {
      return { ok: false, reason: String(json?.invalidReason || json?.errorReason || json?.error || `HTTP ${res.status}`) };
    }
    return { ok: true, payer: json.payer };
  } catch (err: any) {
    return { ok: false, reason: `Facilitator verify unavailable: ${String(err?.message || err).slice(0, 100)}` };
  }
}

export async function callFacilitatorSettle(
  paymentPayload: any,
  paymentRequirements: X402Requirements | X402RequirementsV2Accept,
  x402Version: 1 | 2 = 1
): Promise<{ ok: boolean; transaction?: string; payer?: string; network?: string; reason?: string }> {
  try {
    const res = await fetch(`${resolveFacilitatorUrl()}/settle`, {
      method: 'POST',
      headers: buildFacilitatorHeaders(),
      body: JSON.stringify({ x402Version, paymentPayload, paymentRequirements }),
      signal: AbortSignal.timeout(25000),
    });
    const json = await res.json().catch(() => null);
    const txHash = String(json?.transaction || '').trim();
    if (!res.ok || !json || json.success !== true || !TX_HASH_RE.test(txHash)) {
      return { ok: false, reason: String(json?.errorReason || json?.error || (!TX_HASH_RE.test(txHash) ? 'missing valid tx hash' : `HTTP ${res.status}`)) };
    }
    return { ok: true, transaction: txHash, payer: json.payer, network: json.network || (x402Version === 2 ? 'eip155:8453' : 'base') };
  } catch (err: any) {
    return { ok: false, reason: `Facilitator settle unavailable: ${String(err?.message || err).slice(0, 100)}` };
  }
}
