/**
 * Licensed Data API — RecallRadar Core ($2,400/yr)
 * Serves authenticated recall corpus metadata & latest normalized recall records (54,544-record corpus)
 * with strict Bearer API key validation, revocation enforcement, rate limiting, and JSON/CSV formats.
 */

import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import path from 'path';
import { licenseManager } from '@/lib/licensing/manager';
import { usageTracker } from '@/lib/licensing/usage';
import { createLicenseMiddleware, checkProductAccess, getAllowedFormats, getProductForPath } from '@/lib/licensing/gateway';

export const dynamic = 'force-dynamic';

const middleware = createLicenseMiddleware();

export async function GET(request: NextRequest) {
  const authResult = await middleware(request, {});
  if (authResult instanceof NextResponse) {
    return authResult;
  }

  const licensedRequest = authResult as any;
  const license = licensedRequest.license;
  const tier = licensedRequest.tier;

  const product = getProductForPath(request.nextUrl.pathname) || 'recallradar-core';
  if (!checkProductAccess(tier, product)) {
    return NextResponse.json(
      { error: 'This license does not include access to this product' },
      { status: 403 }
    );
  }

  const allowedFormats = getAllowedFormats(tier);
  const startTime = Date.now();

  try {
    const { searchParams } = new URL(request.url);
    const format = searchParams.get('format') || 'json';
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '50', 10) || 50, 1), 500);
    const offset = Math.max(parseInt(searchParams.get('offset') || '0', 10) || 0, 0);
    const brand = searchParams.get('brand');
    const hazard = searchParams.get('hazard');
    const severity = searchParams.get('severity');
    const source = searchParams.get('source');
    const search = searchParams.get('q');

    if (!allowedFormats.includes(format as any)) {
      return NextResponse.json(
        { error: `Format '${format}' not allowed for your license. Allowed: ${allowedFormats.join(', ')}` },
        { status: 400 }
      );
    }

    const { records, corpusMeta } = await loadRecallData({
      brand,
      hazard,
      severity,
      source,
      search,
      limit,
      offset,
    });

    await licenseManager.recordEndpointUsage(
      request.headers.get('authorization')?.substring(7) || '',
      request.nextUrl.pathname
    );

    usageTracker.record({
      timestamp: new Date().toISOString(),
      licenseId: license.id,
      endpoint: request.nextUrl.pathname,
      method: 'GET',
      statusCode: 200,
      latencyMs: Date.now() - startTime,
      requestSize: 0,
      responseSize: 0,
      userAgent: request.headers.get('user-agent') || undefined,
      ip: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || undefined,
    });

    if (format === 'csv') {
      return generateCSVResponse(records);
    }

    return NextResponse.json(
      {
        data: records,
        meta: {
          returned: records.length,
          corpus_total_records: corpusMeta.dataset_count,
          corpus_built_at: corpusMeta.dataset_built_at,
          limit,
          offset,
          format,
          license: {
            tier: license.tierId,
            licenseId: license.id,
            livemode: license.livemode,
          },
        },
      },
      {
        headers: {
          'X-RateLimit-Limit': tier.rateLimit.requests.toString(),
          'X-RateLimit-Remaining': Math.max(0, tier.rateLimit.requests - license.usage.requestsToday).toString(),
          'X-License-Tier': license.tierId,
          'X-License-ID': license.id,
        },
      }
    );
  } catch (error: any) {
    console.error('Recall data API error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

async function loadRecallData(filters: {
  brand?: string | null;
  hazard?: string | null;
  severity?: string | null;
  source?: string | null;
  search?: string | null;
  limit: number;
  offset: number;
}): Promise<{ records: any[]; corpusMeta: { dataset_count: number; dataset_built_at: string } }> {
  let corpusMeta = { dataset_count: 54544, dataset_built_at: '2026-12-01T19:43:38Z' };
  let rows: any[] = [];

  try {
    const filePath = path.join(process.cwd(), 'public', 'recalls', 'latest-cpsc.json');
    const raw = JSON.parse(await readFile(filePath, 'utf8'));
    if (Array.isArray(raw.recalls)) rows = raw.recalls;
    else if (Array.isArray(raw.items)) rows = raw.items;
    else if (Array.isArray(raw)) rows = raw;
    if (raw.corpus_total_records) corpusMeta.dataset_count = Number(raw.corpus_total_records);
  } catch {
    rows = [];
  }

  // Enrich live corpus health count from recallguard-api when available
  try {
    const hRes = await fetch('https://recallguard-api.vercel.app/api/v1/health', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (hRes.ok) {
      const h = await hRes.json();
      if (typeof h.dataset_count === 'number') {
        corpusMeta = {
          dataset_count: h.dataset_count,
          dataset_built_at: h.dataset_built_at || corpusMeta.dataset_built_at,
        };
      }
    }
  } catch {
    // fallback to local corpusMeta
  }

  let filtered = rows;
  if (filters.brand) {
    const q = filters.brand.toLowerCase();
    filtered = filtered.filter((r) => String(r.brand || r.firm || r.title || '').toLowerCase().includes(q));
  }
  if (filters.hazard) {
    const q = filters.hazard.toLowerCase();
    filtered = filtered.filter((r) => String(r.hazard || '').toLowerCase().includes(q));
  }
  if (filters.severity) {
    filtered = filtered.filter((r) => String(r.severity || '').toLowerCase() === filters.severity!.toLowerCase());
  }
  if (filters.source) {
    filtered = filtered.filter((r) => String(r.source || '').toLowerCase() === filters.source!.toLowerCase());
  }
  if (filters.search) {
    const q = filters.search.toLowerCase();
    filtered = filtered.filter(
      (r) =>
        String(r.title || '').toLowerCase().includes(q) ||
        String(r.brand || '').toLowerCase().includes(q) ||
        String(r.hazard || '').toLowerCase().includes(q)
    );
  }

  return {
    records: filtered.slice(filters.offset, filters.offset + filters.limit),
    corpusMeta,
  };
}

function generateCSVResponse(data: any[]): NextResponse {
  if (data.length === 0) {
    return new NextResponse('', { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8' } });
  }

  const headers = Object.keys(data[0]);
  const csvRows = [
    headers.join(','),
    ...data.map((row) =>
      headers
        .map((h) => {
          const val = row[h];
          if (val === null || val === undefined) return '';
          if (typeof val === 'object') return JSON.stringify(val).replace(/"/g, '""');
          return String(val).replace(/"/g, '""');
        })
        .map((v) => `"${v}"`)
        .join(',')
    ),
  ];

  return new NextResponse(csvRows.join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="recalls_${new Date().toISOString().split('T')[0]}.csv"`,
    },
  });
}
