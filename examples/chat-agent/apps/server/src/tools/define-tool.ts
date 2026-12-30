import { safeErrorMessage } from "../errors";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { TSchema } from "@earendil-works/pi-ai";

export type ToolResultAdapter = (rawResult: unknown, args: Record<string, unknown>) => { modelResult: unknown; details?: Record<string, unknown> };

export function createAgentTool(name: string, label: string, description: string, parameters: TSchema,
  run: (args: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>, adapt?: ToolResultAdapter): AgentTool {
  return {
    name, label, description, parameters,
    async execute(_id, args, signal) {
      try {
        const result = await run(args as Record<string, unknown>, signal);
        signal?.throwIfAborted();
        const adapted = adapt ? adapt(result, args as Record<string, unknown>) : { modelResult: result };
        return { content: [{ type: "text", text: JSON.stringify(adapted.modelResult) }], details: { tool: name, ...adapted.details } };
      } catch (error) {
        signal?.throwIfAborted();
        const message = safeErrorMessage(error);
        return { content: [{ type: "text", text: message.slice(0, 600) }], details: { tool: name }, isError: true };
      }
    },
  };
}
