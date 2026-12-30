import { Parser } from "acorn";
import jsx from "acorn-jsx";

export interface SourceLocation {
  readonly line: number;
  readonly column: number;
}

export class CompilerError extends Error {
  readonly code: string;
  readonly line?: number;
  readonly column?: number;

  constructor(code: string, message: string, loc?: SourceLocation) {
    const suffix = loc ? ` (line ${loc.line}, col ${loc.column})` : "";
    super(`${message}${suffix}`);
    this.name = "CompilerError";
    this.code = code;
    if (loc) {
      this.line = loc.line;
      this.column = loc.column;
    }
  }
}

export interface AstNode {
  type: string;
  start?: number;
  end?: number;
  loc?: {
    start?: SourceLocation;
    end?: SourceLocation;
  };
  [key: string]: unknown;
}

export function locOf(node: AstNode | null | undefined): SourceLocation | undefined {
  const start = node?.loc?.start;
  if (start && typeof start.line === "number" && typeof start.column === "number") {
    return { line: start.line, column: start.column };
  }
  return undefined;
}

const JsxParser = Parser.extend(jsx());

const STATEMENT_CONTINUATION_KEYWORDS: ReadonlySet<string> = new Set([
  "return",
  "throw",
  "case",
  "typeof",
  "void",
  "delete",
  "in",
  "instanceof",
  "new",
  "of",
  "else",
  "do",
  "export",
  "const",
  "let",
  "var",
]);

/**
 * In Restricted MDX, LLMs frequently omit trailing semicolons before the root JSX element
 * (e.g. `const items = [...]\n\n<Card>`). JavaScript ASI does NOT insert a semicolon before `<`
 * because `<` can start a relational expression (`[...] < Card`).
 *
 * This deterministic lexer inserts `;` at depth-0 statement boundaries immediately before a
 * line-leading JSX opening tag (`<TagName` or `<>`) when the preceding token ended a complete
 * value/expression.
 */
export function normalizeRestrictedMdxBoundaries(source: string): {
  readonly code: string;
  readonly firstJsxRootPos: number;
} {
  const len = source.length;
  let i = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  const templateBraceStack: number[] = [];

  type LastToken = "none" | "value" | "operator";
  let lastToken: LastToken = "none";
  let lastNonWsEnd = -1;
  let sawNewlineSinceToken = false;
  const insertPositions: number[] = [];
  let firstJsxRootPos = -1;

  const isIdentStart = (ch: string) => /[A-Za-z_$]/.test(ch);
  const isIdentPart = (ch: string) => /[A-Za-z0-9_$]/.test(ch);

  const looksLikeJsxRootStart = (pos: number): boolean => {
    if (source[pos] !== "<") return false;
    if (source[pos + 1] === ">") return true;
    const rest = source.slice(pos + 1);
    return /^[A-Za-z][A-Za-z0-9_-]*(?=[\s/>]|$)/.test(rest);
  };

  while (i < len) {
    const ch = source[i]!;
    const next = source[i + 1] ?? "";

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\r") {
      i += 1;
      continue;
    }
    if (ch === "\n") {
      sawNewlineSinceToken = true;
      i += 1;
      continue;
    }

    // Comments
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") sawNewlineSinceToken = true;
        i += 1;
      }
      i = Math.min(len, i + 2);
      continue;
    }

    // Depth-0 statement boundary right before the first top-level JSX root
    if (
      ch === "<" &&
      (sawNewlineSinceToken || lastToken === "none") &&
      parenDepth === 0 &&
      bracketDepth === 0 &&
      braceDepth === 0 &&
      templateBraceStack.length === 0 &&
      looksLikeJsxRootStart(i)
    ) {
      firstJsxRootPos = i;
      if (lastToken === "value" && lastNonWsEnd >= 0) {
        insertPositions.push(lastNonWsEnd);
      }
      // Once we reach the root JSX element, the rest of the file is JSX; never inject inside JSX children.
      break;
    }

    sawNewlineSinceToken = false;

    // String literals
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < len && source[i] !== quote) {
        if (source[i] === "\\") i += 2;
        else i += 1;
      }
      i = Math.min(len, i + 1);
      lastToken = "value";
      lastNonWsEnd = i;
      continue;
    }

    // Template literals (supports nested `${ ... }`)
    if (ch === "`") {
      i += 1;
      while (i < len) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === "`") {
          i += 1;
          lastToken = "value";
          lastNonWsEnd = i;
          break;
        }
        if (source[i] === "$" && source[i + 1] === "{") {
          i += 2;
          templateBraceStack.push(braceDepth);
          braceDepth += 1;
          lastToken = "operator";
          lastNonWsEnd = i;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Resume template literal after closing `}` of `${ ... }`
    if (
      ch === "}" &&
      templateBraceStack.length > 0 &&
      braceDepth - 1 === templateBraceStack[templateBraceStack.length - 1]
    ) {
      braceDepth -= 1;
      templateBraceStack.pop();
      i += 1;
      while (i < len) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === "`") {
          i += 1;
          lastToken = "value";
          lastNonWsEnd = i;
          break;
        }
        if (source[i] === "$" && source[i + 1] === "{") {
          i += 2;
          templateBraceStack.push(braceDepth);
          braceDepth += 1;
          lastToken = "operator";
          lastNonWsEnd = i;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Identifiers / keywords
    if (isIdentStart(ch)) {
      const start = i;
      i += 1;
      while (i < len && isIdentPart(source[i]!)) i += 1;
      const word = source.slice(start, i);
      lastToken = STATEMENT_CONTINUATION_KEYWORDS.has(word) ? "operator" : "value";
      lastNonWsEnd = i;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      i += 1;
      while (i < len && /[0-9a-zA-Z._]/.test(source[i]!)) i += 1;
      lastToken = "value";
      lastNonWsEnd = i;
      continue;
    }

    // Delimiters
    if (ch === "(") {
      parenDepth += 1;
      lastToken = "operator";
      i += 1;
      lastNonWsEnd = i;
      continue;
    }
    if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      lastToken = "value";
      i += 1;
      lastNonWsEnd = i;
      continue;
    }
    if (ch === "[") {
      bracketDepth += 1;
      lastToken = "operator";
      i += 1;
      lastNonWsEnd = i;
      continue;
    }
    if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      lastToken = "value";
      i += 1;
      lastNonWsEnd = i;
      continue;
    }
    if (ch === "{") {
      braceDepth += 1;
      lastToken = "operator";
      i += 1;
      lastNonWsEnd = i;
      continue;
    }
    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      lastToken = "value";
      i += 1;
      lastNonWsEnd = i;
      continue;
    }

    // Arrow `=>`
    if (ch === "=" && next === ">") {
      lastToken = "operator";
      i += 2;
      lastNonWsEnd = i;
      continue;
    }

    // Any other punctuation/operator
    lastToken = "operator";
    i += 1;
    lastNonWsEnd = i;
  }

  if (insertPositions.length === 0) {
    return { code: source, firstJsxRootPos };
  }
  let out = "";
  let prev = 0;
  for (const pos of insertPositions) {
    out += source.slice(prev, pos) + ";";
    prev = pos;
  }
  out += source.slice(prev);
  const adjustedRootPos = firstJsxRootPos >= 0 ? firstJsxRootPos + insertPositions.length : -1;
  return { code: out, firstJsxRootPos: adjustedRootPos };
}

function extractParseErrLoc(err: unknown): SourceLocation | undefined {
  const loc = (err as { loc?: { line?: unknown; column?: unknown } })?.loc;
  if (loc && typeof loc.line === "number" && typeof loc.column === "number") {
    return { line: loc.line, column: loc.column };
  }
  return undefined;
}

/** Parses pure JS + JSX source directly (used for host-registered component definitions without MDX root boundaries). */
export function parseJsxModule(source: string): AstNode {
  try {
    return JsxParser.parse(source, {
      ecmaVersion: 2022,
      sourceType: "module",
      allowReturnOutsideFunction: true,
      locations: true,
    }) as unknown as AstNode;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new CompilerError("PARSE_ERROR", `Failed to parse restricted MDX: ${msg}`, extractParseErrLoc(err));
  }
}

export function parseRestrictedMdx(source: string): AstNode {
  const { code: normalized, firstJsxRootPos } = normalizeRestrictedMdxBoundaries(source);
  try {
    return JsxParser.parse(normalized, {
      ecmaVersion: 2022,
      sourceType: "module",
      allowReturnOutsideFunction: true,
      locations: true,
    }) as unknown as AstNode;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Adjacent JSX elements") && firstJsxRootPos >= 0) {
      const wrapped =
        normalized.slice(0, firstJsxRootPos) + "<>\n" + normalized.slice(firstJsxRootPos) + "\n</>";
      try {
        return JsxParser.parse(wrapped, {
          ecmaVersion: 2022,
          sourceType: "module",
          allowReturnOutsideFunction: true,
          locations: true,
        }) as unknown as AstNode;
      } catch (wrapErr) {
        const wrapMsg = wrapErr instanceof Error ? wrapErr.message : String(wrapErr);
        throw new CompilerError("PARSE_ERROR", `Failed to parse restricted MDX: ${wrapMsg}`, extractParseErrLoc(wrapErr));
      }
    }
    throw new CompilerError("PARSE_ERROR", `Failed to parse restricted MDX: ${msg}`, extractParseErrLoc(err));
  }
}
