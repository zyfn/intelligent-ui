import { asObject } from "../json";
import type { ToolResultAdapter } from "../define-tool";
import { createCallToolResult } from "../mcp-tool-bridge.mjs";

export const webSearchResultAdapter: ToolResultAdapter = (rawResult, args) => {
  const query = String(args.query ?? "");
  const obj = asObject(rawResult);
  if (obj) {
    return createCallToolResult({
      content: obj,
      structuredContent: { query, ...obj },
    });
  }
  if (Array.isArray(rawResult)) {
    return createCallToolResult({
      content: rawResult,
      structuredContent: { query, results: rawResult },
    });
  }
  throw new Error("网页搜索服务未返回有效结果。");
};

export const webFetchResultAdapter: ToolResultAdapter = (rawResult, args) => {
  const result = asObject(rawResult);
  if (typeof result?.content !== "string") throw new Error("网页服务未返回正文。");
  const url = new URL(String(args.url)).href;
  const content = result.content.slice(0, 30_000);
  const truncated = result.content.length > 30_000;
  const modelResult = { ...result, url, content, truncated };
  return createCallToolResult({
    content: modelResult,
    structuredContent: {
      url,
      ...(typeof result.title === "string" ? { title: result.title } : {}),
      content,
      truncated,
      originalLength: result.content.length,
    },
  });
};
