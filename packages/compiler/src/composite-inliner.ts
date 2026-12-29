import {
  CompilerError,
  parseRestrictedMdx,
  validateAst,
  type CompositePropSpec,
} from "./ast-guard.js";

export interface CompositeDefinition {
  /**
   * Function source returning JSX, e.g. `(props) => <Card><Title level={3}>{props.title}</Title></Card>`.
   */
  readonly source: string;
  /** Optional concise human/LLM description for prompt schema generation. */
  readonly description?: string;
  /** Optional structured prop metadata used for compile-time prop allowlist and prompt generation. */
  readonly props?: Readonly<Record<string, CompositePropSpec>>;
  /** Optional concise prop signature summary for LLM schema generation (auto-generated from `props` if omitted). */
  readonly propsSummary?: string;
  /** Optional semantic version of this host macro. */
  readonly version?: string;
  /** Declarative display ordering priority in prompts (1 = highest preference, 3 = lowest). */
  readonly priority?: 1 | 2 | 3;
}

export function defineComposite(def: CompositeDefinition): CompositeDefinition {
  return { ...def };
}

export type CompositeRegistry = Readonly<Record<string, CompositeDefinition>>;

export interface InlinedCompositesResult {
  readonly inlinedDeclarations: readonly { readonly name: string; readonly source: string }[];
  readonly requiredPrimitives: readonly string[];
}

export function extractCompositePropsMap(
  registry?: CompositeRegistry
): Readonly<Record<string, Readonly<Record<string, CompositePropSpec>>>> | undefined {
  if (!registry) return undefined;
  const out: Record<string, Readonly<Record<string, CompositePropSpec>>> = {};
  let hasAny = false;
  for (const [name, def] of Object.entries(registry)) {
    if (def.props) {
      out[name] = def.props;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

/**
 * Validates and topologically inlines host-registered Tier-2 composite macros (`trustedMacro: true`)
 * into the single unified sandbox bundle — zero client macro store required.
 */
export function resolveComposites(
  usedComposites: readonly string[],
  registry: CompositeRegistry = {}
): InlinedCompositesResult {
  const inlinedDeclarations: Array<{ name: string; source: string }> = [];
  const requiredPrimitives = new Set<string>();
  const visited = new Set<string>();
  const registryNames = new Set(Object.keys(registry));
  const compositeProps = extractCompositePropsMap(registry);

  const visitComposite = (name: string, stack: Set<string>): void => {
    if (stack.has(name)) {
      throw new CompilerError("COMPOSITE_CYCLE", `Cyclic composite dependency involving "${name}"`);
    }
    if (visited.has(name)) return;
    const def = registry[name];
    if (!def) {
      throw new CompilerError("UNKNOWN_COMPOSITE", `Composite "${name}" is not registered`);
    }

    const wrapperPrefix = `const ${name} = `;
    const wrappedSource = `${wrapperPrefix}${def.source};`;
    let ast;
    try {
      ast = parseRestrictedMdx(wrappedSource);
    } catch (err) {
      if (err instanceof CompilerError) {
        const adjCol = err.line === 1 && err.column !== undefined
          ? Math.max(0, err.column - wrapperPrefix.length)
          : err.column;
        const loc = err.line !== undefined && adjCol !== undefined ? { line: err.line, column: adjCol } : undefined;
        throw new CompilerError(err.code, `Macro "<${name}>": ${err.message}`, loc);
      }
      throw err;
    }

    const report = validateAst(ast, {
      registeredComposites: registryNames,
      compositeProps,
      trustedMacro: true,
      macroName: name,
      line1ColumnOffset: wrapperPrefix.length,
    });
    for (const p of report.requiredPrimitives) requiredPrimitives.add(p);

    stack.add(name);
    for (const dep of report.usedComposites) {
      if (dep !== name) {
        visitComposite(dep, stack);
      }
    }
    stack.delete(name);

    visited.add(name);
    inlinedDeclarations.push({ name, source: def.source });
  };

  for (const comp of usedComposites) {
    visitComposite(comp, new Set());
  }

  return {
    inlinedDeclarations,
    requiredPrimitives: [...requiredPrimitives].sort(),
  };
}
