#!/usr/bin/env node
/**
 * Self-contained Visual Eval Dashboard generator for `intelligent-ui`.
 *
 * Scans `.eval-runs/<runId>/run.json` (newest first) and generates a calm monochrome
 * interactive HTML dashboard `.eval-runs/eval-dashboard.html` featuring:
 *  - Scoreboard with deltas for runs sharing one suite hash and execution mode
 *  - Run selector + Side-by-Side Before/After Comparison Mode
 *  - Separate filters for failed checks, missing screenshots and pending visual reviews
 *  - Per-turn screenshot grid with click-to-zoom lightbox + collapsible MDX & Tool Trace
 *  - Persistent human review (`Pass` / `Needs Fix` + note in localStorage) + Copy Defect List button
 *
 * Zero external dependencies. Usage:
 *   node scripts/eval-dashboard.mjs [--runs-dir .eval-runs] [--out .eval-runs/eval-dashboard.html] [--open]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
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

function screenshotSrc(runDir, file, outputDir) {
  if (typeof file !== "string" || !file) return null;
  const path = resolve(runDir, file);
  if (!path.startsWith(runDir + sep)) return null;
  try {
    const stat = statSync(path);
    if (!stat.isFile() || !stat.size) return null;
  } catch {
    // A missing or unreadable screenshot must never discard the whole report.
    return null;
  }
  return relative(outputDir, path).split(sep).map(encodeURIComponent).join("/");
}

function loadRuns(runsDir, outputDir) {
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
        const screenshotFile = c.screenshotFile || `screenshots/${c.id}.png`;
        return {
          ...c,
          screenshotFile,
          screenshotSrc: screenshotSrc(runDir, screenshotFile, outputDir),
          ...(c.followUp ? { followUp: {
            ...c.followUp,
            screenshotSrc: screenshotSrc(runDir, c.followUp.screenshotFile, outputDir),
          } } : {}),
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
  .kpi-val { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; margin-top: 6px; font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .delta { font-size: 11px; font-weight: 600; padding: 2px 6px; border-radius: 999px; }
  .delta.good { background: var(--ok-bg); color: var(--ok); }
  .delta.bad { background: var(--err-bg); color: var(--err); }
  .delta.flat { background: var(--soft); color: var(--ink3); }
  .filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin: 14px 0 18px; }
  .filter-pills { display: flex; flex-wrap: wrap; gap: 6px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(360px,100%), 1fr)); gap: 16px; }
  .grid.compare { grid-template-columns: 1fr; }
  .compare-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; background: var(--soft); padding: 12px; border-radius: 16px; border: 1px solid var(--border); }
  @media (max-width: 900px) { .compare-row { grid-template-columns: 1fr; } }
  .card { min-width: 0; overflow-wrap: anywhere; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .card-head { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
  .case-id { font-weight: 650; font-size: 14px; }
  .prompt { font-size: 13px; color: var(--ink2); background: var(--soft); padding: 8px 10px; border-radius: 10px; }
  .pills { display: flex; flex-wrap: wrap; gap: 5px; }
  .pill { font-size: 11px; font-weight: 550; padding: 2px 8px; border-radius: 999px; background: var(--soft); color: var(--ink2); font-variant-numeric: tabular-nums; }
  .pill.ok { background: var(--ok-bg); color: var(--ok); }
  .pill.warn { background: var(--warn-bg); color: var(--warn); }
  .pill.err { background: var(--err-bg); color: var(--err); }
  .failures { margin: 0; padding: 8px 12px 8px 26px; font-size: 13px; border-radius: 10px; background: var(--err-bg); color: var(--err); }
  .review-bar button:disabled { opacity: 0.45; cursor: not-allowed; }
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
    <select id="groupSelect" aria-label="Case group" hidden></select>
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
  { id: "missing", label: "Missing screenshots" },
  { id: "pending", label: "Awaiting review" },
  { id: "pure-prose", label: "Pure Prose" },
  { id: "read-only", label: "Read-Only" },
  { id: "interactive", label: "Interactive" },
  { id: "loopback", label: "Multi-turn" }
];

let state = { runAIdx: 0, runBIdx: Math.min(1, Math.max(0, RUNS.length - 1)), compare: false, filter: "all", group: "" };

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

function hasScreenshots(c) {
  return Boolean(c.screenshotSrc && (!c.followUp || c.followUp.screenshotSrc));
}

function followUpPassed(c) {
  if (typeof c.followUp?.passed === "boolean") return c.followUp.passed;
  // Only legacy runs used mention matching. Never give a v3 case credit on keywords.
  if (typeof c.passed === "boolean" || !c.followUp) return null;
  return Boolean(c.followUp.checkedReflected || c.followUp.missingSuggested);
}

function failureReasons(c) {
  const failedChecks = (turn) => (turn?.checks || []).filter((check) => check.passed === false)
    .map((check) => check.id + (check.detail ? " · " + check.detail : ""));
  const reasons = failedChecks(c);
  if (c.realError || c.error) reasons.push(c.realError || c.error);
  if (c.anomalies?.length) reasons.push("Render anomalies · " + c.anomalies.map((a) => a.pattern).join(", "));
  const second = failedChecks(c.followUp);
  if (second.length) reasons.push(...second.map((reason) => "Turn 2 · " + reason));
  else if (followUpPassed(c) === false) reasons.push("Turn 2 failed");
  if (typeof c.passed === "boolean") {
    if (!c.passed && !reasons.length) reasons.push("Automated checks failed");
  } else {
    if (c.compiled === false && c.mode !== "prose" && !reasons.length) reasons.push("Compile or render error");
    if (!c.expectInteractiveForm && c.hasFormControls) reasons.push("Unsolicited form controls");
    if (c.expectPureProse && c.pureProseRestrained === false) reasons.push("Pure prose requested");
  }
  return [...new Set(reasons)];
}

function matchesFilter(c, reviews) {
  if (state.group && c.group !== state.group) return false;
  const verdict = reviews[c.id]?.verdict;
  switch (state.filter) {
    case "attention": return verdict === "fail" || failureReasons(c).length > 0;
    case "missing": return !hasScreenshots(c);
    case "pending": return hasScreenshots(c) && !verdict;
    case "loopback": return c.category === "interactive-loopback" || Boolean(c.followUp);
    case "all": return true;
    default: return c.category === state.filter;
  }
}

function comparable(run, peer) {
  return run !== peer && run.schemaVersion === 3 && peer?.schemaVersion === 3 &&
    Boolean(run.suiteHash) && run.suiteHash === peer.suiteHash &&
    Boolean(run.health?.mode) && run.health.mode === peer.health?.mode;
}

function renderDelta(cur, prev, lowerIsBetter) {
  if (!Number.isFinite(cur) || !Number.isFinite(prev)) return "";
  const d = Number((cur - prev).toFixed(1));
  const style = d === 0 || lowerIsBetter === null ? "flat" : ((lowerIsBetter ? d < 0 : d > 0) ? "good" : "bad");
  return '<span class="delta ' + style + '">' + (d > 0 ? "+" : "") + d + " pp</span>";
}

function renderScoreboard(runA, runB) {
  const s = runA.summary || {};
  const b = runB?.summary;
  const kpis = [];
  function rate(label, key, num, den, lower = false) {
    const count = Number.isFinite(num) && Number.isFinite(den) ? num + " / " + den : "";
    kpis.push({ label, val: s[key + "Rate"] ?? "n/a", count, cur: s[key + "Pct"], prev: b?.[key + "Pct"], lower });
  }
  if (runA.schemaVersion === 3) {
    rate("Automated pass", "pass", s.passCount, s.totalCases);
    rate("Response", "response", s.responseCount, s.totalCases);
    rate("UI mount", "compilePass", s.compiledCount, s.programCount);
    rate("Required UI", "compiledUi", s.compiledUiCases, s.uiCases);
  } else {
    rate("Legacy compile", "compilePass", s.compiledCount, s.totalCases);
    if (s.compiledUiRate) rate("Compiled UI", "compiledUi", s.compiledUiCases, s.uiCases);
    else rate("Static fast path", "staticFastPath");
  }
  rate("No anomaly", "zeroAnomaly", s.zeroAnomalyCount, s.totalCases);
  rate("Unsolicited forms", "unsolicitedForm", s.unsolicitedFormCount, s.readOnlyCases, true);
  rate("Prose restraint", "pureProseRestraint", s.pureProsePassCount, s.pureProseCases);
  rate("Component use", "componentHit", s.componentHitCount, s.uiCases, null);
  rate("FollowUp use", "followUp", s.followUpCount, s.totalCases, null);
  kpis.push({ label: "State loopback", val: s.loopbackPassed == null ? "n/a" : s.loopbackPassed ? "PASS" : "FAIL" });
  kpis.push({ label: "All turns captured", val: runA.cases.filter(hasScreenshots).length + " / " + runA.cases.length });
  el("scoreboard").innerHTML = kpis.map((k) =>
    '<div class="kpi"><div class="kpi-label">' + esc(k.label) + '</div><div class="kpi-val">' + esc(k.val) +
    renderDelta(k.cur, k.prev, k.lower) + "</div>" + (k.count ? '<div class="sub">' + k.count + "</div>" : "") + "</div>"
  ).join("");
}

function renderShot(turn, label) {
  const content = turn.screenshotSrc
    ? '<img src="' + esc(turn.screenshotSrc) + '" data-zoom="' + esc(turn.screenshotSrc) + '" alt="' + esc(label) + '" loading="lazy" />'
    : '<div class="shot-empty">' + esc(label) + ' · Missing screenshot<br/><code>' + esc(turn.screenshotFile || "") + "</code></div>";
  return '<div class="shot-box">' + content + "</div>";
}

function renderCard(run, c, labelPrefix, reviews) {
  const rev = reviews[c.id] || {};
  const failures = failureReasons(c);
  const ready = hasScreenshots(c);
  const reviewed = ready && rev.verdict === "pass";
  const needsFix = rev.verdict === "fail";
  const verdict = typeof c.passed !== "boolean" ? "Legacy" : failures.length ? "Auto fail" : "Auto pass";
  const pills = [];
  function pill(text, style = "") {
    pills.push('<span class="pill ' + style + '">' + esc(text) + "</span>");
  }
  if (c.group) pill(c.group);
  pill(c.mode || "unknown");
  if (c.repair) pill("Repair · " + c.repair, ["repaired", "fallback"].includes(c.repair) ? "warn" : "");
  if (Number.isFinite(c.frameCount)) pill(c.frameCount + " frames");
  if (Number.isFinite(c.imageCount)) pill(c.imageCount + " image sources", c.needsImage && !c.imageCount ? "warn" : "");
  if (c.hasFollowUp) pill("FollowUp");
  if (c.components?.length) pill(c.components.join(", "));
  pill(((c.toolCount || 0) + (c.followUp?.toolCount || 0)) + " tools · " + ((c.elapsedMs || 0) / 1000).toFixed(1) + "s");
  if (!ready) pill("Missing screenshots", "warn");
  if (needsFix) pill("Reviewer · Needs fix", "err");
  else if (reviewed) pill("Reviewer · Pass", "ok");
  else if (ready) pill("Awaiting review");

  const failed = failures.length
    ? '<ul class="failures">' + failures.map((text) => "<li>" + esc(text) + "</li>").join("") + "</ul>"
    : "";
  const checks = c.checks?.length
    ? "<details><summary>Automated checks (" + c.checks.length + ")</summary><pre>" +
      c.checks.map((check) => (check.passed ? "✓ " : "✗ ") + esc(check.id) + " · " + esc(check.detail)).join("\\n") + "</pre></details>"
    : "";
  const toolsText = c.toolEvents?.length
    ? c.toolEvents.map((t) => (t.ok ? "✓ " : "✗ ") + t.name + " · " + (t.summary || "")).join("\\n")
    : "No external tools invoked.";
  const turn2 = followUpPassed(c);
  const followHtml = c.followUp
    ? '<div class="prompt">Turn 2 · ' + esc(c.followUp.prompt) + "</div>" +
      renderShot(c.followUp, c.id + " · Turn 2") +
      "<details><summary>Turn 2 details (" + (turn2 == null ? "n/a" : turn2 ? "PASS" : "FAIL") + ")</summary><pre>" +
      esc(JSON.stringify(c.followUp, null, 2)) + "</pre></details>"
    : "";

  return '<article class="card" data-run="' + esc(run.runId) + '" data-case="' + esc(c.id) + '">' +
    '<div class="card-head"><div class="case-id">' + (labelPrefix ? esc(labelPrefix + " · ") : "") + esc(c.id) +
    '</div><span class="pill ' + (failures.length ? "err" : c.passed ? "ok" : "") + '">' + verdict + "</span></div>" +
    '<div class="prompt">' + esc(c.prompt) + "</div>" +
    '<div class="pills">' + pills.join("") + "</div>" + failed + checks +
    (c.check ? '<div class="sub"><strong>Review focus</strong> · ' + esc(c.check) + "</div>" : "") +
    renderShot(c, c.id + " · Turn 1") +
    (c.streamedMdx ? '<details><summary>Stream before finalization</summary><pre>' + esc(c.streamedMdx) + '</pre></details>' : "") +
    (c.diagnosticCodes?.length ? '<div class="sub">Diagnostics · ' + esc(c.diagnosticCodes.join(", ")) + '</div>' : "") +
    '<details><summary>Final MDX (' + (c.rawMdx || "").length + ' chars)</summary><pre>' + esc(c.rawMdx || c.rawExcerpt || "") + "</pre></details>" +
    '<details><summary>Tool trace (' + (c.toolCount || 0) + ')</summary><pre>' + esc(toolsText) + "</pre></details>" +
    followHtml +
    '<div class="review-bar">' +
      '<button type="button" class="pass ' + (reviewed ? "selected" : "") + '" data-verdict="pass"' +
      (ready ? "" : ' disabled title="Capture every turn before approving"') + '>Visual pass</button>' +
      '<button type="button" class="fail ' + (needsFix ? "selected" : "") + '" data-verdict="fail">Needs fix</button>' +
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
  const peer = state.compare ? RUNS[state.runBIdx] : RUNS.slice(state.runAIdx + 1).find((r) => comparable(runA, r));
  const baseline = comparable(runA, peer) ? peer : null;
  if (!state.compare && baseline) {
    state.runBIdx = RUNS.indexOf(baseline);
    el("runBSelect").value = String(state.runBIdx);
  }
  const comparison = baseline ? "Δ vs " + baseline.runId + " · " + (baseline.health.model || "unknown")
    : state.compare ? "Side by side only · Deltas require distinct runs with matching suite hash and mode"
    : "No comparable baseline";
  el("runMeta").textContent = runA.runId + " · " + (runA.suite || "quick").toUpperCase() +
    " (" + runA.cases.length + " cases) · " + (runA.health?.model || "unknown") + " · " +
    (runA.health?.mode || "unknown") + " · " + (runA.suiteHash?.slice(0, 12) || "legacy") + " · " + comparison;
  renderScoreboard(runA, baseline);

  el("filterPills").innerHTML = FILTERS.map((f) =>
    '<button type="button" class="' + (state.filter === f.id ? "active" : "") + '" data-filter="' + f.id + '">' + f.label + "</button>"
  ).join("");

  const groups = [...new Set(runA.cases.map((c) => c.group).filter(Boolean))];
  const groupSelect = el("groupSelect");
  groupSelect.hidden = groups.length === 0;
  groupSelect.innerHTML = '<option value="">All groups</option>' +
    groups.map((g) => '<option value="' + esc(g) + '">' + esc(g) + '</option>').join("");
  groupSelect.value = state.group;

  const revA = loadReviews(runA.runId);
  const visible = (runA.cases || []).filter((c) => matchesFilter(c, revA));
  el("filterCount").textContent = "Showing " + visible.length + " of " + (runA.cases?.length || 0) + " cases";

  const grid = el("cardsGrid");
  if (state.compare && RUNS[state.runBIdx]) {
    const runB = RUNS[state.runBIdx];
    const revB = loadReviews(runB.runId);
    const mapB = new Map((runB.cases || []).map((c) => [c.id, c]));
    grid.className = "grid compare";
    grid.innerHTML = visible.map((c) => {
      const peer = mapB.get(c.id);
      const right = peer ? renderCard(runB, peer, "Run B", revB) : '<article class="card"><div class="shot-empty">Case not present in Run B</div></article>';
      return '<div class="compare-row">' + renderCard(runA, c, "Run A", revA) + right + "</div>";
    }).join("");
  } else {
    grid.className = "grid";
    grid.innerHTML = visible.map((c) => renderCard(runA, c, "", revA)).join("");
  }
}

function populateSelectors() {
  const options = RUNS.map((r, i) => '<option value="' + i + '">' + esc(r.runId + " [" + (r.suite || "quick") + " · " + (r.health?.mode || "unknown") + "]") + "</option>").join("");
  el("runASelect").innerHTML = options;
  el("runBSelect").innerHTML = options;
  el("runASelect").value = String(state.runAIdx);
  el("runBSelect").value = String(state.runBIdx);
  el("runBSelect").disabled = !state.compare || RUNS.length < 2;
  el("compareToggle").disabled = RUNS.length < 2;
}

el("runASelect").addEventListener("change", (e) => { state.runAIdx = Number(e.target.value); state.group = ""; renderAll(); });
el("runBSelect").addEventListener("change", (e) => { state.runBIdx = Number(e.target.value); renderAll(); });
el("groupSelect").addEventListener("change", (e) => { state.group = e.target.value; renderAll(); });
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
el("cardsGrid").addEventListener("error", (e) => {
  const src = e.target.dataset.zoom;
  const card = e.target.closest("[data-run]");
  if (!src || !card) return;
  const run = RUNS.find((r) => r.runId === card.dataset.run);
  const c = run?.cases.find((item) => item.id === card.dataset.case);
  if (c?.screenshotSrc === src) c.screenshotSrc = null;
  if (c?.followUp?.screenshotSrc === src) c.followUp.screenshotSrc = null;
  renderAll();
}, true);
el("cardsGrid").addEventListener("click", (e) => {
  const img = e.target.closest("[data-zoom]");
  if (img) {
    el("lightboxImg").src = img.dataset.zoom;
    el("lightbox").classList.add("open");
    return;
  }
  const btn = e.target.closest("[data-verdict]");
  if (btn && !btn.disabled) {
    const card = btn.closest("[data-run]");
    saveReview(card.dataset.run, card.dataset.case, { verdict: btn.classList.contains("selected") ? null : btn.dataset.verdict });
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
    const reasons = failureReasons(c);
    if (rev.verdict === "fail") reasons.push("Reviewer marked Needs Fix");
    if (!reasons.length) continue;
    lines.push("- **\`" + c.id + "\`** (" + reasons.join("; ") + ")");
    lines.push("  - Prompt: " + c.prompt);
    if (c.followUp) lines.push("  - Turn 2: " + c.followUp.prompt);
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
  const runs = loadRuns(opts.runsDir, dirname(opts.outPath));
  mkdirSync(dirname(opts.outPath), { recursive: true });
  writeFileSync(opts.outPath, buildDashboardHtml(runs), "utf8");
  console.log(`[eval-dashboard] Generated dashboard (${runs.length} run(s)) -> ${opts.outPath}`);
  if (opts.open && process.platform === "darwin") {
    execFileSync("open", [opts.outPath], { stdio: "ignore" });
  }
}

main();
