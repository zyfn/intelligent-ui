/**
 * Standard 3-table SQLite Agent Persistence Layer (`sessions`, `messages`, `tool_artifacts`).
 *
 * Uses Node.js built-in `node:sqlite` (`DatabaseSync`) with zero third-party dependencies so
 * any adopting backend can inspect the canonical DDL and port 1:1 to PostgreSQL, MySQL, or Redis:
 *
 *  1. `sessions`       — Tenant-scoped (`user_id`) conversation roots + monotonic entity ID counters.
 *  2. `messages`       — Complete multi-turn Agent trajectory:
 *                        • `role = 'user'`      (user prompt + optional client state context)
 *                        • `role = 'assistant'` (tool-call dispatch stubs OR final visible reply with
 *                                                pruned, self-contained `ui_program_json`)
 *                        • `role = 'tool'`      (model-safe MCP `structuredContent`/`content` ONLY; never `_meta`)
 *  3. `tool_artifacts` — Out-of-band trusted UI entity snapshots keyed by `(session_id, entity_id)`
 *                        with `user_id` isolation and optional TTL (`expires_at`). Never returned to
 *                        client chat-history endpoints and never injected into LLM prompts.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const USER_ID_RE = /^[a-zA-Z0-9_.:-]{1,64}$/;
const ENTITY_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,15}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const DEFAULT_SESSION_TITLE = "New Chat";
export const DEFAULT_USER_ID = "default";
export const DEFAULT_ARTIFACT_TTL_MS = 24 * 60 * 60 * 1000;

export const AGENT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS sessions (
  id                   TEXT PRIMARY KEY,
  user_id              TEXT NOT NULL DEFAULT 'default',
  title                TEXT NOT NULL,
  model_id             TEXT NOT NULL,
  entity_counters_json TEXT NOT NULL DEFAULT '{}',
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_updated
  ON sessions(user_id, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS messages (
  id               TEXT PRIMARY KEY,
  session_id       TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id          TEXT NOT NULL DEFAULT 'default',
  seq              INTEGER NOT NULL,
  role             TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
  content          TEXT NOT NULL,
  tool_call_id     TEXT,
  tool_name        TEXT,
  tool_calls_json  TEXT,
  context_json     TEXT,
  ui_program_json  TEXT,
  tool_events_json TEXT,
  mode             TEXT,
  created_at       TEXT NOT NULL,
  UNIQUE(session_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_messages_session_seq
  ON messages(session_id, seq ASC);

CREATE TABLE IF NOT EXISTS tool_artifacts (
  session_id    TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  entity_id     TEXT NOT NULL,
  user_id       TEXT NOT NULL DEFAULT 'default',
  tool_call_id  TEXT NOT NULL DEFAULT '',
  tool_name     TEXT NOT NULL DEFAULT '',
  envelope_json TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  expires_at    TEXT,
  PRIMARY KEY (session_id, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_tool_artifacts_scope
  ON tool_artifacts(user_id, session_id);
CREATE INDEX IF NOT EXISTS idx_tool_artifacts_expires
  ON tool_artifacts(expires_at) WHERE expires_at IS NOT NULL;
`;

export function sanitizeUserId(raw) {
  const cleaned = String(raw ?? "").trim();
  return USER_ID_RE.test(cleaned) ? cleaned : DEFAULT_USER_ID;
}

function sanitizeTitle(raw) {
  const cleaned = String(raw || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return DEFAULT_SESSION_TITLE;
  return cleaned.length > 40 ? `${cleaned.slice(0, 40).trimEnd()}…` : cleaned;
}

function parseJsonOrUndefined(raw) {
  if (typeof raw !== "string" || !raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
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

function rowToVisibleMessage(row) {
  const context = parseJsonOrUndefined(row.context_json);
  const uiProgram = parseJsonOrUndefined(row.ui_program_json);
  const toolEvents = parseJsonOrUndefined(row.tool_events_json);
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
    ...(row.mode ? { mode: row.mode } : {}),
    ...(context !== undefined ? { context } : {}),
    ...(uiProgram !== undefined ? { uiProgram } : {}),
    ...(Array.isArray(toolEvents) && toolEvents.length > 0 ? { toolEvents } : {}),
  };
}

function rowToTrajectoryMessage(row) {
  const toolCalls = parseJsonOrUndefined(row.tool_calls_json);
  const context = parseJsonOrUndefined(row.context_json);
  return {
    id: row.id,
    seq: row.seq,
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
    ...(row.tool_call_id ? { toolCallId: row.tool_call_id } : {}),
    ...(row.tool_name ? { toolName: row.tool_name } : {}),
    ...(Array.isArray(toolCalls) && toolCalls.length > 0 ? { toolCalls } : {}),
    ...(context !== undefined ? { context } : {}),
  };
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
  constructor(directory, options = {}) {
    this.directory = directory;
    this.dbPath = directory === ":memory:" ? ":memory:" : join(directory, "agent.sqlite");
    this.defaultArtifactTtlMs =
      options.defaultArtifactTtlMs === null ? null : (options.defaultArtifactTtlMs ?? DEFAULT_ARTIFACT_TTL_MS);
    this.db = null;
  }

  _ensureOpen() {
    if (this.db) return this.db;
    if (this.dbPath !== ":memory:") {
      mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    }
    const db = new DatabaseSync(this.dbPath);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    db.exec(AGENT_SCHEMA_SQL);
    this.db = db;
    return db;
  }

  _runInTransaction(fn) {
    const db = this._ensureOpen();
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn(db);
      db.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw error;
    }
  }

  async load() {
    this._ensureOpen();
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  count(userId) {
    const db = this._ensureOpen();
    if (userId !== undefined) {
      const row = db
        .prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?")
        .get(sanitizeUserId(userId));
      return Number(row?.n ?? 0);
    }
    const row = db.prepare("SELECT COUNT(*) AS n FROM sessions").get();
    return Number(row?.n ?? 0);
  }

  listSummaries(userId = DEFAULT_USER_ID) {
    const db = this._ensureOpen();
    const uid = sanitizeUserId(userId);
    const sessionRows = db
      .prepare(
        "SELECT id, user_id, title, model_id, created_at, updated_at FROM sessions WHERE user_id = ? ORDER BY updated_at DESC, id DESC"
      )
      .all(uid);
    const visibleMsgStmt = db.prepare(
      `SELECT id, role, content, context_json, ui_program_json, tool_events_json, mode, created_at
       FROM messages
       WHERE session_id = ? AND user_id = ? AND (role = 'user' OR (role = 'assistant' AND tool_calls_json IS NULL))
       ORDER BY seq ASC`
    );
    return sessionRows.map((row) => {
      const messages = visibleMsgStmt.all(row.id, uid).map(rowToVisibleMessage);
      return toSessionSummary({
        id: row.id,
        userId: row.user_id,
        title: row.title,
        modelId: row.model_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        messages,
      });
    });
  }

  get(id, userId = DEFAULT_USER_ID) {
    if (!SESSION_ID_RE.test(String(id || ""))) return undefined;
    const db = this._ensureOpen();
    const uid = sanitizeUserId(userId);
    const row = db
      .prepare(
        "SELECT id, user_id, title, model_id, created_at, updated_at FROM sessions WHERE id = ? AND user_id = ?"
      )
      .get(id, uid);
    if (!row) return undefined;
    const messages = db
      .prepare(
        `SELECT id, role, content, context_json, ui_program_json, tool_events_json, mode, created_at
         FROM messages
         WHERE session_id = ? AND user_id = ? AND (role = 'user' OR (role = 'assistant' AND tool_calls_json IS NULL))
         ORDER BY seq ASC`
      )
      .all(row.id, uid)
      .map(rowToVisibleMessage);
    return {
      id: row.id,
      userId: row.user_id,
      title: row.title,
      modelId: row.model_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messages,
    };
  }

  async create({ modelId = "demo-stream", title, userId = DEFAULT_USER_ID } = {}) {
    const db = this._ensureOpen();
    const uid = sanitizeUserId(userId);
    const now = new Date().toISOString();
    const session = {
      id: randomUUID(),
      userId: uid,
      title: title ? sanitizeTitle(title) : DEFAULT_SESSION_TITLE,
      modelId: String(modelId || "demo-stream"),
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    db.prepare(
      `INSERT INTO sessions (id, user_id, title, model_id, entity_counters_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, '{}', ?, ?)`
    ).run(session.id, session.userId, session.title, session.modelId, session.createdAt, session.updatedAt);
    return session;
  }

  updateModelId(sessionId, modelId, userId = DEFAULT_USER_ID) {
    const db = this._ensureOpen();
    const uid = sanitizeUserId(userId);
    db.prepare("UPDATE sessions SET model_id = ? WHERE id = ? AND user_id = ?").run(
      String(modelId || "demo-stream"),
      sessionId,
      uid
    );
  }

  async appendMessage(sessionOrId, message, userId) {
    const sessionObj = typeof sessionOrId === "string" ? null : sessionOrId;
    const sessionId = sessionObj ? sessionObj.id : String(sessionOrId || "");
    const uid = sanitizeUserId(userId ?? sessionObj?.userId ?? DEFAULT_USER_ID);
    const now = new Date().toISOString();

    const updated = this._runInTransaction((db) => {
      const row = db
        .prepare("SELECT id, title, model_id, created_at FROM sessions WHERE id = ? AND user_id = ?")
        .get(sessionId, uid);
      if (!row) throw new Error(`Session not found: ${sessionId}`);

      const seqRow = db
        .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM messages WHERE session_id = ?")
        .get(sessionId);
      const nextSeq = Number(seqRow?.max_seq ?? 0) + 1;

      const visibleCountRow = db
        .prepare(
          `SELECT COUNT(*) AS n FROM messages
           WHERE session_id = ? AND (role = 'user' OR (role = 'assistant' AND tool_calls_json IS NULL))`
        )
        .get(sessionId);
      let nextTitle = row.title;
      if (message.role === "user" && Number(visibleCountRow?.n ?? 0) === 0 && row.title === DEFAULT_SESSION_TITLE) {
        nextTitle = sanitizeTitle(message.content);
      }

      const msgId = typeof message.id === "string" && message.id ? message.id : randomUUID();
      const createdAt = typeof message.createdAt === "string" && message.createdAt ? message.createdAt : now;
      db.prepare(
        `INSERT INTO messages (
           id, session_id, user_id, seq, role, content,
           tool_call_id, tool_name, tool_calls_json,
           context_json, ui_program_json, tool_events_json, mode, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?)`
      ).run(
        msgId,
        sessionId,
        uid,
        nextSeq,
        message.role,
        String(message.content ?? ""),
        message.context !== undefined ? JSON.stringify(message.context) : null,
        message.uiProgram !== undefined ? JSON.stringify(message.uiProgram) : null,
        Array.isArray(message.toolEvents) && message.toolEvents.length > 0 ? JSON.stringify(message.toolEvents) : null,
        typeof message.mode === "string" ? message.mode : null,
        createdAt
      );

      db.prepare("UPDATE sessions SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
        nextTitle,
        now,
        sessionId,
        uid
      );

      return { title: nextTitle, updatedAt: now };
    });

    if (sessionObj) {
      sessionObj.title = updated.title;
      sessionObj.updatedAt = updated.updatedAt;
      if (Array.isArray(sessionObj.messages)) {
        sessionObj.messages.push(message);
      }
      return sessionObj;
    }
    return this.get(sessionId, uid);
  }

  /**
   * Atomically persists one Agent tool-call exchange (`assistant(tool_calls)` + sanitized `role='tool'`
   * `structuredContent` rows) into `messages`. Never returned in client-facing `get(sessionId).messages`,
   * but preserved for multi-turn LLM context reconstruction in `ContextBuilder`.
   */
  appendToolRound(sessionId, { userId = DEFAULT_USER_ID, assistantContent = "", toolCalls = [], toolMessages = [] }) {
    if (!Array.isArray(toolCalls) || toolCalls.length === 0 || !Array.isArray(toolMessages) || toolMessages.length === 0) {
      return;
    }
    const uid = sanitizeUserId(userId);
    const now = new Date().toISOString();

    this._runInTransaction((db) => {
      const exists = db
        .prepare("SELECT 1 FROM sessions WHERE id = ? AND user_id = ?")
        .get(sessionId, uid);
      if (!exists) throw new Error(`Session not found: ${sessionId}`);

      const seqRow = db
        .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM messages WHERE session_id = ?")
        .get(sessionId);
      let seq = Number(seqRow?.max_seq ?? 0);

      const insertStmt = db.prepare(
        `INSERT INTO messages (
           id, session_id, user_id, seq, role, content,
           tool_call_id, tool_name, tool_calls_json,
           context_json, ui_program_json, tool_events_json, mode, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?)`
      );

      seq += 1;
      insertStmt.run(
        randomUUID(),
        sessionId,
        uid,
        seq,
        "assistant",
        String(assistantContent ?? ""),
        null,
        null,
        JSON.stringify(toolCalls),
        now
      );

      for (const tm of toolMessages) {
        seq += 1;
        insertStmt.run(
          randomUUID(),
          sessionId,
          uid,
          seq,
          "tool",
          typeof tm.content === "string" ? tm.content : JSON.stringify(tm.content ?? {}),
          String(tm.toolCallId || ""),
          String(tm.toolName || ""),
          null,
          now
        );
      }

      db.prepare("UPDATE sessions SET updated_at = ? WHERE id = ? AND user_id = ?").run(now, sessionId, uid);
    });
  }

  /**
   * Reads the full ordered Agent trajectory (`user`, `assistant` tool calls, sanitized `tool` outputs,
   * and final visible `assistant` replies) for `ContextBuilder`.
   */
  getTrajectory(sessionId, userId = DEFAULT_USER_ID) {
    if (!SESSION_ID_RE.test(String(sessionId || ""))) return [];
    const db = this._ensureOpen();
    const uid = sanitizeUserId(userId);
    return db
      .prepare(
        `SELECT id, seq, role, content, tool_call_id, tool_name, tool_calls_json, context_json, created_at
         FROM messages
         WHERE session_id = ? AND user_id = ?
         ORDER BY seq ASC`
      )
      .all(sessionId, uid)
      .map(rowToTrajectoryMessage);
  }

  /**
   * Atomically allocates `count` session-unique monotonic short IDs (e.g. `h1..h10`, next call `h11..h20`).
   * In distributed production deployments, replace with Redis `HINCRBY iui:seq:{sessionId} {prefix} {count}`.
   */
  allocateEntityIds(sessionId, prefix, count, userId = DEFAULT_USER_ID) {
    const safeCount = Math.max(0, Math.floor(Number(count) || 0));
    if (safeCount === 0) return [];
    if (!ENTITY_PREFIX_RE.test(String(prefix || "")) || FORBIDDEN_KEYS.has(prefix)) {
      throw new Error(`Invalid entity ID prefix: ${prefix}`);
    }
    const uid = sanitizeUserId(userId);

    return this._runInTransaction((db) => {
      const row = db
        .prepare("SELECT entity_counters_json FROM sessions WHERE id = ? AND user_id = ?")
        .get(sessionId, uid);
      if (!row) throw new Error(`Session not found: ${sessionId}`);

      const counters = parseJsonOrUndefined(row.entity_counters_json) ?? {};
      const start = Number.isInteger(counters[prefix]) && counters[prefix] >= 0 ? counters[prefix] : 0;
      const ids = [];
      for (let i = 1; i <= safeCount; i++) {
        ids.push(`${prefix}${start + i}`);
      }
      counters[prefix] = start + safeCount;
      db.prepare("UPDATE sessions SET entity_counters_json = ? WHERE id = ? AND user_id = ?").run(
        JSON.stringify(counters),
        sessionId,
        uid
      );
      return ids;
    });
  }

  /**
   * Upserts normalized out-of-band `ComponentResultEnvelope` snapshots into `tool_artifacts`.
   * Production equivalent: Redis `HSET iui:artifacts:{sessionId} ...` + `EXPIRE`.
   */
  putArtifacts(sessionId, entries, options = {}) {
    if (!entries || typeof entries !== "object") return 0;
    const pairs = Object.entries(entries).filter(([id, env]) => id && !FORBIDDEN_KEYS.has(id) && env && typeof env === "object");
    if (pairs.length === 0) return 0;

    const uid = sanitizeUserId(options.userId ?? DEFAULT_USER_ID);
    const toolCallId = String(options.toolCallId ?? "");
    const toolName = String(options.toolName ?? "");
    const nowMs = typeof options.now === "number" ? options.now : Date.now();
    const createdAt = new Date(nowMs).toISOString();
    const ttlMs = options.ttlMs === undefined ? this.defaultArtifactTtlMs : options.ttlMs;
    const expiresAt = typeof ttlMs === "number" && ttlMs > 0 ? new Date(nowMs + ttlMs).toISOString() : null;

    return this._runInTransaction((db) => {
      const exists = db
        .prepare("SELECT 1 FROM sessions WHERE id = ? AND user_id = ?")
        .get(sessionId, uid);
      if (!exists) throw new Error(`Session not found: ${sessionId}`);

      const stmt = db.prepare(
        `INSERT INTO tool_artifacts (
           session_id, entity_id, user_id, tool_call_id, tool_name, envelope_json, created_at, expires_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id, entity_id) DO UPDATE SET
           tool_call_id = excluded.tool_call_id,
           tool_name = excluded.tool_name,
           envelope_json = excluded.envelope_json,
           created_at = excluded.created_at,
           expires_at = excluded.expires_at
         WHERE tool_artifacts.user_id = excluded.user_id`
      );
      for (const [entityId, envelope] of pairs) {
        stmt.run(sessionId, entityId, uid, toolCallId, toolName, JSON.stringify(envelope), createdAt, expiresAt);
      }
      return pairs.length;
    });
  }

  /**
   * Loads non-expired out-of-band `ComponentResultEnvelope` snapshots scoped strictly to `(userId, sessionId)`.
   * Production equivalent: Redis `HGETALL iui:artifacts:{sessionId}` or `HMGET`.
   */
  getArtifacts(sessionId, options = {}) {
    if (!SESSION_ID_RE.test(String(sessionId || ""))) return {};
    const db = this._ensureOpen();
    const uid = sanitizeUserId(options.userId ?? DEFAULT_USER_ID);
    const nowIso = new Date(typeof options.now === "number" ? options.now : Date.now()).toISOString();

    let rows;
    if (Array.isArray(options.entityIds) && options.entityIds.length > 0) {
      const validIds = options.entityIds.filter((id) => typeof id === "string" && id && !FORBIDDEN_KEYS.has(id));
      if (validIds.length === 0) return {};
      const placeholders = validIds.map(() => "?").join(", ");
      rows = db
        .prepare(
          `SELECT entity_id, envelope_json FROM tool_artifacts
           WHERE session_id = ? AND user_id = ? AND (expires_at IS NULL OR expires_at > ?)
             AND entity_id IN (${placeholders})`
        )
        .all(sessionId, uid, nowIso, ...validIds);
    } else {
      rows = db
        .prepare(
          `SELECT entity_id, envelope_json FROM tool_artifacts
           WHERE session_id = ? AND user_id = ? AND (expires_at IS NULL OR expires_at > ?)`
        )
        .all(sessionId, uid, nowIso);
    }

    const out = {};
    for (const row of rows) {
      if (!row.entity_id || FORBIDDEN_KEYS.has(row.entity_id)) continue;
      const parsed = parseJsonOrUndefined(row.envelope_json);
      if (parsed && typeof parsed === "object") {
        out[row.entity_id] = parsed;
      }
    }
    return out;
  }

  /**
   * Sweeps expired `tool_artifacts` rows without ever affecting persisted `messages.ui_program_json`.
   */
  purgeExpiredArtifacts(now = Date.now()) {
    const db = this._ensureOpen();
    const nowIso = new Date(now).toISOString();
    const info = db
      .prepare("DELETE FROM tool_artifacts WHERE expires_at IS NOT NULL AND expires_at <= ?")
      .run(nowIso);
    return Number(info?.changes ?? 0);
  }

  async remove(id, userId = DEFAULT_USER_ID) {
    if (!SESSION_ID_RE.test(String(id || ""))) return false;
    const db = this._ensureOpen();
    const uid = sanitizeUserId(userId);
    const info = db.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?").run(id, uid);
    return Number(info?.changes ?? 0) > 0;
  }
}
