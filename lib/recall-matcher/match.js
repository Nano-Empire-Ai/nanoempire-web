/* eslint-disable */
'use strict';
const { load, index, tokenize, gtin14 } = require('./data');

const THRESHOLD = 0.62;   // tuned on real positives vs common non-recalled household items (see README)
const MAX_MATCHES = 5;
const BODY_WEIGHT = 0.5; // a token found only deep in a long description counts half
const MAX_DF_FRACTION = 0.2; // tokens present in >20% of records don't generate candidates
const MATCHER_VERSION = '1.2.0-battery-fix';

// Mirror of lib/recall-guard-veto.ts (zero deps, CommonJS runtime parity for /api/mcp & /api/recall-report/scan)
const UNIT_OR_SPEC_RE =
  /^(?:\d+(?:\.\d+)?(?:v|a|mah|ah|w|wh|kw|hz|oz|lb|lbs|g|kg|ml|l|mm|cm|in|ft|pk|pack|ct|count|pc|pcs|gb|tb)|(?:19|20)\d{2})$/i;
const MODEL_TOKEN_RE =
  /\b(?=[A-Za-z0-9-]*[A-Za-z])(?=[A-Za-z0-9-]*\d)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b/g;
const ACCESSORY_PHRASE_RE =
  /\b(?:replacement\s+for|compatible\s+with|for\s+use\s+with|designed\s+for|fits\s+for|aftermarket|third[- ]party|not\s+a\s+\w+\s+or\s+\w+\s+authorized)\b/i;
const ACCESSORY_NOUNS = new Set([
  'battery', 'batteries', 'charger', 'adapter', 'cord', 'cable', 'filter',
  'hose', 'attachment', 'dock', 'mount', 'case', 'cover', 'replacement',
  'power-supply', 'brush-head', 'blade', 'bulb',
]);
const SLEEPWEAR_HAZARD_RE =
  /\b(?:pajama\s+sets?|children'?s\s+sleepwear|flammability\s+standards?\s+for\s+children'?s\s+sleepwear|nightgowns?|bathrobes?)\b/i;
const GARMENT_PRODUCT_RE =
  /\b(?:pajama|pyjama|sleepwear|nightgown|bathrobe|robe|loungewear|onesie|sleeper|garment|clothing|apparel|shirt|pants|shorts|dress|romper|blanket|hoodie|jacket|sweater|costume|fabric|textile|cotton|fleece)\b/i;
const NON_GARMENT_DOMAIN_RE =
  /\b(?:lithium[- ]ion|battery|batteries|vaporizer|vape|e-cigarette|electronic|charger|power\s+bank|adapter|vacuum|appliance|heater|generator|vehicle|automotive|airbag|bicycle|e-bike|scooter|food|beverage|chocolate|salmonella|listeria|drug|tablet|capsule|medical\s+device)\b/i;

function extractModelTokens(text) {
  const tokens = new Set();
  const matches = String(text ?? '').match(MODEL_TOKEN_RE) || [];
  for (const raw of matches) {
    const norm = raw.toUpperCase().replace(/^-+|-+$/g, '');
    if (norm.length < 2 || UNIT_OR_SPEC_RE.test(norm)) continue;
    tokens.add(norm);
  }
  return tokens;
}

function stripHazardClause(text) {
  return String(text ?? '').replace(/\b(?:due to|because of)\b[\s\S]*$/i, ' ');
}

function isAccessoryRecord(productTitle) {
  const titleL = stripHazardClause(productTitle).toLowerCase();
  if (ACCESSORY_PHRASE_RE.test(titleL)) return true;
  const words = titleL.match(/[a-z0-9-]+/g) || [];
  const hasAccessoryNoun = words.some((w) => ACCESSORY_NOUNS.has(w));
  return hasAccessoryNoun && (titleL.includes('for ') || words.includes('replacement'));
}

function queryNamesAccessory(query) {
  const words = String(query ?? '').toLowerCase().match(/[a-z0-9-]+/g) || [];
  return words.some((w) => ACCESSORY_NOUNS.has(w));
}

function shouldVetoNameMatch(query, candidateTitle, accessoryText) {
  const qModels = extractModelTokens(query);
  const cModels = extractModelTokens(candidateTitle);
  if (qModels.size > 0 && cModels.size > 0) {
    let hasOverlap = false;
    for (const token of qModels) {
      if (cModels.has(token)) { hasOverlap = true; break; }
    }
    if (!hasOverlap) return { veto: true, reason: 'MODEL_TOKEN_VETO' };
  }
  if (isAccessoryRecord(accessoryText != null ? accessoryText : candidateTitle) && !queryNamesAccessory(query)) {
    return { veto: true, reason: 'ACCESSORY_HOST_VETO' };
  }
  return { veto: false, reason: null };
}

function sharesIdentityToken(nameToks, brandToks, rec) {
  const identity = new Set(tokenize([
    stripHazardClause(rec.title),
    ...(Array.isArray(rec.product_names) ? rec.product_names : []),
    rec.brand,
    rec.firm,
  ].filter(Boolean).join(' ')));
  for (const t of nameToks) if (identity.has(t)) return true;
  for (const t of brandToks) if (identity.has(t)) return true;
  return false;
}

function isHazardMismatched(r) {
  if (!r || !r.hazard || !SLEEPWEAR_HAZARD_RE.test(String(r.hazard))) return false;
  const productText = [r.title, ...(Array.isArray(r.product_names) ? r.product_names : []), r.product_description].filter(Boolean).join(' ');
  if (GARMENT_PRODUCT_RE.test(productText)) return false;
  return NON_GARMENT_DOMAIN_RE.test([productText, r.injuries].filter(Boolean).join(' '));
}

function summarize(r, score, type) {
  const suppressed = isHazardMismatched(r);
  const out = {
    recall_id: r.id, score: Math.round(score * 1000) / 1000, match_type: type,
    source: r.source, severity: r.severity, classification: r.classification,
    title: r.title, firm: r.firm, recall_date: r.recall_date,
    hazard: suppressed ? null : r.hazard, url: r.url,
  };
  if (suppressed) out.hazard_suppressed = true;
  return out;
}

function matchItem(item) {
  const ds = load();
  const ix = index();
  const out = new Map();
  const upcIn = item && item.upc != null ? String(item.upc) : '';
  const g = upcIn ? gtin14(upcIn) : null;
  if (g && ix.upc.has(g)) for (const i of ix.upc.get(g)) out.set(i, { score: 1, type: 'upc_exact' });

  const rawQuery = [item && item.brand, item && item.name].filter(Boolean).join(' ');
  const brandToks = [...new Set(tokenize(item && item.brand))];
  let nameToks = [...new Set(tokenize(item && item.name))];
  const nameOnly = nameToks.filter((t) => !brandToks.includes(t));
  if (brandToks.length && nameOnly.length) nameToks = nameOnly;

  if (nameToks.length) {
    const weights = nameToks.map((t) => ix.idf(t));
    const total = weights.reduce((a, b) => a + b, 0);
    const acc = new Map(); // idx -> [weight, count]
    nameToks.forEach((t, k) => {
      const p = ix.postings.get(t);
      if (!p || p.length > ix.N * MAX_DF_FRACTION) return;
      for (const i of p) {
        const w = ix.headSets[i].has(t) ? weights[k] : BODY_WEIGHT * weights[k];
        const a = acc.get(i);
        if (a) { a[0] += w; a[1] += 1; } else acc.set(i, [w, 1]);
      }
    });
    // tokens too common to generate candidates still count toward coverage if present
    const common = nameToks.map((t, k) => [t, k]).filter(([t]) => { const p = ix.postings.get(t); return p && p.length > ix.N * MAX_DF_FRACTION; });
    const minHits = Math.min(2, nameToks.length);
    for (const [i, a] of acc) {
      let [w, c] = a;
      const set = ix.tokSets[i];
      for (const [t, k] of common) if (set.has(t)) { w += (ix.headSets[i].has(t) ? 1 : BODY_WEIGHT) * weights[k]; c += 1; }
      if (c < minHits) continue;
      const nameCov = w / total;
      let score;
      if (brandToks.length) {
        const brandOk = brandToks.every((t) => set.has(t));
        score = brandOk ? 0.35 + 0.65 * nameCov : 0.6 * nameCov;
      } else {
        score = 0.95 * nameCov;
      }
      if (score >= THRESHOLD && !(out.has(i) && out.get(i).type === 'upc_exact')) {
        const rec = ds.records[i];
        const names = Array.isArray(rec.product_names) ? rec.product_names : [];
        const candTitle = [rec.title, ...names].filter(Boolean).join(' ');
        // Judge accessory status on product identity only: title with hazard clause removed, plus official product names.
        const accessoryText = [stripHazardClause(rec.title), ...names].filter(Boolean).join(' ');
        if (shouldVetoNameMatch(rawQuery, candTitle, accessoryText).veto) continue;
        // A name match must share at least one token with product identity (title product portion, official product names, brand, firm).
        if (!sharesIdentityToken(nameToks, brandToks, rec)) continue;
        out.set(i, { score, type: 'token' });
      }
    }
  }
  const ranked = [...out.entries()].sort((a, b) => b[1].score - a[1].score || (ds.records[b[0]].recall_date > ds.records[a[0]].recall_date ? 1 : -1));
  return {
    input: { name: item && item.name != null ? item.name : null, brand: item && item.brand != null ? item.brand : null, upc: upcIn || null },
    match_count: ranked.length,
    matches: ranked.slice(0, MAX_MATCHES).map(([i, m]) => summarize(ds.records[i], m.score, m.type)),
  };
}

module.exports = { matchItem, sharesIdentityToken, THRESHOLD, MAX_MATCHES, MATCHER_VERSION };
