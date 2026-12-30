import type { ComponentResultEnvelope } from "@intelligent-ui/protocol";
import { asObject } from "../json";
import type { ToolResultAdapter } from "../define-tool";
import { createCallToolResult, createTurnIdAllocator } from "../mcp-tool-bridge.mjs";

export const imageSearchResultAdapter: ToolResultAdapter = (rawResult, args) => {
  const payload = asObject(rawResult);
  if (!payload || payload.error) throw new Error("Wikimedia 图片服务未返回有效结果，请稍后重试。");
  const pages = asObject(payload.query)?.pages;
  const rawImages = (Array.isArray(pages) ? pages : [])
    .map(asObject).filter(page => page !== undefined)
    .sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
    .flatMap(page => {
      const info = asObject(Array.isArray(page.imageinfo) ? page.imageinfo[0] : undefined);
      if (!info || typeof info.mime !== "string" || !info.mime.startsWith("image/")) return [];
      const imageUrl = info.thumburl ?? info.url;
      if (typeof imageUrl !== "string" || typeof info.descriptionurl !== "string") return [];
      if (!imageUrl.startsWith("https://") || !info.descriptionurl.startsWith("https://")) return [];
      const metadata = asObject(info.extmetadata);
      const value = (key: string) => {
        const text = asObject(metadata?.[key])?.value;
        return typeof text === "string" ? text.slice(0, 2000) : null;
      };
      const width = info.thumbwidth ?? info.width;
      const height = info.thumbheight ?? info.height;
      return [{
        title: String(page.title ?? ""),
        imageUrl,
        originalUrl: String(info.url ?? imageUrl),
        pageUrl: info.descriptionurl,
        ...(width != null ? { width } : {}),
        ...(height != null ? { height } : {}),
        descriptionHtml: value("ImageDescription"),
        artistHtml: value("Artist"),
        creditHtml: value("Credit"),
        license: value("LicenseShortName"),
        licenseUrl: value("LicenseUrl"),
      }];
    });

  const allocateIds = createTurnIdAllocator();
  const ids = allocateIds("img", rawImages.length);
  const componentResults: Record<string, ComponentResultEnvelope> = {};
  const compactImages = rawImages.map((img, idx) => {
    const id = ids[idx]!;
    componentResults[id] = {
      status: "resolved",
      state: {
        id,
        title: img.title,
        imageUrl: img.imageUrl,
        url: img.pageUrl,
        originalUrl: img.originalUrl,
        ...(img.width != null ? { width: img.width } : {}),
        ...(img.height != null ? { height: img.height } : {}),
        ...(img.descriptionHtml ? { descriptionHtml: img.descriptionHtml } : {}),
        ...(img.artistHtml ? { artistHtml: img.artistHtml } : {}),
        ...(img.creditHtml ? { creditHtml: img.creditHtml } : {}),
        ...(img.license ? { license: img.license } : {}),
        ...(img.licenseUrl ? { licenseUrl: img.licenseUrl } : {}),
      },
    };
    return {
      id,
      title: img.title,
      ...(img.width != null ? { width: img.width } : {}),
      ...(img.height != null ? { height: img.height } : {}),
      ...(img.descriptionHtml ? { descriptionHtml: img.descriptionHtml } : {}),
      ...(img.artistHtml ? { artistHtml: img.artistHtml } : {}),
      ...(img.creditHtml ? { creditHtml: img.creditHtml } : {}),
      ...(img.license ? { license: img.license } : {}),
    };
  });

  const query = String(args.query ?? "");
  return createCallToolResult({
    content: { provider: "Wikimedia Commons", query, images: compactImages },
    structuredContent: {
      provider: "Wikimedia Commons",
      query,
      images: rawImages.map((img, idx) => ({ id: ids[idx]!, ...img })),
      ...(Object.keys(componentResults).length > 0 ? { componentResults } : {}),
    },
  });
};
