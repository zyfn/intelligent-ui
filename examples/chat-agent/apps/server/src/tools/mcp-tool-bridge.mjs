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

export function resolveIdAllocator(options) {
  if (options && typeof options === "object" && typeof options.allocateIds === "function") {
    return options.allocateIds;
  }
  return createLocalIdAllocator();
}

/**
 * Constructs a standard MCP `CallToolResult` envelope:
 * - `content`: text blocks read by the model.
 * - `structuredContent`: structured JSON consumed by the host and UI components.
 */
export function createCallToolResult({ content, structuredContent, isError } = {}) {
  const text =
    typeof content === "string"
      ? content
      : content !== undefined
        ? JSON.stringify(content)
        : "";
  const hasStructured =
    structuredContent !== undefined &&
    structuredContent !== null &&
    typeof structuredContent === "object" &&
    !Array.isArray(structuredContent) &&
    Object.keys(structuredContent).length > 0;

  return {
    content: [{ type: "text", text }],
    ...(hasStructured ? { structuredContent } : {}),
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Extracts UI `componentResults` envelopes from an MCP `CallToolResult.structuredContent`.
 */
export function extractComponentResults(callToolResult) {
  const raw = callToolResult?.structuredContent?.componentResults;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw;
}
