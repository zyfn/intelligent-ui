import { Agent, type AgentMessage, type AgentTool, type AgentOptions } from "@earendil-works/pi-agent-core";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import type { AppConfig } from "@open-ui-pi/config";

export type AssistantAgentFactory = (context: { id: string; messages: AgentMessage[]; modelId?: string }) => Agent;

export function createAssistantAgentFactory(settings: AppConfig["model"], dependencies: {
  systemPrompt: string;
  tools: AgentTool[];
  models?: AppConfig["model"][];
  transformContext?: AgentOptions["transformContext"];
}): AssistantAgentFactory {
  const models = builtinModels();
  return (session) => {
    const selected = session.modelId
      ? (dependencies.models ?? [settings]).find(model => model.id === session.modelId)
      : settings;
    if (!selected) throw new Error("不支持所选模型。");
    const catalogModel = models.getModel(selected.provider, selected.catalogModel ?? selected.model);
    const definition = catalogModel ?? (selected.definition ? {
      ...selected.definition, id: selected.model, name: selected.name,
      provider: selected.provider, baseUrl: selected.baseUrl,
      contextWindow: selected.contextWindow, maxTokens: selected.maxTokens,
    } : undefined);
    if (!definition) throw new Error(`Pi does not list ${selected.provider}/${selected.catalogModel ?? selected.model}; configure its definition in config/models.json`);
    const model = { ...definition, id: selected.model, baseUrl: selected.baseUrl,
      contextWindow: selected.contextWindow, maxTokens: selected.maxTokens };
    return new Agent({
      initialState: {
        systemPrompt: dependencies.systemPrompt,
        tools: dependencies.tools,
        model,
        thinkingLevel: selected.thinkingLevel,
        messages: session.messages.filter(message => message.role !== "system"),
      },
      transformContext: dependencies.transformContext,
      streamFn: models.streamSimple.bind(models),
      getApiKey: provider => provider === selected.provider ? selected.apiKey : undefined,
      sessionId: session.id,
    });
  };
}
