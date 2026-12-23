'use client';

import { useEffect, useState } from 'react';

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
  pass: boolean;
  reasons: string[];
  spoken_summary?: string;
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
  attestation?: {
    algorithm: string;
    kid: string;
    public_key_hex: string;
    signature_hex: string;
    key_binding: string;
    jwks_uri: string | null;
  };
  proof_jws?: string;
  non_custodial_notice: string;
  evaluated_at: string;
}

interface OfflineVerifyState {
  status: 'idle' | 'verifying' | 'verified' | 'unsupported' | 'failed';
  detail: string;
  kid?: string;
}

async function verifyProofInBrowser(jws: string): Promise<OfflineVerifyState> {
  try {
    const parts = jws.split('.');
    if (parts.length !== 3) return { status: 'failed', detail: 'Malformed compact JWS' };
    const b64uToBytes = (s: string) => {
      const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
      const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
      return Uint8Array.from(bin, (c) => c.charCodeAt(0));
    };
    const header = JSON.parse(new TextDecoder().decode(b64uToBytes(parts[0]))) as { kid?: string; alg?: string };
    const jwksResp = await fetch('/.well-known/jwks.json');
    const jwks = (await jwksResp.json()) as { keys?: Array<{ kid?: string; x?: string }> };
    const match = (jwks.keys || []).find((k) => k.kid === header.kid);
    if (!match || !match.x) {
      return {
        status: 'failed',
        kid: header.kid,
        detail: `Key ${header.kid || 'unknown'} not pinned in /.well-known/jwks.json`,
      };
    }
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      return { status: 'unsupported', kid: header.kid, detail: 'WebCrypto API unavailable in this browser context' };
    }
    const pubKey = await crypto.subtle.importKey(
      'jwk',
      { kty: 'OKP', crv: 'Ed25519', x: match.x, ext: true },
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      { name: 'Ed25519' },
      pubKey,
      b64uToBytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    return valid
      ? {
          status: 'verified',
          kid: header.kid,
          detail: `Ed25519 X-Agent-Proof JWS verified locally in your browser against /.well-known/jwks.json (kid=${header.kid})`,
        }
      : { status: 'failed', kid: header.kid, detail: 'Cryptographic Ed25519 signature check failed' };
  } catch (err) {
    return {
      status: 'unsupported',
      detail: `Browser WebCrypto Ed25519 note: ${err instanceof Error ? err.message : 'use 5-line Node.js offline verifier below'}`,
    };
  }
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

const CHECKOUT_CTA_URL =
  process.env.NEXT_PUBLIC_DELIVERABLE_GATE_STRIPE_URL ||
  'mailto:rob@nanoempireai.com?subject=Deliverable%20Gate%20%24299%2Fmo%20Founding%20Pilot&body=Hi%20Robert%2C%20I%20tested%20nanoempireai.com%2Fverify%20and%20want%20to%20run%20a%20real%20deliverable%20through%20the%20%24299%2Fmo%20Founding%20Pilot.';

const MCP_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      'nanoempire-verify': {
        url: 'https://www.nanoempireai.com/api/mcp',
        transport: 'streamable-http',
        tool: 'deliverable_verify_gate',
      },
    },
  },
  null,
  2,
);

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
  const [offlineVerify, setOfflineVerify] = useState<OfflineVerifyState>({ status: 'idle', detail: '' });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Progressive-enhancement WebMCP registration for browser & voice AI agents
  useEffect(() => {
    const mc = (navigator as unknown as { modelContext?: { registerTool?: (t: unknown) => void } }).modelContext;
    if (!mc || typeof mc.registerTool !== 'function') return;
    try {
      mc.registerTool({
        name: 'deliverable_verify_gate',
        description:
          'Non-custodial deterministic Spec-vs-Deliverable verification oracle. Returns A2A-ESCROW-RFC-v0.1 {pass, reasons[], spoken_summary}, SHA-256 content pins, and an offline-verifiable Ed25519 X-Agent-Proof JWS.',
        inputSchema: {
          type: 'object',
          required: ['spec_clauses', 'deliverable_text'],
          properties: {
            spec_clauses: { type: 'array', items: { type: 'string' } },
            deliverable_text: { type: 'string' },
            policy_checks: { type: 'object' },
          },
        },
        execute: async (input: Record<string, unknown>) => {
          const resp = await fetch('/api/verify-deliverable', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(input),
          });
          return resp.json();
        },
      });
    } catch {
      /* non-fatal in browsers without WebMCP */
    }
  }, []);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      /* ignore clipboard error */
    }
  }

  function buildMarkdownReceipt(r: GateResult): string {
    const lines = [
      `### Nano Empire AI — Deterministic Deliverable Verification Receipt`,
      `- **Verdict:** \`${r.verdict}\` (\`pass: ${r.pass}\`)`,
      `- **Coverage:** \`${r.coverage_score}%\` (${r.clauses_satisfied}/${r.clauses_total} clauses satisfied)`,
      `- **verdict_sha256:** \`${r.content_pins.verdict_sha256}\``,
      `- **spec_sha256:** \`${r.content_pins.spec_sha256}\``,
      `- **deliverable_sha256:** \`${r.content_pins.deliverable_sha256}\``,
      ...(r.reasons.length > 0 ? [`- **Reasons:** ${r.reasons.join(' | ')}`] : []),
      `- **Verified via:** https://www.nanoempireai.com/verify (100% non-custodial)`,
    ];
    return lines.join('\n');
  }

  function buildNodeOfflineVerifier(r: GateResult): string {
    const jws = r.proof_jws || '<X-Agent-Proof header>';
    return [
      `// 5-line zero-dependency offline verifier (Node.js 20+)`,
      `import crypto from 'node:crypto';`,
      `const jws = ${JSON.stringify(jws)};`,
      `const [h, p, s] = jws.split('.');`,
      `const { kid } = JSON.parse(Buffer.from(h, 'base64url').toString());`,
      `const { keys } = await (await fetch('https://www.nanoempireai.com/.well-known/jwks.json')).json();`,
      `const key = crypto.createPublicKey({ key: keys.find(k => k.kid === kid), format: 'jwk' });`,
      `console.log('VALID_ED25519:', crypto.verify(null, Buffer.from(h + '.' + p), key, Buffer.from(s, 'base64url')));`,
      `console.log('CLAIMS:', JSON.parse(Buffer.from(p, 'base64url').toString()));`,
    ].join('\n');
  }

  function loadPreset(p: (typeof PRESETS)[number]) {
    setClausesText(p.clauses);
    setDeliverableText(p.deliverable);
    setBlockPii(p.blockPii);
    setBlockSecrets(p.blockSecrets);
    setMaxBudget(p.maxBudget);
    setQuotedAmount(p.quotedAmount);
    setResult(null);
    setOfflineVerify({ status: 'idle', detail: '' });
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
      const data = (await resp.json()) as GateResult & { error?: string };
      if (!resp.ok) {
        setError(data?.error || `HTTP ${resp.status}`);
      } else {
        const proofHeader = resp.headers.get('X-Agent-Proof') || data.proof_jws || '';
        const enriched: GateResult = proofHeader ? { ...data, proof_jws: proofHeader } : data;
        setResult(enriched);
        if (proofHeader) {
          setOfflineVerify({ status: 'verifying', detail: 'Verifying Ed25519 JWS locally against /.well-known/jwks.json...' });
          const check = await verifyProofInBrowser(proofHeader);
          setOfflineVerify(check);
        }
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
            100% NON-CUSTODIAL · ERC-8004 VALIDATION ORACLE · ED25519 X-AGENT-PROOF · REST + MCP #10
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

        <section className="grid grid-cols-1 md:grid-cols-2 gap-6" aria-label="Deliverable verification inputs">
          <div className="space-y-2">
            <label htmlFor="spec-clauses-input" className="block text-xs font-mono uppercase tracking-wider text-slate-400">
              Mandatory Spec / SOW Clauses (one per line)
            </label>
            <textarea
              id="spec-clauses-input"
              aria-label="Mandatory Spec or SOW Clauses"
              rows={7}
              value={clausesText}
              onChange={(e) => setClausesText(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="deliverable-text-input" className="block text-xs font-mono uppercase tracking-wider text-slate-400">
              Submitted Deliverable Text
            </label>
            <textarea
              id="deliverable-text-input"
              aria-label="Submitted Deliverable Text"
              rows={7}
              value={deliverableText}
              onChange={(e) => setDeliverableText(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-sm font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </section>

        <section className="flex flex-wrap items-end gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4" aria-label="Verification policy checks">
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
            <label htmlFor="max-budget-input" className="text-xs font-mono text-slate-400">Max Budget ($):</label>
            <input
              id="max-budget-input"
              type="number"
              value={maxBudget}
              onChange={(e) => setMaxBudget(e.target.value)}
              className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm font-mono text-white"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="quoted-amount-input" className="text-xs font-mono text-slate-400">Quoted ($):</label>
            <input
              id="quoted-amount-input"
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
          <section className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/80 p-6" aria-live="polite" role="region" aria-label="Verification verdict">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div role="status" className={`rounded-xl border px-4 py-2 font-mono text-lg font-bold ${verdictStyle}`}>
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
            {result.spoken_summary && (
              <p className="rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-2.5 text-sm text-slate-200">
                <span className="font-mono text-xs uppercase text-slate-400 mr-2">Voice Summary:</span>
                {result.spoken_summary}
              </p>
            )}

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
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <div className="text-slate-400 uppercase tracking-wider">Content Pins &amp; Offline-Verifiable Ed25519 Proof (RFC-v0.1 pass={String(result.pass)})</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyText('receipt', buildMarkdownReceipt(result))}
                    className="rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition"
                  >
                    {copiedKey === 'receipt' ? 'Copied PR Receipt!' : 'Copy Signed Audit Receipt (MD)'}
                  </button>
                  {result.proof_jws && (
                    <button
                      type="button"
                      onClick={() => copyText('node-verify', buildNodeOfflineVerifier(result))}
                      className="rounded-lg border border-sky-500/50 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 transition"
                    >
                      {copiedKey === 'node-verify' ? 'Copied Offline Verifier!' : 'Copy 5-Line Offline Verify (Node)'}
                    </button>
                  )}
                </div>
              </div>
              <div className="truncate">spec_sha256:        {result.content_pins.spec_sha256}</div>
              <div className="truncate">deliverable_sha256: {result.content_pins.deliverable_sha256}</div>
              <div className="truncate text-emerald-300">verdict_sha256:     {result.content_pins.verdict_sha256}</div>
              {result.attestation && (
                <div className="truncate text-sky-300">
                  ed25519_kid:        {result.attestation.kid} ({result.attestation.key_binding})
                </div>
              )}
              {result.proof_jws && (
                <div className="truncate text-slate-400">X-Agent-Proof JWS:  {result.proof_jws}</div>
              )}
              {offlineVerify.status !== 'idle' && (
                <div
                  className={`mt-2 rounded-lg border px-3 py-2 text-xs ${
                    offlineVerify.status === 'verified'
                      ? 'border-emerald-500/50 bg-emerald-950/60 text-emerald-300'
                      : offlineVerify.status === 'failed'
                        ? 'border-rose-500/50 bg-rose-950/60 text-rose-300'
                        : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}
                >
                  {offlineVerify.status === 'verified' ? '✓ ZERO-TRUST BROWSER VERIFIED: ' : ''}
                  {offlineVerify.detail}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-white">Deploy the Full Gate for Your Engineering Team — $299/mo Founding Pilot</div>
                <div className="text-xs text-slate-300">
                  Custom vertical rule packs, Ed25519-attested MCP receipts, and audit-ready exports. 100% non-custodial.
                </div>
              </div>
              <a
                href={CHECKOUT_CTA_URL}
                target={CHECKOUT_CTA_URL.startsWith('http') ? '_blank' : undefined}
                rel={CHECKOUT_CTA_URL.startsWith('http') ? 'noopener noreferrer' : undefined}
                className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 transition whitespace-nowrap"
              >
                Start $299/mo Founding Pilot →
              </a>
            </div>
            <p className="text-xs text-slate-500">{result.non_custodial_notice}</p>
          </section>
        )}

        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">Drop Into Claude Code, Cursor, or MCP Scooter (10 Seconds)</h2>
              <p className="text-xs text-slate-400">
                Also compatible with Arbitova <code className="text-emerald-300">A2A-ESCROW-RFC-v0.1</code> Section 5 programmatic <code className="text-emerald-300">verificationURI</code> (<code className="text-emerald-300">{'{ pass, reasons[] }'}</code>).
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText('mcp', MCP_SNIPPET)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-emerald-300 hover:border-emerald-400 transition"
            >
              {copiedKey === 'mcp' ? 'Copied MCP Config!' : 'Copy MCP Config'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs font-mono text-slate-300">
            {MCP_SNIPPET}
          </pre>
        </section>

        <footer className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 text-xs font-mono text-slate-400 space-y-2">
          <div>REST Endpoint: <span className="text-emerald-300">POST https://www.nanoempireai.com/api/verify-deliverable</span></div>
          <div>Offline JWKS:  <a href="/.well-known/jwks.json" className="text-sky-300 underline">https://www.nanoempireai.com/.well-known/jwks.json</a> (<span className="text-slate-300">RFC 8037 Ed25519</span>)</div>
          <div>MCP Tool #10:  <span className="text-emerald-300">deliverable_verify_gate</span> on <span className="text-emerald-300">https://www.nanoempireai.com/api/mcp</span></div>
          <div>Custom Rule Packs &amp; Founding Pilot ($299/mo): <a href={CHECKOUT_CTA_URL} className="text-emerald-300 underline">Start Pilot</a> · <span className="text-white">rob@nanoempireai.com</span></div>
        </footer>
      </div>
    </main>
  );
}
