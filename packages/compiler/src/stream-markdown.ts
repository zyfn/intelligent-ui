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
  /^(?:python|py|swift|bash|sh|zsh|shell|json|sql|go|rust|java|kotlin|c|cpp|csharp|ruby|php|yaml|yml|toml|ini|diff|mermaid|csv|plaintext|text|css|html|md|markdown)$/i;

const EXPLICIT_UI_FENCE_LANGS = new Set(["mdx", "jsx", "tsx", "mx"]);
const AMBIGUOUS_JS_FENCE_LANGS = new Set(["js", "javascript", "ts", "typescript"]);
const NON_UI_PROGRAMMING_MARKER_RE =
  /(?:^|\n)[ \t]*(?:import\s+(?:[\w*{]|\()|from\s+['"]|export\s+type\b|interface\s+[A-Z])|<\/?(?:div|span|p|section|article|header|footer|main|nav|form|ul|ol|li|h[1-6]|a|img|table|thead|tbody|tr|td|th|input|label|script|style)(?=[\s/>])|\bclassName\s*=/;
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

function isNonUiProgrammingExample(inner: string, lang: string): boolean {
  // Explicit `mdx` / `mx` fences are DIL-specific; `jsx`/`tsx`/`js`/`ts`/unlabeled blocks
  // containing `import`, `className=`, or raw HTML tags (`<div>`, `<span>`, etc.) are regular code samples.
  if (lang === "mdx" || lang === "mx") return false;
  return NON_UI_PROGRAMMING_MARKER_RE.test(inner);
}

function isLikelyUiFenceBody(
  inner: string,
  uiTagRe: RegExp,
  lang: string,
  nestedInExplicitUiFence: boolean
): boolean {
  if (isNonUiProgrammingExample(inner, lang)) return false;
  const unmasked = stripMarkdownCodeForDetection(inner);
  if (INLINE_STATE_RE.test(unmasked) || uiTagRe.test(unmasked)) return true;
  if (nestedInExplicitUiFence && EXPLICIT_UI_FENCE_LANGS.has(lang)) return true;
  if (
    (lang === "mdx" || lang === "mx") &&
    (/<[A-Z][A-Za-z0-9]*\b/.test(unmasked) ||
      unmasked.split("\n").some((line) => isLikelyJsStatementStart(line.trimStart())))
  ) {
    return true;
  }
  return false;
}

export interface UnwrapMdxFencesResult {
  readonly text: string;
  readonly unwrappedExplicitUiFence: boolean;
}

interface FenceStackFrame {
  readonly openIdx: number;
  readonly char: string;
  readonly len: number;
  readonly lang: string;
  readonly preserved: boolean;
}

/**
 * Stack-aware unwrapper for outer, inline, nested/duplicate, or unclosed UI fences
 * (```` ```mdx / ```jsx / ```tsx ````) while preserving genuine non-UI programming snippets
 * (`python`, `swift`, `html`, `markdown`, React/HTML tutorials with `import`/`<div>`/`className=`, etc.)
 * and nested literal code blocks inside an outer UI fence.
 */
export function unwrapMdxFencesDetailed(
  text: string,
  components?: ComponentRegistry
): UnwrapMdxFencesResult {
  const lines = String(text || "").trim().split("\n");
  const dropLines = new Set<number>();
  const preservedLines = new Set<number>();
  const uiTagRe = buildUiTagRegex(components);
  const stack: FenceStackFrame[] = [];
  let unwrappedExplicitUiFence = false;

  const collectActiveInner = (start: number, endExclusive: number): string => {
    const out: string[] = [];
    for (let k = start; k < endExclusive; k++) {
      if (!dropLines.has(k) && !preservedLines.has(k)) {
        out.push(lines[k]!);
      }
    }
    return out.join("\n");
  };

  const markPreservedRange = (start: number, endInclusive: number): void => {
    for (let k = start; k <= endInclusive; k++) preservedLines.add(k);
  };

  const hasEnclosingExplicitUiFence = (): boolean =>
    stack.some((frame) => !frame.preserved && EXPLICIT_UI_FENCE_LANGS.has(frame.lang));

  for (let i = 0; i < lines.length; i++) {
    const match = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(lines[i]!);
    if (!match) continue;
    const marker = match[1]!;
    const ch = marker[0]!;
    const len = marker.length;
    const info = (match[2] ?? "").trim();
    const lang = (info.split(/\s+/)[0] ?? "").toLowerCase();

    const top = stack.at(-1);

    // Inside an explicit non-UI fence (`python`, `markdown`, `html`, ...): ignore inner fences completely.
    if (top && top.preserved) {
      if (ch === top.char && len >= top.len && info === "") {
        stack.pop();
        markPreservedRange(top.openIdx, i);
      }
      continue;
    }

    // Matching closing fence for current UI-candidate frame.
    if (top && ch === top.char && len >= top.len && info === "") {
      stack.pop();
      const inner = collectActiveInner(top.openIdx + 1, i);
      const isEmptyFence = inner.trim().length === 0 && !Array.from({ length: i - top.openIdx - 1 }, (_, d) => top.openIdx + 1 + d).some((k) => preservedLines.has(k));
      const nestedInUi = hasEnclosingExplicitUiFence();
      const allowedLang =
        top.lang === "" ||
        EXPLICIT_UI_FENCE_LANGS.has(top.lang) ||
        AMBIGUOUS_JS_FENCE_LANGS.has(top.lang);

      if (isEmptyFence) {
        for (let k = top.openIdx; k <= i; k++) dropLines.add(k);
        if (EXPLICIT_UI_FENCE_LANGS.has(top.lang)) unwrappedExplicitUiFence = true;
      } else if (allowedLang && isLikelyUiFenceBody(inner, uiTagRe, top.lang, nestedInUi)) {
        dropLines.add(top.openIdx);
        dropLines.add(i);
        if (EXPLICIT_UI_FENCE_LANGS.has(top.lang)) unwrappedExplicitUiFence = true;
      } else {
        markPreservedRange(top.openIdx, i);
      }
      continue;
    }

    // Opening fence (either top-level or nested inside an open UI-candidate fence).
    stack.push({
      openIdx: i,
      char: ch,
      len,
      lang,
      preserved: PRESERVED_NON_UI_LANG_RE.test(lang),
    });
  }

  // Unwind any unclosed fences from innermost to outermost.
  while (stack.length > 0) {
    const top = stack.pop()!;
    if (top.preserved) {
      markPreservedRange(top.openIdx, lines.length - 1);
      continue;
    }
    const tail = collectActiveInner(top.openIdx + 1, lines.length);
    const hasPreservedChild = Array.from(
      { length: lines.length - top.openIdx - 1 },
      (_, d) => top.openIdx + 1 + d
    ).some((k) => preservedLines.has(k));
    const isExplicitMdxLang = EXPLICIT_UI_FENCE_LANGS.has(top.lang);
    const nestedInUi = hasEnclosingExplicitUiFence();

    if (tail.trim().length === 0 && !hasPreservedChild) {
      for (let k = top.openIdx; k < lines.length; k++) dropLines.add(k);
      if (isExplicitMdxLang) unwrappedExplicitUiFence = true;
    } else if (
      (isExplicitMdxLang && !isNonUiProgrammingExample(tail, top.lang)) ||
      ((top.lang === "" || AMBIGUOUS_JS_FENCE_LANGS.has(top.lang)) &&
        isLikelyUiFenceBody(tail, uiTagRe, top.lang, nestedInUi))
    ) {
      dropLines.add(top.openIdx);
      if (isExplicitMdxLang) unwrappedExplicitUiFence = true;
    } else {
      markPreservedRange(top.openIdx, lines.length - 1);
    }
  }

  return {
    text: (dropLines.size > 0 ? lines.filter((_, idx) => !dropLines.has(idx)) : lines).join("\n").trim(),
    unwrappedExplicitUiFence,
  };
}

export function unwrapMdxFences(text: string, components?: ComponentRegistry): string {
  return unwrapMdxFencesDetailed(text, components).text;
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
            const closed = findClosingFenceLineEnd(source, nl + 1, ch, run);
            if (closed && lang !== "mdx" && lang !== "mx") {
              const inner = source.slice(nl + 1, closed.bodyEnd);
              if (!isLikelyUiFenceBody(inner, opts.uiTagRe, lang, false)) {
                i = closed.afterFence;
                continue;
              }
            }
            return i;
          }
          // Unlabeled or js/ts fence: check whether body is UI MDX or literal code.
          const closed = findClosingFenceLineEnd(source, nl + 1, ch, run);
          if (closed) {
            const inner = source.slice(nl + 1, closed.bodyEnd);
            if (isLikelyUiFenceBody(inner, opts.uiTagRe, lang, false)) {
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
