'use client';

import { useState } from 'react';

interface ClauseResult {
  clause_id: string;
  clause: string;
  status: 'SATISFIED' | 'PARTIAL' | 'MISSING';
  coverage_ratio: number;
  missing_tokens: string[];
}

interface PolicyViolation {
  code: string;
  severity: 'FATAL' | 'HIGH';
  detail: string;
}

interface GateResult {
  verdict: 'PASS' | 'CONDITIONAL_REVIEW' | 'FAIL_DISPUTED';
  coverage_score: number;
  clauses_total: number;
  clauses_satisfied: number;
  clauses_partial: number;
  clauses_missing: number;
  clause_results: ClauseResult[];
  missing_clauses: string[];
  policy_violations: PolicyViolation[];
  content_pins: {
    spec_sha256: string;
    deliverable_sha256: string;
    verdict_sha256: string;
  };
  non_custodial_notice: string;
  evaluated_at: string;
}

const PRESETS = [
  {
    label: 'Compliant Delivery (PASS)',
    clauses: 'Deliver OpenAPI 3.1 JSON specification\nInclude automated pytest regression suite\nProvide deterministic SHA-256 content pins',
    deliverable:
      'Delivered OpenAPI 3.1 JSON specification, automated pytest regression suite (42/42 passing), and deterministic SHA-256 content pins for audit verification.',
    blockPii: true,
    blockSecrets: true,
    maxBudget: '500',
    quotedAmount: '450',
  },
  {
    label: 'PII + Budget Breach (FAIL)',
    clauses: 'Provide anonymized candidate summary\nConfirm Canadian residency compliance',
    deliverable:
      'Candidate summary for john.doe@example.com (phone 613-555-0199). Confirmed Canadian residency compliance.',
    blockPii: true,
    blockSecrets: true,
    maxBudget: '300',
    quotedAmount: '475',
  },
  {
    label: 'Missing Spec Clause (FAIL)',
    clauses:
      'Deliver OpenAPI 3.1 JSON specification\nAttach signed security clearance attestation\nInclude unit test coverage report',
    deliverable: 'Delivered OpenAPI 3.1 JSON specification and unit test coverage report.',
    blockPii: false,
    blockSecrets: true,
    maxBudget: '500',
    quotedAmount: '500',
  },
];

export default function VerifyDeliverablePage() {
  const [clausesText, setClausesText] = useState(PRESETS[0].clauses);
  const [deliverableText, setDeliverableText] = useState(PRESETS[0].deliverable);
  const [blockPii, setBlockPii] = useState(PRESETS[0].blockPii);
  const [blockSecrets, setBlockSecrets] = useState(PRESETS[0].blockSecrets);
  const [maxBudget, setMaxBudget] = useState(PRESETS[0].maxBudget);
  const [quotedAmount, setQuotedAmount] = useState(PRESETS[0].quotedAmount);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GateResult | null>(null);

  function loadPreset(p: (typeof PRESETS)[number]) {
    setClausesText(p.clauses);
    setDeliverableText(p.deliverable);
    setBlockPii(p.blockPii);
    setBlockSecrets(p.blockSecrets);
    setMaxBudget(p.maxBudget);
    setQuotedAmount(p.quotedAmount);
    setResult(null);
    setError(null);
  }

  async function runVerification() {
    setLoading(true);
    setError(null);
    try {
      const spec_clauses = clausesText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const policy_checks: Record<string, unknown> = {
        block_pii: blockPii,
        block_secrets: blockSecrets,
      };
      if (maxBudget.trim() !== '') policy_checks.max_budget_usd = Number(maxBudget);
      if (quotedAmount.trim() !== '') policy_checks.quoted_amount_usd = Number(quotedAmount);

      const resp = await fetch('/api/verify-deliverable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec_clauses,
          deliverable_text: deliverableText,
          policy_checks,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data?.error || `HTTP ${resp.status}`);
      } else {
        setResult(data);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  }

  const verdictStyle =
    result?.verdict === 'PASS'
      ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300'
      : result?.verdict === 'CONDITIONAL_REVIEW'
        ? 'bg-amber-950/80 border-amber-500 text-amber-300'
        : 'bg-rose-950/80 border-rose-500 text-rose-300';

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-12">
      <div className="max-w-5xl mx-auto space-y-8">
        <header className="space-y-3 border-b border-slate-800 pb-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-mono text-emerald-300">
            100% NON-CUSTODIAL · SUB-50MS DETERMINISTIC · REST + MCP TOOL #10
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
            Agent Deliverable &amp; Spec Verification Gate
          </h1>
          <p className="text-slate-400 max-w-3xl text-sm sm:text-base">
            Verify AI agent or contractor deliverables against mandatory contract clauses before acceptance or payout.
            Detects missing requirements, PII/secret leaks, and budget-ceiling overruns — emitting content-pinned
            SHA-256 hashes (<code className="text-emerald-300">spec_sha256</code>,{' '}
            <code className="text-emerald-300">deliverable_sha256</code>,{' '}
            <code className="text-emerald-300">verdict_sha256</code>) and W3C{' '}
            <code className="text-emerald-300">traceparent</code> receipts.
          </p>
        </header>

        <section className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => loadPreset(p)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-400 hover:text-white transition"
            >
              Load: {p.label}
            </button>
          ))}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="block text-xs font-mono uppercase tracking-wider text-slate-400">
              Mandatory Spec / SOW Clauses (one per line)
            </label>
            <textarea
              rows={7}
              value={clausesText}
              onChange={(e) => setClausesText(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="space-y-2">
            <label className="block text-xs font-mono uppercase tracking-wider text-slate-400">
              Submitted Deliverable Text
            </label>
            <textarea
              rows={7}
              value={deliverableText}
              onChange={(e) => setDeliverableText(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </section>

        <section className="flex flex-wrap items-end gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={blockPii}
              onChange={(e) => setBlockPii(e.target.checked)}
              className="rounded border-slate-600"
            />
            Block PII (email / phone / SSN-SIN)
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={blockSecrets}
              onChange={(e) => setBlockSecrets(e.target.checked)}
              className="rounded border-slate-600"
            />
            Block API Keys / Secrets
          </label>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-slate-400">Max Budget ($):</span>
            <input
              type="number"
              value={maxBudget}
              onChange={(e) => setMaxBudget(e.target.value)}
              className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm font-mono text-white"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-slate-400">Quoted ($):</span>
            <input
              type="number"
              value={quotedAmount}
              onChange={(e) => setQuotedAmount(e.target.value)}
              className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm font-mono text-white"
            />
          </div>
          <button
            type="button"
            onClick={runVerification}
            disabled={loading}
            className="ml-auto rounded-xl bg-emerald-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
          >
            {loading ? 'Verifying...' : 'Run Deterministic Gate'}
          </button>
        </section>

        {error && (
          <div className="rounded-xl border border-rose-500/60 bg-rose-950/60 p-4 text-sm text-rose-200">
            Error: {error}
          </div>
        )}

        {result && (
          <section className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className={`rounded-xl border px-4 py-2 font-mono text-lg font-bold ${verdictStyle}`}>
                VERDICT: {result.verdict}
              </div>
              <div className="flex gap-6 text-sm font-mono">
                <div>
                  <span className="text-slate-400">Coverage: </span>
                  <span className="text-white font-bold">{result.coverage_score}%</span>
                </div>
                <div>
                  <span className="text-slate-400">Clauses: </span>
                  <span className="text-emerald-300">{result.clauses_satisfied} pass</span>
                  {' / '}
                  <span className="text-amber-300">{result.clauses_partial} partial</span>
                  {' / '}
                  <span className="text-rose-300">{result.clauses_missing} missing</span>
                </div>
              </div>
            </div>

            {result.policy_violations.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-xs font-mono uppercase tracking-wider text-rose-400">Policy Violations</h2>
                {result.policy_violations.map((v, i) => (
                  <div key={i} className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs font-mono text-rose-200">
                    [{v.severity}] {v.code}: {v.detail}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <h2 className="text-xs font-mono uppercase tracking-wider text-slate-400">Clause-by-Clause Scorecard</h2>
              <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 overflow-hidden">
                {result.clause_results.map((c) => (
                  <div key={c.clause_id} className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 px-4 py-2.5 text-xs font-mono">
                    <div className="flex items-center gap-3">
                      <span className="text-slate-500">{c.clause_id}</span>
                      <span className="text-slate-100">{c.clause}</span>
                    </div>
                    <span
                      className={
                        c.status === 'SATISFIED'
                          ? 'text-emerald-400 font-bold'
                          : c.status === 'PARTIAL'
                            ? 'text-amber-400 font-bold'
                            : 'text-rose-400 font-bold'
                      }
                    >
                      {c.status} ({Math.round(c.coverage_ratio * 100)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-300">
              <div className="text-slate-400 uppercase tracking-wider mb-1">Content Pins (Tamper-Evident SHA-256)</div>
              <div className="truncate">spec_sha256:        {result.content_pins.spec_sha256}</div>
              <div className="truncate">deliverable_sha256: {result.content_pins.deliverable_sha256}</div>
              <div className="truncate text-emerald-300">verdict_sha256:     {result.content_pins.verdict_sha256}</div>
            </div>
            <p className="text-xs text-slate-500">{result.non_custodial_notice}</p>
          </section>
        )}

        <footer className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 text-xs font-mono text-slate-400 space-y-2">
          <div>REST Endpoint: <span className="text-emerald-300">POST https://www.nanoempireai.com/api/verify-deliverable</span></div>
          <div>MCP Tool #10:  <span className="text-emerald-300">deliverable_verify_gate</span> on <span className="text-emerald-300">https://www.nanoempireai.com/api/mcp</span></div>
          <div>Custom Rule Packs &amp; Founding Engineering Pilot: <span className="text-white">rob@nanoempireai.com</span></div>
        </footer>
      </div>
    </main>
  );
}
