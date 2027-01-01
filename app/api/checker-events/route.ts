import { list, put } from "@vercel/blob";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// First-party checker counting. No name/address/fingerprint stored.
// Each event is one small private Blob; event/source/synthetic are encoded
// in the pathname so aggregates can be counted by listing, without reads.
const EVENTS = new Set(["checker_view", "checker_start", "checker_complete", "report_interest", "receipt_share"]);
const clean = (v: unknown, fallback = "") =>
  String(v ?? fallback).toLowerCase().replace(/[^a-z0-9_-]/g, "-").slice(0, 60) || fallback;

// Best-effort per-instance throttle against event spam.
const hits = new Map<string, { n: number; t: number }>();
function throttled(key: string) {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now - h.t > 60_000) { hits.set(key, { n: 1, t: now }); return false; }
  h.n += 1;
  return h.n > 60;
}

export async function POST(req: Request) {
  try {
    const origin = req.headers.get("origin") || "";
    if (origin && !/^https:\/\/(www\.)?nanoempireai\.com$/.test(origin)) {
      return NextResponse.json({ ok: false, error: "bad origin" }, { status: 403 });
    }
    const ip = (req.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    if (throttled(ip)) return NextResponse.json({ ok: false, error: "rate limited" }, { status: 429 });

    const body = await req.json().catch(() => null);
    if (!body || !EVENTS.has(body.event)) {
      return NextResponse.json({ ok: false, error: "bad event" }, { status: 400 });
    }
    const event = body.event as string;
    const source = clean(body.utm_source, "direct");
    const synthetic = body.synthetic === true || source === "synthetic";
    const overall = clean(body.overall, "na");
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const id = `${now.getTime()}-${Math.random().toString(36).slice(2, 10)}`;
    const pathname = `checker-events/${day}/${event}__${source}__${synthetic ? "synthetic" : "real"}__${overall}__${id}.json`;
    const record = {
      event,
      at: now.toISOString(),
      session_id: clean(body.session_id).slice(0, 40),
      utm_source: source,
      utm_medium: clean(body.utm_medium),
      utm_campaign: clean(body.utm_campaign),
      synthetic,
      overall: body.overall ? String(body.overall).slice(0, 80) : undefined,
      pass_count: Number.isFinite(body.pass_count) ? body.pass_count : undefined,
      flag_count: Number.isFinite(body.flag_count) ? body.flag_count : undefined,
      unknown_count: Number.isFinite(body.unknown_count) ? body.unknown_count : undefined,
    };
    await put(pathname, JSON.stringify(record), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
    });
    console.log("CHECKER_EVENT", JSON.stringify(record));
    return NextResponse.json({ ok: true, event, synthetic });
  } catch (e) {
    console.error("checker-events POST failed", e);
    return NextResponse.json({ ok: false, error: "counting unavailable" }, { status: 500 });
  }
}

// Aggregate counts only (no PII). Synthetic events excluded unless
// ?includeSynthetic=1. Optional ?since=YYYY-MM-DD.
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const includeSynthetic = url.searchParams.get("includeSynthetic") === "1";
    const since = url.searchParams.get("since") || "";
    const counts: Record<string, number> = {};
    const bySource: Record<string, Record<string, number>> = {};
    let total = 0;
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: "checker-events/", limit: 1000, cursor });
      for (const b of page.blobs) {
        const parts = b.pathname.split("/");
        const day = parts[1] || "";
        if (since && day < since) continue;
        const [event, source, kind] = (parts[2] || "").replace(/\.json$/, "").split("__");
        if (!event) continue;
        if (kind === "synthetic" && !includeSynthetic) continue;
        counts[event] = (counts[event] || 0) + 1;
        bySource[source || "direct"] = bySource[source || "direct"] || {};
        bySource[source || "direct"][event] = (bySource[source || "direct"][event] || 0) + 1;
        total += 1;
      }
      cursor = page.cursor;
      if (!page.hasMore) break;
    } while (cursor);
    return NextResponse.json(
      { ok: true, includeSynthetic, since: since || null, total, counts, bySource },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (e) {
    console.error("checker-events GET failed", e);
    return NextResponse.json({ ok: false, error: "counting unavailable" }, { status: 500 });
  }
}
