import { randomBytes } from "node:crypto";

// Callers supply an allocator for live turns. Fixtures use deterministic IDs.
export function createLocalIdAllocator() {
  const counters = Object.create(null);
  return (prefix, count) => {
    const start = counters[prefix] || 0;
    const ids = [];
    for (let i = 1; i <= count; i++) {
      ids.push(`${prefix}${start + i}`);
    }
    counters[prefix] = start + count;
    return ids;
  };
}

/** Allocates process-restart-safe short resource IDs for one live tool call batch. */
export function createTurnIdAllocator() {
  const batch = randomBytes(6).toString("hex");
  return (prefix, count) =>
    Array.from({ length: count }, (_, i) => `${prefix}${i + 1}_${batch}`);
}

export function resolveIdAllocator(options) {
  if (options && typeof options === "object" && typeof options.allocateIds === "function") {
    return options.allocateIds;
  }
  return createLocalIdAllocator();
}

function isNonEmptyObject(value) {
  return (
    value !== undefined &&
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length > 0
  );
}

/**
 * Constructs a standard MCP `CallToolResult` envelope:
 * - `content`: text blocks read by the model.
 * - `structuredContent`: structured JSON object consumed by host / UI components.
 * - `_meta`: protocol/technical metadata only (never domain content or UI envelopes).
 * @param {{ content?: unknown, structuredContent?: Record<string, unknown>, _meta?: Record<string, unknown>, isError?: boolean }} [params]
 * @returns {import("@intelligent-ui/protocol").CallToolResult}
 */
export function createCallToolResult({ content, structuredContent, _meta, isError } = {}) {
  const text =
    typeof content === "string"
      ? content
      : content !== undefined
        ? JSON.stringify(content)
        : "";

  return {
    content: [{ type: /** @type {"text"} */ ("text"), text }],
    ...(isNonEmptyObject(structuredContent) ? { structuredContent } : {}),
    ...(isNonEmptyObject(_meta) ? { _meta } : {}),
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Extracts UI `componentResults` envelopes from an MCP `CallToolResult.structuredContent`.
 * @param {any} callToolResult
 * @returns {Record<string, import("@intelligent-ui/protocol").ComponentResultEnvelope>}
 */
export function extractComponentResults(callToolResult) {
  const raw = callToolResult?.structuredContent?.componentResults;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw;
}
