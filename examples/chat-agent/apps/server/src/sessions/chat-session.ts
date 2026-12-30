import type { Agent, AgentMessage } from "@earendil-works/pi-agent-core";
import type { ComponentResultEnvelope } from "@intelligent-ui/protocol";
import type { ChatMessage, ChatSession } from "@chat-agent/chat-contract";

export interface ChatSessionRecord {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
  agentMessages: AgentMessage[];
  componentResults: Record<string, ComponentResultEnvelope>;
  modelId?: string;
}

export interface RuntimeChatSession extends ChatSessionRecord {
  agent?: Agent;
  busy: boolean;
  settled?: Promise<void>;
}

export function sessionSnapshot(session: RuntimeChatSession): ChatSession {
  return { id: session.id, title: session.title, updatedAt: session.updatedAt, messages: session.messages, busy: session.busy, modelId: session.modelId };
}
