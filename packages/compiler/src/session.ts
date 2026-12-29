import {
  PRIMITIVES,
  type ComponentResultEnvelope,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";
import { compileMdx, compileWithRepair } from "./compile.js";
import type { CompositeRegistry } from "./composite-inliner.js";
import {
  buildMarkdownFallbackPayload,
  type CompileRepairFn,
  type CompileWithRepairOutput,
} from "./quality-guard.js";

const RICH_UI_SYNTAX_RE =
  /<[A-Z][A-Za-z0-9]*(?=[\s/>])|<(?:message_break|message-break)(?=[\s/>])|(?:^|\n)[ \t]*export\s+const\s+[A-Za-z_$][\w$]*\s*=\s*(?:signal|computed)\s*\(|\$\$[\s\S]+?\$\$|(?:^|\n)[ \t]*\|.+\|[ \t]*\n[ \t]*\|[ \t:|-]+\|/;

const INLINE_SIGNAL_RE =
  /(?:^|\n)[ \t]*(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*=\s*(?:signal|computed)\s*\(/;

const PRESERVED_NON_UI_LANG_RE =
  /^(?:python|py|swift|bash|sh|zsh|shell|json|sql|go|rust|java|kotlin|c|cpp|csharp|ruby|php|yaml|yml|toml|ini|diff|mermaid|csv|plaintext|text|css|html)$/i;

const PRIMITIVE_JSX_NAMES = PRIMITIVES.flatMap((p) => [p.jsxName, ...(p.aliases ?? [])]);

function buildUiTagRegex(composites?: CompositeRegistry): RegExp {
  const names = composites
    ? [...PRIMITIVE_JSX_NAMES, ...Object.keys(composites)]
    : PRIMITIVE_JSX_NAMES;
  const escaped = names
    .filter((n) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(n))
    .join("|");
  return new RegExp(`<(?:${escaped})(?=[\\s/>])`);
}

/**
 * Unwraps outer or inline ```` ```mdx / ```jsx / ```tsx ```` fences whenever their body
 * contains signals or known UI primitive / composite macro JSX tags, while preserving
 * genuine non-UI programming snippets (Python, bash, JSON, SQL, plain JS examples, etc.).
 */
export function unwrapMdxFences(text: string, composites?: CompositeRegistry): string {
  const lines = String(text || "").trim().split("\n");
  const dropLines = new Set<number>();
  const uiTagRe = buildUiTagRegex(composites);
  let openIdx = -1;
  let openChar = "";
  let openLen = 0;
  let openLang = "";

  const isUiBody = (inner: string): boolean => INLINE_SIGNAL_RE.test(inner) || uiTagRe.test(inner);

  for (let i = 0; i < lines.length; i++) {
    const match = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(lines[i]!);
    if (!match) continue;
    const marker = match[1]!;
    const info = (match[2] ?? "").trim();

    if (openIdx === -1) {
      openIdx = i;
      openChar = marker[0]!;
      openLen = marker.length;
      openLang = (info.split(/\s+/)[0] ?? "").toLowerCase();
    } else if (marker[0] === openChar && marker.length >= openLen && info === "") {
      const inner = lines.slice(openIdx + 1, i).join("\n");
      const isEmptyFence = inner.trim().length === 0;
      const allowedLang =
        openLang === "" ||
        openLang === "mdx" ||
        openLang === "jsx" ||
        openLang === "tsx" ||
        openLang === "mx" ||
        ((openLang === "js" || openLang === "javascript" || openLang === "ts" || openLang === "typescript") &&
          isUiBody(inner));
      if (isEmptyFence) {
        for (let k = openIdx; k <= i; k++) dropLines.add(k);
      } else if (allowedLang && !PRESERVED_NON_UI_LANG_RE.test(openLang) && isUiBody(inner)) {
        dropLines.add(openIdx);
        dropLines.add(i);
      }
      openIdx = -1;
      openChar = "";
      openLen = 0;
      openLang = "";
    }
  }

  if (openIdx !== -1 && !PRESERVED_NON_UI_LANG_RE.test(openLang)) {
    const tail = lines.slice(openIdx + 1).join("\n");
    if (tail.trim().length === 0) {
      for (let k = openIdx; k < lines.length; k++) dropLines.add(k);
    } else if (openLang === "mdx" || openLang === "jsx" || openLang === "tsx" || isUiBody(tail)) {
      dropLines.add(openIdx);
    }
  }

  return (dropLines.size > 0 ? lines.filter((_, idx) => !dropLines.has(idx)) : lines).join("\n").trim();
}

export interface UISessionOptions {
  readonly programId: string;
  readonly composites?: CompositeRegistry;
  readonly constants?: Record<string, unknown>;
  readonly componentResults?: Record<string, ComponentResultEnvelope>;
  /** Minimum milliseconds between streaming compilations (default `150`). Pass `0` to compile on every push. */
  readonly throttleMs?: number;
  /** Strip disallowed layout/style props during compilation (default `true`). */
  readonly stripDisallowedProps?: boolean;
  /** Run initial dry-run render + anomaly validation on `finish()` (default `true`). */
  readonly validateInitialRender?: boolean;
  /** Fail final compilation on NaN/Infinity/[object Object]/raw_jsx_leak anomalies (default `true`). */
  readonly failOnRenderAnomaly?: boolean;
  /** Derive clean `fallbackMarkdown` from the rendered virtual tree (default `true`). */
  readonly autoGenerateFallbackMarkdown?: boolean;
  /** Automatically unwrap fenced ```` ```mdx / ```jsx ```` blocks emitted by LLMs (default `true`). */
  readonly unwrapFences?: boolean;
  /**
   * When `true`, returns `null` if the accumulated output contains only plain Markdown prose
   * (no JSX tags, signals, display math, or pipe tables). Default `false` (compiles any content).
   */
  readonly onlyWhenRichUI?: boolean;
  /**
   * When `true` (default), `finish()` returns a guaranteed-valid Markdown `UIProgramPayload`
   * if final compilation fails. Set `false` to return `null` on failure.
   */
  readonly fallbackOnError?: boolean;
  readonly maxSteps?: number;
  /**
   * Optional hook invoked on `finish()` / `finishWithRepair()` to prune unused entries from
   * `componentResults` before emitting the final persisted `UIProgramPayload` (e.g. `pruneComponentResultsByReferencedIds`).
   */
  readonly pruneComponentResults?: (
    componentResults: Record<string, ComponentResultEnvelope>,
    source: string
  ) => Record<string, ComponentResultEnvelope>;
  /**
   * Optional hook invoked on `finish()` / `finishWithRepair()` to prune `constants` before persistence.
   */
  readonly pruneConstants?: (constants: Record<string, unknown>, source: string) => Record<string, unknown>;
  /** Injectable clock for deterministic tests (defaults to `Date.now`). */
  readonly now?: () => number;
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sameComponentResultsMap(
  a: Record<string, ComponentResultEnvelope> | undefined,
  b: Record<string, ComponentResultEnvelope> | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, k) || a[k] !== b[k]) return false;
  }
  return true;
}

/**
 * Default persistence & streaming pruner for `componentResults`: keeps only entries whose id
 * appears as a whole token in the compiled MDX source (preventing substring false positives such
 * as `h12` matching `h1`).
 */
export function pruneComponentResultsByReferencedIds(
  componentResults: Record<string, ComponentResultEnvelope>,
  mdxSource: string
): Record<string, ComponentResultEnvelope> {
  const pruned: Record<string, ComponentResultEnvelope> = {};
  for (const [key, envelope] of Object.entries(componentResults)) {
    if (!key) continue;
    const tokenRe = new RegExp(`(?<![A-Za-z0-9_-])${escapeRegExp(key)}(?![A-Za-z0-9_-])`);
    if (tokenRe.test(mdxSource)) {
      pruned[key] = envelope;
    }
  }
  return pruned;
}

export interface UISession {
  readonly programId: string;
  readonly generation: number;
  readonly source: string;
  readonly constants: Record<string, unknown> | undefined;
  readonly componentResults: Record<string, ComponentResultEnvelope> | undefined;
  readonly lastPayload: UIProgramPayload | null;
  readonly lastError: Error | null;
  /**
   * Updates session `constants` out-of-band without resetting streaming state.
   * The next emitted streaming frame includes the updated `constants`; subsequent unchanged
   * streaming frames omit `constants` so clients reuse their mounted snapshot.
   */
  setConstants(next: Record<string, unknown>, opts?: { readonly merge?: boolean }): void;
  /**
   * Updates session `componentResults` out-of-band (default shallow merge).
   */
  setComponentResults(next: Record<string, ComponentResultEnvelope>, opts?: { readonly merge?: boolean }): void;
  /**
   * Appends a streaming LLM text delta, throttles compilation, auto-closes partial MDX,
   * and returns the next monotonically increasing `UIProgramPayload` (or `null` when throttled
   * or waiting for a syntactically recoverable boundary).
   */
  push(delta: string): UIProgramPayload | null;
  /**
   * Runs the final complete compile with initial-render anomaly checks and automatic fallback
   * Markdown export. Returns `null` when empty (or plain prose with `onlyWhenRichUI: true`).
   */
  finish(fallbackMarkdown?: string): UIProgramPayload | null;
  /**
   * Runs `compileWithRepair` on the complete accumulated source (up to 1 bounded LLM self-repair
   * round) and returns the full repair outcome, or `null` when empty / skipped by `onlyWhenRichUI`.
   */
  finishWithRepair(
    repairFn?: CompileRepairFn,
    fallbackMarkdown?: string
  ): Promise<CompileWithRepairOutput | null>;
  /**
   * Clears accumulated source text (e.g. when a new assistant turn replaces a tool preamble)
   * while preserving monotonic `generation` so clients never reject subsequent frames as stale.
   */
  reset(): void;
}

/**
 * High-level server streaming session facade.
 *
 * ```ts
 * const ui = createUISession({ programId: messageId, composites });
 * for await (const delta of llmStream) {
 *   const payload = ui.push(delta);
 *   if (payload) sendSSE({ type: "ui_program", payload });
 * }
 * const finalPayload = ui.finish();
 * ```
 */
export function createUISession(options: UISessionOptions): UISession {
  const throttleMs = options.throttleMs ?? 150;
  const stripDisallowedProps = options.stripDisallowedProps ?? true;
  const validateInitialRender = options.validateInitialRender ?? true;
  const failOnRenderAnomaly = options.failOnRenderAnomaly ?? validateInitialRender;
  const autoGenerateFallbackMarkdown = options.autoGenerateFallbackMarkdown ?? true;
  const shouldUnwrapFences = options.unwrapFences ?? true;
  const onlyWhenRichUI = options.onlyWhenRichUI ?? false;
  const fallbackOnError = options.fallbackOnError ?? true;
  const clock = options.now ?? Date.now;

  let buffer = "";
  let generation = 0;
  let lastCompileAt: number | null = null;
  let lastPayload: UIProgramPayload | null = null;
  let lastError: Error | null = null;
  let currentConstants: Record<string, unknown> | undefined = options.constants
    ? { ...options.constants }
    : undefined;
  let currentComponentResults: Record<string, ComponentResultEnvelope> | undefined = options.componentResults
    ? { ...options.componentResults }
    : undefined;
  let constantsDirty = currentConstants !== undefined && Object.keys(currentConstants).length > 0;
  let componentResultsDirty = currentComponentResults !== undefined && Object.keys(currentComponentResults).length > 0;
  let lastSentComponentResults: Record<string, ComponentResultEnvelope> | undefined = undefined;

  const prepareSource = (): string | null => {
    const text = shouldUnwrapFences ? unwrapMdxFences(buffer, options.composites) : buffer.trim();
    if (!text) return null;
    if (onlyWhenRichUI && !RICH_UI_SYNTAX_RE.test(text)) return null;
    return text;
  };

  const resolveFinalConstants = (preparedSource: string): Record<string, unknown> | undefined => {
    if (!currentConstants || Object.keys(currentConstants).length === 0) return undefined;
    const resolved = options.pruneConstants
      ? options.pruneConstants(currentConstants, preparedSource)
      : currentConstants;
    return Object.keys(resolved).length > 0 ? resolved : undefined;
  };

  const resolveFinalComponentResults = (
    preparedSource: string
  ): Record<string, ComponentResultEnvelope> | undefined => {
    if (!currentComponentResults || Object.keys(currentComponentResults).length === 0) return undefined;
    const resolved = options.pruneComponentResults
      ? options.pruneComponentResults(currentComponentResults, preparedSource)
      : currentComponentResults;
    return Object.keys(resolved).length > 0 ? resolved : undefined;
  };

  return {
    get programId() {
      return options.programId;
    },
    get generation() {
      return generation;
    },
    get source() {
      return buffer;
    },
    get constants() {
      return currentConstants;
    },
    get componentResults() {
      return currentComponentResults;
    },
    get lastPayload() {
      return lastPayload;
    },
    get lastError() {
      return lastError;
    },

    setConstants(next: Record<string, unknown>, opts?: { readonly merge?: boolean }): void {
      currentConstants = opts?.merge ? { ...(currentConstants ?? {}), ...next } : { ...next };
      constantsDirty = true;
    },

    setComponentResults(next: Record<string, ComponentResultEnvelope>, opts?: { readonly merge?: boolean }): void {
      const shouldMerge = opts?.merge ?? true;
      currentComponentResults = shouldMerge ? { ...(currentComponentResults ?? {}), ...next } : { ...next };
      componentResultsDirty = true;
    },

    push(delta: string): UIProgramPayload | null {
      if (delta) {
        buffer += delta;
      }
      const now = clock();
      if (lastCompileAt !== null && throttleMs > 0 && now - lastCompileAt < throttleMs) {
        return null;
      }
      const prepared = prepareSource();
      if (!prepared) return null;

      const nextGen = generation + 1;
      let streamingComponentResults: Record<string, ComponentResultEnvelope> | undefined;
      if (options.pruneComponentResults) {
        const referenced = resolveFinalComponentResults(prepared);
        if (referenced !== undefined && !sameComponentResultsMap(referenced, lastSentComponentResults)) {
          streamingComponentResults = referenced;
        }
      } else if (componentResultsDirty) {
        streamingComponentResults = currentComponentResults;
      }

      try {
        const { payload } = compileMdx(prepared, {
          programId: options.programId,
          generation: nextGen,
          streaming: true,
          fallbackMarkdown: prepared,
          constants: constantsDirty ? currentConstants : undefined,
          componentResults: streamingComponentResults,
          composites: options.composites,
          stripDisallowedProps,
          validateInitialRender: false,
          autoGenerateFallbackMarkdown: false,
          maxSteps: options.maxSteps,
        });
        generation = nextGen;
        lastCompileAt = now;
        lastPayload = payload;
        lastError = null;
        constantsDirty = false;
        if (streamingComponentResults !== undefined) {
          lastSentComponentResults = streamingComponentResults;
          componentResultsDirty = false;
        } else if (!options.pruneComponentResults) {
          componentResultsDirty = false;
        }
        return payload;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        return null;
      }
    },

    finish(fallbackMarkdown?: string): UIProgramPayload | null {
      const prepared = prepareSource();
      if (!prepared) return null;

      const nextGen = generation + 1;
      const fallback = fallbackMarkdown ?? prepared;
      const finalConstants = resolveFinalConstants(prepared);
      const finalComponentResults = resolveFinalComponentResults(prepared);
      try {
        const { payload } = compileMdx(prepared, {
          programId: options.programId,
          generation: nextGen,
          streaming: false,
          fallbackMarkdown: fallback,
          constants: finalConstants,
          componentResults: finalComponentResults,
          composites: options.composites,
          stripDisallowedProps,
          validateInitialRender,
          failOnRenderAnomaly,
          autoGenerateFallbackMarkdown,
          maxSteps: options.maxSteps,
        });
        generation = nextGen;
        lastCompileAt = clock();
        lastPayload = payload;
        lastError = null;
        constantsDirty = false;
        componentResultsDirty = false;
        lastSentComponentResults = finalComponentResults;
        return payload;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (!fallbackOnError) return null;
        const safe = buildMarkdownFallbackPayload(options.programId, nextGen, fallback);
        generation = nextGen;
        lastPayload = safe;
        return safe;
      }
    },

    async finishWithRepair(
      repairFn?: CompileRepairFn,
      fallbackMarkdown?: string
    ): Promise<CompileWithRepairOutput | null> {
      const prepared = prepareSource();
      if (!prepared) return null;

      const nextGen = generation + 1;
      const fallback = fallbackMarkdown ?? prepared;
      let repairedSource: string | null = null;
      const wrappedRepairFn: CompileRepairFn | undefined = repairFn
        ? async (diagnostics, previousMdx) => {
            const candidate = await repairFn(diagnostics, previousMdx);
            if (typeof candidate === "string" && candidate.trim().length > 0) {
              repairedSource = candidate.trim();
            }
            return candidate;
          }
        : undefined;
      const outcome = await compileWithRepair(
        prepared,
        {
          programId: options.programId,
          generation: nextGen,
          streaming: false,
          fallbackMarkdown: fallback,
          constants: currentConstants,
          componentResults: currentComponentResults,
          composites: options.composites,
          stripDisallowedProps,
          validateInitialRender,
          failOnRenderAnomaly,
          autoGenerateFallbackMarkdown,
          maxSteps: options.maxSteps,
        },
        wrappedRepairFn
      );
      const effectiveSource = outcome.repaired && repairedSource ? repairedSource : prepared;
      let finalPayload = outcome.payload;
      if (!outcome.fellBackToMarkdown) {
        const prunedConstants = resolveFinalConstants(effectiveSource);
        const prunedComponentResults = resolveFinalComponentResults(effectiveSource);
        finalPayload = {
          ...outcome.payload,
          ...(prunedConstants !== undefined ? { constants: prunedConstants } : { constants: undefined }),
          ...(prunedComponentResults !== undefined
            ? { componentResults: prunedComponentResults }
            : { componentResults: undefined }),
        };
        if (finalPayload.constants === undefined) delete (finalPayload as { constants?: unknown }).constants;
        if (finalPayload.componentResults === undefined) {
          delete (finalPayload as { componentResults?: unknown }).componentResults;
        }
      }
      const finalOutcome: CompileWithRepairOutput =
        finalPayload === outcome.payload ? outcome : { ...outcome, payload: finalPayload };
      generation = nextGen;
      lastCompileAt = clock();
      lastPayload = finalOutcome.payload;
      lastError = null;
      constantsDirty = false;
      componentResultsDirty = false;
      lastSentComponentResults = finalOutcome.payload.componentResults;
      return finalOutcome;
    },

    reset(): void {
      buffer = "";
      lastCompileAt = null;
      lastPayload = null;
      lastError = null;
      lastSentComponentResults = undefined;
      componentResultsDirty = currentComponentResults !== undefined && Object.keys(currentComponentResults).length > 0;
    },
  };
}
