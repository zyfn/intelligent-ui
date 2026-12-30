import {
  PRIMITIVES,
  type ComponentResultEnvelope,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";
import { compileMdx, compileWithRepair } from "./compile.js";
import type { CompilerDiagnostic } from "./ast-guard.js";
import { closeStreamingMdx } from "./stream-closer.js";
import { previewFallback, waitingForContent } from "./stream-text.js";
import type { ComponentRegistry, StaticComponentResultRefs } from "./component-resolver.js";
import {
  buildMarkdownFallbackPayload,
  stripResidualToolMarkup,
  type CompileRepairFn,
  type CompileWithRepairOutput,
} from "./quality-guard.js";

const DISPLAY_MATH_RE = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]/;
const PIPE_TABLE_RE = /(?:^|\n)[ \t]*\|.+\|[ \t]*\n[ \t]*\|[ \t:|-]+\|/;

export interface RichUIDetectionOptions {
  readonly jsx?: boolean;
  readonly hooks?: boolean;
  readonly math?: boolean;
  readonly tables?: boolean;
}

export type RichUIDetectionPolicy =
  | boolean
  | RichUIDetectionOptions
  | ((unmaskedSource: string) => boolean);

const INLINE_STATE_RE =
  /(?:^|\n)[ \t]*(?:export\s+)?const\s+(?:[A-Za-z_$][\w$]*|\[[^\]]*\]|\{[^}]*\})\s*=\s*(?:useState|useId|useMemo|useCallback|useRef|useHostContext)\s*\(/;

const PRESERVED_NON_UI_LANG_RE =
  /^(?:python|py|swift|bash|sh|zsh|shell|json|sql|go|rust|java|kotlin|c|cpp|csharp|ruby|php|yaml|yml|toml|ini|diff|mermaid|csv|plaintext|text|css|html)$/i;

const PRIMITIVE_JSX_NAMES = [
  ...new Set(PRIMITIVES.flatMap((p) => [p.jsxName, p.tag, ...(p.aliases ?? [])])),
];

function buildUiTagRegex(components?: ComponentRegistry): RegExp {
  const names = components
    ? [...PRIMITIVE_JSX_NAMES, ...Object.keys(components)]
    : PRIMITIVE_JSX_NAMES;
  const escaped = names
    .filter((n) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(n))
    .join("|");
  return new RegExp(`<(?:${escaped})(?=[\\s/>])`);
}

function stripMarkdownCodeForDetection(text: string): string {
  return text
    .replace(/(^|\n)[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]{0,3}\2[ \t]*(?=\n|$)|$)/g, "$1")
    .replace(/(`+)[^\n]*?\1/g, "");
}

function hasRichUiSyntax(
  text: string,
  uiTagRe: RegExp,
  policy: Exclude<RichUIDetectionPolicy, false>
): boolean {
  const unmasked = stripMarkdownCodeForDetection(text);
  if (typeof policy === "function") {
    return Boolean(policy(unmasked));
  }
  const opts: RichUIDetectionOptions = policy === true ? {} : policy;
  const checkJsx = opts.jsx ?? true;
  const checkHooks = opts.hooks ?? true;
  const checkMath = opts.math ?? true;
  const checkTables = opts.tables ?? true;
  return (
    (checkJsx && uiTagRe.test(unmasked)) ||
    (checkHooks && INLINE_STATE_RE.test(unmasked)) ||
    (checkMath && DISPLAY_MATH_RE.test(unmasked)) ||
    (checkTables && PIPE_TABLE_RE.test(unmasked))
  );
}

/**
 * Unwraps outer or inline ```` ```mdx / ```jsx / ```tsx ```` fences whenever their body
 * contains React state hooks or known UI primitive / host component JSX tags, while preserving
 * genuine non-UI programming snippets (Python, bash, JSON, SQL, plain JS examples, etc.).
 */
function unwrapMdxFences(text: string, components?: ComponentRegistry): string {
  const lines = String(text || "").trim().split("\n");
  const dropLines = new Set<number>();
  const uiTagRe = buildUiTagRegex(components);
  let openIdx = -1;
  let openChar = "";
  let openLen = 0;
  let openLang = "";

  const isUiBody = (inner: string): boolean => INLINE_STATE_RE.test(inner) || uiTagRe.test(inner);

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
    const isExplicitMdxLang =
      openLang === "mdx" || openLang === "jsx" || openLang === "tsx" || openLang === "mx";
    const isAllowedUnclosedLang =
      isExplicitMdxLang ||
      ((openLang === "" ||
        openLang === "js" ||
        openLang === "javascript" ||
        openLang === "ts" ||
        openLang === "typescript") &&
        isUiBody(tail));
    if (tail.trim().length === 0) {
      for (let k = openIdx; k < lines.length; k++) dropLines.add(k);
    } else if (isAllowedUnclosedLang) {
      dropLines.add(openIdx);
    }
  }

  return (dropLines.size > 0 ? lines.filter((_, idx) => !dropLines.has(idx)) : lines).join("\n").trim();
}

/**
 * Prunes `componentResults` to ONLY the exact resource IDs read via `useComponentResult(id)`
 * during runtime evaluation (zero regex guessing over MDX text).
 */
export function pruneComponentResultsByAccessedIds(
  componentResults: Record<string, ComponentResultEnvelope>,
  accessedIds: readonly string[] | undefined
): Record<string, ComponentResultEnvelope> | undefined {
  if (!accessedIds || accessedIds.length === 0) return undefined;
  const accessed = new Set(accessedIds);
  const pruned: Record<string, ComponentResultEnvelope> = {};
  for (const [key, envelope] of Object.entries(componentResults)) {
    if (accessed.has(key)) {
      pruned[key] = envelope;
    }
  }
  return Object.keys(pruned).length > 0 ? pruned : undefined;
}

export interface UISessionOptions {
  readonly programId: string;
  readonly components?: ComponentRegistry;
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
   * Controls when plain Markdown output is skipped (returning `null`):
   * - `false` (default): compiles any non-empty content.
   * - `true`: compiles only when JSX tags, hooks, display math, or pipe tables are detected.
   * - `{ jsx?, hooks?, math?, tables? }`: selectively enable/disable individual rich-UI triggers.
   * - `(unmaskedSource: string) => boolean`: custom host predicate evaluated on code-stripped text.
   */
  readonly onlyWhenRichUI?: RichUIDetectionPolicy;
  /**
   * When `true` (default), `finish()` returns a guaranteed-valid Markdown `UIProgramPayload`
   * if final compilation fails. Set `false` to return `null` on failure.
   */
  readonly fallbackOnError?: boolean;
  /**
   * When `true` (default), `finish()` and `finishWithRepair()` prune `componentResults` to ONLY
   * the exact IDs read by `useComponentResult(id)` during the dry-run render so persisted snapshots
   * never bloat with unused tool items.
   */
  readonly pruneUnusedComponentResults?: boolean;
  readonly maxSteps?: number;
  /** Injectable clock for deterministic tests (defaults to `Date.now`). */
  readonly now?: () => number;
}

export interface UISession {
  readonly programId: string;
  readonly generation: number;
  readonly source: string;
  readonly componentResults: Record<string, ComponentResultEnvelope> | undefined;
  readonly lastPayload: UIProgramPayload | null;
  readonly lastError: Error | null;
  /** `true` when the latest `finish()` / `finishWithRepair()` fell back to a safe Markdown payload due to a compile/render error. */
  readonly lastFellBackToMarkdown: boolean;
  /** Structured diagnostics from the most recent `finish()` / `finishWithRepair()` call (e.g. `MISSING_COMPONENT_RESULT`). */
  readonly lastDiagnostics: readonly CompilerDiagnostic[];
  /**
   * Updates session `componentResults` out-of-band (default shallow merge).
   * The next emitted streaming frame includes the updated `componentResults`; subsequent unchanged
   * streaming frames omit `componentResults` so clients reuse their mounted snapshot.
   */
  setComponentResults(next: Record<string, ComponentResultEnvelope>, opts?: { readonly merge?: boolean }): void;
  /**
   * Appends a streaming LLM text delta, throttles compilation, auto-closes partial MDX,
   * deduplicates compiled `definitions`, and returns the next monotonically increasing
   * `UIProgramPayload` (or `null` when throttled or waiting for a recoverable boundary).
   */
  push(delta: string): UIProgramPayload | null;
  /**
   * Runs the final complete compile with initial-render validation, exact runtime pruning of
   * `componentResults`, self-contained `definitions`, and automatic fallback Markdown export.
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
 * const ui = createUISession({ programId: messageId, components });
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
  const pruneUnusedComponentResults = options.pruneUnusedComponentResults ?? true;
  const clock = options.now ?? Date.now;

  let buffer = "";
  let generation = 0;
  let lastCompileAt: number | null = null;
  let lastPayload: UIProgramPayload | null = null;
  let lastError: Error | null = null;
  let lastFellBackToMarkdown = false;
  let lastDiagnostics: readonly CompilerDiagnostic[] = [];
  let currentComponentResults: Record<string, ComponentResultEnvelope> | undefined = options.componentResults
    ? { ...options.componentResults }
    : undefined;
  let componentResultsVersion = currentComponentResults ? 1 : 0;
  let lastSentResultKeys: string | null = null;
  let lastSentResultVersion = -1;
  let lastPreview = "";
  let previewVersion = -1;
  let previewOpen = false;
  const sentDefinitions = new Map<string, string>();
  const synthesizedPendingIds = new Set<string>();
  const uiTagRe = buildUiTagRegex(options.components);

  const prepareSource = (): string | null => {
    const text = shouldUnwrapFences ? unwrapMdxFences(buffer, options.components) : buffer.trim();
    if (!text) return null;
    if (onlyWhenRichUI !== false && !hasRichUiSyntax(text, uiTagRe, onlyWhenRichUI)) return null;
    return text;
  };

  const applyPrunedComponentResults = (
    payload: UIProgramPayload,
    accessedIds: readonly string[] | undefined,
    staticRefs?: StaticComponentResultRefs
  ): UIProgramPayload => {
    let resolvedResults: Record<string, ComponentResultEnvelope> | undefined;
    if (!currentComponentResults) {
      resolvedResults = undefined;
    } else if (!pruneUnusedComponentResults || staticRefs?.hasDynamicProps) {
      // Fail-open when pruning is disabled or a data-consuming host component uses dynamic ID props.
      resolvedResults = { ...currentComponentResults };
    } else {
      // Union all statically referenced branch IDs with first-frame dry-run accessed IDs so inactive
      // interactive branches (e.g. `tab === "a" ? <Card id="p1"/> : <Card id="p2"/>`) are never pruned.
      const keepIds = new Set<string>([
        ...(accessedIds ?? []),
        ...(staticRefs?.ids ?? []),
      ]);
      resolvedResults = pruneComponentResultsByAccessedIds(currentComponentResults, [...keepIds]);
    }

    // Close out any synthesized streaming `pending` placeholders that are still absent at finish()
    // so live clients transition cleanly from `pending` -> `unavailable` instead of spinning forever.
    for (const pendingId of synthesizedPendingIds) {
      if (!currentComponentResults || !Object.prototype.hasOwnProperty.call(currentComponentResults, pendingId)) {
        resolvedResults = {
          ...(resolvedResults ?? {}),
          [pendingId]: { status: "failed", code: "unavailable", retryable: false },
        };
      }
    }
    synthesizedPendingIds.clear();

    const next: UIProgramPayload = {
      ...payload,
      ...(resolvedResults ? { componentResults: resolvedResults } : {}),
    };
    if (!resolvedResults && "componentResults" in next) {
      delete (next as { componentResults?: unknown }).componentResults;
    }
    return next;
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
    get componentResults() {
      return currentComponentResults;
    },
    get lastPayload() {
      return lastPayload;
    },
    get lastError() {
      return lastError;
    },
    get lastFellBackToMarkdown() {
      return lastFellBackToMarkdown;
    },
    get lastDiagnostics() {
      return lastDiagnostics;
    },

    setComponentResults(next: Record<string, ComponentResultEnvelope>, opts?: { readonly merge?: boolean }): void {
      const shouldMerge = opts?.merge ?? true;
      currentComponentResults = shouldMerge ? { ...(currentComponentResults ?? {}), ...next } : { ...next };
      componentResultsVersion += 1;
    },

    push(delta: string): UIProgramPayload | null {
      if (delta) {
        buffer += delta;
      }
      const now = clock();
      const hasPendingDataUpdate = componentResultsVersion !== previewVersion;
      if (!hasPendingDataUpdate && lastCompileAt !== null && throttleMs > 0 && now - lastCompileAt < throttleMs) {
        return null;
      }
      const prepared = prepareSource();
      if (!prepared) return null;

      // Strip residual tool markup once and auto-close once (avoid double `closeStreamingMdx` inside `compileMdx`).
      const scrubbed = stripResidualToolMarkup(prepared);
      const closed = closeStreamingMdx(scrubbed.cleaned);
      const preview = closed.closed.trim();
      // Closing a partially salvaged tag is a real readiness transition.
      const completed = previewOpen && !closed.wasAutoClosed;
      if (waitingForContent(preview) || (!completed && preview === lastPreview && previewVersion === componentResultsVersion)) {
        lastError = null;
        return null;
      }
      const nextGen = generation + 1;

      try {
        const compiledOut = compileMdx(closed.closed, {
          programId: options.programId,
          generation: nextGen,
          streaming: false,
          fallbackMarkdown: previewFallback(preview),
          components: options.components,
          stripDisallowedProps,
          validateInitialRender: false,
          autoGenerateFallbackMarkdown: false,
          maxSteps: options.maxSteps,
        });
        const compiled = compiledOut.payload;

        // Deduplicate compiled host component definitions across streaming frames.
        let payload = compiled;
        const hasCompiledDefs = Boolean(compiled.definitions && Object.keys(compiled.definitions).length > 0);
        if (compiled.definitions) {
          const deltaDefs: Record<string, string> = {};
          for (const [name, src] of Object.entries(compiled.definitions)) {
            if (sentDefinitions.get(name) !== src) {
              deltaDefs[name] = src;
              sentDefinitions.set(name, src);
            }
          }
          if (Object.keys(deltaDefs).length === 0) {
            const { definitions: _omitted, ...rest } = compiled;
            payload = rest;
          } else if (Object.keys(deltaDefs).length < Object.keys(compiled.definitions).length) {
            payload = { ...compiled, definitions: deltaDefs };
          }
        }

        // Lazily attach referenced componentResults on stream; synthesize explicit `{ status: "pending" }`
        // ONLY during streaming `push()` for statically required IDs not yet present in `currentComponentResults`.
        const refs = compiledOut.staticComponentResultRefs;
        const hasHostComponent = Boolean(hasCompiledDefs || sentDefinitions.size > 0);
        const hasResultRef = Boolean(
          hasHostComponent || (refs && (refs.ids.length > 0 || refs.hasDynamicProps))
        );
        if (hasResultRef) {
          const baseSlice = currentComponentResults
            ? (!pruneUnusedComponentResults || !refs || refs.hasDynamicProps
                ? { ...currentComponentResults }
                : pruneComponentResultsByAccessedIds(currentComponentResults, refs.ids) ?? {})
            : {};
          if (refs?.requiredIds.length) {
            for (const reqId of refs.requiredIds) {
              if (!Object.prototype.hasOwnProperty.call(baseSlice, reqId)) {
                baseSlice[reqId] = { status: "pending" };
                synthesizedPendingIds.add(reqId);
              }
            }
          }
          if (Object.keys(baseSlice).length > 0) {
            const sliceKey = Object.entries(baseSlice)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => `${k}:${v.status}`)
              .join("\0");
            if (sliceKey !== lastSentResultKeys || componentResultsVersion !== lastSentResultVersion) {
              payload = { ...payload, componentResults: baseSlice };
              lastSentResultKeys = sliceKey;
              lastSentResultVersion = componentResultsVersion;
            }
          }
        }

        lastPreview = preview;
        previewOpen = closed.wasAutoClosed;
        previewVersion = componentResultsVersion;
        lastCompileAt = now;
        if (!completed && payload.code === lastPayload?.code && !payload.definitions && !payload.componentResults) {
          lastError = null;
          return null;
        }
        generation = nextGen;
        lastPayload = payload;
        lastError = null;
        return payload;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        return null;
      }
    },

    finish(fallbackMarkdown?: string): UIProgramPayload | null {
      const prepared = prepareSource();
      if (!prepared) {
        lastFellBackToMarkdown = false;
        return null;
      }

      const nextGen = generation + 1;
      const fallback = fallbackMarkdown ?? previewFallback(prepared);
      const needDryRunForPruning =
        pruneUnusedComponentResults &&
        currentComponentResults !== undefined &&
        Object.keys(currentComponentResults).length > 0;
      try {
        const compiled = compileMdx(prepared, {
          programId: options.programId,
          generation: nextGen,
          streaming: false,
          fallbackMarkdown: fallback,
          componentResults: currentComponentResults,
          components: options.components,
          stripDisallowedProps,
          validateInitialRender,
          failOnRenderAnomaly: validateInitialRender ? failOnRenderAnomaly : false,
          collectAccessedComponentResultIds: needDryRunForPruning,
          autoGenerateFallbackMarkdown,
          maxSteps: options.maxSteps,
        });
        const finalPayload = applyPrunedComponentResults(
          compiled.payload,
          compiled.accessedComponentResultIds,
          compiled.staticComponentResultRefs
        );
        generation = nextGen;
        lastCompileAt = clock();
        lastPayload = finalPayload;
        lastError = null;
        lastFellBackToMarkdown = false;
        lastDiagnostics = compiled.diagnostics ?? [];
        lastSentResultKeys = finalPayload.componentResults
          ? Object.entries(finalPayload.componentResults)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => `${k}:${v.status}`)
              .join("\0")
          : null;
        lastSentResultVersion = componentResultsVersion;
        return finalPayload;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        lastDiagnostics = [];
        if (!fallbackOnError) {
          lastFellBackToMarkdown = false;
          return null;
        }
        const safe = buildMarkdownFallbackPayload(options.programId, nextGen, fallback);
        generation = nextGen;
        lastPayload = safe;
        lastFellBackToMarkdown = true;
        return safe;
      }
    },

    async finishWithRepair(
      repairFn?: CompileRepairFn,
      fallbackMarkdown?: string
    ): Promise<CompileWithRepairOutput | null> {
      const prepared = prepareSource();
      if (!prepared) {
        lastFellBackToMarkdown = false;
        return null;
      }

      const nextGen = generation + 1;
      const fallback = fallbackMarkdown ?? previewFallback(prepared);
      const needDryRunForPruning =
        pruneUnusedComponentResults &&
        currentComponentResults !== undefined &&
        Object.keys(currentComponentResults).length > 0;
      const outcome = await compileWithRepair(
        prepared,
        {
          programId: options.programId,
          generation: nextGen,
          streaming: false,
          fallbackMarkdown: fallback,
          componentResults: currentComponentResults,
          components: options.components,
          stripDisallowedProps,
          validateInitialRender,
          failOnRenderAnomaly: validateInitialRender ? failOnRenderAnomaly : false,
          collectAccessedComponentResultIds: needDryRunForPruning,
          autoGenerateFallbackMarkdown,
          maxSteps: options.maxSteps,
        },
        repairFn
      );
      let finalPayload = outcome.payload;
      if (!outcome.fellBackToMarkdown) {
        finalPayload = applyPrunedComponentResults(
          outcome.payload,
          outcome.accessedComponentResultIds,
          outcome.staticComponentResultRefs
        );
      }
      const finalOutcome: CompileWithRepairOutput =
        finalPayload === outcome.payload ? outcome : { ...outcome, payload: finalPayload };
      generation = nextGen;
      lastCompileAt = clock();
      lastPayload = finalOutcome.payload;
      lastError = null;
      lastFellBackToMarkdown = finalOutcome.fellBackToMarkdown;
      lastDiagnostics = finalOutcome.diagnostics ?? [];
      lastSentResultKeys = finalOutcome.payload.componentResults
        ? Object.entries(finalOutcome.payload.componentResults)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => `${k}:${v.status}`)
            .join("\0")
        : null;
      lastSentResultVersion = componentResultsVersion;
      return finalOutcome;
    },

    reset(): void {
      buffer = "";
      lastPreview = "";
      previewOpen = false;
      previewVersion = -1;
      lastCompileAt = null;
      lastPayload = null;
      lastError = null;
      lastFellBackToMarkdown = false;
      lastDiagnostics = [];
      sentDefinitions.clear();
      synthesizedPendingIds.clear();
      lastSentResultKeys = null;
      lastSentResultVersion = -1;
    },
  };
}
