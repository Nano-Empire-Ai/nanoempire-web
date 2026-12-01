/**
 * Self-Serve API Key Rotation Endpoint (T6)
 * POST /api/licensing/rotate
 * Header: Authorization: Bearer <current_api_key>
 *
 * Immediately invalidates the old key hash and returns a new high-entropy API key once.
 */

import { NextRequest, NextResponse } from 'next/server';
import { licenseManager } from '@/lib/licensing/manager';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Missing Authorization: Bearer <api_key> header' }, { status: 401 });
  }
  const currentKey = authHeader.slice(7).trim();
  const result = await licenseManager.rotateApiKey(currentKey);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.statusCode || 401 });
  }

  return NextResponse.json(
    {
      rotated: true,
      license_id: result.licenseId,
      api_key: result.newApiKey,
      note: 'Previous API key has been immediately revoked. Store this new key securely — it will not be shown again.',
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    }
  );
}
