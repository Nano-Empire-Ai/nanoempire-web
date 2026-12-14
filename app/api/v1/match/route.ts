import { NextRequest } from 'next/server';
import { MATCH_BAZAAR, MATCH_DESCRIPTION } from '@/lib/bazaar-discovery';
import { proxyPaidRoute } from '@/lib/recallguard-proxy';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  return proxyPaidRoute(req, '/api/v1/match', MATCH_BAZAAR, MATCH_DESCRIPTION, [
    'recall',
    'safety',
    'compliance',
    'consumer-goods',
    'cpsc',
    'fda',
    'health-canada',
  ]);
}
