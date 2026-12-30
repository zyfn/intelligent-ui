import type { AppConfig } from "@chat-agent/config";

export function createWikimediaClient(settings: AppConfig["tools"]["images"]) {
  return async (query: string, count: number, signal?: AbortSignal): Promise<unknown> => {
    const url = new URL(settings.endpoint);
    url.search = new URLSearchParams({
      action: "query", format: "json", formatversion: "2", generator: "search",
      gsrsearch: query, gsrnamespace: "6", gsrlimit: String(count),
      prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "960",
      iiextmetadatafilter: "ImageDescription|Artist|Credit|LicenseShortName|LicenseUrl", maxlag: "5",
    }).toString();
    const timeout = AbortSignal.timeout(settings.timeoutMs);
    const response = await fetch(url, {
      headers: { "User-Agent": "IntelligentUIChat/0.1 (local personal-assistant research; Wikimedia image search)", accept: "application/json" },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout, redirect: "error",
    });
    if (!response.ok) throw new Error(`Wikimedia 图片查询失败（HTTP ${response.status}）。`);
    return response.json();
  };
}
export type WikimediaClient = ReturnType<typeof createWikimediaClient>;
