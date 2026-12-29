/**
 * Layer 1 — Stateless Context Builder for multi-turn Agent conversations.
 *
 * Reconstructs the LLM `messages[]` array from the persisted `messages` table trajectory:
 * - Preserves `user` turns (with client interactive state context) and visible `assistant` replies.
 * - Retains recent `assistant(tool_calls)` + `role='tool'` (MCP `structuredContent` / `content` ONLY) exchanges as atomic
 *   pairs so Turn 2+ models remember every returned candidate ID (e.g. `h1..h10`) without re-calling
 *   tools or hallucinating, while pruning older bulky tool outputs to bound prompt token growth.
 * - Defense-in-depth: strips `_meta` if ever present in a tool message and never emits orphaned
 *   `role='tool'` or unmatched `assistant.tool_calls` messages (guaranteeing strict Chat Completions
 *   wire compatibility across all LLM providers).
 */
import { formatClientContext } from "./prompt.mjs";

const DEFAULT_MAX_RECENT_TOOL_EXCHANGES = 4;
const DEFAULT_MAX_TOOL_CONTENT_CHARS = 16_000;

function stripMetaFromToolJson(rawContent, maxChars) {
  const text = String(rawContent ?? "");
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && "_meta" in parsed) {
      const { _meta: _dropped, ...safe } = parsed;
      const serialized = JSON.stringify(safe);
      return serialized.length > maxChars ? `${serialized.slice(0, maxChars)}…` : serialized;
    }
  } catch {
    // Non-JSON tool content is forwarded as plain text after length bounding.
  }
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

/**
 * Converts persisted trajectory rows from `SessionStore.getTrajectory(...)` into a valid
 * Chat Completions `messages[]` array (excluding the leading `system` prompt).
 */
export function buildModelContext(trajectoryRows, options = {}) {
  const maxRecentToolExchanges = Math.max(
    0,
    Number.isInteger(options.maxRecentToolExchanges)
      ? options.maxRecentToolExchanges
      : DEFAULT_MAX_RECENT_TOOL_EXCHANGES
  );
  const maxToolContentChars = Math.max(
    512,
    Number.isInteger(options.maxToolContentChars) ? options.maxToolContentChars : DEFAULT_MAX_TOOL_CONTENT_CHARS
  );

  // Group trajectory into atomic units: either a single visible message or a complete
  // (assistant tool_calls + matching role='tool' responses) exchange.
  const units = [];
  for (let i = 0; i < trajectoryRows.length; i++) {
    const row = trajectoryRows[i];
    if (!row || typeof row !== "object") continue;

    if (row.role === "user") {
      units.push({
        kind: "message",
        message: {
          role: "user",
          content: row.context ? formatClientContext(row.content, row.context) : String(row.content ?? ""),
        },
      });
      continue;
    }

    if (row.role === "assistant" && Array.isArray(row.toolCalls) && row.toolCalls.length > 0) {
      const expectedIds = new Set(
        row.toolCalls.map((tc) => (typeof tc?.id === "string" ? tc.id : "")).filter(Boolean)
      );
      const matchedTools = [];
      let cursor = i + 1;
      while (cursor < trajectoryRows.length && trajectoryRows[cursor]?.role === "tool") {
        const toolRow = trajectoryRows[cursor];
        if (toolRow.toolCallId && expectedIds.has(toolRow.toolCallId)) {
          matchedTools.push({
            role: "tool",
            tool_call_id: toolRow.toolCallId,
            content: stripMetaFromToolJson(toolRow.content, maxToolContentChars),
          });
        }
        cursor += 1;
      }
      i = cursor - 1;

      const matchedIds = new Set(matchedTools.map((m) => m.tool_call_id));
      const completeToolCalls = row.toolCalls.filter((tc) => tc?.id && matchedIds.has(tc.id));
      if (completeToolCalls.length > 0 && matchedTools.length > 0) {
        units.push({
          kind: "tool_exchange",
          messages: [
            {
              role: "assistant",
              content: row.content ? String(row.content) : null,
              tool_calls: completeToolCalls,
            },
            ...matchedTools.filter((m) => completeToolCalls.some((tc) => tc.id === m.tool_call_id)),
          ],
        });
      }
      continue;
    }

    if (row.role === "assistant") {
      units.push({
        kind: "message",
        message: {
          role: "assistant",
          content: String(row.content ?? ""),
        },
      });
    }
    // Any stray orphaned `role === 'tool'` row is skipped automatically.
  }

  // Retain only the latest N tool exchanges so Turn 2/3/4 remember candidates without unbounded prompt bloat.
  const toolExchangeIndices = [];
  for (let i = 0; i < units.length; i++) {
    if (units[i].kind === "tool_exchange") toolExchangeIndices.push(i);
  }
  const keepToolExchangeSet = new Set(
    maxRecentToolExchanges > 0 ? toolExchangeIndices.slice(-maxRecentToolExchanges) : []
  );

  const out = [];
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (unit.kind === "message") {
      out.push(unit.message);
    } else if (keepToolExchangeSet.has(i)) {
      out.push(...unit.messages);
    }
  }
  return out;
}
