import {
  type ComponentResultEnvelope,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";
import { compileMdx, compileWithRepair } from "./compile.js";
import type { CompilerDiagnostic } from "./ast-guard.js";
import { closeStreamingMdx } from "./stream-closer.js";
import { previewFallback, waitingForContent } from "./stream-text.js";
import {
  buildUiTagRegex,
  collectUiTagNames,
  computeSafeMarkdownEnd,
  hasRichUiSyntax,
  unwrapMdxFences,
  unwrapMdxFencesDetailed,
  type RichUIDetectionOptions,
  type RichUIDetectionPolicy,
} from "./stream-markdown.js";
import { resolveCompilerCapabilities, type CompilerCapabilities } from "./capabilities.js";
import type { ComponentRegistry, StaticComponentResultRefs } from "./component-resolver.js";
import {
  buildMarkdownFallbackPayload,
  stripResidualToolMarkup,
  type CompileRepairFn,
  type CompileWithRepairOutput,
  type RepairDiagnostic,
} from "./quality-guard.js";

export type { RichUIDetectionOptions, RichUIDetectionPolicy };

/**
 * Discriminated streaming presentation frame returned by `UISession.pushFrame(delta)`.
 * - `{ type: "markdown", delta, text }`: compiler-verified safe Markdown (strict monotonic prefix;
 *   never leaks partial JSX tags, top-level JS statements, UI fences, or tool markup).
 * - `{ type: "ui_program", payload }`: compiled incremental `UIProgramPayload` (one-way latch:
 *   once entered during a turn, streaming never downgrades back to `markdown`).
 * - `null`: keep the current display unchanged.
 */
export type UIStreamFrame =
  | {
      readonly type: "markdown";
      readonly delta: string;
      readonly text: string;
    }
  | {
      readonly type: "ui_program";
      readonly payload: UIProgramPayload;
    };

/**
 * Discriminated terminal presentation result returned by `UISession.finishFrame()`.
 */
export type UIFinalFrame =
  | {
      readonly type: "markdown";
      readonly delta: string;
      readonly text: string;
      readonly fellBack: boolean;
      readonly diagnostics: readonly CompilerDiagnostic[];
    }
  | {
      readonly type: "ui_program";
      readonly payload: UIProgramPayload;
      /** `true` when the finished document contained Rich UI syntax (useful when `onlyWhenRichUI: false`). */
      readonly hasRichUI: boolean;
      readonly fellBack: boolean;
      readonly diagnostics: readonly CompilerDiagnostic[];
    };

export type UIRepairFinalFrame = UIFinalFrame & {
  readonly repaired: boolean;
  readonly repairDiagnostics?: readonly RepairDiagnostic[];
};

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
  /** Optional capability restrictions shared with `generateSystemPromptSchema` (applied strictly to LLM output). */
  readonly capabilities?: CompilerCapabilities;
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
   * Appends a streaming LLM text delta and returns the authoritative next display frame:
   * - `{ type: "markdown", delta, text }` while in safe-Markdown streaming (`onlyWhenRichUI` enabled),
   * - `{ type: "ui_program", payload }` once Rich UI compiles (one-way latch; always used when `onlyWhenRichUI: false`),
   * - `null` when the host should keep the current screen unchanged.
   */
  pushFrame(delta: string): UIStreamFrame | null;
  /**
   * Finalizes the stream and returns the authoritative terminal `UIFinalFrame` (`markdown` or `ui_program`),
   * flushing any held-back safe Markdown tail or closing out compiled `UIProgramPayload` with validation and pruning.
   */
  finishFrame(fallbackMarkdown?: string): UIFinalFrame | null;
  /**
   * Finalizes the stream with up to 1 bounded LLM self-repair round and returns the authoritative `UIRepairFinalFrame`.
   */
  finishFrameWithRepair(
    repairFn?: CompileRepairFn,
    fallbackMarkdown?: string
  ): Promise<UIRepairFinalFrame | null>;
  /**
   * Program-only streaming helper returning `UIProgramPayload | null` directly (equivalent to `pushFrame` filtered to `ui_program`).
   */
  push(delta: string): UIProgramPayload | null;
  /**
   * Program-only finalization returning `UIProgramPayload | null` (validates, prunes `componentResults`, and falls back per `fallbackOnError`).
   */
  finish(fallbackMarkdown?: string): UIProgramPayload | null;
  /**
   * Program-only repair finalization returning `CompileWithRepairOutput | null`.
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
  let latchedToProgram = onlyWhenRichUI === false;
  let emittedMarkdown = "";
  const sentDefinitions = new Map<string, string>();
  const synthesizedPendingIds = new Set<string>();
  const uiTagNames = collectUiTagNames(options.components);
  const uiTagRe = buildUiTagRegex(options.components);

  const resolvedCapabilities = resolveCompilerCapabilities(options.capabilities);
  const effectiveOnlyWhenRichUI: RichUIDetectionPolicy = (() => {
    if (onlyWhenRichUI === false || typeof onlyWhenRichUI === "function") return onlyWhenRichUI;
    const base: RichUIDetectionOptions = onlyWhenRichUI === true ? {} : onlyWhenRichUI;
    const mathAllowed = !resolvedCapabilities.disabledPrimitives.has("math");
    const tableAllowed = !resolvedCapabilities.disabledPrimitives.has("table");
    if (mathAllowed && tableAllowed) return onlyWhenRichUI;
    return {
      ...base,
      math: (base.math ?? true) && mathAllowed,
      tables: (base.tables ?? true) && tableAllowed,
    };
  })();

  const safeMarkdownOpts = {
    uiTagNames,
    uiTagRe,
    holdDisplayMath:
      effectiveOnlyWhenRichUI === true ||
      (typeof effectiveOnlyWhenRichUI === "object" && (effectiveOnlyWhenRichUI.math ?? true)),
    holdPipeTables:
      effectiveOnlyWhenRichUI === true ||
      (typeof effectiveOnlyWhenRichUI === "object" && (effectiveOnlyWhenRichUI.tables ?? true)),
    unwrapFences: shouldUnwrapFences,
  };

  const prepareSource = (): string | null => {
    const text = shouldUnwrapFences ? unwrapMdxFences(buffer, options.components) : buffer.trim();
    if (!text) return null;
    if (effectiveOnlyWhenRichUI !== false && !hasRichUiSyntax(text, uiTagRe, effectiveOnlyWhenRichUI)) return null;
    return text;
  };

  const nextSafeMarkdownFrame = (): UIStreamFrame | null => {
    const trimmedStart = buffer.trimStart();
    if (!trimmedStart) return null;
    const safeEnd = computeSafeMarkdownEnd(trimmedStart, safeMarkdownOpts);
    const candidate = trimmedStart.slice(0, safeEnd);
    if (candidate.length <= emittedMarkdown.length || !candidate.startsWith(emittedMarkdown)) {
      return null;
    }
    const delta = candidate.slice(emittedMarkdown.length);
    emittedMarkdown = candidate;
    return { type: "markdown", delta, text: emittedMarkdown };
  };

  const finalizePlainMarkdownFrame = (): UIFinalFrame | null => {
    const trimmedStart = buffer.trimStart();
    if (!trimmedStart) {
      lastFellBackToMarkdown = false;
      return null;
    }
    const unwrapped = shouldUnwrapFences
      ? unwrapMdxFencesDetailed(trimmedStart, options.components)
      : { text: trimmedStart, unwrappedExplicitUiFence: false };
    const candidateSource = unwrapped.unwrappedExplicitUiFence ? unwrapped.text : trimmedStart;
    const scrubbed = stripResidualToolMarkup(candidateSource);
    let cleaned = scrubbed.diagnostics.length > 0 ? scrubbed.cleaned : candidateSource.trimEnd();
    let fellBack = false;
    // If an explicit UI fence (` ```mdx ` / ` ```jsx ` / ` ```tsx `) was unwrapped without producing
    // valid Rich UI (e.g. stream interrupted mid-declaration like `const [n,set` or broken tag),
    // strip any incomplete JS/JSX tail so raw UI source code is never echoed to the user.
    if (unwrapped.unwrappedExplicitUiFence) {
      const safeProse = previewFallback(cleaned);
      if (safeProse !== cleaned.trim()) {
        cleaned = safeProse;
        fellBack = true;
      }
    }
    const finalText = !fellBack && cleaned.length >= emittedMarkdown.length && cleaned.startsWith(emittedMarkdown)
      ? cleaned
      : cleaned.trim();
    if (!finalText && !fellBack) {
      lastFellBackToMarkdown = false;
      return null;
    }
    const delta = !fellBack && finalText.startsWith(emittedMarkdown)
      ? finalText.slice(emittedMarkdown.length)
      : "";
    emittedMarkdown = finalText;
    lastError = null;
    lastFellBackToMarkdown = fellBack;
    lastDiagnostics = scrubbed.diagnostics;
    return {
      type: "markdown",
      delta,
      text: finalText,
      fellBack,
      diagnostics: lastDiagnostics,
    };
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

  const compileStreamStep = (delta: string, emitSafeMarkdown: boolean): UIStreamFrame | null => {
    if (delta) {
      buffer += delta;
    }
    const prepared = prepareSource();
    if (!prepared) {
      if (emitSafeMarkdown && !latchedToProgram) {
        return nextSafeMarkdownFrame();
      }
      return null;
    }

    const now = clock();
    const hasPendingDataUpdate = componentResultsVersion !== previewVersion;
    if (!hasPendingDataUpdate && lastCompileAt !== null && throttleMs > 0 && now - lastCompileAt < throttleMs) {
      return null;
    }

    // Strip residual tool markup once and auto-close once (avoid double `closeStreamingMdx` inside `compileMdx`).
    const scrubbed = stripResidualToolMarkup(prepared);
    const closed = closeStreamingMdx(scrubbed.cleaned);
    const preview = closed.closed.trim();
    // If onlyWhenRichUI is active and auto-closing stripped an unready Rich UI tail leaving
    // only plain prose before the session has latched, keep streaming safe Markdown without
    // prematurely switching the client to a prose-only UIProgram.
    if (effectiveOnlyWhenRichUI !== false && !latchedToProgram && !hasRichUiSyntax(preview, uiTagRe, effectiveOnlyWhenRichUI)) {
      if (emitSafeMarkdown) return nextSafeMarkdownFrame();
      return null;
    }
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
        capabilities: options.capabilities,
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
      latchedToProgram = true;
      return { type: "ui_program", payload };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      return null;
    }
  };

  const compileFinalPayload = (
    prepared: string,
    fallbackMarkdown?: string
  ):
    | { readonly ok: true; readonly payload: UIProgramPayload; readonly hasRichUI: boolean }
    | { readonly ok: false; readonly fallback: string; readonly nextGen: number } => {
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
        capabilities: options.capabilities,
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
      const hasRichUI = onlyWhenRichUI !== false || hasRichUiSyntax(prepared, uiTagRe, true);
      generation = nextGen;
      lastCompileAt = clock();
      lastPayload = finalPayload;
      lastError = null;
      lastFellBackToMarkdown = false;
      lastDiagnostics = compiled.diagnostics ?? [];
      latchedToProgram = true;
      lastSentResultKeys = finalPayload.componentResults
        ? Object.entries(finalPayload.componentResults)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => `${k}:${v.status}`)
            .join("\0")
        : null;
      lastSentResultVersion = componentResultsVersion;
      return { ok: true, payload: finalPayload, hasRichUI };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      lastDiagnostics = [];
      return { ok: false, fallback, nextGen };
    }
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

    pushFrame(delta: string): UIStreamFrame | null {
      return compileStreamStep(delta, true);
    },

    push(delta: string): UIProgramPayload | null {
      const frame = compileStreamStep(delta, false);
      return frame?.type === "ui_program" ? frame.payload : null;
    },

    finishFrame(fallbackMarkdown?: string): UIFinalFrame | null {
      const prepared = prepareSource();
      if (!prepared) {
        return finalizePlainMarkdownFrame();
      }
      const res = compileFinalPayload(prepared, fallbackMarkdown);
      if (res.ok) {
        return {
          type: "ui_program",
          payload: res.payload,
          hasRichUI: res.hasRichUI,
          fellBack: false,
          diagnostics: lastDiagnostics,
        };
      }
      if (!fallbackOnError) {
        lastFellBackToMarkdown = false;
        return null;
      }
      lastFellBackToMarkdown = true;
      if (onlyWhenRichUI !== false) {
        emittedMarkdown = res.fallback;
        return {
          type: "markdown",
          delta: "",
          text: res.fallback,
          fellBack: true,
          diagnostics: [],
        };
      }
      const safe = buildMarkdownFallbackPayload(options.programId, res.nextGen, res.fallback);
      generation = res.nextGen;
      lastPayload = safe;
      return {
        type: "ui_program",
        payload: safe,
        hasRichUI: false,
        fellBack: true,
        diagnostics: [],
      };
    },

    async finishFrameWithRepair(
      repairFn?: CompileRepairFn,
      fallbackMarkdown?: string
    ): Promise<UIRepairFinalFrame | null> {
      const prepared = prepareSource();
      if (!prepared) {
        const plain = finalizePlainMarkdownFrame();
        return plain ? { ...plain, repaired: false } : null;
      }
      const outcome = await this.finishWithRepair(repairFn, fallbackMarkdown);
      if (!outcome) return null;
      if (outcome.fellBackToMarkdown && onlyWhenRichUI !== false) {
        const finalText = outcome.payload.fallbackMarkdown;
        emittedMarkdown = finalText;
        return {
          type: "markdown",
          delta: "",
          text: finalText,
          fellBack: true,
          diagnostics: lastDiagnostics,
          repaired: outcome.repaired,
          ...(outcome.repairDiagnostics ? { repairDiagnostics: outcome.repairDiagnostics } : {}),
        };
      }
      const hasRichUI = !outcome.fellBackToMarkdown && (onlyWhenRichUI !== false || hasRichUiSyntax(prepared, uiTagRe, true));
      return {
        type: "ui_program",
        payload: outcome.payload,
        hasRichUI,
        fellBack: outcome.fellBackToMarkdown,
        diagnostics: lastDiagnostics,
        repaired: outcome.repaired,
        ...(outcome.repairDiagnostics ? { repairDiagnostics: outcome.repairDiagnostics } : {}),
      };
    },

    finish(fallbackMarkdown?: string): UIProgramPayload | null {
      const prepared = prepareSource();
      if (!prepared) {
        lastFellBackToMarkdown = false;
        return null;
      }
      const res = compileFinalPayload(prepared, fallbackMarkdown);
      if (res.ok) return res.payload;
      if (!fallbackOnError) {
        lastFellBackToMarkdown = false;
        return null;
      }
      const safe = buildMarkdownFallbackPayload(options.programId, res.nextGen, res.fallback);
      generation = res.nextGen;
      lastPayload = safe;
      lastFellBackToMarkdown = true;
      return safe;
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
          capabilities: options.capabilities,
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
      latchedToProgram = !finalOutcome.fellBackToMarkdown || onlyWhenRichUI === false;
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
      latchedToProgram = onlyWhenRichUI === false;
      emittedMarkdown = "";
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
