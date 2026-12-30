import type { ChatModelCatalog } from "@chat-agent/chat-contract";
import { config } from "@chat-agent/config";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ChatService } from "../chat/chat-service";
import { sessionSnapshot, type RuntimeChatSession } from "../sessions/chat-session";
import type { SessionStore } from "../sessions/session-store";
import { createChatEventStream, type ChatStreamProtocol } from "./chat-event-stream";
import { readJsonBody, sendJson, sendRequestError } from "./json-response";

interface RouteDependencies {
  sessions: SessionStore;
  models?: ChatModelCatalog;
  chat: ChatService;
  health: { ok: true; mode?: "live"; toolCount?: number; model: string; contractRevision: string; systemPromptHash: string; tools: string[] };
}

export function createChatRoutes({ sessions, chat, health, models }: RouteDependencies) {
  async function streamReply(response: ServerResponse, session: RuntimeChatSession, content: unknown, protocol: ChatStreamProtocol, presentation?: unknown, context?: unknown) {
    const stream = createChatEventStream(response, session.id, protocol);
    try { await chat.run(session, content, stream.emit, stream.signal, presentation, context); }
    catch (error) { sendRequestError(response, error); }
    finally { stream.close(); }
  }

  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    try {
      const origin = request.headers.origin;
      if (origin && !config.server.allowedOrigins.includes(origin)) {
        return sendJson(response, 403, { error: "Origin not allowed" });
      }
      const path = new URL(request.url || "/", config.server.url).pathname;
      if (request.method === "GET" && path === "/api/health") return sendJson(response, 200, health);
      if (request.method === "GET" && path === "/api/sessions") return sendJson(response, 200, sessions.list().map(sessionSnapshot));
      if (request.method === "POST" && path === "/api/sessions") return sendJson(response, 201, sessionSnapshot(await sessions.create()));
      if (request.method === "POST" && path === "/api/chat") {
        const body = await readJsonBody(request) as { threadId?: unknown; messages?: Array<{ role?: string; content?: unknown }>; presentation?: unknown; context?: unknown };
        const session = typeof body.threadId === "string" ? sessions.get(body.threadId) : undefined;
        if (!session) return sendJson(response, 404, { error: "未找到对话。" });
        const latest = Array.isArray(body.messages) ? [...body.messages].reverse().find(message => message.role === "user") : undefined;
        return await streamReply(response, session, latest?.content, "ag-ui", body.presentation, body.context);
      }
      if (request.method === "GET" && path === "/api/models" && models) return sendJson(response, 200, models);
      const match = path.match(/^\/api\/sessions\/([a-f0-9-]{36})(\/messages)?$/);
      if (!match) return sendJson(response, 404, { error: "未找到请求路径。" });
      const session = sessions.get(match[1]);
      if (!session) return sendJson(response, 404, { error: "未找到对话。" });
      if (request.method === "GET" && !match[2]) {
        await session.settled;
        return sendJson(response, 200, sessionSnapshot(session));
      }
      if (request.method === "POST" && match[2]) {
        const body = await readJsonBody(request) as { content?: unknown; presentation?: unknown; context?: unknown };
        return await streamReply(response, session, body.content, "native-sse", body.presentation, body.context);
      }
      if (request.method === "PATCH" && !match[2]) {
        const body = await readJsonBody(request) as { title?: unknown; modelId?: unknown };
        if (body.modelId !== undefined) {
          if (session.busy) return sendJson(response, 409, { error: "生成期间无法切换模型。" });
          const model = models?.models.find(model => model.id === body.modelId);
          if (!model) return sendJson(response, 400, { error: "不支持所选模型。" });
          if (!model.configured) return sendJson(response, 503, { error: "所选模型尚未配置凭据。" });
          session.agentMessages = session.agent?.state.messages ?? session.agentMessages;
          session.agent = undefined;
          session.modelId = model.id;
          await sessions.save(session);
          return sendJson(response, 200, sessionSnapshot(session));
        }
        if (typeof body.title !== "string" || !body.title.trim()) return sendJson(response, 400, { error: "请输入对话名称。" });
        await session.settled;
        session.title = body.title.trim().slice(0, 100);
        await sessions.save(session);
        return sendJson(response, 200, sessionSnapshot(session));
      }
      if (request.method === "DELETE" && !match[2]) {
        if (session.busy) return sendJson(response, 409, { error: "这段对话正在生成回复。" });
        await sessions.remove(session);
        return sendJson(response, 200, { ok: true });
      }
      return sendJson(response, 405, { error: "不支持该请求。" });
    } catch (error) { sendRequestError(response, error); }
  };
}
