import {
  CompilerError,
  parseJsxModule,
  validateAst,
  type AstNode,
  type ComponentPropSpec,
} from "./ast-guard.js";
import { extractStaticString } from "./ast-guard-policy.js";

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
      ast = parseJsxModule(wrappedSource);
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
  /** All statically referenced candidate IDs across every branch (used for pruning retention). */
  readonly ids: readonly string[];
  /** Statically referenced IDs that strictly require hydration (excludes map markers with explicit lat/lng). */
  readonly requiredIds: readonly string[];
  /** True when a data-consuming host component receives a dynamic/non-static ID expression (triggers Fail-Open). */
  readonly hasDynamicProps: boolean;
}

const USE_COMPONENT_RESULT_RE = /\buseComponentResults?\s*\(/;
const STATIC_HOOK_CALL_RE = /\buseComponentResult\s*\(\s*(?:"([^"\\]+)"|'([^'\\]+)')\s*\)/g;
const ID_PROP_NAMES = new Set(["id", "ids", "markers"]);

function componentReadsResults(name: string, registry?: ComponentRegistry): boolean {
  if (!registry) return true;
  const def = registry[name];
  if (!def) return false;
  return USE_COMPONENT_RESULT_RE.test(def.source);
}

function extractStaticIdsFromComponentSource(source: string): {
  readonly ids: readonly string[];
  readonly hasDynamicCall: boolean;
} {
  const ids = new Set<string>();
  STATIC_HOOK_CALL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STATIC_HOOK_CALL_RE.exec(source)) !== null) {
    const val = (match[1] ?? match[2] ?? "").trim();
    if (val) ids.add(val);
  }
  const hasUseResults = /\buseComponentResults\s*\(/.test(source);
  const allSingleCalls = source.match(/\buseComponentResult\s*\(/g)?.length ?? 0;
  const staticSingleCalls = [...source.matchAll(STATIC_HOOK_CALL_RE)].length;
  return {
    ids: [...ids],
    hasDynamicCall: hasUseResults || allSingleCalls > staticSingleCalls,
  };
}

function staticPropKey(prop: AstNode): string | null {
  if (prop.type !== "Property") return null;
  const keyNode = prop.key as AstNode | undefined;
  if (!prop.computed && keyNode?.type === "Identifier") return String(keyNode.name);
  return extractStaticString(keyNode);
}

/**
 * Extracts static component-result ID references across all JSX/ternary/logical branches on
 * host-registered components directly from the parsed AST (used for lazy streaming delivery,
 * branch-safe pruning, and terminal data-reference diagnostics).
 */
export function extractStaticComponentResultRefs(
  ast: AstNode,
  publicComponents: ReadonlySet<string>,
  registry?: ComponentRegistry
): StaticComponentResultRefs {
  const ids = new Set<string>();
  const requiredIds = new Set<string>();
  let hasDynamicProps = false;

  const collectExprStrings = (
    expr: AstNode | null | undefined,
    addToRequired: boolean
  ): void => {
    if (!expr || typeof expr !== "object") return;
    if (expr.type === "JSXExpressionContainer") {
      collectExprStrings(expr.expression as AstNode | undefined, addToRequired);
      return;
    }
    if (expr.type === "JSXEmptyExpression") return;
    const staticStr = extractStaticString(expr);
    if (staticStr !== null) {
      const trimmed = staticStr.trim();
      if (trimmed) {
        ids.add(trimmed);
        if (addToRequired) requiredIds.add(trimmed);
      }
      return;
    }
    if (expr.type === "Literal") {
      // Numeric, boolean, or null literals are not dynamic component result IDs.
      return;
    }
    if (expr.type === "Identifier" && expr.name === "undefined") {
      return;
    }
    if (expr.type === "ConditionalExpression") {
      collectExprStrings(expr.consequent as AstNode | undefined, addToRequired);
      collectExprStrings(expr.alternate as AstNode | undefined, addToRequired);
      return;
    }
    if (expr.type === "LogicalExpression") {
      if (expr.operator === "&&") {
        collectExprStrings(expr.right as AstNode | undefined, addToRequired);
      } else {
        collectExprStrings(expr.left as AstNode | undefined, addToRequired);
        collectExprStrings(expr.right as AstNode | undefined, addToRequired);
      }
      return;
    }
    if (expr.type === "ArrayExpression") {
      for (const elem of (expr.elements as (AstNode | null)[]) ?? []) {
        if (!elem || elem.type === "SpreadElement") {
          hasDynamicProps = true;
          continue;
        }
        collectExprStrings(elem, addToRequired);
      }
      return;
    }
    if (expr.type === "ArrowFunctionExpression" || expr.type === "FunctionExpression") {
      return;
    }
    hasDynamicProps = true;
  };

  const collectMarkersExpr = (attrValue: AstNode | null | undefined): void => {
    if (!attrValue || typeof attrValue !== "object") return;
    const expr =
      attrValue.type === "JSXExpressionContainer"
        ? (attrValue.expression as AstNode | undefined)
        : attrValue;
    if (!expr || expr.type === "JSXEmptyExpression") return;
    if (expr.type === "ConditionalExpression") {
      collectMarkersExpr(expr.consequent as AstNode | undefined);
      collectMarkersExpr(expr.alternate as AstNode | undefined);
      return;
    }
    if (expr.type === "LogicalExpression") {
      if (expr.operator === "&&") {
        collectMarkersExpr(expr.right as AstNode | undefined);
      } else {
        collectMarkersExpr(expr.left as AstNode | undefined);
        collectMarkersExpr(expr.right as AstNode | undefined);
      }
      return;
    }
    if (expr.type !== "ArrayExpression") {
      hasDynamicProps = true;
      return;
    }
    for (const elem of (expr.elements as (AstNode | null)[]) ?? []) {
      if (!elem || elem.type !== "ObjectExpression") {
        hasDynamicProps = true;
        continue;
      }
      const props = (elem.properties as AstNode[]) ?? [];
      let hasLat = false;
      let hasLng = false;
      let idPropVal: AstNode | undefined;
      for (const prop of props) {
        if (prop.type !== "Property") {
          hasDynamicProps = true;
          continue;
        }
        const key = staticPropKey(prop);
        if (key === "lat") hasLat = true;
        else if (key === "lng") hasLng = true;
        else if (key === "id") idPropVal = prop.value as AstNode | undefined;
      }
      if (idPropVal) {
        // Markers without explicit lat/lng require hydration from componentResults; manual pins are optional.
        collectExprStrings(idPropVal, !(hasLat && hasLng));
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
      const tagName =
        opening?.name && typeof (opening.name as AstNode).name === "string"
          ? String((opening.name as AstNode).name)
          : "";
      if (publicComponents.has(tagName) && componentReadsResults(tagName, registry)) {
        const def = registry?.[tagName];
        const attrs = (opening?.attributes as AstNode[]) ?? [];
        const declaresKnownIdProp = Boolean(
          def?.props &&
            Object.keys(def.props).some((k) => ID_PROP_NAMES.has(k))
        );
        let sawIdAttr = false;
        let sawAnyAttr = false;

        for (const attr of attrs) {
          if (attr.type === "JSXSpreadAttribute") {
            hasDynamicProps = true;
            continue;
          }
          if (attr.type !== "JSXAttribute" || !attr.value) continue;
          sawAnyAttr = true;
          const attrName = String((attr.name as AstNode | undefined)?.name ?? "");
          if (attrName === "markers") {
            sawIdAttr = true;
            collectMarkersExpr(attr.value as AstNode);
          } else if (attrName === "id" || attrName === "ids") {
            sawIdAttr = true;
            collectExprStrings(attr.value as AstNode, true);
          } else if (!declaresKnownIdProp) {
            // Custom host component without standard `id`/`markers` prop schema: inspect prop conservatively.
            collectExprStrings(attr.value as AstNode, true);
          }
        }

        if (!sawIdAttr && def) {
          const sourceRefs = extractStaticIdsFromComponentSource(def.source);
          for (const sid of sourceRefs.ids) {
            ids.add(sid);
            requiredIds.add(sid);
          }
          // Fail open only if this component reads results dynamically without a standard optional id prop
          // (e.g. a zero-prop dynamic component). `<Image src="..." />` omits optional `id` cleanly.
          if (sourceRefs.hasDynamicCall && !declaresKnownIdProp && !sawAnyAttr) {
            hasDynamicProps = true;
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
  return { ids: [...ids], requiredIds: [...requiredIds], hasDynamicProps };
}
