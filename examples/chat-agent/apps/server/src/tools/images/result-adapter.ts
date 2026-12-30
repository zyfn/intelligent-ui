import { asObject } from "../json";
import type { ToolResultAdapter } from "../define-tool";

export const imageSearchResultAdapter: ToolResultAdapter = (rawResult, args) => {
  const payload = asObject(rawResult);
  if (!payload || payload.error) throw new Error("Wikimedia 图片服务未返回有效结果，请稍后重试。");
  const pages = asObject(payload.query)?.pages;
  const images = (Array.isArray(pages) ? pages : [])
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
      return [{
        title: page.title, url: imageUrl, originalUrl: info.url, pageUrl: info.descriptionurl,
        width: info.thumbwidth ?? info.width, height: info.thumbheight ?? info.height,
        descriptionHtml: value("ImageDescription"), artistHtml: value("Artist"), creditHtml: value("Credit"),
        license: value("LicenseShortName"), licenseUrl: value("LicenseUrl"),
      }];
    });
  return { modelResult: { provider: "Wikimedia Commons", query: args.query, images }, details: { rawResult } };
};
