import assert from "node:assert/strict";
import test from "node:test";
import { Agent } from "@earendil-works/pi-agent-core";
import { createAssistantMessageEventStream, type AssistantMessage, type ToolResultMessage } from "@earendil-works/pi-ai";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { createFlyaiTools } from "../src/tools/flyai/tools";
import { createWebTools } from "../src/tools/web/tools";
import { extractComponentResults } from "../src/tools/mcp-tool-bridge.mjs";

test("Pi dispatches a named model tool call through the client and result adapter before the next model turn", { timeout: 5000 }, async () => {
  const calls: unknown[] = [];
  const raw = { status: 0, data: { itemList: [{ name: "测试酒店", mainPic: "https://images.example.test/h.jpg" }] } };
  const tools = createFlyaiTools(async (command, args, signal) => {
    calls.push({ command, args });
    assert.ok(signal);
    return raw;
  });
  const model = builtinModels().getModel("deepseek", "deepseek-flash")!;
  let requests = 0;
  let received: ToolResultMessage | undefined;
  let executedResult: unknown;
  const agent = new Agent({
    initialState: { systemPrompt: "Controlled tool dispatch test", model, tools },
    streamFn: (_model, context) => {
      const first = requests++ === 0;
      if (!first) received = context.messages.find(message => message.role === "toolResult");
      const reason = first ? "toolUse" : "stop";
      const message: AssistantMessage = {
        role: "assistant", api: model.api, provider: model.provider, model: model.id, stopReason: reason, timestamp: Date.now(),
        content: first ? [{ type: "toolCall", id: "hotel-call", name: "flyai_search_hotels", arguments: { destName: "杭州" } }]
          : [{ type: "text", text: "已取得测试结果" }],
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      };
      const stream = createAssistantMessageEventStream();
      queueMicrotask(() => {
        stream.push({ type: "start", partial: message });
        stream.push({ type: "done", reason, message });
        stream.end();
      });
      return stream;
    },
  });
  agent.subscribe(event => {
    if (event.type === "tool_execution_end") executedResult = event.result;
  });
  await agent.prompt("受控测试：查询酒店");
  assert.equal(requests, 2);
  assert.deepEqual(calls, [{ command: "search_hotels", args: { destName: "杭州" } }]);
  assert.ok(received);
  assert.equal(received.toolCallId, "hotel-call");
  assert.equal(received.isError, false);
  const content = received.content[0];
  assert.equal(content.type, "text");
  if (content.type === "text") {
    const item = JSON.parse(content.text).items[0];
    assert.ok(item.id && item.hasImage);
    assert.ok(!content.text.includes(raw.data.itemList[0].mainPic));
    const envelope = extractComponentResults(executedResult)[item.id];
    assert.equal(envelope.status, "resolved");
    if (envelope.status === "resolved") {
      assert.equal(envelope.state.imageUrl, raw.data.itemList[0].mainPic);
    }
  }
  assert.equal(Object.hasOwn(received.details as object, "structuredContent"), false);
  assert.deepEqual((received.details as { rawResult: unknown }).rawResult, raw);
});

test("web fetch owns its response adapter and keeps the original response outside model content", async () => {
  const raw = { title: "测试页面", content: "x".repeat(30_001) };
  const tools = createWebTools(async () => raw);
  const result = await tools.find(tool => tool.name === "web_fetch")!.execute("fetch", { url: "https://pages.example.test/guide" });
  const block = result.content[0];
  assert.equal(block.type, "text");
  if (block.type === "text") {
    const model = JSON.parse(block.text);
    assert.equal(model.url, "https://pages.example.test/guide");
    assert.equal(model.content.length, 30_000);
    assert.equal(model.truncated, true);
  }
  assert.equal((result.structuredContent as any).url, "https://pages.example.test/guide");
  assert.equal((result.structuredContent as any).originalLength, 30_001);
  assert.equal(Object.hasOwn(result.details, "structuredContent"), false);
  assert.deepEqual((result.details as { rawResult: unknown }).rawResult, raw);
});
