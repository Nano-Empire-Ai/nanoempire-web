import { NextRequest } from 'next/server';
import { FEED_BAZAAR, FEED_DESCRIPTION } from '@/lib/bazaar-discovery';
import { proxyPaidRoute } from '@/lib/recallguard-proxy';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return proxyPaidRoute(req, '/api/v1/feed', FEED_BAZAAR, FEED_DESCRIPTION, [
    'recall',
    'safety',
    'compliance',
    'feed',
    'monitoring',
    'cpsc',
    'fda',
    'health-canada',
  ]);
}
