import type { ChatModelCatalog, ChatSession } from "@chat-agent/chat-contract";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "请求失败");
  }
  return response.json() as Promise<T>;
}

export const chatApi = {
  models: () => request<ChatModelCatalog>("/api/models"),
  selectModel: (id: string, modelId: string) => request<ChatSession>(`/api/sessions/${id}`, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ modelId }),
  }),
  listSessions: () => request<ChatSession[]>("/api/sessions"),
  createSession: () => request<ChatSession>("/api/sessions", { method: "POST" }),
  getSession: (id: string) => request<ChatSession>(`/api/sessions/${id}`),
  renameSession: (id: string, title: string) => request<ChatSession>(`/api/sessions/${id}`, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }),
  }),
  deleteSession: (id: string) => request<{ ok: true }>(`/api/sessions/${id}`, { method: "DELETE" }),
};
