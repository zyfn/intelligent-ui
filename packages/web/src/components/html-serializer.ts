import {
  SVG_ALLOWED_TAGS,
  type PropValue,
  type VirtualElementNode,
  type VirtualNodeStore,
} from "@intelligent-ui/protocol";
import type { WebThemeTokens } from "../core/index.js";

export interface HtmlNode {
  readonly html: string;
}

export const SVG_SAFE_ATTRS: ReadonlySet<string> = new Set([
  "d",
  "x",
  "y",
  "width",
  "height",
  "rx",
  "ry",
  "cx",
  "cy",
  "r",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "fill",
  "fillOpacity",
  "fill-opacity",
  "stroke",
  "strokeOpacity",
  "stroke-opacity",
  "strokeWidth",
  "stroke-width",
  "strokeDasharray",
  "stroke-dasharray",
  "strokeLinecap",
  "stroke-linecap",
  "strokeLinejoin",
  "stroke-linejoin",
  "opacity",
  "fontSize",
  "font-size",
  "fontWeight",
  "font-weight",
  "textAnchor",
  "text-anchor",
  "dominantBaseline",
  "dominant-baseline",
  "transform",
]);

export const SAFE_HTML_ATTR_NAME_RE = /^[A-Za-z][A-Za-z0-9:-]*$/;
export const SAFE_CSS_PROP_NAME_RE = /^[a-zA-Z-]+$/;

export function sanitizeSvgChildAttrs(raw: Record<string, PropValue>): Record<string, string | number> {
  const safe: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!SVG_SAFE_ATTRS.has(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) {
      safe[k] = v;
    } else if (typeof v === "string") {
      // Block CSS/SVG url(...) external fetches and JS injection payloads inside paint/transform attrs.
      if (/url\s*\(|expression\s*\(|javascript:/i.test(v)) continue;
      safe[k] = v;
    }
  }
  return safe;
}

export function isSafeCssValue(raw: string): boolean {
  return !/[;{}]|url\s*\(|expression\s*\(|javascript:/i.test(raw);
}

export function resolveUrl(src: string, baseUrl?: string): string | null {
  if (!src) return null;
  const trimmed = src.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol === "https:" || resolved.protocol === "http:") {
      return resolved.toString();
    }
    return null;
  } catch {
    return trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.startsWith("/\\")
      ? trimmed
      : null;
  }
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeSvgViewBox(raw: string): string {
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isFinite(n)) && parts[2]! > 0 && parts[3]! > 0) {
    return parts.join(" ");
  }
  return "0 0 100 100";
}

export function renderSvgElement<TNode>(
  el: VirtualElementNode,
  key: string,
  store: VirtualNodeStore,
  h: (tag: string, props: Record<string, unknown> | null, ...children: (TNode | string | null | undefined)[]) => TNode,
  tokens?: WebThemeTokens
): TNode {
  const strVal = (v: PropValue | undefined, fallback = ""): string =>
    typeof v === "string" ? v : typeof v === "number" ? String(v) : fallback;
  const renderSvgChild = (cid: number, idx: number): TNode | null => {
    const child = store.getNode(cid);
    if (!child || child.kind !== "element") return null;
    const cTag = child.type.toLowerCase();
    if (!SVG_ALLOWED_TAGS.has(cTag)) return null;
    const safeAttrs = sanitizeSvgChildAttrs(child.props);
    const nested = child.children
      .map((gc, gi) => {
        const gn = store.getNode(gc);
        if (!gn) return null;
        if (gn.kind === "text") return gn.text as unknown as TNode;
        return renderSvgChild(gc, gi);
      })
      .filter((x): x is TNode => x !== null);
    return h(cTag, { key: `sc-${idx}`, ...safeAttrs }, ...nested);
  };
  const childElems = el.children.map((cid, idx) => renderSvgChild(cid, idx)).filter((x): x is TNode => x !== null);
  return h(
    "svg",
    {
      key,
      "data-iui": "svg",
      viewBox: sanitizeSvgViewBox(strVal(el.props.viewBox, "0 0 100 100")),
      role: "img",
      "aria-label": strVal(el.props.alt),
      style: { width: "100%", height: "auto", display: "block", ...(tokens ? { color: tokens.textPrimary } : {}) },
    },
    ...childElems
  );
}

const SVG_CAMEL_TO_KEBAB: Readonly<Record<string, string>> = {
  strokeWidth: "stroke-width",
  strokeOpacity: "stroke-opacity",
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

export function htmlCreateElement(
  tag: string,
  props: Record<string, unknown> | null,
  ...children: (HtmlNode | string | null | undefined)[]
): HtmlNode {
  const safeTag = SAFE_HTML_ATTR_NAME_RE.test(tag) ? tag.toLowerCase() : "span";
  const attrParts: string[] = [];
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false || k === "key") continue;
      const lowerKey = k.toLowerCase();
      if (
        lowerKey.startsWith("on") ||
        lowerKey === "dangerouslysetinnerhtml" ||
        lowerKey === "href" ||
        lowerKey === "xlink:href" ||
        !SAFE_HTML_ATTR_NAME_RE.test(k)
      ) {
        continue;
      }
      const attrName = SVG_CAMEL_TO_KEBAB[k] ?? k;
      if (lowerKey === "style" && typeof v === "object") {
        const css = Object.entries(v as Record<string, unknown>)
          .filter(([sk, sv]) => sv !== undefined && sv !== null && SAFE_CSS_PROP_NAME_RE.test(sk) && isSafeCssValue(String(sv)))
          .map(([sk, sv]) => `${sk.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${String(sv)}`)
          .join(";");
        if (css) attrParts.push(`style="${escapeHtml(css)}"`);
      } else if (v === true) {
        attrParts.push(escapeHtml(attrName));
      } else {
        attrParts.push(`${escapeHtml(attrName)}="${escapeHtml(String(v))}"`);
      }
    }
  }
  const inner = children
    .filter((c): c is HtmlNode | string => c !== null && c !== undefined)
    .map((c) => (typeof c === "string" ? escapeHtml(c) : c.html))
    .join("");
  const attrStr = attrParts.length > 0 ? " " + attrParts.join(" ") : "";
  if (safeTag === "img" || safeTag === "input" || safeTag === "hr" || safeTag === "br") {
    return { html: `<${safeTag}${attrStr} />` };
  }
  return { html: `<${safeTag}${attrStr}>${inner}</${safeTag}>` };
}
