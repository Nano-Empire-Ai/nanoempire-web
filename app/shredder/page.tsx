'use client';

import React, { useState } from 'react';
import Link from 'next/link';

interface ShreddedRow {
  req_id: string;
  section_ref: string;
  source_doc: 'BASE_RFP' | 'ADDENDUM';
  line_anchor: number;
  obligation_level: 'MANDATORY' | 'RATED' | 'CONDITIONAL' | 'EXEMPT_OR_NEGATED';
  category: string;
  risk_flag: 'FATAL_TRAP' | 'HIGH' | 'MEDIUM' | 'STANDARD';
  estimated_exposure_usd: number;
  verbatim_text: string;
  evidence_required: string;
  review_priority: string;
}

interface ShredderResponse {
  solicitation_id: string;
  summary: {
    total_requirements_detected: number;
    returned_rows: number;
    truncated_for_sandbox: boolean;
    mandatory_count: number;
    rated_count: number;
    negated_count: number;
    fatal_traps_count: number;
    high_risk_count: number;
    total_estimated_exposure_usd: number;
    addenda_rows_count: number;
  };
  spoken_summary: string;
  matrix_sha256: string;
  rows: ShreddedRow[];
  csv_content: string;
  proof_jws?: string;
  metered?: {
    tier: string;
    remaining_today: number;
    limit_per_day: number;
    upgrade_url: string | null;
  };
  error?: string;
}

const SAMPLE_RFP = `Section 3.1 Mandatory Security & Bonding
M1. The Contractor shall hold a valid Facility Security Clearance (FSC) at the Secret level prior to bid closing.
M2. The Bidder must provide a 100% performance bond and payment bond within 10 business days of contract award.
M3. All deliverable data must remain in Canadian data residency environments compliant with PIPEDA.
Section 3.2 Rated Evaluation Criteria
R1. The Bidder should demonstrate at least 5 years of ISO 27001 cybersecurity delivery experience.
R2. The Project Manager should hold active PMP certification with 3 federal client references.
Section 3.3 Administrative Waivers
A mandatory site visit is not required for this solicitation.`;

const SAMPLE_ADDENDUM = `Addendum 1 — Schedule Update
The Contractor shall submit monthly progress reports within 5 business days of month end.`;

const STRIPE_PILOT_URL =
  process.env.NEXT_PUBLIC_BIDSHIELD_PILOT_STRIPE_URL || 'https://buy.stripe.com/00weVec6g7v9eOLbocfAc0v';

export default function ShredderPlaygroundPage() {
  const [solicitationId, setSolicitationId] = useState('PW-26-0118');
  const [naicsCode, setNaicsCode] = useState('541512');
  const [solicitationText, setSolicitationText] = useState(SAMPLE_RFP);
  const [addendaText, setAddendaText] = useState(SAMPLE_ADDENDUM);
  const [apiKey, setApiKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ShredderResponse | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function handleShred(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey.trim()) {
        headers['X-API-Key'] = apiKey.trim();
      }
      const res = await fetch('/api/bidshield/shred', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          solicitation_id: solicitationId,
          naics_code: naicsCode,
          solicitation_text: solicitationText,
          addenda_text: addendaText.trim() || undefined,
        }),
      });
      const data = (await res.json()) as ShredderResponse;
      if (!res.ok) {
        setError(data.error || `Request failed (${res.status})`);
        setResult(null);
      } else {
        setResult(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }

  function handleDownloadCsv() {
    if (!result?.csv_content) return;
    const blob = new Blob([result.csv_content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bidshield-${(result.solicitation_id || 'matrix').replace(/[^A-Za-z0-9_-]/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function copyText(label: string, text: string) {
    navigator.clipboard?.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-10">
      <div className="max-w-6xl mx-auto space-y-8">
        <header className="space-y-3 border-b border-slate-800 pb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-xs font-mono text-emerald-300">
              DETERMINISTIC · ZERO-LLM · ED25519 SIGNED · NON-CUSTODIAL
            </span>
            <nav aria-label="Related tools" className="flex gap-4 text-sm text-sky-400">
              <Link href="/verify" className="hover:underline">Deliverable Gate (/verify)</Link>
              <Link href="/bidshield" className="hover:underline">BidShield</Link>
              <Link href="/llms.txt" className="hover:underline">llms.txt</Link>
            </nav>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
            BidShield Hosted RFP Compliance Shredder API
          </h1>
          <p className="text-slate-300 max-w-3xl text-sm sm:text-base">
            Paste any federal RFP, SOW, or PWS (plus Addenda) to deterministically extract mandatory, rated, and negated
            clauses into an Excel-safe 19-column compliance matrix CSV with fatal-trap tagging and pinned Ed25519{' '}
            <code className="text-sky-300">X-Agent-Proof</code> JWS receipts.
          </p>
        </header>

        <form onSubmit={handleShred} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="solicitation-id" className="block text-xs font-mono uppercase text-slate-400 mb-1">
                  Solicitation ID
                </label>
                <input
                  id="solicitation-id"
                  type="text"
                  value={solicitationId}
                  onChange={(e) => setSolicitationId(e.target.value)}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="naics-code" className="block text-xs font-mono uppercase text-slate-400 mb-1">
                  NAICS Code (Optional)
                </label>
                <input
                  id="naics-code"
                  type="text"
                  value={naicsCode}
                  onChange={(e) => setNaicsCode(e.target.value)}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="solicitation-text" className="text-xs font-mono uppercase text-slate-400">
                  Base RFP / SOW / PWS Text
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setSolicitationText(SAMPLE_RFP);
                    setAddendaText(SAMPLE_ADDENDUM);
                  }}
                  className="text-xs text-sky-400 hover:underline"
                >
                  Load Sample Federal RFP
                </button>
              </div>
              <textarea
                id="solicitation-text"
                rows={9}
                required
                value={solicitationText}
                onChange={(e) => setSolicitationText(e.target.value)}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 p-3 text-sm font-mono text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="addenda-text" className="block text-xs font-mono uppercase text-slate-400 mb-1">
                Addenda / Amendments Text (Optional)
              </label>
              <textarea
                id="addenda-text"
                rows={3}
                value={addendaText}
                onChange={(e) => setAddendaText(e.target.value)}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 p-3 text-sm font-mono text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <aside className="space-y-4 rounded-xl bg-slate-900/70 border border-slate-800 p-5 h-fit">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-200">
              Metered API &amp; MCP Access
            </h2>
            <p className="text-xs text-slate-400">
              Free sandbox: <strong>5 shreds/day</strong> (up to 15 clauses). Pass a metered{' '}
              <code className="text-emerald-300">ne_live_...</code> key for up to <strong>500 clauses/RFP</strong> &amp;{' '}
              <strong>500–25,000 shreds/day</strong>.
            </p>
            <div>
              <label htmlFor="api-key" className="block text-xs font-mono uppercase text-slate-400 mb-1">
                API Key (Optional — Sandbox if blank)
              </label>
              <input
                id="api-key"
                type="password"
                placeholder="ne_live_..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white focus:border-sky-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold py-2.5 text-sm transition"
            >
              {loading ? 'Shredding RFP...' : 'Shred into 19-Column Matrix'}
            </button>

            <div className="pt-3 border-t border-slate-800 space-y-2">
              <a
                href={STRIPE_PILOT_URL}
                className="block w-full text-center rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-medium py-2 text-xs transition"
              >
                Get Metered API Key — $299 CAD Pilot / $999 USD/mo Retainer
              </a>
              <p className="text-[11px] text-slate-400">
                Also live as MCP Tool #11 (<code className="text-slate-300">bidshield_shred_rfp_matrix</code>) at{' '}
                <code className="text-slate-300">/api/mcp</code> &amp; A2A JSON-RPC at{' '}
                <code className="text-slate-300">/api/a2a</code>.
              </p>
            </div>
          </aside>
        </form>

        {error && (
          <div role="alert" className="rounded-lg bg-rose-950/60 border border-rose-700 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {result && (
          <section aria-live="polite" role="status" className="space-y-6">
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-slate-400">
                    SOLICITATION {result.solicitation_id} · MATRIX SHA-256: {result.matrix_sha256.slice(0, 16)}…
                  </div>
                  <p className="text-base font-medium text-white mt-1">{result.spoken_summary}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadCsv}
                    className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-4 py-2 text-xs"
                  >
                    Download 19-Column CSV
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        'curl',
                        `curl -sS -X POST https://www.nanoempireai.com/api/bidshield/shred?format=csv -H "Content-Type: application/json" -d '${JSON.stringify({ solicitation_id: result.solicitation_id, solicitation_text: solicitationText.slice(0, 200) })}'`,
                      )
                    }
                    className="rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-2 text-xs font-mono"
                  >
                    {copied === 'curl' ? 'Copied curl!' : 'Copy curl (?format=csv)'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                  <div className="text-xs text-slate-400">Requirements</div>
                  <div className="text-xl font-bold text-white">{result.summary.total_requirements_detected}</div>
                </div>
                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                  <div className="text-xs text-slate-400">Mandatory</div>
                  <div className="text-xl font-bold text-sky-400">{result.summary.mandatory_count}</div>
                </div>
                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                  <div className="text-xs text-slate-400">Fatal Traps</div>
                  <div className={`text-xl font-bold ${result.summary.fatal_traps_count > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {result.summary.fatal_traps_count}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                  <div className="text-xs text-slate-400">Negated / Waived</div>
                  <div className="text-xl font-bold text-emerald-300">{result.summary.negated_count}</div>
                </div>
                <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                  <div className="text-xs text-slate-400">Decision Exposure</div>
                  <div className="text-xl font-bold text-amber-300">
                    ${result.summary.total_estimated_exposure_usd.toLocaleString()}
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900 text-slate-400 font-mono uppercase">
                  <tr>
                    <th className="p-3">ID</th>
                    <th className="p-3">Section / Src</th>
                    <th className="p-3">Obligation</th>
                    <th className="p-3">Risk</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">Verbatim Requirement &amp; Evidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 bg-slate-950">
                  {result.rows.map((row) => (
                    <tr key={row.req_id} className="hover:bg-slate-900/50">
                      <td className="p-3 font-mono text-sky-300 whitespace-nowrap">{row.req_id}</td>
                      <td className="p-3 font-mono text-slate-300 whitespace-nowrap">
                        {row.section_ref}
                        <div className="text-[10px] text-slate-500">
                          {row.source_doc} · L{row.line_anchor}
                        </div>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[11px] ${
                            row.obligation_level === 'MANDATORY'
                              ? 'bg-sky-500/15 text-sky-300'
                              : row.obligation_level === 'EXEMPT_OR_NEGATED'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {row.obligation_level}
                        </span>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[11px] ${
                            row.risk_flag === 'FATAL_TRAP'
                              ? 'bg-rose-500/20 text-rose-300 font-semibold'
                              : row.risk_flag === 'HIGH'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {row.risk_flag}
                        </span>
                      </td>
                      <td className="p-3 text-slate-200 whitespace-nowrap">{row.category}</td>
                      <td className="p-3 text-slate-200 max-w-xl">
                        <div>{row.verbatim_text}</div>
                        <div className="text-[11px] text-slate-400 mt-1">Evidence: {row.evidence_required}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
