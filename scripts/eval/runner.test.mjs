import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { createUISession } from "@intelligent-ui/compiler";
import { formatClientContext } from "../../examples/chat-agent/apps/server/src/openui/prompt.mjs";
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

test("CLI consumes Pi native SSE, keeps the rubric local and forwards action state", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "iui-eval-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const seen = [];
  const base = await listen(t, createServer(async (req, res) => {
    const json = data => res.end(JSON.stringify(data));
    if (req.url === "/api/health") return json({ mode: "live", model: "fixture", systemPromptHash: "a".repeat(64) });
    if (req.url === "/api/sessions") return json({ id: randomUUID() });
    const chunks = [];
    for await (const part of req) chunks.push(part);
    const { content, context } = JSON.parse(Buffer.concat(chunks));
    seen.push(formatClientContext(content, context));
    const ref = REFERENCES["07-checklist-loopback"];
    const reply = context ? ref.next : content.includes("滑雪装备") ? ref.good
      : content.includes("甲店") ? REFERENCES["04-data-compare"].good : REFERENCES["09-prose-compound"].good;
    const ui = createUISession({ programId: randomUUID(), onlyWhenRichUI: true });
    ui.push(reply);
    const uiProgram = ui.finish();
    res.writeHead(200, { "content-type": "text/event-stream" });
    const emit = event => res.write("data: " + JSON.stringify(event) + "\n\n");
    emit({ type: "delta", text: reply });
    if (uiProgram) emit({ type: "ui_program", uiProgram });
    emit({ type: "done", session: { messages: [{ role: "assistant", content: reply, uiProgram }] } });
    res.end();
  }));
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
  const [table, loop, moon, plain] = report.cases;
  assert.equal(table.streamedMdx, undefined);
  assert.ok(table.frameCount > 0 && table.compiled);
  assert.equal(loop.followUp.passed, true);
  assert.equal(moon.passed, false);
  assert.equal(plain.mode, "prose");
  assert.equal(plain.compiled, false);
  const action = seen.find((text) => text.includes("current interactive UI state"));
  assert.match(action, /滑雪镜.*手套.*护腕/);
  assert.doesNotMatch(action, /头盔|雪袜|uncheckedHint/);
  for (const spec of builtInCases("full")) assert.ok(!seen.join("\n").includes(spec.check));
  await run("09-prose-compound");
});
