'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';

interface ProvisionResponse {
  ok?: boolean;
  kid?: string;
  tier?: string;
  scopes?: string[];
  expires_utc?: string;
  api_key?: string;
  error?: string;
}

function CheckoutSuccessInner() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('session_id') || '';
  const [loading, setLoading] = useState(Boolean(sessionId));
  const [data, setData] = useState<ProvisionResponse | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/checkout/provision', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: sessionId }),
        });
        const json = (await res.json()) as ProvisionResponse;
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) {
          setData({ error: err instanceof Error ? err.message : 'Provisioning request failed' });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  function copy(label: string, text: string) {
    navigator.clipboard?.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-12">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="space-y-2 border-b border-slate-800 pb-5">
          <span className="inline-flex items-center rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-xs font-mono text-emerald-300">
            NANO EMPIRE AI · SELF-SERVE API &amp; MCP PROVISIONING
          </span>
          <h1 className="text-3xl font-bold text-white">Payment Confirmed — Your Metered Key</h1>
          <p className="text-sm text-slate-400">
            100% non-custodial by design. Save your <code className="text-emerald-300">ne_live_...</code> key below;
            it works across Deliverable Verification Gate, BidShield RFP Shredder, A2A JSON-RPC, and MCP.
          </p>
        </header>

        {!sessionId && (
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-6 space-y-3">
            <p className="text-sm text-slate-300">
              No Stripe <code className="text-sky-300">session_id</code> found in the URL. Complete checkout from{' '}
              <Link href="/verify" className="text-sky-400 hover:underline">/verify</Link> or{' '}
              <Link href="/shredder" className="text-sky-400 hover:underline">/shredder</Link>, or email your receipt
              to <code className="text-slate-200">rob@nanoempireai.com</code>.
            </p>
          </div>
        )}

        {loading && (
          <div role="status" className="rounded-xl bg-slate-900 border border-slate-800 p-6 text-sm text-sky-300">
            Verifying Stripe payment session and minting your signed <code>ne_live_</code> key...
          </div>
        )}

        {!loading && data?.error && (
          <div role="alert" className="rounded-xl bg-rose-950/60 border border-rose-700 p-5 text-sm text-rose-200 space-y-2">
            <p className="font-semibold">Provisioning Note</p>
            <p>{data.error}</p>
          </div>
        )}

        {!loading && data?.ok && data.api_key && (
          <section className="space-y-5">
            <div className="rounded-xl bg-slate-900 border border-emerald-600/40 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono uppercase text-emerald-300">
                  Tier: {data.tier} · Key ID: {data.kid} · Expires: {data.expires_utc?.slice(0, 10)}
                </span>
                <button
                  type="button"
                  onClick={() => copy('key', data.api_key!)}
                  className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-3 py-1.5 text-xs"
                >
                  {copied === 'key' ? 'Copied Key!' : 'Copy API Key'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-emerald-300">
                {data.api_key}
              </pre>
            </div>

            <div className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Quickstart — REST (`curl`)</h2>
                <button
                  type="button"
                  onClick={() =>
                    copy(
                      'curl',
                      `curl -sS -X POST https://www.nanoempireai.com/api/verify-deliverable -H "Authorization: Bearer ${data.api_key}" -H "Content-Type: application/json" -d '{"spec_clauses":["Deliver OpenAPI 3.1 spec"],"deliverable_text":"Delivered OpenAPI 3.1 spec."}'`,
                    )
                  }
                  className="text-xs text-sky-400 hover:underline font-mono"
                >
                  {copied === 'curl' ? 'Copied!' : 'Copy curl'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-slate-200">
{`curl -sS -X POST https://www.nanoempireai.com/api/verify-deliverable \\
  -H "Authorization: Bearer ${data.api_key}" \\
  -H "Content-Type: application/json" \\
  -d '{"spec_clauses":["Deliver OpenAPI 3.1 spec"],"deliverable_text":"Delivered OpenAPI 3.1 spec."}'`}
              </pre>
            </div>

            <div className="flex flex-wrap gap-4 text-sm text-sky-400">
              <Link href="/verify" className="hover:underline">Open Deliverable Gate (/verify)</Link>
              <Link href="/shredder" className="hover:underline">Open RFP Shredder (/shredder)</Link>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-950 text-slate-300 p-12">Loading...</div>}>
      <CheckoutSuccessInner />
    </Suspense>
  );
}
