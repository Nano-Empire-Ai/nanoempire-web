export type Verdict = "PASS" | "FLAG" | "UNKNOWN";

export type Citation = {
  rule: string;
  source: string;
  dateChecked: string;
};

export type Option = {
  v: string;
  t: string;
  verdict: Verdict;
  note: string;
  nextStep?: string;
};

export type Question = {
  id: string;
  label: string;
  help: string;
  citation: Citation;
  options: Option[];
};

export type ReceiptLine = {
  id: string;
  label: string;
  verdict: Verdict;
  displayVerdict: "PASS-screen" | "FLAG" | "UNKNOWN";
  note: string;
  nextStep?: string;
  citation: Citation;
};

export type CheckerAnswers = Record<string, string>;

export const CHECKED_DATE = "2026-12-28";

export const DUAL_BYLAW_BANNER_COPY =
  'Ottawa is in a dual by-law period. Zoning By-law 2026-50 was enacted March 11, 2026. Applications deemed complete on or after that date must meet both the old by-law (2008-250) and the new one (2026-50) — where they differ, the more restrictive rule applies while appeals are ongoing. This checker screens against the rules we cite on each line; a PASS means "passes this screen," not legal approval. Confirm with the City before designing or spending.';

const CITY_ADU_SOURCE = "City of Ottawa — Adding an apartment (additional dwelling units) / Zoning By-law 2008-250 & 2026-50";
const CITY_FAQ_SOURCE = "City of Ottawa — Secondary dwelling unit/apartment FAQ";
const OBC_SOURCE = "Ontario Building Code 2024 municipal guide (revised 2026-02-11)";

export const BASE_QUESTIONS_BEFORE_Q9: Question[] = [
  {
    id: "dwelling",
    label: "What kind of house is it?",
    help: "Ottawa permits additional dwelling units in detached, linked-detached, semi-detached, duplex and townhouse dwellings, up to three units total on a fully serviced lot (two total on private services).",
    citation: { rule: "Ottawa Zoning By-law 2008-250 s. 133 / 2026-50 (eligible dwelling types)", source: CITY_ADU_SOURCE, dateChecked: CHECKED_DATE },
    options: [
      { v: "detached", t: "Detached / semi / duplex / townhouse", verdict: "PASS", note: "Eligible dwelling type under Ottawa's additional-dwelling-unit rules." },
      { v: "condo", t: "Condo / apartment unit", verdict: "FLAG", note: "Condo rules and the corporation usually block a second unit. Confirm before spending." },
      { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Dwelling type unconfirmed — treat as a flag until checked." },
    ],
  },
  {
    id: "units",
    label: "How many units are on the lot today?",
    help: "Ottawa caps a fully serviced lot at three units total, including the principal dwelling (private services: cap of one additional unit / two total).",
    citation: { rule: "Ottawa Zoning By-law 2008-250 s. 133 / 2026-50 (lot unit cap)", source: CITY_ADU_SOURCE, dateChecked: CHECKED_DATE },
    options: [
      { v: "one", t: "One (just the main house)", verdict: "PASS", note: "Room under the lot unit cap." },
      { v: "two", t: "Two", verdict: "PASS", note: "One more may fit under the three-unit cap if fully serviced (note: private services cap at two total)." },
      { v: "three", t: "Three or more", verdict: "FLAG", note: "At or over Ottawa's three-unit cap — a further unit is likely blocked." },
      { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Existing unit count unconfirmed." },
    ],
  },
  {
    id: "servicing",
    label: "How is the house serviced?",
    help: "Ottawa permits up to three units total where fully serviced. On private services (septic and well), a lot is capped at one additional unit (two total) regardless of capacity, and septic capacity must still be verified.",
    citation: { rule: "Ottawa Zoning By-law 2008-250 s. 133 / 2026-50 (servicing & private-services cap)", source: CITY_ADU_SOURCE, dateChecked: CHECKED_DATE },
    options: [
      { v: "municipal", t: "Municipal water + sewer", verdict: "PASS", note: "Fully serviced — the straightforward case." },
      { v: "septic", t: "Septic + well", verdict: "FLAG", note: "Private services (septic/well): capped at one additional unit (two total) regardless of capacity, and septic capacity for added bedrooms must be verified." },
      { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Servicing unconfirmed." },
    ],
  },
  {
    id: "ceiling",
    label: "Basement ceiling height (floor to underside of joists)?",
    help: "Ontario Building Code: minimum 1.95 m in suite rooms, 1.85 m under beams and ducts.",
    citation: { rule: "OBC Division B 9.5.3 (minimum ceiling height 1.95 m / 1.85 m beams)", source: OBC_SOURCE, dateChecked: CHECKED_DATE },
    options: [
      { v: "high", t: '1.95 m (6\'5") or more', verdict: "PASS", note: "Meets the 1.95 m minimum." },
      { v: "mid", t: "1.85–1.95 m", verdict: "FLAG", note: "Only works where the low area is beams/ducts, not the whole room. Needs measuring." },
      { v: "low", t: "Under 1.85 m", verdict: "FLAG", note: "Below code minimum — underpinning or a different location; major cost." },
      { v: "unknown", t: "Haven't measured", verdict: "UNKNOWN", note: "Ceiling height is the #1 basement-suite blocker. Measure before budgeting." },
    ],
  },
  {
    id: "egress",
    label: "Bedroom escape route?",
    help: "OBC 9.9.10.1: an egress window with 0.35 m² unobstructed opening, no dimension under 380 mm, openable from inside without tools (550 mm clearance in a window well) — or a door directly outside.",
    citation: { rule: "OBC 9.9.10.1 (bedroom egress window 0.35 m² / 380 mm or exterior door)", source: OBC_SOURCE, dateChecked: CHECKED_DATE },
    options: [
      { v: "door", t: "Door straight outside / walkout", verdict: "PASS", note: "Direct exterior door satisfies egress." },
      { v: "bigwindow", t: "Large window that opens fully", verdict: "PASS", note: "Likely meets 0.35 m² / 380 mm — verify the openable portion, not the glass." },
      { v: "smallwindow", t: "Small basement windows only", verdict: "FLAG", note: "Egress window cut-in likely needed; budget roughly $3,500–$6,000+ per window (2026 Ottawa ranges, verify by quote)." },
      { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Egress unconfirmed." },
    ],
  },
  {
    id: "entrance",
    label: "Separate entrance possible?",
    help: "The unit needs separate access, normally at ground floor, unless building/fire code allows an alternate.",
    citation: { rule: "Ottawa Zoning By-law s. 133 & OBC 9.9 (separate access/egress)", source: CITY_ADU_SOURCE, dateChecked: CHECKED_DATE },
    options: [
      { v: "yes", t: "Yes — side/rear door or walkout", verdict: "PASS", note: "Separate access looks feasible." },
      { v: "shared", t: "Only through the main house", verdict: "FLAG", note: "Shared egress needs a fire-separated route; possible, but it drives design and cost." },
      { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Entrance route unconfirmed." },
    ],
  },
  {
    id: "fire",
    label: "Fire separation between units?",
    help: "OBC 9.10.9: suites need a fire separation (45 min new; alternatives exist for older houses, e.g. continuous smoke-tight Type X gypsum barrier) plus interconnected smoke alarms.",
    citation: { rule: "OBC 9.10.9 (unit fire separation & interconnected smoke alarms)", source: OBC_SOURCE, dateChecked: CHECKED_DATE },
    options: [
      { v: "planned", t: "Understood — will build to code", verdict: "PASS", note: "Fire separation and interconnected alarms are in the plan." },
      { v: "drywall", t: "Regular drywall ceiling already there", verdict: "FLAG", note: "Ordinary drywall has no accepted rating. Expect to redo the separation properly." },
      { v: "unknown", t: "Haven't thought about it", verdict: "UNKNOWN", note: "Fire separation is a common surprise cost." },
    ],
  },
  {
    id: "parking",
    label: "Parking?",
    help: "No additional parking space is required in Ottawa; a new space cannot be in the front yard, and tandem parking in the existing driveway is permitted.",
    citation: { rule: "Ottawa Zoning By-law 2008-250 s. 133 / 2026-50 (no extra parking; tandem allowed; no front-yard parking)", source: CITY_ADU_SOURCE, dateChecked: CHECKED_DATE },
    options: [
      { v: "driveway", t: "Existing driveway can take tandem", verdict: "PASS", note: "No extra space required; tandem is permitted." },
      { v: "frontyard", t: "Would need front-yard parking", verdict: "FLAG", note: "Front-yard parking for the unit is not allowed." },
      { v: "unknown", t: "Not sure", verdict: "UNKNOWN", note: "Parking unconfirmed — usually not a blocker." },
    ],
  },
];

export const Q10_HERITAGE: Question = {
  id: "heritage",
  label: "Heritage, floodplain, or conservation overlay?",
  help: "Overlays can add approvals or block work outright.",
  citation: { rule: "Ottawa Zoning By-law 2008-250 / 2026-50 & Conservation Authority overlays", source: "City of Ottawa geoOttawa & Zoning By-law 2008-250 / 2026-50", dateChecked: CHECKED_DATE },
  options: [
    { v: "none", t: "None that I know of", verdict: "PASS", note: "No overlay reported — still confirm on the City's geoOttawa maps." },
    { v: "yes", t: "Yes / possibly", verdict: "FLAG", note: "Overlay approval path must be confirmed before design spend." },
    { v: "unknown", t: "Never checked", verdict: "UNKNOWN", note: "Check geoOttawa before budgeting." },
  ],
};

export const Q9A_OPTIONS = [
  { v: "basement", t: "Basement" },
  { v: "above_grade", t: "Above-grade in principal building" },
  { v: "coach_house", t: "Coach house (detached)" },
] as const;

export const Q9B_ABOVE_GRADE_OPTIONS = [
  { v: "lte40", t: "≤40% of total gross floor area" },
  { v: "gt40", t: ">40% of total gross floor area" },
  { v: "unknown", t: "Don't know" },
] as const;

export const Q9B_COACH_HOUSE_OPTIONS = [
  { v: "have_dims", t: "I have lot area & proposed footprint measurements to review" },
  { v: "unknown", t: "Don't know lot area or footprint yet" },
] as const;

export function toDisplayVerdict(v: Verdict): "PASS-screen" | "FLAG" | "UNKNOWN" {
  return v === "PASS" ? "PASS-screen" : v;
}

export function shouldShowQ9bAboveGrade(answers: CheckerAnswers): boolean {
  return answers.sizeLocation === "above_grade";
}

export function shouldShowQ9bCoachHouse(answers: CheckerAnswers): boolean {
  return answers.sizeLocation === "coach_house";
}

export function evaluateQ9(answers: CheckerAnswers): ReceiptLine {
  const loc = answers.sizeLocation;

  if (loc === "basement") {
    return {
      id: "size",
      label: "Suite location & size (Q9)",
      verdict: "PASS",
      displayVerdict: "PASS-screen",
      note: "No maximum size for basement secondary units.",
      citation: {
        rule: "Basement secondary unit size exemption (Ottawa Zoning By-law 2008-250 s. 133 / 2026-50)",
        source: CITY_FAQ_SOURCE,
        dateChecked: CHECKED_DATE,
      },
    };
  }

  if (loc === "above_grade") {
    const pct = answers.sizeAboveGradePct;
    const citation: Citation = {
      rule: "Above-grade secondary unit ≤40% of gross floor area & subsidiary to principal unit (Ottawa Zoning By-law 2008-250 s. 133 / 2026-50)",
      source: CITY_FAQ_SOURCE,
      dateChecked: CHECKED_DATE,
    };

    if (pct === "lte40") {
      return {
        id: "size",
        label: "Suite location & size (Q9)",
        verdict: "PASS",
        displayVerdict: "PASS-screen",
        note: "Above-grade unit at ≤40% of total gross floor area meets the 40% subsidiary size cap.",
        citation,
      };
    }

    if (pct === "gt40") {
      return {
        id: "size",
        label: "Suite location & size (Q9)",
        verdict: "FLAG",
        displayVerdict: "FLAG",
        note: "Above-grade unit exceeds 40% of total gross floor area and fails the subsidiary size cap.",
        nextStep: "Reduce proposed suite floor area to ≤40% of total gross floor area or confirm minor variance feasibility with the City.",
        citation,
      };
    }

    return {
      id: "size",
      label: "Suite location & size (Q9)",
      verdict: "UNKNOWN",
      displayVerdict: "UNKNOWN",
      note: "Above-grade suite % of gross floor area is unknown — counted as UNKNOWN (never a pass).",
      nextStep: "Measure gross floor area of both units.",
      citation,
    };
  }

  if (loc === "coach_house") {
    const coachState = answers.sizeCoachHouse;
    const verdict: Verdict = coachState === "have_dims" ? "FLAG" : "UNKNOWN";
    return {
      id: "size",
      label: "Suite location & size (Q9)",
      verdict,
      displayVerdict: toDisplayVerdict(verdict),
      note: "Coach-house path: Area D 0.4 ha minimum lot area rule, footprint, yard, setback, and height caps apply — never auto-PASS in v2 (full coach-house path is v3).",
      nextStep: "Confirm lot area (0.4 ha rule in Area D), proposed footprint, yard setbacks, and height limits against both 2008-250 and 2026-50 with the City.",
      citation: {
        rule: "Coach house Area D 0.4 ha lot area, footprint, yard, setback & height caps (Ottawa Zoning By-law 2008-250 s. 142 / 2026-50)",
        source: CITY_ADU_SOURCE,
        dateChecked: CHECKED_DATE,
      },
    };
  }

  return {
    id: "size",
    label: "Suite location & size (Q9)",
    verdict: "UNKNOWN",
    displayVerdict: "UNKNOWN",
    note: "Not answered — counted as UNKNOWN, which is a flag, never a pass.",
    nextStep: "Select whether the proposed unit is Basement, Above-grade in principal building, or Coach house (detached).",
    citation: {
      rule: "Secondary unit location & size rules (Ottawa Zoning By-law 2008-250 s. 133 & 142 / 2026-50)",
      source: CITY_FAQ_SOURCE,
      dateChecked: CHECKED_DATE,
    },
  };
}

export function evaluateChecker(answers: CheckerAnswers) {
  const lines: ReceiptLine[] = [];

  for (const q of BASE_QUESTIONS_BEFORE_Q9) {
    const opt = q.options.find((o) => o.v === answers[q.id]);
    const verdict: Verdict = opt?.verdict ?? "UNKNOWN";
    lines.push({
      id: q.id,
      label: q.label,
      verdict,
      displayVerdict: toDisplayVerdict(verdict),
      note: opt?.note ?? "Not answered — counted as UNKNOWN, which is a flag, never a pass.",
      nextStep: opt?.nextStep,
      citation: q.citation,
    });
  }

  // Q9 branched suite location & size
  lines.push(evaluateQ9(answers));

  // Q10 heritage/overlay
  const q10Opt = Q10_HERITAGE.options.find((o) => o.v === answers[Q10_HERITAGE.id]);
  const q10Verdict: Verdict = q10Opt?.verdict ?? "UNKNOWN";
  lines.push({
    id: Q10_HERITAGE.id,
    label: Q10_HERITAGE.label,
    verdict: q10Verdict,
    displayVerdict: toDisplayVerdict(q10Verdict),
    note: q10Opt?.note ?? "Not answered — counted as UNKNOWN, which is a flag, never a pass.",
    citation: Q10_HERITAGE.citation,
  });

  // Servicing cross-check (display only, no new questions)
  let servicingCrossCheck: ReceiptLine | null = null;
  if (answers.servicing === "septic") {
    servicingCrossCheck = {
      id: "servicing-cap-crosscheck",
      label: "Private-services unit cap cross-check",
      verdict: "FLAG",
      displayVerdict: "FLAG",
      note: "Private services (septic/well) indicated: capped at one additional unit / two units total on the lot regardless of septic capacity.",
      nextStep: "Confirm total lot unit count stays at two maximum and verify septic design capacity before design spend.",
      citation: {
        rule: "Private-services cap: max one additional unit / two total (Ottawa Zoning By-law 2008-250 s. 133 / 2026-50)",
        source: CITY_ADU_SOURCE,
        dateChecked: CHECKED_DATE,
      },
    };
    lines.push(servicingCrossCheck);
  }

  const requiredIds = [
    ...BASE_QUESTIONS_BEFORE_Q9.map((q) => q.id),
    "sizeLocation",
    ...(answers.sizeLocation === "above_grade" ? ["sizeAboveGradePct"] : []),
    ...(answers.sizeLocation === "coach_house" ? ["sizeCoachHouse"] : []),
    Q10_HERITAGE.id,
  ];
  const answeredCount = requiredIds.filter((id) => Boolean(answers[id])).length;
  const done = answeredCount === requiredIds.length;
  const flags = lines.filter((r) => r.verdict !== "PASS");
  const overall = !done
    ? "INCOMPLETE"
    : flags.length === 0
      ? "PASS-screen — no blockers found in screening (not legal approval)"
      : `FLAG — ${flags.length} item(s) to resolve`;

  return {
    lines,
    flags,
    servicingCrossCheck,
    answeredCount,
    totalRequired: requiredIds.length,
    done,
    overall,
  };
}
