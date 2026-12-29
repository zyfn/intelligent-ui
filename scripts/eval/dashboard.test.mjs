import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

// Exercise the generated script itself, including event handlers, without opening a browser.
function dashboard(t, reports) {
  const dir = mkdtempSync(join(tmpdir(), "iui-dashboard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const runsDir = join(dir, "runs");
  for (const [i, { files = [], ...report }] of reports.entries()) {
    const runDir = join(runsDir, report.runId);
    mkdirSync(join(runDir, "screenshots"), { recursive: true });
    for (const name of files) writeFileSync(join(runDir, "screenshots", name), "fixture");
    writeFileSync(join(runDir, "run.json"), JSON.stringify({ ...report, generatedAt: new Date(10_000 - i).toISOString() }));
  }
  const out = join(dir, "public", "report.html");
  const script = fileURLToPath(new URL("../eval-dashboard.mjs", import.meta.url));
  execFileSync(process.execPath, [script, "--runs-dir", runsDir, "--out", out]);
  const html = readFileSync(out, "utf8");
  const elements = {};
  const storage = new Map();
  const clipboard = { writeText(text) { this.text = text; } };
  runInNewContext(html.match(/<script>([\s\S]+?)<\/script>/)[1], {
    document: {
      getElementById(id) {
        return elements[id] ??= {
          classList: { add() {} },
          addEventListener(event, callback) { this[event] = callback; },
        };
      },
      addEventListener() {},
    },
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, val) => storage.set(key, val) },
    navigator: { clipboard },
    setTimeout() {},
  });
  return { ...elements, clipboard, storage };
}

const base = {
  schemaVersion: 3,
  runId: "current",
  suite: "full",
  suiteHash: "frozen-v1",
  health: { mode: "live", model: "A" },
  summary: {
    totalCases: 2, passCount: 1, passRate: "50%", passPct: 50, responseCount: 2, responseRate: "100%",
    programCount: 1, compiledCount: 1, compilePassRate: "100%", compiledUiCases: 1, uiCases: 1, compiledUiRate: "100%",
    loopbackPassed: null,
  },
  cases: [
    { id: "text", passed: true, compiled: false, mode: "prose", group: "plain", prompt: "Explain" },
    {
      id: "trip", passed: false, compiled: true, mode: "ui", group: "cards", prompt: "Plan",
      check: "检查图片归属", checks: [{ id: "images", passed: false, detail: "0 </script> < 2" }],
      repair: "repaired", frameCount: 3, needsImage: true, imageCount: 0,
      followUp: { passed: false, prompt: "Revise", checkedReflected: true, screenshotFile: "screenshots/next #2.png" },
    },
  ],
};

test("v3 KPIs use the correct denominators and compare only matching suites and execution modes", (t) => {
  const peer = { ...base, runId: "earlier", health: { mode: "live", model: "B" }, summary: { passPct: 25 } };
  const ui = dashboard(t, [
    base,
    { ...peer, runId: "demo", health: { mode: "demo" } },
    { ...peer, runId: "changed", suiteHash: "other" },
    peer,
  ]);
  assert.match(ui.scoreboard.innerHTML, /Automated pass.*?50%.*?\+25 pp.*?1 \/ 2/);
  assert.match(ui.scoreboard.innerHTML, /Response.*?100%.*?2 \/ 2/);
  assert.match(ui.scoreboard.innerHTML, /UI mount.*?100%.*?1 \/ 1/);
  assert.match(ui.scoreboard.innerHTML, /State loopback<\/div><div class="kpi-val">n\/a/);
  assert.match(ui.runMeta.textContent, /Δ vs earlier/);
  assert.equal(ui.runBSelect.value, "3");
  ui.compareToggle.change({ target: { checked: true } });
  for (const value of [0, 1, 2]) {
    ui.runBSelect.change({ target: { value } });
    assert.doesNotMatch(ui.scoreboard.innerHTML, /class="delta/);
    assert.match(ui.runMeta.textContent, /Side by side only/);
    assert.match(ui.cardsGrid.innerHTML, /Run B/);
  }
  ui.runBSelect.change({ target: { value: 3 } });
  assert.match(ui.scoreboard.innerHTML, /\+25 pp/);
});

test("failures, visual evidence and manual verdicts stay distinct, including on the second turn", async (t) => {
  const ui = dashboard(t, [{ ...base, files: ["trip.png", "next #2.png"] }]);
  const filter = (filter) => ui.filterPills.click({ target: { closest: () => ({ dataset: { filter } }) } });
  assert.match(ui.cardsGrid.innerHTML, /Auto pass/);
  assert.match(ui.cardsGrid.innerHTML, /Auto fail/);
  assert.match(ui.cardsGrid.innerHTML, /images · 0 &lt;\/script&gt; &lt; 2/);
  assert.match(ui.cardsGrid.innerHTML, /检查图片归属/);
  assert.match(ui.cardsGrid.innerHTML, /Turn 2 details \(FAIL\)/);
  assert.match(ui.cardsGrid.innerHTML, /\.\.\/runs\/current\/screenshots\/next%20%232.png/);
  filter("attention");
  assert.match(ui.cardsGrid.innerHTML, /data-case="trip"/);
  assert.doesNotMatch(ui.cardsGrid.innerHTML, /data-case="text"/);
  filter("missing");
  assert.match(ui.cardsGrid.innerHTML, /data-case="text"/);
  assert.match(ui.cardsGrid.innerHTML, /data-verdict="pass" disabled/);
  assert.doesNotMatch(ui.cardsGrid.innerHTML, /data-case="trip"/);
  filter("pending");
  assert.match(ui.cardsGrid.innerHTML, /data-case="trip"/);
  await ui.copyDefectsBtn.click();
  assert.match(ui.clipboard.text, /images · 0 .*Turn 2 failed/);
  assert.doesNotMatch(ui.clipboard.text, /Explain/);
  const card = { dataset: { run: "current", case: "trip" } };
  const button = { dataset: { verdict: "fail" }, classList: { contains: () => false }, closest: () => card };
  ui.cardsGrid.click({ target: { closest: (selector) => selector === "[data-verdict]" && button } });
  assert.equal(ui.cardsGrid.innerHTML, "");
  assert.equal(JSON.parse(ui.storage.get("iui-eval-review::current")).trip.verdict, "fail");
  await ui.copyDefectsBtn.click();
  assert.match(ui.clipboard.text, /Reviewer marked Needs Fix/);
  filter("all");
  ui.groupSelect.change({ target: { value: "plain" } });
  assert.match(ui.cardsGrid.innerHTML, /data-case="text"/);
  assert.doesNotMatch(ui.cardsGrid.innerHTML, /data-case="trip"/);
  ui.groupSelect.change({ target: { value: "" } });
  ui.cardsGrid.error({ target: { dataset: { zoom: "../runs/current/screenshots/next%20%232.png" }, closest: () => card } });
  assert.match(ui.cardsGrid.innerHTML, /Turn 2 · Missing screenshot/);
  assert.match(ui.scoreboard.innerHTML, /All turns captured.*?0 \/ 2/);
});

test("a missing turn 2 screenshot blocks visual approval even if the automated case passed", (t) => {
  const ui = dashboard(t, [{
    ...base, files: ["trip.png"],
    cases: [{ id: "trip", passed: true, followUp: { passed: true, screenshotFile: "screenshots/absent.png" } }],
  }]);
  assert.match(ui.cardsGrid.innerHTML, /Auto pass/);
  assert.match(ui.cardsGrid.innerHTML, /Turn 2 · Missing screenshot/);
  assert.match(ui.cardsGrid.innerHTML, /data-verdict="pass" disabled/);
  assert.match(ui.scoreboard.innerHTML, /All turns captured.*?0 \/ 1/);
});

test("legacy reports and empty runs remain readable without inventing a comparable baseline", (t) => {
  const ui = dashboard(t, [
    { runId: "v2", schemaVersion: 2, summary: { staticFastPathRate: "80%" },
      cases: [{ id: "old", compiled: true, followUp: { missingSuggested: true } }] },
    { runId: "v1", schemaVersion: 1, summary: { compilePassRate: "62%" }, cases: [{ id: "first" }] },
  ]);
  assert.match(ui.scoreboard.innerHTML, /Static fast path.*?80%/);
  assert.doesNotMatch(ui.scoreboard.innerHTML, /Automated pass|class="delta/);
  assert.match(ui.cardsGrid.innerHTML, /Turn 2 details \(PASS\)/);
  ui.runASelect.change({ target: { value: 1 } });
  assert.match(ui.scoreboard.innerHTML, /Legacy compile.*?62%/);
  assert.match(dashboard(t, []).cardsGrid.innerHTML, /No eval runs recorded/);
});
