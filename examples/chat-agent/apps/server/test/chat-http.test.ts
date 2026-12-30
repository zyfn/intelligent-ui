import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Agent, AgentEvent } from "@earendil-works/pi-agent-core";
import type { ChatSession } from "@chat-agent/chat-contract";
import { ChatService } from "../src/chat/chat-service";
import { SessionStore } from "../src/sessions/session-store";
import { createChatRoutes } from "../src/http/chat-routes";

/** Controlled Pi boundary: these tests exercise HTTP, cancellation and durable session behavior, without model calls. */
async function fixture(t: { after: (fn: () => Promise<void>) => void }, paused = false) {
  const directory = await mkdtemp(join(tmpdir(), "iui-chat-http-"));
  const sessions = new SessionStore(directory);
  await sessions.load();
  let started!: () => void;
  const promptStarted = new Promise<void>(resolve => { started = resolve; });
  const chat = new ChatService(sessions, () => {
    const listeners = new Set<(event: AgentEvent) => void>();
    const emit = (event: unknown) => listeners.forEach(listener => listener(event as AgentEvent));
    let cancel!: (reason: Error) => void;
    const messages: unknown[] = [];
    return {
      state: { messages },
      subscribe(listener: (event: AgentEvent) => void) { listeners.add(listener); return () => listeners.delete(listener); },
      async prompt(input: unknown) {
        messages.push(input);
        started();
        if (paused) await new Promise<void>((_resolve, reject) => { cancel = reject; });
        for (const delta of ["正在查询", "实际结果"]) {
          emit({ type: "message_start", message: { role: "assistant" } });
          emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta } });
        }
        messages.push({ role: "assistant", content: [{ type: "text", text: "实际结果" }] });
      },
      abort() { cancel(new Error("生成已停止。")); },
    } as unknown as Agent;
  }, () => true);
  const server = createServer(createChatRoutes({ sessions, chat, models: { defaultModelId: "deepseek-flash", models: [
    { id: "deepseek-flash", name: "DeepSeek", configured: true },
    { id: "gpt-6.1-sol", name: "gpt-6.1-sol", configured: true },
    { id: "gpt-6.1-terra", name: "gpt-6.1-terra", configured: false },
  ] }, health: {
    ok: true, model: "test", contractRevision: "test", systemPromptHash: "test", tools: [],
  } }));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  const create = async () => (await (await fetch(`${base}/api/sessions`, { method: "POST" })).json()) as ChatSession;
  const post = (path: string, body: unknown) => fetch(base + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return { sessions, directory, base, create, post, promptStarted };
}

function events(source: string): any[] {
  return source.split("\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
}

test("native SSE and AG-UI preserve the same message content and session history", async t => {
  const f = await fixture(t);
  const native = await f.create();
  const stream = await f.post(`/api/sessions/${native.id}/messages`, { content: "杭州西湖" });
  assert.match(stream.headers.get("content-type")!, /text\/event-stream/);
  const nativeEvents = events(await stream.text());
  assert.deepEqual(nativeEvents.map(event => event.type), ["start", "delta", "delta", "done"]);
  assert.equal(nativeEvents.filter(event => event.type === "delta").map(event => event.text).join(""), "正在查询\n\n实际结果");

  const web = await f.create();
  const webEvents = events(await (await f.post("/api/chat", { threadId: web.id, messages: [
    { role: "user", content: "旧输入" }, { role: "assistant", content: "旧回复" }, { role: "user", content: "杭州西湖" },
  ] })).text());
  assert.deepEqual(webEvents.map(event => event.type), ["RUN_STARTED", "TEXT_MESSAGE_START", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_END", "RUN_FINISHED"]);
  assert.equal(webEvents.filter(event => event.type === "TEXT_MESSAGE_CONTENT").map(event => event.delta).join(""), "正在查询\n\n实际结果");
  for (const id of [native.id, web.id]) {
    const loaded = await (await fetch(`${f.base}/api/sessions/${id}`)).json() as ChatSession & { agentMessages?: unknown };
    assert.equal(loaded.busy, false);
    assert.deepEqual(loaded.messages.map((message: any) => [message.role, message.content]), [["user", "杭州西湖"], ["assistant", "正在查询\n\n实际结果"]]);
    assert.equal(loaded.agentMessages, undefined);
    const saved = JSON.parse(await readFile(join(f.directory, `${id}.json`), "utf8"));
    assert.equal(saved.agentMessages[0].content, "杭州西湖");
    assert.equal(saved.agent, undefined);
  }
  const reloaded = new SessionStore(f.directory);
  await reloaded.load();
  assert.equal(reloaded.get(native.id)?.messages[1].content, "正在查询\n\n实际结果");
});

test("invalid input returns JSON before opening either event stream", async t => {
  const f = await fixture(t);
  const session = await f.create();
  for (const [path, body] of [
    [`/api/sessions/${session.id}/messages`, { content: "  " }],
    ["/api/chat", { threadId: session.id, messages: [] }],
  ] as const) {
    const response = await f.post(path, body);
    assert.equal(response.status, 400);
    assert.match(response.headers.get("content-type")!, /application\/json/);
    assert.deepEqual(await response.json(), { error: "请输入有效的消息。" });
  }
  assert.equal(f.sessions.get(session.id)?.busy, false);

  const malformed = await fetch(`${f.base}/api/sessions/${session.id}/messages`, {
    method: "POST", headers: { "content-type": "application/json" }, body: "{not-json",
  });
  assert.equal(malformed.status, 400);

  const oversized = await fetch(`${f.base}/api/sessions/${session.id}/messages`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: "x".repeat(105_000) }),
  });
  assert.equal(oversized.status, 413);
});

test("disconnect aborts Pi, keeps the submitted user input and releases the session", async t => {
  const f = await fixture(t, true);
  const session = await f.create();
  const response = await f.post(`/api/sessions/${session.id}/messages`, { content: "保留这条问题" });
  await f.promptStarted;
  const runtime = f.sessions.get(session.id)!;
  assert.equal(runtime.busy, true);
  const concurrent = await f.post(`/api/sessions/${session.id}/messages`, { content: "不能并发" });
  assert.equal(concurrent.status, 409);
  await concurrent.json();
  await response.body!.cancel();
  const settled = runtime.settled!;
  await Promise.race([settled, new Promise<never>((_resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Session did not settle after disconnect")), 5000);
    timer.unref();
  })]);
  assert.equal(runtime.busy, false);
  assert.deepEqual(runtime.messages.map(message => [message.role, message.content]), [["user", "保留这条问题"]]);
  const saved = JSON.parse(await readFile(join(f.directory, `${session.id}.json`), "utf8"));
  assert.equal(saved.agentMessages.at(-1).content, "保留这条问题");
});

test("model selection is validated, persisted, and preserves transcript across Agent recreation", async t => {
  const f = await fixture(t);
  const created = await f.create();
  const session = f.sessions.get(created.id)!;
  const transcript = [{ role: "user" as const, content: "previous question", timestamp: 1 }];
  session.agent = { state: { messages: transcript } } as unknown as Agent;
  const patch = (modelId: string) => fetch(`${f.base}/api/sessions/${session.id}`, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ modelId }),
  });
  assert.equal((await patch("arbitrary-id")).status, 400);
  assert.equal((await patch("gpt-6.1-terra")).status, 503);
  session.busy = true;
  assert.equal((await patch("gpt-6.1-sol")).status, 409);
  session.busy = false;
  const response = await patch("gpt-6.1-sol");
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as ChatSession).modelId, "gpt-6.1-sol");
  assert.equal(session.agent, undefined);
  assert.deepEqual(session.agentMessages, transcript);
  const restored = new SessionStore(f.directory);
  await restored.load();
  assert.equal(restored.get(session.id)?.modelId, "gpt-6.1-sol");
  assert.deepEqual(restored.get(session.id)?.agentMessages, transcript);
  assert.equal((await patch("deepseek-flash")).status, 200);
});

test("GET and PATCH rename return immediately without blocking on an active streaming turn", async t => {
  const f = await fixture(t, true);
  const session = await f.create();
  const streamResponse = await f.post(`/api/sessions/${session.id}/messages`, { content: "流式阻塞检查" });
  await f.promptStarted;

  const getRes = await fetch(`${f.base}/api/sessions/${session.id}`);
  assert.equal(getRes.status, 200);
  const snapshot = await getRes.json() as ChatSession;
  assert.equal(snapshot.busy, true);

  const renameRes = await fetch(`${f.base}/api/sessions/${session.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "活跃中重命名" }),
  });
  assert.equal(renameRes.status, 200);
  assert.equal(((await renameRes.json()) as ChatSession).title, "活跃中重命名");

  await streamResponse.body!.cancel();
  await f.sessions.get(session.id)!.settled;
});
