import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { agentSkills, skillsDirectory } from "../src/agent/skills";
import { createTools } from "../src/tools/registry";
import { assistantSystemPrompt, withTurnContext } from "../src/agent/system-prompt";
import { getCurrentSystemPrompt } from "@earendil-works/pi-ai";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { createAssistantAgentFactory } from "../src/agent/create-agent";
import { loadConfig, workspaceRoot } from "@open-ui-pi/config";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const settings = loadConfig(parseEnv(readFileSync(join(workspaceRoot, ".env.example"), "utf8")));
const tools = createTools(settings, workspaceRoot);
const readSkillResource = tools.find(tool => tool.name === "read")!;

test("Terra wire payload preserves optional tool fields and the turn clock", async () => {
  const { builtinModels } = await import("@earendil-works/pi-ai/providers/all");
  const agent = createAssistantAgentFactory(settings.model, {
    tools, systemPrompt: "Personal agent",
  })({ id: "wire", messages: [] });
  const messages = withTurnContext([...agent.state.messages,
    { role: "user", content: "查明早的单程车", timestamp: Date.parse("2026-12-31T16:01:00Z") }], "");
  let payload: Record<string, any> | undefined;
  await builtinModels().streamSimple(agent.state.model!, { messages: await agent.convertToLlm(messages) }, {
    apiKey: "fixture", maxRetries: 0,
    onPayload: body => { payload = body as Record<string, any>; },
    fetch: async () => { throw new Error("Offline payload test"); },
  }).result();
  assert.match(JSON.stringify(payload), /2027-01-01 00:01/);
  const train = payload?.tools.find((t: { name: string }) => t.name === "flyai_search_domestic_train");
  assert.equal(train.strict, false);
  assert.deepEqual(train.parameters.required, ["origin", "destination"]);
  assert.ok(train.parameters.properties.backDate);
});

test("each turn gets its own Shanghai date without modifying the system prompt or tool history", () => {
  const messages: AgentMessage[] = [
    { role: "system", content: assistantSystemPrompt, timestamp: 0, sections: { extra: "host setting" } },
    { role: "user", content: "今天", timestamp: Date.parse("2026-12-31T15:59:59Z") },
    { role: "toolResult", toolName: "read", toolCallId: "r", content: [], isError: false, timestamp: Date.parse("2026-12-31T16:00:30Z") },
  ];
  const before = structuredClone(messages);
  const first = withTurnContext(messages, "");
  assert.match(getCurrentSystemPrompt(first), /2026-12-31 23:59/);
  assert.match(getCurrentSystemPrompt(first), /host setting/);
  assert.deepEqual(messages, before);
  messages.push({ role: "user", content: "明天", timestamp: Date.parse("2026-12-31T16:01:00Z") });
  const next = getCurrentSystemPrompt(withTurnContext(messages, ""));
  assert.match(next, /2027-01-01 00:01/);
  assert.doesNotMatch(next, /2026-12-31 23:59/);
});

test("preferences accompany only the latest user input and never rewrite saved messages or UI state", () => {
  const messages: AgentMessage[] = [
    { role: "system", content: assistantSystemPrompt, timestamp: 0 },
    { role: "user", content: "上轮", timestamp: 1 },
    { role: "user", content: [{ type: "text", text: "本次坐飞机" }, { type: "text", text: "layout" }], timestamp: 2 },
  ];
  const original = structuredClone(messages);
  const result = withTurnContext(messages, "平时喜欢坐火车");
  assert.doesNotMatch(getCurrentSystemPrompt(result), /平时喜欢坐火车/);
  assert.deepEqual(result[1], original[1]);
  assert.match(JSON.stringify(result[2]), /平时喜欢坐火车.*本次坐飞机.*layout/);
  assert.deepEqual(messages, original);
  assert.deepEqual(withTurnContext(messages, "").slice(1), original.slice(1));
});

test("Pi discovers the project skill and exposes standard read without preloading its body", async () => {
  const skill = agentSkills.find(skill => skill.name === "intelligent-ui");
  assert.ok(skill);
  const agent = createAssistantAgentFactory(settings.model, { tools, systemPrompt: assistantSystemPrompt })({ id: "skill-check", messages: [] });
  assert.ok(agent.state.tools.some(tool => tool.name === "read"));
  assert.deepEqual(agent.state.tools.map(tool => tool.name), ["read", "get_weather", "search_places", "web_search", "web_fetch", "image_search",
    "flyai_search_poi", "flyai_search_hotels", "flyai_search_flight", "flyai_search_domestic_train"]);
  assert.ok(agent.state.systemPrompt.includes(skill.filePath));
  assert.ok(!agent.state.systemPrompt.includes(readFileSync(skill.filePath, "utf8")));
  assert.ok(agent.state.messages.every(message => message.role === "system"));
  for (const path of [skill.filePath, join(skill.baseDir, "references/openui-composition-guide.md"), join(skill.baseDir, "references/openui-lang.md")]) {
    const result = await readSkillResource.execute("read-resource", { path });
    assert.ok(result.content.some(block => block.type === "text" && block.text.length > 100));
  }
});

test("skill read cannot access unrelated files or escape through a symlink", async t => {
  const outside = join(workspaceRoot, "package.json");
  await assert.rejects(readSkillResource.execute("outside", { path: outside }), /只允许读取/);
  const temporary = await mkdtemp(join(skillsDirectory, ".read-test-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const link = join(temporary, "escape.md");
  await symlink(outside, link);
  await assert.rejects(readSkillResource.execute("escape", { path: link }), /只允许读取/);
});
