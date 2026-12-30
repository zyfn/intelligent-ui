import { PRIMITIVES } from "@intelligent-ui/protocol";
import { isLikelyJsStatementStart } from "./mdx-inline-helpers.js";
import { mathBoundary, stableInlineTail, tableBoundary } from "./stream-text.js";

export interface StreamCloseResult {
  readonly closed: string;
  readonly wasAutoClosed: boolean;
  readonly unclosedTags: readonly string[];
}

// Closing a partial control manufactures default selection and validation
// states. An earlier action prop can also arrive before its disabled guard.
// Use the protocol category so new controls inherit the same boundary.
const INTERACTIVE_TAGS = new Set(
  PRIMITIVES.filter(p => p.category === "interactive")
    .flatMap(p => [p.jsxName, p.tag, ...(p.aliases ?? [])])
    .map(tag => tag.toLowerCase()),
);

const CONTAINER_PRIMITIVE_TAGS = new Set([
  "Card", "card",
  "Col", "col",
  "Row", "row",
  "Grid", "grid",
  "Carousel", "carousel",
  "Title", "title",
  "Text", "text",
  "Badge", "badge",
  "Markdown", "markdown",
  "Stack", "stack",
  "StackItem", "stack-item",
  "Pressable", "pressable",
  "Svg", "svg",
  "g", "text",
]);

const ATOMIC_VOID_TAGS = new Set([
  "Image", "image",
  "Icon", "icon",
  "Divider", "divider",
  "MessageBreak", "message-break", "message_break", "MESSAGE_BREAK",
  "Spacer", "spacer",
  "Loading", "loading",
  "Math", "math",
  "path", "circle", "rect", "line", "polyline", "polygon",
]);

/** Props whose partially-streamed string values are safe to close & display progressively. */
const TEXT_STREAMING_KEYS = new Set([
  "title", "subtitle", "description", "label", "placeholder", "alt",
  "city", "date", "condition", "temp", "tempRange", "humidity", "wind", "tip",
  "subtext", "details", "name", "day", "time", "step", "text", "message",
  "fallback", "children", "tag", "group",
]);

/** Strip trailing unescaped backslashes & escape raw line breaks before closing a JS string literal. */
function finalizePartialQuotedString(rawInner: string, quote: string): string {
  let s = rawInner;
  let trailingSlashes = 0;
  for (let i = s.length - 1; i >= 0 && s[i] === "\\"; i--) {
    trailingSlashes++;
  }
  if (trailingSlashes % 2 === 1) {
    s = s.slice(0, -1);
  }
  s = s.replace(/\r/g, "").replace(/\n/g, "\\n");
  return `${quote}${s}${quote}`;
}

/** Skip whitespace from `pos` and return next index. */
function skipWs(src: string, pos: number): number {
  let i = pos;
  while (i < src.length && /\s/.test(src[i]!)) i++;
  return i;
}

/**
 * Scans a JS string literal starting at `start` (where `src[start]` is `'`, `"`, or `` ` ``).
 * Returns `{ closed: true, end }` (exclusive) or `{ closed: false, end: src.length }`.
 */
function scanQuoted(src: string, start: number): { readonly closed: boolean; readonly end: number } {
  const quote = src[start]!;
  let i = start + 1;
  let escaped = false;
  while (i < src.length) {
    const ch = src[i]!;
    if (escaped) {
      escaped = false;
    } else if (ch === "\\") {
      escaped = true;
    } else if (ch === quote) {
      return { closed: true, end: i + 1 };
    }
    i++;
  }
  return { closed: false, end: src.length };
}

/**
 * Scans a balanced delimited block starting at `start` (`{`, `[`, or `(`).
 * Respects string literals and escapes.
 */
function scanBalanced(
  src: string,
  start: number,
  openCh: string,
  closeCh: string
): { readonly closed: boolean; readonly end: number } {
  let depth = 0;
  let i = start;
  while (i < src.length) {
    const ch = src[i]!;
    const next = src[i + 1] ?? "";
    if (ch === "/" && next === "/") {
      const nl = src.indexOf("\n", i + 2);
      if (nl === -1) return { closed: false, end: src.length };
      i = nl + 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const close = src.indexOf("*/", i + 2);
      if (close === -1) return { closed: false, end: src.length };
      i = close + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = scanQuoted(src, i);
      i = q.end;
      if (!q.closed) return { closed: false, end: src.length };
      continue;
    }
    if (ch === openCh) {
      depth++;
    } else if (ch === closeCh) {
      depth--;
      if (depth === 0) return { closed: true, end: i + 1 };
    }
    i++;
  }
  return { closed: false, end: src.length };
}

/** Salvages completed `key: value` pairs (plus a safe trailing text string / nested array/object) from a partial `{ ...`. */
function salvagePartialObject(raw: string, depth: number): string | null {
  if (depth > 3) return null;
  let i = skipWs(raw, 0);
  if (raw[i] !== "{") return null;
  i = skipWs(raw, i + 1);

  const pairs: string[] = [];

  while (i < raw.length) {
    i = skipWs(raw, i);
    if (i >= raw.length || raw[i] === "}") break;
    if (raw[i] === ",") {
      i++;
      continue;
    }

    // Parse key (identifier or quoted string)
    let keyName = "";
    let keyRaw = "";
    if (raw[i] === '"' || raw[i] === "'") {
      const q = scanQuoted(raw, i);
      if (!q.closed) break;
      keyRaw = raw.slice(i, q.end);
      keyName = raw.slice(i + 1, q.end - 1);
      i = q.end;
    } else {
      const idMatch = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(raw.slice(i));
      if (!idMatch) break;
      keyName = idMatch[0]!;
      keyRaw = keyName;
      i += keyName.length;
    }

    i = skipWs(raw, i);
    if (raw[i] !== ":") break;
    i = skipWs(raw, i + 1);
    if (i >= raw.length) break;

    const ch = raw[i]!;
    if (ch === '"' || ch === "'") {
      const q = scanQuoted(raw, i);
      if (q.closed) {
        pairs.push(`${keyRaw}: ${raw.slice(i, q.end)}`);
        i = q.end;
      } else {
        if (TEXT_STREAMING_KEYS.has(keyName) && q.end > i + 1) {
          pairs.push(`${keyRaw}: ${finalizePartialQuotedString(raw.slice(i + 1), ch)}`);
        }
        break;
      }
    } else if (ch === "{") {
      const b = scanBalanced(raw, i, "{", "}");
      if (b.closed) {
        pairs.push(`${keyRaw}: ${raw.slice(i, b.end)}`);
        i = b.end;
      } else {
        const salvaged = salvagePartialObject(raw.slice(i), depth + 1);
        if (salvaged) pairs.push(`${keyRaw}: ${salvaged}`);
        break;
      }
    } else if (ch === "[") {
      const b = scanBalanced(raw, i, "[", "]");
      if (b.closed) {
        pairs.push(`${keyRaw}: ${raw.slice(i, b.end)}`);
        i = b.end;
      } else {
        const salvaged = salvagePartialArray(raw.slice(i), depth + 1, true);
        if (salvaged) pairs.push(`${keyRaw}: ${salvaged}`);
        break;
      }
    } else {
      // Primitive literal (number, boolean, null) — only keep if cleanly delimited by `,` or `}`
      let end = i;
      while (end < raw.length && raw[end] !== "," && raw[end] !== "}") {
        end++;
      }
      if (end >= raw.length) {
        // At EOF even a valid number may still be the prefix of a larger
        // price, measurement or coordinate. Wait for a real delimiter.
        break;
      }
      const token = raw.slice(i, end).trim();
      if (token.length > 0 && /^(?:true|false|null|-?\d+(?:\.\d+)?)$/.test(token)) {
        pairs.push(`${keyRaw}: ${token}`);
        i = end;
      } else {
        break;
      }
    }
  }

  if (pairs.length === 0) return null;
  return `{ ${pairs.join(", ")} }`;
}

/** Salvages completed items (plus a safe partial trailing object/string) from a partial `[ ...`. */
function salvagePartialArray(raw: string, depth: number, allowPartialStringItem: boolean, completeRows = false): string | null {
  if (depth > 3) return null;
  let i = skipWs(raw, 0);
  if (raw[i] !== "[") return null;
  i = skipWs(raw, i + 1);

  const items: string[] = [];

  while (i < raw.length) {
    i = skipWs(raw, i);
    if (i >= raw.length || raw[i] === "]") break;
    if (raw[i] === ",") {
      i++;
      continue;
    }

    const ch = raw[i]!;
    if (ch === "{") {
      const b = scanBalanced(raw, i, "{", "}");
      if (b.closed) {
        items.push(raw.slice(i, b.end));
        i = b.end;
      } else {
        if (completeRows) break;
        const partialObj = salvagePartialObject(raw.slice(i), depth + 1);
        if (partialObj) items.push(partialObj);
        break;
      }
    } else if (ch === "[") {
      const b = scanBalanced(raw, i, "[", "]");
      if (b.closed) {
        items.push(raw.slice(i, b.end));
        i = b.end;
      } else {
        if (completeRows) break;
        const partialArr = salvagePartialArray(raw.slice(i), depth + 1, allowPartialStringItem);
        if (partialArr) items.push(partialArr);
        break;
      }
    } else if (ch === '"' || ch === "'") {
      const q = scanQuoted(raw, i);
      if (q.closed) {
        items.push(raw.slice(i, q.end));
        i = q.end;
      } else {
        if (allowPartialStringItem && q.end > i + 1) {
          items.push(finalizePartialQuotedString(raw.slice(i + 1), ch));
        }
        break;
      }
    } else {
      let end = i;
      while (end < raw.length && raw[end] !== "," && raw[end] !== "]") end++;
      if (end >= raw.length) break;
      const token = raw.slice(i, end).trim();
      if (/^(?:true|false|null|-?\d+(?:\.\d+)?)$/.test(token)) {
        items.push(token);
        i = end;
      } else {
        break;
      }
    }
  }

  if (items.length === 0) return null;
  return `[${items.join(", ")}]`;
}

/**
 * Attempts to salvage a partially-streamed self-closing / data-driven JSX opening tag
 * (e.g. `<Table columns={[...]} rows={[{...}, {...`, `<Timeline items={[{...}`, `<Map markers={[{...`)
 * so tables grow row-by-row, timelines stream item-by-item, and cards stream text live instead of popping in at the end.
 */
function salvagePartialJsxTag(rawFragment: string): string | null {
  const headerMatch = /^<\s*([A-Za-z][A-Za-z0-9_-]*)(\s+)/.exec(rawFragment);
  if (!headerMatch) return null;
  const tagName = headerMatch[1]!;

  // Small container & atomic void primitives wait for their tiny opening tag to finish cleanly
  if (INTERACTIVE_TAGS.has(tagName.toLowerCase()) || CONTAINER_PRIMITIVE_TAGS.has(tagName) || ATOMIC_VOID_TAGS.has(tagName)) {
    return null;
  }

  const attrs: Array<{ readonly name: string; readonly raw: string }> = [];
  let i = headerMatch[0]!.length;

  while (i < rawFragment.length) {
    i = skipWs(rawFragment, i);
    if (i >= rawFragment.length || rawFragment[i] === "/" || rawFragment[i] === ">") break;

    const nameMatch = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(rawFragment.slice(i));
    if (!nameMatch) break;
    const attrName = nameMatch[0]!;
    i += attrName.length;
    const afterName = skipWs(rawFragment, i);
    if (afterName >= rawFragment.length) {
      // Truncated bare attribute name at EOF — drop it
      break;
    }
    if (rawFragment[afterName] !== "=") {
      // Complete boolean shorthand attribute (followed by another attr or `/`)
      attrs.push({ name: attrName, raw: attrName });
      i = afterName;
      continue;
    }

    i = skipWs(rawFragment, afterName + 1);
    if (i >= rawFragment.length) break;

    const ch = rawFragment[i]!;
    if (ch === '"' || ch === "'") {
      const q = scanQuoted(rawFragment, i);
      if (q.closed) {
        attrs.push({ name: attrName, raw: `${attrName}=${rawFragment.slice(i, q.end)}` });
        i = q.end;
      } else {
        if (TEXT_STREAMING_KEYS.has(attrName) && q.end > i + 1) {
          attrs.push({
            name: attrName,
            raw: `${attrName}=${finalizePartialQuotedString(rawFragment.slice(i + 1), ch)}`,
          });
        }
        break;
      }
    } else if (ch === "{") {
      const b = scanBalanced(rawFragment, i, "{", "}");
      if (b.closed) {
        attrs.push({ name: attrName, raw: `${attrName}=${rawFragment.slice(i, b.end)}` });
        i = b.end;
      } else {
        const inner = rawFragment.slice(i + 1).trimStart();
        // Object-valued attributes are atomic. Only arrays and an explicit
        // set of text props support partial publication.
        if (inner.startsWith("[")) {
          const completeRows = ["table", "chart", "map"].includes(tagName.toLowerCase());
          const salvaged = salvagePartialArray(inner, 0,
            attrName === "items" || attrName === "tags" || attrName === "marks", completeRows);
          if (salvaged) {
            attrs.push({ name: attrName, raw: `${attrName}={${salvaged}}` });
          }
        } else if ((inner.startsWith('"') || inner.startsWith("'")) && TEXT_STREAMING_KEYS.has(attrName) && inner.length > 1) {
          attrs.push({
            name: attrName,
            raw: `${attrName}={${finalizePartialQuotedString(inner.slice(1), inner[0]!)}}`,
          });
        }
        break;
      }
    } else {
      break;
    }
  }

  if (attrs.length === 0) return null;

  const attrNames = new Set(attrs.map((a) => a.name));
  const lowerTag = tagName.toLowerCase();

  // Minimum readiness guards for core data-driven primitives so empty broken frames never flash
  if (lowerTag === "table" && (!attrNames.has("columns") || !attrNames.has("rows"))) return null;
  if (lowerTag === "chart" && (!attrNames.has("data") || !attrNames.has("series"))) return null;
  if (lowerTag === "map" && !attrNames.has("markers")) return null;

  return `<${tagName} ${attrs.map((a) => a.raw).join(" ")} />`;
}

/**
 * Safely closes truncated streaming MDX chunks at arbitrary token boundaries.
 * - Tracks Markdown fenced code blocks (` ``` ` / ` ~~~ `) so `<` or `{` inside streamed
 *   code blocks are never misclassified as unclosed JSX tags, and closes open code fences.
 * - Progressively salvages partially-streamed data-driven JSX primitives & host components
 *   (rows, items, tiles, markers, text props) instead of hiding them until `/>`.
 * - Drops incomplete trailing JSX expressions or unready tags cleanly.
 * - Auto-closes any unclosed JSX container tags on the stack in LIFO order.
 */
export function closeStreamingMdx(source: string): StreamCloseResult {
  const tagStack: string[] = [];
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  let braceDepth = 0;
  let inTag = false;
  let tagStartIdx = -1;
  let exprStartIdx = -1;
  let openFenceChar: string | null = null;
  let openFenceLen = 0;
  let held = -1;
  let inJsStatement = false;
  let jsStmtStartIdx = -1;
  let jsParen = 0;
  let jsBracket = 0;
  // The first child of an adaptive grid would occupy the entire bubble
  // until its peers arrive. Retain the preceding narrative instead. Three
  // complete direct peers fill even the smallest tracks at phone widths.
  // Longer grids can then grow without exposing half-built items.
  let grid: { depth: number; start: number; count: number; through: number } | undefined;
  let emptyButton: { start: number; depth: number } | undefined;

  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    const atLineStart = i === 0 || source[i - 1] === "\n";

    // Track Markdown fenced code blocks at line start outside JSX tags/expressions/JS statements
    if (atLineStart && !inTag && braceDepth === 0 && !inSingle && !inDouble && !inTemplate) {
      const restLine = source.slice(i);
      const nlPos = restLine.indexOf("\n");
      const lineText = nlPos === -1 ? restLine : restLine.slice(0, nlPos);
      const lineTrim = lineText.trim();
      if (inJsStatement && jsParen === 0 && jsBracket === 0) {
        // Exit previous top-level JS statement unless the new line continues a member/operator chain
        if (!/^(?:\.|&&|\|\||\?|:)/.test(lineTrim)) {
          inJsStatement = false;
          jsStmtStartIdx = -1;
        }
      }
      if (openFenceChar === null && !inJsStatement) {
        const openMatch = /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(restLine);
        if (openMatch) {
          openFenceChar = openMatch[1]![0]!;
          openFenceLen = openMatch[1]!.length;
          i += openMatch[0].length;
          continue;
        }
        if (tagStack.length === 0 && isLikelyJsStatementStart(lineTrim)) {
          inJsStatement = true;
          jsStmtStartIdx = i;
          jsParen = 0;
          jsBracket = 0;
        }
      } else if (openFenceChar !== null) {
        const closeRe = new RegExp(`^[ \\t]{0,3}${openFenceChar}{${openFenceLen},}[ \\t]*(?:\\n|$)`);
        const closeMatch = closeRe.exec(restLine);
        if (closeMatch) {
          openFenceChar = null;
          openFenceLen = 0;
          i += closeMatch[0].length;
          continue;
        }
      }
    }

    if (openFenceChar !== null) {
      const nextNl = source.indexOf("\n", i);
      i = nextNl === -1 ? source.length : nextNl + 1;
      continue;
    }

    if (inSingle || inDouble || inTemplate) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (inSingle && ch === "'") {
        inSingle = false;
      } else if (inDouble && ch === '"') {
        inDouble = false;
      } else if (inTemplate && ch === "`") {
        inTemplate = false;
      }
      i++;
      continue;
    }

    if (!inTag && !inJsStatement && braceDepth === 0 && tagStack.length === 0) {
      if (atLineStart && /^[ \t]{0,3}\|/.test(source.slice(i,i+4))) {
        const table = tableBoundary(source, i);
        if (table.held) { held = table.end; break; }
        if (table.end > i) { i = table.end; continue; }
      }
      if (ch === "$" || ch === "\\") {
        const boundary = mathBoundary(source,i);
        if (boundary === -1) { held = i; break; }
        if (boundary !== i) { i = boundary; continue; }
        if (ch === "\\") { i += 2; continue; }
      }
    }

    // Skip inline Markdown backtick spans outside JSX tags/expressions/JS statements
    if (!inTag && !inJsStatement && braceDepth === 0 && ch === "`") {
      const ticks = /^`+/.exec(source.slice(i))![0];
      const close = source.indexOf(ticks, i + ticks.length);
      if (close !== -1) {
        i = close + ticks.length;
        continue;
      }
      held = i;
      break;
    }

    // Skip JS comments & track string literals inside JS expressions, JSX opening tags, or top-level JS statements
    if (braceDepth > 0 || inTag || inJsStatement) {
      if (ch === "/" && source[i + 1] === "/") {
        const nl = source.indexOf("\n", i + 2);
        if (nl === -1) {
          i = source.length;
          break;
        }
        i = nl + 1;
        continue;
      }
      if (ch === "/" && source[i + 1] === "*") {
        const close = source.indexOf("*/", i + 2);
        if (close === -1) {
          if (inJsStatement && !inTag && braceDepth === 0 && tagStack.length === 0 && jsStmtStartIdx >= 0) {
            held = jsStmtStartIdx;
          }
          i = source.length;
          break;
        }
        i = close + 2;
        continue;
      }
      if (ch === "'") {
        inSingle = true;
        i++;
        continue;
      }
      if (ch === '"') {
        inDouble = true;
        i++;
        continue;
      }
      if (ch === "`") {
        inTemplate = true;
        i++;
        continue;
      }
      if (inJsStatement && !inTag && braceDepth === 0 && tagStack.length === 0) {
        if (ch === "(") jsParen += 1;
        else if (ch === ")") jsParen = Math.max(0, jsParen - 1);
        else if (ch === "[") jsBracket += 1;
        else if (ch === "]") jsBracket = Math.max(0, jsBracket - 1);
      }
    }

    if (inTag) {
      if (ch === "{") {
        braceDepth++;
        i++;
        continue;
      }
      if (ch === "}" && braceDepth > 0) {
        braceDepth--;
        i++;
        continue;
      }
      if (ch === ">" && braceDepth === 0) {
        const rawTag = source.slice(tagStartIdx, i + 1);
        const selfClosing = /\/\s*>$/.test(rawTag);
        const isFragOpen = /^<\s*>$/.test(rawTag);
        const isFragClose = /^<\s*\/\s*>$/.test(rawTag);
        const closeMatch = rawTag.match(/^<\s*\/\s*([A-Za-z][A-Za-z0-9_-]*)\s*>$/);
        const openMatch = rawTag.match(/^<\s*([A-Za-z][A-Za-z0-9_-]*)/);
        let completed = selfClosing;
        if (isFragClose) {
          const idx = tagStack.lastIndexOf("");
          if (idx !== -1) {
            tagStack.splice(idx);
            if (grid && idx <= grid.depth) grid = undefined;
            if (emptyButton && idx <= emptyButton.depth) emptyButton = undefined;
            completed = true;
          }
        } else if (isFragOpen) {
          if (emptyButton) emptyButton = undefined;
          tagStack.push("");
        } else if (closeMatch && closeMatch[1]) {
          const closingName = closeMatch[1];
          const idx = tagStack.lastIndexOf(closingName);
          if (idx !== -1) {
            tagStack.splice(idx);
            if (grid && idx <= grid.depth) grid = undefined;
            if (emptyButton && idx <= emptyButton.depth) emptyButton = undefined;
            completed = true;
          }
        } else if (!selfClosing && openMatch && openMatch[1] && !ATOMIC_VOID_TAGS.has(openMatch[1])) {
          if (emptyButton) emptyButton = undefined;
          if (!grid && (openMatch[1] === "Grid" || openMatch[1] === "grid")) {
            grid = { depth: tagStack.length, start: tagStartIdx, count: 0, through: -1 };
          }
          if ((openMatch[1] === "Button" || openMatch[1] === "button") && !/\blabel\s*=/.test(rawTag)) {
            emptyButton = { start: tagStartIdx, depth: tagStack.length };
          }
          tagStack.push(openMatch[1]);
        } else if (selfClosing && emptyButton) {
          emptyButton = undefined;
        }
        if (completed && grid && tagStack.length === grid.depth + 1) {
          grid.count += 1;
          if (grid.count >= 3) grid.through = i + 1;
        }
        inTag = false;
        tagStartIdx = -1;
      }
      i++;
      continue;
    }

    if (ch === "{") {
      if (emptyButton) emptyButton = undefined;
      if (braceDepth === 0) exprStartIdx = i;
      braceDepth++;
      i++;
      continue;
    }
    if (braceDepth > 0 && ch === "}") {
      braceDepth--;
      if (braceDepth === 0) exprStartIdx = -1;
      i++;
      continue;
    }

    if (braceDepth === 0 && ch === "<") {
      const rest = source.slice(i);
      if (/^<\/?[A-Za-z]/.test(rest) || /^<\/?>/.test(rest) || /^<\/?$/.test(rest)) {
        inTag = true;
        tagStartIdx = i;
        i++;
        continue;
      }
    }

    if (emptyButton && !/\s/.test(ch)) {
      emptyButton = undefined;
    }

    i++;
  }

  if (held < 0 && inJsStatement && tagStack.length === 0 && !inTag && braceDepth === 0 && (inSingle || inDouble || inTemplate || jsParen > 0 || jsBracket > 0) && jsStmtStartIdx >= 0) {
    held = jsStmtStartIdx;
  }

  let output = source;
  let wasAutoClosed = false;

  let visibleDepth = tagStack.length;
  if (grid) {
    output = source.slice(0, grid.through < 0 ? grid.start : grid.through);
    visibleDepth = grid.depth + (grid.through < 0 ? 0 : 1);
    wasAutoClosed = true;
  } else if (held >= 0) {
    output = source.slice(0,held);
    wasAutoClosed = true;
  } else if (openFenceChar !== null) {
    output += `${output.endsWith("\n") ? "" : "\n"}${openFenceChar.repeat(openFenceLen)}`;
    wasAutoClosed = true;
  } else if (inTag && tagStartIdx !== -1) {
    const partialTag = source.slice(tagStartIdx);
    const salvaged = salvagePartialJsxTag(partialTag);
    output = salvaged ? source.slice(0, tagStartIdx) + salvaged : source.slice(0, tagStartIdx);
    wasAutoClosed = true;
  } else if (braceDepth > 0 && exprStartIdx !== -1) {
    output = source.slice(0, exprStartIdx);
    wasAutoClosed = true;
  } else if (emptyButton) {
    output = source.slice(0, emptyButton.start);
    visibleDepth = emptyButton.depth;
    wasAutoClosed = true;
  }

  // Holding a partial expression, display formula or tag can itself leave
  // a bare Markdown leader. Stabilize the remaining line too. Otherwise
  // "# {people.va" mounts a zero-content title before its first value.
  if (!visibleDepth && openFenceChar === null) {
    output = stableInlineTail(output);
    wasAutoClosed ||= output !== source;
  }

  const unclosedTags = [...tagStack];
  if (unclosedTags.length > 0) {
    wasAutoClosed = true;
    for (let idx = visibleDepth - 1; idx >= 0; idx--) {
      const tag = unclosedTags[idx]!;
      output += tag === "" ? "</>" : `</${tag}>`;
    }
  }

  return {
    closed: output,
    wasAutoClosed,
    unclosedTags,
  };
}
