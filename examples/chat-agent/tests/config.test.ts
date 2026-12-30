import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig, workspaceRoot } from "@chat-agent/config";
import { publicModelCatalog } from "../apps/server/src/agent/model-catalog";
import { createAssistantAgentFactory } from "../apps/server/src/agent/create-agent";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const template = parseEnv(readFileSync(join(workspaceRoot, ".env.example"), "utf8"));
const configured = (overrides: Record<string, string | undefined> = {}) => loadConfig({ ...template, ...overrides }, { ...JSON.parse(readFileSync(join(workspaceRoot, "config/models.json"), "utf8")), defaultModel: "deepseek" });

test("model URL and credentials reach Pi through configuration, while public settings exclude credentials", () => {
  const settings = configured({ LLM_BASE_URL: "https://model.example.test/v1", LLM_API_KEY: "test-model-key",
    WEB_SEARCH_API_KEY: "test-search-key", FLYAI_API_KEY: "test-flyai-key", SERVER_PORT: "8877", WEB_PORT: "5500" });
  const agent = createAssistantAgentFactory(settings.model, { tools: [], systemPrompt: "Configuration test" })({ id: "configuration", messages: [] });
  assert.equal(agent.state.model?.baseUrl, "https://model.example.test/v1");
  assert.equal(settings.server.url, "http://127.0.0.1:8877");
  assert.ok(settings.server.allowedOrigins.includes("http://localhost:5500"));
  assert.deepEqual(Object.keys(settings.public), ["apiBaseUrl"]);
  for (const key of settings.secretValues) assert.ok(!JSON.stringify(settings.public).includes(key));
  assert.equal(settings.model.apiKey, "test-model-key");
  assert.equal(settings.tools.web.apiKey, "test-search-key");
});

test("configuration validates endpoints and ports without including secret URL contents in errors", () => {
  for (const env of [{ SERVER_PORT: "-1" }, { WEB_PORT: "70000" },
    { LLM_BASE_URL: "file:///private" }, { LLM_BASE_URL: "https://name:secret@example.test" }]) {
    assert.throws(() => configured(env), error => error instanceof Error && !error.message.includes("secret"));
  }
  const settings = configured({ SESSIONS_DIRECTORY: "data/alternate", WEB_SEARCH_BASE_URL: "https://search.example.test/tools" });
  assert.equal(settings.paths.sessions, join(workspaceRoot, "data/alternate"));
  assert.equal(new URL("search", settings.tools.web.baseUrl).href, "https://search.example.test/tools/search");
  const other = configured({ OPENAI_BASE_URL: "https://models.example.test/v1", OPENAI_API_KEY: "test-key" });
  assert.equal(other.models.find(model => model.provider === "openai")?.baseUrl, "https://models.example.test/v1");
  assert.throws(() => loadConfig({}), /Missing configuration/);
  assert.equal(other.models.find(model => model.provider === "openai")?.apiKey, "test-key");
});

test("DeepSeek uses the official API and isolates model credentials from web search", () => {
  const settings = configured({ LLM_API_KEY: "private-platform-key", WEB_SEARCH_API_KEY: "private-search-key" });
  const agent = createAssistantAgentFactory(settings.model, { tools: [], systemPrompt: "test" })({ id: "platform", messages: [] });
  assert.equal(agent.state.model?.id, "deepseek-flash");
  assert.equal(agent.state.model?.provider, "deepseek");
  assert.equal(agent.state.model?.api, "openai-completions");
  assert.equal(agent.state.model?.baseUrl, "https://api.deepseek.com/v1/");
  assert.equal(agent.state.model?.reasoning, true);
  const compat = agent.state.model?.compat;
  assert.ok(compat && "thinkingFormat" in compat);
  assert.equal(compat.thinkingFormat, "deepseek");
  assert.equal(settings.model.apiKey, "private-platform-key");
  assert.equal(settings.tools.web.apiKey, "private-search-key");
  const missing = configured({ LLM_API_KEY: "", WEB_SEARCH_API_KEY: "", DEEPSEEK_API_KEY: "old-provider-key" });
  assert.equal(missing.model.apiKey, "");
  assert.equal(missing.tools.web.apiKey, "");
  assert.equal(publicModelCatalog(missing).models.find(model => model.id === "deepseek")?.configured, false);
  assert.ok(!JSON.stringify(publicModelCatalog(settings)).includes("private-platform-key"));
});

test("client choices use native Responses models and never expose provider secrets", () => {
  const config = configured({ OPENAI_API_KEY: "private-openai-key" });
  const catalog = publicModelCatalog(config);
  assert.deepEqual(catalog.models.map(model => model.id), ["deepseek", "gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-astra"]);
  assert.ok(!JSON.stringify(catalog).includes("private-openai-key"));
  const factory = createAssistantAgentFactory(config.model, { models: config.models, tools: [], systemPrompt: "test" });
  for (const modelId of ["gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-astra"]) {
    const agent = factory({ id: "selection", messages: [], modelId });
    assert.equal(agent.state.model?.id, modelId);
    assert.equal(agent.state.model?.api, "openai-responses");
    assert.equal(agent.state.model?.baseUrl, "https://api.openai.com/v1");
    assert.equal(agent.state.thinkingLevel, "medium");
    const selected = config.models.find(model => model.id === modelId)!;
    assert.equal(agent.state.model?.contextWindow, selected.contextWindow);
    assert.equal(agent.state.model?.maxTokens, selected.maxTokens);
  }
});

test("model policy comes from the document, including aliases and generic catalog extensions", () => {
  const document = JSON.parse(readFileSync(join(workspaceRoot, "config/models.json"), "utf8"));
  const extension = structuredClone(document.models.find((model: any) => model.definition));
  extension.id = "experiment";
  extension.model = "unlisted-responses-model";
  extension.name = "Experiment";
  extension.thinkingLevel = "low";
  extension.contextWindow = 64000;
  extension.maxTokens = 4000;
  const config = loadConfig({ ...template, OPENAI_API_KEY: "test-key" }, { defaultModel: "experiment", models: [extension] });
  const catalog = publicModelCatalog(config);
  assert.equal(catalog.defaultModelId, "experiment");
  assert.deepEqual(catalog.models, [{ id: "experiment", name: "Experiment", configured: true }]);
  const agent = createAssistantAgentFactory(config.model, { tools: [], systemPrompt: "test" })({ id: "test", messages: [] });
  assert.equal(agent.state.model?.id, "unlisted-responses-model");
  assert.equal(agent.state.model?.api, "openai-responses");
  assert.equal(agent.state.thinkingLevel, "low");
  assert.equal(agent.state.model?.contextWindow, 64000);
  assert.equal(agent.state.model?.maxTokens, 4000);
});

test("invalid model documents fail before starting an Agent", () => {
  const document = JSON.parse(readFileSync(join(workspaceRoot, "config/models.json"), "utf8"));
  for (const mutate of [
    (doc: any) => { doc.defaultModel = "missing"; },
    (doc: any) => { doc.models[0].apiKey = "should-not-be-here"; },
    (doc: any) => { doc.models.push(doc.models[0]); },
    (doc: any) => { doc.models[0].thinkingLevel = "invalid"; },
    (doc: any) => { doc.models[0].envPrefix = "INVALID-PREFIX"; },
    (doc: any) => { doc.models[0].catalogModel = " "; },
    (doc: any) => { doc.models[0].contextWindow = 0; },
    (doc: any) => { doc.models[0].maxTokens = doc.models[0].contextWindow + 1; },
    (doc: any) => { doc.models.find((model: any) => model.definition).maxTokens = -1; },
    (doc: any) => { doc.models.find((model: any) => model.definition).definition.compat = { supportsStrictMode: "false" }; },
  ]) {
    const invalid = structuredClone(document); mutate(invalid);
    assert.throws(() => loadConfig(template, invalid));
  }
});

test("DeepSeek thinking and configured output cap reach the native request payload without network", async () => {
  const { builtinModels } = await import("@earendil-works/pi-ai/providers/all");
  const config = configured();
  const agent = createAssistantAgentFactory(config.model, { tools: [], systemPrompt: "test" })({ id: "thinking-test", messages: [] });
  assert.equal(agent.state.thinkingLevel, "high");
  assert.equal(agent.state.model?.contextWindow, config.model.contextWindow);
  assert.equal(agent.state.model?.maxTokens, config.model.maxTokens);
  let payload: Record<string, any> | undefined;
  let destination: string | undefined;
  await builtinModels().streamSimple(agent.state.model!, { messages: [{ role: "user", content: "test", timestamp: 1 }] }, {
    apiKey: "test-key", reasoning: agent.state.thinkingLevel, maxRetries: 0,
    onPayload: body => { payload = body as Record<string, any>; },
    fetch: async (input) => {
      destination = input instanceof Request ? input.url : String(input);
      throw new Error("Network disabled for request validation");
    },
  }).result();
  assert.equal(destination, "https://api.deepseek.com/v1/chat/completions");
  assert.equal(payload?.model, "deepseek-flash");
  assert.deepEqual(payload?.thinking, { type: "enabled" });
  assert.equal(payload?.reasoning_effort, "high");
  assert.equal(payload?.max_tokens, config.model.maxTokens);
});
