#!/usr/bin/env python3
"""
lindy_rail_probe.py — Daily 5-rail Lindy uptime probe & public streak generator.
Probes feed, match, guard, apex VIN (no-redirect 402), and MCP tools/list,
records immutable daily UTC results in public/lindy-uptime.json, and renders
public/lindy.html.
"""
import json
import pathlib
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
JSON_PATH = REPO_ROOT / "public" / "lindy-uptime.json"
HTML_PATH = REPO_ROOT / "public" / "lindy.html"
UA = "NanoEmpire-Lindy-Probe/1.0"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def probe_http(url: str, method: str = "GET", body=None, follow: bool = False):
    opener = urllib.request.build_opener() if follow else urllib.request.build_opener(NoRedirect)
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"User-Agent": UA}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    t0 = time.monotonic()
    try:
        with opener.open(req, timeout=15) as resp:
            ms = round((time.monotonic() - t0) * 1000)
            return resp.status, ms, resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        ms = round((time.monotonic() - t0) * 1000)
        return e.code, ms, e.read().decode("utf-8", errors="replace")
    except Exception as e:
        ms = round((time.monotonic() - t0) * 1000)
        return -1, ms, str(e)


def run_probes():
    checks = {}

    # 1. Feed ($0.05 x402 -> HTTP 402 + 50000)
    st, ms, body = probe_http("https://recallguard-api.vercel.app/api/v1/feed", "GET")
    ok = st == 402 and '"50000"' in body
    checks["feed"] = {"url": "https://recallguard-api.vercel.app/api/v1/feed", "status": st, "ms": ms, "pass": ok}

    # 2. Match ($0.10 x402 -> HTTP 402 + 100000)
    st, ms, body = probe_http(
        "https://recallguard-api.vercel.app/api/v1/match",
        "POST",
        {"items": [{"name": "Snuga Swing", "brand": "Fisher-Price"}]},
    )
    ok = st == 402 and '"100000"' in body
    checks["match"] = {"url": "https://recallguard-api.vercel.app/api/v1/match", "status": st, "ms": ms, "pass": ok}

    # 3. Guard (free -> HTTP 200 + BLOCK_OR_UNLOCK)
    st, ms, body = probe_http(
        "https://recallguard-api.vercel.app/api/v1/guard",
        "POST",
        {"items": [{"name": "Snuga Swing", "brand": "Fisher-Price"}]},
    )
    ok = st == 200 and '"BLOCK_OR_UNLOCK"' in body
    checks["guard"] = {"url": "https://recallguard-api.vercel.app/api/v1/guard", "status": st, "ms": ms, "pass": ok}

    # 4. Apex VIN ($0.03 x402, NO 308 redirect -> HTTP 402 + 30000)
    st, ms, body = probe_http(
        "https://nanoempireai.com/api/vin/decode",
        "POST",
        {"vin": "1HGCM82633A004352"},
        follow=False,
    )
    ok = st == 402 and '"30000"' in body
    checks["vin"] = {"url": "https://nanoempireai.com/api/vin/decode", "status": st, "ms": ms, "pass": ok}

    # 5. MCP tools/list -> HTTP 200 + recallradar_check_product
    st, ms, body = probe_http(
        "https://www.nanoempireai.com/api/mcp",
        "POST",
        {"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
    )
    ok = st == 200 and "recallradar_check_product" in body
    checks["mcp"] = {"url": "https://www.nanoempireai.com/api/mcp", "status": st, "ms": ms, "pass": ok}

    return checks


def render_html(ledger: dict) -> str:
    rows = []
    for entry in reversed(ledger["days"]):
        c = entry["checks"]
        badge = "PASS" if entry["all_pass"] else "FAIL"
        color = "#10b981" if entry["all_pass"] else "#ef4444"
        cells = "".join(
            f"<td><span style='color:{'#10b981' if c[k]['pass'] else '#ef4444'}'>{c[k]['status']} ({c[k]['ms']}ms)</span></td>"
            for k in ("feed", "match", "guard", "vin", "mcp")
        )
        rows.append(
            f"<tr><td>{entry['date_utc']}</td><td><strong style='color:{color}'>{badge}</strong></td>{cells}</tr>"
        )
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Nano Empire AI — Lindy 5-Rail Uptime Streak</title>
<style>
  body {{ font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background:#0b1120; color:#e2e8f0; margin:0; padding:32px 20px; }}
  .wrap {{ max-width:960px; margin:0 auto; }}
  h1 {{ font-size:1.35rem; margin:0 0 8px; color:#f8fafc; }}
  .meta {{ color:#94a3b8; font-size:0.85rem; margin-bottom:20px; }}
  .stats {{ display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:12px; margin-bottom:24px; }}
  .card {{ background:#111c33; border:1px solid #1e293b; border-radius:10px; padding:14px; }}
  .k {{ font-size:0.72rem; text-transform:uppercase; color:#94a3b8; }}
  .v {{ font-size:1.4rem; font-weight:700; margin-top:4px; color:#38bdf8; }}
  table {{ width:100%; border-collapse:collapse; font-size:0.82rem; background:#111c33; border:1px solid #1e293b; }}
  th, td {{ padding:10px 12px; border-bottom:1px solid #1e293b; text-align:left; }}
  th {{ color:#94a3b8; text-transform:uppercase; font-size:0.72rem; }}
  a {{ color:#38bdf8; }}
</style>
</head>
<body>
<div class="wrap">
  <h1>Nano Empire AI — Lindy 5-Rail Public Uptime Streak</h1>
  <div class="meta">Clock started {ledger['clock_started_utc']} · Last checked {ledger['last_checked_utc']} · Raw JSON: <a href="/lindy-uptime.json">/lindy-uptime.json</a></div>
  <div class="stats">
    <div class="card"><div class="k">Consecutive Pass Days</div><div class="v">{ledger['consecutive_pass_days']} / 30</div></div>
    <div class="card"><div class="k">Total Days Logged</div><div class="v">{ledger['total_days_logged']}</div></div>
    <div class="card"><div class="k">Failed Days</div><div class="v" style="color:{'#10b981' if ledger['failed_days'] == 0 else '#ef4444'}">{ledger['failed_days']}</div></div>
    <div class="card"><div class="k">Latest Verdict</div><div class="v" style="color:{'#10b981' if ledger['latest_all_pass'] else '#ef4444'}">{'5/5 PASS' if ledger['latest_all_pass'] else 'FAIL'}</div></div>
  </div>
  <table>
    <thead><tr><th>Date (UTC)</th><th>Verdict</th><th>Feed (402)</th><th>Match (402)</th><th>Guard (200)</th><th>VIN Apex (402)</th><th>MCP (200)</th></tr></thead>
    <tbody>{''.join(rows)}</tbody>
  </table>
</div>
</body>
</html>
"""


def main():
    now = datetime.now(timezone.utc)
    today = now.strftime("%Y-%m-%d")
    checks = run_probes()
    all_pass = all(v["pass"] for v in checks.values())

    if JSON_PATH.exists():
        ledger = json.loads(JSON_PATH.read_text(encoding="utf-8"))
        days = ledger.get("days", [])
    else:
        ledger = {"schema": "nanoempire/lindy-uptime/v1", "clock_started_utc": "2026-12-11"}
        days = []

    day_entry = {
        "date_utc": today,
        "checked_at_utc": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "all_pass": all_pass,
        "checks": checks,
    }
    days = [d for d in days if d.get("date_utc") != today]
    days.append(day_entry)
    days.sort(key=lambda d: d["date_utc"])

    consecutive = 0
    for d in reversed(days):
        if d.get("all_pass"):
            consecutive += 1
        else:
            break

    ledger.update({
        "schema": "nanoempire/lindy-uptime/v1",
        "clock_started_utc": ledger.get("clock_started_utc", "2026-12-11"),
        "last_checked_utc": day_entry["checked_at_utc"],
        "target_days": 30,
        "consecutive_pass_days": consecutive,
        "total_days_logged": len(days),
        "failed_days": sum(1 for d in days if not d.get("all_pass")),
        "latest_all_pass": all_pass,
        "days": days,
    })

    JSON_PATH.write_text(json.dumps(ledger, indent=2) + "\n", encoding="utf-8", newline="\n")
    HTML_PATH.write_text(render_html(ledger), encoding="utf-8", newline="\n")
    print(f"Lindy probe {today}: all_pass={all_pass} streak={consecutive}/30")
    for k, v in checks.items():
        print(f"  {k}: status={v['status']} ms={v['ms']} pass={v['pass']}")
    if not all_pass:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
