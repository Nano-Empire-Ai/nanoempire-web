// Exclude common units/specs/years from being treated as model tokens
const UNIT_OR_SPEC_RE =
  /^(?:\d+(?:\.\d+)?(?:v|a|mah|ah|w|wh|kw|hz|oz|lb|lbs|g|kg|ml|l|mm|cm|in|ft|pk|pack|ct|count|pc|pcs|gb|tb)|(?:19|20)\d{2})$/i;

// Model token: contains at least one letter AND one digit (e.g., V15, V6, WH-1000XM5, SV04, KSM150PS)
const MODEL_TOKEN_RE =
  /\b(?=[A-Za-z0-9-]*[A-Za-z])(?=[A-Za-z0-9-]*\d)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b/g;

const ACCESSORY_PHRASE_RE =
  /\b(?:replacement\s+for|compatible\s+with|for\s+use\s+with|designed\s+for|fits\s+for|aftermarket|third[- ]party|not\s+a\s+\w+\s+or\s+\w+\s+authorized)\b/i;

const ACCESSORY_NOUNS = new Set([
  'battery', 'batteries', 'charger', 'adapter', 'cord', 'cable', 'filter',
  'hose', 'attachment', 'dock', 'mount', 'case', 'cover', 'replacement',
  'power-supply', 'brush-head', 'blade', 'bulb',
]);

// P1 cross-domain hazard-sanity mismatch patterns (never naive word overlap)
const SLEEPWEAR_HAZARD_RE =
  /\b(?:pajama\s+sets?|children'?s\s+sleepwear|flammability\s+standards?\s+for\s+children'?s\s+sleepwear|nightgowns?|bathrobes?)\b/i;

const GARMENT_PRODUCT_RE =
  /\b(?:pajama|pyjama|sleepwear|nightgown|bathrobe|robe|loungewear|onesie|sleeper|garment|clothing|apparel|shirt|pants|shorts|dress|romper|blanket|hoodie|jacket|sweater|costume|fabric|textile|cotton|fleece)\b/i;

const NON_GARMENT_DOMAIN_RE =
  /\b(?:lithium[- ]ion|battery|batteries|vaporizer|vape|e-cigarette|electronic|charger|power\s+bank|adapter|vacuum|appliance|heater|generator|vehicle|automotive|airbag|bicycle|e-bike|scooter|food|beverage|chocolate|salmonella|listeria|drug|tablet|capsule|medical\s+device)\b/i;

export function extractModelTokens(text: string | null | undefined): Set<string> {
  const tokens = new Set<string>();
  const matches = (text ?? '').match(MODEL_TOKEN_RE) ?? [];
  for (const raw of matches) {
    const norm = raw.toUpperCase().replace(/^-+|-+$/g, '');
    if (norm.length < 2 || UNIT_OR_SPEC_RE.test(norm)) continue;
    tokens.add(norm);
  }
  return tokens;
}

// Recall titles append the hazard after "Due to" / "Because of" (for example
// "... Due to Risk of Serious Injury or Death from Battery Ingestion; Violate
// Mandatory Standard for Consumer Products with Button Cell Batteries").
// That clause names the hazard, not the product, so it must not make a host
// product look like an aftermarket battery/accessory recall.
export function stripHazardClause(text: string | null | undefined): string {
  return String(text ?? '').replace(/\b(?:due to|because of)\b[\s\S]*$/i, ' ');
}

export function isAccessoryRecord(productTitle: string | null | undefined): boolean {
  // Run ONLY on product identity (title with hazard clause removed, plus official product names).
  const titleL = stripHazardClause(productTitle).toLowerCase();
  if (ACCESSORY_PHRASE_RE.test(titleL)) return true;
  const words = titleL.match(/[a-z0-9-]+/g) ?? [];
  const hasAccessoryNoun = words.some((w) => ACCESSORY_NOUNS.has(w));
  return hasAccessoryNoun && (titleL.includes('for ') || words.includes('replacement'));
}

export function queryNamesAccessory(query: string | null | undefined): boolean {
  const words = (query ?? '').toLowerCase().match(/[a-z0-9-]+/g) ?? [];
  return words.some((w) => ACCESSORY_NOUNS.has(w));
}

export function shouldVetoNameMatch(
  query: string,
  candidateTitle: string,
  accessoryText?: string | null
): { veto: boolean; reason: string | null } {
  // 1. Model-token veto (disjoint non-empty model sets)
  const qModels = extractModelTokens(query);
  const cModels = extractModelTokens(candidateTitle);
  if (qModels.size > 0 && cModels.size > 0) {
    let hasOverlap = false;
    for (const token of qModels) {
      if (cModels.has(token)) { hasOverlap = true; break; }
    }
    if (!hasOverlap) {
      return {
        veto: true,
        reason: `MODEL_TOKEN_VETO:${JSON.stringify([...qModels].sort())}!=${JSON.stringify([...cModels].sort())}`,
      };
    }
  }

  // 2. Accessory / compatibility demotion
  if (isAccessoryRecord(accessoryText != null ? accessoryText : candidateTitle) && !queryNamesAccessory(query)) {
    return { veto: true, reason: 'ACCESSORY_HOST_VETO' };
  }

  return { veto: false, reason: null };
}

export interface HazardCheckRecord {
  title?: string | null;
  product_names?: string[] | null;
  product_description?: string | null;
  hazard?: string | null;
  injuries?: string | null;
}

export function isHazardMismatched(record: HazardCheckRecord | null | undefined): boolean {
  if (!record || !record.hazard) return false;
  if (!SLEEPWEAR_HAZARD_RE.test(record.hazard)) return false;

  const productText = [
    record.title,
    ...(Array.isArray(record.product_names) ? record.product_names : []),
    record.product_description,
  ].filter(Boolean).join(' ');

  if (GARMENT_PRODUCT_RE.test(productText)) return false;

  const domainEvidence = [productText, record.injuries].filter(Boolean).join(' ');
  return NON_GARMENT_DOMAIN_RE.test(domainEvidence);
}
