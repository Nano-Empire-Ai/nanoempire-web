"use client";

import { useState } from "react";

type GuardResult = {
  guard_verdict?: string;
  results?: {
    has_recall?: boolean;
    match_count?: number;
    highest_severity?: string;
    sources?: string[];
  }[];
  dataset_count?: number;
};

export default function UpcChecker() {
  const [upc, setUpc] = useState("");
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [result, setResult] = useState<GuardResult | null>(null);

  async function check() {
    if (!upc.trim() && !name.trim()) {
      setStatus("error");
      setResult(null);
      return;
    }
    setStatus("loading");
    setResult(null);
    try {
      const res = await fetch("https://recallguard.nanoempireai.com/api/v1/guard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ name: name.trim(), brand: brand.trim(), upc: upc.trim() }] }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as GuardResult;
      setResult(data);
      setStatus("done");
    } catch {
      setStatus("error");
    }
  }

  const verdict = result?.guard_verdict;
  const first = result?.results?.[0];
  const blocked = verdict === "BLOCK_OR_UNLOCK" || first?.has_recall;

  const inputCls =
    "w-full rounded-lg border border-[#8C92A4]/30 bg-[#0D1117] px-4 py-3 text-white placeholder:text-[#8C92A4]/60 focus:border-[#00B5E2] focus:outline-none";

  return (
    <section aria-label="Free recall lookup by UPC" className="rounded-2xl border border-[#00B5E2]/30 bg-[#0D1117] p-6 md:p-8 my-10">
      <h2 className="text-2xl font-bold text-white mb-2">Free recall lookup by UPC</h2>
      <p className="text-[#8C92A4] mb-6">
        Enter the barcode — product name and brand make the check stronger. Screens 54,000+ CPSC, FDA and
        Health Canada records, rebuilt daily. No payment, no signup.
      </p>
      <div className="grid gap-4 md:grid-cols-3">
        <label className="block">
          <span className="text-xs font-mono uppercase tracking-wider text-[#00B5E2]">UPC / GTIN</span>
          <input className={inputCls} value={upc} onChange={(e) => setUpc(e.target.value)} placeholder="e.g. 012345678905" inputMode="numeric" />
        </label>
        <label className="block">
          <span className="text-xs font-mono uppercase tracking-wider text-[#00B5E2]">Product name</span>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Snuga Swing" />
        </label>
        <label className="block">
          <span className="text-xs font-mono uppercase tracking-wider text-[#00B5E2]">Brand</span>
          <input className={inputCls} value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Fisher-Price" />
        </label>
      </div>
      <button
        onClick={check}
        disabled={status === "loading"}
        className="mt-6 rounded-lg bg-[#00B5E2] px-6 py-3 font-bold text-black hover:bg-[#00B5E2]/90 disabled:opacity-50"
      >
        {status === "loading" ? "Checking…" : "Check this product — free"}
      </button>

      {status === "error" && (
        <p className="mt-6 rounded-lg border border-[#FF4444]/40 bg-[#FF4444]/10 p-4 text-[#FF8888]">
          Enter at least a UPC or a product name, then try again. If the checker is unreachable, browse the{" "}
          <a className="underline" href="/recalls">federal recalls index</a> instead.
        </p>
      )}

      {status === "done" && result && (
        <div
          className={`mt-6 rounded-lg border p-5 ${
            blocked ? "border-[#FF4444]/50 bg-[#FF4444]/10" : "border-emerald-500/40 bg-emerald-500/10"
          }`}
          role="status"
        >
          <p className={`text-xl font-extrabold ${blocked ? "text-[#FF6666]" : "text-emerald-400"}`}>
            {blocked ? "BLOCK — matching recall record found" : "CLEAR — no matching recall record found"}
          </p>
          <p className="mt-2 text-[#C9CDD6]">
            {blocked
              ? `${first?.match_count ?? 1} matching record(s)${first?.highest_severity ? `, highest severity: ${first.highest_severity}` : ""}${
                  first?.sources?.length ? `, sources: ${first.sources.join(", ")}` : ""
                }. Do not list this item until you have seen the full notice, hazard and remedy. Full match detail is available via the $0.10 match API or a $30 signed report.`
              : "No match was found for the identifiers you entered. CLEAR is safety intelligence, not a legal guarantee — it is only as good as the identifiers supplied. Add name and brand for a stronger check."}
          </p>
        </div>
      )}
    </section>
  );
}
