import { NextRequest, NextResponse } from 'next/server';

export function middleware(req: NextRequest) {
  const ref = req.nextUrl.searchParams.get('ref')?.trim().slice(0, 64);
  if (ref) {
    try {
      console.log(
        JSON.stringify({
          event: 'referral_landing',
          ts: new Date().toISOString(),
          ref,
          path: req.nextUrl.pathname,
          ua: (req.headers.get('user-agent') || '').slice(0, 120) || null,
        }),
      );
    } catch {
      /* non-fatal */
    }
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/verify', '/shredder', '/bidshield/:path*', '/guides/:path*', '/tollbooth-kit', '/developers'],
};
