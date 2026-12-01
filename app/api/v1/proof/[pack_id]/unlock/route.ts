import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'crypto';
import {
  USDC_BASE,
  resolvePayTo,
  decodeXPaymentHeader,
  verifyEip3009Locally,
  callFacilitatorVerify,
  callFacilitatorSettle,
  type X402Requirements,
} from '@/lib/eip3009';
import {
  acquireInFlightLock,
  releaseInFlightLock,
  isReceiptConsumed,
  consumeReceiptAtomically,
  markReceiptConsumedInMemory,
  ReplayStorageError,
} from '@/lib/replay-guard';

export const dynamic = 'force-dynamic';

const STRIPE_SESSION_RE = /^cs_(test|live)_[A-Za-z0-9]+$/;
const PRICE_CENTS_USD = 3000;
const PRICE_ATOMIC_USDC = '30000000'; // $30.00 USDC (6 decimals)

declare global {
  var _proofPacksStore: Map<string, any> | undefined;
  var _affiliateBalancesStore: Map<string, number> | undefined;
}

const affiliateBalances = globalThis._affiliateBalancesStore || new Map<string, number>();
globalThis._affiliateBalancesStore = affiliateBalances;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ pack_id: string }> }
) {
  const { pack_id } = await params;
  const store = globalThis._proofPacksStore;
  const pack = store?.get(pack_id);

  if (!pack) {
    return NextResponse.json({ error: 'Proof Pack not found' }, { status: 404 });
  }

  const fullArtifact = pack.audit_data ?? pack.full_data ?? pack;
  const cryptoProof = pack.cryptographic_proof ?? null;

  // H2: Idempotent short-circuit — never double-charge or mint duplicate affiliate royalties
  if (pack.access?.full_unlocked === true) {
    return NextResponse.json({
      status: 'unlocked',
      already_unlocked: true,
      pack_id,
      unlock_signature: pack.access.unlock_signature || null,
      full_access: true,
      full_artifact: fullArtifact,
      cryptographic_proof: cryptoProof,
      affiliate_credited: pack.affiliate || null,
      unlock_details: pack.access.unlock_details || null,
      full_data: fullArtifact,
    });
  }

  const payTo = resolvePayTo();
  const paymentRequirements: X402Requirements = {
    scheme: 'exact',
    network: 'base',
    maxAmountRequired: PRICE_ATOMIC_USDC,
    resource: `https://www.nanoempireai.com/api/v1/proof/${encodeURIComponent(pack_id)}/unlock`,
    description: `RecallRadar Proof Pack Unlock (${pack_id}) — $30.00 USD`,
    mimeType: 'application/json',
    payTo,
    maxTimeoutSeconds: 60,
    asset: USDC_BASE,
    extra: { name: 'USD Coin', version: '2' },
  };

  const fail402 = (detail: string) =>
    NextResponse.json(
      {
        x402Version: 1,
        error: 'Payment verification failed',
        detail,
        accepts: [paymentRequirements],
        required_payment: {
          stripe_url: pack.pricing?.stripe_report_checkout || 'https://www.nanoempireai.com/recall-report',
          x402_terms: {
            price_usd: 30.0,
            network: 'base',
            asset: USDC_BASE,
            pay_to: payTo,
          },
        },
      },
      { status: 402 }
    );

  const referrerPubkey = req.headers.get('x-referrer-agent-pubkey');
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const paymentProof: any =
    body && typeof body.payment_proof === 'object' && body.payment_proof ? body.payment_proof : body || {};
  const xPaymentHeader = req.headers.get('x-payment') || paymentProof.x_payment || paymentProof.payment_header;
  const paymentMethod =
    paymentProof.method ||
    (paymentProof.session_id
      ? 'stripe'
      : xPaymentHeader || paymentProof.payment_payload
        ? 'x402'
        : null);

  let isVerified = false;
  let unlockDetails: any = {};
  let paymentResponseHeader: string | null = null;

  if (paymentMethod === 'stripe') {
    // C3: Strict regex prevents path traversal; enforce paid + USD + >= $30 + pack_id binding + durable replay guard
    const sessionId = String(paymentProof.session_id || '').trim();
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    if (!STRIPE_SESSION_RE.test(sessionId) || !stripeKey) {
      return fail402('Invalid Stripe Checkout Session ID (expected cs_live_... or cs_test_...).');
    }

    const receiptKey = `stripe:session:${sessionId}`;
    if (!acquireInFlightLock(receiptKey)) {
      return fail402('Stripe session already used or currently processing.');
    }
    try {
      if (await isReceiptConsumed(receiptKey)) {
        return fail402('Stripe session already redeemed (replay rejected).');
      }
      const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
        headers: { Authorization: `Bearer ${stripeKey}` },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        return fail402(`Stripe session verification failed (HTTP ${res.status}).`);
      }
      const session = await res.json();
      const boundPack = typeof session?.metadata?.pack_id === 'string' ? session.metadata.pack_id.trim() : '';
      const productTag = String(session?.metadata?.product || '').trim().toLowerCase();
      const clientRef = String(session?.client_reference_id || '').trim();
      const boundToProofPack =
        boundPack === pack_id ||
        clientRef === pack_id ||
        (!boundPack && (productTag === 'proof_pack' || productTag === 'recallradar_proof_pack'));

      const validStripe =
        session.payment_status === 'paid' &&
        String(session.currency || '').toLowerCase() === 'usd' &&
        Number(session.amount_total || 0) >= PRICE_CENTS_USD &&
        boundToProofPack;

      if (!validStripe) {
        return fail402('Stripe session does not satisfy $30.00 USD paid requirement bound to this proof pack.');
      }
      if (!(await consumeReceiptAtomically(receiptKey, `/api/v1/proof/${pack_id}/unlock`))) {
        return fail402('Stripe session replay rejected.');
      }
      isVerified = true;
      unlockDetails = { method: 'stripe', session_id: sessionId, amount_paid: Number(session.amount_total) / 100 };
    } catch (err) {
      if (err instanceof ReplayStorageError) {
        return NextResponse.json(
          { error: 'Replay protection store temporarily unavailable; unlock not processed.' },
          { status: 503 }
        );
      }
      return fail402('Stripe verification unavailable.');
    } finally {
      releaseInFlightLock(receiptKey);
    }
  } else if (paymentMethod === 'x402') {
    // C2 & C5: ONLY accept buyer-signed EIP-3009 payloads (raw unauthenticated tx_hash scraping removed!)
    const signedPayload =
      paymentProof.payment_payload && typeof paymentProof.payment_payload === 'object'
        ? paymentProof.payment_payload
        : decodeXPaymentHeader(typeof xPaymentHeader === 'string' ? xPaymentHeader : null);

    const localCheck = await verifyEip3009Locally(signedPayload, paymentRequirements);
    if (!localCheck.ok || !localCheck.nonceKey) {
      return fail402(`Local EIP-3009 verification failed (${localCheck.code}): ${localCheck.reason}`);
    }

    const nonceKey = localCheck.nonceKey;
    if (!acquireInFlightLock(nonceKey)) {
      return fail402('EIP-3009 authorization nonce already used or currently settling.');
    }
    try {
      try {
        if (await isReceiptConsumed(nonceKey)) {
          return fail402('EIP-3009 authorization nonce already settled (replay rejected).');
        }
      } catch (err) {
        if (err instanceof ReplayStorageError) {
          return NextResponse.json(
            { error: 'Replay protection store temporarily unavailable; payment NOT settled.' },
            { status: 503 }
          );
        }
        throw err;
      }

      const v = await callFacilitatorVerify(signedPayload, paymentRequirements);
      if (!v.ok) {
        return fail402(`Facilitator verify rejected payment: ${v.reason}`);
      }
      const s = await callFacilitatorSettle(signedPayload, paymentRequirements);
      if (!s.ok || !s.transaction) {
        return fail402(`Facilitator settlement failed: ${s.reason}`);
      }

      let consumed = true;
      try {
        consumed = await consumeReceiptAtomically(nonceKey, `/api/v1/proof/${pack_id}/unlock`);
        await consumeReceiptAtomically(`base:tx:${s.transaction.toLowerCase()}`, `/api/v1/proof/${pack_id}/unlock`);
      } catch (err) {
        if (err instanceof ReplayStorageError) {
          // On-chain Base USDC transferWithAuthorization already settled & burned (from, nonce).
          // Record locally in memory and deliver the paid artifact rather than returning 402 after charging!
          markReceiptConsumedInMemory(nonceKey);
          markReceiptConsumedInMemory(`base:tx:${s.transaction.toLowerCase()}`);
          console.error('[x402/unlock] Post-settlement replay store write failed (in-memory recorded):', err);
        } else {
          throw err;
        }
      }
      if (!consumed) {
        return fail402('Duplicate settlement replay rejected.');
      }

      isVerified = true;
      unlockDetails = {
        method: 'x402_signed',
        transaction: s.transaction,
        payer: s.payer || v.payer || localCheck.payer,
        network: s.network || 'base',
        pay_to: payTo,
      };
      paymentResponseHeader = Buffer.from(
        JSON.stringify({ success: true, transaction: s.transaction, network: s.network || 'base', payer: unlockDetails.payer })
      ).toString('base64');
    } finally {
      releaseInFlightLock(nonceKey);
    }
  }

  if (!isVerified) {
    return fail402('STRICT FAIL-CLOSED: Valid Stripe Checkout Session or EIP-3009 Base USDC X-PAYMENT required.');
  }

  const unlockSig = createHash('sha256')
    .update(`${pack_id}:unlocked:${unlockDetails.transaction || unlockDetails.session_id || Date.now()}`)
    .digest('hex');

  // Record unlock
  pack.access.full_unlocked = true;
  pack.access.unlock_method = unlockDetails.method;
  pack.access.unlock_details = unlockDetails;
  pack.access.unlock_signature = unlockSig;

  // Award 1% affiliate royalty strictly once per pack
  if (referrerPubkey && !pack.affiliate) {
    const currentBalance = affiliateBalances.get(referrerPubkey) || 0;
    const royaltyUsd = 0.3; // 1% of $30
    affiliateBalances.set(referrerPubkey, currentBalance + royaltyUsd);
    pack.affiliate = {
      referrer: referrerPubkey,
      royalty_awarded_usd: royaltyUsd,
    };
  }

  const response = NextResponse.json({
    status: 'unlocked',
    pack_id,
    unlock_signature: unlockSig,
    full_access: true,
    full_artifact: fullArtifact,
    cryptographic_proof: cryptoProof ?? unlockSig,
    affiliate_credited: pack.affiliate || null,
    unlock_details: unlockDetails,
    full_data: fullArtifact,
  });
  if (paymentResponseHeader) {
    response.headers.set('X-PAYMENT-RESPONSE', paymentResponseHeader);
  }
  return response;
}
