import crypto from 'node:crypto';

export interface DeliverablePolicyChecks {
  block_pii?: boolean;
  block_secrets?: boolean;
  max_budget_usd?: number;
  quoted_amount_usd?: number;
  required_terms?: string[];
  forbidden_terms?: string[];
}

export interface DeliverableGateInput {
  spec_clauses: string[] | string;
  deliverable_text: string;
  policy_checks?: DeliverablePolicyChecks;
  escrow_id?: string;
}

export interface ClauseEvaluation {
  clause_id: string;
  clause: string;
  status: 'SATISFIED' | 'PARTIAL' | 'MISSING';
  matched_tokens: string[];
  missing_tokens: string[];
  coverage_ratio: number;
}

export interface PolicyViolation {
  code: 'SECRET_LEAK' | 'PII_LEAK' | 'BUDGET_CEILING_EXCEEDED' | 'FORBIDDEN_TERM' | 'MISSING_REQUIRED_TERM';
  severity: 'FATAL' | 'HIGH';
  detail: string;
}

export interface DeliverableGateResult {
  pass: boolean;
  reasons: string[];
  spoken_summary: string;
  verdict: 'PASS' | 'CONDITIONAL_REVIEW' | 'FAIL_DISPUTED';
  escrow_id?: string;
  coverage_score: number;
  clauses_total: number;
  clauses_satisfied: number;
  clauses_partial: number;
  clauses_missing: number;
  clause_results: ClauseEvaluation[];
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

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'our', 'their',
  'must', 'shall', 'should', 'will', 'would', 'could', 'required', 'mandatory', 'include',
  'including', 'provide', 'provided', 'ensure', 'have', 'has', 'are', 'were', 'been',
  'being', 'all', 'any', 'each', 'every', 'not', 'only', 'than', 'then', 'when', 'where',
  'which', 'who', 'whom', 'about', 'above', 'after', 'before', 'between', 'under', 'over',
  'per', 'via', 'using', 'use', 'used', 'can', 'may', 'also', 'such', 'other', 'more',
]);

const SECRET_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: 'Stripe live key', re: new RegExp(`\\b${'sk'}_${'live'}_[A-Za-z0-9]{16,}\\b`) },
  { label: 'Anthropic API key', re: new RegExp(`\\b${'sk'}-${'ant'}-[A-Za-z0-9_-]{16,}\\b`) },
  { label: 'OpenAI API key', re: new RegExp(`\\b${'sk'}-${'proj'}-[A-Za-z0-9_-]{16,}\\b`) },
  { label: 'GitHub PAT', re: new RegExp(`\\b${'gh'}[pousr]_[A-Za-z0-9]{20,}\\b`) },
  { label: 'AWS access key', re: new RegExp(`\\b${'AK'}${'IA'}[0-9A-Z]{16}\\b`) },
  { label: 'Private key PEM block', re: new RegExp(`-----BEGIN (?:RSA |EC |OPENSSH )?${'PRIVATE'} ${'KEY'}-----`) },
];

const PII_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: 'Email address', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/ },
  { label: 'US SSN / Canadian SIN format', re: /\b\d{3}-\d{2}-\d{4}\b|\b\d{3}-\d{3}-\d{3}\b/ },
  { label: 'North American phone number', re: /(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/ },
];

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9.+-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  return [...new Set(raw)];
}

function normalizeClauses(spec: string[] | string): string[] {
  if (Array.isArray(spec)) {
    return spec.map((s) => String(s || '').trim()).filter((s) => s.length >= 4);
  }
  return String(spec || '')
    .split(/\r?\n|(?<=[.!?;])\s+/)
    .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((s) => s.length >= 6);
}

export function evaluateDeliverable(input: DeliverableGateInput): DeliverableGateResult {
  const clauses = normalizeClauses(input.spec_clauses);
  const deliverable = String(input.deliverable_text || '');
  const deliverableLower = deliverable.toLowerCase();
  const deliverableTokens = new Set(tokenize(deliverable));
  const checks = input.policy_checks || {};

  const clause_results: ClauseEvaluation[] = clauses.map((clause, idx) => {
    const tokens = tokenize(clause);
    if (tokens.length === 0) {
      return {
        clause_id: `SPEC-${String(idx + 1).padStart(2, '0')}`,
        clause,
        status: 'PARTIAL',
        matched_tokens: [],
        missing_tokens: [],
        coverage_ratio: 0.5,
      };
    }
    const matched = tokens.filter((t) => deliverableTokens.has(t) || deliverableLower.includes(t));
    const missing = tokens.filter((t) => !matched.includes(t));
    const ratio = Number((matched.length / tokens.length).toFixed(3));
    const status: ClauseEvaluation['status'] =
      ratio >= 0.65 ? 'SATISFIED' : ratio >= 0.35 ? 'PARTIAL' : 'MISSING';
    return {
      clause_id: `SPEC-${String(idx + 1).padStart(2, '0')}`,
      clause,
      status,
      matched_tokens: matched,
      missing_tokens: missing,
      coverage_ratio: ratio,
    };
  });

  const policy_violations: PolicyViolation[] = [];

  if (checks.block_secrets !== false) {
    for (const pat of SECRET_PATTERNS) {
      if (pat.re.test(deliverable)) {
        policy_violations.push({
          code: 'SECRET_LEAK',
          severity: 'FATAL',
          detail: `Detected ${pat.label} pattern in deliverable payload (redacted).`,
        });
      }
    }
  }

  if (checks.block_pii === true) {
    for (const pat of PII_PATTERNS) {
      if (pat.re.test(deliverable)) {
        policy_violations.push({
          code: 'PII_LEAK',
          severity: 'FATAL',
          detail: `Detected ${pat.label} in deliverable payload while block_pii=true.`,
        });
      }
    }
  }

  if (
    typeof checks.max_budget_usd === 'number' &&
    typeof checks.quoted_amount_usd === 'number' &&
    checks.quoted_amount_usd > checks.max_budget_usd
  ) {
    policy_violations.push({
      code: 'BUDGET_CEILING_EXCEEDED',
      severity: 'FATAL',
      detail: `Quoted amount ($${checks.quoted_amount_usd}) exceeds authorized ceiling ($${checks.max_budget_usd}).`,
    });
  }

  for (const term of checks.required_terms || []) {
    const clean = String(term || '').trim();
    if (clean && !deliverableLower.includes(clean.toLowerCase())) {
      policy_violations.push({
        code: 'MISSING_REQUIRED_TERM',
        severity: 'HIGH',
        detail: `Required term/artifact missing from deliverable: "${clean}".`,
      });
    }
  }

  for (const term of checks.forbidden_terms || []) {
    const clean = String(term || '').trim();
    if (clean && deliverableLower.includes(clean.toLowerCase())) {
      policy_violations.push({
        code: 'FORBIDDEN_TERM',
        severity: 'FATAL',
        detail: `Forbidden term detected in deliverable: "${clean}".`,
      });
    }
  }

  const clauses_satisfied = clause_results.filter((c) => c.status === 'SATISFIED').length;
  const clauses_partial = clause_results.filter((c) => c.status === 'PARTIAL').length;
  const clauses_missing = clause_results.filter((c) => c.status === 'MISSING').length;
  const missing_clauses = clause_results.filter((c) => c.status === 'MISSING').map((c) => `${c.clause_id}: ${c.clause}`);

  const coverage_score =
    clauses.length === 0
      ? 100
      : Math.round(
          (clause_results.reduce((acc, c) => acc + c.coverage_ratio, 0) / clauses.length) * 100,
        );

  const hasFatal = policy_violations.some((v) => v.severity === 'FATAL');
  let verdict: DeliverableGateResult['verdict'] = 'PASS';
  if (hasFatal || clauses_missing > 0) {
    verdict = 'FAIL_DISPUTED';
  } else if (clauses_partial > 0 || policy_violations.length > 0) {
    verdict = 'CONDITIONAL_REVIEW';
  }

  const pass = verdict === 'PASS';
  const reasons: string[] = [
    ...policy_violations.map((v) => `[${v.code}] ${v.detail}`),
    ...missing_clauses.map((c) => `[MISSING_CLAUSE] ${c}`),
    ...clause_results
      .filter((c) => c.status === 'PARTIAL')
      .map((c) => `[PARTIAL_CLAUSE] ${c.clause_id}: ${c.clause} (missing: ${c.missing_tokens.join(', ')})`),
  ];

  const violationLabels: Record<PolicyViolation['code'], string> = {
    PII_LEAK: 'PII leak',
    SECRET_LEAK: 'secret leak',
    BUDGET_CEILING_EXCEEDED: 'budget ceiling exceeded',
    FORBIDDEN_TERM: 'forbidden term',
    MISSING_REQUIRED_TERM: 'missing required term',
  };
  const uniqueViolations = [...new Set(policy_violations.map((v) => violationLabels[v.code]))];
  const vText = uniqueViolations.join(' and ');
  const mText = `${clauses_missing} required clause${clauses_missing === 1 ? '' : 's'} missing`;

  let spoken_summary: string;
  if (verdict === 'PASS') {
    spoken_summary = `Passed. All ${clauses.length} spec clauses satisfied with zero policy violations and a verified receipt.`;
  } else if (verdict === 'FAIL_DISPUTED') {
    if (uniqueViolations.length > 0 && clauses_missing > 0) {
      spoken_summary = `Failed. ${vText}; ${mText}. Do not release funds.`;
    } else if (uniqueViolations.length > 0) {
      spoken_summary = `Failed. ${vText}. Do not release funds.`;
    } else {
      spoken_summary = `Failed. ${mText}; no policy violations. Do not release funds.`;
    }
  } else {
    spoken_summary = `Review required. ${clauses_partial} partial clause${clauses_partial === 1 ? '' : 's'} need human confirmation before release.`;
  }

  const cleanEscrowId = typeof input.escrow_id === 'string' && input.escrow_id.trim()
    ? input.escrow_id.trim().slice(0, 128)
    : undefined;

  const spec_sha256 = sha256(JSON.stringify(clauses));
  const deliverable_sha256 = sha256(deliverable);
  const verdict_sha256 = sha256(
    JSON.stringify({
      verdict,
      coverage_score,
      spec_sha256,
      deliverable_sha256,
      policy_violations: policy_violations.map((v) => v.code),
      ...(cleanEscrowId ? { escrow_id: cleanEscrowId } : {}),
    }),
  );

  return {
    pass,
    reasons,
    spoken_summary,
    verdict,
    ...(cleanEscrowId ? { escrow_id: cleanEscrowId } : {}),
    coverage_score,
    clauses_total: clauses.length,
    clauses_satisfied,
    clauses_partial,
    clauses_missing,
    clause_results,
    missing_clauses,
    policy_violations,
    content_pins: {
      spec_sha256,
      deliverable_sha256,
      verdict_sha256,
    },
    non_custodial_notice:
      'Informational deterministic verification verdict only. Nano Empire AI is 100% non-custodial and never holds or releases buyer/seller funds.',
    evaluated_at: new Date().toISOString(),
  };
}
