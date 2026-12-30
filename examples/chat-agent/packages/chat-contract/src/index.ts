import type { UIProgramPayload } from "@intelligent-ui/protocol";
/** Public HTTP payloads. Keep framework and Agent runtime types out of this package. */
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  uiProgram?: UIProgramPayload;
}

export interface ChatSessionSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export interface ChatSession extends ChatSessionSummary {
  messages: ChatMessage[];
  busy: boolean;
  modelId?: string;
}

/** Application events; the HTTP layer maps them to native SSE or official AG-UI. */
export type ChatStreamEvent =
  | { type: "start"; user: ChatMessage; assistant: ChatMessage }
  | { type: "ui_program"; uiProgram: UIProgramPayload }
  | { type: "tool_start"; name: string; toolId: string }
  | { type: "tool_end"; name: string; toolId: string; ok: boolean }
  | { type: "delta"; text: string }
  | { type: "done"; session: ChatSession }
  | { type: "error"; message: string };

/** Model identities and readiness only; never includes credentials or service URLs. */
export interface ChatModelOption { id: string; name: string; configured: boolean }
export interface ChatModelCatalog { defaultModelId: string; models: ChatModelOption[] }
