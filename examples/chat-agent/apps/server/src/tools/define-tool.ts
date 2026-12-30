import type { ComponentResultEnvelope } from "@intelligent-ui/protocol";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { JsonValue, TSchema } from "@earendil-works/pi-ai";
import { safeErrorMessage } from "../errors";
import { asObject } from "./json";
import { createCallToolResult } from "./mcp-tool-bridge.mjs";

export interface ToolTextContent {
  readonly type: "text";
  readonly text: string;
}

/**
 * Standard MCP `CallToolResult` envelope owned by the host tool-bridge layer:
 * - `content`: model-readable text blocks (compact facts and short IDs).
 * - `structuredContent`: structured JSON consumed by host / UI components (e.g. `componentResults`).
 * - `_meta`: protocol/technical metadata only.
 */
export interface CallToolResult {
  readonly content: readonly ToolTextContent[];
  readonly structuredContent?: {
    readonly componentResults?: Record<string, ComponentResultEnvelope>;
    readonly [key: string]: unknown;
  };
  readonly _meta?: Record<string, unknown>;
  readonly isError?: boolean;
}

export type ToolResultAdapter = (rawResult: unknown, args: Record<string, unknown>) => CallToolResult;

export interface PiToolResultDetails {
  readonly tool: string;
  readonly _meta?: CallToolResult["_meta"];
  readonly rawResult?: unknown;
}

function defaultMcpResult(rawResult: unknown): CallToolResult {
  const structured = asObject(rawResult);
  return createCallToolResult({
    content: rawResult,
    ...(structured ? { structuredContent: structured } : {}),
  });
}

export function createAgentTool(name: string, label: string, description: string, parameters: TSchema,
  run: (args: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>, adapt?: ToolResultAdapter): AgentTool<TSchema, PiToolResultDetails> {
  return {
    name, label, description, parameters,
    async execute(_id, args, signal) {
      try {
        const rawResult = await run(args as Record<string, unknown>, signal);
        signal?.throwIfAborted();
        const mcpResult = adapt ? adapt(rawResult, args as Record<string, unknown>) : defaultMcpResult(rawResult);
        const details: PiToolResultDetails = {
          tool: name,
          ...(mcpResult._meta ? { _meta: mcpResult._meta } : {}),
          rawResult,
        };
        return {
          content: mcpResult.content.map(block => ({ ...block })),
          ...(mcpResult.structuredContent ? { structuredContent: mcpResult.structuredContent as JsonValue } : {}),
          details,
          ...(mcpResult.isError ? { isError: true } : {}),
        };
      } catch (error) {
        signal?.throwIfAborted();
        const errorResult = createCallToolResult({ content: safeErrorMessage(error).slice(0, 600), isError: true });
        return {
          content: errorResult.content.map(block => ({ ...block })),
          details: { tool: name },
          isError: true,
        };
      }
    },
  };
}
