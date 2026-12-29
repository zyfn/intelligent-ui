import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createAgentServer } from "../../examples/chat-agent/server.mjs";
import { readTurn } from "../eval-natural.mjs";
import { builtInCases } from "./cases.mjs";
import { REFERENCES } from "./references.mjs";

test("SSE preview frames never replace a missing final, UTF-8 and incomplete lines survive chunk boundaries", async () => {
  const prefix = 'data: {"type":"ui_program"}\r\n\r\ndata: {"type":"text_delta","delta":"雪"}\n\n';
  const incomplete = await readTurn(new Response(prefix));
  assert.equal(incomplete.frameCount, 1);
  assert.equal(incomplete.done, undefined);
  const bytes = Buffer.from(prefix + 'data:{"type":"done","content":"雪"}');
  const stream = new ReadableStream({
    start(controller) {
      for (const b of bytes) controller.enqueue(Uint8Array.of(b));
      controller.close();
    },
  });
  const complete = await readTurn(new Response(stream));
  assert.equal(complete.done.content, "雪");
  assert.equal(complete.streamedMdx, "雪");
  assert.ok((await readTurn(new Response(prefix + "data: {"))).error);
});

async function listen(t, server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return "http://127.0.0.1:" + server.address().port;
}

test("CLI → IUIChat → local upstream records repair, fallback and action state without leaking the rubric", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "iui-eval-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const seen = [];
  const upstream = createServer(async (req, res) => {
    const chunks = [];
    for await (const part of req) chunks.push(part);
    const { messages, tool_choice } = JSON.parse(Buffer.concat(chunks));
    const user = messages.find((m) => m.role === "user").content;
    const latest = messages.at(-1).content;
    seen.push(latest);
    let content = "<NotAComponent />";
    if (user.includes("甲店一到三月") && tool_choice === "none") content = REFERENCES["04-data-compare"].good;
    if (user.includes("滑雪装备")) {
      const ref = REFERENCES["07-checklist-loopback"];
      content = messages.length > 2 ? ref.next : ref.good;
    }
    if (user.includes("复利")) content = REFERENCES["09-prose-compound"].good;
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end("data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\ndata: [DONE]\n\n");
  });
  const url = await listen(t, upstream);
  const agent = createAgentServer({
    sessionsDir: dir, skipDotEnv: true, throttleMs: 0,
    env: { LLM_BASE_URL: url, LLM_API_KEY: "local-fixture", LLM_MODEL: "test-local", FLYAI_API_KEY: "" },
  });
  await agent.ready;
  t.after(() => agent.close());
  const base = await listen(t, agent.server);
  const script = fileURLToPath(new URL("../eval-natural.mjs", import.meta.url));
  const output = join(dir, "run.json");
  const args = [script, "--suite", "full", "--base-url", base, "--no-save", "--out", output, "--gate"];
  const run = (...ids) => promisify(execFile)(process.execPath, [...args, ...ids.flatMap((id) => ["--case", id])]);
  await assert.rejects(run("04-data-compare", "07-checklist-loopback", "08-prose-moon", "09-prose-compound"), { code: 1 });
  const report = JSON.parse(await readFile(output, "utf8"));
  assert.match(report.health.promptHash, /^[a-f0-9]{64}$/);
  assert.equal(report.summary.passCount, 3);
  assert.equal(report.summary.loopbackPassed, true);
  assert.equal(new Set(report.cases.map((c) => c.sessionId)).size, 4);
  const [repaired, loop, fallback, plain] = report.cases;
  assert.equal(repaired.repair, "repaired");
  assert.equal(repaired.streamedMdx, "<NotAComponent />");
  assert.ok(repaired.frameCount > 0);
  assert.ok(repaired.diagnosticCodes.includes("UNKNOWN_PRIMITIVE"));
  assert.equal(loop.followUp.passed, true);
  assert.equal(fallback.mode, "fallback");
  assert.equal(fallback.pureProseRestrained, false);
  assert.equal(plain.mode, "prose");
  assert.equal(plain.compiled, false);
  const action = seen.find((text) => text.includes("current interactive UI state"));
  assert.match(action, /滑雪镜.*手套.*护腕/);
  assert.doesNotMatch(action, /头盔|雪袜|uncheckedHint/);
  for (const spec of builtInCases("full")) assert.ok(!seen.join("\n").includes(spec.check));
  await run("09-prose-compound");
});
