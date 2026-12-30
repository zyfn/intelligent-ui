/**
 * Stage 2 Two-Stage Sentinel + CommonMark/GFM AST Fusion Preprocessor (modeled 1:1 after DIL's `ukeM` + `aEi0`):
 *
 * 1. Extracts genuine top-level JS/ESM declarations (`export const x = signal(...)`, `const data = [...]`,
 *    helper functions, and explicit security-sensitive statements) without misidentifying math equations
 *    like `p(h) = p_0 \exp(...)` as JS calls.
 * 2. Replaces embedded JSX elements (`<Card />`, `<HostComponent />`, `<Badge>`, etc.),
 *    LaTeX math (`$$...$$`, `\[...\]`, `\(...\)`, unambiguous `$...$`), and reactive `{expr}` / `{{expr}}`
 *    interpolations with private-use Unicode sentinels (`\uE000DIL<id>\uE001`).
 * 3. Parses the sentinel-protected Markdown prose with standard `mdast-util-from-markdown` + GFM
 *    (`micromark-extension-gfm` + `mdast-util-gfm`) into a real `mdast` tree (`heading`, `paragraph`,
 *    `blockquote`, `thematicBreak`, `code`, `list`, `table`).
 * 4. Fuses sentinels back into their exact positions, automatically splitting paragraphs around
 *    block-level JSX components so adjacent `<Card />` / `<HostComponent />` tags are never
 *    swallowed as plain text, and compiling GFM pipe tables into `<Table>` with clean rich cells.
 */
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import {
  consumeAndNormalizeJsxSubtree,
  consumeBalancedBracesWithJsxNormalize,
  normalizeJsxInJsSource,
  scanJsDelimiters,
  scanJsxTagHeader,
} from "./mdx-scanner.js";
import {
  buildQuotedMarkdownJsx,
  dedupeAdjacentDisplayMathBlocks,
  escapeTemplateChunk,
  extractDeclaredIdentifiers,
  extractReadableJsxText,
  isLikelyInlineLatex,
  startsWithProse,
  renderInlinePartsAsJsxChildren,
  sanitizeMarkdownHtmlFragment,
  scanMalformedHtmlInMarkdown,
} from "./mdx-inline-helpers.js";
import { normalizeStructuralJsxShorthands } from "./mdx-shorthands.js";

const JS_STATEMENT_START_RE =
  /^(?:export\b|import\b|const\b|let\b|var\b|function\b|async\s+function\b|class\b|if\s*\(|for\s*\(|while\s*\(|do\b|switch\s*\(|try\b|return\b|throw\b|debugger\b|with\s*\(|\/\/|\/\*)/;

const EXPLICIT_SECURITY_CALL_RE =
  /^(?:eval|Function|AsyncFunction|GeneratorFunction|AsyncGeneratorFunction|fetch|setTimeout|setInterval|setImmediate|queueMicrotask)\s*\(|^(?:globalThis|window|document|process|self|Reflect|Proxy|XMLHttpRequest|WebSocket)\b/;

const INLINE_JSX_TAGS = new Set([
  "Text",
  "text",
  "Badge",
  "badge",
  "Icon",
  "icon",
  "Button",
  "button",
  "Math",
  "math",
]);

const SAFE_GLOBAL_EXPR_ROOTS = new Set([
  "Math",
  "Number",
  "String",
  "Array",
  "Object",
  "Intl",
  "JSON",
  "Boolean",
]);

function isLikelyJsStatementStart(trimmed: string): boolean {
  return (!startsWithProse(trimmed) && JS_STATEMENT_START_RE.test(trimmed)) || EXPLICIT_SECURITY_CALL_RE.test(trimmed);
}

type SentinelItem =
  | { readonly kind: "jsx"; readonly jsx: string; readonly isBlock: boolean }
  | { readonly kind: "expr"; readonly expr: string; readonly isBlock: boolean };

const SENTINEL_SPLIT_RE = /(\ue000DIL\d+\ue001)/g;

/**
 * Replaces JSX elements, LaTeX math (`$$...$$`, `\[...\]`, `\(...\)`, unambiguous `$...$`),
 * and scoped `{expr}` / `{{expr}}` interpolations inside a Markdown region with `\uE000DIL<k>\uE001`,
 * while preserving fenced code blocks and inline backtick code spans untouched.
 */
function tokenizeMarkdownWithSentinels(
  src: string,
  declaredIds: ReadonlySet<string>
): { readonly text: string; readonly sentinels: Map<string, SentinelItem> } {
  const sentinels = new Map<string, SentinelItem>();
  let nextId = 0;
  const alloc = (item: SentinelItem): string => {
    const token = `\ue000DIL${nextId++}\ue001`;
    sentinels.set(token, item);
    return item.isBlock ? `\n\n${token}\n\n` : token;
  };

  let out = "";
  let i = 0;
  const len = src.length;

  while (i < len) {
    const atLineStart = i === 0 || src[i - 1] === "\n";

    // 1. Fenced code block (` ```...``` ` or ` ~~~...~~~ `) at line start
    if (atLineStart) {
      const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(src.slice(i));
      if (fenceMatch) {
        const marker = fenceMatch[1]!;
        const ch = marker[0]!;
        const mLen = marker.length;
        const bodyStart = i + fenceMatch[0].length;
        const closeRe = new RegExp(`^[ \\t]{0,3}${ch}{${mLen},}[ \\t]*(?:\\n|$)`, "m");
        const closeMatch = closeRe.exec(src.slice(bodyStart));
        const end = closeMatch ? bodyStart + closeMatch.index + closeMatch[0].length : len;
        out += src.slice(i, end);
        i = end;
        continue;
      }
    }

    const ch = src[i]!;

    // 2. Inline code span (`` `...` ``)
    if (ch === "`") {
      const ticks = /^`+/.exec(src.slice(i))![0];
      const close = src.indexOf(ticks, i + ticks.length);
      if (close !== -1) {
        out += src.slice(i, close + ticks.length);
        i = close + ticks.length;
        continue;
      }
    }

    // 3. Escaped characters (`\$`, `\{`, `\<`, etc.)
    if (ch === "\\" && i + 1 < len) {
      const next = src[i + 1]!;
      // Display math `\[ ... \]`
      if (next === "[") {
        const close = src.indexOf("\\]", i + 2);
        if (close !== -1) {
          const val = src.slice(i + 2, close).trim();
          if (val.length > 0) {
            out += alloc({
              kind: "jsx",
              jsx: `<Math block={true} value={${JSON.stringify(val)}} />`,
              isBlock: true,
            });
            i = close + 2;
            continue;
          }
        }
      }
      // Inline math `\( ... \)`
      if (next === "(") {
        const close = src.indexOf("\\)", i + 2);
        if (close !== -1) {
          const val = src.slice(i + 2, close).trim();
          if (val.length > 0) {
            out += alloc({
              kind: "jsx",
              jsx: `<Math block={false} value={${JSON.stringify(val)}} />`,
              isBlock: false,
            });
            i = close + 2;
            continue;
          }
        }
      }
      out += src.slice(i, i + 2);
      i += 2;
      continue;
    }

    // 4. Display math `$$ ... $$` and unambiguous inline LaTeX `$ ... $`
    if (ch === "$") {
      if (src[i + 1] === "$") {
        const close = src.indexOf("$$", i + 2);
        if (close !== -1) {
          const val = src.slice(i + 2, close).trim();
          if (val.length > 0) {
            out += alloc({
              kind: "jsx",
              jsx: `<Math block={true} value={${JSON.stringify(val)}} />`,
              isBlock: true,
            });
            i = close + 2;
            continue;
          }
        }
      } else {
        const lineEnd = src.indexOf("\n", i + 1);
        const bound = lineEnd === -1 ? len : lineEnd;
        let close = i + 1;
        let found = -1;
        while (close < bound) {
          if (src[close] === "\\") {
            close += 2;
            continue;
          }
          if (src[close] === "$") {
            found = close;
            break;
          }
          close += 1;
        }
        if (found !== -1) {
          const formula = src.slice(i + 1, found);
          if (isLikelyInlineLatex(formula)) {
            out += alloc({
              kind: "jsx",
              jsx: `<Math block={false} value={${JSON.stringify(formula)}} />`,
              isBlock: false,
            });
            i = found + 1;
            continue;
          }
        }
      }
    }

    // 5. Embedded JSX element (`<Card ... />`, `<HostComponent ... />`, `<Badge>...</Badge>`, `<br/>`)
    if (ch === "<") {
      const htmlScan = scanMalformedHtmlInMarkdown(src, i);
      if (htmlScan) {
        out += htmlScan.replacement;
        i = htmlScan.endIdx;
        continue;
      }
      const hdr = scanJsxTagHeader(src, i);
      if (hdr && !hdr.isClosing) {
        if (hdr.rawName === "br" || hdr.rawName === "BR") {
          out += "\n";
          i = hdr.endIdx;
          continue;
        }
        const sub = consumeAndNormalizeJsxSubtree(src, i);
        if (sub) {
          const isInline = INLINE_JSX_TAGS.has(sub.rootTag) && !sub.jsx.includes("\n");
          out += alloc({
            kind: "jsx",
            jsx: sub.jsx,
            isBlock: !isInline,
          });
          i = sub.endIdx;
          continue;
        }
      }
    }

    // 6. Top-level or inline `{expr}` / `{{expr}}` interpolation
    if (ch === "{") {
      let depth = 1;
      let j = i + 1;
      let quote: string | null = null;
      while (j < len && depth > 0) {
        const c = src[j]!;
        if (quote) {
          if (c === "\\") j += 2;
          else {
            if (c === quote) quote = null;
            j += 1;
          }
          continue;
        }
        if (c === "'" || c === '"' || c === "`") {
          quote = c;
          j += 1;
          continue;
        }
        if (c === "{") depth += 1;
        else if (c === "}") depth -= 1;
        j += 1;
      }
      if (depth === 0) {
        let expr = src.slice(i + 1, j - 1).trim();
        if (expr.startsWith("{") && expr.endsWith("}")) {
          const inner = expr.slice(1, -1).trim();
          if (inner.length > 0 && !inner.includes("\n")) expr = inner;
        }
        const containsJsx = /<[A-Za-z>]/.test(expr);
        const rootMatch = expr.match(/^[!(+\-\s]*([A-Za-z_$][A-Za-z0-9_$]*)/);
        const rootId = rootMatch?.[1];
        if (containsJsx && atLineStart) {
          const normalized = normalizeJsxInJsSource(`{${expr}}`);
          out += alloc({ kind: "jsx", jsx: normalized, isBlock: true });
          i = j;
          continue;
        }
        if (
          expr.length > 0 &&
          !expr.includes("\n") &&
          rootId &&
          (declaredIds.has(rootId) || SAFE_GLOBAL_EXPR_ROOTS.has(rootId))
        ) {
          out += alloc({ kind: "expr", expr, isBlock: false });
          i = j;
          continue;
        }
      }
    }

    out += ch;
    i += 1;
  }

  return { text: out, sentinels };
}

interface MdastNode {
  type: string;
  depth?: number;
  ordered?: boolean | null;
  start?: number | null;
  checked?: boolean | null;
  lang?: string | null;
  value?: string;
  url?: string;
  alt?: string | null;
  align?: Array<"left" | "right" | "center" | null>;
  children?: MdastNode[];
}

/**
 * Serializes mdast inline phrasing nodes back into clean Markdown text (preserving `**bold**`,
 * `*italic*`, `` `code` ``, `~~strike~~`, `[label](url)`, and converting `<br>` to `\n`),
 * then compiles any `\uE000DIL` expression sentinels into a JS template literal or JSON string!
 */
function serializePhrasingToJsExpr(
  nodes: readonly MdastNode[],
  sentinels: ReadonlyMap<string, SentinelItem>
): { readonly jsExpr: string; readonly hasJsxSentinel: boolean; readonly inlineParts: Array<{ kind: "str"; val: string } | { kind: "jsx"; code: string }> } {
  let mdText = "";
  const walk = (list: readonly MdastNode[]) => {
    for (const n of list) {
      switch (n.type) {
        case "text":
          mdText += n.value ?? "";
          break;
        case "strong":
          mdText += "**";
          walk(n.children ?? []);
          mdText += "**";
          break;
        case "emphasis":
          mdText += "*";
          walk(n.children ?? []);
          mdText += "*";
          break;
        case "delete":
          mdText += "~~";
          walk(n.children ?? []);
          mdText += "~~";
          break;
        case "inlineCode":
          mdText += `\`${n.value ?? ""}\``;
          break;
        case "break":
          mdText += "\n";
          break;
        case "link":
          mdText += "[";
          walk(n.children ?? []);
          mdText += `](${n.url ?? ""})`;
          break;
        case "image":
          mdText += n.alt ? `[${n.alt}]` : "";
          break;
        case "html":
          mdText += sanitizeMarkdownHtmlFragment(n.value ?? "");
          break;
        default:
          if (n.children) walk(n.children);
          else if (n.value) mdText += n.value;
          break;
      }
    }
  };
  walk(nodes);

  const chunks = mdText.split(SENTINEL_SPLIT_RE).filter((s) => s.length > 0);
  let hasExpr = false;
  let hasJsxSentinel = false;
  let plainOut = "";
  let tpl = "";
  const inlineParts: Array<{ kind: "str"; val: string } | { kind: "jsx"; code: string }> = [];

  for (const chunk of chunks) {
    const item = sentinels.get(chunk);
    if (!item) {
      plainOut += chunk;
      tpl += escapeTemplateChunk(chunk);
      inlineParts.push({ kind: "str", val: chunk });
    } else if (item.kind === "expr") {
      hasExpr = true;
      tpl += `\${${item.expr}}`;
      inlineParts.push({ kind: "jsx", code: `{${item.expr}}` });
    } else {
      hasJsxSentinel = true;
      const readable = extractReadableJsxText(item.jsx);
      plainOut += readable;
      tpl += escapeTemplateChunk(readable);
      inlineParts.push({ kind: "jsx", code: item.jsx });
    }
  }

  const jsExpr = hasExpr ? `\`${tpl}\`` : JSON.stringify(plainOut);
  return { jsExpr, hasJsxSentinel, inlineParts };
}

function compileMdastNodesToJsxBlocks(
  nodes: readonly MdastNode[],
  sentinels: ReadonlyMap<string, SentinelItem>
): string[] {
  const blocks: string[] = [];

  for (const node of nodes) {
    switch (node.type) {
      case "heading": {
        const level = Math.min(Math.max(node.depth ?? 2, 1), 3);
        const ser = serializePhrasingToJsExpr(node.children ?? [], sentinels);
        if (ser.hasJsxSentinel) {
          blocks.push(`<Title level={${level}}>${renderInlinePartsAsJsxChildren(ser.inlineParts)}</Title>`);
        } else {
          blocks.push(`<Title level={${level}}>{${ser.jsExpr}}</Title>`);
        }
        break;
      }

      case "thematicBreak":
        blocks.push("<Divider />");
        break;

      case "code": {
        const lang = node.lang ? node.lang.trim() : "";
        const fenced = `\`\`\`${lang}\n${node.value ?? ""}\n\`\`\``;
        blocks.push(`<Markdown>{${JSON.stringify(fenced)}}</Markdown>`);
        break;
      }

      case "table": {
        const rowsNodes = node.children ?? [];
        if (rowsNodes.length === 0) break;
        const headerCells = rowsNodes[0]?.children ?? [];
        const aligns = node.align ?? [];
        const colEntries = headerCells.map((cell, idx) => {
          const alignRaw = aligns[idx];
          const align = alignRaw === "right" ? "end" : alignRaw === "center" ? "center" : "start";
          const ser = serializePhrasingToJsExpr(cell.children ?? [], sentinels);
          return `{ key: ${JSON.stringify(`c${idx}`)}, label: ${ser.jsExpr}, align: ${JSON.stringify(align)} }`;
        });
        const rowEntries = rowsNodes.slice(1).map((rNode) => {
          const cells = rNode.children ?? [];
          const props = headerCells.map((_, idx) => {
            const cell = cells[idx];
            const ser = cell ? serializePhrasingToJsExpr(cell.children ?? [], sentinels) : { jsExpr: '""' };
            return `${JSON.stringify(`c${idx}`)}: ${ser.jsExpr}`;
          });
          return `{ ${props.join(", ")} }`;
        });
        blocks.push(`<Table columns={[${colEntries.join(", ")}]} rows={[${rowEntries.join(", ")}]} dividers={true} />`);
        break;
      }

      case "paragraph": {
        const children = node.children ?? [];
        // Check if paragraph is purely a single block JSX sentinel
        if (children.length === 1 && children[0]?.type === "text") {
          const trimmed = (children[0].value ?? "").trim();
          const item = sentinels.get(trimmed);
          if (item && item.kind === "jsx") {
            blocks.push(item.jsx);
            break;
          }
        }
        const ser = serializePhrasingToJsExpr(children, sentinels);
        if (ser.hasJsxSentinel) {
          // Separate any block-level JSX sentinels from inline content
          let inlineAcc: Array<{ kind: "str"; val: string } | { kind: "jsx"; code: string }> = [];
          const flushInline = () => {
            if (inlineAcc.length === 0) return;
            const onlyWs = inlineAcc.every((p) => p.kind === "str" && p.val.trim().length === 0);
            if (!onlyWs) {
              blocks.push(`<Text>${renderInlinePartsAsJsxChildren(inlineAcc)}</Text>`);
            }
            inlineAcc = [];
          };
          for (const part of ser.inlineParts) {
            if (part.kind === "jsx") {
              // Check if this JSX code matches a block sentinel
              let isBlockJsx = false;
              for (const s of sentinels.values()) {
                if (s.kind === "jsx" && s.jsx === part.code && s.isBlock) {
                  isBlockJsx = true;
                  break;
                }
              }
              if (isBlockJsx) {
                flushInline();
                blocks.push(part.code);
                continue;
              }
            }
            inlineAcc.push(part);
          }
          flushInline();
        } else {
          blocks.push(`<Markdown>{${ser.jsExpr}}</Markdown>`);
        }
        break;
      }

      case "list": {
        const items = node.children ?? [];
        const mdLines: string[] = [];
        let hasComplexChild = false;
        items.forEach((li, idx) => {
          const prefix = node.ordered ? `${(node.start ?? 1) + idx}. ` : "- ";
          const checkPrefix = li.checked === true ? "[x] " : li.checked === false ? "[ ] " : "";
          const liChildren = li.children ?? [];
          if (liChildren.length === 1 && liChildren[0]?.type === "paragraph") {
            const ser = serializePhrasingToJsExpr(liChildren[0].children ?? [], sentinels);
            if (!ser.hasJsxSentinel) {
              mdLines.push({ prefix: prefix + checkPrefix, jsExpr: ser.jsExpr } as unknown as string);
              return;
            }
          }
          hasComplexChild = true;
        });

        if (!hasComplexChild && mdLines.length > 0) {
          const entries = mdLines as unknown as Array<{ prefix: string; jsExpr: string }>;
          const anyTemplate = entries.some((e) => e.jsExpr.startsWith("`"));
          if (!anyTemplate) {
            const joined = entries.map((e) => e.prefix + (JSON.parse(e.jsExpr) as string)).join("\n");
            blocks.push(`<Markdown>{${JSON.stringify(joined)}}</Markdown>`);
          } else {
            const tplLines = entries.map((e) => {
              const body = e.jsExpr.startsWith("`") ? e.jsExpr.slice(1, -1) : escapeTemplateChunk(JSON.parse(e.jsExpr) as string);
              return escapeTemplateChunk(e.prefix) + body;
            });
            blocks.push(`<Markdown>{\`${tplLines.join("\n")}\`}</Markdown>`);
          }
        } else {
          items.forEach((li, idx) => {
            const marker = node.ordered ? `${(node.start ?? 1) + idx}. ` : "• ";
            const liBlocks = compileMdastNodesToJsxBlocks(li.children ?? [], sentinels);
            if (liBlocks.length > 0 && liBlocks[0]!.startsWith("<Text>")) {
              liBlocks[0] = `<Text>{${JSON.stringify(marker)}}${liBlocks[0]!.slice(6)}`;
            }
            blocks.push(...liBlocks);
          });
        }
        break;
      }

      case "blockquote": {
        const inner = node.children ?? [];
        const quotedBlocks: Array<{ isTemplate: boolean; body: string }> = [];
        let canPreserveCommonMark = inner.length > 0;
        for (const child of inner) {
          if (child.type === "paragraph") {
            const ser = serializePhrasingToJsExpr(child.children ?? [], sentinels);
            if (ser.hasJsxSentinel) {
              canPreserveCommonMark = false;
              break;
            }
            const isTemplate = ser.jsExpr.startsWith("`");
            const body = isTemplate ? ser.jsExpr.slice(1, -1) : (JSON.parse(ser.jsExpr) as string);
            quotedBlocks.push({ isTemplate, body });
          } else if (child.type === "list") {
            const listItems = child.children ?? [];
            const itemEntries: Array<{ isTemplate: boolean; line: string }> = [];
            for (let liIdx = 0; liIdx < listItems.length; liIdx++) {
              const li = listItems[liIdx]!;
              const liKids = li.children ?? [];
              if (liKids.length !== 1 || liKids[0]?.type !== "paragraph") {
                canPreserveCommonMark = false;
                break;
              }
              const ser = serializePhrasingToJsExpr(liKids[0].children ?? [], sentinels);
              if (ser.hasJsxSentinel) {
                canPreserveCommonMark = false;
                break;
              }
              const prefix = child.ordered ? `${(child.start ?? 1) + liIdx}. ` : "- ";
              const checkPrefix = li.checked === true ? "[x] " : li.checked === false ? "[ ] " : "";
              const isTemplate = ser.jsExpr.startsWith("`");
              const body = isTemplate ? ser.jsExpr.slice(1, -1) : (JSON.parse(ser.jsExpr) as string);
              itemEntries.push({
                isTemplate,
                line: (isTemplate ? escapeTemplateChunk(prefix + checkPrefix) : prefix + checkPrefix) + body,
              });
            }
            if (!canPreserveCommonMark) break;
            const anyListTpl = itemEntries.some((e) => e.isTemplate);
            const listBody = itemEntries
              .map((e) => (anyListTpl && !e.isTemplate ? escapeTemplateChunk(e.line) : e.line))
              .join("\n");
            quotedBlocks.push({ isTemplate: anyListTpl, body: listBody });
          } else {
            canPreserveCommonMark = false;
            break;
          }
        }
        if (canPreserveCommonMark && quotedBlocks.length > 0) {
          blocks.push(buildQuotedMarkdownJsx(quotedBlocks));
        } else {
          const sub = compileMdastNodesToJsxBlocks(inner, sentinels);
          if (sub.length > 0) {
            blocks.push(`<Card variant="soft">\n${sub.join("\n")}\n</Card>`);
          }
        }
        break;
      }

      case "html": {
        const raw = (node.value ?? "").trim();
        if (/^<hr\s*\/?>$/i.test(raw)) blocks.push("<Divider />");
        else if (raw.length > 0 && !/^<br\s*\/?>$/i.test(raw)) {
          const cleaned = sanitizeMarkdownHtmlFragment(raw).trim();
          if (cleaned.length > 0) {
            blocks.push(`<Markdown>{${JSON.stringify(cleaned)}}</Markdown>`);
          }
        }
        break;
      }

      default:
        break;
    }
  }

  return blocks;
}

export interface MdxPreprocessResult {
  readonly code: string;
  readonly hadMarkdownProse: boolean;
}

/**
 * Converts mixed Markdown + LaTeX + JSX Restricted MDX into normalized Restricted JS + JSX.
 * Pure JS+JSX documents (with zero Markdown prose) still pass through Stage-1 JSX normalization
 * (benign HTML/chart aliases, bare `>` escaping, unclosed tag repair) while preserving exact structure.
 */
export function preprocessRestrictedMdx(source: string): MdxPreprocessResult {
  const sanitizedSource = normalizeStructuralJsxShorthands(
    source.replace(/<[\u200B-\u200D\uFEFF]+(?=[/A-Za-z>])/g, "<")
  );
  const lines = sanitizedSource.split(/\r\n|\n|\r/);
  const jsBlocks: string[] = [];
  const rawRegions: Array<{ kind: "jsx"; code: string } | { kind: "md"; text: string }> = [];

  let i = 0;
  let mdAcc: string[] = [];
  const flushMd = () => {
    if (mdAcc.length > 0) {
      const joined = mdAcc.join("\n");
      if (joined.trim().length > 0) {
        rawRegions.push({ kind: "md", text: joined });
      }
      mdAcc = [];
    }
  };

  while (i < lines.length) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();

    // 1. Protect Markdown fenced code blocks (` ```lang ... ``` ` / ` ~~~...~~~ `) first!
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(rawLine);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      const fChar = marker[0]!;
      const fLen = marker.length;
      const closeRe = new RegExp(`^[ \\t]{0,3}${fChar}{${fLen},}[ \\t]*$`);
      mdAcc.push(rawLine);
      i += 1;
      while (i < lines.length) {
        mdAcc.push(lines[i]!);
        if (closeRe.test(lines[i]!)) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (trimmed.length === 0) {
      if (mdAcc.length > 0) mdAcc.push("");
      i += 1;
      continue;
    }

    // 2. Genuine top-level JS / ESM statement
    if (isLikelyJsStatementStart(trimmed)) {
      flushMd();
      const state = { paren: 0, bracket: 0, brace: 0, inBlockComment: false, inTemplate: false };
      const stmtLines: string[] = [];
      while (i < lines.length) {
        const cur = lines[i]!;
        stmtLines.push(cur);
        scanJsDelimiters(cur, state);
        i += 1;
        const curTrim = cur.trim();
        const balanced =
          state.paren === 0 &&
          state.bracket === 0 &&
          state.brace === 0 &&
          !state.inBlockComment &&
          !state.inTemplate;
        if (!balanced) continue;
        const endsWithContinuation = /(?:=|=>|\+|-|\*|\/|,|\?|:|&&|\|\|)$/.test(curTrim);
        if (endsWithContinuation && i < lines.length) continue;
        const nextTrim = i < lines.length ? lines[i]!.trim() : "";
        if (/^(?:\.|&&|\|\||\?|:)/.test(nextTrim)) continue;
        break;
      }
      jsBlocks.push(normalizeJsxInJsSource(stmtLines.join("\n")));
      continue;
    }

    // 3. Pure top-level JSX subtree or parenthesized JSX (scans across multi-line tag headers!)
    if (trimmed.startsWith("<")) {
      const remaining = lines.slice(i).join("\n");
      const leadWs = rawLine.length - rawLine.trimStart().length;
      const hdr = scanJsxTagHeader(remaining, leadWs);
      if (hdr && !hdr.isClosing) {
        const sub = consumeAndNormalizeJsxSubtree(remaining, leadWs);
        if (sub) {
          const afterOnSameLine = remaining.slice(sub.endIdx);
          const nlPos = afterOnSameLine.indexOf("\n");
          const restOfLine = (nlPos === -1 ? afterOnSameLine : afterOnSameLine.slice(0, nlPos)).trim();
          // If nothing else follows on the closing line (standalone block JSX), emit directly!
          if (restOfLine.length === 0) {
            flushMd();
            rawRegions.push({ kind: "jsx", code: sub.jsx });
            const consumedLines = remaining.slice(0, sub.endIdx).split("\n").length;
            i += consumedLines;
            continue;
          }
        }
      }
    }

    if (/^\(\s*<(?:[A-Za-z]|>)/.test(trimmed)) {
      flushMd();
      const state = { paren: 0, bracket: 0, brace: 0, inBlockComment: false, inTemplate: false };
      const parenLines: string[] = [];
      while (i < lines.length) {
        parenLines.push(lines[i]!);
        scanJsDelimiters(lines[i]!, state);
        i += 1;
        if (state.paren === 0 && state.bracket === 0 && state.brace === 0 && !state.inBlockComment && !state.inTemplate) {
          break;
        }
      }
      rawRegions.push({ kind: "jsx", code: normalizeJsxInJsSource(parenLines.join("\n")) });
      continue;
    }

    // 3c. Top-level `{ ... }` JSX expression block (e.g. `{items.filter(...).map((item, idx) => (\n <Card ... />\n))}`)
    // Must be consumed atomically so inner `<Card />` lines are never split out of `.map()` scope!
    if (trimmed.startsWith("{") && !trimmed.startsWith("{{")) {
      const remaining = lines.slice(i).join("\n");
      const leadWs = rawLine.length - rawLine.trimStart().length;
      const braceSub = consumeBalancedBracesWithJsxNormalize(remaining, leadWs);
      const afterOnSameLine = remaining.slice(braceSub.endIdx);
      const nlPos = afterOnSameLine.indexOf("\n");
      const restOfLine = (nlPos === -1 ? afterOnSameLine : afterOnSameLine.slice(0, nlPos)).trim();
      const hasInnerJsx = /<(?:[A-Z][A-Za-z0-9]*|[a-z]+\b|>)/.test(braceSub.code);
      const isMultiLine = braceSub.code.includes("\n");
      if (restOfLine.length === 0 && (hasInnerJsx || isMultiLine)) {
        flushMd();
        rawRegions.push({
          kind: "jsx",
          code: hasInnerJsx ? braceSub.code : `<Text>${braceSub.code}</Text>`,
        });
        const consumedLines = remaining.slice(0, braceSub.endIdx).split("\n").length;
        i += consumedLines;
        continue;
      }
    }

    // 4. Otherwise accumulate into Markdown/mixed region (handled by Stage 2 Sentinel + fromMarkdown!)
    mdAcc.push(rawLine);
    i += 1;
  }
  flushMd();

  const hasMdRegions = rawRegions.some((r) => r.kind === "md");
  if (!hasMdRegions) {
    // Pure JS+JSX document: return normalized JS+JSX without wrapping in extra `<Card variant="clear">`
    if (rawRegions.length === 0) {
      return { code: normalizeJsxInJsSource(source), hadMarkdownProse: false };
    }
    const only = rawRegions[0];
    if (rawRegions.length === 1 && only?.kind === "jsx" && !only.code.trimStart().startsWith("{")) {
      const preamble = jsBlocks.length > 0 ? jsBlocks.join("\n") + "\n\n" : "";
      return { code: `${preamble}${only.code}`, hadMarkdownProse: false };
    }
  }

  const declaredIds = extractDeclaredIdentifiers(jsBlocks);
  const uiBlocks: string[] = [];
  for (const reg of rawRegions) {
    if (reg.kind === "jsx") {
      uiBlocks.push(reg.code);
    } else {
      const { text: sentinelMd, sentinels } = tokenizeMarkdownWithSentinels(reg.text, declaredIds);
      const mdast = fromMarkdown(sentinelMd, {
        extensions: [gfm({ singleTilde: false })],
        mdastExtensions: [gfmFromMarkdown()],
      }) as unknown as { children: MdastNode[] };
      uiBlocks.push(...compileMdastNodesToJsxBlocks(mdast.children ?? [], sentinels));
    }
  }

  const dedupedUiBlocks = dedupeAdjacentDisplayMathBlocks(uiBlocks);
  if (dedupedUiBlocks.length === 0) {
    return { code: normalizeJsxInJsSource(source), hadMarkdownProse: false };
  }

  const preamble = jsBlocks.length > 0 ? jsBlocks.join("\n") + "\n\n" : "";
  const body =
    dedupedUiBlocks.length === 1 && !dedupedUiBlocks[0]!.trimStart().startsWith("{")
      ? dedupedUiBlocks[0]!
      : `<Card variant="clear">\n${dedupedUiBlocks.join("\n")}\n</Card>`;

  return {
    code: `${preamble}${body}`,
    hadMarkdownProse: true,
  };
}
