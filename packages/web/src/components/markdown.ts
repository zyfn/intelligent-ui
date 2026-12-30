import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { validateActionEnvelope, type ActionEnvelope, type VirtualElementNode } from "@intelligent-ui/protocol";
import { resolvedBodyLineHeight, type WebThemeTokens } from "../core/index.js";
import type { VNodeCreateElement } from "./chart-table.js";
import { resolveUrl } from "./html-serializer.js";
import type { WebRenderConfig } from "./index.js";
import { renderMathElement } from "./math-map.js";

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

const CITATION_REF_RE = /^\d+(?:,\d+)*$/;
const INLINE_MATH_RE = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
const BARE_CITATION_RE = /\[(\d+(?:,\s*\d+)*)\](?!\()/g;

function looksLikeLatex(expr: string): boolean {
  const s = expr.trim();
  if (!s || s.length > 240 || /^\d[\d,.\s]*$/.test(s)) return false;
  return /\\[A-Za-z]+|[_^{}]|[=+\-*/<>±×÷≤≥≠≈]/.test(s);
}

function renderTextWithCitationsAndMath<T>(
  raw: string,
  path: string,
  h: VNodeCreateElement<T>,
  tokens: WebThemeTokens,
  config: WebRenderConfig,
  insideLink: boolean,
): (T | string)[] {
  const parts: (T | string)[] = [];
  const pushPlain = (chunk: string, chunkKey: string) => {
    if (!chunk) return;
    if (insideLink || !chunk.includes("[")) {
      parts.push(...measuredText(chunk, chunkKey, h));
      return;
    }
    let last = 0;
    BARE_CITATION_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = BARE_CITATION_RE.exec(chunk)) !== null) {
      if (m.index > last) parts.push(...measuredText(chunk.slice(last, m.index), `${chunkKey}-p${last}`, h));
      const ref = m[1]!.replace(/\s+/g, "");
      const action: ActionEnvelope = { type: "open_citation", payload: { ref } };
      const canAct = Boolean(config.onAction || config.emitInteractiveAttributes);
      parts.push(
        h(
          canAct ? "button" : "span",
          {
            key: `${chunkKey}-cit${m.index}`,
            type: canAct ? "button" : undefined,
            "data-iui": "citation",
            "data-ref": ref,
            ...(config.emitInteractiveAttributes ? { "data-iui-action": JSON.stringify(action) } : {}),
            onClick: config.onAction
              ? (ev?: { stopPropagation?: () => void }) => {
                  ev?.stopPropagation?.();
                  config.onAction?.(action);
                }
              : undefined,
            style: {
              display: "inline-flex",
              alignItems: "center",
              verticalAlign: "baseline",
              fontSize: `${Math.max(10, tokens.microSize)}px`,
              lineHeight: 1.2,
              padding: "1px 5px",
              marginInline: "2px",
              borderRadius: "999px",
              border: "none",
              background: tokens.cardSoftSurface,
              color: tokens.textSecondary,
              cursor: canAct ? "pointer" : undefined,
              whiteSpace: "nowrap",
              fontVariantNumeric: "tabular-nums",
            },
          },
          ref,
        ),
      );
      last = m.index + m[0].length;
    }
    if (last < chunk.length) parts.push(...measuredText(chunk.slice(last), `${chunkKey}-t`, h));
  };

  if (!raw.includes("$")) {
    pushPlain(raw, path);
    return parts;
  }
  let cursor = 0;
  INLINE_MATH_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_MATH_RE.exec(raw)) !== null) {
    const isBlock = match[1] !== undefined;
    const rawInline = match[2];
    const formula = (match[1] ?? rawInline ?? "").trim();
    if (!isBlock && (rawInline === undefined || /^\s|\s$/.test(rawInline) || !looksLikeLatex(formula))) {
      // Do not swallow the closing `$` — it may open a genuine `$...$` formula after a currency amount.
      INLINE_MATH_RE.lastIndex = match.index + match[0].length - 1;
      continue;
    }
    if (match.index > cursor) pushPlain(raw.slice(cursor, match.index), `${path}-m${cursor}`);
    parts.push(
      renderMathElement(
        { kind: "element", id: -1, type: "math", props: { value: formula, block: isBlock }, children: [], parentId: null },
        `${path}-math${match.index}`,
        h,
        tokens,
      ),
    );
    cursor = match.index + match[0].length;
  }
  if (cursor < raw.length) pushPlain(raw.slice(cursor), `${path}-tail`);
  return parts;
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
  function visit(n: Node, path: string, depth = 0, insideLink = false): T | string | null {
    if (depth > 48) return "…";
    const children = (childInsideLink = insideLink) =>
      "children" in n ? n.children.map((item, i) => visit(item, path + "-" + i, depth + 1, childInsideLink)) : [];
    const props = (style: Record<string, unknown> = {}) => ({ key: path, style });
    switch (n.type) {
      case "root":
        return h("div", { ...root, style: { ...root.style, ...flow } }, ...children());
      case "paragraph":
        return h("p", props({ margin: 0, whiteSpace: "pre-line" }), ...children());
      case "text": {
        const runs = renderTextWithCitationsAndMath(n.value, path, h, tokens, config, insideLink);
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
                key: `${path}-cb`,
                type: "checkbox",
                checked: n.checked,
                readOnly: true,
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
        const raw = (n.type === "link" ? n.url : definitions.get(n.identifier)) ?? "";
        const trimmedRaw = raw.trim();
        let action: ActionEnvelope | null = null;
        if (trimmedRaw.toLowerCase().startsWith("iui-citation://")) {
          const ref = trimmedRaw.slice("iui-citation://".length).trim();
          if (CITATION_REF_RE.test(ref)) {
            action = { type: "open_citation", payload: { ref } };
          }
        } else {
          const url = resolveUrl(trimmedRaw, config.baseUrl);
          if (url) {
            const candidate: ActionEnvelope = { type: "open_url", payload: { url } };
            if (validateActionEnvelope(candidate).ok) action = candidate;
          }
        }
        if (!action) return h("span", props(), ...children(true));
        const resolvedAction = action;
        const canOpen = Boolean(config.onAction || config.emitInteractiveAttributes);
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
            "data-iui-action": config.emitInteractiveAttributes ? JSON.stringify(resolvedAction) : undefined,
            onClick: config.onAction
              ? (ev?: { stopPropagation?: () => void }) => {
                  ev?.stopPropagation?.();
                  config.onAction?.(resolvedAction);
                }
              : undefined,
          },
          ...children(true),
        );
      }
      case "table": {
        const [header, ...body] = n.children;
        if (!header) return null;
        const gridLine = "0.5px solid " + tokens.tableGridColor;
        const alignFor = (idx: number) =>
          n.align?.[idx] === "right" ? "right" : n.align?.[idx] === "center" ? "center" : "left";
        const cellStyle = (isHeader: boolean, idx: number): Record<string, unknown> => ({
          textAlign: alignFor(idx),
          padding: "9px 10px",
          verticalAlign: "top",
          fontVariantNumeric: "tabular-nums",
          color: isHeader ? tokens.textSecondary : tokens.textPrimary,
          fontWeight: isHeader ? 600 : idx === 0 && header.children.length > 1 ? 500 : 400,
          borderBottom: gridLine,
          background: isHeader ? tokens.tableHeaderSurface : tokens.cardSurface,
        });
        return h(
          "div",
          {
            key: path,
            "data-iui": "table",
            tabIndex: 0,
            style: {
              overflowX: "auto",
              minWidth: 0,
              width: "100%",
              boxSizing: "border-box",
              borderRadius: tokens.radiusTable + "px",
              background: tokens.cardSurface,
              border: gridLine,
            },
          },
          h(
            "table",
            { style: { width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: tokens.captionSize + "px" } },
            h(
              "thead",
              null,
              h(
                "tr",
                null,
                ...header.children.map((cellNode, i) =>
                  h(
                    "th",
                    { key: `th-${i}`, scope: "col", style: cellStyle(true, i) },
                    ...cellNode.children.map((c, ci) => visit(c, `${path}-h${i}-${ci}`, depth + 2, insideLink)),
                  ),
                ),
              ),
            ),
            h(
              "tbody",
              null,
              ...body.map((rowNode, rIdx) =>
                h(
                  "tr",
                  { key: `tr-${rIdx}` },
                  ...header.children.map((_, cIdx) => {
                    const cellNode = rowNode.children[cIdx];
                    const isRowHead = cIdx === 0 && header.children.length > 1;
                    return h(
                      isRowHead ? "th" : "td",
                      { key: `td-${cIdx}`, scope: isRowHead ? "row" : undefined, style: cellStyle(false, cIdx) },
                      ...(cellNode
                        ? cellNode.children.map((c, ci) => visit(c, `${path}-r${rIdx}c${cIdx}-${ci}`, depth + 2, insideLink))
                        : []),
                    );
                  }),
                ),
              ),
            ),
          ),
        );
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
