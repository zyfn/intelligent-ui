import {
  CompilerError,
  parseRestrictedMdx,
  validateAst,
  type AstNode,
  type ComponentPropSpec,
} from "./ast-guard.js";

export interface ComponentDefinition {
  /**
   * Function source returning JSX, e.g. `(props) => <Card><Title level={3}>{props.title}</Title></Card>`.
   */
  readonly source: string;
  /** Optional concise human/LLM description for prompt schema generation. */
  readonly description?: string;
  /** Optional structured prop metadata used for compile-time prop allowlist and prompt generation. */
  readonly props?: Readonly<Record<string, ComponentPropSpec>>;
  /** Optional concise prop signature summary for LLM schema generation (auto-generated from `props` if omitted). */
  readonly propsSummary?: string;
  /** Optional semantic version of this host component. */
  readonly version?: string;
  /** Declarative display ordering priority in prompts (1 = highest preference, 3 = lowest). */
  readonly priority?: 1 | 2 | 3;
  /**
   * When `true`, marks a shared helper component callable only from other host-registered
   * components (omitted from LLM system prompts and rejected in direct LLM output).
   */
  readonly internal?: boolean;
}

export function defineComponent(def: ComponentDefinition): ComponentDefinition {
  return { ...def };
}

export type ComponentRegistry = Readonly<Record<string, ComponentDefinition>>;

export interface ResolvedComponentDeclaration {
  readonly name: string;
  readonly source: string;
  readonly dependencies: readonly string[];
}

export interface ResolvedComponentsResult {
  readonly declarations: readonly ResolvedComponentDeclaration[];
  readonly requiredPrimitives: readonly string[];
}

export function extractComponentPropsMap(
  registry?: ComponentRegistry
): Readonly<Record<string, Readonly<Record<string, ComponentPropSpec>>>> | undefined {
  if (!registry) return undefined;
  const out: Record<string, Readonly<Record<string, ComponentPropSpec>>> = {};
  let hasAny = false;
  for (const [name, def] of Object.entries(registry)) {
    if (def.props) {
      out[name] = def.props;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

export function getPublicComponentNames(registry?: ComponentRegistry): ReadonlySet<string> {
  if (!registry) return new Set();
  const names = new Set<string>();
  for (const [name, def] of Object.entries(registry)) {
    if (!def.internal) names.add(name);
  }
  return names;
}

/**
 * Validates and topologically resolves host-registered Tier-2 components (`allowInternalProps: true`)
 * into deduplicated compiled definitions — zero client component store required.
 */
export function resolveComponents(
  usedComponents: readonly string[],
  registry: ComponentRegistry = {}
): ResolvedComponentsResult {
  const declarations: ResolvedComponentDeclaration[] = [];
  const requiredPrimitives = new Set<string>();
  const visited = new Set<string>();
  const allRegistryNames = new Set(Object.keys(registry));
  const componentProps = extractComponentPropsMap(registry);

  const visitComponent = (name: string, stack: Set<string>): void => {
    if (stack.has(name)) {
      throw new CompilerError("COMPONENT_CYCLE", `Cyclic component dependency involving "${name}"`);
    }
    if (visited.has(name)) return;
    const def = registry[name];
    if (!def) {
      throw new CompilerError("UNKNOWN_COMPONENT", `Component "${name}" is not registered`);
    }

    const wrapperPrefix = `const ${name} = `;
    const wrappedSource = `${wrapperPrefix}${def.source};`;
    let ast;
    try {
      ast = parseRestrictedMdx(wrappedSource);
    } catch (err) {
      if (err instanceof CompilerError) {
        const adjCol =
          err.line === 1 && err.column !== undefined
            ? Math.max(0, err.column - wrapperPrefix.length)
            : err.column;
        const loc =
          err.line !== undefined && adjCol !== undefined ? { line: err.line, column: adjCol } : undefined;
        throw new CompilerError(err.code, `Component "<${name}>": ${err.message}`, loc);
      }
      throw err;
    }

    const report = validateAst(ast, {
      registeredComponents: allRegistryNames,
      componentProps,
      allowInternalProps: true,
      componentName: name,
      line1ColumnOffset: wrapperPrefix.length,
    });
    for (const p of report.requiredPrimitives) requiredPrimitives.add(p);

    const directDeps = report.usedComponents.filter((dep) => dep !== name);
    stack.add(name);
    for (const dep of directDeps) {
      visitComponent(dep, stack);
    }
    stack.delete(name);

    visited.add(name);
    declarations.push({
      name,
      source: def.source,
      dependencies: directDeps,
    });
  };

  for (const comp of usedComponents) {
    visitComponent(comp, new Set());
  }

  return {
    declarations,
    requiredPrimitives: [...requiredPrimitives].sort(),
  };
}

export interface StaticComponentResultRefs {
  readonly ids: readonly string[];
  readonly hasDynamicProps: boolean;
}

/**
 * Extracts static string literal prop values passed to host-registered components directly
 * from the parsed AST (used for lazy streaming `componentResults` delivery without regex).
 */
export function extractStaticComponentResultRefs(
  ast: AstNode,
  publicComponents: ReadonlySet<string>
): StaticComponentResultRefs {
  const ids = new Set<string>();
  let hasDynamicProps = false;

  const readStaticString = (node: AstNode | undefined): string | null => {
    if (!node) return null;
    if (node.type === "Literal" && typeof node.value === "string") return node.value;
    if (
      node.type === "TemplateLiteral" &&
      Array.isArray(node.expressions) &&
      node.expressions.length === 0 &&
      Array.isArray(node.quasis) &&
      node.quasis.length === 1
    ) {
      const quasi = (node.quasis[0] as { value?: { cooked?: string; raw?: string } })?.value;
      return quasi?.cooked ?? quasi?.raw ?? null;
    }
    return null;
  };

  const collectMapMarkerIds = (attrValue: AstNode): void => {
    const expr = attrValue.type === "JSXExpressionContainer" ? (attrValue.expression as AstNode | undefined) : attrValue;
    if (!expr || expr.type !== "ArrayExpression") {
      hasDynamicProps = true;
      return;
    }
    for (const elem of ((expr.elements as (AstNode | null)[]) ?? [])) {
      if (!elem || elem.type !== "ObjectExpression") {
        hasDynamicProps = true;
        continue;
      }
      for (const prop of ((elem.properties as AstNode[]) ?? [])) {
        if (prop.type !== "Property") {
          hasDynamicProps = true;
          continue;
        }
        const keyNode = prop.key as AstNode | undefined;
        const propName =
          !prop.computed && keyNode?.type === "Identifier"
            ? String(keyNode.name)
            : keyNode?.type === "Literal" && typeof keyNode.value === "string"
              ? keyNode.value
              : null;
        if (propName !== "id") continue;
        const staticId = readStaticString(prop.value as AstNode | undefined);
        if (staticId !== null) ids.add(staticId);
        else hasDynamicProps = true;
      }
    }
  };

  const visit = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const n = node as AstNode;
    if (n.type === "JSXElement") {
      const opening = n.openingElement as AstNode | undefined;
      const tagName = opening?.name && typeof (opening.name as AstNode).name === "string"
        ? String((opening.name as AstNode).name)
        : "";
      if (tagName === "Map" || tagName === "map") {
        for (const attr of ((opening?.attributes as AstNode[]) ?? [])) {
          if (attr.type === "JSXSpreadAttribute") {
            hasDynamicProps = true;
            continue;
          }
          if (attr.type !== "JSXAttribute" || !attr.value) continue;
          const attrName = String((attr.name as AstNode | undefined)?.name ?? "");
          if (attrName === "markers") collectMapMarkerIds(attr.value as AstNode);
        }
      } else if (tagName === "Image" || tagName === "image") {
        for (const attr of ((opening?.attributes as AstNode[]) ?? [])) {
          if (attr.type === "JSXSpreadAttribute") {
            hasDynamicProps = true;
            continue;
          }
          if (attr.type !== "JSXAttribute" || !attr.value) continue;
          const attrName = String((attr.name as AstNode | undefined)?.name ?? "");
          if (attrName !== "id") continue;
          const val = attr.value as AstNode;
          if (val.type === "Literal" && typeof val.value === "string") {
            ids.add(val.value);
          } else if (val.type === "JSXExpressionContainer") {
            const expr = val.expression as AstNode | undefined;
            const staticId = readStaticString(expr);
            if (staticId !== null) ids.add(staticId);
            else if (expr && expr.type !== "JSXEmptyExpression") hasDynamicProps = true;
          }
        }
      } else if (publicComponents.has(tagName)) {
        for (const attr of ((opening?.attributes as AstNode[]) ?? [])) {
          if (attr.type === "JSXSpreadAttribute") {
            hasDynamicProps = true;
            continue;
          }
          if (attr.type !== "JSXAttribute" || !attr.value) continue;
          const val = attr.value as AstNode;
          if (val.type === "Literal" && typeof val.value === "string") {
            ids.add(val.value);
          } else if (val.type === "JSXExpressionContainer") {
            const expr = val.expression as AstNode | undefined;
            if (expr?.type === "Literal") {
              if (typeof expr.value === "string") ids.add(expr.value);
            } else {
              const staticId = readStaticString(expr);
              if (staticId !== null) {
                ids.add(staticId);
              } else if (expr && expr.type !== "JSXEmptyExpression") {
                hasDynamicProps = true;
              }
            }
          }
        }
      }
    }
    for (const [key, value] of Object.entries(n)) {
      if (key === "loc" || key === "start" || key === "end" || key === "type") continue;
      if (value && typeof value === "object") visit(value);
    }
  };

  visit(ast);
  return { ids: [...ids], hasDynamicProps };
}
