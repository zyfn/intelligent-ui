#!/usr/bin/env node
/**
 * Natural-language real-LLM evaluation harness for `intelligent-ui` (`IUIChat`).
 *
 * Supports:
 *   --suite quick  (7 core natural-language cases incl. 2-turn checklist state loopback)
 *   --suite full   (12 blind cases adding 2 pure-prose restraint probes, 2-hotel value comparison,
 *                   rainy-day West Lake family plan, and Hokkaido spending breakdown)
 *
 * Persists every run to `.eval-runs/<timestamp>-<gitSha>/` (`run.json`, `report.md`, `screenshots/`)
 * for tracking deltas and visual review in `scripts/eval-dashboard.mjs`.
 *
 * Usage:
 *   node scripts/eval-natural.mjs [--suite quick|full] [--base-url http://127.0.0.1:8787]
 *                                 [--runs-dir .eval-runs] [--out report.json] [--md report.md]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { detectRenderAnomalies, VirtualNodeStore } from "../packages/protocol/dist-ts/index.js";
import { createSandboxHost } from "../packages/sandbox-runtime/dist-ts/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

const FORM_CONTROL_TAGS = new Set([
  "slider",
  "radio-group",
  "checkbox",
  "input",
  "textarea",
  "select",
  "date-picker",
]);

const MACRO_TAG_RE = /<(ProductCard|TransportCard|Price|Timeline|WeatherCard|Progress|FollowUpBar)(?=[\s/>])/g;

const QUICK_CASES = [
  {
    id: "01-weather",
    category: "read-only",
    expectInteractiveForm: false,
    expectPureProse: false,
    prompt: "东京这周天气怎么样，需要带什么衣服？",
  },
  {
    id: "02-hotels",
    category: "read-only",
    expectInteractiveForm: false,
    expectPureProse: false,
    prompt: "推荐3家京都精品酒店，预算每晚1500到3000元，帮我对比一下。",
  },
  {
    id: "03-itinerary",
    category: "read-only",
    expectInteractiveForm: false,
    expectPureProse: false,
    prompt: "帮我安排一天京都东山慢节奏步行行程，早上去清水寺，晚上在祇园附近吃晚饭。",
  },
  {
    id: "04-data-compare",
    category: "read-only",
    expectInteractiveForm: false,
    expectPureProse: false,
    prompt: "帮我对比一下2025年主流新能源车企（比亚迪、特斯拉、理想、蔚来、小鹏）的年度销量和毛利率趋势。",
  },
  {
    id: "05-calculator",
    category: "interactive",
    expectInteractiveForm: true,
    expectPureProse: false,
    prompt: "帮我做一个房贷月供计算器，我可以自己调贷款金额、利率和年限。",
  },
  {
    id: "06-transit",
    category: "read-only",
    expectInteractiveForm: false,
    expectPureProse: false,
    prompt: "帮我整理上海到北京明天上午的高铁出行方案对比，包括耗时和票价。",
  },
  {
    id: "07-checklist-loopback",
    category: "interactive-loopback",
    expectInteractiveForm: true,
    expectPureProse: false,
    prompt: "帮我列一份去北海道冬季滑雪的打包清单，我可以边准备边勾选。",
    followUp: {
      content: "看看我还缺什么关键装备？",
      context: {
        checkedItems: ["防水滑雪服", "滑雪镜", "保暖内衣"],
        uncheckedHint: "手套、头盔、护腕、雪袜、防晒霜",
      },
      expectedMentioned: ["手套", "头盔", "雪袜", "护", "防晒"],
    },
  },
];

const EXTRA_FULL_CASES = [
  {
    id: "08-prose-tailwind",
    category: "pure-prose",
    expectInteractiveForm: false,
    expectPureProse: true,
    prompt: "解释一下为什么飞机顺风飞比逆风飞快，简单说清楚就行",
  },
  {
    id: "09-prose-compound",
    category: "pure-prose",
    expectInteractiveForm: false,
    expectPureProse: true,
    prompt: "用两句话解释什么是复利效应",
  },
  {
    id: "10-hotel-value",
    category: "read-only",
    expectInteractiveForm: false,
    expectPureProse: false,
    prompt:
      "西湖边的两家酒店：A 酒店 980 元/晚含双早、步行 5 分钟到湖边；B 酒店 680 元/晚不含早、打车 15 分钟到湖边。住两晚差价 600 元，值不值得选贵的？",
  },
  {
    id: "11-westlake-rainy",
    category: "read-only",
    expectInteractiveForm: false,
    expectPureProse: false,
    prompt: "下雨天带孩子在西湖附近怎么玩？",
  },
  {
    id: "12-hokkaido-budget",
    category: "read-only",
    expectInteractiveForm: false,
    expectPureProse: false,
    prompt: "帮我拆解一趟北海道 6 天旅行大约 1.8 万元主要花在哪些大项上，并给出省钱建议",
  },
];

function parseCliArgs(argv) {
  const opts = {
    suite: "quick",
    baseUrl: "http://127.0.0.1:8787",
    runsDir: resolve(REPO_ROOT, ".eval-runs"),
    outJson: null,
    outMd: null,
    noSave: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--suite" && argv[i + 1]) {
      const val = argv[++i].toLowerCase();
      if (val !== "quick" && val !== "full") {
        throw new Error(`Unsupported --suite "${val}" (use "quick" or "full")`);
      }
      opts.suite = val;
    } else if (arg === "--base-url" && argv[i + 1]) {
      opts.baseUrl = argv[++i].replace(/\/+$/, "");
    } else if (arg === "--runs-dir" && argv[i + 1]) {
      opts.runsDir = resolve(argv[++i]);
    } else if (arg === "--out" && argv[i + 1]) {
      opts.outJson = resolve(argv[++i]);
    } else if (arg === "--md" && argv[i + 1]) {
      opts.outMd = resolve(argv[++i]);
    } else if (arg === "--no-save") {
      opts.noSave = true;
    }
  }
  return opts;
}

function resolveGitSha() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim() || "nogit";
  } catch {
    return "nogit";
  }
}

function makeTimestampSlug(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, "-").replace(/Z$/, "Z");
}

async function sendTurn(baseUrl, sessionId, content, context) {
  const res = await fetch(`${baseUrl}/api/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content, ...(context ? { context } : {}) }),
  });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} on POST /api/sessions/${sessionId}/messages`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let doneEvent = null;
  let errorEvent = null;
  const toolEvents = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx = buf.indexOf("\n");
    while (idx !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      idx = buf.indexOf("\n");
      if (!line.startsWith("data: ")) continue;
      const ev = JSON.parse(line.slice(6));
      if (ev.type === "tool_end") toolEvents.push({ name: ev.name, ok: Boolean(ev.ok), summary: ev.summary });
      else if (ev.type === "done") doneEvent = ev;
      else if (ev.type === "error") errorEvent = ev;
    }
  }
  return { doneEvent, errorEvent, toolEvents };
}

function inspectPayload(uiProgram, rawContent = "") {
  if (!uiProgram || !uiProgram.body) {
    const proseStore = new VirtualNodeStore();
    proseStore.apply(
      [
        [1, 1, "markdown"],
        [2, 2, String(rawContent || "")],
        [4, 2, 1, 0],
        [4, 1, 0, 0],
      ],
      1
    );
    const proseAnomalies = detectRenderAnomalies(proseStore);
    return {
      compiled: proseAnomalies.length === 0 && String(rawContent || "").trim().length > 0,
      hasUi: false,
      mode: "prose",
      tags: [],
      hasCard: false,
      hasFormControls: false,
      anomalies: proseAnomalies,
    };
  }
  const store = new VirtualNodeStore();
  if (uiProgram.body.mode === "static") {
    store.apply(uiProgram.body.ops, uiProgram.generation ?? 1);
  } else {
    const host = createSandboxHost({ maxContexts: 1 });
    const step = host.mount(
      `eval-${uiProgram.programId}`,
      uiProgram.body.code,
      uiProgram.body.constants,
      uiProgram.asyncData
    );
    host.unmount(`eval-${uiProgram.programId}`);
    if (step.error) {
      return {
        compiled: false,
        hasUi: false,
        mode: "interactive-error",
        tags: [],
        hasCard: false,
        hasFormControls: false,
        anomalies: [{ nodeId: 0, value: step.error.message, pattern: "NaN" }],
        runtimeError: step.error,
      };
    }
    store.apply(step.ops, uiProgram.generation ?? 1);
  }

  const tags = new Set();
  const walk = (id) => {
    const node = store.getNode(id);
    if (!node || node.kind !== "element") return;
    tags.add(node.type);
    for (const cid of node.children) walk(cid);
  };
  for (const rid of store.rootIds) walk(rid);

  const anomalies = detectRenderAnomalies(store);
  const tagList = [...tags].sort();
  return {
    compiled: anomalies.length === 0,
    hasUi: true,
    mode: uiProgram.body.mode,
    tags: tagList,
    hasCard: tagList.includes("card"),
    hasFormControls: tagList.some((t) => FORM_CONTROL_TAGS.has(t)),
    anomalies,
  };
}

function extractMacros(rawMdx) {
  const found = new Set();
  const text = String(rawMdx || "");
  for (const m of text.matchAll(MACRO_TAG_RE)) found.add(m[1]);
  return [...found].sort();
}

function renderMarkdownReport(report) {
  const s = report.summary;
  const lines = [
    `# Natural-Language Eval Report (${report.suite.toUpperCase()} · ${report.runId})`,
    "",
    `- **Base URL**: \`${report.baseUrl}\``,
    `- **Git Commit**: \`${report.gitSha}\``,
    `- **Model**: \`${report.health.model}\` (\`${report.health.mode}\`, ${report.health.toolCount} tools)`,
    `- **Compile / Render Pass Rate**: ${s.compiledCount}/${s.totalCases} (${s.compilePassRate})`,
    `- **Zero-Anomaly Rate**: ${s.zeroAnomalyCount}/${s.totalCases} (${s.zeroAnomalyRate})`,
    `- **Unsolicited Form Controls (Non-Interactive Cases)**: ${s.unsolicitedFormCount}/${s.readOnlyCases} (${s.unsolicitedFormRate})`,
    `- **Pure-Prose Restraint Rate**: ${s.pureProsePassCount}/${s.pureProseCases} (${s.pureProseRestraintRate})`,
    `- **Macro Hit Rate (UI Cases)**: ${s.macroHitCount}/${s.uiCases} (${s.macroHitRate})`,
    `- **FollowUpBar Rate**: ${s.followUpCount}/${s.totalCases} (${s.followUpRate})`,
    `- **Static Fast-Path Rate (Compiled UI)**: ${s.staticFastPathCount}/${s.compiledUiCases} (${s.staticFastPathRate})`,
    `- **Stateful Loopback**: ${s.loopbackPassed ? "PASS" : "FAIL"}`,
    "",
    "| Case | Category | Session ID | Mode | Macros | Forms | FollowUp | Anomalies | Tools | Latency |",
    "| --- | --- | --- | --- | --- | :---: | :---: | :---: | :---: | :---: |",
  ];
  for (const c of report.cases) {
    lines.push(
      `| \`${c.id}\` | \`${c.category}\` | \`${c.sessionId}\` | \`${c.mode}\` | ${c.macros.join(", ") || "—"} | ${c.hasFormControls ? "yes" : "no"} | ${c.hasFollowUp ? "yes" : "no"} | ${c.anomalies.length} | ${c.toolCount} | ${(c.elapsedMs / 1000).toFixed(1)}s |`
    );
  }
  return lines.join("\n") + "\n";
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const casesToRun = opts.suite === "full" ? [...QUICK_CASES, ...EXTRA_FULL_CASES] : QUICK_CASES;

  const healthRes = await fetch(`${opts.baseUrl}/api/health`);
  if (!healthRes.ok) {
    throw new Error(`Health check failed at ${opts.baseUrl}/api/health (HTTP ${healthRes.status})`);
  }
  const health = await healthRes.json();
  const gitSha = resolveGitSha();
  const runId = `${makeTimestampSlug()}-${gitSha}`;
  const results = [];
  let loopbackPassed = false;

  for (const spec of casesToRun) {
    const sessRes = await fetch(`${opts.baseUrl}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: `Eval · ${spec.id}` }),
    });
    const { session } = await sessRes.json();
    const startedAt = Date.now();
    const turn1 = await sendTurn(opts.baseUrl, session.id, spec.prompt);
    const elapsedMs = Date.now() - startedAt;
    const rawContent = turn1.doneEvent?.content ?? "";
    const inspected = inspectPayload(turn1.doneEvent?.uiProgram ?? null, rawContent);
    const macros = inspected.hasUi && inspected.anomalies.length === 0 ? extractMacros(rawContent) : [];
    const hasFollowUp = macros.includes("FollowUpBar");
    const isPlainMarkdown = !turn1.errorEvent && rawContent.trim().length > 0;
    const pureProseRestrained = spec.expectPureProse
      ? Boolean(
          isPlainMarkdown &&
            !inspected.hasCard &&
            !inspected.hasFormControls &&
            !hasFollowUp &&
            macros.length === 0 &&
            inspected.anomalies.length === 0
        )
      : null;
    const realError =
      turn1.errorEvent?.message ??
      (inspected.runtimeError?.message ??
        (inspected.anomalies.length > 0
          ? `Render anomalies (${inspected.anomalies.map((a) => a.pattern).join(", ")})`
          : !isPlainMarkdown
            ? "Empty assistant response"
            : null));
    const effectiveCompiled = realError === null && inspected.compiled;

    let followUpResult = null;
    if (spec.followUp) {
      const turn2 = await sendTurn(
        opts.baseUrl,
        session.id,
        spec.followUp.content,
        spec.followUp.context
      );
      const reply2 = turn2.doneEvent?.content ?? "";
      const inspected2 = inspectPayload(turn2.doneEvent?.uiProgram ?? null, reply2);
      const checkedReflected = spec.followUp.context.checkedItems.some((item) => reply2.includes(item));
      const missingSuggested = spec.followUp.expectedMentioned.some((item) => reply2.includes(item));
      loopbackPassed = Boolean(
        !turn2.errorEvent &&
          reply2.trim().length > 0 &&
          (checkedReflected || missingSuggested) &&
          inspected2.anomalies.length === 0
      );
      followUpResult = {
        prompt: spec.followUp.content,
        context: spec.followUp.context,
        checkedReflected,
        missingSuggested,
        anomalies: inspected2.anomalies,
        excerpt: reply2.slice(0, 360),
      };
    }

    results.push({
      id: spec.id,
      category: spec.category,
      expectInteractiveForm: spec.expectInteractiveForm,
      expectPureProse: spec.expectPureProse,
      prompt: spec.prompt,
      sessionId: session.id,
      elapsedMs,
      toolCount: turn1.toolEvents.length,
      toolEvents: turn1.toolEvents,
      compiled: effectiveCompiled,
      hasUi: inspected.hasUi,
      realError,
      mode: inspected.mode,
      tags: inspected.tags,
      macros,
      hasCard: inspected.hasCard,
      hasFollowUp,
      hasFormControls: inspected.hasFormControls,
      pureProseRestrained,
      anomalies: inspected.anomalies,
      error: turn1.errorEvent?.message ?? null,
      screenshotFile: `screenshots/${spec.id}.png`,
      rawMdx: rawContent,
      rawExcerpt: rawContent.slice(0, 420),
      ...(followUpResult ? { followUp: followUpResult } : {}),
    });
  }

  const totalCases = results.length;
  const compiledCount = results.filter((r) => r.compiled).length;
  const zeroAnomalyCount = results.filter((r) => r.anomalies.length === 0).length;
  const readOnly = results.filter((r) => !r.expectInteractiveForm);
  const unsolicitedFormCount = readOnly.filter((r) => r.hasFormControls).length;
  const pureProseList = results.filter((r) => r.expectPureProse);
  const pureProsePassCount = pureProseList.filter((r) => r.pureProseRestrained === true).length;
  const uiCasesList = results.filter((r) => !r.expectPureProse);
  const macroHitCount = uiCasesList.filter((r) => r.macros.length > 0).length;
  const followUpCount = results.filter((r) => r.hasFollowUp).length;
  const compiledUiList = results.filter((r) => r.mode === "static" || r.mode === "interactive");
  const staticFastPathCount = compiledUiList.filter((r) => r.mode === "static").length;

  const pct = (n, d) => (d > 0 ? `${Math.round((n / d) * 100)}%` : "n/a");
  const numPct = (n, d) => (d > 0 ? Math.round((n / d) * 100) : null);

  const report = {
    schemaVersion: 2,
    runId,
    suite: opts.suite,
    gitSha,
    generatedAt: new Date().toISOString(),
    baseUrl: opts.baseUrl,
    health: {
      mode: health.mode,
      model: health.model,
      toolCount: health.toolCount,
    },
    summary: {
      totalCases,
      compiledCount,
      compilePassRate: pct(compiledCount, totalCases),
      compilePassPct: numPct(compiledCount, totalCases),
      zeroAnomalyCount,
      zeroAnomalyRate: pct(zeroAnomalyCount, totalCases),
      zeroAnomalyPct: numPct(zeroAnomalyCount, totalCases),
      readOnlyCases: readOnly.length,
      unsolicitedFormCount,
      unsolicitedFormRate: pct(unsolicitedFormCount, readOnly.length),
      unsolicitedFormPct: numPct(unsolicitedFormCount, readOnly.length),
      pureProseCases: pureProseList.length,
      pureProsePassCount,
      pureProseRestraintRate: pct(pureProsePassCount, pureProseList.length),
      pureProseRestraintPct: numPct(pureProsePassCount, pureProseList.length),
      uiCases: uiCasesList.length,
      macroHitCount,
      macroHitRate: pct(macroHitCount, uiCasesList.length),
      macroHitPct: numPct(macroHitCount, uiCasesList.length),
      followUpCount,
      followUpRate: pct(followUpCount, totalCases),
      followUpPct: numPct(followUpCount, totalCases),
      compiledUiCases: compiledUiList.length,
      staticFastPathCount,
      staticFastPathRate: pct(staticFastPathCount, compiledUiList.length),
      staticFastPathPct: numPct(staticFastPathCount, compiledUiList.length),
      loopbackPassed,
      sessionIds: results.map((r) => ({ id: r.id, sessionId: r.sessionId })),
    },
    cases: results,
  };

  const md = renderMarkdownReport(report);

  if (!opts.noSave) {
    const runDir = join(opts.runsDir, runId);
    mkdirSync(join(runDir, "screenshots"), { recursive: true });
    writeFileSync(join(runDir, "run.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
    writeFileSync(join(runDir, "report.md"), md, "utf8");
    process.stderr.write(`[eval-natural] Saved run -> ${runDir}\n`);
  }
  if (opts.outJson) {
    mkdirSync(dirname(opts.outJson), { recursive: true });
    writeFileSync(opts.outJson, JSON.stringify(report, null, 2) + "\n", "utf8");
  }
  if (opts.outMd) {
    mkdirSync(dirname(opts.outMd), { recursive: true });
    writeFileSync(opts.outMd, md, "utf8");
  }
  process.stdout.write(md);
}

main().catch((err) => {
  console.error("[eval-natural] FAILED:", err);
  process.exit(1);
});
