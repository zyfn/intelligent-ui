import { isLikelyInlineLatex, isLikelyJsStatementStart } from "./mdx-inline-helpers.js";

// Streaming only. The final compiler always receives the original document.
// Return the offset after a closed expression, -1 for a held suffix, or the
// same offset for ordinary prose (notably "$100 ... $105").
export function mathBoundary(text: string, at: number): number {
  const opener = text.slice(at, at + 2);
  const closer = opener === "$$" ? "$$" : opener === "\\[" ? "\\]" : opener === "\\(" ? "\\)" : null;
  if (closer) {
    const end = text.indexOf(closer, at + 2);
    return end === -1 ? -1 : end + 2;
  }
  if (text[at] !== "$") return at;
  if (at === text.length - 1) return -1;
  if (/\s/.test(text[at + 1]!)) return at;
  let end = at + 1;
  while (end < text.length && end - at <= 241 && text[end] !== "\n") {
    if (text[end] === "\\") { end += 2; continue; }
    if (text[end] === "$") return isLikelyInlineLatex(text.slice(at+1,end)) ? end+1 : at;
    end++;
  }
  if (end < text.length) return at;
  const tail = text.slice(at+1);
  // A complete price followed by prose, Markdown, or a percentage is
  // independent of operators that occur later (including URL queries).
  if (/^\d[\d,.]*(?:[-–—]\d[\d,.]*)?(?:\/\p{L}+)?(?:$|\s+(?!\s*[\\^_])|[，。；：!?)\]:])/u.test(tail)) return at;
  return (isLikelyInlineLatex(tail) || /^[\\({_^]/.test(tail) || /[\\^_=]$/.test(tail)) ? -1 : at;
}

// A pipe table is not legible until it has a header, alignment and at least
// one complete row. In particular, never display a half-written numeric cell.
export function tableBoundary(text: string, at: number): { end: number; held: boolean } {
  const rows: { start:number; value:string }[] = [];
  let next = at;
  while (next < text.length) {
    const nl = text.indexOf("\n",next);
    const value = text.slice(next, nl < 0 ? text.length : nl).trim();
    if (!value.startsWith("|")) break;
    rows.push({start:next,value});
    next = nl < 0 ? text.length : nl+1;
  }
  if (next < text.length || !rows.length) return {end:next,held:false};
  const delimiter = rows[1]?.value;
  if (delimiter && !/^[|:\s-]+$/.test(delimiter)) return {end:next,held:false};
  if (rows.length < 3) return {end:at,held:true};
  const count = (line: string) => line.replace(/\\\|/g,"").split("|").length;
  const last = rows.at(-1)!;
  if (last.value.endsWith("|") && !last.value.endsWith("\\|") && count(last.value) >= count(rows[0]!.value)) {
    return {end:next,held:false};
  }
  return {end:rows.length === 3 ? at : last.start,held:true};
}

const DECLARATIONS = ["export const ", "export default ", "const ", "let ", "var ", "function "];

export function waitingForContent(text: string): boolean {
  if (!text) return true;
  // A few first letters of a statement must not flash as a Markdown paragraph.
  if (DECLARATIONS.some(prefix => prefix.startsWith(text))) return true;
  const last = text.slice(text.lastIndexOf("\n")+1).trimStart();
  if (last && DECLARATIONS.some(prefix => prefix.startsWith(last))) return true;
  if (isLikelyJsStatementStart(last) && /^(?:export\s+)?(?:const|let|var)\s/.test(last) && !/<[A-Za-z]/.test(last) &&
      !/[;)}\]]$/.test(last)) return true;
  const visible = text
    .replace(/^[ \t]*(?:export\s+)?(?:const|let|var)\s+[^\n]*$/gm, line => isLikelyJsStatementStart(line.trimStart()) ? "" : line)
    .replace(/<\/?(?:Card|Col|Row|Grid|Carousel|Title|Text|Badge|MessageBreak|message_break|message-break|Spacer|Stack|StackItem)\b[^>]*>/g,"");
  return !visible.trim();
}

// Never use a partial program as a text fallback. Keep any preceding narrative
// until a later successful compile supplies a complete, accessible summary.
export function previewFallback(text: string): string {
  const stop = /(?:^|\n)\s*(?:(?:export\b|(?:const|let|var|function)\b(?!\s+[\p{L}_$][\p{L}\p{N}_$]*\s+\p{L}))|[|]|\x60{3}|~{3})|<\/?[A-Za-z]|[{}]|\$\$|\\[[(]/uy;
  let i = 0;
  while (i < text.length) {
    if (text[i] === "$" && text[i + 1] !== "$") {
      const end = mathBoundary(text, i);
      if (end < 0) break;
      if (end > i) { i = end; continue; }
    }
    if (text[i] === "\\" && text[i + 1] === "$") { i += 2; continue; }
    stop.lastIndex = i;
    if (stop.test(text)) break;
    i++;
  }
  const safe = text.slice(0, i);
  return stableInlineTail(safe.replace(/(?:^|\s)<\/?$/, "")).trim();
}

export function stableInlineTail(source: string): string {
  const lineStart = source.lastIndexOf("\n")+1;
  const line = source.slice(lineStart);
  if (line.includes("\x60") || line.includes("<") || line.includes("{")) return source;
  if (/^\s*(?:#{1,6}|[-+*]|\d+[.)])\s*$/.test(line)) return source.slice(0,lineStart);
  // Hold unfinished link destinations, never put a growing URL in the text.
  const link = /(!?)\[([^\]\n]*)\]\([^)\n]*$/.exec(line);
  if (link && link.index !== undefined) {
    return source.slice(0,lineStart+link.index) + (link[1] ? "" : link[2]!);
  }
  if (!line.includes("*") || line.includes("\\")) return source;
  // Preserve the author's exact partial copy for the plain-text transcript.
  if (line.endsWith("**") && line.split("**").length % 2 === 0) return source.slice(0,-2);
  if (line.endsWith("*") && !line.endsWith("**") && !line.slice(0,-1).includes("*")) return source.slice(0,-1);
  return source;
}


const EXPLICIT_UI_FENCE_LANG_SET = new Set(["mdx", "jsx", "tsx", "mx"]);
const REACT_TUTORIAL_MARKER_RE =
  /(?:^|\n)[ \t]*(?:import\s+(?:[\w*{]|\()|from\s+['"])|<\/?(?:div|span|p|form|ul|ol|li|h[1-6]|script|style)(?=[\s/>])|\bclassName\s*=/;

/**
 * Returns true when `source` leaves an explicit UI code fence (` ```mdx ` / ` ```jsx ` / ` ```tsx ` / ` ```mx `)
 * unclosed (including mismatched nested outer+inner UI fences with only a single closing fence)
 * whose body contains React state hooks or PascalCase JSX (not regular `import`/HTML tutorials).
 */
export function hasUnclosedUiFence(source: string): boolean {
  const lines = source.split("\n");
  const stack: Array<{ readonly char: string; readonly len: number; readonly lang: string; readonly line: number; readonly preserved: boolean }> = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(lines[i]!);
    if (!m) continue;
    const marker = m[1]!;
    const ch = marker[0]!;
    const len = marker.length;
    const info = (m[2] ?? "").trim();
    const lang = (info.split(/\s+/)[0] ?? "").toLowerCase();
    const top = stack.at(-1);
    if (top && top.preserved) {
      if (ch === top.char && len >= top.len && info === "") stack.pop();
      continue;
    }
    if (top && ch === top.char && len >= top.len && info === "") {
      stack.pop();
      continue;
    }
    stack.push({
      char: ch,
      len,
      lang,
      line: i,
      preserved: lang.length > 0 && !EXPLICIT_UI_FENCE_LANG_SET.has(lang) && !["js", "javascript", "ts", "typescript"].includes(lang),
    });
  }
  for (const frame of stack) {
    if (frame.preserved || !EXPLICIT_UI_FENCE_LANG_SET.has(frame.lang)) continue;
    const unclosedBody = lines.slice(frame.line + 1).join("\n");
    if (
      !REACT_TUTORIAL_MARKER_RE.test(unclosedBody) &&
      (/(?:^|\n)[ \t]*(?:export\s+)?(?:const|let|var)\s+[^=\n]*=\s*(?:useState|useId|useMemo|useCallback|useRef|useHostContext)\s*\(/.test(unclosedBody) ||
        /<[A-Z][A-Za-z0-9]*\b/.test(unclosedBody))
    ) {
      return true;
    }
  }
  return false;
}

// CommonMark accepts a partial tag, table separator or TeX delimiter as
// literal prose. Validate only what survived as prose after compilation.
// A valid table need not end with a pipe. Code samples remain literal.
export function interruptedMarkup(markdown: string): boolean {
  if (hasUnclosedUiFence(markdown)) return true;

  const prose = markdown
    .replace(/(^|\n)[ \t]*(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[ \t]*(?=\n|$)|$)/g, "$1")
    .replace(/(\x60+)[^\n]*?\1/g, "");
  if (/(?:^|\n)[ \t]*\|[^\n]*\|[ \t]*\n[ \t]*\|[ \t:|-]*-[ \t:|-]*$/u.test(prose)) return true;
  if (/(?:^|\s)<\/?(?:[A-Z][A-Za-z0-9]*|message[_-]break)(?:\s+[^<>\n]*)?\/?\s*$/.test(prose)) return true;
  if (/(?:^|\n)\s*(?:export\s+)?(?:const|let|var)\s+(?:[\w$]+|\[[^\]]*\])\s*=\s*(?:useState|useId|useMemo|useCallback|useRef|useHostContext)\s*\(/.test(prose)) return true;
  for (let i=0;i<prose.length;i++) {
    if (prose[i]!=="$" && prose[i]!=="\\") continue;
    if (prose[i]==="\\" && (prose[i+1]==="\\" || prose[i+1]==="$")) { i++; continue; }
    const edge=mathBoundary(prose,i);
    if (edge > i) { i=edge-1; continue; }
    if (edge < 0 && /^(?:\$\$|\\[\[(]|\$(?:\\[a-zA-Z]|[\w][^\n$]{0,238}[\\^_=]))/.test(prose.slice(i))) return true;
  }
  return false;
}
