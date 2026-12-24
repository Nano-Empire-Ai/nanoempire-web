import { createHash } from 'node:crypto';

export interface ShredderInput {
  solicitation_text: string;
  addenda_text?: string;
  solicitation_id?: string;
  naics_code?: string;
  max_clauses?: number;
}

export type ObligationLevel = 'MANDATORY' | 'RATED' | 'CONDITIONAL' | 'EXEMPT_OR_NEGATED';
export type RiskFlag = 'FATAL_TRAP' | 'HIGH' | 'MEDIUM' | 'STANDARD';

export interface ShreddedRequirementRow {
  req_id: string;
  solicitation_id: string;
  section_ref: string;
  source_doc: 'BASE_RFP' | 'ADDENDUM';
  line_anchor: number;
  obligation_level: ObligationLevel;
  category: string;
  risk_flag: RiskFlag;
  estimated_exposure_usd: number;
  deontic_trigger: string;
  verbatim_text: string;
  compliance_status: 'PENDING_EVIDENCE' | 'NOT_APPLICABLE_NEGATED';
  evidence_required: string;
  proposal_section_ref: string;
  assigned_owner: string;
  review_priority: 'P0_BLOCKER' | 'P1_HIGH' | 'P2_STANDARD' | 'P3_INFO';
  addendum_override: boolean;
  word_count: number;
  clause_sha256: string;
}

export interface ShredderResult {
  schema: 'nanoempire/bidshield-shredder/v1';
  solicitation_id: string;
  naics_code: string | null;
  non_custodial: true;
  deterministic: true;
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
  csv_columns: string[];
  rows: ShreddedRequirementRow[];
  csv_content: string;
}

const SECTION_HEADER_RE =
  /^(?:(?:section|sec\.?|part|annex|appendix|attachment|article|clause|far|dfars|sacc)\s+[A-Z0-9][A-Z0-9.\-]*|[MR]\d{1,3}\b|\d+\.\d+(?:\.\d+)*)\b/i;

const MANDATORY_RE = /\b(shall|must|mandatory|is\s+required\s+to|are\s+required\s+to|will\s+be\s+required|doit|obligatoire)\b/i;
const RATED_RE = /\b(should|rated|points|evaluation\s+criteria|scored|weighted|desirable|preferred|asset)\b/i;
const CONDITIONAL_RE = /\b(if\s+applicable|where\s+applicable|upon\s+request|may\s+be\s+required|as\s+directed)\b/i;
const NEGATION_RE =
  /\b(not\s+(?:required|applicable|mandatory)|no\s+(?:security\s+clearance|mandatory\s+site\s+visit|bonding|bid\s+bond|performance\s+bond)|is\s+optional|waived|none\s+required|does\s+not\s+require)\b/i;

const CATEGORY_RULES: Array<{
  category: string;
  regex: RegExp;
  risk: RiskFlag;
  exposure: number;
  evidence: string;
}> = [
  {
    category: 'Security Clearance',
    regex: /\b(secret\s+clearance|top\s+secret|facility\s+security\s+clearance|fsc|reliability\s+status|fedramp|fisma|cismp|itar|cui)\b/i,
    risk: 'FATAL_TRAP',
    exposure: 45000,
    evidence: 'Active PSPC/DCSA clearance verification & sponsor letter before bid closing',
  },
  {
    category: 'Mandatory Site Visit',
    regex: /\b(site\s+visit|walk[- ]?through|bidders?\s+conference|pre[- ]?bid\s+meeting)\b/i,
    risk: 'FATAL_TRAP',
    exposure: 15000,
    evidence: 'Signed attendance sheet receipt from contracting officer',
  },
  {
    category: 'Bonding & Surety',
    regex: /\b(performance\s+bond|payment\s+bond|bid\s+bond|surety|letter\s+of\s+credit|100%\s+bond)\b/i,
    risk: 'HIGH',
    exposure: 25000,
    evidence: 'Countersigned surety bond annex or bank letter of credit',
  },
  {
    category: 'Liquidated Damages & Penalties',
    regex: /\b(liquidated\s+damages|penalty\s+per\s+(?:calendar\s+)?day|delay\s+damages|consequential\s+damages)\b/i,
    risk: 'HIGH',
    exposure: 35000,
    evidence: 'Pricing contingency sign-off & schedule buffer analysis',
  },
  {
    category: 'Domestic Sourcing & Labor',
    regex: /\b(buy\s+american|taa\s+compliant|davis[- ]?bacon|prevailing\s+wage|certified\s+payroll|canadian\s+content)\b/i,
    risk: 'HIGH',
    exposure: 20000,
    evidence: 'OEM bill-of-materials origin certificate & compliant labor rate sheet',
  },
  {
    category: 'Legal, Insurance & Privacy',
    regex: /\b(errors\s+and\s+omissions|e&o|professional\s+liability|insurance|indemnif|pipeda|gdpr|hipaa|privacy|pii|data\s+residency|cyber\s+liability)\b/i,
    risk: 'MEDIUM',
    exposure: 10000,
    evidence: 'Current Certificate of Insurance (COI) & data handling attestation',
  },
  {
    category: 'Technical & Cybersecurity',
    regex: /\b(iso\s*27001|soc\s*2|nist|encryption|tls|aes-256|api|openapi|sla|uptime|backup|disaster\s+recovery|wcag|accessibility)\b/i,
    risk: 'STANDARD',
    exposure: 0,
    evidence: 'Technical architecture narrative & compliance certificate',
  },
  {
    category: 'Schedule & Deliverables',
    regex: /\b(deliverable|milestone|within\s+\d+\s+(?:calendar|business)\s+days|deadline|closing\s+date|schedule|reporting|monthly\s+report)\b/i,
    risk: 'STANDARD',
    exposure: 0,
    evidence: 'Integrated project schedule & deliverable acceptance table',
  },
  {
    category: 'Qualifications & Past Performance',
    regex: /\b(years?\s+of\s+experience|reference|past\s+performance|resume|cv|certified|degree|project\s+manager|lead)\b/i,
    risk: 'STANDARD',
    exposure: 0,
    evidence: 'Client reference letters, resumes, & project summaries',
  },
  {
    category: 'Pricing & Financial',
    regex: /\b(firm\s+fixed\s+price|per\s+diem|ceiling\s+price|invoice|tax|hst|gst|financial\s+proposal|budget|cost\s+breakdown)\b/i,
    risk: 'STANDARD',
    exposure: 0,
    evidence: 'Completed Basis of Payment / Pricing Schedule table',
  },
];

const CSV_COLUMNS = [
  'req_id',
  'solicitation_id',
  'section_ref',
  'source_doc',
  'line_anchor',
  'obligation_level',
  'category',
  'risk_flag',
  'estimated_exposure_usd',
  'deontic_trigger',
  'verbatim_text',
  'compliance_status',
  'evidence_required',
  'proposal_section_ref',
  'assigned_owner',
  'review_priority',
  'addendum_override',
  'word_count',
  'clause_sha256',
];

function safeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function classifyClause(text: string): {
  obligation: ObligationLevel;
  trigger: string;
  category: string;
  risk: RiskFlag;
  exposure: number;
  evidence: string;
} | null {
  const negated = NEGATION_RE.test(text);
  const mandMatch = MANDATORY_RE.exec(text);
  const ratedMatch = RATED_RE.exec(text);
  const condMatch = CONDITIONAL_RE.exec(text);

  if (!mandMatch && !ratedMatch && !condMatch) {
    return null;
  }

  let obligation: ObligationLevel = 'RATED';
  let trigger = ratedMatch?.[0] || condMatch?.[0] || 'requirement';

  if (negated) {
    obligation = 'EXEMPT_OR_NEGATED';
    trigger = NEGATION_RE.exec(text)?.[0] || 'negated';
  } else if (mandMatch) {
    obligation = 'MANDATORY';
    trigger = mandMatch[0];
  } else if (condMatch) {
    obligation = 'CONDITIONAL';
    trigger = condMatch[0];
  }

  let category = 'General Compliance';
  let risk: RiskFlag = 'STANDARD';
  let exposure = 0;
  let evidence = 'Compliance statement & supporting proposal narrative';

  for (const rule of CATEGORY_RULES) {
    if (rule.regex.test(text)) {
      category = rule.category;
      risk = negated ? 'STANDARD' : rule.risk;
      exposure = negated ? 0 : rule.exposure;
      evidence = rule.evidence;
      break;
    }
  }

  return { obligation, trigger: trigger.toLowerCase(), category, risk, exposure, evidence };
}

function extractFromDocument(
  rawText: string,
  sourceDoc: 'BASE_RFP' | 'ADDENDUM',
  solicitationId: string,
  startIndex: number,
): ShreddedRequirementRow[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const rows: ShreddedRequirementRow[] = [];
  let currentSection = sourceDoc === 'ADDENDUM' ? 'ADDENDUM-GENERAL' : 'GENERAL';
  let counter = startIndex;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx].trim();
    if (!rawLine) continue;

    const headerMatch = SECTION_HEADER_RE.exec(rawLine);
    if (headerMatch && rawLine.length <= 120) {
      currentSection = headerMatch[0].trim();
      // Skip pure section headings (no sentence-ending punctuation and no deontic verb like shall/must/should)
      if (!/[.!?]$/.test(rawLine) && !/\b(shall|must|should|doit|will\s+be\s+required)\b/i.test(rawLine)) {
        continue;
      }
    }

    // Split long paragraphs into individual sentences while preserving line anchor
    const sentences = rawLine.split(/(?<=[.!?])\s+(?=[A-Z0-9(])/);
    for (const sentence of sentences) {
      const clean = sentence.trim();
      if (clean.length < 18) continue;

      const classified = classifyClause(clean);
      if (!classified) continue;

      counter += 1;
      const reqId = `REQ-${String(counter).padStart(3, '0')}`;
      const priority =
        classified.risk === 'FATAL_TRAP'
          ? 'P0_BLOCKER'
          : classified.risk === 'HIGH' || classified.obligation === 'MANDATORY'
            ? 'P1_HIGH'
            : classified.obligation === 'EXEMPT_OR_NEGATED'
              ? 'P3_INFO'
              : 'P2_STANDARD';

      const clauseSha = createHash('sha256').update(`${sourceDoc}:${currentSection}:${clean}`).digest('hex');

      rows.push({
        req_id: reqId,
        solicitation_id: solicitationId,
        section_ref: currentSection,
        source_doc: sourceDoc,
        line_anchor: lineIdx + 1,
        obligation_level: classified.obligation,
        category: classified.category,
        risk_flag: classified.risk,
        estimated_exposure_usd: classified.exposure,
        deontic_trigger: classified.trigger,
        verbatim_text: clean.slice(0, 600),
        compliance_status: classified.obligation === 'EXEMPT_OR_NEGATED' ? 'NOT_APPLICABLE_NEGATED' : 'PENDING_EVIDENCE',
        evidence_required: classified.evidence,
        proposal_section_ref: 'TBD',
        assigned_owner: 'TBD',
        review_priority: priority,
        addendum_override: sourceDoc === 'ADDENDUM',
        word_count: clean.split(/\s+/).filter(Boolean).length,
        clause_sha256: clauseSha,
      });
    }
  }

  return rows;
}

export function shredRfpDocument(input: ShredderInput): ShredderResult {
  const solicitationId = (input.solicitation_id || 'RFP-UNSPECIFIED').trim().slice(0, 80);
  const baseRows = extractFromDocument(input.solicitation_text || '', 'BASE_RFP', solicitationId, 0);
  const addendaRows = input.addenda_text
    ? extractFromDocument(input.addenda_text, 'ADDENDUM', solicitationId, baseRows.length)
    : [];

  const allRows = [...baseRows, ...addendaRows];
  const maxClauses = Math.max(1, Math.min(500, input.max_clauses ?? 500));
  const truncated = allRows.length > maxClauses;
  const rows = truncated ? allRows.slice(0, maxClauses) : allRows;

  const mandatoryCount = allRows.filter((r) => r.obligation_level === 'MANDATORY').length;
  const ratedCount = allRows.filter((r) => r.obligation_level === 'RATED').length;
  const negatedCount = allRows.filter((r) => r.obligation_level === 'EXEMPT_OR_NEGATED').length;
  const fatalTraps = allRows.filter((r) => r.risk_flag === 'FATAL_TRAP').length;
  const highRisk = allRows.filter((r) => r.risk_flag === 'HIGH').length;
  const totalExposure = allRows.reduce((acc, r) => acc + r.estimated_exposure_usd, 0);

  const csvLines = [
    CSV_COLUMNS.join(','),
    ...rows.map((r) =>
      CSV_COLUMNS.map((col) => safeCsvCell((r as unknown as Record<string, unknown>)[col])).join(','),
    ),
  ];
  const csvContent = csvLines.join('\n') + '\n';
  const matrixSha = createHash('sha256').update(csvContent).digest('hex');

  const spokenSummary =
    fatalTraps > 0
      ? `Shredded ${allRows.length} requirements: ${mandatoryCount} mandatory and ${fatalTraps} fatal disqualifier traps detected. Review blockers before committing bid labor.`
      : `Shredded ${allRows.length} requirements: ${mandatoryCount} mandatory, ${ratedCount} rated, zero fatal traps detected. Ready for compliance matrix assignment.`;

  return {
    schema: 'nanoempire/bidshield-shredder/v1',
    solicitation_id: solicitationId,
    naics_code: input.naics_code?.trim() || null,
    non_custodial: true,
    deterministic: true,
    summary: {
      total_requirements_detected: allRows.length,
      returned_rows: rows.length,
      truncated_for_sandbox: truncated,
      mandatory_count: mandatoryCount,
      rated_count: ratedCount,
      negated_count: negatedCount,
      fatal_traps_count: fatalTraps,
      high_risk_count: highRisk,
      total_estimated_exposure_usd: totalExposure,
      addenda_rows_count: addendaRows.length,
    },
    spoken_summary: spokenSummary,
    matrix_sha256: matrixSha,
    csv_columns: CSV_COLUMNS,
    rows,
    csv_content: csvContent,
  };
}
