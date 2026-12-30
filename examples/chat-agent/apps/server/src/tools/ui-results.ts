import { randomBytes } from "node:crypto";
import type { FlyaiCommand } from "./flyai/client";
import type { ToolResultAdapter } from "./define-tool";
import { projectFlyaiCallToolResult } from "./flyai/component-results.mjs";
import { projectWeatherCallToolResult } from "./local/client.mjs";

// Each result set gets its own namespace, including after process restart.
// Only modelResult enters Pi's text blocks. Private UI data stays in details.
export function withEntities(kind: FlyaiCommand | "weather", adapt: ToolResultAdapter): ToolResultAdapter {
  return (raw, args) => {
    const { modelResult, details } = adapt(raw, args);
    const batch = randomBytes(6).toString("hex");
    const allocateIds = (prefix: string, count: number) =>
      Array.from({ length: count }, (_, i) => prefix + (i + 1) + "_" + batch);
    const result = kind === "weather" ? projectWeatherCallToolResult(modelResult, { allocateIds })
      : projectFlyaiCallToolResult(kind, modelResult, { allocateIds });
    return { modelResult: result.structuredContent, details: { ...details, ...result._meta } };
  };
}
