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

/**
 * Extracts host/UI-private `componentResults` envelopes from an MCP `CallToolResult._meta`.
 */
export function extractComponentResults(callToolResult) {
  const raw = callToolResult?._meta?.componentResults;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw;
}
