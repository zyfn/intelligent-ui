#!/usr/bin/env node
/** IUIChat natural-language evaluation. See docs/evaluation.md. */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { builtInCases, customCases, suiteHash } from "./eval/cases.mjs";
import { evaluateCase } from "./eval/score.mjs";
import { markdown, summarize } from "./eval/report.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

function settings(args) {
  const string = { type: "string" };
  const flag = { type: "boolean" };
  const { values } = parseArgs({ args, options: {
    suite: string, cases: string, case: { type: "string", multiple: true },
    "base-url": string, "runs-dir": string, "timeout-ms": string,
    out: string, md: string, "no-save": flag, gate: flag, list: flag,
  } });
  if (values.cases && values.suite) throw new Error("Use --cases <path> or --suite <quick|full>");
  const suite = values.cases ? basename(values.cases, ".json") : values.suite ?? "quick";
  let specs = values.cases ? customCases(JSON.parse(readFileSync(values.cases, "utf8"))) : builtInCases(suite);
  if (values.case) {
    const ids = new Set(values.case);
    specs = specs.filter((spec) => ids.has(spec.id));
    if (ids.size !== specs.length) throw new Error("Unknown --case ID. Check --list for available cases.");
  }
  const baseUrl = new URL(values["base-url"] ?? "http://127.0.0.1:8787");
  if (!["http:", "https:"].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
    throw new Error("Expected a plain HTTP(S) agent base URL");
  }
  const timeout = Number(values["timeout-ms"] ?? 180000);
  if (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2147483647) throw new Error("Invalid --timeout-ms");
  return {
    ...values, specs, suite, timeout, baseUrl: baseUrl.href.replace(/\/+$/, ""),
    runsDir: resolve(values["runs-dir"] ?? join(root, ".eval-runs")),
  };
}

function localVersion() {
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return git("rev-parse", "--short", "HEAD") + (git("status", "--porcelain") ? "-dirty" : "");
  } catch {
    return "nogit";
  }
}

async function request(opts, path, body) {
  const response = await fetch(opts.baseUrl + path, {
    signal: AbortSignal.timeout(opts.timeout),
    ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} · ${path}`);
  return response;
}

// IUIChat emits one JSON data line per event. Handle split UTF-8, CRLF and
// a final line without a newline. Preview frames never substitute for done.
export async function readTurn(response) {
  const turn = { frameCount: 0, toolEvents: [], streamedMdx: "" };
  const decoder = new TextDecoder();
  let rest = "";
  function consume(line) {
    if (!line.startsWith("data:")) return;
    const event = JSON.parse(line.slice(5));
    switch (event.type) {
      case "ui_program": turn.frameCount++; break;
      case "delta": turn.streamedMdx += event.text ?? ""; break;
      case "text_delta": turn.streamedMdx += event.delta ?? ""; break;
      case "tool_end":
        turn.toolEvents.push({ name: event.name, ok: event.ok === true, summary: event.summary });
        break;
      case "error": turn.error = event.message || "SSE error"; break;
      case "done":
        if (turn.done) throw new Error("Duplicate SSE done");
        turn.done = event.session ? event.session.messages.at(-1) : event;
        break;
    }
  }
  try {
    for await (const chunk of response.body) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop();
      lines.forEach(consume);
    }
    consume(rest + decoder.decode());
  } catch (err) {
    turn.error = err.message;
  }
  return turn;
}

function save(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf8");
}

export async function main(args) {
  const opts = settings(args);
  const { suite, specs, baseUrl } = opts;
  const hash = suiteHash(specs);
  if (opts.list) {
    console.log(`${suite} · ${hash} · ${specs.length} cases`);
    for (const s of specs) console.log([s.id, s.group ?? s.output, s.prompt].join("\t"));
    return;
  }
  const { mode, model, toolCount, tools, components, promptHash: hashFromServer, systemPromptHash } = await (await request(opts, "/api/health")).json();
  if (!mode || !model) throw new Error("Missing agent mode or model in /api/health");
  const health = { mode, model, toolCount, tools, components, promptHash: hashFromServer ?? systemPromptHash };
  const gitSha = localVersion();
  const runId = new Date().toISOString().replace(/[:.]/g, "-") + "-" + gitSha;
  const runDir = join(opts.runsDir, runId);
  const cases = [];
  if (mode !== "live") console.error("[eval] " + mode + " runs exercise the transport only. No live model score.");
  if (!opts["no-save"]) mkdirSync(join(runDir, "screenshots"), { recursive: true });
  for (const spec of specs) {
    let sessionId;
    const result = await evaluateCase(spec, health, async (content, context) => {
      if (!sessionId) {
        const session = await (await request(opts, "/api/sessions", { title: "Eval · " + spec.id })).json();
        sessionId = session.id ?? session.session?.id;
        if (!sessionId) throw new Error("Session creation returned no ID");
      }
      return readTurn(await request(opts, `/api/sessions/${encodeURIComponent(sessionId)}/messages`, { content, context }));
    });
    result.sessionId = sessionId;
    cases.push(result);
    console.error(`[eval ${cases.length}/${specs.length}] ${spec.id} ${result.passed ? "PASS" : "FAIL"}`);
  }

  const report = {
    schemaVersion: 3, runId, suite, suiteHash: hash, gitSha, generatedAt: new Date().toISOString(),
    baseUrl, health, summary: summarize(cases), cases,
  };
  const md = markdown(report);
  const json = JSON.stringify(report, null, 2) + "\n";
  if (!opts["no-save"]) {
    save(join(runDir, "run.json"), json);
    save(join(runDir, "report.md"), md);
    console.error("[eval] " + runDir);
  }
  if (opts.out) save(opts.out, json);
  if (opts.md) save(opts.md, md);
  process.stdout.write(md);
  if (opts.gate && (mode !== "live" || cases.some((c) => !c.passed))) process.exitCode = 1;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => {
    console.error("[eval] " + err.message + (err.cause?.message ? " · " + err.cause.message : ""));
    process.exitCode = 1;
  });
}
