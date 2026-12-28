#!/usr/bin/env node
/**
 * Self-contained Visual Eval Dashboard generator for `intelligent-ui`.
 *
 * Scans `.eval-runs/<runId>/run.json` (newest first) and generates a calm monochrome
 * interactive HTML dashboard `.eval-runs/eval-dashboard.html` featuring:
 *  - Scoreboard with automatic baseline delta badges (Run A vs Previous / Run B)
 *  - Run selector + Side-by-Side Before/After Comparison Mode
 *  - Filter bar (All / Attention / Pure Prose / Read-Only / Interactive / Loopback)
 *  - Real iPhone screenshot card grid with click-to-zoom lightbox + collapsible Raw MDX & Tool Trace
 *  - Persistent human review (`Pass` / `Needs Fix` + note in localStorage) + Copy Defect List button
 *
 * Zero external dependencies. Usage:
 *   node scripts/eval-dashboard.mjs [--runs-dir .eval-runs] [--out .eval-runs/eval-dashboard.html] [--open]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

function parseArgs(argv) {
  const opts = {
    runsDir: resolve(REPO_ROOT, ".eval-runs"),
    outPath: null,
    open: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--runs-dir" && argv[i + 1]) opts.runsDir = resolve(argv[++i]);
    else if (arg === "--out" && argv[i + 1]) opts.outPath = resolve(argv[++i]);
    else if (arg === "--open") opts.open = true;
  }
  opts.outPath = opts.outPath ?? join(opts.runsDir, "eval-dashboard.html");
  return opts;
}

function loadRuns(runsDir) {
  if (!existsSync(runsDir)) return [];
  const entries = readdirSync(runsDir, { withFileTypes: true });
  const runs = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const runPath = join(runsDir, ent.name, "run.json");
    if (!existsSync(runPath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(runPath, "utf8"));
      const runDir = join(runsDir, ent.name);
      const cases = (Array.isArray(parsed.cases) ? parsed.cases : []).map((c) => {
        const relShot = c.screenshotFile || `screenshots/${c.id}.png`;
        const absShot = join(runDir, relShot);
        return {
          ...c,
          screenshotSrc: existsSync(absShot) ? `${ent.name}/${relShot}` : null,
        };
      });
      runs.push({
        ...parsed,
        runId: parsed.runId || ent.name,
        dirName: ent.name,
        cases,
      });
    } catch {
      // Skip malformed run files safely
    }
  }
  runs.sort((a, b) => String(b.generatedAt || b.runId).localeCompare(String(a.generatedAt || a.runId)));
  return runs;
}

function safeInlineJson(data) {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildDashboardHtml(runs) {
  const payloadJson = safeInlineJson(runs);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>intelligent-ui · Visual Eval Dashboard</title>
<style>
  :root {
    --bg: #fafafa;
    --surface: #ffffff;
    --soft: #f4f4f5;
    --ink: #0d0d0d;
    --ink2: #52525b;
    --ink3: #71717a;
    --border: rgba(0,0,0,0.09);
    --ok: #15803d;
    --ok-bg: rgba(22,163,74,0.10);
    --warn: #b45309;
    --warn-bg: rgba(217,119,6,0.12);
    --err: #b91c1c;
    --err-bg: rgba(220,38,38,0.10);
    --accent: #171717;
    --on-accent: #ffffff;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #18181b;
      --surface: #232327;
      --soft: #2c2c31;
      --ink: #f4f4f5;
      --ink2: #a1a1aa;
      --ink3: #71717a;
      --border: rgba(255,255,255,0.10);
      --ok: #4ade80;
      --ok-bg: rgba(74,222,128,0.12);
      --warn: #fbbf24;
      --warn-bg: rgba(251,191,36,0.12);
      --err: #f87171;
      --err-bg: rgba(248,113,113,0.14);
      --accent: #f4f4f5;
      --on-accent: #111113;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif; background: var(--bg); color: var(--ink); line-height: 1.45; }
  .wrap { max-width: 1420px; margin: 0 auto; padding: 24px 24px 56px; }
  header { display: flex; flex-wrap: wrap; gap: 14px; justify-content: space-between; align-items: center; padding-bottom: 18px; border-bottom: 1px solid var(--border); }
  h1 { margin: 0; font-size: 20px; font-weight: 650; letter-spacing: -0.02em; }
  .sub { font-size: 13px; color: var(--ink2); margin-top: 2px; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  select, button, input[type="text"] { font: inherit; font-size: 13px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: var(--ink); padding: 7px 11px; }
  button { cursor: pointer; font-weight: 500; }
  button.primary { background: var(--accent); color: var(--on-accent); border-color: transparent; }
  button.active { background: var(--accent); color: var(--on-accent); border-color: transparent; }
  .scoreboard { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 18px 0; }
  .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 12px 14px; }
  .kpi-label { font-size: 11px; color: var(--ink2); text-transform: uppercase; letter-spacing: 0.04em; }
  .kpi-val { display: flex; align-items: baseline; gap: 8px; margin-top: 6px; font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .delta { font-size: 11px; font-weight: 600; padding: 2px 6px; border-radius: 999px; }
  .delta.good { background: var(--ok-bg); color: var(--ok); }
  .delta.bad { background: var(--err-bg); color: var(--err); }
  .delta.flat { background: var(--soft); color: var(--ink3); }
  .filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin: 14px 0 18px; }
  .filter-pills { display: flex; flex-wrap: wrap; gap: 6px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 16px; }
  .grid.compare { grid-template-columns: 1fr; }
  .compare-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; background: var(--soft); padding: 12px; border-radius: 16px; border: 1px solid var(--border); }
  @media (max-width: 900px) { .compare-row { grid-template-columns: 1fr; } }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .card-head { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
  .case-id { font-weight: 650; font-size: 14px; }
  .prompt { font-size: 13px; color: var(--ink2); background: var(--soft); padding: 8px 10px; border-radius: 10px; }
  .pills { display: flex; flex-wrap: wrap; gap: 5px; }
  .pill { font-size: 11px; font-weight: 550; padding: 2px 8px; border-radius: 999px; background: var(--soft); color: var(--ink2); font-variant-numeric: tabular-nums; }
  .pill.ok { background: var(--ok-bg); color: var(--ok); }
  .pill.warn { background: var(--warn-bg); color: var(--warn); }
  .pill.err { background: var(--err-bg); color: var(--err); }
  .shot-box { width: 100%; border-radius: 12px; overflow: hidden; border: 1px solid var(--border); background: var(--soft); display: flex; align-items: center; justify-content: center; min-height: 180px; }
  .shot-box img { width: 100%; max-height: 440px; object-fit: contain; display: block; cursor: zoom-in; background: #111; }
  .shot-empty { font-size: 12px; color: var(--ink3); padding: 24px; text-align: center; }
  details { border-top: 1px solid var(--border); padding-top: 8px; font-size: 12px; }
  summary { cursor: pointer; color: var(--ink2); font-weight: 550; }
  pre { margin: 8px 0 0; padding: 10px; background: var(--soft); border-radius: 10px; overflow: auto; max-height: 220px; font-size: 11.5px; white-space: pre-wrap; word-break: break-word; }
  .review-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding-top: 6px; border-top: 1px solid var(--border); }
  .review-bar button.pass.selected { background: var(--ok-bg); color: var(--ok); border-color: var(--ok); }
  .review-bar button.fail.selected { background: var(--err-bg); color: var(--err); border-color: var(--err); }
  .review-bar input { flex: 1 1 140px; min-width: 120px; }
  .empty-state { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 40px; text-align: center; color: var(--ink2); margin-top: 24px; }
  .lightbox { position: fixed; inset: 0; background: rgba(0,0,0,0.78); display: none; align-items: center; justify-content: center; z-index: 9999; padding: 24px; }
  .lightbox.open { display: flex; }
  .lightbox img { max-width: 92vw; max-height: 92vh; border-radius: 16px; box-shadow: 0 24px 80px rgba(0,0,0,0.5); }
  .toast { position: fixed; bottom: 20px; right: 20px; background: var(--accent); color: var(--on-accent); padding: 9px 14px; border-radius: 10px; font-size: 13px; opacity: 0; transition: opacity 0.2s; pointer-events: none; }
  .toast.show { opacity: 1; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>intelligent-ui · Visual Eval Dashboard</h1>
      <div class="sub" id="runMeta">Scanning .eval-runs/…</div>
    </div>
    <div class="controls">
      <label style="font-size:12px;color:var(--ink2)">Run A <select id="runASelect"></select></label>
      <label style="font-size:12px;color:var(--ink2)"><input type="checkbox" id="compareToggle" /> Compare vs</label>
      <select id="runBSelect" disabled></select>
      <button type="button" class="primary" id="copyDefectsBtn">Copy Defect List</button>
    </div>
  </header>

  <section class="scoreboard" id="scoreboard"></section>

  <section class="filters">
    <div class="filter-pills" id="filterPills"></div>
    <div class="sub" id="filterCount"></div>
  </section>

  <main class="grid" id="cardsGrid"></main>
</div>

<div class="lightbox" id="lightbox"><img id="lightboxImg" alt="Zoomed screenshot" /></div>
<div class="toast" id="toast">Copied</div>

<script>
const RUNS = ${payloadJson};
const FILTERS = [
  { id: "all", label: "All" },
  { id: "attention", label: "Attention" },
  { id: "pure-prose", label: "Pure Prose" },
  { id: "read-only", label: "Read-Only" },
  { id: "interactive", label: "Interactive" },
  { id: "loopback", label: "Loopback" }
];

let state = { runAIdx: 0, runBIdx: Math.min(1, Math.max(0, RUNS.length - 1)), compare: false, filter: "all" };

const el = (id) => document.getElementById(id);
const reviewKey = (runId) => "iui-eval-review::" + runId;
function loadReviews(runId) {
  try { return JSON.parse(localStorage.getItem(reviewKey(runId)) || "{}"); } catch { return {}; }
}
function saveReview(runId, caseId, patch) {
  const all = loadReviews(runId);
  all[caseId] = Object.assign({}, all[caseId] || {}, patch);
  localStorage.setItem(reviewKey(runId), JSON.stringify(all));
}
function showToast(msg) {
  const t = el("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 1800);
}
function esc(s) {
  return String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

function isCleanProse(c) {
  return c.mode === "prose" && !c.error && !c.realError && !(Array.isArray(c.anomalies) && c.anomalies.length > 0);
}

function caseNeedsAttention(c, rev) {
  if (rev && rev.verdict === "fail") return true;
  if (c.error || c.realError) return true;
  if (!c.compiled && !isCleanProse(c)) return true;
  if (Array.isArray(c.anomalies) && c.anomalies.length > 0) return true;
  if (!c.expectInteractiveForm && c.hasFormControls) return true;
  if (c.expectPureProse && c.pureProseRestrained === false) return true;
  if (c.followUp && !(c.followUp.checkedReflected || c.followUp.missingSuggested)) return true;
  return false;
}

function matchesFilter(c, rev) {
  if (state.filter === "all") return true;
  if (state.filter === "attention") return caseNeedsAttention(c, rev);
  if (state.filter === "pure-prose") return c.category === "pure-prose";
  if (state.filter === "read-only") return c.category === "read-only";
  if (state.filter === "interactive") return c.category === "interactive";
  if (state.filter === "loopback") return c.category === "interactive-loopback";
  return true;
}

function renderDelta(cur, prev, lowerIsBetter) {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return "";
  const d = cur - prev;
  if (d === 0) return '<span class="delta flat">0%</span>';
  const good = lowerIsBetter ? d < 0 : d > 0;
  return '<span class="delta ' + (good ? "good" : "bad") + '">' + (d > 0 ? "+" : "") + d + "%</span>";
}

function renderScoreboard(runA, runB) {
  const s = runA.summary || {};
  const b = runB ? (runB.summary || {}) : null;
  const kpis = [
    { label: "Compile Pass", val: s.compilePassRate || "n/a", cur: s.compilePassPct, prev: b?.compilePassPct, lower: false },
    { label: "0-Anomaly", val: s.zeroAnomalyRate || "n/a", cur: s.zeroAnomalyPct, prev: b?.zeroAnomalyPct, lower: false },
    { label: "Unsolicited Forms", val: s.unsolicitedFormRate || "n/a", cur: s.unsolicitedFormPct, prev: b?.unsolicitedFormPct, lower: true },
    { label: "Pure-Prose Restraint", val: s.pureProseRestraintRate || "n/a", cur: s.pureProseRestraintPct, prev: b?.pureProseRestraintPct, lower: false },
    { label: "Macro Hit", val: s.macroHitRate || "n/a", cur: s.macroHitPct, prev: b?.macroHitPct, lower: false },
    { label: "FollowUp Rate", val: s.followUpRate || "n/a", cur: s.followUpPct, prev: b?.followUpPct, lower: true },
    { label: "Compiled UI", val: s.compiledUiRate || s.staticFastPathRate || "n/a", cur: s.compiledUiPct ?? s.staticFastPathPct, prev: b?.compiledUiPct ?? b?.staticFastPathPct, lower: false },
    { label: "State Loopback", val: s.loopbackPassed ? "PASS" : "FAIL", cur: null, prev: null, lower: false }
  ];
  el("scoreboard").innerHTML = kpis.map((k) =>
    '<div class="kpi"><div class="kpi-label">' + esc(k.label) + '</div><div class="kpi-val">' + esc(k.val) + renderDelta(k.cur, k.prev, k.lower) + "</div></div>"
  ).join("");
}

function renderCard(run, c, labelPrefix) {
  const reviews = loadReviews(run.runId);
  const rev = reviews[c.id] || {};
  const attn = caseNeedsAttention(c, rev);
  const cleanProse = isCleanProse(c);
  const pills = [];
  pills.push('<span class="pill ' + (cleanProse ? "" : (c.compiled ? "ok" : "err")) + '">' + esc(cleanProse ? "Plain prose (no UI)" : c.mode) + "</span>");
  pills.push('<span class="pill ' + ((c.anomalies?.length || 0) === 0 ? "ok" : "err") + '">' + ((c.anomalies?.length || 0) === 0 ? "0 NaN" : c.anomalies.length + " anomalies") + "</span>");
  if (c.expectPureProse) {
    pills.push('<span class="pill ' + (c.pureProseRestrained ? "ok" : "warn") + '">' + (c.pureProseRestrained ? "Pure Prose OK" : "Over-Formatted") + "</span>");
  }
  if (!c.expectInteractiveForm && c.hasFormControls) {
    pills.push('<span class="pill warn">Unsolicited Form</span>');
  }
  if (c.hasFollowUp) pills.push('<span class="pill">FollowUpBar</span>');
  if (c.macros?.length) pills.push('<span class="pill">' + esc(c.macros.join(", ")) + "</span>");
  pills.push('<span class="pill">' + esc(c.toolCount + " tools · " + ((c.elapsedMs || 0) / 1000).toFixed(1) + "s") + "</span>");

  const shotHtml = c.screenshotSrc
    ? '<img src="' + esc(c.screenshotSrc) + '" data-zoom="' + esc(c.screenshotSrc) + '" alt="' + esc(c.id) + '" />'
    : '<div class="shot-empty">No screenshot captured yet<br/><code>' + esc(c.screenshotFile || ("screenshots/" + c.id + ".png")) + "</code></div>";

  const toolsText = (c.toolEvents && c.toolEvents.length > 0)
    ? c.toolEvents.map((t) => (t.ok ? "✓ " : "✗ ") + t.name + ": " + (t.summary || "")).join("\\n")
    : "No external tools invoked.";

  const followHtml = c.followUp
    ? "<details><summary>Turn 2 Loopback (" + (c.followUp.checkedReflected || c.followUp.missingSuggested ? "PASS" : "CHECK") + ")</summary><pre>" + esc(JSON.stringify(c.followUp, null, 2)) + "</pre></details>"
    : "";

  return '<article class="card" data-run="' + esc(run.runId) + '" data-case="' + esc(c.id) + '">' +
    '<div class="card-head"><div class="case-id">' + (labelPrefix ? esc(labelPrefix + " · ") : "") + esc(c.id) + '</div><span class="pill ' + (attn ? "warn" : "ok") + '">' + (attn ? "Attention" : "Healthy") + "</span></div>" +
    '<div class="prompt">' + esc(c.prompt) + "</div>" +
    '<div class="pills">' + pills.join("") + "</div>" +
    '<div class="shot-box">' + shotHtml + "</div>" +
    '<details><summary>Raw Model MDX (' + (c.rawMdx || "").length + ' chars)</summary><pre>' + esc(c.rawMdx || c.rawExcerpt || "") + "</pre></details>" +
    '<details><summary>Tool Trace (' + (c.toolCount || 0) + ')</summary><pre>' + esc(toolsText) + "</pre></details>" +
    followHtml +
    '<div class="review-bar">' +
      '<button type="button" class="pass ' + (rev.verdict === "pass" ? "selected" : "") + '" data-verdict="pass">👍 Pass</button>' +
      '<button type="button" class="fail ' + (rev.verdict === "fail" ? "selected" : "") + '" data-verdict="fail">👎 Needs Fix</button>' +
      '<input type="text" placeholder="Reviewer note…" value="' + esc(rev.note || "") + '" data-note="1" />' +
    "</div></article>";
}

function renderAll() {
  if (RUNS.length === 0) {
    el("runMeta").textContent = "No eval runs found in .eval-runs/";
    el("scoreboard").innerHTML = "";
    el("cardsGrid").innerHTML = '<div class="empty-state"><strong>No eval runs recorded yet.</strong><p>Run <code>npm run eval:quick</code> or <code>npm run eval:full</code> against a live server, then re-run <code>npm run eval:dashboard</code>.</p></div>';
    return;
  }
  const runA = RUNS[state.runAIdx] || RUNS[0];
  const baseline = state.compare ? RUNS[state.runBIdx] : (RUNS[state.runAIdx + 1] || null);
  el("runMeta").textContent = runA.runId + " · " + (runA.suite || "quick").toUpperCase() + " (" + (runA.cases?.length || 0) + " cases) · " + (runA.health?.model || "unknown") + (baseline ? " · Δ vs " + baseline.runId : "");
  renderScoreboard(runA, baseline);

  el("filterPills").innerHTML = FILTERS.map((f) =>
    '<button type="button" class="' + (state.filter === f.id ? "active" : "") + '" data-filter="' + f.id + '">' + f.label + "</button>"
  ).join("");

  const revA = loadReviews(runA.runId);
  const visible = (runA.cases || []).filter((c) => matchesFilter(c, revA));
  el("filterCount").textContent = "Showing " + visible.length + " of " + (runA.cases?.length || 0) + " cases";

  const grid = el("cardsGrid");
  if (state.compare && RUNS[state.runBIdx]) {
    const runB = RUNS[state.runBIdx];
    const mapB = new Map((runB.cases || []).map((c) => [c.id, c]));
    grid.className = "grid compare";
    grid.innerHTML = visible.map((c) => {
      const peer = mapB.get(c.id);
      const right = peer ? renderCard(runB, peer, "Run B") : '<article class="card"><div class="shot-empty">Case not present in Run B</div></article>';
      return '<div class="compare-row">' + renderCard(runA, c, "Run A") + right + "</div>";
    }).join("");
  } else {
    grid.className = "grid";
    grid.innerHTML = visible.map((c) => renderCard(runA, c, "")).join("");
  }
}

function populateSelectors() {
  const options = RUNS.map((r, i) => '<option value="' + i + '">' + esc(r.runId + " [" + (r.suite || "quick") + "]") + "</option>").join("");
  el("runASelect").innerHTML = options;
  el("runBSelect").innerHTML = options;
  el("runASelect").value = String(state.runAIdx);
  el("runBSelect").value = String(state.runBIdx);
  el("runBSelect").disabled = !state.compare || RUNS.length < 2;
  el("compareToggle").disabled = RUNS.length < 2;
}

el("runASelect").addEventListener("change", (e) => { state.runAIdx = Number(e.target.value); renderAll(); });
el("runBSelect").addEventListener("change", (e) => { state.runBIdx = Number(e.target.value); renderAll(); });
el("compareToggle").addEventListener("change", (e) => {
  state.compare = e.target.checked;
  el("runBSelect").disabled = !state.compare;
  renderAll();
});
el("filterPills").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-filter]");
  if (!btn) return;
  state.filter = btn.dataset.filter;
  renderAll();
});
el("cardsGrid").addEventListener("click", (e) => {
  const img = e.target.closest("[data-zoom]");
  if (img) {
    el("lightboxImg").src = img.dataset.zoom;
    el("lightbox").classList.add("open");
    return;
  }
  const btn = e.target.closest("[data-verdict]");
  if (btn) {
    const card = btn.closest("[data-run]");
    saveReview(card.dataset.run, card.dataset.case, { verdict: btn.dataset.verdict });
    renderAll();
  }
});
el("cardsGrid").addEventListener("change", (e) => {
  const inp = e.target.closest("[data-note]");
  if (!inp) return;
  const card = inp.closest("[data-run]");
  saveReview(card.dataset.run, card.dataset.case, { note: inp.value.trim() });
});
el("lightbox").addEventListener("click", () => el("lightbox").classList.remove("open"));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") el("lightbox").classList.remove("open"); });

el("copyDefectsBtn").addEventListener("click", async () => {
  const runA = RUNS[state.runAIdx];
  if (!runA) return;
  const reviews = loadReviews(runA.runId);
  const lines = ["# Defect List · " + runA.runId, ""];
  for (const c of runA.cases || []) {
    const rev = reviews[c.id] || {};
    if (!caseNeedsAttention(c, rev)) continue;
    const reasons = [];
    if (rev.verdict === "fail") reasons.push("Reviewer marked Needs Fix");
    if (c.error || c.realError || (!c.compiled && !isCleanProse(c))) reasons.push("Compile/runtime error: " + (c.realError || c.error || c.mode));
    if (c.anomalies?.length) reasons.push(c.anomalies.length + " render anomalies (" + c.anomalies.map((a) => a.pattern).join(", ") + ")");
    if (!c.expectInteractiveForm && c.hasFormControls) reasons.push("Unsolicited form controls");
    if (c.expectPureProse && c.pureProseRestrained === false) reasons.push("Pure-prose over-formatted");
    lines.push("- **\`" + c.id + "\`** (" + reasons.join("; ") + ")");
    lines.push("  - Prompt: " + c.prompt);
    if (rev.note) lines.push("  - Note: " + rev.note);
  }
  if (lines.length === 2) lines.push("No defects flagged in this run.");
  const md = lines.join("\\n") + "\\n";
  try { await navigator.clipboard.writeText(md); showToast("Copied Markdown defect list"); }
  catch { prompt("Copy Markdown defect list:", md); }
});

populateSelectors();
renderAll();
</script>
</body>
</html>
`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const runs = loadRuns(opts.runsDir);
  mkdirSync(dirname(opts.outPath), { recursive: true });
  writeFileSync(opts.outPath, buildDashboardHtml(runs), "utf8");
  console.log(`[eval-dashboard] Generated dashboard (${runs.length} run(s)) -> ${opts.outPath}`);
  if (opts.open && process.platform === "darwin") {
    execFileSync("open", [opts.outPath], { stdio: "ignore" });
  }
}

main();
