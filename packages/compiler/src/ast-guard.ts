import {
  FORBIDDEN_PROPS,
  resolvePrimitiveTag,
  SVG_ALLOWED_TAGS,
} from "@intelligent-ui/protocol";
import {
  CompilerError,
  insertTopLevelJsxSemicolons,
  locOf,
  normalizeRestrictedMdxBoundaries,
  parseRestrictedMdx,
  type AstNode,
  type SourceLocation,
} from "./ast-parser.js";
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

export {
  CompilerError,
  insertTopLevelJsxSemicolons,
  normalizeRestrictedMdxBoundaries,
  parseRestrictedMdx,
  SVG_ALLOWED_ATTRS,
  type AstNode,
  type SourceLocation,
};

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
