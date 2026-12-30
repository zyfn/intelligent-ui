import { createServer } from "node:http";
import { config, workspaceRoot } from "@chat-agent/config";
import { createAssistantAgentFactory } from "./agent/create-agent";
import { assistantSystemPrompt, assistantSystemPromptHash, withTurnContext } from "./agent/system-prompt";
import { ChatService } from "./chat/chat-service";
import { RequestError } from "./errors";
import { uiContractRevision } from "./ui/component-contract";
import { SessionStore } from "./sessions/session-store";
import { createTools } from "./tools/registry";
import { publicModelCatalog } from "./agent/model-catalog";
import { createChatRoutes } from "./http/chat-routes";

const sessions = new SessionStore(config.paths.sessions);
await sessions.load();
const tools = createTools(config, workspaceRoot);
const availableModels = config.models;
const chat = new ChatService(sessions, createAssistantAgentFactory(config.model, {
  tools, systemPrompt: assistantSystemPrompt, models: availableModels,
  transformContext: async messages => withTurnContext(messages),
}), session => {
  const selected = availableModels.find(model => model.id === (session.modelId ?? config.model.id));
  if (!selected) throw new RequestError(400, "会话所选模型已不可用，请切换模型后重试。");
  return Boolean(selected.apiKey);
});
const server = createServer(createChatRoutes({
  sessions, chat, models: publicModelCatalog(config),
  health: {
    ok: true, mode: "live" as const, toolCount: tools.length, model: config.model.model, contractRevision: uiContractRevision,
    systemPromptHash: assistantSystemPromptHash, tools: tools.map(tool => tool.name),
  },
}));
server.listen(config.server.port, config.server.host, () => {
  console.log(`Pi server listening on ${config.server.url} (${config.model.provider}/${config.model.model})`);
});
