// Shared proxy for paid RecallGuard routes served by recallguard-api.
// Forwards the request untouched; on HTTP 402 it enriches the x402 v2
// PAYMENT-REQUIRED header (and v1 body) with CDP Bazaar info+schema.
import { NextRequest, NextResponse } from 'next/server';
import { enrichResource, withBazaarDiscovery } from '@/lib/bazaar-discovery';

const UPSTREAM = 'https://recallguard-api.vercel.app';
const FORWARD_HEADERS = [
  'content-type',
  'payment-signature',
  'x-payment',
  'x-402-receipt',
  'x-rapidapi-proxy-secret',
  'authorization',
];

export async function proxyPaidRoute(
  req: NextRequest,
  path: string,
  discovery: { info: unknown; schema: unknown },
  description: string,
  tags: string[],
): Promise<NextResponse> {
  const url = new URL(UPSTREAM + path);
  url.search = req.nextUrl.search;

  const headers = new Headers();
  for (const name of FORWARD_HEADERS) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }

  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.text();
  const upstream = await fetch(url, {
    method: req.method,
    headers,
    body: body && body.length > 0 ? body : undefined,
    cache: 'no-store',
  });

  const text = await upstream.text();
  const outHeaders = new Headers();
  upstream.headers.forEach((value, name) => {
    if (!['content-length', 'content-encoding', 'transfer-encoding', 'connection'].includes(name)) {
      outHeaders.set(name, value);
    }
  });

  if (upstream.status !== 402) {
    return new NextResponse(text, { status: upstream.status, headers: outHeaders });
  }

  // Enrich v2 header envelope.
  const header = upstream.headers.get('payment-required');
  if (header) {
    try {
      const envelope = JSON.parse(Buffer.from(header, 'base64').toString('utf8'));
      envelope.resource = enrichResource(envelope.resource, description, tags);
      envelope.extensions = withBazaarDiscovery(envelope.extensions, discovery);
      outHeaders.set('PAYMENT-REQUIRED', Buffer.from(JSON.stringify(envelope), 'utf8').toString('base64'));
    } catch {
      // Leave the upstream header untouched if it cannot be parsed.
    }
  }

  // Enrich v1 body envelope (accepts[].extensions).
  let outText = text;
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed.accepts)) {
      for (const accept of parsed.accepts) {
        accept.extensions = withBazaarDiscovery(accept.extensions, discovery);
        if (typeof accept.description === 'string') accept.description = description;
      }
      outText = JSON.stringify(parsed);
    }
  } catch {
    // Non-JSON 402 body: pass through unchanged.
  }

  return new NextResponse(outText, { status: 402, headers: outHeaders });
}
