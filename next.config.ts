import type { NextConfig } from "next";

const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  {
    key: "Content-Security-Policy",
    value:
      "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com https://vercel.live; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://recallguard.nanoempireai.com https://recallguard-api.vercel.app https://api.stripe.com https://basescan.org https://vercel.live wss://*.pusher.com; frame-src 'self' https://vercel.live https://js.stripe.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self' https://buy.stripe.com https://magic.beehiiv.com;",
  },
];

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        source: "/.well-known/ard.json",
        headers: [
          {
            key: "Content-Type",
            value: "application/ard+json",
          },
        ],
      },
      {
        source: "/.well-known/ai-catalog.json",
        headers: [
          {
            key: "Content-Type",
            value: "application/ai-catalog+json",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/recall-roulette",
        destination: "/recall-roulette.html",
      },
      {
        source: "/verified-directory",
        destination: "/manifests.html",
      },
      {
        source: "/verified-directory.html",
        destination: "/manifests.html",
      },
      {
        source: "/api/v1/guard",
        destination: "https://recallguard-api.vercel.app/api/v1/guard",
      },
      {
        source: "/recallguard/v1/feed",
        destination: "https://recallguard-api.vercel.app/api/v1/feed",
      },
      {
        source: "/recallguard/v1/match",
        destination: "https://recallguard-api.vercel.app/api/v1/match",
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/certify",
        destination: "/skillproof",
        permanent: true,
      },
      {
        source: "/certify.html",
        destination: "/skillproof",
        permanent: true,
      },
      {
        source: "/proof",
        destination: "/#dogfood-signals",
        permanent: true,
      },
      {
        source: "/proof.html",
        destination: "/#dogfood-signals",
        permanent: true,
      },
      {
        source: "/first-dollar",
        destination: "/#dogfood-signals",
        permanent: true,
      },
      {
        source: "/first-dollar.html",
        destination: "/#dogfood-signals",
        permanent: true,
      },
      {
        source: "/pledge",
        destination: "/mtp.html",
        permanent: true,
      },
      {
        source: "/pledge.html",
        destination: "/mtp.html",
        permanent: true,
      },
      {
        source: "/audit-trail",
        destination: "/manifests.html",
        permanent: true,
      },
      {
        source: "/audit-trail.html",
        destination: "/manifests.html",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
