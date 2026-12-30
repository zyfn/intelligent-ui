import { PRIMITIVES } from "@intelligent-ui/protocol";
import type { ComponentRegistry } from "./component-resolver.js";
import { isLikelyJsStatementStart } from "./mdx-inline-helpers.js";

export const DISPLAY_MATH_RE = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]/;
export const PIPE_TABLE_RE = /(?:^|\n)[ \t]*\|.+\|[ \t]*\n[ \t]*\|[ \t:|-]+\|/;

export interface RichUIDetectionOptions {
  readonly jsx?: boolean;
  readonly hooks?: boolean;
  readonly math?: boolean;
  readonly tables?: boolean;
}

export type RichUIDetectionPolicy =
  | boolean
  | RichUIDetectionOptions
  | ((unmaskedSource: string) => boolean);

export const INLINE_STATE_RE =
  /(?:^|\n)[ \t]*(?:export\s+)?const\s+(?:[A-Za-z_$][\w$]*|\[[^\]]*\]|\{[^}]*\})\s*=\s*(?:useState|useId|useMemo|useCallback|useRef|useHostContext)\s*\(/;

export const PRESERVED_NON_UI_LANG_RE =
  /^(?:python|py|swift|bash|sh|zsh|shell|json|sql|go|rust|java|kotlin|c|cpp|csharp|ruby|php|yaml|yml|toml|ini|diff|mermaid|csv|plaintext|text|css|html)$/i;

const EXPLICIT_UI_FENCE_LANGS = new Set(["mdx", "jsx", "tsx", "mx"]);
const AMBIGUOUS_JS_FENCE_LANGS = new Set(["js", "javascript", "ts", "typescript"]);
const JS_DECL_PREFIXES = [
  "export const ",
  "export default ",
  "export let ",
  "export var ",
  "export function ",
  "const ",
  "let ",
  "var ",
  "function ",
];
const TOOL_MARKUP_PREFIXES = ["tool_call", "function_calls"];
const LEADER_ONLY_RE = /^[ \t]{0,3}(?:#{1,6}|[-+*]|\d+[.)])[ \t]+$/;

const PRIMITIVE_JSX_NAMES = [
  ...new Set(PRIMITIVES.flatMap((p) => [p.jsxName, p.tag, ...(p.aliases ?? [])])),
];

export function collectUiTagNames(components?: ComponentRegistry): ReadonlySet<string> {
  const names = components
    ? [...PRIMITIVE_JSX_NAMES, ...Object.keys(components)]
    : PRIMITIVE_JSX_NAMES;
  return new Set(names.filter((n) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(n)));
}

export function buildUiTagRegex(components?: ComponentRegistry): RegExp {
  const escaped = [...collectUiTagNames(components)].join("|");
  return new RegExp(`<(?:${escaped})(?=[\\s/>])`);
}

function stripMarkdownCodeForDetection(text: string): string {
  return text
    .replace(/(^|\n)[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]{0,3}\2[ \t]*(?=\n|$)|$)/g, "$1")
    .replace(/(`+)[^\n]*?\1/g, "");
}

export function hasRichUiSyntax(
  text: string,
  uiTagRe: RegExp,
  policy: Exclude<RichUIDetectionPolicy, false>
): boolean {
  const unmasked = stripMarkdownCodeForDetection(text);
  if (typeof policy === "function") {
    return Boolean(policy(unmasked));
  }
  const opts: RichUIDetectionOptions = policy === true ? {} : policy;
  const checkJsx = opts.jsx ?? true;
  const checkHooks = opts.hooks ?? true;
  const checkMath = opts.math ?? true;
  const checkTables = opts.tables ?? true;
  return (
    (checkJsx && uiTagRe.test(unmasked)) ||
    (checkHooks && INLINE_STATE_RE.test(unmasked)) ||
    (checkMath && DISPLAY_MATH_RE.test(unmasked)) ||
    (checkTables && PIPE_TABLE_RE.test(unmasked))
  );
}

/**
 * Unwraps outer or inline ```` ```mdx / ```jsx / ```tsx ```` fences whenever their body
 * contains React state hooks or known UI primitive / host component JSX tags, while preserving
 * genuine non-UI programming snippets (Python, bash, JSON, SQL, plain JS examples, etc.).
 */
export function unwrapMdxFences(text: string, components?: ComponentRegistry): string {
  const lines = String(text || "").trim().split("\n");
  const dropLines = new Set<number>();
  const uiTagRe = buildUiTagRegex(components);
  let openIdx = -1;
  let openChar = "";
  let openLen = 0;
  let openLang = "";

  const isUiBody = (inner: string): boolean => INLINE_STATE_RE.test(inner) || uiTagRe.test(inner);

  for (let i = 0; i < lines.length; i++) {
    const match = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(lines[i]!);
    if (!match) continue;
    const marker = match[1]!;
    const info = (match[2] ?? "").trim();

    if (openIdx === -1) {
      openIdx = i;
      openChar = marker[0]!;
      openLen = marker.length;
      openLang = (info.split(/\s+/)[0] ?? "").toLowerCase();
    } else if (marker[0] === openChar && marker.length >= openLen && info === "") {
      const inner = lines.slice(openIdx + 1, i).join("\n");
      const isEmptyFence = inner.trim().length === 0;
      const allowedLang =
        openLang === "" ||
        EXPLICIT_UI_FENCE_LANGS.has(openLang) ||
        (AMBIGUOUS_JS_FENCE_LANGS.has(openLang) && isUiBody(inner));
      if (isEmptyFence) {
        for (let k = openIdx; k <= i; k++) dropLines.add(k);
      } else if (allowedLang && !PRESERVED_NON_UI_LANG_RE.test(openLang) && isUiBody(inner)) {
        dropLines.add(openIdx);
        dropLines.add(i);
      }
      openIdx = -1;
      openChar = "";
      openLen = 0;
      openLang = "";
    }
  }

  if (openIdx !== -1 && !PRESERVED_NON_UI_LANG_RE.test(openLang)) {
    const tail = lines.slice(openIdx + 1).join("\n");
    const isExplicitMdxLang = EXPLICIT_UI_FENCE_LANGS.has(openLang);
    const isAllowedUnclosedLang =
      isExplicitMdxLang ||
      ((openLang === "" || AMBIGUOUS_JS_FENCE_LANGS.has(openLang)) && isUiBody(tail));
    if (tail.trim().length === 0) {
      for (let k = openIdx; k < lines.length; k++) dropLines.add(k);
    } else if (isAllowedUnclosedLang) {
      dropLines.add(openIdx);
    }
  }

  return (dropLines.size > 0 ? lines.filter((_, idx) => !dropLines.has(idx)) : lines).join("\n").trim();
}

export interface SafeMarkdownOptions {
  readonly uiTagNames: ReadonlySet<string>;
  readonly uiTagRe: RegExp;
  readonly holdDisplayMath: boolean;
  readonly holdPipeTables: boolean;
  readonly unwrapFences: boolean;
}

function isPotentialUiOrToolTag(
  name: string,
  complete: boolean,
  uiTagNames: ReadonlySet<string>
): boolean {
  const lower = name.toLowerCase();
  for (const tool of TOOL_MARKUP_PREFIXES) {
    if (complete ? lower === tool : tool.startsWith(lower) || lower.startsWith(tool)) return true;
  }
  if (complete) return uiTagNames.has(name);
  for (const tag of uiTagNames) {
    if (tag.startsWith(name)) return true;
  }
  return false;
}

function findClosingFenceLineEnd(
  source: string,
  from: number,
  fenceChar: string,
  fenceLen: number
): { readonly bodyEnd: number; readonly afterFence: number } | null {
  let pos = from;
  const closeRe = new RegExp(`^[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*(?:\\n|$)`);
  while (pos < source.length) {
    const nl = source.indexOf("\n", pos);
    const lineEnd = nl === -1 ? source.length : nl + 1;
    const line = source.slice(pos, lineEnd);
    if (closeRe.test(line)) {
      return { bodyEnd: pos, afterFence: lineEnd };
    }
    pos = lineEnd;
  }
  return null;
}

function safePointBeforeLineLeader(source: string, holdIdx: number): number {
  const lineStart = source.lastIndexOf("\n", holdIdx - 1) + 1;
  const before = source.slice(lineStart, holdIdx);
  if (LEADER_ONLY_RE.test(before)) return lineStart;
  return holdIdx;
}

/**
 * Computes the largest strictly-monotonic safe Markdown prefix length `end` (`0 <= end <= source.length`)
 * before any unclosed or Rich-UI-triggering construct (JSX tags, top-level JS statements, unwrapped
 * MDX fences, residual tool markup, and optionally display math / pipe tables).
 *
 * Monotonicity guarantee: appending characters to `source` never moves `end` backwards and never
 * rewrites bytes before `end`, so incremental `delta = nextText.slice(prevText.length)` is lossless
 * and O(N) over the entire stream.
 */
export function computeSafeMarkdownEnd(source: string, opts: SafeMarkdownOptions): number {
  let i = 0;
  let openFenceChar: string | null = null;
  let openFenceLen = 0;

  while (i < source.length) {
    const atLineStart = i === 0 || source[i - 1] === "\n";

    if (atLineStart) {
      const nl = source.indexOf("\n", i);
      const lineEnd = nl === -1 ? source.length : nl;
      const rawLine = source.slice(i, lineEnd);
      const trimmed = rawLine.trimStart();

      // Inside a confirmed literal code fence: every character is safe prose until the closing fence line.
      if (openFenceChar !== null) {
        const closeRe = new RegExp(`^[ \\t]{0,3}${openFenceChar}{${openFenceLen},}[ \\t]*$`);
        if (closeRe.test(rawLine)) {
          if (nl === -1) return source.length;
          openFenceChar = null;
          openFenceLen = 0;
          i = nl + 1;
          continue;
        }
        i = nl === -1 ? source.length : nl + 1;
        continue;
      }

      // Hold bare leading spaces on an incomplete new line (could precede `const`, `|`, or ```` ``` ````).
      if (trimmed.length === 0) {
        if (nl === -1) return i;
        i = nl + 1;
        continue;
      }

      // Hold bare heading/list leader at EOF until the first content character arrives.
      if (nl === -1 && LEADER_ONLY_RE.test(rawLine)) {
        return i;
      }

      // 1. Potential fenced code block at line start (` ``` ` or ` ~~~ `).
      const leadingIndent = rawLine.length - trimmed.length;
      if (leadingIndent <= 3 && (trimmed[0] === "`" || trimmed[0] === "~")) {
        const ch = trimmed[0]!;
        let run = 0;
        while (run < trimmed.length && trimmed[run] === ch) run++;
        if (run < 3 && nl === -1 && run === trimmed.length) {
          // Could still grow into ``` or ~~~.
          return i;
        }
        if (run >= 3) {
          if (nl === -1) return i; // Info-string line still streaming.
          const info = trimmed.slice(run).trim();
          const lang = (info.split(/\s+/)[0] ?? "").toLowerCase();
          if (!opts.unwrapFences || PRESERVED_NON_UI_LANG_RE.test(lang)) {
            openFenceChar = ch;
            openFenceLen = run;
            i = nl + 1;
            continue;
          }
          if (EXPLICIT_UI_FENCE_LANGS.has(lang)) {
            return i;
          }
          // Unlabeled or js/ts fence: check whether body is UI MDX or literal code.
          const closed = findClosingFenceLineEnd(source, nl + 1, ch, run);
          if (closed) {
            const inner = source.slice(nl + 1, closed.bodyEnd);
            if (INLINE_STATE_RE.test(inner) || opts.uiTagRe.test(inner)) {
              return i;
            }
            i = closed.afterFence;
            continue;
          }
          if (AMBIGUOUS_JS_FENCE_LANGS.has(lang)) {
            // Wait until the first non-empty line finishes; stream non-UI JS tutorials live.
            let scan = nl + 1;
            let firstLine: string | null = null;
            while (scan < source.length) {
              const nextNl = source.indexOf("\n", scan);
              if (nextNl === -1) break;
              const candidate = source.slice(scan, nextNl).trim();
              scan = nextNl + 1;
              if (candidate.length > 0) {
                firstLine = candidate;
                break;
              }
            }
            if (
              firstLine === null ||
              firstLine.startsWith("<") ||
              /^(?:export\s+)?(?:const|let|var)\b/.test(firstLine) ||
              INLINE_STATE_RE.test(source.slice(nl + 1)) ||
              opts.uiTagRe.test(source.slice(nl + 1))
            ) {
              return i;
            }
            openFenceChar = ch;
            openFenceLen = run;
            i = nl + 1;
            continue;
          }
          // Unlabeled open fence: hold until closing fence confirms it is not MDX.
          return i;
        }
      }

      // 2. Top-level JS declaration / hook prefix at line start.
      if (nl === -1 && JS_DECL_PREFIXES.some((prefix) => prefix.startsWith(trimmed))) {
        return i;
      }
      if (isLikelyJsStatementStart(trimmed)) {
        return i;
      }

      // 3. Pipe table at line start (only when `onlyWhenRichUI` upgrades pipe tables).
      if (opts.holdPipeTables && trimmed.startsWith("|")) {
        if (nl === -1) return i;
        const line2Start = nl + 1;
        if (line2Start >= source.length) return i;
        const nl2 = source.indexOf("\n", line2Start);
        const line2 = source.slice(line2Start, nl2 === -1 ? source.length : nl2);
        const line2Trim = line2.trim();
        if (line2Trim.length === 0) {
          if (nl2 === -1) return i;
          // Blank line after `| ...`: not a pipe table -> advance past line 1.
        } else if (line2Trim.startsWith("|")) {
          if (nl2 === -1 || /^[|:\s-]+$/.test(line2Trim)) {
            return i;
          }
        }
      }
    }

    const ch = source[i]!;

    // Escaped character (`\$`, `\<`, `\[`, etc.).
    if (ch === "\\") {
      if (i + 1 >= source.length) return safePointBeforeLineLeader(source, i);
      if (opts.holdDisplayMath && source[i + 1] === "[") {
        return safePointBeforeLineLeader(source, i);
      }
      i += 2;
      continue;
    }

    // Inline backtick code span: literal code inside backticks never triggers JSX/math/JS hold-back.
    if (ch === "`") {
      let ticks = 0;
      while (i + ticks < source.length && source[i + ticks] === "`") ticks++;
      const marker = "`".repeat(ticks);
      const blankBreak = source.indexOf("\n\n", i + ticks);
      const searchEnd = blankBreak === -1 ? source.length : blankBreak;
      let closeIdx = -1;
      let cursor = i + ticks;
      while (cursor < searchEnd) {
        const found = source.indexOf(marker, cursor);
        if (found === -1 || found >= searchEnd) break;
        const beforeOk = source[found - 1] !== "`";
        const afterOk = source[found + ticks] !== "`";
        if (beforeOk && afterOk) {
          closeIdx = found;
          break;
        }
        cursor = found + 1;
      }
      if (closeIdx !== -1) {
        i = closeIdx + ticks;
        continue;
      }
      if (blankBreak === -1) {
        return safePointBeforeLineLeader(source, i);
      }
      i += ticks;
      continue;
    }

    // Display math `$$` (only when `onlyWhenRichUI` upgrades display math).
    if (opts.holdDisplayMath && ch === "$") {
      if (i + 1 >= source.length) return safePointBeforeLineLeader(source, i);
      if (source[i + 1] === "$") return safePointBeforeLineLeader(source, i);
      i += 1;
      continue;
    }

    // Potential JSX tag, fragment, or residual tool markup starting with `<`.
    if (ch === "<") {
      const rest = source.slice(i);
      if (rest === "<" || rest === "</") return safePointBeforeLineLeader(source, i);
      if (rest.startsWith("<>") || rest.startsWith("</>") || rest.startsWith("<|") || rest.startsWith("<｜")) {
        return safePointBeforeLineLeader(source, i);
      }
      const tagMatch = /^<\/?([A-Za-z][A-Za-z0-9_-]*)/.exec(rest);
      if (tagMatch) {
        const name = tagMatch[1]!;
        const afterIdx = tagMatch[0]!.length;
        const complete = afterIdx < rest.length;
        if (isPotentialUiOrToolTag(name, complete, opts.uiTagNames)) {
          return safePointBeforeLineLeader(source, i);
        }
      }
      i += 1;
      continue;
    }

    i += 1;
  }

  return source.length;
}
