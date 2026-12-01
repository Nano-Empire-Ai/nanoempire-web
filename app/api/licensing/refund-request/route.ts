/**
 * Self-Serve Refund Request Endpoint (T6)
 * POST /api/licensing/refund-request
 * Header: Authorization: Bearer <current_api_key>
 * Body: { "reason": "..." }
 *
 * Records refund request on the license record (audit-logged). Final Stripe refund execution
 * triggers charge.refunded webhook which permanently revokes the API key (HTTP 403).
 */

import { NextRequest, NextResponse } from 'next/server';
import { licenseManager } from '@/lib/licensing/manager';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Missing Authorization: Bearer <api_key> header' }, { status: 401 });
  }
  let body: { reason?: string } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const currentKey = authHeader.slice(7).trim();
  const result = await licenseManager.requestRefund(currentKey, body.reason || 'Buyer requested refund');
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.statusCode || 401 });
  }

  return NextResponse.json(
    {
      refund_requested: true,
      license_id: result.licenseId,
      status: result.status,
      next_step: 'Refund request logged. Upon Stripe refund settlement (charge.refunded webhook), API key access is revoked automatically.',
    },
    { status: 200 }
  );
}
