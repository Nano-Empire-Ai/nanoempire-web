import { Metadata } from 'next';
import Link from 'next/link';
import { Shield, Clock, Lock, ExternalLink, ArrowRight } from 'lucide-react';

export const metadata: Metadata = {
  title: 'HealthShield — Parked (Inquiry Only) | Nano Empire AI',
  description: 'HealthShield clinic compliance is currently parked. Explore live deterministic recall screening ($30), federal RFP compliance ($299), and annual recall data licensing ($2,400/yr).',
  alternates: { canonical: '/healthshield' },
  openGraph: {
    title: 'HealthShield — Parked (Inquiry Only) | Nano Empire AI',
    description: 'HealthShield is currently parked. Contact rob@nanoempireai.com for pilot inquiries or use RecallRadar ($30) and BidShield ($299).',
    url: 'https://www.nanoempireai.com/healthshield',
    type: 'website',
  },
};

export default function HealthShieldPage() {
  return (
    <main className="min-h-screen bg-[#07090D] text-[#F4F1EA] font-sans">
      <nav className="border-b border-[#8C92A4]/20 bg-[#07090D]/90 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 text-[#8C92A4] hover:text-white transition-colors text-sm font-mono">
            ← Back to Nano Empire AI
          </Link>
          <span className="text-xs font-mono uppercase tracking-widest text-amber-400 border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 rounded">
            PARKED — INQUIRY ONLY
          </span>
        </div>
      </nav>

      <section className="max-w-4xl mx-auto px-6 py-20 text-center">
        <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-amber-300 bg-amber-500/10 border border-amber-500/30 px-3 py-1 rounded-full mb-6">
          OFFER PARKED • NO SELF-SERVE CHECKOUT
        </span>

        <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-white mb-6">
          HealthShield Is Currently Parked
        </h1>

        <p className="text-lg text-[#8C92A4] max-w-2xl mx-auto mb-10 leading-relaxed">
          We are focused exclusively on our live, verified compliance products below. If your clinic or
          care facility needs a custom zero-PHI equipment recall check against our 54,544 US CPSC, FDA,
          and Health Canada records, email us directly or run a standard RecallRadar report.
        </p>

        <div className="grid md:grid-cols-3 gap-6 text-left mb-12">
          <div className="rounded-2xl border border-[#8C92A4]/20 bg-[#0f1423]/70 p-6 flex flex-col justify-between">
            <div>
              <div className="text-xs font-mono text-cyan-400 mb-2">LIVE • $30 USD</div>
              <h2 className="text-lg font-bold text-white mb-2">RecallRadar Report</h2>
              <p className="text-sm text-[#8C92A4] mb-4">
                Screen any SKU or equipment model list against 54,544 CPSC, FDA &amp; Health Canada notices.
              </p>
            </div>
            <Link href="/recall-report" className="inline-flex items-center gap-1.5 text-sm font-semibold text-cyan-400 hover:text-cyan-300">
              Open RecallRadar <ArrowRight size={15} />
            </Link>
          </div>

          <div className="rounded-2xl border border-[#8C92A4]/20 bg-[#0f1423]/70 p-6 flex flex-col justify-between">
            <div>
              <div className="text-xs font-mono text-amber-400 mb-2">LIVE • $299 USD</div>
              <h2 className="text-lg font-bold text-white mb-2">BidShield RFP Pilot</h2>
              <p className="text-sm text-[#8C92A4] mb-4">
                Deterministic 19-column federal RFP compliance matrix &amp; fatal-gate triage in under 24h.
              </p>
            </div>
            <Link href="/bidshield" className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-400 hover:text-amber-300">
              Open BidShield <ArrowRight size={15} />
            </Link>
          </div>

          <div className="rounded-2xl border border-[#8C92A4]/20 bg-[#0f1423]/70 p-6 flex flex-col justify-between">
            <div>
              <div className="text-xs font-mono text-emerald-400 mb-2">LIVE • $2,400/YR</div>
              <h2 className="text-lg font-bold text-white mb-2">RecallRadar Data API</h2>
              <p className="text-sm text-[#8C92A4] mb-4">
                Self-serve annual API access to all 54,544 normalized safety recall records.
              </p>
            </div>
            <Link href="/licensing" className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-400 hover:text-emerald-300">
              Open Data Licensing <ArrowRight size={15} />
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-2xl mx-auto mb-10 text-left">
          <div className="p-4 rounded-xl border border-[#8C92A4]/20 bg-[#0f1423]/50 flex items-center gap-3">
            <Shield size={18} className="text-emerald-400 shrink-0" />
            <span className="text-xs text-[#8C92A4]">Zero PHI — equipment models only</span>
          </div>
          <div className="p-4 rounded-xl border border-[#8C92A4]/20 bg-[#0f1423]/50 flex items-center gap-3">
            <Clock size={18} className="text-emerald-400 shrink-0" />
            <span className="text-xs text-[#8C92A4]">54,544 verified safety notices</span>
          </div>
          <div className="p-4 rounded-xl border border-[#8C92A4]/20 bg-[#0f1423]/50 flex items-center gap-3">
            <Lock size={18} className="text-emerald-400 shrink-0" />
            <span className="text-xs text-[#8C92A4]">Ed25519 signed audit reports</span>
          </div>
        </div>

        <a
          href="mailto:rob@nanoempireai.com?subject=Custom%20Recall%20Screening%20Inquiry"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition-colors"
        >
          Email rob@nanoempireai.com for Custom Inquiries
          <ExternalLink size={16} />
        </a>
      </section>
    </main>
  );
}
