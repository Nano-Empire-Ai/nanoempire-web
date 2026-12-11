/**
 * Licensed Data API — RecallRadar Core ($2,400/yr)
 * Serves authenticated recall records from the live 54,000+ record normalized corpus (lib/recall-matcher/recalls.json.gz)
 * with filtering, pagination, JSON/CSV export, strict Bearer key validation, and rate limits.
 */

import { NextRequest, NextResponse } from 'next/server';
import { licenseManager } from '@/lib/licensing/manager';
import { usageTracker } from '@/lib/licensing/usage';
import { createLicenseMiddleware, checkProductAccess, getAllowedFormats, getProductForPath } from '@/lib/licensing/gateway';
import { load as loadRecallCorpus } from '@/lib/recall-matcher/data';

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

    const ds = loadRecallCorpus();
    let filtered: any[] = ds.records || [];

    if (brand) {
      const q = brand.toLowerCase();
      filtered = filtered.filter((r) => String(r.brand || r.firm || r.title || '').toLowerCase().includes(q));
    }
    if (hazard) {
      const q = hazard.toLowerCase();
      filtered = filtered.filter((r) => String(r.hazard || '').toLowerCase().includes(q));
    }
    if (severity) {
      const s = severity.toLowerCase();
      filtered = filtered.filter((r) => String(r.severity || '').toLowerCase() === s);
    }
    if (source) {
      const src = source.toLowerCase();
      filtered = filtered.filter((r) => String(r.source || '').toLowerCase() === src);
    }
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(
        (r) =>
          String(r.title || '').toLowerCase().includes(q) ||
          String(r.brand || '').toLowerCase().includes(q) ||
          String(r.hazard || '').toLowerCase().includes(q)
      );
    }

    const page = filtered.slice(offset, offset + limit);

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
      return generateCSVResponse(page);
    }

    return NextResponse.json(
      {
        data: page,
        meta: {
          returned: page.length,
          total_matching: filtered.length,
          corpus_total_records: ds.meta?.count || ds.records.length,
          corpus_built_at: ds.meta?.built_at || null,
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
