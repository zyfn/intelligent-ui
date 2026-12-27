import { createHash } from "node:crypto";
import {
  utf8ByteLength,
  type ClientMacroCapabilities,
  type ComponentRef,
} from "@intelligent-ui/protocol";
import {
  CompilerError,
  parseRestrictedMdx,
  validateAst,
  type CompositePropSpec,
} from "./ast-guard.js";

const DEFAULT_MAX_INLINE_BYTES = 8192;

export interface CompositeDefinition {
  /**
   * Function source returning JSX, e.g. `(props) => <Card><Title level={3}>{props.title}</Title></Card>`.
   */
  readonly source: string;
  /** Optional concise human/LLM description for prompt schema generation. */
  readonly description?: string;
  /** Optional structured prop metadata used for compile-time required-prop validation and prompt generation. */
  readonly props?: Readonly<Record<string, CompositePropSpec>>;
  /** Optional concise prop signature summary for LLM schema generation (auto-generated from `props` if omitted). */
  readonly propsSummary?: string;
  /** Optional minimal usage example shown to the LLM. */
  readonly example?: string;
  /** Optional SHA-256 content hash (`sha256:<hex>` or `<hex>`); auto-computed from `source` when omitted. */
  readonly hash?: string;
  /** Optional remote CDN URL used when a client supports remote refs and source exceeds `maxInlineBytes`. */
  readonly url?: string;
  /** Optional semantic version of this host macro. */
  readonly version?: string;
  /** When true, pre-bundled clients resolve via `resolution: "client-latest"` so historical messages evolve on client upgrades. */
  readonly allowClientUpgrade?: boolean;
}

export function computeCompositeHash(source: string): string {
  return `sha256:${createHash("sha256").update(source, "utf8").digest("hex")}`;
}

export function normalizeCompositeHash(hash: string): string {
  return hash.trim().toLowerCase().replace(/^sha256:/, "");
}

export function defineComposite(def: CompositeDefinition): CompositeDefinition {
  return {
    ...def,
    hash: def.hash ?? computeCompositeHash(def.source),
  };
}

export type CompositeRegistry = Readonly<Record<string, CompositeDefinition>>;

export interface InlinedCompositesResult {
  /** Macros to inline directly into emitted payload code. */
  readonly inlinedDeclarations: readonly { readonly name: string; readonly source: string }[];
  /** Macros omitted from emitted payload code because they are referenced via `componentRefs` (still needed for server dry-run). */
  readonly externalizedDeclarations: readonly { readonly name: string; readonly source: string }[];
  readonly componentRefs: Record<string, ComponentRef>;
  readonly requiredPrimitives: readonly string[];
  readonly isInteractive: boolean;
}

export interface CompositeNegotiationOptions {
  readonly allowHtmlView?: boolean;
  readonly clientCapabilities?: ClientMacroCapabilities;
  /** Backward-compatible shorthand for `clientCapabilities: { supportsRemoteRefs: true }`. */
  readonly allowExternalRefs?: boolean;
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

export function resolveComposites(
  usedComposites: readonly string[],
  registry: CompositeRegistry = {},
  options: boolean | CompositeNegotiationOptions = false,
  legacyAllowExternalRefs = false
): InlinedCompositesResult {
  const opts: CompositeNegotiationOptions =
    typeof options === "boolean"
      ? { allowHtmlView: options, allowExternalRefs: legacyAllowExternalRefs }
      : options;

  const allowHtmlView = opts.allowHtmlView ?? false;
  const caps = opts.clientCapabilities;
  const prebundledSet = new Set(caps?.prebundledMacros ?? []);
  const cachedHashSet = new Set<string>();
  const cachedByName = new Map<string, string>();
  if (Array.isArray(caps?.cachedHashes)) {
    for (const h of caps.cachedHashes) {
      if (typeof h === "string" && h.trim()) cachedHashSet.add(normalizeCompositeHash(h));
    }
  } else if (caps?.cachedHashes && typeof caps.cachedHashes === "object") {
    for (const [macroName, h] of Object.entries(caps.cachedHashes)) {
      if (typeof h === "string" && h.trim()) {
        const norm = normalizeCompositeHash(h);
        cachedHashSet.add(norm);
        cachedByName.set(macroName, norm);
      }
    }
  }
  const supportsRemoteRefs = caps?.supportsRemoteRefs ?? opts.allowExternalRefs ?? false;
  const maxInlineBytes = caps?.maxInlineBytes ?? DEFAULT_MAX_INLINE_BYTES;

  const inlinedDeclarations: Array<{ name: string; source: string }> = [];
  const externalizedDeclarations: Array<{ name: string; source: string }> = [];
  const componentRefs: Record<string, ComponentRef> = {};
  const requiredPrimitives = new Set<string>();
  const visited = new Set<string>();
  const registryNames = new Set(Object.keys(registry));
  const compositeProps = extractCompositePropsMap(registry);
  let isInteractive = false;

  const visitComposite = (name: string, stack: Set<string>): void => {
    if (stack.has(name)) {
      throw new CompilerError("COMPOSITE_CYCLE", `Cyclic composite dependency involving "${name}"`);
    }
    if (visited.has(name)) return;
    const def = registry[name];
    if (!def) {
      throw new CompilerError("UNKNOWN_COMPOSITE", `Composite "${name}" is not registered`);
    }

    // Validate host macro source with trustedMacro=true (allows macro-only props/enums) and pinpoint (line, col)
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
      allowHtmlView,
      registeredComposites: registryNames,
      compositeProps,
      trustedMacro: true,
      macroName: name,
      line1ColumnOffset: wrapperPrefix.length,
    });
    for (const p of report.requiredPrimitives) requiredPrimitives.add(p);
    if (report.isInteractive) isInteractive = true;

    stack.add(name);
    for (const dep of report.usedComposites) {
      if (dep !== name) {
        visitComposite(dep, stack);
      }
    }
    stack.delete(name);

    visited.add(name);

    const resolvedHash = def.hash ?? computeCompositeHash(def.source);
    const normHash = normalizeCompositeHash(resolvedHash);
    const bytes = utf8ByteLength(def.source);

    // Hybrid distribution negotiation:
    // 1) Pre-bundled client macro hit (0 macro bandwidth; supports client-latest evolution)
    if (prebundledSet.has(name)) {
      componentRefs[name] = {
        hash: resolvedHash,
        ...(def.version ? { version: def.version } : {}),
        resolution: def.allowClientUpgrade ? "client-latest" : "exact-hash",
        ...(def.url ? { url: def.url } : {}),
      };
      externalizedDeclarations.push({ name, source: def.source });
      isInteractive = true;
      return;
    }

    // 2) Client SHA-256 hash-cache hit (0 macro bandwidth; strict exact-hash)
    if (cachedHashSet.has(normHash) || cachedByName.get(name) === normHash) {
      componentRefs[name] = {
        hash: resolvedHash,
        ...(def.version ? { version: def.version } : {}),
        resolution: "exact-hash",
        ...(def.url ? { url: def.url } : {}),
      };
      externalizedDeclarations.push({ name, source: def.source });
      isInteractive = true;
      return;
    }

    // 3) Remote CDN ref hit when client supports remote refs and macro exceeds maxInlineBytes
    if (supportsRemoteRefs && def.url && bytes > maxInlineBytes) {
      componentRefs[name] = {
        hash: resolvedHash,
        url: def.url,
        ...(def.version ? { version: def.version } : {}),
        resolution: "exact-hash",
      };
      externalizedDeclarations.push({ name, source: def.source });
      isInteractive = true;
      return;
    }

    // 4) Default / cache miss / legacy client: inline directly (enables zero-sandbox static folding when stateless)
    inlinedDeclarations.push({ name, source: def.source });
  };

  for (const comp of usedComposites) {
    visitComposite(comp, new Set());
  }

  return {
    inlinedDeclarations,
    externalizedDeclarations,
    componentRefs,
    requiredPrimitives: [...requiredPrimitives].sort(),
    isInteractive,
  };
}
