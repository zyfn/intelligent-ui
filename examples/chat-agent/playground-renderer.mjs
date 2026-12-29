/**
 * Interactive server-side HTML renderer for the built-in Web Playground (`POST /api/render-html`).
 *
 * Production Web apps typically run `@intelligent-ui/web` directly in a browser Worker without
 * keeping per-program controllers on the API server.
 */
import { isCallbackHandle } from "@intelligent-ui/protocol";
import {
  DARK_WEB_THEME_TOKENS,
  DEFAULT_WEB_THEME_TOKENS,
  parseDeclarativeAction,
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
  fillOpacity: "fill-opacity",
  textAnchor: "text-anchor",
  dominantBaseline: "dominant-baseline",
  fontSize: "font-size",
  fontWeight: "font-weight",
};

function isSafeStyleValue(raw) {
  return !/[;{}]|url\s*\(|expression\s*\(|javascript:/i.test(String(raw));
}

export function renderInteractivePlaygroundHtml(store, isDark = false) {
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
          const rewritten = val.replace(/^https:\/\/gallery\.intelligent-ui\.local\/media\/([a-z0-9-]+)$/i, "/media/$1.svg");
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
    if (safeTag === "img" || safeTag === "input" || safeTag === "hr") {
      return { html: `<${safeTag}${attrStr} />` };
    }
    return { html: `<${safeTag}${attrStr}>${inner}</${safeTag}>` };
  };

  const baseHtml = renderStoreToVNode(
    store,
    (tag, props, ...children) => createNode(tag, props, ...children),
    { tokens: isDark ? DARK_WEB_THEME_TOKENS : DEFAULT_WEB_THEME_TOKENS }
  ).html;
  const buttonAnnotations = [];
  const inputAnnotations = [];
  const selectAnnotations = [];
  const textareaAnnotations = [];
  const pressableAnnotations = [];

  const walk = (id) => {
    const node = store.getNode(id);
    if (!node || node.kind !== "element") return;
    if (node.type === "button") {
      const cb = isCallbackHandle(node.props.onClick) ? node.props.onClick.$cb : undefined;
      const action = parseDeclarativeAction(node.props.action) ?? undefined;
      buttonAnnotations.push({ cb, action });
    } else if (node.type === "tabs" || node.type === "radio-group") {
      const cb = isCallbackHandle(node.props.onChange) ? node.props.onChange.$cb : undefined;
      const opts = Array.isArray(node.props.options) ? node.props.options : [];
      for (const opt of opts) {
        buttonAnnotations.push({ cb, args: [String(opt?.value ?? "")] });
      }
    } else if (node.type === "map") {
      const cb = isCallbackHandle(node.props.onMarkerClick) ? node.props.onMarkerClick.$cb : undefined;
      const markers = Array.isArray(node.props.markers) ? node.props.markers : [];
      for (let i = 0; i < markers.length; i++) {
        const m = markers[i];
        if (!m || typeof m !== "object" || !Number.isFinite(Number(m.lat)) || !Number.isFinite(Number(m.lng))) continue;
        buttonAnnotations.push({ cb, args: [String(m.id ?? `pin-${i + 1}`)] });
      }
    } else if (
      node.type === "slider" ||
      node.type === "input" ||
      node.type === "checkbox" ||
      node.type === "date-picker"
    ) {
      const cb = isCallbackHandle(node.props.onChange) ? node.props.onChange.$cb : undefined;
      inputAnnotations.push({ cb });
    } else if (node.type === "select") {
      const cb = isCallbackHandle(node.props.onChange) ? node.props.onChange.$cb : undefined;
      selectAnnotations.push({ cb });
    } else if (node.type === "textarea") {
      const cb = isCallbackHandle(node.props.onChange) ? node.props.onChange.$cb : undefined;
      textareaAnnotations.push({ cb });
    } else if (node.type === "pressable") {
      const cb = isCallbackHandle(node.props.onClick) ? node.props.onClick.$cb : undefined;
      const action = parseDeclarativeAction(node.props.action) ?? undefined;
      pressableAnnotations.push({ cb, action });
    }
    for (const cid of node.children) walk(cid);
  };
  for (const rid of store.rootIds) walk(rid);

  let btnIdx = 0;
  let inpIdx = 0;
  let selIdx = 0;
  let taIdx = 0;
  let pressIdx = 0;
  return baseHtml
    .replace(/<button\b([^>]*)>/g, (match, attrs) => {
      const meta = buttonAnnotations[btnIdx++];
      if (!meta) return match;
      let extra = "";
      if (meta.cb !== undefined) {
        extra += ` data-iui-cb="${meta.cb}"`;
        if (meta.args) extra += ` data-iui-args="${escapeHtml(JSON.stringify(meta.args))}"`;
      } else if (meta.action) {
        extra += ` data-iui-action="${escapeHtml(JSON.stringify(meta.action))}"`;
      }
      return `<button${attrs}${extra}>`;
    })
    .replace(/<input\b/g, (match) => {
      const meta = inputAnnotations[inpIdx++];
      if (!meta || meta.cb === undefined) return match;
      return `${match} data-iui-cb="${meta.cb}"`;
    })
    .replace(/<select\b/g, (match) => {
      const meta = selectAnnotations[selIdx++];
      if (!meta || meta.cb === undefined) return match;
      return `${match} data-iui-cb="${meta.cb}"`;
    })
    .replace(/<textarea\b/g, (match) => {
      const meta = textareaAnnotations[taIdx++];
      if (!meta || meta.cb === undefined) return match;
      return `${match} data-iui-cb="${meta.cb}"`;
    })
    .replace(/<div\b([^>]*data-iui="pressable"[^>]*)>/g, (match, attrs) => {
      const meta = pressableAnnotations[pressIdx++];
      if (!meta) return match;
      let extra = "";
      if (meta.cb !== undefined) extra += ` data-iui-cb="${meta.cb}"`;
      else if (meta.action) extra += ` data-iui-action="${escapeHtml(JSON.stringify(meta.action))}"`;
      return `<div${attrs}${extra}>`;
    });
}
