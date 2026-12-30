import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { validateActionEnvelope, type ActionEnvelope, type VirtualElementNode } from "@intelligent-ui/protocol";
import { resolvedBodyLineHeight, type WebThemeTokens } from "../core/index.js";
import { renderTableElement, type VNodeCreateElement } from "./chart-table.js";
import { resolveUrl } from "./html-serializer.js";
import type { WebRenderConfig } from "./index.js";

type Document = ReturnType<typeof fromMarkdown>;
type Node = Document | Document["children"][number];

// Retain only the parsed source for the lifetime of its owning node. A theme,
// action target or host binding never comes out of this cache.
const docs = new WeakMap<VirtualElementNode, { source: string; tree: Document }>();
const grammar = { extensions: [gfm({ singleTilde: false })], mdastExtensions: [gfmFromMarkdown()] };
function documentFor(element: VirtualElementNode, source: string) {
  const old = docs.get(element);
  if (old?.source === source) return old.tree;
  const tree = fromMarkdown(source, grammar);
  docs.set(element, { source, tree });
  return tree;
}

const units =
  /(?<!\d)(?:[+−±][ \u00a0]\p{Script=Han}{1,2}[ \u00a0]\p{Sc}?\d{1,4}(?!\d)(?:\.\d+)?(?:[ \u00a0]\p{Script=Han}{1,2})?|\d{1,2}:\d{2}\s*[→–—]\s*\d{1,2}:\d{2}|\p{Sc}[ \u00a0]?\d+(?:[,.]\d+)*(?:\/(?:\p{Script=Han}|[a-zA-Z]{1,8}))?|\d+(?:[.,]\d+)*[ \u00a0]\p{Script=Han}{1,2}(?!\p{Script=Han})|\d+(?:[.,]\d+)*[ \u00a0]?(?:km\/h|m\/s|m²|°[CF]|(?:[kmc]?m|kg|g|ms|s|h|MB|GB|TB|kWh|mL|Hz|W|pt|px|USD|EUR|CNY)(?![A-Za-z])))/gu;

export function measuredText<T>(text: string, key: string, h: VNodeCreateElement<T>): (T | string)[] {
  if (!/\d/u.test(text) || text.includes("://")) return [text];
  const spans: (T | string)[] = [];
  let cursor = 0;
  for (const match of text.matchAll(units)) {
    if (match[0].length > 30) continue;
    if (match.index! > cursor) spans.push(text.slice(cursor, match.index));
    spans.push(
      h(
        "span",
        { key: key + "-n" + match.index, style: { whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" } },
        match[0],
      ),
    );
    cursor = match.index! + match[0].length;
  }
  if (cursor < text.length) spans.push(text.slice(cursor));
  return spans;
}

function plain(node: Node): string {
  if ("children" in node) return node.children.map(plain).join("");
  if (node.type === "image") return node.alt ?? "";
  if (node.type === "html") return "";
  return "value" in node ? node.value : "";
}

// The compiler already splits out top-level math and tables. These fragments
// can additionally come from a host fallback, a quote or a nested list.
// Never pass authored HTML, hrefs, or raw component props to the DOM.
export function renderMarkdown<T>(
  element: VirtualElementNode,
  key: string,
  source: string,
  h: VNodeCreateElement<T>,
  tokens: WebThemeTokens,
  config: WebRenderConfig,
): T {
  const root = {
    key,
    "data-iui": "markdown",
    style: {
      fontFamily: tokens.bodyFontFamily,
      fontSize: tokens.bodySize + "px",
      color: tokens.textPrimary,
      lineHeight: resolvedBodyLineHeight(tokens),
      width: "100%",
      minWidth: 0,
      overflowWrap: "anywhere",
      boxSizing: "border-box",
    },
  };
  const gap = tokens.spacing.md + "px";
  const flow = { display: "flex", flexDirection: "column", gap, minWidth: 0 };
  const mono = { fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace", fontSize: "0.9em" };
  const underline = tokens.linkColor ?? tokens.infoColor;
  const muted = tokens.textSecondary;
  const smallSpace = tokens.spacing.xs + "px";
  let tree: Document;
  try {
    tree = documentFor(element, source);
  } catch {
    return h("div", root, source);
  }
  const definitions = new Map(
    tree.children.flatMap((n) => (n.type === "definition" ? [[n.identifier, n.url] as const] : [])),
  );
  function visit(n: Node, path: string, depth = 0): T | string | null {
    if (depth > 48) return "…";
    const children = () =>
      "children" in n ? n.children.map((item, i) => visit(item, path + "-" + i, depth + 1)) : [];
    const props = (style: Record<string, unknown> = {}) => ({ key: path, style });
    switch (n.type) {
      case "root":
        return h("div", { ...root, style: { ...root.style, ...flow } }, ...children());
      case "paragraph":
        return h("p", props({ margin: 0, whiteSpace: "pre-line" }), ...children());
      case "text": {
        const runs = measuredText(n.value, path, h);
        return runs.length === 1 ? runs[0]! : h("span", props(), ...runs);
      }
      case "strong":
        return h("strong", props({ fontWeight: 650 }), ...children());
      case "emphasis":
        return h("em", props(), ...children());
      case "delete":
        return h("del", props(), ...children());
      case "heading":
        return h(
          "h" + n.depth,
          props({
            margin: 0,
            lineHeight: 1.35,
            fontSize:
              ([tokens.title1Size, tokens.title2Size, tokens.title3Size][n.depth - 1] ?? tokens.bodySize) + "px",
            fontFamily: tokens.titleFontFamily,
            fontWeight: 600,
          }),
          ...children(),
        );
      case "blockquote":
        return h(
          "blockquote",
          props({
            ...flow,
            margin: 0,
            paddingInlineStart: gap,
            borderInlineStart: "2px solid " + tokens.separatorColor,
            color: muted,
          }),
          ...children(),
        );
      case "list":
        return h(
          n.ordered ? "ol" : "ul",
          {
            ...props({ paddingInlineStart: "1.5em", margin: 0, display: "grid", gap: smallSpace }),
            start: n.ordered ? n.start : undefined,
          },
          ...children(),
        );
      case "listItem":
        return h(
          "li",
          props({ paddingInlineStart: "0.15em", listStyle: n.checked == null ? undefined : "none" }),
          n.checked == null
            ? null
            : h("input", {
                type: "checkbox",
                checked: n.checked,
                disabled: true,
                style: { float: "inline-start", marginInlineStart: "-1.6em", marginTop: "0.47em" },
              }),
          ...children(),
        );
      case "code":
        return h(
          "pre",
          props({
            ...mono,
            margin: 0,
            padding: gap,
            borderRadius: tokens.radiusMedium + "px",
            background: tokens.cardSoftSurface,
            overflowX: "auto",
            whiteSpace: "pre",
          }),
          h("code", null, n.value),
        );
      case "inlineCode":
        return h(
          "code",
          props({
            ...mono,
            padding: "0.12em 0.32em",
            background: tokens.cardSoftSurface,
            borderRadius: tokens.radiusSmall + "px",
            whiteSpace: "break-spaces",
          }),
          n.value,
        );
      case "thematicBreak":
        return h(
          "hr",
          props({ border: 0, borderTop: "1px solid " + tokens.separatorColor, width: "100%", margin: 0 }),
        );
      case "break":
        return h("br", { key: path });
      case "link":
      case "linkReference": {
        const raw = n.type === "link" ? n.url : definitions.get(n.identifier);
        const url = resolveUrl(raw ?? "", config.baseUrl);
        if (!url) return h("span", props(), ...children());
        const action: ActionEnvelope = { type: "open_url", payload: { url } };
        if (!validateActionEnvelope(action).ok) return h("span", props(), ...children());
        const canOpen = config.onAction || config.emitInteractiveAttributes;
        return h(
          canOpen ? "button" : "span",
          {
            ...props({
              display: "inline",
              whiteSpace: "normal",
              overflowWrap: "anywhere",
              padding: 0,
              margin: 0,
              font: "inherit",
              border: 0,
              background: "transparent",
              color: tokens.textPrimary,
              textDecoration: "underline",
              textDecorationColor: underline,
              textUnderlineOffset: "0.16em",
              cursor: canOpen ? "pointer" : undefined,
              textAlign: "inherit",
            }),
            type: canOpen ? "button" : undefined,
            role: canOpen ? "link" : undefined,
            "data-iui-action": config.emitInteractiveAttributes ? JSON.stringify(action) : undefined,
            onClick: config.onAction ? () => config.onAction?.(action) : undefined,
          },
          ...children(),
        );
      }
      case "table": {
        const [header, ...body] = n.children;
        if (!header) return null;
        const columns = header.children.map((node, i) => ({
          label: plain(node),
          key: "c" + i,
          align: n.align?.[i] ?? "start",
        }));
        const rows = body.map((row) => Object.fromEntries(row.children.map((node, i) => ["c" + i, plain(node)])));
        return renderTableElement({ ...element, type: "table", props: { columns, rows } }, path, h, tokens);
      }
      case "image":
      case "imageReference":
        return n.alt ?? "";
      case "html":
        return /^<br\s*\/?>$/i.test(n.value) ? h("br", { key: path }) : null;
      case "footnoteReference":
        return h("sup", props(), n.label ?? n.identifier);
      case "definition":
        return null;
      default:
        return "children" in n ? h("div", props(flow), ...children()) : null;
    }
  }
  const result = visit(tree, key);
  return result && typeof result !== "string" ? result : h("div", root, result);
}
