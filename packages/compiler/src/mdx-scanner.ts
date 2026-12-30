/**
 * Stage 1 fault-tolerant JSX & tag normalizer modeled after DIL's character-level scanner:
 * - Maps standard HTML typography/structure tags (`<p>`, `<b>`, `<i>`, `<br/>`, `<hr/>`, `<h1>..<h6>`)
 *   to canonical primitives, while leaving dangerous HTML tags (`<script>`, `<iframe>`, `<style>`,
 *   `<object>`, `<embed>`) untouched so AST security validation deterministically rejects them.
 * - Escapes bare `>` (`{">"}`) and non-tag `<` (`{"<"}`) inside JSX child text so prose like
 *   `<Text>Phase A > Phase B</Text>` or `<Text>count < 10</Text>` never crashes Acorn-JSX.
 * - Auto-balances unclosed or orphan closing JSX tags inside JSX trees (`<Card><Text>hi</Card>`).
 */

interface TagMapping {
  readonly tag: string;
  readonly extraProps?: string;
  readonly selfClosingReplacement?: string;
}

const BENIGN_TAG_MAP: Readonly<Record<string, TagMapping>> = {
  p: { tag: "Text" },
  P: { tag: "Text" },
  b: { tag: "Text", extraProps: "strong={true}" },
  B: { tag: "Text", extraProps: "strong={true}" },
  strong: { tag: "Text", extraProps: "strong={true}" },
  i: { tag: "Text", extraProps: "italic={true}" },
  em: { tag: "Text", extraProps: "italic={true}" },
  u: { tag: "Text" },
  s: { tag: "Text", extraProps: "lineThrough={true}" },
  del: { tag: "Text", extraProps: "lineThrough={true}" },
  strike: { tag: "Text", extraProps: "lineThrough={true}" },
  small: { tag: "Text", extraProps: 'variant="caption" color="secondary"' },
  SMALL: { tag: "Text", extraProps: 'variant="caption" color="secondary"' },
  section: { tag: "Col" },
  article: { tag: "Col" },
  header: { tag: "Col" },
  footer: { tag: "Col" },
  main: { tag: "Col" },
  aside: { tag: "Col" },
  nav: { tag: "Col" },
  ul: { tag: "Col" },
  UL: { tag: "Col" },
  ol: { tag: "Col" },
  OL: { tag: "Col" },
  li: { tag: "Text" },
  LI: { tag: "Text" },
  svg: { tag: "Svg" },
  SVG: { tag: "Svg" },
  details: { tag: "Card", extraProps: 'variant="soft"' },
  summary: { tag: "Text", extraProps: 'weight="semibold"' },
  h1: { tag: "Title", extraProps: "level={1}" },
  H1: { tag: "Title", extraProps: "level={1}" },
  h2: { tag: "Title", extraProps: "level={2}" },
  H2: { tag: "Title", extraProps: "level={2}" },
  h3: { tag: "Title", extraProps: "level={3}" },
  H3: { tag: "Title", extraProps: "level={3}" },
  h4: { tag: "Title", extraProps: "level={3}" },
  h5: { tag: "Title", extraProps: "level={3}" },
  h6: { tag: "Title", extraProps: "level={3}" },
  hr: { tag: "Divider", selfClosingReplacement: "<Divider />" },
  HR: { tag: "Divider", selfClosingReplacement: "<Divider />" },
  message_break: { tag: "MessageBreak" },
  MESSAGE_BREAK: { tag: "MessageBreak" },
  "message-break": { tag: "MessageBreak" },
  br: { tag: "br", selfClosingReplacement: '{"\\n"}' },
  BR: { tag: "br", selfClosingReplacement: '{"\\n"}' },
};

const VOID_HTML_TAGS = new Set([
  "br",
  "BR",
  "hr",
  "HR",
  "MessageBreak",
  "message-break",
  "message_break",
  "MESSAGE_BREAK",
]);

/**
 * Scans starting at `<` (`src[startIdx] === '<'`) and consumes one JSX opening/closing/self-closing
 * tag header up to its matching `>`, respecting quoted attribute strings and `{...}` attribute expressions.
 * Returns `null` if `<` does not begin a syntactically plausible JSX tag header.
 */
export interface ScannedTagHeader {
  readonly endIdx: number;
  readonly isFragmentOpen: boolean;
  readonly isFragmentClose: boolean;
  readonly isClosing: boolean;
  readonly selfClosing: boolean;
  readonly rawName: string;
  readonly rawAttrs: string;
}

export function scanJsxTagHeader(src: string, startIdx: number): ScannedTagHeader | null {
  const len = src.length;
  if (src[startIdx] !== "<") return null;
  if (src.startsWith("<>", startIdx)) {
    return {
      endIdx: startIdx + 2,
      isFragmentOpen: true,
      isFragmentClose: false,
      isClosing: false,
      selfClosing: false,
      rawName: "",
      rawAttrs: "",
    };
  }
  if (src.startsWith("</>", startIdx)) {
    return {
      endIdx: startIdx + 3,
      isFragmentOpen: false,
      isFragmentClose: true,
      isClosing: true,
      selfClosing: false,
      rawName: "",
      rawAttrs: "",
    };
  }

  let i = startIdx + 1;
  let isClosing = false;
  if (src[i] === "/") {
    isClosing = true;
    i += 1;
  } else if ((src[i] === " " || src[i] === "\t") && /^[ \t]+[A-Z][A-Za-z0-9]*[\s/>]/.test(src.slice(i))) {
    while (i < len && (src[i] === " " || src[i] === "\t")) i += 1;
  }
  // Do not consume HTML comments or `<!doctype`
  const nameMatch = /^[A-Za-z][A-Za-z0-9_-]*/.exec(src.slice(i));
  if (!nameMatch) return null;
  const rawName = nameMatch[0]!;
  i += rawName.length;

  const afterName = src[i] ?? "";
  if (afterName !== "" && !/[\s/>]/.test(afterName)) {
    return null;
  }

  if (isClosing) {
    while (i < len && /\s/.test(src[i]!)) i += 1;
    if (src[i] !== ">") return null;
    return {
      endIdx: i + 1,
      isFragmentOpen: false,
      isFragmentClose: false,
      isClosing: true,
      selfClosing: false,
      rawName,
      rawAttrs: "",
    };
  }

  const attrsStart = i;
  let braceDepth = 0;
  let quote: string | null = null;
  while (i < len) {
    const ch = src[i]!;
    if (quote) {
      if (ch === "\\") i += 2;
      else {
        if (ch === quote) quote = null;
        i += 1;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || (braceDepth > 0 && ch === "`")) {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === "\u201c") {
      quote = "\u201d";
      i += 1;
      continue;
    }
    if (ch === "{") {
      braceDepth += 1;
      i += 1;
      continue;
    }
    if (ch === "}") {
      if (braceDepth > 0) braceDepth -= 1;
      i += 1;
      continue;
    }
    if (braceDepth === 0) {
      if (ch === "/" && src[i + 1] === ">") {
        const rawAttrs = src.slice(attrsStart, i).trim();
        return {
          endIdx: i + 2,
          isFragmentOpen: false,
          isFragmentClose: false,
          isClosing: false,
          selfClosing: true,
          rawName,
          rawAttrs,
        };
      }
      if (ch === ">") {
        const rawAttrs = src.slice(attrsStart, i).trim();
        return {
          endIdx: i + 1,
          isFragmentOpen: false,
          isFragmentClose: false,
          isClosing: false,
          selfClosing: VOID_HTML_TAGS.has(rawName),
          rawName,
          rawAttrs,
        };
      }
      // An unquoted `<` at braceDepth 0 before `>` means the earlier `<` was a comparison operator (`a < b > c`), not a JSX tag!
      if (ch === "<") {
        return null;
      }
    }
    i += 1;
  }
  return null;
}

/**
 * Consumes one balanced JSX element or fragment starting at `src[startIdx] === '<'`,
 * normalizing benign HTML/chart aliases, escaping bare `>` / `<` inside JSX text children,
 * and auto-balancing unclosed inner tags.
 */
export function consumeAndNormalizeJsxSubtree(
  src: string,
  startIdx: number
): { readonly jsx: string; readonly endIdx: number; readonly rootTag: string } | null {
  const firstHeader = scanJsxTagHeader(src, startIdx);
  if (!firstHeader || firstHeader.isClosing) return null;

  const stack: Array<{ rawName: string; outName: string }> = [];
  let out = "";
  let i = startIdx;
  const len = src.length;

  const emitOpening = (hdr: ScannedTagHeader) => {
    if (hdr.isFragmentOpen) {
      stack.push({ rawName: "__FRAG__", outName: "" });
      out += "<>";
      return;
    }
    const mapped = BENIGN_TAG_MAP[hdr.rawName];
    if (mapped?.selfClosingReplacement) {
      out += stack.length === 0 && mapped.selfClosingReplacement.startsWith("{")
        ? `<Text>${mapped.selfClosingReplacement}</Text>`
        : mapped.selfClosingReplacement;
      return;
    }
    const outName = mapped ? mapped.tag : hdr.rawName;
    const cleanedAttrs = normalizeJsxAttributes(hdr.rawAttrs);
    const mergedAttrs = [mapped?.extraProps ?? "", cleanedAttrs].filter(Boolean).join(" ");
    const attrPart = mergedAttrs.length > 0 ? ` ${mergedAttrs}` : "";
    if (hdr.selfClosing) {
      out += `<${outName}${attrPart} />`;
    } else {
      stack.push({ rawName: hdr.rawName, outName });
      out += `<${outName}${attrPart}>`;
    }
  };

  emitOpening(firstHeader);
  i = firstHeader.endIdx;
  if (stack.length === 0) {
    const rootMapped = BENIGN_TAG_MAP[firstHeader.rawName]?.tag ?? firstHeader.rawName;
    return { jsx: out, endIdx: i, rootTag: rootMapped };
  }

  const rootTag = stack[0]!.outName || "Fragment";

  while (i < len && stack.length > 0) {
    const ch = src[i]!;

    // 1. JSX `{...}` expression container inside children
    if (ch === "{") {
      const exprRes = consumeBalancedBracesWithJsxNormalize(src, i);
      out += exprRes.code;
      i = exprRes.endIdx;
      continue;
    }

    // 2. Nested `<Tag>`, `</Tag>`, `<>`, `</>`
    if (ch === "<") {
      const hdr = scanJsxTagHeader(src, i);
      if (hdr) {
        if (hdr.isFragmentClose) {
          let pos = -1;
          for (let k = stack.length - 1; k >= 0; k--) {
            if (stack[k]!.rawName === "__FRAG__") {
              pos = k;
              break;
            }
          }
          if (pos !== -1) {
            while (stack.length - 1 > pos) {
              const unclosed = stack.pop()!;
              out += unclosed.rawName === "__FRAG__" ? "</>" : `</${unclosed.outName}>`;
            }
            stack.pop();
            out += "</>";
          }
          i = hdr.endIdx;
          continue;
        }
        if (hdr.isClosing) {
          if (VOID_HTML_TAGS.has(hdr.rawName)) {
            i = hdr.endIdx;
            continue;
          }
          const targetOut = BENIGN_TAG_MAP[hdr.rawName]?.tag ?? hdr.rawName;
          let pos = -1;
          for (let k = stack.length - 1; k >= 0; k--) {
            if (stack[k]!.rawName === hdr.rawName || stack[k]!.outName === targetOut) {
              pos = k;
              break;
            }
          }
          if (pos !== -1) {
            while (stack.length - 1 > pos) {
              const unclosed = stack.pop()!;
              out += unclosed.rawName === "__FRAG__" ? "</>" : `</${unclosed.outName}>`;
            }
            const matched = stack.pop()!;
            out += `</${matched.outName}>`;
          }
          // Orphan closing tag with no open match is silently dropped instead of crashing Acorn
          i = hdr.endIdx;
          continue;
        }
        emitOpening(hdr);
        i = hdr.endIdx;
        continue;
      }
      // Bare `<` in JSX text (e.g. `count < 10`): escape safely for Acorn-JSX
      out += '{"<"}';
      i += 1;
      continue;
    }

    // 3. Bare `>` in JSX text (e.g. `Phase A > Phase B`): escape safely for Acorn-JSX
    if (ch === ">") {
      out += '{">"}';
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  // Close any remaining unclosed tags at EOF
  while (stack.length > 0) {
    const unclosed = stack.pop()!;
    out += unclosed.rawName === "__FRAG__" ? "</>" : `</${unclosed.outName}>`;
  }

  return { jsx: out, endIdx: i, rootTag };
}

/**
 * Consumes `{ ... }` starting at `src[startIdx] === '{'`, normalizing any nested JSX elements
 * inside ternary / `.map(...)` expressions while leaving JS `>` / `<` comparison operators intact.
 */
function isPureObjectOrArrayLiteralExpr(expr: string): boolean {
  const inner = expr.startsWith("{") && expr.endsWith("}") ? expr.slice(1, -1).trim() : expr.trim();
  if (!inner.startsWith("{") && !inner.startsWith("[")) return false;
  let i = 0;
  const len = inner.length;
  while (i < len) {
    const ch = inner[i]!;
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      i += 1;
      while (i < len && inner[i] !== q) {
        if (inner[i] === "\\") i += 2;
        else i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === ";") return false;
    if (ch === "=" && inner[i + 1] === ">") return false;
    if (ch === "f" && /^function\b/.test(inner.slice(i))) return false;
    i += 1;
  }
  return true;
}

function fixObjectLiteralEqualsOutsideStrings(expr: string): string {
  // Only repair standalone object/array-literal prop expressions (`{{ amount = 650 }}` or
  // `{[{ name = "A" }]}`), never callback blocks (`onClick={() => { total = total + 1; }}`).
  if (!isPureObjectOrArrayLiteralExpr(expr)) return expr;
  let out = "";
  let i = 0;
  const len = expr.length;
  while (i < len) {
    const ch = expr[i]!;
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      let j = i + 1;
      while (j < len && expr[j] !== q) {
        if (expr[j] === "\\") j += 2;
        else j += 1;
      }
      if (j < len) j += 1;
      out += expr.slice(i, j);
      i = j;
      continue;
    }
    if (ch === "{" || ch === ",") {
      const m = /^([ \t\r\n]*[A-Za-z_$][A-Za-z0-9_$]*[ \t\r\n]*)=(?![=>])/.exec(expr.slice(i + 1));
      if (m) {
        out += ch + m[1]! + ":";
        i += 1 + m[0].length;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

function normalizeJsxAttributes(rawAttrs: string): string {
  if (!rawAttrs) return "";
  let attrs = rawAttrs
    .replace(/\bstroke-width(?=\s*=)/g, "strokeWidth")
    .replace(/\bstroke-dasharray(?=\s*=)/g, "strokeDasharray")
    .replace(/\bstroke-linecap(?=\s*=)/g, "strokeLinecap")
    .replace(/\bstroke-linejoin(?=\s*=)/g, "strokeLinejoin")
    .replace(/\bstroke-opacity(?=\s*=)/g, "strokeOpacity")
    .replace(/\bfill-opacity(?=\s*=)/g, "fillOpacity")
    .replace(/\btext-anchor(?=\s*=)/g, "textAnchor")
    .replace(/\bdominant-baseline(?=\s*=)/g, "dominantBaseline")
    .replace(/\bfont-size(?=\s*=)/g, "fontSize")
    .replace(/\bfont-weight(?=\s*=)/g, "fontWeight");
  let out = "";
  let i = 0;
  const len = attrs.length;

  while (i < len) {
    const ch = attrs[i]!;
    if (ch === "'" || ch === '"') {
      const q = ch;
      let j = i + 1;
      while (j < len && attrs[j] !== q) {
        if (attrs[j] === "\\") j += 2;
        else j += 1;
      }
      if (j < len) j += 1;
      out += attrs.slice(i, j);
      i = j;
      continue;
    }
    if (ch === "{") {
      const sub = consumeBalancedBracesWithJsxNormalize(attrs, i);
      out += fixObjectLiteralEqualsOutsideStrings(sub.code);
      i = sub.endIdx;
      continue;
    }
    if (ch === "=") {
      out += "=";
      i += 1;
      while (i < len && /\s/.test(attrs[i]!)) i += 1;
      const next = attrs[i] ?? "";
      if (next === "\u201c") {
        let j = i + 1;
        while (j < len && attrs[j] !== "\u201d") j += 1;
        out += JSON.stringify(attrs.slice(i + 1, j));
        i = j < len ? j + 1 : j;
        continue;
      }
      if (next && next !== '"' && next !== "'" && next !== "{") {
        let j = i;
        while (j < len && !/[\s/>]/.test(attrs[j]!)) j += 1;
        const bare = attrs.slice(i, j);
        if (bare === "true" || bare === "false" || /^-?\d+(?:\.\d+)?$/.test(bare)) {
          out += `{${bare}}`;
        } else {
          out += JSON.stringify(bare);
        }
        i = j;
        continue;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function consumeBalancedBracesWithJsxNormalize(
  src: string,
  startIdx: number
): { readonly code: string; readonly endIdx: number } {
  const len = src.length;
  let i = startIdx + 1;
  let depth = 1;
  let out = "{";
  // Track last significant JS character to distinguish JSX `<Tag` from JS comparison `x < Tag`
  let lastSig = "{";

  while (i < len && depth > 0) {
    const ch = src[i]!;
    const next = src[i + 1] ?? "";

    if (ch === "/" && next === "/") {
      const nl = src.indexOf("\n", i);
      const end = nl === -1 ? len : nl + 1;
      out += src.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && next === "*") {
      const close = src.indexOf("*/", i + 2);
      const end = close === -1 ? len : close + 2;
      out += src.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      let j = i + 1;
      while (j < len && src[j] !== q) {
        if (src[j] === "\\") j += 2;
        else j += 1;
      }
      if (j < len) j += 1;
      out += src.slice(i, j);
      lastSig = q;
      i = j;
      continue;
    }
    if (ch === "\u201c") {
      let j = i + 1;
      while (j < len && src[j] !== "\u201d" && src[j] !== "\n") j += 1;
      if (j < len && src[j] === "\u201d") {
        out += JSON.stringify(src.slice(i + 1, j));
        lastSig = '"';
        i = j + 1;
        continue;
      }
    }
    if (
      ch === "<" &&
      (next === ">" || /[A-Za-z]/.test(next)) &&
      /[({[:,;?=|&!~+\-*%^<>]/.test(lastSig)
    ) {
      const sub = consumeAndNormalizeJsxSubtree(src, i);
      if (sub) {
        out += sub.jsx;
        lastSig = ">";
        i = sub.endIdx;
        continue;
      }
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        out += "}";
        i += 1;
        break;
      }
    }
    out += ch;
    if (!/\s/.test(ch)) lastSig = ch;
    i += 1;
  }
  return { code: out, endIdx: i };
}

/**
 * Normalizes JSX subtrees inside pure JS+JSX source statements (for example `const view = <Card>...</Card>`).
 */
export function scanJsDelimiters(
  line: string,
  state: { paren: number; bracket: number; brace: number; inBlockComment: boolean; inTemplate: boolean }
): void {
  let i = 0;
  const len = line.length;
  while (i < len) {
    const ch = line[i]!;
    const next = line[i + 1] ?? "";
    if (state.inBlockComment) {
      if (ch === "*" && next === "/") {
        state.inBlockComment = false;
        i += 2;
      } else i += 1;
      continue;
    }
    if (state.inTemplate) {
      if (ch === "\\") i += 2;
      else if (ch === "`") {
        state.inTemplate = false;
        i += 1;
      } else i += 1;
      continue;
    }
    if (ch === "/" && next === "/") break;
    if (ch === "/" && next === "*") {
      state.inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch;
      i += 1;
      while (i < len && line[i] !== q) {
        if (line[i] === "\\") i += 2;
        else i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === "`") {
      state.inTemplate = true;
      i += 1;
      continue;
    }
    if (ch === "(") state.paren += 1;
    else if (ch === ")") state.paren = Math.max(0, state.paren - 1);
    else if (ch === "[") state.bracket += 1;
    else if (ch === "]") state.bracket = Math.max(0, state.bracket - 1);
    else if (ch === "{") state.brace += 1;
    else if (ch === "}") state.brace = Math.max(0, state.brace - 1);
    i += 1;
  }
}

export function normalizeJsxInJsSource(src: string): string {
  const len = src.length;
  let i = 0;
  let out = "";
  let lastSig = ";";

  while (i < len) {
    const ch = src[i]!;
    const next = src[i + 1] ?? "";

    if (ch === "/" && next === "/") {
      const nl = src.indexOf("\n", i);
      const end = nl === -1 ? len : nl + 1;
      out += src.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && next === "*") {
      const close = src.indexOf("*/", i + 2);
      const end = close === -1 ? len : close + 2;
      out += src.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      let j = i + 1;
      while (j < len && src[j] !== q) {
        if (src[j] === "\\") j += 2;
        else j += 1;
      }
      if (j < len) j += 1;
      out += src.slice(i, j);
      lastSig = q;
      i = j;
      continue;
    }
    if (ch === "\u201c") {
      let j = i + 1;
      while (j < len && src[j] !== "\u201d" && src[j] !== "\n") j += 1;
      if (j < len && src[j] === "\u201d") {
        out += JSON.stringify(src.slice(i + 1, j));
        lastSig = '"';
        i = j + 1;
        continue;
      }
    }
    if (
      ch === "<" &&
      (next === ">" || /[A-Za-z]/.test(next)) &&
      /[({[:,;?=|&!~+\-*%^<>]/.test(lastSig)
    ) {
      const sub = consumeAndNormalizeJsxSubtree(src, i);
      if (sub) {
        out += sub.jsx;
        lastSig = ">";
        i = sub.endIdx;
        continue;
      }
    }
    out += ch;
    if (!/\s/.test(ch)) lastSig = ch;
    i += 1;
  }
  return out;
}
