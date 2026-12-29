import { Parser } from "acorn";
import jsx from "acorn-jsx";
import {
  FORBIDDEN_PROPS,
  resolvePrimitiveTag,
  SVG_ALLOWED_TAGS,
} from "@intelligent-ui/protocol";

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

function locOf(node: AstNode | null | undefined): SourceLocation | undefined {
  const start = node?.loc?.start;
  if (start && typeof start.line === "number" && typeof start.column === "number") {
    return { line: start.line, column: start.column };
  }
  return undefined;
}

import {
  enforceMapMarkersPolicy,
  findDisallowedLlmAction,
  FORBIDDEN_IDENTIFIERS,
  FORBIDDEN_NODE_TYPES,
  FORBIDDEN_PROPERTIES,
  isDisallowedLlmActionObjectWithPayload,
  INTERNAL_RUNTIME_IDENTIFIERS,
  SVG_ALLOWED_ATTRS,
} from "./ast-guard-policy.js";

export { SVG_ALLOWED_ATTRS };

const JsxParser = Parser.extend(jsx());

export interface ComponentPropSpec {
  readonly type?: string;
  readonly required?: boolean;
  readonly description?: string;
}

export interface GuardOptions {
  readonly registeredComponents?: ReadonlySet<string>;
  readonly componentProps?: Readonly<Record<string, Readonly<Record<string, ComponentPropSpec>>>>;
  /**
   * When true, validates a host-registered component body: permits `internalProps`,
   * `internalEnumValues`, `useComponentResult`, and external `open_url` actions while still
   * enforcing the 33-primitive allowlist, enums, and security rules.
   * Defaults to `false` (strict LLM-authored MDX).
   */
  readonly allowInternalProps?: boolean;
  /** Optional component name attached to diagnostics for pinpoint host component error reporting. */
  readonly componentName?: string;
  /** Optional column offset on line 1 subtracted from reported locations (used for wrapped component sources). */
  readonly line1ColumnOffset?: number;
  /**
   * When true, harmless disallowed/layout props (e.g. `gap`, `padding`, `size`, `style`) and
   * internal props on valid whitelisted primitives are stripped from the AST after security-checking
   * their values, preserving renderer-owned spacing without discarding the entire card.
   * Defaults to `false` (strict rejection).
   */
  readonly stripDisallowedProps?: boolean;
}

export interface CompilerDiagnostic {
  readonly severity: "warning";
  readonly code: string;
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
}

export interface AstGuardReport {
  readonly requiredPrimitives: readonly string[];
  readonly usedComponents: readonly string[];
  readonly exportedSignalNames: readonly string[];
  readonly diagnostics?: readonly CompilerDiagnostic[];
}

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

export function insertTopLevelJsxSemicolons(source: string): string {
  return normalizeRestrictedMdxBoundaries(source).code;
}

export function parseRestrictedMdx(source: string): AstNode {
  const { code: normalized, firstJsxRootPos } = normalizeRestrictedMdxBoundaries(source);
  const extractErrLoc = (err: unknown): SourceLocation | undefined => {
    const loc = (err as { loc?: { line?: unknown; column?: unknown } })?.loc;
    if (loc && typeof loc.line === "number" && typeof loc.column === "number") {
      return { line: loc.line, column: loc.column };
    }
    return undefined;
  };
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
        throw new CompilerError("PARSE_ERROR", `Failed to parse restricted MDX: ${wrapMsg}`, extractErrLoc(wrapErr));
      }
    }
    throw new CompilerError("PARSE_ERROR", `Failed to parse restricted MDX: ${msg}`, extractErrLoc(err));
  }
}

const DIRECTION_ENUM_SYNONYMS: Readonly<Record<string, string>> = {
  horizontal: "row",
  vertical: "col",
};

function collectStaticEnumLiteralNodes(valueNode: AstNode | null | undefined): AstNode[] {
  if (!valueNode) return [];
  if (valueNode.type === "Literal") {
    if (typeof valueNode.value === "string" || typeof valueNode.value === "number") {
      return [valueNode];
    }
    return [];
  }
  if (valueNode.type === "JSXExpressionContainer") {
    return collectStaticEnumLiteralNodes(valueNode.expression as AstNode);
  }
  if (valueNode.type === "ConditionalExpression") {
    return [
      ...collectStaticEnumLiteralNodes(valueNode.consequent as AstNode),
      ...collectStaticEnumLiteralNodes(valueNode.alternate as AstNode),
    ];
  }
  return [];
}

export function validateAst(program: AstNode, options: GuardOptions = {}): AstGuardReport {
  const requiredExtended = new Set<string>();
  const usedComponents = new Set<string>();
  const exportedSignalNames: string[] = [];
  const diagnostics: CompilerDiagnostic[] = [];
  const allowInternal = options.allowInternalProps === true;
  const colOffset = options.line1ColumnOffset ?? 0;

  const adjustedLocOf = (node?: AstNode | null): SourceLocation | undefined => {
    const rawLoc = locOf(node);
    return rawLoc && rawLoc.line === 1 && colOffset > 0
      ? { line: 1, column: Math.max(0, rawLoc.column - colOffset) }
      : rawLoc;
  };

  const makeError = (code: string, message: string, node?: AstNode | null): CompilerError => {
    const prefix = options.componentName ? `Component "<${options.componentName}>": ` : "";
    return new CompilerError(code, `${prefix}${message}`, adjustedLocOf(node));
  };

  const pushWarning = (code: string, message: string, node?: AstNode | null): void => {
    const loc = adjustedLocOf(node);
    diagnostics.push({
      severity: "warning",
      code,
      message,
      ...(loc ? { line: loc.line, column: loc.column } : {}),
    });
  };

  const visit = (node: AstNode | null | undefined, insideSvg: boolean): void => {
    if (!node || typeof node !== "object") return;

    if (FORBIDDEN_NODE_TYPES.has(node.type)) {
      throw makeError("FORBIDDEN_SYNTAX", `Syntax "${node.type}" is forbidden in intelligent-ui MDX`, node);
    }

    if (
      (node.type === "FunctionDeclaration" ||
        node.type === "FunctionExpression" ||
        node.type === "ArrowFunctionExpression") &&
      (node.async === true || node.generator === true)
    ) {
      throw makeError("FORBIDDEN_SYNTAX", "Async and generator functions are forbidden", node);
    }

    if (node.type === "ExportNamedDeclaration") {
      const decl = node.declaration as AstNode | null;
      if (!decl || (decl.type !== "VariableDeclaration" && decl.type !== "FunctionDeclaration")) {
        throw makeError("FORBIDDEN_SYNTAX", "Only `export const ...` or `export function ...` declarations are permitted", node);
      }
      if (decl.type === "VariableDeclaration") {
        if (decl.kind !== "const") {
          throw makeError("FORBIDDEN_SYNTAX", "Exported bindings must use `const`", decl);
        }
        const declarations = (decl.declarations as AstNode[]) ?? [];
        for (const d of declarations) {
          const id = d.id as AstNode;
          const init = d.init as AstNode | null;
          if (!id || id.type !== "Identifier") {
            throw makeError("FORBIDDEN_SYNTAX", "Exported bindings must use a simple identifier", d);
          }
          const callee = init?.type === "CallExpression" ? (init.callee as AstNode) : null;
          if (callee && callee.type === "Identifier" && (callee.name === "signal" || callee.name === "computed")) {
            exportedSignalNames.push(String(id.name));
          }
        }
      }
    }

    if (node.type === "Literal" && "regex" in node && node.regex && !allowInternal) {
      throw makeError(
        "FORBIDDEN_SYNTAX",
        "Regular expression literals are forbidden in untrusted MDX to prevent backtracking DoS",
        node
      );
    }

    if (node.type === "ObjectPattern") {
      for (const prop of (node.properties as AstNode[]) ?? []) {
        if (prop?.type !== "Property") continue;
        const propKey = prop.key as AstNode | undefined;
        if (!prop.computed && propKey?.type === "Identifier" && FORBIDDEN_PROPERTIES.has(String(propKey.name))) {
          throw makeError(
            "FORBIDDEN_IDENTIFIER",
            `Destructuring forbidden property "${String(propKey.name)}" is not allowed in sandboxed MDX`,
            prop
          );
        }
        if (
          propKey?.type === "Literal" &&
          typeof propKey.value === "string" &&
          FORBIDDEN_PROPERTIES.has(propKey.value)
        ) {
          throw makeError(
            "FORBIDDEN_IDENTIFIER",
            `Destructuring forbidden property "${propKey.value}" is not allowed in sandboxed MDX`,
            prop
          );
        }
      }
    }

    if (node.type === "Identifier") {
      const name = String(node.name);
      if (FORBIDDEN_IDENTIFIERS.has(name)) {
        throw makeError("FORBIDDEN_IDENTIFIER", `Identifier "${name}" is forbidden in sandboxed MDX`, node);
      }
      if (!allowInternal && INTERNAL_RUNTIME_IDENTIFIERS.has(name)) {
        throw makeError(
          "INTERNAL_API_DISALLOWED",
          `API "${name}" is reserved for host-registered components and cannot be called directly by LLM output.`,
          node
        );
      }
    }

    if (node.type === "MemberExpression") {
      const prop = node.property as AstNode;
      if (node.computed === false && prop?.type === "Identifier" && FORBIDDEN_PROPERTIES.has(String(prop.name))) {
        throw makeError("FORBIDDEN_IDENTIFIER", `Property access ".${String(prop.name)}" is forbidden in sandboxed MDX`, node);
      }
      if (
        node.computed === true &&
        prop?.type === "Literal" &&
        typeof prop.value === "string" &&
        FORBIDDEN_PROPERTIES.has(prop.value)
      ) {
        throw makeError("FORBIDDEN_IDENTIFIER", `Computed property access ["${prop.value}"] is forbidden in sandboxed MDX`, node);
      }
    }

    if (!allowInternal && node.type === "CallExpression") {
      for (const arg of (node.arguments as AstNode[]) ?? []) {
        const badAction = findDisallowedLlmAction(arg);
        if (badAction) {
          throw makeError(
            "INTERNAL_ACTION_DISALLOWED",
            `Action "${badAction.actionType}" is reserved for host-registered components and cannot be authored directly by LLM output.`,
            badAction.node as AstNode
          );
        }
      }
    }

    if (!allowInternal && node.type === "ObjectExpression") {
      const badActionObj = isDisallowedLlmActionObjectWithPayload(node);
      if (badActionObj) {
        throw makeError(
          "INTERNAL_ACTION_DISALLOWED",
          `Action "${badActionObj.actionType}" is reserved for host-registered components and cannot be authored directly by LLM output.`,
          badActionObj.node as AstNode
        );
      }
    }

    if (node.type === "JSXElement") {
      const opening = node.openingElement as AstNode;
      const nameNode = opening.name as AstNode;
      if (nameNode.type !== "JSXIdentifier") {
        throw makeError("FORBIDDEN_SYNTAX", "Namespaced or member JSX tags are not allowed", opening);
      }
      const openingAttrs = (opening.attributes as AstNode[]) ?? [];
      for (const attr of openingAttrs) {
        if (attr.type === "JSXSpreadAttribute") {
          throw makeError("FORBIDDEN_SYNTAX", "JSX spread attributes ({...props}) are forbidden", attr);
        }
      }
      const rawTag = String(nameNode.name);
      let nextInsideSvg = false;

      if (insideSvg && SVG_ALLOWED_TAGS.has(rawTag)) {
        // Allowed SVG geometry child inside <Svg>; keep insideSvg only for grouping `<g>`
        nextInsideSvg = rawTag === "g";
        for (const attr of openingAttrs) {
          const attrNameNode = attr.name as AstNode;
          const propName = String(attrNameNode.name);
          if (!SVG_ALLOWED_ATTRS.has(propName)) {
            throw makeError(
              "UNKNOWN_PROP",
              `Attribute "${propName}" is not allowed on SVG element "<${rawTag}>".`,
              attr
            );
          }
        }
      } else if (options.registeredComponents?.has(rawTag)) {
        usedComponents.add(rawTag);
        const propSpecs = options.componentProps?.[rawTag];
        if (propSpecs) {
          const allowedComponentProps = new Set(Object.keys(propSpecs));
          allowedComponentProps.add("key");
          const present = new Set<string>();
          const keptAttrs: AstNode[] = [];
          for (const attr of openingAttrs) {
            const propName = String((attr.name as AstNode).name);
            if (!allowedComponentProps.has(propName)) {
              if (options.stripDisallowedProps === true && !propName.startsWith("on")) {
                if (attr.value) visit(attr.value as AstNode, nextInsideSvg);
                continue;
              }
              throw makeError(
                "UNKNOWN_PROP",
                `Prop "${propName}" is not allowed on component "<${rawTag}>".`,
                attr
              );
            }
            present.add(propName);
            keptAttrs.push(attr);
          }
          if (keptAttrs.length !== openingAttrs.length) {
            opening.attributes = keptAttrs;
          }
          for (const [propKey, propSpec] of Object.entries(propSpecs)) {
            if (propSpec.required === true && !present.has(propKey)) {
              throw makeError("MISSING_REQUIRED_PROP", `Component "<${rawTag}>" is missing required prop "${propKey}".`, opening);
            }
          }
        }
      } else {
        const spec = resolvePrimitiveTag(rawTag);
        if (!spec) {
          throw makeError(
            "UNKNOWN_PRIMITIVE",
            `Unknown or disallowed JSX tag "<${rawTag}>". Only the 28 Core + 5 Extended primitives are allowed.`,
            opening
          );
        }
        if (spec.tier === "extended") {
          requiredExtended.add(spec.tag);
        }
        if (spec.tag === "svg") {
          nextInsideSvg = true;
        }

        const allowedSet = new Set(spec.allowedProps);
        const internalPropSet = new Set(spec.internalProps ?? []);
        const attrs = (opening.attributes as AstNode[]) ?? [];
        const keptAttrs: AstNode[] = [];
        for (const attr of attrs) {
          if (attr.type === "JSXSpreadAttribute") {
            throw makeError("FORBIDDEN_SYNTAX", "JSX spread attributes ({...props}) are forbidden", attr);
          }
          const attrNameNode = attr.name as AstNode;
          const propName = String(attrNameNode.name);
          const isAllowed = allowedSet.has(propName);
          const isInternalProp = !allowInternal && internalPropSet.has(propName);
          const isForbiddenLayout = !isAllowed && FORBIDDEN_PROPS.has(propName);

          if (!isAllowed || isInternalProp) {
            if (options.stripDisallowedProps === true && !propName.startsWith("on")) {
              if (attr.value) visit(attr.value as AstNode, nextInsideSvg);
              continue;
            }
            if (isInternalProp) {
              if (FORBIDDEN_PROPS.has(propName) && (propName === "gap" || propName === "padding")) {
                throw makeError(
                  "FORBIDDEN_PROP",
                  `Prop "${propName}" on <${rawTag}> is forbidden in LLM output; layout spacing is renderer-owned.`,
                  attr
                );
              }
              throw makeError(
                "INTERNAL_PROP_DISALLOWED",
                `Prop "${propName}" on <${rawTag}> is reserved for host-registered components and cannot be emitted directly by LLM output.`,
                attr
              );
            }
            if (isForbiddenLayout) {
              throw makeError(
                "FORBIDDEN_PROP",
                `Prop "${propName}" on <${rawTag}> is forbidden; layout spacing and sizing are renderer-owned.`,
                attr
              );
            }
            throw makeError("UNKNOWN_PROP", `Prop "${propName}" is not allowed on primitive "${spec.tag}".`, attr);
          }

          const allowedEnum = spec.enumProps?.[propName];
          const internalEnumVals = !allowInternal ? spec.internalEnumValues?.[propName] : undefined;
          let strippedEnumAttr = false;
          if (allowedEnum && attr.value) {
            const literalNodes = collectStaticEnumLiteralNodes(attr.value as AstNode);
            for (const litNode of literalNodes) {
              const sv = litNode.value as string | number;
              if (!allowedEnum.includes(sv)) {
                if (options.stripDisallowedProps === true) {
                  const mapped =
                    propName === "direction" && typeof sv === "string"
                      ? DIRECTION_ENUM_SYNONYMS[sv.toLowerCase()]
                      : undefined;
                  if (mapped && allowedEnum.includes(mapped)) {
                    litNode.value = mapped;
                    litNode.raw = JSON.stringify(mapped);
                    pushWarning(
                      "NORMALIZED_PROP_VALUE",
                      `Normalized prop "${propName}" value ${JSON.stringify(sv)} to ${JSON.stringify(mapped)} on <${rawTag}>.`,
                      attr
                    );
                    continue;
                  }
                  if (attr.value) visit(attr.value as AstNode, nextInsideSvg);
                  pushWarning(
                    "DROPPED_INVALID_ENUM_PROP",
                    `Dropped invalid value ${JSON.stringify(sv)} for prop "${propName}" on <${rawTag}> (allowed: ${allowedEnum.join(", ")}).`,
                    attr
                  );
                  strippedEnumAttr = true;
                  break;
                }
                throw makeError(
                  "INVALID_PROP_VALUE",
                  `Invalid value ${JSON.stringify(sv)} for prop "${propName}" on <${rawTag}>. Allowed: ${allowedEnum.join(", ")}.`,
                  attr
                );
              }
              if (internalEnumVals && internalEnumVals.includes(sv)) {
                if (options.stripDisallowedProps === true) {
                  if (attr.value) visit(attr.value as AstNode, nextInsideSvg);
                  strippedEnumAttr = true;
                  break;
                }
                throw makeError(
                  "INTERNAL_PROP_DISALLOWED",
                  `Value ${JSON.stringify(sv)} for prop "${propName}" on <${rawTag}> is reserved for host-registered components.`,
                  attr
                );
              }
            }
          }
          if (strippedEnumAttr) continue;

          if (!allowInternal && propName === "action" && (spec.tag === "button" || spec.tag === "pressable") && attr.value) {
            const badAction = findDisallowedLlmAction(attr.value as AstNode);
            if (badAction) {
              throw makeError(
                "INTERNAL_ACTION_DISALLOWED",
                `Action "${badAction.actionType}" is reserved for host-registered components and cannot be authored directly by LLM output.`,
                badAction.node as AstNode
              );
            }
          }

          if (!allowInternal && spec.tag === "map" && propName === "markers" && attr.value) {
            enforceMapMarkersPolicy(
              attr.value as AstNode,
              options.stripDisallowedProps === true,
              (val) => visit(val as AstNode, nextInsideSvg),
              (key, propNode) =>
                pushWarning("DROPPED_INTERNAL_MARKER_PROP", `Dropped internal marker field "${key}" on <${rawTag}>.`, propNode as AstNode),
              (key, propNode) => {
                throw makeError(
                  "INTERNAL_PROP_DISALLOWED",
                  `Marker field "${key}" on <${rawTag}> is reserved for host-registered components and cannot be emitted directly by LLM output.`,
                  propNode as AstNode
                );
              }
            );
          }

          keptAttrs.push(attr);
        }
        if (options.stripDisallowedProps === true && keptAttrs.length !== attrs.length) {
          opening.attributes = keptAttrs;
        }
      }

      // Visit attributes and children with updated insideSvg context
      for (const attr of (opening.attributes as AstNode[]) ?? []) {
        if (attr.value) visit(attr.value as AstNode, nextInsideSvg);
      }
      for (const child of (node.children as AstNode[]) ?? []) {
        visit(child, nextInsideSvg);
      }
      return;
    }

    // Walk all child AST nodes generically
    for (const [key, val] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
      if (node.type === "MemberExpression" && key === "property" && node.computed === false) continue;
      if (node.type === "Property" && key === "key" && node.computed === false) continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object" && "type" in item) {
            visit(item as AstNode, insideSvg);
          }
        }
      } else if (val && typeof val === "object" && "type" in val) {
        visit(val as AstNode, insideSvg);
      }
    }
  };

  visit(program, false);

  return {
    requiredPrimitives: [...requiredExtended].sort(),
    usedComponents: [...usedComponents].sort(),
    exportedSignalNames,
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
  };
}
