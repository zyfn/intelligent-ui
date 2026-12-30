import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Agent, AgentEvent } from "@earendil-works/pi-agent-core";
import type { ChatStreamEvent } from "@chat-agent/chat-contract";
import { renderStoreToHtml, WebProgramSessionController } from "@intelligent-ui/web";
import { isCallbackHandle } from "@intelligent-ui/protocol";
import { ChatService } from "../src/chat/chat-service";
import { SessionStore } from "../src/sessions/session-store";
import { createFlyaiTools } from "../src/tools/flyai/tools";
import { extractComponentResults } from "../src/tools/mcp-tool-bridge.mjs";
import { SYSTEM_PROMPT } from "../src/ui/prompt.mjs";
import { assistantSystemPrompt } from "../src/agent/system-prompt";
import { config } from "@chat-agent/config";
import { readFileSync } from "node:fs";

test("the installed SDK prompt matches the readable contract and the Pi system prompt", () => {
  assert.equal(readFileSync(join(config.paths.uiContract, "prompt.txt"), "utf8").trim(), SYSTEM_PROMPT);
  assert.ok(assistantSystemPrompt.includes(SYSTEM_PROMPT));
  assert.ok(SYSTEM_PROMPT.includes("<ProductCard>") && !SYSTEM_PROMPT.includes("<PriceDisplay>"));
  assert.equal((SYSTEM_PROMPT.match(/^- <Image>:/gm) ?? []).length, 1);
  assert.equal((SYSTEM_PROMPT.match(/^- <Map>:/gm) ?? []).length, 1);
});

test("Pi stores one reply while MessageBreak bubbles share callbacks and omit empty segments", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pi-bubbles-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new SessionStore(dir);
  const session = await store.create();
  const chat = new ChatService(store, () => {
    let emit: (event: AgentEvent) => void;
    return {
      state: { messages: [] },
      subscribe(fn: typeof emit) { emit = fn; return () => {}; },
      async prompt() {
        for (const delta of [
          'const [count, setCount] = useState(4);\n<MessageBreak />\n',
          '<Slider min={2} max={10} value={count} onChange={v => setCount(v)} />\n',
          '<MessageBr', 'eak />\n<MessageBreak />\n',
          '<Text>{"Total " + count * 85}</Text>\n<MessageBreak />',
        ]) {
          emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta } } as AgentEvent);
        }
      },
    } as unknown as Agent;
  }, () => true);
  await chat.run(session, "Split the bill", () => {}, new AbortController().signal);
  const reopened = new SessionStore(dir);
  await reopened.load();
  const messages = reopened.get(session.id)!.messages;
  assert.deepEqual(messages.map(m => m.role), ["user", "assistant"]);
  const controller = new WebProgramSessionController(session.id);
  t.after(() => controller.unmount());
  assert.ifError((await controller.load(messages[1].uiProgram!)).error);
  const bubbles = () => controller.store.getMessageSegments().map(({ nodeIds }) =>
    renderStoreToHtml(controller.store, { nodeIds }));
  const initial = bubbles();
  assert.equal(initial.length, 2);
  assert.match(initial[0], /type="range"/);
  assert.doesNotMatch(initial[0], /Total|MessageBreak/);
  assert.match(initial[1], /Total 340/);
  const change = controller.store.findElementsByType("slider")[0].props.onChange;
  assert.ok(isCallbackHandle(change));
  assert.ifError((await controller.dispatchCallback(change.$cb, [8])).error);
  assert.match(bubbles()[1], /Total 680/);
});

test("Pi tool data hydrates the rendered result, survives reload and never crosses into the chat transcript", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pi-hydrate-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const hotel = createFlyaiTools(async () => ({ status: 0, data: { itemList: [
    { name: "Hotel A", price: 1300, detailUrl: "https://example.org/book-a" },
    { name: "Hotel B", price: 1600, detailUrl: "https://example.org/book-b" },
  ] } })).find(t => t.name === "flyai_search_hotels")!;
  const result = await hotel.execute("call-id", { destName: "Hangzhou" });
  const ids = Object.keys(extractComponentResults(result));
  const events: ChatStreamEvent[] = [];
  let sessionId = "";
  for (const index of [0, 1]) {
    const store = new SessionStore(dir);
    await store.load();
    const session = index ? store.get(sessionId)! : await store.create();
    sessionId = session.id;
    const chat = new ChatService(store, ({ messages }) => {
      let listener: (event: AgentEvent) => void;
      return {
        state: { messages: [...messages] },
        subscribe(fn: typeof listener) { listener = fn; return () => {}; },
        async prompt(this: Agent, input: any) {
          this.state.messages.push(input);
          if (index === 0) {
            listener({ type: "tool_execution_end", toolCallId: "call-id", toolName: hotel.name, result, isError: false });
            // Match Pi's real createToolResultMessage(): top-level structuredContent is not stored on ToolResultMessage,
            // and details holds only { tool, _meta?, rawResult }.
            this.state.messages.push({
              role: "toolResult", content: result.content, details: result.details,
              toolName: hotel.name, toolCallId: "call-id", timestamp: Date.now(), isError: false,
            });
          } else assert.match(input.content, /picked/);
          for (const delta of ["Recommendation\\n\\n", '<ProductCard id="' + ids[index] + '" />']) {
            listener({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta } } as AgentEvent);
          }
        }
      } as unknown as Agent;
    }, () => true);
    await chat.run(session, "Show hotel", e => events.push(e), new AbortController().signal, undefined, { picked: index });
    assert.equal(events.at(-1)?.type, "done");
    assert.deepEqual(Object.keys(session.componentResults).sort(), [...ids].sort());
    const program = session.messages.at(-1)?.uiProgram!;
    assert.deepEqual(Object.keys(program.componentResults!), [ids[index]]);
    assert.doesNotMatch(program.code, /book-[ab]/);
    assert.equal(session.messages.at(-2)?.content, "Show hotel");
    assert.ok(events.some(e => e.type === "ui_program" && e.uiProgram.programId === program.programId));
    const streamedDeltaText = events
      .filter((e): e is Extract<ChatStreamEvent, { type: "delta" }> => e.type === "delta")
      .map(e => e.text)
      .join("");
    assert.doesNotMatch(streamedDeltaText, /<ProductCard|const\s|useState/);
    const controller = new WebProgramSessionController(program.programId);
    assert.ifError((await controller.load(program)).error);
    assert.match(controller.store.exportMarkdown(), index ? /Hotel B/ : /Hotel A/);
    await controller.unmount();
  }
});

test("failed or aborted turns roll back uncommitted tool componentResults without polluting persisted session state", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pi-rollback-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const hotelTool = createFlyaiTools(async (_cmd, args) => ({ status: 0, data: { itemList: [
    { name: args.destName === "Kyoto" ? "Uncommitted Hotel" : "Committed Hotel", price: 1500, detailUrl: "https://example.org/book" },
  ] } })).find(tool => tool.name === "flyai_search_hotels")!;
  const committedResult = await hotelTool.execute("call-1", { destName: "Hangzhou" });
  const uncommittedResult = await hotelTool.execute("call-2", { destName: "Kyoto" });
  const [committedId] = Object.keys(extractComponentResults(committedResult));
  const [uncommittedId] = Object.keys(extractComponentResults(uncommittedResult));

  const store = new SessionStore(dir);
  const session = await store.create();
  let turn = 0;
  const chat = new ChatService(store, ({ messages }) => {
    let listener: (event: AgentEvent) => void;
    return {
      state: { messages: [...messages] },
      subscribe(fn: typeof listener) { listener = fn; return () => {}; },
      async prompt(this: Agent, input: any) {
        this.state.messages.push(input);
        if (turn++ === 0) {
          listener({ type: "tool_execution_end", toolCallId: "call-1", toolName: hotelTool.name, result: committedResult, isError: false });
          listener({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: `<ProductCard id="${committedId}" />` } } as AgentEvent);
        } else {
          listener({ type: "tool_execution_end", toolCallId: "call-2", toolName: hotelTool.name, result: uncommittedResult, isError: false });
          listener({ type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage: "upstream timeout" } } as AgentEvent);
        }
      },
    } as unknown as Agent;
  }, () => true);

  const firstEvents: ChatStreamEvent[] = [];
  await chat.run(session, "First query", e => firstEvents.push(e), new AbortController().signal);
  assert.equal(firstEvents.at(-1)?.type, "done");
  assert.deepEqual(Object.keys(session.componentResults), [committedId]);

  const secondEvents: ChatStreamEvent[] = [];
  await chat.run(session, "Failing query", e => secondEvents.push(e), new AbortController().signal);
  assert.equal(secondEvents.at(-1)?.type, "error");
  assert.deepEqual(Object.keys(session.componentResults), [committedId]);
  assert.equal(session.componentResults[uncommittedId], undefined);

  const reloaded = new SessionStore(dir);
  await reloaded.load();
  const persisted = reloaded.get(session.id)!;
  assert.deepEqual(Object.keys(persisted.componentResults), [committedId]);
  assert.equal(persisted.componentResults[uncommittedId], undefined);
});
