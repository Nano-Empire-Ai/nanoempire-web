import { Metadata } from 'next';
import Link from 'next/link';
import { Shield, Key, ArrowRight, Code, RefreshCw, AlertCircle } from 'lucide-react';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'License Dashboard — Nano Empire AI',
  description: 'Self-serve API credential delivery, key rotation, and RecallGuard data licensing management.',
  alternates: { canonical: '/licensing/dashboard' },
};

export default async function LicensingDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string; tier_id?: string }>;
}) {
  const params = await searchParams;
  const sessionId = (params.session_id || '').trim();
  const tierId = (params.tier_id || 'recallradar-core').trim();

  return (
    <main className="min-h-screen bg-[#07090D] text-[#F4F1EA] font-sans">
      <nav className="border-b border-[#8C92A4]/20 bg-[#07090D]/90 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/licensing" className="flex items-center gap-2 text-[#8C92A4] hover:text-white transition-colors text-sm font-mono">
            <ArrowRight size={16} /> Back to Licensing
          </Link>
          <span className="text-xs font-mono text-[#A3FF00]">RecallGuard Data License • Self-Serve</span>
        </div>
      </nav>

      <div className="max-w-5xl mx-auto px-6 py-12 space-y-8">
        <header>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#00B5E2]/30 bg-[#00B5E2]/10 text-xs text-[#00B5E2] font-mono mb-4">
            <Key size={14} /> SELF-SERVE CREDENTIAL PORTAL
          </div>
          <h1 className="text-3xl md:text-4xl font-extrabold text-white">License Credential Delivery</h1>
          <p className="text-[#8C92A4] mt-2 max-w-2xl">
            API keys are stored strictly as SHA-256 hashes and delivered once per verified Stripe Checkout session.
          </p>
        </header>

        {sessionId ? (
          <section className="bg-[#0f1423] border border-[#A3FF00]/40 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#A3FF00] font-mono text-sm font-bold">
              <Shield size={18} /> CHECKOUT SESSION DETECTED ({tierId})
            </div>
            <p className="text-sm text-[#F4F1EA]">
              Claim your one-time API key immediately using your verified Stripe Checkout session ID:
            </p>
            <pre className="text-xs font-mono text-[#A3FF00] bg-black/60 p-4 rounded-xl overflow-x-auto">
              <code>{`curl -s -X POST -H "Content-Type: application/json" \\
  -d '{"session_id":${JSON.stringify(sessionId)}}' \\
  "https://www.nanoempireai.com/api/licensing/credentials"`}</code>
            </pre>
            <p className="text-xs text-[#8C92A4]">
              After the first claim, the plaintext secret is wiped from pending delivery storage. Keep it in your secrets manager.
            </p>
          </section>
        ) : (
          <section className="bg-[#0f1423] border border-[#8C92A4]/20 rounded-2xl p-8 text-center space-y-4">
            <Key size={40} className="text-[#00B5E2] mx-auto" />
            <h2 className="text-xl font-bold text-white">Have a Completed Checkout Session?</h2>
            <p className="text-sm text-[#8C92A4] max-w-lg mx-auto">
              After completing checkout for the RecallGuard Enterprise Data License ($2,400/yr), Stripe redirects here with your session ID for instant one-time API key delivery.
            </p>
            <div className="pt-2">
              <Link
                href="/api/checkout?tier_id=recallradar-core"
                className="inline-flex items-center gap-2 bg-[#00B5E2] text-black font-bold px-6 py-3 rounded-lg hover:bg-[#00B5E2]/90 transition-colors"
              >
                <Shield size={18} /> Purchase RecallGuard Data License ($2,400/yr)
              </Link>
            </div>
          </section>
        )}

        <section className="grid md:grid-cols-3 gap-6">
          <div className="bg-[#0f1423] border border-[#8C92A4]/20 rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#00B5E2] font-mono text-xs font-bold">
              <Code size={16} /> QUERY LICENSED DATA
            </div>
            <pre className="text-xs font-mono text-[#F4F1EA] bg-black/50 p-3 rounded overflow-x-auto">
              <code>{`curl -H "Authorization: Bearer <API_KEY>" \\
  "https://www.nanoempireai.com/api/licensing/data/recalls?limit=25"`}</code>
            </pre>
          </div>
          <div className="bg-[#0f1423] border border-[#8C92A4]/20 rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#A3FF00] font-mono text-xs font-bold">
              <RefreshCw size={16} /> ROTATE API KEY
            </div>
            <pre className="text-xs font-mono text-[#F4F1EA] bg-black/50 p-3 rounded overflow-x-auto">
              <code>{`curl -X POST -H "Authorization: Bearer <API_KEY>" \\
  "https://www.nanoempireai.com/api/licensing/rotate"`}</code>
            </pre>
          </div>
          <div className="bg-[#0f1423] border border-[#8C92A4]/20 rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#FF7B00] font-mono text-xs font-bold">
              <AlertCircle size={16} /> REQUEST REFUND
            </div>
            <pre className="text-xs font-mono text-[#F4F1EA] bg-black/50 p-3 rounded overflow-x-auto">
              <code>{`curl -X POST -H "Authorization: Bearer <API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{"reason":"..."}' \\
  "https://www.nanoempireai.com/api/licensing/refund-request"`}</code>
            </pre>
          </div>
        </section>
      </div>
    </main>
  );
}
