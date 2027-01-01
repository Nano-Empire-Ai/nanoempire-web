"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BASE_QUESTIONS_BEFORE_Q9,
  DUAL_BYLAW_BANNER_COPY,
  Q10_HERITAGE,
  Q9A_OPTIONS,
  Q9B_ABOVE_GRADE_OPTIONS,
  Q9B_COACH_HOUSE_OPTIONS,
  evaluateChecker,
  shouldShowQ9bAboveGrade,
  shouldShowQ9bCoachHouse,
} from "@/lib/ottawa-suite-checker";

const faqs = [
  ["Can I add a basement apartment in Barrhaven, Kanata, Orléans or Nepean under 2026 zoning?", "In most cases yes, if the house is a detached, semi-detached, duplex, linked-detached or townhouse dwelling on a fully serviced lot and the lot stays at three units or fewer (two total on private services). Ottawa is currently in a dual by-law period (2008-250 and 2026-50 enacted March 11, 2026; more restrictive rule applies while appeals continue). A building permit is required before construction. (City of Ottawa, checked Dec 28, 2026.)"],
  ["What is the minimum ceiling height for a legal basement apartment in Ottawa?", "1.95 metres in the suite's rooms and 1.85 metres under beams and ducts, under the Ontario Building Code (Division B 9.5.3). Measure floor to underside of joists — this is the single most common blocker. (OBC 2024 municipal guide, revised Feb 11, 2026.)"],
  ["Can I get the Canada Secondary Suite Loan of $80,000 at 2%?", "No — and be careful with sites that say you can. The program was announced in 2024 but Budget 2025 states it 'will not be implemented.' What does exist since Jan 15, 2025 is insured mortgage refinancing for secondary suites: up to 90% of post-renovation value, up to $2M, amortized up to 30 years. The Multigenerational Home Renovation Tax Credit provides up to $7,250 (14.5% of up to $50,000 in qualifying costs) if eligible — a senior or DTC-eligible adult living with a qualifying relation; CRA rules apply. (Finance Canada Dec 10, 2024; Budget 2025 Annex 3; CRA MHRTC pages checked Dec 29, 2026.)"],
  ["What does a legal basement apartment cost in Ottawa, including egress and fire separation?", "Published 2026 Ottawa ranges conflict wildly ($30k–$180k) because scope differs. A realistic planning range for a legal basement suite is $80,000–$120,000, with egress windows roughly $3,500–$6,000 each. Treat any single number without a site visit as marketing. Our feasibility report itemizes your house, not an average."],
  ["Coach house in Greely, Manotick or Osgoode on septic and well — what blocks it?", "Servicing capacity and private-services caps. On private services (septic and well), lots are capped at one additional unit (two total) regardless of capacity, and added bedrooms can still exceed septic design capacity (full replacement commonly published at $25,000–$50,000+ in 2026 Ontario guides depending on system class; tank-only $5,000–$12,000 — planning ranges, not quotes). Coach houses also carry Area D 0.4 ha lot-area, footprint, yard, setback, and height caps. Verify records before paying for drawings."],
  ["What changed with Ottawa's three-units-as-of-right rules?", "A fully serviced lot with a principal dwelling may have up to two additional dwelling units, three total, where permitted (on private services, the cap is one additional unit / two total). No additional parking space is required, tandem driveway parking is permitted, and front-yard parking for the unit is not allowed. A building permit is still required. (City of Ottawa, checked Dec 28, 2026.)"],
  ["Can Better Homes Ottawa pay for my rental suite?", "Only partly, and do not budget a suite around it. Better Homes Ottawa is an energy-retrofit loan (up to $125,000 or 10% of assessed value, 4.33% fixed over 20 years, 4% admin fee), and rental suites are capped at 30% of the loan value — about $37,500 only at the full loan amount. Verify current availability and minimums before counting on it. (betterhomesottawa.ca, checked Dec 30, 2026.)"],
  ["Is this checker legal or permit advice?", "No. It is a screening tool based on published City of Ottawa and Ontario Building Code rules, checked Dec 28, 2026. UNKNOWN answers count as flags, never passes. A PASS means 'passes this screen,' not legal approval. Only the City can approve your permit; confirm with a Development Information Officer and a BCIN designer before committing money."],
];

export default function Page() {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [area, setArea] = useState("");

  const evaluation = useMemo(() => evaluateChecker(answers), [answers]);
  const sessionRef = useRef<string>("");
  const trackedRef = useRef<Record<string, boolean>>({});
  const track = (event: string, extra: Record<string, unknown> = {}) => {
    try {
      if (!sessionRef.current) sessionRef.current = Math.random().toString(36).slice(2) + Date.now().toString(36);
      const q = new URLSearchParams(window.location.search);
      const body = JSON.stringify({
        event,
        session_id: sessionRef.current,
        utm_source: q.get("utm_source") || "direct",
        utm_medium: q.get("utm_medium") || "",
        utm_campaign: q.get("utm_campaign") || "",
        synthetic: q.get("synthetic") === "1" || q.get("utm_source") === "synthetic",
        ...extra,
      });
      if (navigator.sendBeacon) navigator.sendBeacon("/api/checker-events", new Blob([body], { type: "application/json" }));
      else fetch("/api/checker-events", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
    } catch {}
  };
  useEffect(() => {
    if (!trackedRef.current.view) { trackedRef.current.view = true; track("checker_view"); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (evaluation.answeredCount > 0 && !trackedRef.current.start) { trackedRef.current.start = true; track("checker_start"); }
    if (evaluation.done && !trackedRef.current.complete) {
      trackedRef.current.complete = true;
      track("checker_complete", {
        overall: evaluation.overall,
        pass_count: evaluation.lines.filter((l) => l.displayVerdict === "PASS-screen").length,
        flag_count: evaluation.lines.filter((l) => l.displayVerdict === "FLAG").length,
        unknown_count: evaluation.lines.filter((l) => l.displayVerdict === "UNKNOWN").length,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evaluation.done, evaluation.answeredCount]);

  const receipt = useMemo(() => {
    const s = JSON.stringify(answers);
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return "SUITE-" + Math.abs(h).toString(36).toUpperCase();
  }, [answers]);

  const mailto = `mailto:rob@nanoempireai.com?subject=${encodeURIComponent("Suite Feasibility Report request — " + receipt)}&body=${encodeURIComponent(`Name: ${name}\nArea: ${area}\nChecker receipt: ${receipt}\nResult: ${evaluation.overall}\nFlags:\n${evaluation.flags.map((f) => `- [${f.displayVerdict}] ${f.label}: ${f.note} (${f.citation.rule} | ${f.citation.source} | checked ${f.citation.dateChecked})`).join("\n")}\n\nI understand the $299 CAD site-visit report price is proposed, not locked, and this is not legal/permit advice.`)}`;

  const selectQ9a = (val: string) => {
    const next = { ...answers, sizeLocation: val };
    if (val !== "above_grade") delete next.sizeAboveGradePct;
    if (val !== "coach_house") delete next.sizeCoachHouse;
    setAnswers(next);
  };

  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "40px 20px 80px", fontFamily: "Georgia, 'Times New Roman', serif", color: "#1a1a18", lineHeight: 1.55 }}>
      <p style={{ fontFamily: "system-ui, sans-serif", fontSize: 13, letterSpacing: 2, textTransform: "uppercase", color: "#8a5a00" }}>Nano Empire AI · Ottawa · Updated Jan 1, 2027</p>
      <h1 style={{ fontSize: 40, lineHeight: 1.15, margin: "8px 0" }}>Can my Ottawa house legally add a suite — and what blocks it?</h1>
      <p style={{ fontSize: 19 }}>Ottawa allows up to <strong>three units on a fully serviced lot</strong> (and up to <strong>two units total on private septic/well</strong>), and a legal basement suite typically costs <strong>$80,000–$120,000</strong> to build. The expensive mistake is paying for drawings before checking the five things that actually block suites: ceiling height, egress, fire separation, servicing, and unit count. This free 2-minute checker screens all of them and gives you a PASS-screen / FLAG / UNKNOWN receipt. <strong>UNKNOWN counts as a flag, never a pass.</strong></p>

      <div role="note" aria-label="Ottawa dual by-law notice" style={{ background: "#fef2f2", border: "2px solid #b91c1c", padding: "14px 18px", margin: "18px 0" }}>
        <p style={{ margin: 0, fontSize: 15 }}><strong>Dual By-law Regime Notice:</strong> {DUAL_BYLAW_BANNER_COPY}</p>
      </div>

      <p style={{ background: "#fff7e0", border: "1px solid #d9b23c", padding: "12px 16px" }}><strong>Correction the clone sites won&apos;t print:</strong> the Canada Secondary Suite Loan ($80,000 at 2%) was announced in 2024 but Budget 2025 says it <em>will not be implemented</em>. Insured mortgage refinancing for suites (up to 90% of post-renovation value, 30-year amortization, since Jan 15, 2025) is the real federal tool. Sources below, dated.</p>

      <h2 style={{ marginTop: 36 }}>Free eligibility checker</h2>
      {BASE_QUESTIONS_BEFORE_Q9.map((q, i) => (
        <fieldset key={q.id} style={{ border: "1px solid #ddd6c4", padding: "14px 18px", margin: "14px 0" }}>
          <legend style={{ fontFamily: "system-ui, sans-serif", fontWeight: 700 }}>{i + 1}. {q.label}</legend>
          <p style={{ margin: "4px 0 10px", color: "#55534a", fontSize: 15 }}>{q.help}</p>
          {q.options.map((o) => (
            <label key={o.v} style={{ display: "block", padding: "6px 0", cursor: "pointer", fontFamily: "system-ui, sans-serif" }}>
              <input type="radio" name={q.id} checked={answers[q.id] === o.v} onChange={() => setAnswers({ ...answers, [q.id]: o.v })} /> {o.t}
            </label>
          ))}
        </fieldset>
      ))}

      {/* Q9a / Q9b branched suite-size check */}
      <fieldset style={{ border: "1px solid #ddd6c4", padding: "14px 18px", margin: "14px 0" }}>
        <legend style={{ fontFamily: "system-ui, sans-serif", fontWeight: 700 }}>9a. Where is the proposed unit?</legend>
        <p style={{ margin: "4px 0 10px", color: "#55534a", fontSize: 15 }}>Size rules depend on location: basement secondary units have no maximum size; above-grade secondary units are capped at ≤40% of total gross floor area and must be subsidiary; coach houses have lot-area (Area D 0.4 ha), footprint, yard, setback, and height caps.</p>
        {Q9A_OPTIONS.map((o) => (
          <label key={o.v} style={{ display: "block", padding: "6px 0", cursor: "pointer", fontFamily: "system-ui, sans-serif" }}>
            <input type="radio" name="sizeLocation" checked={answers.sizeLocation === o.v} onChange={() => selectQ9a(o.v)} /> {o.t}
          </label>
        ))}

        {shouldShowQ9bAboveGrade(answers) && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px dashed #c8bfa8" }}>
            <p style={{ fontFamily: "system-ui, sans-serif", fontWeight: 700, margin: "0 0 6px" }}>9b. Suite floor area as % of total gross floor area?</p>
            {Q9B_ABOVE_GRADE_OPTIONS.map((o) => (
              <label key={o.v} style={{ display: "block", padding: "6px 0", cursor: "pointer", fontFamily: "system-ui, sans-serif" }}>
                <input type="radio" name="sizeAboveGradePct" checked={answers.sizeAboveGradePct === o.v} onChange={() => setAnswers({ ...answers, sizeAboveGradePct: o.v })} /> {o.t}
              </label>
            ))}
          </div>
        )}

        {shouldShowQ9bCoachHouse(answers) && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px dashed #c8bfa8" }}>
            <p style={{ fontFamily: "system-ui, sans-serif", fontWeight: 700, margin: "0 0 6px" }}>9b. Lot area + proposed footprint?</p>
            <p style={{ margin: "0 0 8px", color: "#55534a", fontSize: 14 }}>Coach houses trigger Area D 0.4 ha lot-area rules plus footprint, yard, setback, and height caps. Coach houses never auto-PASS in v2 (full coach-house screening is v3).</p>
            {Q9B_COACH_HOUSE_OPTIONS.map((o) => (
              <label key={o.v} style={{ display: "block", padding: "6px 0", cursor: "pointer", fontFamily: "system-ui, sans-serif" }}>
                <input type="radio" name="sizeCoachHouse" checked={answers.sizeCoachHouse === o.v} onChange={() => setAnswers({ ...answers, sizeCoachHouse: o.v })} /> {o.t}
              </label>
            ))}
          </div>
        )}
      </fieldset>

      {/* Q10 */}
      <fieldset style={{ border: "1px solid #ddd6c4", padding: "14px 18px", margin: "14px 0" }}>
        <legend style={{ fontFamily: "system-ui, sans-serif", fontWeight: 700 }}>10. {Q10_HERITAGE.label}</legend>
        <p style={{ margin: "4px 0 10px", color: "#55534a", fontSize: 15 }}>{Q10_HERITAGE.help}</p>
        {Q10_HERITAGE.options.map((o) => (
          <label key={o.v} style={{ display: "block", padding: "6px 0", cursor: "pointer", fontFamily: "system-ui, sans-serif" }}>
            <input type="radio" name={Q10_HERITAGE.id} checked={answers[Q10_HERITAGE.id] === o.v} onChange={() => setAnswers({ ...answers, [Q10_HERITAGE.id]: o.v })} /> {o.t}
          </label>
        ))}
      </fieldset>

      <section aria-live="polite" style={{ border: "2px solid #1a1a18", padding: "18px 22px", margin: "24px 0", background: "#faf8f2" }}>
        <h2 style={{ marginTop: 0, fontFamily: "system-ui, sans-serif" }}>Receipt {receipt}</h2>
        <div style={{ background: "#fef2f2", border: "1px solid #b91c1c", padding: "10px 14px", marginBottom: 14, fontSize: 14 }}>
          <strong>Dual By-law Regime Notice:</strong> {DUAL_BYLAW_BANNER_COPY}
        </div>
        <p style={{ fontSize: 20 }}><strong>{evaluation.overall}</strong>{evaluation.done ? "" : ` — ${evaluation.answeredCount}/${evaluation.totalRequired} answered`}</p>
        <ul>
          {evaluation.lines.map((r) => (
            <li key={r.id} style={{ marginBottom: 8 }}>
              <strong>{r.displayVerdict}</strong> — {r.label}: {r.note}
              {r.nextStep ? <span> <strong>Next step:</strong> {r.nextStep}</span> : null}
              <div style={{ fontSize: 12, color: "#55534a", fontFamily: "system-ui, sans-serif" }}>
                Rule: {r.citation.rule} · Source: {r.citation.source} · Checked: {r.citation.dateChecked}
              </div>
            </li>
          ))}
        </ul>
        <p style={{ fontSize: 14, color: "#55534a" }}>Screening only, based on published City of Ottawa and Ontario Building Code rules checked Dec 28, 2026. A PASS means &quot;passes this screen,&quot; not legal approval. Not legal, tax, design or permit advice. Only the City of Ottawa can approve a permit.</p>
      </section>

      <h2>Want your house measured, not an average?</h2>
      <p>I visit, I measure, I report — I don&apos;t sell construction. The <strong>Suite Feasibility Report</strong> is a site visit in Ottawa: measured ceiling and egress, servicing and fire-separation flags, an itemized budget range for your house, the real loan/credit stack, and the next-step sequence. <strong>Proposed price: $299 CAD, proposed and not locked</strong> — confirmed in writing before any visit, no payment taken on this page.</p>
      <div style={{ fontFamily: "system-ui, sans-serif", display: "grid", gap: 10, maxWidth: 480 }}>
        <input aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} style={{ padding: 12, fontSize: 16 }} />
        <input aria-label="Neighbourhood or village" placeholder="Neighbourhood / village (e.g. Barrhaven, Greely)" value={area} onChange={(e) => setArea(e.target.value)} style={{ padding: 12, fontSize: 16 }} />
        <a href={mailto} onClick={() => track("report_interest")} style={{ background: "#1a1a18", color: "#fff", padding: "14px 18px", textAlign: "center", textDecoration: "none", fontWeight: 700 }}>Email my receipt + request the report</a>
        <p style={{ fontSize: 13, color: "#55534a" }}>Opens your email to rob@nanoempireai.com with the receipt attached in the message. Nothing is sent until you press send. No list, no spam.</p>
      </div>

      <h2 style={{ marginTop: 44 }}>Questions Ottawa homeowners actually search</h2>
      {faqs.map(([q, a]) => (
        <div key={q} style={{ borderTop: "1px solid #ddd6c4", padding: "14px 0" }}>
          <h3 style={{ margin: "0 0 6px" }}>{q}</h3><p style={{ margin: 0 }}>{a}</p>
        </div>
      ))}

      <h2 style={{ marginTop: 36 }}>Sources (checked Dec 28, 2026)</h2>
      <ul style={{ fontSize: 15 }}>
        <li><a href="https://ottawa.ca/en/planning-development-and-construction/building-and-renovating/do-i-need-building-permit/adding-apartment-additional-dwelling-units">City of Ottawa — Adding an apartment (additional dwelling units)</a></li>
        <li><a href="https://www.ottawa.ca/en/planning-development-and-construction/building-and-renovating/frequently-asked-questions/secondary-dwelling-unitapartment">City of Ottawa — Secondary dwelling unit/apartment FAQ</a></li>
        <li>City of Ottawa Zoning By-law 2026-50 (enacted March 11, 2026) &amp; Zoning By-law 2008-250 dual by-law transition / appeal update (2026-11-25)</li>
        <li><a href="https://www.oshawa.ca/media/hqmd3xjs/obc-guide-to-basement-secondary-suite.pdf">Ontario Building Code 2024 guide to basement secondary suites (municipal summary, revised Feb 11, 2026)</a></li>
        <li><a href="https://www.canada.ca/en/department-finance/news/2024/12/2024-fall-economic-statement-making-it-easier-for-homeowners-to-build-secondary-suites.html">Finance Canada, Dec 10, 2024 — secondary suites announcement</a></li>
        <li><a href="https://budget.canada.ca/2025/report-rapport/anx3-en.html">Budget 2025, Annex 3 — Canada Secondary Suite Loan will not be implemented</a></li>
        <li><a href="https://betterhomesottawa.ca">Better Homes Ottawa — energy-retrofit loan, rental suites capped at 30% of loan value (checked Dec 30, 2026)</a></li>
      </ul>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }) }} />
      <p style={{ marginTop: 40, fontSize: 14, color: "#55534a" }}>Robert Lambert, Nano Empire AI, Greely, Ontario. Information and referral only — no design, permit drawings, legal or tax advice. Prices labelled proposed are not locked.</p>
    </main>
  );
}
