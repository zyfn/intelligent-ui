/**
 * Atomic JSON disk persistence for IUIChat multi-session history.
 * Persists full messages including `uiProgram` and `toolEvents` so relaunching
 * iOS, macOS, or Web restores rendered cards instantaneously.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

const SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
export const DEFAULT_SESSION_TITLE = "New Chat";

function sanitizeTitle(raw) {
  const cleaned = String(raw || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return DEFAULT_SESSION_TITLE;
  return cleaned.length > 40 ? `${cleaned.slice(0, 40).trimEnd()}…` : cleaned;
}

function buildPreview(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const source =
      (msg.uiProgram && typeof msg.uiProgram.fallbackMarkdown === "string" && msg.uiProgram.fallbackMarkdown) ||
      msg.content ||
      "";
    const plain = source
      .replace(/^export\s+const\s+.*$/gm, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/[#*_`>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (plain) {
      return plain.length > 80 ? `${plain.slice(0, 80).trimEnd()}…` : plain;
    }
  }
  return "";
}

export function toSessionSummary(session) {
  return {
    id: session.id,
    title: session.title,
    modelId: session.modelId,
    messageCount: session.messages.length,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    preview: buildPreview(session.messages),
  };
}

export function toSessionMeta(session) {
  return {
    id: session.id,
    title: session.title,
    modelId: session.modelId,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

export class SessionStore {
  constructor(directory) {
    this.directory = directory;
    this.sessions = new Map();
  }

  async load() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const entries = await readdir(this.directory);
    for (const fileName of entries) {
      if (!fileName.endsWith(".json")) continue;
      const id = fileName.slice(0, -5);
      if (!SESSION_ID_RE.test(id)) continue;
      try {
        const parsed = JSON.parse(await readFile(join(this.directory, fileName), "utf8"));
        if (parsed && parsed.id === id && Array.isArray(parsed.messages)) {
          this.sessions.set(id, {
            id: parsed.id,
            title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title : DEFAULT_SESSION_TITLE,
            modelId: typeof parsed.modelId === "string" && parsed.modelId ? parsed.modelId : "demo-stream",
            createdAt: typeof parsed.createdAt === "string" ? parsed.createdAt : new Date().toISOString(),
            updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
            messages: parsed.messages,
          });
        }
      } catch {
        // Skip unreadable/corrupt session file without crashing server startup.
      }
    }
  }

  count() {
    return this.sessions.size;
  }

  listSummaries() {
    return [...this.sessions.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(toSessionSummary);
  }

  get(id) {
    if (!SESSION_ID_RE.test(String(id || ""))) return undefined;
    return this.sessions.get(id);
  }

  async create({ modelId = "demo-stream", title } = {}) {
    const now = new Date().toISOString();
    const session = {
      id: randomUUID(),
      title: title ? sanitizeTitle(title) : DEFAULT_SESSION_TITLE,
      modelId: String(modelId || "demo-stream"),
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    this.sessions.set(session.id, session);
    await this.save(session);
    return session;
  }

  async appendMessage(session, message) {
    if (
      message.role === "user" &&
      session.messages.length === 0 &&
      session.title === DEFAULT_SESSION_TITLE
    ) {
      session.title = sanitizeTitle(message.content);
    }
    session.messages.push(message);
    session.updatedAt = new Date().toISOString();
    await this.save(session);
    return session;
  }

  async save(session) {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const destination = join(this.directory, `${session.id}.json`);
    const temporary = `${destination}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(session, null, 2) + "\n", { mode: 0o600 });
    await rename(temporary, destination);
  }

  async remove(id) {
    const existing = this.get(id);
    if (!existing) return false;
    this.sessions.delete(id);
    try {
      await unlink(join(this.directory, `${id}.json`));
    } catch (err) {
      if (err && err.code !== "ENOENT") throw err;
    }
    return true;
  }
}
