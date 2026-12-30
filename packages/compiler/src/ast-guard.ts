import {
  FORBIDDEN_PROPS,
  isAllowedActionUrl,
  resolvePrimitiveTag,
  SVG_ALLOWED_TAGS,
} from "@intelligent-ui/protocol";
import {
  CompilerError,
  locOf,
  parseJsxModule,
  parseRestrictedMdx,
  type AstNode,
  type SourceLocation,
} from "./ast-parser.js";
import {
  enforceMapMarkersPolicy,
  extractStaticPropertyKey,
  extractStaticString,
  findDisallowedLlmAction,
  FORBIDDEN_IDENTIFIERS,
  FORBIDDEN_NODE_TYPES,
  FORBIDDEN_PROPERTIES,
  isDisallowedLlmActionObjectWithPayload,
  INTERNAL_RUNTIME_IDENTIFIERS,
  STATE_HOOK_IDENTIFIERS,
  SVG_ALLOWED_ATTRS,
} from "./ast-guard-policy.js";

export {
  CompilerError,
  parseJsxModule,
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
   * `useComponentResult`, and external `open_url` actions while still
   * enforcing the 32-primitive allowlist, enums, and security rules.
   * Defaults to `false` (strict LLM-authored MDX).
   */
  readonly allowInternalProps?: boolean;
  /** Optional component name attached to diagnostics for pinpoint host component error reporting. */
  readonly componentName?: string;
  /** Optional column offset on line 1 subtracted from reported locations (used for wrapped component sources). */
  readonly line1ColumnOffset?: number;
  /** Canonical primitive tags disabled for LLM-authored MDX (ignored when `allowInternalProps: true`). */
  readonly disabledPrimitives?: ReadonlySet<string>;
  /** Whether LLM-authored MDX may use React state hooks (`useState`, `useRef`, `useMemo`, `useCallback`). */
  readonly allowStateHooks?: boolean;
  /** Whether LLM-authored MDX may call `useAction()`. */
  readonly allowActions?: boolean;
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
  readonly resourceId?: string;
}

export interface AstGuardReport {
  readonly requiredPrimitives: readonly string[];
  readonly usedComponents: readonly string[];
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

function collectLocalHostJsxBindings(program: AstNode): {
  readonly contextNames: Set<string>;
  readonly helperNames: Set<string>;
} {
  const contextNames = new Set<string>();
  const helperNames = new Set<string>();
  const walk = (node: AstNode | null | undefined): void => {
    if (!node || typeof node !== "object") return;
    if (
      node.type === "FunctionDeclaration" &&
      (node.id as AstNode | null)?.type === "Identifier" &&
      /^[A-Z]/.test(String((node.id as AstNode).name))
    ) {
      helperNames.add(String((node.id as AstNode).name));
    }
    if (node.type === "VariableDeclarator") {
      const id = node.id as AstNode | null;
      const init = node.init as AstNode | null;
      if (id?.type === "Identifier" && init) {
        const name = String(id.name);
        if (
          init.type === "CallExpression" &&
          (init.callee as AstNode | undefined)?.type === "Identifier" &&
          (init.callee as AstNode).name === "createContext"
        ) {
          contextNames.add(name);
        } else if (
          /^[A-Z]/.test(name) &&
          (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression")
        ) {
          helperNames.add(name);
        }
      }
    }
    for (const [key, val] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object" && "type" in item) walk(item as AstNode);
        }
      } else if (val && typeof val === "object" && "type" in val) {
        walk(val as AstNode);
      }
    }
  };
  walk(program);
  return { contextNames, helperNames };
}

export function collectHostComponentLocalJsxTags(program: AstNode): Set<string> {
  const { contextNames, helperNames } = collectLocalHostJsxBindings(program);
  return new Set(["ErrorBoundary", ...contextNames, ...helperNames]);
}

const ERROR_BOUNDARY_ALLOWED_PROPS = new Set(["key", "fallback", "resetKey"]);
const CONTEXT_PROVIDER_ALLOWED_PROPS = new Set(["key", "value"]);
const FRAGMENT_ALLOWED_PROPS = new Set(["key"]);

export function validateAst(program: AstNode, options: GuardOptions = {}): AstGuardReport {
  const requiredExtended = new Set<string>();
  const usedComponents = new Set<string>();
  const diagnostics: CompilerDiagnostic[] = [];
  const allowInternal = options.allowInternalProps === true;
  const colOffset = options.line1ColumnOffset ?? 0;
  const hostLocalBindings = allowInternal
    ? collectLocalHostJsxBindings(program)
    : { contextNames: new Set<string>(), helperNames: new Set<string>() };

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
          if (!id || (id.type !== "Identifier" && id.type !== "ArrayPattern" && id.type !== "ObjectPattern")) {
            throw makeError("FORBIDDEN_SYNTAX", "Exported bindings must use an identifier or destructuring pattern", d);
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
        const staticKey = extractStaticPropertyKey(prop);
        if (staticKey && FORBIDDEN_PROPERTIES.has(staticKey)) {
          throw makeError(
            "FORBIDDEN_IDENTIFIER",
            `Destructuring forbidden property "${staticKey}" is not allowed in sandboxed MDX`,
            prop
          );
        }
      }
    }

    if (node.type === "ObjectExpression") {
      for (const prop of (node.properties as AstNode[]) ?? []) {
        const staticKey = extractStaticPropertyKey(prop);
        if (staticKey && FORBIDDEN_PROPERTIES.has(staticKey)) {
          throw makeError(
            "FORBIDDEN_IDENTIFIER",
            `Object literal property "${staticKey}" is forbidden in sandboxed MDX`,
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
      if (!allowInternal && options.allowStateHooks === false && STATE_HOOK_IDENTIFIERS.has(name)) {
        throw makeError(
          "CAPABILITY_DISALLOWED",
          `Hook "${name}" is disabled by host capabilities (allowStateHooks: false).`,
          node
        );
      }
      if (!allowInternal && options.allowActions === false && name === "useAction") {
        throw makeError(
          "CAPABILITY_DISALLOWED",
          'Hook "useAction" is disabled by host capabilities (allowActions: false).',
          node
        );
      }
    }

    if (node.type === "MemberExpression") {
      const prop = node.property as AstNode;
      if (node.computed === false && prop?.type === "Identifier" && FORBIDDEN_PROPERTIES.has(String(prop.name))) {
        throw makeError("FORBIDDEN_IDENTIFIER", `Property access ".${String(prop.name)}" is forbidden in sandboxed MDX`, node);
      }
      if (node.computed === true) {
        const staticProp = extractStaticString(prop);
        if (staticProp && FORBIDDEN_PROPERTIES.has(staticProp)) {
          throw makeError("FORBIDDEN_IDENTIFIER", `Computed property access ["${staticProp}"] is forbidden in sandboxed MDX`, node);
        }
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
      const openingAttrs = (opening.attributes as AstNode[]) ?? [];
      for (const attr of openingAttrs) {
        if (attr.type === "JSXSpreadAttribute") {
          throw makeError("FORBIDDEN_SYNTAX", "JSX spread attributes ({...props}) are forbidden", attr);
        }
        if ((attr.name as AstNode | undefined)?.type !== "JSXIdentifier") {
          throw makeError("FORBIDDEN_SYNTAX", "Namespaced JSX attributes are not allowed", attr);
        }
      }

      if (nameNode.type === "JSXMemberExpression") {
        const obj = nameNode.object as AstNode | undefined;
        const prop = nameNode.property as AstNode | undefined;
        const isHostContextProvider =
          allowInternal &&
          !insideSvg &&
          obj?.type === "JSXIdentifier" &&
          prop?.type === "JSXIdentifier" &&
          hostLocalBindings.contextNames.has(String(obj.name)) &&
          String(prop.name) === "Provider";
        if (!isHostContextProvider) {
          throw makeError("FORBIDDEN_SYNTAX", "Namespaced or member JSX tags are not allowed", opening);
        }
        for (const attr of openingAttrs) {
          const propName = String((attr.name as AstNode).name);
          if (!CONTEXT_PROVIDER_ALLOWED_PROPS.has(propName)) {
            throw makeError(
              "UNKNOWN_PROP",
              `Prop "${propName}" is not allowed on "<${String(obj.name)}.Provider>".`,
              attr
            );
          }
          if (attr.value) visit(attr.value as AstNode, false);
        }
        for (const child of (node.children as AstNode[]) ?? []) {
          visit(child, false);
        }
        return;
      }

      if (nameNode.type !== "JSXIdentifier") {
        throw makeError("FORBIDDEN_SYNTAX", "Namespaced or member JSX tags are not allowed", opening);
      }
      const rawTag = String(nameNode.name);
      let nextInsideSvg = false;

      if (insideSvg) {
        if (!SVG_ALLOWED_TAGS.has(rawTag)) {
          throw makeError(
            "UNKNOWN_PRIMITIVE",
            `Element "<${rawTag}>" is not allowed inside <Svg>. Only safe SVG geometry tags are permitted.`,
            opening
          );
        }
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
      } else if (rawTag === "Fragment") {
        for (const attr of openingAttrs) {
          const propName = String((attr.name as AstNode).name);
          if (!FRAGMENT_ALLOWED_PROPS.has(propName)) {
            throw makeError("UNKNOWN_PROP", `Prop "${propName}" is not allowed on "<Fragment>".`, attr);
          }
        }
      } else if (allowInternal && rawTag === "ErrorBoundary") {
        for (const attr of openingAttrs) {
          const propName = String((attr.name as AstNode).name);
          if (!ERROR_BOUNDARY_ALLOWED_PROPS.has(propName)) {
            throw makeError("UNKNOWN_PROP", `Prop "${propName}" is not allowed on "<ErrorBoundary>".`, attr);
          }
        }
      } else if (allowInternal && hostLocalBindings.contextNames.has(rawTag)) {
        for (const attr of openingAttrs) {
          const propName = String((attr.name as AstNode).name);
          if (!CONTEXT_PROVIDER_ALLOWED_PROPS.has(propName)) {
            throw makeError("UNKNOWN_PROP", `Prop "${propName}" is not allowed on "<${rawTag}>".`, attr);
          }
        }
      } else if (allowInternal && hostLocalBindings.helperNames.has(rawTag)) {
        // Trusted local helper component declared inside a host-registered `defineComponent` body.
      } else if (options.registeredComponents?.has(rawTag)) {
        usedComponents.add(rawTag);
        const wrappedSpec = resolvePrimitiveTag(rawTag);
        const isSameNameWrapper = Boolean(wrappedSpec && wrappedSpec.jsxName === rawTag);
        if (!allowInternal && isSameNameWrapper && wrappedSpec && options.disabledPrimitives?.has(wrappedSpec.tag)) {
          throw makeError(
            "PRIMITIVE_DISALLOWED",
            `Primitive "<${wrappedSpec.jsxName}>" is disabled by host capabilities.`,
            opening
          );
        }
        const wrappedInternalProps = new Set(wrappedSpec?.internalProps ?? []);
        const propSpecs = options.componentProps?.[rawTag];
        const allowedComponentProps = propSpecs ? new Set(Object.keys(propSpecs)) : null;
        if (allowedComponentProps) {
          allowedComponentProps.add("key");
          if (allowInternal && isSameNameWrapper) {
            for (const p of wrappedInternalProps) allowedComponentProps.add(p);
          }
        }

        const present = new Set<string>();
        const keptAttrs: AstNode[] = [];
        for (const attr of openingAttrs) {
          const propName = String((attr.name as AstNode).name);
          const isInternalWrapperProp =
            !allowInternal && isSameNameWrapper && wrappedInternalProps.has(propName);

          if (isInternalWrapperProp || (allowedComponentProps && !allowedComponentProps.has(propName))) {
            if (options.stripDisallowedProps === true && !propName.startsWith("on")) {
              if (attr.value) visit(attr.value as AstNode, nextInsideSvg);
              continue;
            }
            if (isInternalWrapperProp) {
              throw makeError(
                "INTERNAL_PROP_DISALLOWED",
                `Prop "${propName}" on <${rawTag}> is reserved for host-registered components and cannot be emitted directly by LLM output.`,
                attr
              );
            }
            throw makeError(
              "UNKNOWN_PROP",
              `Prop "${propName}" is not allowed on component "<${rawTag}>".`,
              attr
            );
          }

          const wrappedEnum = isSameNameWrapper ? wrappedSpec?.enumProps?.[propName] : undefined;
          let strippedEnumAttr = false;
          if (wrappedEnum && attr.value) {
            for (const litNode of collectStaticEnumLiteralNodes(attr.value as AstNode)) {
              const sv = litNode.value as string | number;
              if (!wrappedEnum.includes(sv)) {
                if (options.stripDisallowedProps === true) {
                  if (attr.value) visit(attr.value as AstNode, nextInsideSvg);
                  pushWarning(
                    "DROPPED_INVALID_ENUM_PROP",
                    `Dropped invalid value ${JSON.stringify(sv)} for prop "${propName}" on <${rawTag}> (allowed: ${wrappedEnum.join(", ")}).`,
                    attr
                  );
                  strippedEnumAttr = true;
                  break;
                }
                throw makeError(
                  "INVALID_PROP_VALUE",
                  `Invalid value ${JSON.stringify(sv)} for prop "${propName}" on <${rawTag}>. Allowed: ${wrappedEnum.join(", ")}.`,
                  attr
                );
              }
            }
          }
          if (strippedEnumAttr) continue;

          if (!allowInternal && isSameNameWrapper && wrappedSpec?.tag === "map" && propName === "markers" && attr.value) {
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

          if (isSameNameWrapper && wrappedSpec?.tag === "image" && propName === "src" && attr.value) {
            const attrVal = attr.value as AstNode;
            const staticSrc =
              attrVal.type === "JSXExpressionContainer"
                ? extractStaticString(attrVal.expression as AstNode)
                : extractStaticString(attrVal);
            if (staticSrc !== null && staticSrc.trim().length > 0 && !isAllowedActionUrl(staticSrc)) {
              if (options.stripDisallowedProps === true) {
                pushWarning("DROPPED_UNSAFE_URL", `Dropped unsafe URL scheme in <${rawTag} src=...>.`, attr);
                continue;
              }
              throw makeError(
                "UNSAFE_URL",
                `Unsafe URL scheme in <${rawTag} src=...>. Only http://, https://, or single-slash relative URLs are allowed.`,
                attr
              );
            }
          }

          present.add(propName);
          keptAttrs.push(attr);
        }
        if (keptAttrs.length !== openingAttrs.length) {
          opening.attributes = keptAttrs;
        }
        if (propSpecs) {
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
            `Unknown or disallowed JSX tag "<${rawTag}>". Only the 28 Core + 4 Extended primitives are allowed.`,
            opening
          );
        }
        if (!allowInternal && options.disabledPrimitives?.has(spec.tag)) {
          throw makeError(
            "PRIMITIVE_DISALLOWED",
            `Primitive "<${spec.jsxName}>" is disabled by host capabilities.`,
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
            }
          }
          if (strippedEnumAttr) continue;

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

          if (spec.tag === "image" && propName === "src" && attr.value) {
            const attrVal = attr.value as AstNode;
            const staticSrc =
              attrVal.type === "JSXExpressionContainer"
                ? extractStaticString(attrVal.expression as AstNode)
                : extractStaticString(attrVal);
            if (staticSrc !== null && staticSrc.trim().length > 0 && !isAllowedActionUrl(staticSrc)) {
              if (options.stripDisallowedProps === true) {
                pushWarning(
                  "DROPPED_UNSAFE_URL",
                  `Dropped unsafe URL scheme in <${rawTag} src=...>.`,
                  attr
                );
                continue;
              }
              throw makeError(
                "UNSAFE_URL",
                `Unsafe URL scheme in <${rawTag} src=...>. Only http://, https://, or single-slash relative URLs are allowed.`,
                attr
              );
            }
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
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
  };
}
