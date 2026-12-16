import React from "react";

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[#07090D] text-[#F4F1EA] font-sans py-16 px-6">
      <div className="max-w-3xl mx-auto space-y-8">
        <div>
          <a href="/" className="text-xs font-mono text-[#00B5E2] hover:underline">← Back to Nano Empire AI</a>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white font-mono uppercase mt-4">Terms of Service &amp; Data License</h1>
          <p className="text-xs font-mono text-[#8C92A4] mt-2">Effective Date: October 25, 2026 · Version 1.4</p>
        </div>

        <section className="space-y-3 text-sm text-[#8C92A4] leading-relaxed">
          <h2 className="text-lg font-bold text-white font-mono uppercase">1. Scope of Services</h2>
          <p>
            Nano Empire AI (&quot;Nano Empire&quot;, operated as a sole proprietorship by Robert Lambert) provides machine-payable product recall data APIs (RecallGuard via HTTP 402 on Base), self-serve inventory compliance reports (RecallRadar via Stripe), adversarial MCP verification manifests (SkillProof), and deterministic solicitation/claim audit reports (BidShield &amp; ClaimShield).
          </p>
        </section>

        <section className="space-y-3 text-sm text-[#8C92A4] leading-relaxed">
          <h2 className="text-lg font-bold text-white font-mono uppercase">2. Data Provenance &amp; Sovereign License ($2,400/yr)</h2>
          <p>
            Underlying federal recall records originate from public-domain U.S. CPSC, U.S. FDA, NHTSA, Health Canada, and Transport Canada enforcement disclosures. Nano Empire&apos;s proprietary normalization, GTIN/UPC cross-walking, severity scoring, and cryptographic SHA-256/Ed25519 attestation wrappers are licensed per seat or per enterprise entity. Sovereign Data License holders receive commercial catalog vetting rights and daily delta feeds.
          </p>
        </section>

        <section className="space-y-3 text-sm text-[#8C92A4] leading-relaxed">
          <h2 className="text-lg font-bold text-white font-mono uppercase">3. No Legal or Medical Advice &amp; Liability Cap</h2>
          <p>
            All RecallRadar, SkillProof, BidShield, and ClaimShield outputs are deterministic engineering and regulatory triage artifacts. They do not constitute formal legal representation or medical advice. Every citation is bound to a verbatim source span and SHA-256 document hash so human operators can verify primary sources before filing or shipping. Total cumulative liability under any tier is strictly capped at the fees paid by the customer in the preceding twelve (12) months.
          </p>
        </section>

        <section className="space-y-3 text-sm text-[#8C92A4] leading-relaxed">
          <h2 className="text-lg font-bold text-white font-mono uppercase">4. Service Level Agreement (SLA) &amp; x402 Finality</h2>
          <p>
            Onchain x402 settlements on Base Mainnet are final upon block confirmation. If a paid API call fails due to a server-side 5xx error after valid x402 payment header submission, Nano Empire issues 10x replacement execution credits upon presentation of the transaction hash to <a href="mailto:rob@nanoempireai.com" className="text-[#00B5E2] hover:underline">rob@nanoempireai.com</a>.
          </p>
        </section>

        <section className="space-y-3 text-sm text-[#8C92A4] leading-relaxed">
          <h2 className="text-lg font-bold text-white font-mono uppercase">5. Subscriptions, Auto-Renewal &amp; Cancellation</h2>
          <p>
            Recurring plans (RecallGuard Merchant Shield at $99 CAD/month, BidShield Proposal Retainer at $999 USD/month, and Annual Data License at $2,400 USD/year) automatically renew at the stated price and billing interval until canceled. You may cancel at any time before your next billing date with zero cancellation fees via your Stripe Billing Portal link or by emailing <a href="mailto:rob@nanoempireai.com" className="text-[#00B5E2] hover:underline">rob@nanoempireai.com</a>. Cancellation stops future recurring charges while keeping access active through the end of your paid billing period.
          </p>
        </section>

        <section className="space-y-3 text-sm text-[#8C92A4] leading-relaxed">
          <h2 className="text-lg font-bold text-white font-mono uppercase">6. Copyright, Transient Uploads &amp; DMCA Notice</h2>
          <p>
            User-supplied CSV manifests and RFP files are processed transiently in-browser or in ephemeral memory solely to generate the user&apos;s private report and are never published as public user-generated content. If you believe any material hosted on nanoempireai.com infringes your copyright, send a written notice identifying the copyrighted work and exact URL to Nano Empire AI (Robert Lambert), Ottawa, Ontario, Canada at <a href="mailto:rob@nanoempireai.com" className="text-[#00B5E2] hover:underline">rob@nanoempireai.com</a>.
          </p>
        </section>
      </div>
    </main>
  );
}
