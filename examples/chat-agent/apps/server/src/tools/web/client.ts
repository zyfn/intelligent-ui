import type { AppConfig } from "@open-ui-pi/config";
import { asObject } from "../json";

export function createWebClient(settings: AppConfig["tools"]["web"]) {
  return async function request(path: "search" | "fetch", body: unknown, signal?: AbortSignal) {
    const key = settings.apiKey;
    if (!key) throw new Error("未配置网页搜索凭据 WEB_SEARCH_API_KEY。");
    const timeout = AbortSignal.timeout(settings.timeoutMs);
    const response = await fetch(new URL(path, settings.baseUrl), {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      redirect: "error",
    });
    const payload: unknown = await response.json();
    if (!response.ok) {
      const error = asObject(asObject(payload)?.error);
      throw new Error(`DeepSeek ${path} 查询失败（HTTP ${response.status}）：${typeof error?.message === "string" ? error.message : "服务未返回有效结果"}`);
    }
    return payload;
  };
}
export type WebClient = ReturnType<typeof createWebClient>;
