// Live loopback SSE, actual agent/session store and a separate cold load.
// The local upstream replays a fixed answer in Unicode scalar increments.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { fixtures, photographic } from "../../shared/testing/scenarios.mjs";

const args = parseArgs({ options: { root: { type: "string" }, out: { type: "string" } } }).values;
if (!args.out || existsSync(args.out)) throw Error("Use --out <new directory>");
const root = resolve(args.root ?? ".");
const load = (path) => import(pathToFileURL(join(root, path)).href);
const { createAgentServer } = await load("examples/chat-agent/server.mjs");
const { createSandboxHost } = await load("packages/sandbox-runtime/dist-ts/index.js");
const { VirtualNodeStore, parseUIProgramPayload } = await load("packages/protocol/dist-ts/index.js");
const room = photographic.find((f) => f.id === "lake").componentResults.a;
const cases = [
  { id: "purchase", source: '## 周末住湖边\n\n<ProductCard id="room" />\n\n两晚共 ¥2,560。', expect: "湖景家庭房" },
  { id: "calculator", source: fixtures.find((f) => f.id === "tool").mdx, expect: "周末练习室" },
  { id: "math", source: fixtures.find((f) => f.id === "math").mdx, expect: "加权平均" },
  { id: "ledger", source: fixtures.find((f) => f.id === "ledger").mdx, expect: "十一月开支" },
  { id: "repair", source: '保留这一段。\n\n<UnknownTile title="oops" />', expect: "保留这一段。" },
  { id: "cut-math", source: "先把单位统一。\n\n$$\\frac{distance}{", expect: "先把单位统一。" },
  { id: "cut-table", source: "先核对账单。\n\n| 项目 | 总价 |\n|---", expect: "先核对账单。" },
  { id: "cut-tag", source: "前面这段仍有用。\n\n<MessageBreak />\n\n<Row", expect: "前面这段仍有用。" },
  {
    id: "stop",
    source: '住这里可以。\n\n<ProductCard id="room" />\n\n早餐已包含。',
    expect: "湖景家庭房",
    abort: true,
  },
  { id: "stop-early", source: '保留第一句话。\n\n<ProductCard id="', expect: "保留第一句话。", abort: true },
];
const dir = resolve(args.out);
mkdirSync(dir, { recursive: true });
const sessionsDir = mkdtempSync(join(tmpdir(), "iui-replay-"));
const listen = async (s) => {
  await new Promise((resolve) => s.listen(0, "127.0.0.1", resolve));
  return "http://127.0.0.1:" + s.address().port;
};
const stop = async (s) => {
  s.closeAllConnections?.();
  await new Promise((resolve) => s.close(resolve));
};
let job;
const upstream = createServer(async (req, res) => {
  const current = job;
  for await (const _ of req) {
    /* consume request, never store model context */
  }
  current.requests++;
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
  for (const content of current.source) {
    if (res.destroyed) return;
    res.write("data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n");
  }
  if (current.abort) await wait(350);
  if (!res.destroyed) res.end("data: [DONE]\n\n");
});
const origin = await listen(upstream);
const make = async () => {
  const app = createAgentServer({
    sessionsDir,
    skipDotEnv: true,
    throttleMs: 0,
    env: {
      LLM_API_KEY: "offline-test",
      LLM_BASE_URL: origin + "/v1",
      LLM_MODEL: "loopback",
      FLYAI_ENABLED: "0",
    },
  });
  await app.ready;
  return { app, base: await listen(app.server) };
};
const userId = "craft-run";
const headers = { "content-type": "application/json", "x-user-id": userId };
const readSSE = async (response, n, interrupt, abort) => {
  assert.equal(response.status, 200);
  const events = [];
  let received = 0;
  const decoder = new TextDecoder();
  let partial = "";
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) return events;
    const lines = (partial + decoder.decode(value, { stream: true })).split("\n");
    partial = lines.pop();
    for (const line of lines)
      if (line.startsWith("data: ")) {
        const event = JSON.parse(line.slice(6));
        events.push(event);
        if (event.type === "text_delta") received += Array.from(event.delta).length;
      }
    if (interrupt && received >= n) {
      abort.abort();
      await reader.cancel().catch(() => {});
      return events;
    }
  }
};
const loadMessage = async (base, id) => {
  const { session } = await (await fetch(base + "/api/sessions/" + id, { headers })).json();
  return session.messages.find((m) => m.role === "assistant");
};
let agent;
try {
  agent = await make();
  const records = [];
  for (const c of cases) {
    job = { ...c, requests: 0 };
    const { session } = await (
      await fetch(agent.base + "/api/sessions", { method: "POST", headers, body: JSON.stringify({ title: c.id }) })
    ).json();
    agent.app.sessionStore.putArtifacts(
      session.id,
      { room, unrelated: { status: "resolved", state: { title: "not-in-scope" } } },
      { userId, toolCallId: "seed", toolName: "inventory" },
    );
    const abort = new AbortController();
    const response = await fetch(agent.base + "/api/sessions/" + session.id + "/messages", {
      method: "POST",
      headers,
      signal: abort.signal,
      body: JSON.stringify({ content: c.id }),
    });
    const events = await readSSE(response, Array.from(c.source).length, c.abort, abort);
    if (c.abort) {
      for (let i = 0; i < 50 && !(await loadMessage(agent.base, session.id)); i++) await wait(30);
    }
    const ui = events.filter((e) => e.type === "ui_program");
    const done = events.find((e) => e.type === "done");
    records.push({
      id: c.id,
      session: session.id,
      requests: job.requests,
      deltas: events.filter((e) => e.type === "text_delta").length,
      programs: ui.length,
      complete: !!done,
      repair: done?.uiValidation?.repair,
      error: events.find((e) => e.type === "error")?.message,
      ordered: ui.every((item, i) => i === 0 || ui[i - 1].uiProgram.generation < item.uiProgram.generation),
    });
  }
  await stop(agent.app.server);
  agent = await make();
  for (const item of records) {
    const c = cases.find((c) => c.id === item.id);
    const message = await loadMessage(agent.base, item.session);
    delete item.session;
    const p = message?.uiProgram;
    let text = message?.content ?? "";
    if (p) {
      parseUIProgramPayload(p);
      const host = createSandboxHost();
      const mounted = host.mount(p.programId, p.code, p.definitions, p.componentResults);
      item.mountError = mounted.error?.code;
      const store = new VirtualNodeStore();
      store.apply(mounted.ops, p.generation);
      text = store.exportMarkdown();
      item.entityIds = Object.keys(p.componentResults ?? {});
      host.unmount(p.programId);
    }
    item.presentation = text;
    item.sourceResidue =
      /(<\/?(?:UnknownTile|Row|ProductCard|MessageBreak|Text)\b|\|---$|\$\$\\frac\{distance|\bexport const )/u.test(
        text,
      );
    item.pass =
      !!message &&
      item.ordered &&
      !item.error &&
      !item.mountError &&
      !item.sourceResidue &&
      (c.abort ? !item.complete && item.requests === 1 : item.complete) &&
      (!["purchase", "calculator", "math", "ledger", "stop"].includes(c.id) || !!p) &&
      text.includes(c.expect) &&
      !item.entityIds?.includes("unrelated");
  }
  const hash = (x) => createHash("sha256").update(x).digest("hex");
  const report = {
    mode: "loopback",
    cases: records,
    passed: records.filter((r) => r.pass).length,
    workload: hash(JSON.stringify(cases)),
    server: hash(readFileSync(join(root, "examples/chat-agent/server.mjs"))),
  };
  writeFileSync(join(dir, "conversation.json"), JSON.stringify(report, null, 2) + "\n");
  console.table(records.map(({ presentation, ...rest }) => rest));
  console.log("Cold replay", report.passed + "/" + records.length);
  if (report.passed !== records.length) process.exitCode = 1;
} finally {
  if (agent?.app.server.listening) await stop(agent.app.server);
  await stop(upstream);
  rmSync(sessionsDir, { recursive: true, force: true });
}
