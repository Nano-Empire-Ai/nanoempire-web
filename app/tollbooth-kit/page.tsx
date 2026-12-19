import { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Tollbooth Starter Kit — Charge AI Agents Per API Call (x402)',
  description: 'Founding waitlist: $49 one-time. Seller/buyer x402 plumbing for Base USDC — Python paywall, TypeScript buyer SDK, FastAPI/Next/MCP templates. Non-custodial.',
  alternates: { canonical: '/tollbooth-kit' },
};

export default function TollboothPage() {
  return (
    <main className="min-h-screen bg-[#07090D] text-[#F4F1EA] font-sans">
      <nav className="border-b border-[#8C92A4]/20">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center">
          <Link href="/" className="flex items-center gap-2 text-[#8C92A4] hover:text-white text-sm font-mono">
            <ArrowLeft size={16} /> Nano Empire AI
          </Link>
        </div>
      </nav>
      <section className="max-w-4xl mx-auto px-6 py-16">
        <p className="text-xs font-mono text-[#3ddc97] uppercase tracking-widest">Founding waitlist — $49 one-time</p>
        <h1 className="text-4xl md:text-5xl font-bold mt-4">Put a pay-per-call tollbooth on your API this afternoon.</h1>
        <p className="mt-6 text-lg text-[#C9CDD6]">
          The exact seller/buyer plumbing behind RecallGuard, our live machine-payable recall API, packaged as a starter kit:
          Python decorator paywall, TypeScript buyer SDK (externally conformance-tested), and FastAPI / Next.js / MCP server templates
          with 402 challenges, facilitator config, and receipt + trace headers.
        </p>
        <ul className="mt-8 space-y-3 text-[#C9CDD6] list-disc pl-6">
          <li><strong className="text-white">Non-custodial:</strong> payments settle wallet-to-wallet via facilitator to your own Base address. We never hold funds.</li>
          <li><strong className="text-white">Quickstart:</strong> decorate one endpoint, set price + payTo, deploy, curl unpaid → 402, paid → 200.</li>
          <li><strong className="text-white">Includes:</strong> $0.01-parity pricing notes and a header-auth variant for APIHub-style proxies.</li>
        </ul>
        <div className="mt-10 border border-[#8C92A4]/30 rounded-xl p-6">
          <h2 className="font-bold">Honest status</h2>
          <p className="mt-2 text-[#C9CDD6]">
            Early. Our own endpoint has 0 outside paid calls so far; machine demand is real but small
            (a competitor logged 25 paid calls in 30 days at $0.01). You are buying working plumbing and a head start,
            not a revenue guarantee.
          </p>
        </div>
        <div className="mt-10">
          <a
            href="mailto:rob@nanoempireai.com?subject=Tollbooth%20Starter%20Kit%20waitlist%20($49%20founding)&body=Add%20me%20to%20the%20Tollbooth%20Starter%20Kit%20founding%20waitlist.%20My%20API%3A%20"
            className="inline-block bg-[#3ddc97] text-black font-bold px-8 py-4 rounded-lg hover:opacity-90"
          >
            Join the founding waitlist — $49
          </a>
          <p className="mt-4 text-sm text-[#8C92A4]">
            Founding batch opens if 10 builders join the waitlist (or 3 preorder) by January 5, 2027. Below that, we park it and tell you.
            One-time licence, single project. Docs + email support, no custom integration.
          </p>
        </div>
      </section>
    </main>
  );
}
