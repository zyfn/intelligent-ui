import { demoAssetPath } from "./demo-photos.mjs";
/**
 * Interactive server-side HTML renderer for the built-in Web Playground (`POST /api/render-html`).
 *
 * Delegates directly to `@intelligent-ui/web`'s `renderStoreToVNode` with
 * `emitInteractiveAttributes: true` (zero post-hoc HTML regex patching).
 */
import {
  DARK_WEB_THEME_TOKENS,
  DEFAULT_WEB_THEME_TOKENS,
  renderStoreToVNode,
} from "@intelligent-ui/web";

function escapeHtml(raw) {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const SAFE_ATTR_NAME_RE = /^[A-Za-z][A-Za-z0-9:-]*$/;
const SAFE_CSS_KEY_RE = /^[a-zA-Z-]+$/;
const SVG_CAMEL_TO_KEBAB = {
  strokeWidth: "stroke-width",
  strokeLinecap: "stroke-linecap",
  strokeLinejoin: "stroke-linejoin",
  strokeDasharray: "stroke-dasharray",
  strokeDashoffset: "stroke-dashoffset",
  fillOpacity: "fill-opacity",
  textAnchor: "text-anchor",
  dominantBaseline: "dominant-baseline",
  fontSize: "font-size",
  fontWeight: "font-weight",
};

function isSafeStyleValue(raw) {
  return !/[;{}]|url\s*\(|expression\s*\(|javascript:/i.test(String(raw));
}

export function renderInteractivePlaygroundHtml(store, isDark = false, locale = "en") {
  const createNode = (tag, props, ...children) => {
    const safeTag = SAFE_ATTR_NAME_RE.test(tag) ? tag.toLowerCase() : "span";
    const attrs = [];
    if (props) {
      for (const [key, val] of Object.entries(props)) {
        if (val === undefined || val === null || val === false || key === "key") continue;
        const lowerKey = key.toLowerCase();
        if (
          lowerKey.startsWith("on") ||
          lowerKey === "dangerouslysetinnerhtml" ||
          lowerKey === "href" ||
          lowerKey === "xlink:href" ||
          !SAFE_ATTR_NAME_RE.test(key)
        ) {
          continue;
        }
        const attrName = SVG_CAMEL_TO_KEBAB[key] ?? key;
        if (lowerKey === "style" && typeof val === "object") {
          const css = Object.entries(val)
            .filter(([k, v]) => v !== undefined && v !== null && SAFE_CSS_KEY_RE.test(k) && isSafeStyleValue(v))
            .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${String(v)}`)
            .join(";");
          if (css) attrs.push(`style="${escapeHtml(css)}"`);
        } else if (lowerKey === "src" && typeof val === "string") {
          const rewritten = val.replace(/^https:\/\/gallery\.intelligent-ui\.local\/media\/([a-z0-9-]+)$/i, (_, slug) => demoAssetPath(slug));
          attrs.push(`src="${escapeHtml(rewritten)}"`);
        } else if (val === true) {
          attrs.push(escapeHtml(attrName));
        } else {
          attrs.push(`${escapeHtml(attrName)}="${escapeHtml(String(val))}"`);
        }
      }
    }
    const inner = children
      .flat(Infinity)
      .filter((c) => c !== null && c !== undefined)
      .map((c) => (typeof c === "string" ? escapeHtml(c) : c.html))
      .join("");
    const attrStr = attrs.length > 0 ? " " + attrs.join(" ") : "";
    if (safeTag === "img" || safeTag === "input" || safeTag === "hr" || safeTag === "br") {
      return { html: `<${safeTag}${attrStr} />` };
    }
    return { html: `<${safeTag}${attrStr}>${inner}</${safeTag}>` };
  };

  return renderStoreToVNode(
    store,
    (tag, props, ...children) => createNode(tag, props, ...children),
    {
      tokens: isDark ? DARK_WEB_THEME_TOKENS : DEFAULT_WEB_THEME_TOKENS,
      emitInteractiveAttributes: true,
      htmlFormAttributes: true,
      chartLabels: /^zh\b/i.test(locale) ? { view: "查看数据", data: "图表数据", category: "类别", missing: "横线表示缺少数据，零值按原样显示。" } : undefined,
    }
  ).html;
}
