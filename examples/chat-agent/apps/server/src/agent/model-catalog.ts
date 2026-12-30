import type { AppConfig } from "@chat-agent/config";
import type { ChatModelCatalog } from "@chat-agent/chat-contract";

/** Expose selection and readiness without leaking provider configuration. */
export function publicModelCatalog(config: AppConfig): ChatModelCatalog {
  return { defaultModelId: config.model.id, models: config.models.map(model => ({
    id: model.id, name: model.name, configured: Boolean(model.apiKey),
  })) };
}
