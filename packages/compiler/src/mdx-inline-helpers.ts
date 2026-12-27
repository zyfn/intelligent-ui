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
        const cleaned = part.trim().split(/[:=]/).pop()?.trim().replace(/^\.\.\./, "");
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

export type InlinePart = { kind: "str"; val: string } | { kind: "jsx"; code: string };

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
