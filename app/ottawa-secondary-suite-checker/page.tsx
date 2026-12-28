"use client";
import { useMemo, useState } from "react";

type Verdict = "PASS" | "FLAG" | "UNKNOWN";
type Q = { id: string; label: string; help: string; options: { v: string; t: string; verdict: Verdict; note: string }[] };

const QUESTIONS: Q[] = [
  { id: "dwelling", label: "What kind of house is it?", help: "Ottawa permits additional dwelling units in detached, linked-detached, semi-detached, duplex and townhouse dwellings, to a maximum of three units total on the lot.", options: [
    { v: "detached", t: "Detached / semi / duplex / townhouse", verdict: "PASS", note: "Eligible dwelling type under Ottawa's additional-dwelling-unit rules." },
    { v: "condo", t: "Condo / apartment unit", verdict: "FLAG", note: "Condo rules and the corporation usually block a second unit. Confirm before spending." },
    { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Dwelling type unconfirmed — treat as a flag until checked." } ] },
  { id: "units", label: "How many units are on the lot today?", help: "Ottawa caps a lot at three units total, including the principal dwelling.", options: [
    { v: "one", t: "One (just the main house)", verdict: "PASS", note: "Room under the three-unit cap." },
    { v: "two", t: "Two", verdict: "PASS", note: "One more may fit under the three-unit cap, servicing permitting." },
    { v: "three", t: "Three or more", verdict: "FLAG", note: "At or over Ottawa's three-unit cap — a further unit is likely blocked." },
    { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Existing unit count unconfirmed." } ] },
  { id: "servicing", label: "How is the house serviced?", help: "Ottawa permits additional units in urban, suburban and rural areas where fully serviced. On septic and well, system capacity is often the real blocker south of the city (Greely, Manotick, Osgoode).", options: [
    { v: "municipal", t: "Municipal water + sewer", verdict: "PASS", note: "Fully serviced — the straightforward case." },
    { v: "septic", t: "Septic + well", verdict: "FLAG", note: "Septic capacity for added bedrooms must be verified; this blocks many rural suites and coach houses." },
    { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Servicing unconfirmed." } ] },
  { id: "ceiling", label: "Basement ceiling height (floor to underside of joists)?", help: "Ontario Building Code: minimum 1.95 m in suite rooms, 1.85 m under beams and ducts.", options: [
    { v: "high", t: "1.95 m (6'5\") or more", verdict: "PASS", note: "Meets the 1.95 m minimum." },
    { v: "mid", t: "1.85–1.95 m", verdict: "FLAG", note: "Only works where the low area is beams/ducts, not the whole room. Needs measuring." },
    { v: "low", t: "Under 1.85 m", verdict: "FLAG", note: "Below code minimum — underpinning or a different location; major cost." },
    { v: "unknown", t: "Haven't measured", verdict: "UNKNOWN", note: "Ceiling height is the #1 basement-suite blocker. Measure before budgeting." } ] },
  { id: "egress", label: "Bedroom escape route?", help: "OBC 9.9.10.1: an egress window with 0.35 m² unobstructed opening, no dimension under 380 mm, openable from inside without tools (550 mm clearance in a window well) — or a door directly outside.", options: [
    { v: "door", t: "Door straight outside / walkout", verdict: "PASS", note: "Direct exterior door satisfies egress." },
    { v: "bigwindow", t: "Large window that opens fully", verdict: "PASS", note: "Likely meets 0.35 m² / 380 mm — verify the openable portion, not the glass." },
    { v: "smallwindow", t: "Small basement windows only", verdict: "FLAG", note: "Egress window cut-in likely needed; budget roughly $3,500–$6,000+ per window (2026 Ottawa ranges, verify by quote)." },
    { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Egress unconfirmed." } ] },
  { id: "entrance", label: "Separate entrance possible?", help: "The unit needs separate access, normally at ground floor, unless building/fire code allows an alternate.", options: [
    { v: "yes", t: "Yes — side/rear door or walkout", verdict: "PASS", note: "Separate access looks feasible." },
    { v: "shared", t: "Only through the main house", verdict: "FLAG", note: "Shared egress needs a fire-separated route; possible, but it drives design and cost." },
    { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Entrance route unconfirmed." } ] },
  { id: "fire", label: "Fire separation between units?", help: "OBC 9.10.9: suites need a fire separation (45 min new; alternatives exist for older houses, e.g. continuous smoke-tight Type X gypsum barrier) plus interconnected smoke alarms.", options: [
    { v: "planned", t: "Understood — will build to code", verdict: "PASS", note: "Fire separation and interconnected alarms are in the plan." },
    { v: "drywall", t: "Regular drywall ceiling already there", verdict: "FLAG", note: "Ordinary drywall has no accepted rating. Expect to redo the separation properly." },
    { v: "unknown", t: "Haven't thought about it", verdict: "UNKNOWN", note: "Fire separation is a common surprise cost." } ] },
  { id: "parking", label: "Parking?", help: "No additional parking space is required in Ottawa; a new space cannot be in the front yard, and tandem parking in the existing driveway is permitted.", options: [
    { v: "driveway", t: "Existing driveway can take tandem", verdict: "PASS", note: "No extra space required; tandem is permitted." },
    { v: "frontyard", t: "Would need front-yard parking", verdict: "FLAG", note: "Front-yard parking for the unit is not allowed." },
    { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Parking unconfirmed — usually not a blocker." } ] },
  { id: "size", label: "Suite size vs. main house?", help: "A secondary unit must be subsidiary to the principal dwelling; older Ottawa guidance capped it at 40% of gross floor area, with no maximum for a basement unit. Confirm current Section 133 rules for your lot.", options: [
    { v: "basement", t: "Basement unit, smaller than main house", verdict: "PASS", note: "Subsidiary basement unit — the standard case." },
    { v: "bigger", t: "As big as or bigger than main unit", verdict: "FLAG", note: "May fail the subsidiary test; design may need to shrink." },
    { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Relative size unconfirmed." } ] },
  { id: "heritage", label: "Heritage, floodplain, or conservation overlay?", help: "Overlays can add approvals or block work outright.", options: [
    { v: "none", t: "None that I know of", verdict: "PASS", note: "No overlay reported — still confirm on the City's geoOttawa maps." },
    { v: "yes", t: "Yes / possibly", verdict: "FLAG", note: "Overlay approval path must be confirmed before design spend." },
    { v: "unknown", t: "Never checked", verdict: "UNKNOWN", note: "Check geoOttawa before budgeting." } ] },
];

const faqs = [
  ["Can I add a basement apartment in Barrhaven, Kanata, Orléans or Nepean under 2026 zoning?", "In most cases yes, if the house is a detached, semi-detached, duplex, linked-detached or townhouse dwelling on a fully serviced lot and the lot stays at three units or fewer. Ottawa permits additional dwelling units in urban, suburban and rural areas where fully serviced, subject to Section 3.2 of the Official Plan and Section 133 of the Zoning By-law. A building permit is required before construction. (City of Ottawa, checked Dec 28, 2026.)"],
  ["What is the minimum ceiling height for a legal basement apartment in Ottawa?", "1.95 metres in the suite's rooms and 1.85 metres under beams and ducts, under the Ontario Building Code (Division B 9.5.3). Measure floor to underside of joists — this is the single most common blocker. (OBC 2024 municipal guide, revised Feb 11, 2026.)"],
  ["Can I get the Canada Secondary Suite Loan of $80,000 at 2%?", "No — and be careful with sites that say you can. The program was announced in 2024 but Budget 2025 states it 'will not be implemented.' What does exist since Jan 15, 2025 is insured mortgage refinancing for secondary suites: up to 90% of post-renovation value, up to $2M, amortized up to 30 years. The Multigenerational Home Renovation Tax Credit also provides up to $7,500 for a suite for a senior or an adult eligible for the Disability Tax Credit. (Finance Canada Dec 10, 2024; Budget 2025 Annex 3.)"],
  ["What does a legal basement apartment cost in Ottawa, including egress and fire separation?", "Published 2026 Ottawa ranges conflict wildly ($30k–$180k) because scope differs. A realistic planning range for a legal basement suite is $80,000–$120,000, with egress windows roughly $3,500–$6,000 each. Treat any single number without a site visit as marketing. Our feasibility report itemizes your house, not an average."],
  ["Coach house in Greely, Manotick or Osgoode on septic and well — what blocks it?", "Servicing capacity. Ottawa permits additional units where fully serviced; on septic, added bedrooms can exceed the system's design capacity, and a replacement system runs $15,000–$35,000. Verify septic records and capacity before paying for drawings. This rural check is exactly what generic cost guides skip."],
  ["What changed with Ottawa's three-units-as-of-right rules?", "A lot with a principal dwelling may have up to two additional dwelling units, three total, where permitted and fully serviced. No additional parking space is required, tandem driveway parking is permitted, and front-yard parking for the unit is not allowed. A building permit is still required. (City of Ottawa, checked Dec 28, 2026.)"],
  ["Is this checker legal or permit advice?", "No. It is a screening tool based on published City of Ottawa and Ontario Building Code rules, checked Dec 28, 2026. UNKNOWN answers count as flags, never passes. Only the City can approve your permit; confirm with a Development Information Officer and a BCIN designer before committing money."],
];

export default function Page() {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [name, setName] = useState(""); const [area, setArea] = useState("");
  const results = useMemo(() => QUESTIONS.map(q => {
    const a = q.options.find(o => o.v === answers[q.id]);
    return { q, verdict: (a?.verdict ?? "UNKNOWN") as Verdict, note: a?.note ?? "Not answered — counted as UNKNOWN, which is a flag, never a pass." };
  }), [answers]);
  const done = Object.keys(answers).length === QUESTIONS.length;
  const flags = results.filter(r => r.verdict !== "PASS");
  const overall = !done ? "INCOMPLETE" : flags.length === 0 ? "PASS — no blockers found in screening" : `FLAG — ${flags.length} item(s) to resolve`;
  const receipt = useMemo(() => {
    const s = JSON.stringify(answers); let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return "SUITE-" + Math.abs(h).toString(36).toUpperCase();
  }, [answers]);
  const mailto = `mailto:rob@nanoempireai.com?subject=${encodeURIComponent("Suite Feasibility Report request — " + receipt)}&body=${encodeURIComponent(`Name: ${name}\nArea: ${area}\nChecker receipt: ${receipt}\nResult: ${overall}\nFlags:\n${flags.map(f => `- ${f.q.label} ${f.note}`).join("\n")}\n\nI understand the $299 CAD site-visit report price is proposed, not locked, and this is not legal/permit advice.`)}`;

  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "40px 20px 80px", fontFamily: "Georgia, 'Times New Roman', serif", color: "#1a1a18", lineHeight: 1.55 }}>
      <p style={{ fontFamily: "system-ui, sans-serif", fontSize: 13, letterSpacing: 2, textTransform: "uppercase", color: "#8a5a00" }}>Nano Empire AI · Ottawa · Updated Dec 28, 2026</p>
      <h1 style={{ fontSize: 40, lineHeight: 1.15, margin: "8px 0" }}>Can my Ottawa house legally add a suite — and what blocks it?</h1>
      <p style={{ fontSize: 19 }}>Ottawa now allows up to <strong>three units on a fully serviced lot</strong>, and a legal basement suite typically costs <strong>$80,000–$120,000</strong> to build. The expensive mistake is paying for drawings before checking the five things that actually block suites: ceiling height, egress, fire separation, servicing, and unit count. This free 2-minute checker screens all of them and gives you a PASS / FLAG / UNKNOWN receipt. <strong>UNKNOWN counts as a flag, never a pass.</strong></p>
      <p style={{ background: "#fff7e0", border: "1px solid #d9b23c", padding: "12px 16px" }}><strong>Correction the clone sites won't print:</strong> the Canada Secondary Suite Loan ($80,000 at 2%) was announced in 2024 but Budget 2025 says it <em>will not be implemented</em>. Insured mortgage refinancing for suites (up to 90% of post-renovation value, 30-year amortization, since Jan 15, 2025) is the real federal tool. Sources below, dated.</p>

      <h2 style={{ marginTop: 36 }}>Free eligibility checker</h2>
      {QUESTIONS.map((q, i) => (
        <fieldset key={q.id} style={{ border: "1px solid #ddd6c4", padding: "14px 18px", margin: "14px 0" }}>
          <legend style={{ fontFamily: "system-ui, sans-serif", fontWeight: 700 }}>{i + 1}. {q.label}</legend>
          <p style={{ margin: "4px 0 10px", color: "#55534a", fontSize: 15 }}>{q.help}</p>
          {q.options.map(o => (
            <label key={o.v} style={{ display: "block", padding: "6px 0", cursor: "pointer", fontFamily: "system-ui, sans-serif" }}>
              <input type="radio" name={q.id} checked={answers[q.id] === o.v} onChange={() => setAnswers({ ...answers, [q.id]: o.v })} /> {o.t}
            </label>
          ))}
        </fieldset>
      ))}

      <section aria-live="polite" style={{ border: "2px solid #1a1a18", padding: "18px 22px", margin: "24px 0", background: "#faf8f2" }}>
        <h2 style={{ marginTop: 0, fontFamily: "system-ui, sans-serif" }}>Receipt {receipt}</h2>
        <p style={{ fontSize: 20 }}><strong>{overall}</strong>{done ? "" : ` — ${Object.keys(answers).length}/${QUESTIONS.length} answered`}</p>
        <ul>
          {results.map(r => <li key={r.q.id}><strong>{r.verdict}</strong> — {r.q.label} {r.note}</li>)}
        </ul>
        <p style={{ fontSize: 14, color: "#55534a" }}>Screening only, based on published City of Ottawa and Ontario Building Code rules checked Dec 28, 2026. Not legal, tax, design or permit advice. Only the City of Ottawa can approve a permit.</p>
      </section>

      <h2>Want your house measured, not an average?</h2>
      <p>I visit, I measure, I report — I don't sell construction. The <strong>Suite Feasibility Report</strong> is a site visit in Ottawa: measured ceiling and egress, servicing and fire-separation flags, an itemized budget range for your house, the real loan/credit stack, and the next-step sequence. <strong>Proposed price: $299 CAD, proposed and not locked</strong> — confirmed in writing before any visit, no payment taken on this page.</p>
      <div style={{ fontFamily: "system-ui, sans-serif", display: "grid", gap: 10, maxWidth: 480 }}>
        <input aria-label="Your name" placeholder="Your name" value={name} onChange={e => setName(e.target.value)} style={{ padding: 12, fontSize: 16 }} />
        <input aria-label="Neighbourhood or village" placeholder="Neighbourhood / village (e.g. Barrhaven, Greely)" value={area} onChange={e => setArea(e.target.value)} style={{ padding: 12, fontSize: 16 }} />
        <a href={mailto} style={{ background: "#1a1a18", color: "#fff", padding: "14px 18px", textAlign: "center", textDecoration: "none", fontWeight: 700 }}>Email my receipt + request the report</a>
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
        <li><a href="https://www.oshawa.ca/media/hqmd3xjs/obc-guide-to-basement-secondary-suite.pdf">Ontario Building Code 2024 guide to basement secondary suites (municipal summary, revised Feb 11, 2026)</a></li>
        <li><a href="https://www.canada.ca/en/department-finance/news/2024/12/2024-fall-economic-statement-making-it-easier-for-homeowners-to-build-secondary-suites.html">Finance Canada, Dec 10, 2024 — secondary suites announcement</a></li>
        <li><a href="https://budget.canada.ca/2025/report-rapport/anx3-en.html">Budget 2025, Annex 3 — Canada Secondary Suite Loan will not be implemented</a></li>
      </ul>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }) }} />
      <p style={{ marginTop: 40, fontSize: 14, color: "#55534a" }}>Robert Lambert, Nano Empire AI, Greely, Ontario. Information and referral only — no design, permit drawings, legal or tax advice. Prices labelled proposed are not locked.</p>
    </main>
  );
}
