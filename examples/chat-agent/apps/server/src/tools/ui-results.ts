import { randomBytes } from "node:crypto";
import type { FlyaiCommand } from "./flyai/client";
import type { ToolResultAdapter } from "./define-tool";
import { projectFlyaiCallToolResult } from "./flyai/component-results.mjs";
import { projectWeatherCallToolResult } from "./local/client.mjs";
import { extractComponentResults } from "./mcp-tool-bridge.mjs";

// Each result set gets its own namespace, including after process restart.
// Model-facing summary stays in MCP `content`; UI envelopes stay in `structuredContent` -> Pi `details`.
export function withEntities(kind: FlyaiCommand | "weather", adapt: ToolResultAdapter): ToolResultAdapter {
  return (raw, args) => {
    const { modelResult, details } = adapt(raw, args);
    const batch = randomBytes(6).toString("hex");
    const allocateIds = (prefix: string, count: number) =>
      Array.from({ length: count }, (_, i) => prefix + (i + 1) + "_" + batch);
    const result = kind === "weather" ? projectWeatherCallToolResult(modelResult, { allocateIds })
      : projectFlyaiCallToolResult(kind, modelResult, { allocateIds });
    const text = result.content[0]?.text ?? "";
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* keep text */ }
    const componentResults = extractComponentResults(result);
    return {
      modelResult: parsed,
      details: Object.keys(componentResults).length > 0 ? { ...details, componentResults } : details,
    };
  };
}
