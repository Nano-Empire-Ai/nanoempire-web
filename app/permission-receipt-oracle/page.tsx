import { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Permission Receipt Oracle — Signed Authorization Receipts for AI Agents',
  description: 'Not live yet. Builder waitlist for signed authorization receipts for agent actions: authorize, verify, revoke. Non-custodial. Proposed $0.01/call via x402.',
  alternates: { canonical: '/permission-receipt-oracle' },
};

export default function PermissionReceiptOraclePage() {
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
        <p className="text-xs font-mono text-[#3ddc97] uppercase tracking-widest">Builder waitlist — not live yet</p>
        <h1 className="text-4xl md:text-5xl font-bold mt-4">Proof your agent was allowed to do that.</h1>
        <p className="mt-6 text-lg text-[#C9CDD6]">
          Permission Receipt Oracle issues signed authorization receipts for agent actions — so you can prove who
          approved what, in what scope, and revoke it when it should stop. Built for MCP and agent platforms.
        </p>
        <div className="mt-8 border border-[#3ddc97]/40 rounded-xl p-6">
          <h2 className="font-bold">Status</h2>
          <p className="mt-2 text-[#C9CDD6]">
            Not live yet. We are collecting 10 builders who actually need this before we build it. Join the waitlist
            and tell us your use case; if we hit 10, we build it and you get first access.
          </p>
        </div>
        <ul className="mt-8 space-y-3 text-[#C9CDD6] list-disc pl-6">
          <li><strong className="text-white">Authorize</strong> — your agent requests permission for a specific action hash, scope, and expiry; it gets a signed receipt.</li>
          <li><strong className="text-white">Verify</strong> — anyone can check a receipt later: valid, revoked, or expired. No account needed to verify.</li>
          <li><strong className="text-white">Revoke</strong> — kill a permission instantly; verifications after revocation fail.</li>
        </ul>
        <p className="mt-8 text-[#C9CDD6]">
          <strong className="text-white">Why not just logs?</strong> Logs are your word against theirs. A signed receipt
          is portable proof a third party — a customer, an auditor, another agent — can verify without trusting your database.
        </p>
        <p className="mt-4 text-[#C9CDD6]">
          <strong className="text-white">Non-custodial by design:</strong> we never hold funds, pay out third parties, or escrow payments. Receipts only.
        </p>
        <p className="mt-4 text-[#C9CDD6]">
          <strong className="text-white">Proposed pricing:</strong> $0.01 per call via x402 micropayments, failed calls free.
          Proposed — final pricing confirmed with waitlist builders before launch.
        </p>
        <div className="mt-10">
          <a
            href="mailto:rob@nanoempireai.com?subject=Permission%20Receipt%20Oracle%20builder%20waitlist&body=Email%3A%0AGitHub%20handle%20or%20company%3A%0AWhat%20are%20you%20building%3F%20(one%20line)%3A%0AThe%20authorization%20problem%20you%27d%20use%20this%20for%20(one%20or%20two%20sentences)%3A%0A%5B%20%5D%20Email%20me%20when%20the%20gate%20is%20hit%20or%20if%20we%20park%20it."
            className="inline-block bg-[#3ddc97] text-black font-bold px-8 py-4 rounded-lg hover:opacity-90"
          >
            Join the builder waitlist
          </a>
          <p className="mt-4 text-sm text-[#8C92A4]">
            One email when we build it or park it. Nothing else. We count only builders with a real use case toward
            the 10-builder gate — tell us yours.
          </p>
        </div>
        <div className="mt-12 space-y-4 text-[#C9CDD6]">
          <h2 className="font-bold text-white">FAQ</h2>
          <p><strong className="text-white">Is this live?</strong> No. Waitlist first; build only if 10 qualified builders join.</p>
          <p><strong className="text-white">What does a receipt contain?</strong> Agent ID, action hash, scope, expiry, timestamp, and our signature. Not your prompts, not your data.</p>
          <p><strong className="text-white">Who verifies?</strong> Anyone with the receipt — verification is the point.</p>
          <p><strong className="text-white">Custody?</strong> None. No wallets, no payouts, no escrow.</p>
        </div>
      </section>
    </main>
  );
}
