import { asObject } from "../json";
import type { ToolResultAdapter } from "../define-tool";

export const webFetchResultAdapter: ToolResultAdapter = (rawResult, args) => {
  const result = asObject(rawResult);
  if (typeof result?.content !== "string") throw new Error("网页服务未返回正文。");
  return {
    modelResult: { ...result, url: new URL(String(args.url)).href,
      content: result.content.slice(0, 30_000), truncated: result.content.length > 30_000 },
    details: { rawResult },
  };
};
