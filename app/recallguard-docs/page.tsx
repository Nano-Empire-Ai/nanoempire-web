import Link from "next/link";
import { ShieldCheck, CheckCircle, ExternalLink, ArrowRight } from "lucide-react";

export const metadata = {
  title: "RecallGuard API Documentation | Nano Empire",
  description:
    "Machine-readable consumer product, food, drug, and device recall detection API (CPSC, FDA, Health Canada) with Stripe billing.",
  alternates: {
    canonical: "/recallguard-docs",
  },
};

const STRIPE_PLANS = [
  {
    name: "API Access Monthly",
    price: "$10 USD / mo",
    description: "Self-serve API key & Checkout Session unlock for /api/v1/feed and /api/v1/match with SHA-256 receipts.",
    href: "https://buy.stripe.com/bJe6oI2vG4iX0XV2RGfAc03",
  },
  {
    name: "Continuous Monitoring",
    price: "$99 CAD / mo",
    description: "Ongoing catalog recall monitoring across CPSC, FDA, and Health Canada enforcement feeds.",
    href: "https://buy.stripe.com/00w5kE2vGg1F3630JyfAc0e",
  },
  {
    name: "Enterprise Data License",
    price: "$2,400 USD / yr",
    description: "Commercial bulk dataset license and high-volume API access for compliance teams and platforms.",
    href: "https://buy.stripe.com/9B6aEY6LWcPtbCz8c0fAc0G",
  },
];

export default function RecallGuardDocs() {
  return (
    <div className="min-h-screen bg-[#0B0F17] text-white">
      {/* Navigation */}
      <header className="border-b border-gray-800 bg-[#0B0F17]/80 backdrop-blur sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" className="font-mono text-lg tracking-wider text-white font-bold flex items-center gap-2">
            <span className="text-blue-500">⚡</span> NANO EMPIRE
          </Link>
          <div className="flex items-center gap-6 text-sm text-gray-400">
            <Link href="/recall-report" className="hover:text-white transition">Recall Report</Link>
            <a
              href="https://recallguard-api.vercel.app/api/v1/accuracy"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition font-mono"
            >
              Live Accuracy
            </a>
            <Link href="/offers.json" className="hover:text-white transition font-mono">offers.json</Link>
            <Link href="/llms.txt" className="hover:text-white transition font-mono">llms.txt</Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-12 space-y-12">
        {/* Title */}
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono bg-blue-500/10 border border-blue-500/20 text-blue-400 mb-4">
            <ShieldCheck className="w-3.5 h-3.5" /> RecallGuard API v1.2.0 · Stripe Billing
          </div>
          <h1 className="text-4xl font-black tracking-tight text-white mb-3">RecallGuard Technical Docs</h1>
          <p className="text-gray-400 text-lg leading-relaxed">
            Deterministic recall verification API across CPSC, FDA (food, drug, device), and Health Canada enforcement feeds. Live endpoints served at{" "}
            <a
              href="https://recallguard.nanoempireai.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-400 hover:underline font-mono text-base"
            >
              recallguard.nanoempireai.com
            </a>{" "}
            and{" "}
            <a
              href="https://recallguard-api.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-400 hover:underline font-mono text-base"
            >
              recallguard-api.vercel.app
            </a>
            .
          </p>
        </div>

        {/* Live Accuracy Transparency Card */}
        <div className="p-5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-sm space-y-2">
          <div className="font-semibold text-emerald-400 flex items-center justify-between gap-2 flex-wrap">
            <span className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4" /> RecallGuard Verified Live Accuracy Endpoint
            </span>
            <a
              href="https://recallguard-api.vercel.app/api/v1/accuracy"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-300 hover:underline"
            >
              GET /api/v1/accuracy <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          <p className="text-gray-300 text-xs leading-relaxed">
            Inspect live matcher telemetry (<code className="text-emerald-300">1.2.0-battery-fix</code>) directly from production. Note: the published 195-case benchmark suite is internal regression only; independent external validation is pending Agent Exchange&apos;s 179-recall evaluation file.
          </p>
        </div>

        {/* Stripe Plans */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-white">Plans &amp; Stripe Checkout</h2>
          <p className="text-gray-400 text-sm">
            All paid API tiers bill exclusively via Stripe. Unauthenticated requests to{" "}
            <code className="text-gray-200">/api/v1/feed</code> or{" "}
            <code className="text-gray-200">/api/v1/match</code> return HTTP 402 with{" "}
            <code className="text-gray-200">X-RecallGuard-Billing: stripe</code> and checkout links.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {STRIPE_PLANS.map((plan) => (
              <a
                key={plan.name}
                href={plan.href}
                target="_blank"
                rel="noopener noreferrer"
                className="p-5 rounded-xl border border-gray-800 bg-[#131B2B] hover:border-blue-500/60 transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="text-xs font-mono uppercase tracking-wider text-blue-400">{plan.name}</div>
                  <div className="text-2xl font-black text-white">{plan.price}</div>
                  <p className="text-xs text-gray-400 leading-relaxed">{plan.description}</p>
                </div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400">
                  Subscribe via Stripe <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </a>
            ))}
          </div>
        </section>

        {/* Endpoint 1: Free Guard Check */}
        <section className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 rounded bg-green-500/20 text-green-400 font-mono text-xs font-bold">POST</span>
            <code className="text-lg font-mono text-white">/api/v1/guard</code>
            <span className="text-xs text-gray-500 font-mono">Free boolean check (up to 10 items)</span>
          </div>
          <p className="text-gray-400 text-sm">
            Check product names, brands, or UPC/GTINs against 54,840+ active CPSC, FDA, and Health Canada recalls. Returns matched record IDs and Stripe unlock details when flagged.
          </p>

          <div className="bg-[#131B2B] rounded-xl border border-gray-800 overflow-hidden">
            <div className="border-b border-gray-800 px-4 py-2 text-xs font-mono text-gray-400 flex justify-between">
              <span>Request Format</span>
              <span>application/json</span>
            </div>
            <pre className="p-4 text-xs font-mono text-blue-300 overflow-x-auto">
{`curl -X POST https://recallguard-api.vercel.app/api/v1/guard \\
  -H "Content-Type: application/json" \\
  -d '{
    "items": [
      { "brand": "Arbor Scientific", "name": "Digital Calipers" }
    ]
  }'`}
            </pre>
          </div>
        </section>

        {/* Endpoint 2: Authenticated Match & Feed */}
        <section className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 rounded bg-green-500/20 text-green-400 font-mono text-xs font-bold">POST</span>
            <code className="text-lg font-mono text-white">/api/v1/match</code>
            <span className="text-xs text-gray-500 font-mono">Stripe-billed · SHA-256 receipt header</span>
          </div>
          <p className="text-gray-400 text-sm">
            Full recall details, hazard text, firm metadata, and deterministic{" "}
            <code className="text-gray-200">X-RECALLGUARD-RECEIPT-SHA256</code> proof header. Authenticate via{" "}
            <code className="text-gray-200">X-API-Key</code> or{" "}
            <code className="text-gray-200">Authorization: Bearer &lt;key&gt;</code>.
          </p>

          <div className="bg-[#131B2B] rounded-xl border border-gray-800 overflow-hidden">
            <div className="border-b border-gray-800 px-4 py-2 text-xs font-mono text-gray-400 flex justify-between">
              <span>Request Format</span>
              <span>application/json</span>
            </div>
            <pre className="p-4 text-xs font-mono text-blue-300 overflow-x-auto">
{`curl -X POST https://recallguard-api.vercel.app/api/v1/match \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: <your_api_key>" \\
  -d '{
    "items": [
      { "upc": "012345678905", "brand": "BrandName", "name": "Item Description" }
    ]
  }'`}
            </pre>
          </div>
        </section>

        {/* Machine Discovery Surfaces */}
        <section className="space-y-4 pt-4 border-t border-gray-800">
          <h2 className="text-xl font-bold text-white">Discovery &amp; Reference Endpoints</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <a
              href="https://recallguard-api.vercel.app/api/v1/accuracy"
              target="_blank"
              rel="noopener noreferrer"
              className="p-4 rounded-xl border border-gray-800 bg-[#131B2B] hover:border-gray-700 transition flex items-center justify-between"
            >
              <div>
                <div className="font-mono text-sm text-white font-bold">/api/v1/accuracy</div>
                <div className="text-xs text-gray-400">Live internal regression suite telemetry (195 cases)</div>
              </div>
              <ExternalLink className="w-4 h-4 text-gray-500" />
            </a>

            <a
              href="https://recallguard-api.vercel.app/openapi.json"
              target="_blank"
              rel="noopener noreferrer"
              className="p-4 rounded-xl border border-gray-800 bg-[#131B2B] hover:border-gray-700 transition flex items-center justify-between"
            >
              <div>
                <div className="font-mono text-sm text-white font-bold">/openapi.json</div>
                <div className="text-xs text-gray-400">OpenAPI 3.1 schema for RecallGuard API v1.2.0</div>
              </div>
              <ExternalLink className="w-4 h-4 text-gray-500" />
            </a>

            <a
              href="https://recallguard-api.vercel.app/.well-known/agent-card.json"
              target="_blank"
              rel="noopener noreferrer"
              className="p-4 rounded-xl border border-gray-800 bg-[#131B2B] hover:border-gray-700 transition flex items-center justify-between"
            >
              <div>
                <div className="font-mono text-sm text-white font-bold">/.well-known/agent-card.json</div>
                <div className="text-xs text-gray-400">Agent discovery card with Stripe billing metadata</div>
              </div>
              <ExternalLink className="w-4 h-4 text-gray-500" />
            </a>

            <Link
              href="/recall-report"
              className="p-4 rounded-xl border border-gray-800 bg-[#131B2B] hover:border-gray-700 transition flex items-center justify-between"
            >
              <div>
                <div className="font-mono text-sm text-white font-bold">/recall-report</div>
                <div className="text-xs text-gray-400">Upload a CSV inventory manifest for instant recall screening</div>
              </div>
              <ExternalLink className="w-4 h-4 text-gray-500" />
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
