/**
 * Layer 2 — Domain-Agnostic MCP Tool Bridge (`CallToolResult`).
 *
 * Implements the standard Model Context Protocol (MCP) `CallToolResult` separation boundary:
 * - `content` / `structuredContent` -> forwarded strictly to LLM `role='tool'` messages.
 * - `_meta.componentResults` -> persisted out-of-band in `tool_artifacts` and hydrated into
 *   host UI components via `uiSession.setComponentResults(...)` -> `useComponentResult(id)`.
 * - Zero business-tool names or domain-specific `if (toolName === ...)` branches live here.
 */

const DEFAULT_MAX_TOOL_CONTENT_CHARS = 16_000;

/**
 * In-request monotonic resource ID allocator for stateless endpoints (`POST /api/chat`).
 * Session-backed turns pass `SessionStore.allocateEntityIds(...)` so IDs stay unique across turns.
 */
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

export function resolveIdAllocator(options) {
  if (options && typeof options === "object" && typeof options.allocateIds === "function") {
    return options.allocateIds;
  }
  return createLocalIdAllocator();
}

/**
 * Constructs a standard MCP `CallToolResult` envelope.
 */
export function createCallToolResult({ structuredContent, componentResults, text, isError } = {}) {
  const hasStructured =
    structuredContent !== undefined &&
    structuredContent !== null &&
    typeof structuredContent === "object" &&
    !Array.isArray(structuredContent);
  const serializedText =
    typeof text === "string"
      ? text
      : hasStructured
        ? JSON.stringify(structuredContent)
        : "";
  const hasComponentResults =
    componentResults &&
    typeof componentResults === "object" &&
    !Array.isArray(componentResults) &&
    Object.keys(componentResults).length > 0;

  return {
    content: [{ type: "text", text: serializedText }],
    ...(hasStructured ? { structuredContent } : {}),
    ...(hasComponentResults ? { _meta: { componentResults } } : {}),
    ...(isError ? { isError: true } : {}),
  };
}

/** Checks whether a value conforms to the standard MCP `CallToolResult` shape. */
export function isCallToolResult(value) {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Array.isArray(value.content)
  );
}

/**
 * Extracts host/UI-private `componentResults` envelopes from an MCP `CallToolResult._meta`.
 */
export function extractComponentResults(callToolResult) {
  const raw = callToolResult?._meta?.componentResults;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw;
}

/**
 * Serializes ONLY the model-visible portion (`structuredContent` or `content` text) of an
 * MCP `CallToolResult` for LLM context — strictly stripping `_meta`.
 */
export function serializeToolResultForContext(callToolResult, maxChars = DEFAULT_MAX_TOOL_CONTENT_CHARS) {
  if (!callToolResult || typeof callToolResult !== "object") {
    return JSON.stringify({ ok: false });
  }
  let text = "";
  if (
    callToolResult.structuredContent &&
    typeof callToolResult.structuredContent === "object" &&
    !Array.isArray(callToolResult.structuredContent)
  ) {
    const { _meta: _dropped, ...safe } = callToolResult.structuredContent;
    text = JSON.stringify(safe);
  } else if (Array.isArray(callToolResult.content)) {
    text = callToolResult.content
      .filter((block) => block && block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("\n");
  } else {
    const { _meta: _dropped, ...safe } = callToolResult;
    text = JSON.stringify(safe);
  }
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}
