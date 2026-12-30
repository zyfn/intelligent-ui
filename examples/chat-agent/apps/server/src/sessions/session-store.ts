import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ComponentResultEnvelope } from "@intelligent-ui/protocol";
import type { ChatSessionRecord, RuntimeChatSession } from "./chat-session";

function normalizeComponentResults(raw: unknown): Record<string, ComponentResultEnvelope> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return { ...(raw as Record<string, ComponentResultEnvelope>) };
}

export class SessionStore {
  private readonly sessions = new Map<string, RuntimeChatSession>();

  constructor(private readonly directory: string) {}

  async load(): Promise<void> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    for (const name of await readdir(this.directory)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
      try {
        const saved = JSON.parse(await readFile(join(this.directory, name), "utf8")) as Partial<ChatSessionRecord>;
        if (saved.id === name.slice(0, -5) && Array.isArray(saved.messages) && Array.isArray(saved.agentMessages)) {
          this.sessions.set(saved.id, {
            id: saved.id,
            title: typeof saved.title === "string" ? saved.title : "新对话",
            updatedAt: typeof saved.updatedAt === "string" ? saved.updatedAt : new Date().toISOString(),
            modelId: saved.modelId,
            messages: saved.messages,
            agentMessages: saved.agentMessages,
            componentResults: normalizeComponentResults(saved.componentResults),
            busy: false,
          });
        }
      } catch { console.warn(`Could not load local session ${name}`); }
    }
  }

  get(id: string): RuntimeChatSession | undefined { return this.sessions.get(id); }

  list(): RuntimeChatSession[] {
    return [...this.sessions.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async create(): Promise<RuntimeChatSession> {
    const session: RuntimeChatSession = {
      id: randomUUID(), title: "新对话", updatedAt: new Date().toISOString(),
      messages: [], agentMessages: [], componentResults: {}, busy: false,
    };
    this.sessions.set(session.id, session);
    await this.save(session);
    return session;
  }

  async save(session: RuntimeChatSession): Promise<void> {
    const saved: ChatSessionRecord = {
      id: session.id, title: session.title, updatedAt: session.updatedAt,
      modelId: session.modelId, messages: session.messages,
      agentMessages: session.agent?.state.messages ?? session.agentMessages,
      componentResults: session.componentResults,
    };
    const destination = join(this.directory, `${session.id}.json`);
    const temporary = `${destination}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(saved), { mode: 0o600 });
    await rename(temporary, destination);
  }

  async remove(session: RuntimeChatSession): Promise<void> {
    await unlink(join(this.directory, `${session.id}.json`));
    this.sessions.delete(session.id);
  }
}
