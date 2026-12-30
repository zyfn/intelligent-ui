/**
 * Inline phrasing & math detection helpers for Stage-2 MDX preprocessing:
 * - Distinguishes genuine inline LaTeX (`$x^2$`, `$a$`, `$2a$`, `$-b$`, `$3^2-5\times3+6=0$`, `$+$`, `$-5$`)
 *   from currency prose (`$100 ... $105`).
 * - Converts inline Markdown emphasis (`**bold**`, `*italic*`) interleaved with inline JSX sentinels
 *   (e.g. `**$\pm$ 是两个答案**` or `三个**系数**：$a$`) into structured `<Text strong={true}>` / `<Text italic={true}>`
 *   so raw `**` markers never leak into rendered `<Text>`.
 */

export function escapeTemplateChunk(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
}

export function extractDeclaredIdentifiers(jsBlocks: readonly string[]): Set<string> {
  const ids = new Set<string>();
  const declRe = /\b(?:const|let|var|function)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/g;
  const destructRe = /\b(?:const|let|var)\s*[\[{]([^\]}]+)[\]}]/g;
  for (const block of jsBlocks) {
    let m: RegExpExecArray | null;
    while ((m = declRe.exec(block)) !== null) {
      if (m[1]) ids.add(m[1]);
    }
    while ((m = destructRe.exec(block)) !== null) {
      const inner = m[1] ?? "";
      for (const part of inner.split(",")) {
        const cleaned = part.trim().split("=")[0]?.split(":").pop()?.trim().replace(/^\.\.\./, "");
        if (cleaned && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(cleaned)) {
          ids.add(cleaned);
        }
      }
    }
  }
  return ids;
}

export function buildQuotedMarkdownJsx(
  quotedBlocks: ReadonlyArray<{ readonly isTemplate: boolean; readonly body: string }>
): string {
  const prefixLines = (text: string) =>
    text
      .split("\n")
      .map((line) => (line.length > 0 ? `> ${line}` : ">"))
      .join("\n");
  const anyTemplate = quotedBlocks.some((b) => b.isTemplate);
  if (!anyTemplate) {
    const joined = quotedBlocks.map((b) => prefixLines(b.body)).join("\n>\n");
    return `<Markdown>{${JSON.stringify(joined)}}</Markdown>`;
  }
  const tpl = quotedBlocks
    .map((b) => prefixLines(b.isTemplate ? b.body : escapeTemplateChunk(b.body)))
    .join("\n>\n");
  return `<Markdown>{\`${tpl}\`}</Markdown>`;
}

export function extractReadableJsxText(jsx: string): string {
  const mathVal = /\bvalue=\{("(?:\\.|[^"\\])*")\}/.exec(jsx);
  if (mathVal?.[1]) {
    try {
      return (JSON.parse(mathVal[1]) as string)
        .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "$1/$2")
        .replace(/\\(?:approx)\b/g, "≈")
        .replace(/\\(?:le|leq)\b/g, "≤")
        .replace(/\\(?:ge|geq)\b/g, "≥")
        .replace(/\\times\b/g, "×")
        .replace(/\\cdot\b/g, "·")
        .replace(/\\pm\b/g, "±")
        .replace(/\\(?:to|rightarrow)\b/g, "→")
        .trim();
    } catch { /* fall through */ }
  }
  const labelVal = /\blabel="([^"]+)"/.exec(jsx);
  if (labelVal?.[1]) return labelVal[1];
  return jsx
    .replace(/<[^>]+>/g, "")
    .replace(/\{JSON\.stringify\(([^)]+)\)\}/g, "$1")
    .replace(/\{"([^"]*)"\}/g, "$1")
    .trim();
}

const JS_STATEMENT_START_RE =
  /^(?:(?:const|let|var)\s+(?:[\[{]|[A-Za-z_$][\w$]*(?:\s*(?:[=;,]|$)))|(?:async\s+)?function(?:\s*\*|\s+[A-Za-z_$][\w$]*\s*\(|\s*\()|export\s+(?:default\b|const\b|let\b|var\b|function\b|async\s+function\b|class\b|\{|\*)|import\s*(?:\(|['"*{]|[A-Za-z_$][\w$]*\s*(?:from\b|,))|class\s+(?:[A-Za-z_$][\w$]*\s*(?:extends\b|\{)|\{)|try\s*\{|do\s*(?:\{|[^\n]*\bwhile\s*\()|return(?:\s*(?:;|$|[(\[{<'"`!~+\-\d])|\s+(?:new|typeof|void|delete|await|function|async|true|false|null|undefined)\b|\s+[A-Za-z_$][\w$]*(?:\s*(?:[;.,(\[?:=+\-*/%&|^!<>]|$)))|throw\s+(?:new\b|['"`\[{(]|[A-Za-z_$][\w$]*(?:\s*(?:[;.(\[]|$)))|if\s*\(|for\s*\(|while\s*\(|switch\s*\(|with\s*\(|debugger\b(?:\s*;|\s*$)|\/\/|\/\*)/;

const EXPLICIT_SECURITY_CALL_RE =
  /^(?:eval|Function|AsyncFunction|GeneratorFunction|AsyncGeneratorFunction|Promise|FinalizationRegistry|fetch|setTimeout|setInterval|setImmediate|queueMicrotask)\s*\(|^(?:globalThis|window|document|process|self|Reflect|Proxy|XMLHttpRequest|WebSocket)\b/;

/** Distinguishes genuine top-level JS/ESM statements from prose starting with JS keywords (`let's ...`, `return to ...`, `try the ...`, `do not ...`). */
export function isLikelyJsStatementStart(trimmed: string): boolean {
  return JS_STATEMENT_START_RE.test(trimmed) || EXPLICIT_SECURITY_CALL_RE.test(trimmed);
}

export function isLikelyInlineLatex(formula: string): boolean {
  if (formula.length === 0 || formula.length > 240) return false;
  if (/^\s|\s$/.test(formula)) return false;
  // Reject pure currency amounts (`$100`, `$105.50`, `$1,200`) or prose bridged between two dollar amounts (`$100 实际可能扣 $105`)
  if (/^[\d,.]+(?:\s*(?:美元|USD|起|左右|以上|以下|以内))?$/i.test(formula)) return false;
  if (/^\d[\d,.]*\s+[\u4e00-\u9fff]/.test(formula)) return false;
  // Explicit LaTeX command, superscript, subscript, or equation (`$3^2-5\times3+6=0$`, `$N=2$`, `$\pm$`, `$x^2$`)
  if (/\\[A-Za-z]+|[_^=]/.test(formula)) return true;
  // Single Latin variable letter (`$a$`, `$b$`, `$x$`, `$N$`, `$t$`, `$C$`)
  if (/^[A-Za-z]$/.test(formula)) return true;
  // Simple algebraic terms / expressions with operators or parentheses (`$2a$`, `$-b$`, `$n-1$`, `$n+1$`, `$(1+r)$`, `$S/S_0$`, `$4ac$`, `$2x-3$`)
  if (
    /^[+-]?[A-Za-z0-9()+\-*/.,\s]{1,32}$/.test(formula) &&
    /[A-Za-z]/.test(formula) &&
    !/[A-Za-z]{4,}/.test(formula) &&
    !/\b(?:USD|EUR|GBP|JPY|CNY|RMB|HKD|SGD|AUD|CAD|CHF|KRW|THB|per|day|days|night|hrs?|mins?|secs?|wk|mo|yr|to|or|and|for|of|in|at|by)\b/i.test(formula)
  ) {
    return true;
  }
  // Isolated math signs or signed numbers (`$+$`, `$-$`, `$+5$`, `$-5$`, `$-25$`)
  if (/^[+-](?:\d+(?:\.\d+)?)?$/.test(formula)) return true;
  return false;
}

export type InlinePart = { kind: "str"; val: string } | { kind: "jsx"; code: string; isBlock?: boolean };

function renderItalicizedStr(val: string): string {
  const segs = val.split(/(?<!\*)\*(?!\*)/);
  if (segs.length < 3 || segs.length % 2 === 0) {
    return `{${JSON.stringify(val)}}`;
  }
  let out = "";
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    if (!s) continue;
    out += i % 2 === 1 ? `<Text italic={true}>{${JSON.stringify(s)}}</Text>` : `{${JSON.stringify(s)}}`;
  }
  return out;
}

export function renderInlinePartsAsJsxChildren(parts: ReadonlyArray<InlinePart>): string {
  const tokens: Array<InlinePart | { kind: "strong" }> = [];
  for (const p of parts) {
    if (p.kind === "jsx") {
      tokens.push(p);
      continue;
    }
    const segs = p.val.split("**");
    for (let idx = 0; idx < segs.length; idx++) {
      if (segs[idx]!.length > 0) tokens.push({ kind: "str", val: segs[idx]! });
      if (idx < segs.length - 1) tokens.push({ kind: "strong" });
    }
  }

  const strongCount = tokens.filter((t) => t.kind === "strong").length;
  const hasBalancedStrong = strongCount >= 2 && strongCount % 2 === 0;
  let inStrong = false;
  let strongBuf = "";
  let out = "";

  for (const tok of tokens) {
    if (tok.kind === "strong") {
      if (!hasBalancedStrong) {
        out += '{"**"}';
      } else if (!inStrong) {
        inStrong = true;
        strongBuf = "";
      } else {
        inStrong = false;
        out += `<Text strong={true}>${strongBuf}</Text>`;
        strongBuf = "";
      }
      continue;
    }
    const piece = tok.kind === "str" ? renderItalicizedStr(tok.val) : tok.code;
    if (inStrong) strongBuf += piece;
    else out += piece;
  }
  if (inStrong && strongBuf) out += strongBuf;
  return out;
}

/**
 * Deduplicates immediately adjacent identical display `<Math block={true} ... />` blocks
 * emitted when an LLM outputs both `<Math block={true} value="..." />` and `$$...$$` for the same equation.
 */
function normalizeMathFingerprint(jsx: string): string | null {
  const trimmed = jsx.trim();
  if (!/^<Math\b/.test(trimmed)) return null;
  if (!/\bblock(?:\s*=\s*\{true\}|\b(?=\s|\/?>))/.test(trimmed)) return null;
  let val: string | null = null;
  const exprQuoted = /\bvalue\s*=\s*\{\s*("(?:\\.|[^"\\])*")\s*\}/.exec(trimmed);
  if (exprQuoted?.[1]) {
    try {
      val = JSON.parse(exprQuoted[1]) as string;
    } catch {
      val = null;
    }
  } else {
    const rawAttr = /\bvalue\s*=\s*"((?:\\.|[^"\\])*)"/.exec(trimmed);
    if (rawAttr?.[1]) {
      val = rawAttr[1].replace(/\\\\/g, "\\");
    }
  }
  if (!val) return null;
  return val
    .replace(/\\dfrac\b/g, "\\frac")
    .replace(/\\,|\\;|\\:|\\!/g, "")
    .replace(/\{([A-Za-z0-9])\}/g, "$1")
    .replace(/\s+/g, "");
}

export function dedupeAdjacentDisplayMathBlocks(blocks: readonly string[]): string[] {
  const out: string[] = [];
  let prevMathFp: string | null = null;
  for (const b of blocks) {
    const fp = normalizeMathFingerprint(b);
    if (fp !== null && fp === prevMathFp) {
      continue;
    }
    out.push(b);
    prevMathFp = fp;
  }
  return out;
}

const KNOWN_HTML_INLINE_OR_BLOCK_TAGS =
  "a|abbr|article|aside|b|blockquote|br|center|cite|code|del|details|div|em|font|footer|h[1-6]|header|hr|i|img|li|main|mark|nav|ol|p|pre|s|section|small|span|strike|strong|sub|summary|sup|table|tbody|td|th|thead|tr|u|ul";

const STRAY_OR_KNOWN_CLOSING_HTML_RE = new RegExp(
  `</(?:${KNOWN_HTML_INLINE_OR_BLOCK_TAGS})\\s*>`,
  "gi"
);
const KNOWN_OPENING_HTML_TAG_RE = new RegExp(
  `<(?:${KNOWN_HTML_INLINE_OR_BLOCK_TAGS})(?:\\s+[^<>]*)?\\s*/?>`,
  "gi"
);
const TRUNCATED_UNCLOSED_HTML_TAG_RE = new RegExp(
  `</?(?:${KNOWN_HTML_INLINE_OR_BLOCK_TAGS})(?:\\s+[^<>\\n]*)?$`,
  "gim"
);

/**
 * Sanitizes raw, stray, or truncated HTML fragments inside Markdown prose (after Stage-1 JSX
 * extraction, so disallowed full JSX-like attacks like `<div><Text>...` or `<script>` remain
 * caught by the AST security guard). Preserves math comparisons (`< 1.2m`) and code spans.
 */
export function sanitizeMarkdownHtmlFragment(raw: string): string {
  if (!raw || !raw.includes("<")) return raw;
  let out = raw;
  out = out.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  out = out.replace(/<br\s*\/?>|<\/br\s*>/gi, "\n");
  out = out.replace(/<hr\s*\/?>/gi, "\n---\n");
  out = out.replace(
    /<a\b[^>]*\bhref\s*=\s*(?:"(https?:\/\/[^"]+)"|'(https?:\/\/[^']+)')[^>]*>([\s\S]*?)<\/a\s*>/gi,
    (_m, dq: string | undefined, sq: string | undefined, label: string) => {
      const url = dq ?? sq ?? "";
      const cleanLabel = label.replace(/<[^>]+>/g, "").trim();
      return cleanLabel ? `[${cleanLabel}](${url})` : url;
    }
  );
  out = out.replace(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)\s*>/gi, "**$1**");
  out = out.replace(/<(?:i|em)\b[^>]*>([\s\S]*?)<\/(?:i|em)\s*>/gi, "*$1*");
  out = out.replace(/<(?:s|del|strike)\b[^>]*>([\s\S]*?)<\/(?:s|del|strike)\s*>/gi, "~~$1~~");
  out = out.replace(STRAY_OR_KNOWN_CLOSING_HTML_RE, "");
  out = out.replace(KNOWN_OPENING_HTML_TAG_RE, "");
  out = out.replace(TRUNCATED_UNCLOSED_HTML_TAG_RE, "");
  return out;
}

/**
 * Detects benign inline HTML formatting tags (`<font>`, `<span>`, `<a>`, `<b>`, `<strong>`,
 * `<i>`, `<em>`, `<u>`, `<s>`, `<sup>`, `<sub>`, `<small>`, `<mark>`, `<center>`), stray
 * closing HTML tags (`</span>`, `</font>`, `</p>`, `</div>`), HTML comments, or truncated
 * unclosed HTML tags (`<span class="foo`) starting at `src[startIdx] === '<'` in Markdown prose.
 * Deliberately leaves security-tested tags (`<div>`, `<script>`, `<style>`, `<iframe>`) untouched
 * when complete so AST security guards continue to hard-reject them.
 */
const BENIGN_INLINE_HTML_TAG_NAMES =
  "a|abbr|b|center|cite|del|em|font|i|mark|s|small|span|strike|strong|sub|sup|u";

export function scanMalformedHtmlInMarkdown(
  src: string,
  startIdx: number
): { readonly endIdx: number; readonly replacement: string } | null {
  if (src[startIdx] !== "<") return null;
  const slice = src.slice(startIdx);
  // HTML comment (complete or truncated)
  const commentMatch = /^<!--[\s\S]*?(?:-->|$)/.exec(slice);
  if (commentMatch) return { endIdx: startIdx + commentMatch[0].length, replacement: "" };
  // Paired benign `<a href="https://...">label</a>` -> `[label](url)`
  const anchorMatch = /^<a\b[^>]*\bhref\s*=\s*(?:"(https?:\/\/[^"]+)"|'(https?:\/\/[^']+)')[^>]*>([\s\S]*?)<\/a\s*>/i.exec(slice);
  if (anchorMatch) {
    const url = anchorMatch[1] ?? anchorMatch[2] ?? "";
    const label = (anchorMatch[3] ?? "").replace(/<[^>]+>/g, "").trim();
    return { endIdx: startIdx + anchorMatch[0].length, replacement: label ? `[${label}](${url})` : url };
  }
  // Complete benign inline opening tags (`<font ...>`, `<span ...>`, `<b>`, etc.) -> Markdown or stripped
  const benignOpenMatch = new RegExp(`^<(${BENIGN_INLINE_HTML_TAG_NAMES})(?:\\s+[^<>]*)?\\s*/?>`, "i").exec(slice);
  if (benignOpenMatch) {
    const tag = (benignOpenMatch[1] ?? "").toLowerCase();
    const rep = tag === "b" || tag === "strong" ? "**" : tag === "i" || tag === "em" ? "*" : tag === "s" || tag === "del" || tag === "strike" ? "~~" : "";
    return { endIdx: startIdx + benignOpenMatch[0].length, replacement: rep };
  }
  // Stray closing HTML tag (`</span>`, `</font>`, `</br>`, `</div>`, `</b>`, `</a>`, etc.)
  const closeMatch = new RegExp(`^</(${KNOWN_HTML_INLINE_OR_BLOCK_TAGS})\\s*>`, "i").exec(slice);
  if (closeMatch) {
    const tag = (closeMatch[1] ?? "").toLowerCase();
    const rep = tag === "br" ? "\n" : tag === "b" || tag === "strong" ? "**" : tag === "i" || tag === "em" ? "*" : tag === "s" || tag === "del" || tag === "strike" ? "~~" : "";
    return { endIdx: startIdx + closeMatch[0].length, replacement: rep };
  }
  // Truncated/unclosed HTML opening tag (`<span class="x` or `<font color="red` with no closing `>` before EOL)
  const lineEnd = slice.indexOf("\n");
  const lineSlice = lineEnd === -1 ? slice : slice.slice(0, lineEnd);
  if (!lineSlice.includes(">")) {
    const truncMatch = new RegExp(`^</?(?:${KNOWN_HTML_INLINE_OR_BLOCK_TAGS})(?:\\s+[^<>\\n]*)?$`, "i").exec(lineSlice);
    if (truncMatch) return { endIdx: startIdx + truncMatch[0].length, replacement: "" };
  }
  return null;
}
