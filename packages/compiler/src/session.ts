import {
  PRIMITIVES,
  stripToolEnvelopeForModel,
  type AsyncDataEnvelope,
  type ToolModelView,
  type ToolUIEnvelope,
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
  readonly asyncData?: Record<string, AsyncDataEnvelope>;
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
   * `constants` before emitting the final persisted `UIProgramPayload` (e.g. `pruneConstantsByReferencedIds`).
   */
  readonly pruneConstants?: (constants: Record<string, unknown>, source: string) => Record<string, unknown>;
  /** Injectable clock for deterministic tests (defaults to `Date.now`). */
  readonly now?: () => number;
}

export interface BoundToolResult {
  readonly key: string;
  /** Model-safe view containing ONLY `content` and `structuredContent` (`_meta` is 100% stripped). */
  readonly forModel: ToolModelView;
}

/**
 * Default persistence pruner for `constants.__byId`: keeps only entity records whose ID appears
 * in the final compiled MDX source, avoiding persisting dozens of unrendered search candidates.
 */
export function pruneConstantsByReferencedIds(
  constants: Record<string, unknown>,
  mdxSource: string
): Record<string, unknown> {
  const rawById = constants.__byId;
  if (!rawById || typeof rawById !== "object" || Array.isArray(rawById)) {
    return constants;
  }
  const byId = rawById as Record<string, unknown>;
  const keptById: Record<string, unknown> = {};
  for (const [id, value] of Object.entries(byId)) {
    if (id && mdxSource.includes(id)) {
      keptById[id] = value;
    }
  }
  const pruned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(constants)) {
    if (k === "__byId") {
      if (Object.keys(keptById).length > 0) pruned.__byId = keptById;
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      const obj = v as Record<string, unknown>;
      const nestedMeta = obj._meta;
      if (nestedMeta && typeof nestedMeta === "object" && !Array.isArray(nestedMeta)) {
        const metaObj = nestedMeta as Record<string, unknown>;
        if (metaObj.byId && typeof metaObj.byId === "object" && !Array.isArray(metaObj.byId)) {
          const keptNested: Record<string, unknown> = {};
          for (const [id, val] of Object.entries(metaObj.byId as Record<string, unknown>)) {
            if (id && mdxSource.includes(id)) keptNested[id] = val;
          }
          pruned[k] = { ...obj, _meta: { ...metaObj, byId: keptNested } };
          continue;
        }
      }
      pruned[k] = v;
    } else {
      pruned[k] = v;
    }
  }
  return pruned;
}

export interface UISession {
  readonly programId: string;
  readonly generation: number;
  readonly source: string;
  readonly constants: Record<string, unknown> | undefined;
  readonly asyncData: Record<string, AsyncDataEnvelope> | undefined;
  readonly lastPayload: UIProgramPayload | null;
  readonly lastError: Error | null;
  /**
   * Updates session `constants` out-of-band without resetting streaming state.
   * The next emitted streaming frame includes the updated `constants`; subsequent unchanged
   * streaming frames omit `constants` so clients reuse their mounted snapshot.
   */
  setConstants(next: Record<string, unknown>, opts?: { readonly merge?: boolean }): void;
  /**
   * Updates session `asyncData` out-of-band (default shallow merge).
   */
  setAsyncData(next: Record<string, AsyncDataEnvelope>, opts?: { readonly merge?: boolean }): void;
  /**
   * Binds a three-channel `ToolUIEnvelope` (`content` + `structuredContent` + `_meta`):
   * - Returns `forModel` with `_meta` completely stripped (never enters LLM context).
   * - Injects `structuredContent` + `_meta` out-of-band into `constants` and `asyncData[key]`.
   */
  bindToolResult(key: string, envelope: ToolUIEnvelope): BoundToolResult;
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
  let currentAsyncData: Record<string, AsyncDataEnvelope> | undefined = options.asyncData
    ? { ...options.asyncData }
    : undefined;
  let constantsDirty = currentConstants !== undefined && Object.keys(currentConstants).length > 0;
  let asyncDataDirty = currentAsyncData !== undefined && Object.keys(currentAsyncData).length > 0;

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
    get asyncData() {
      return currentAsyncData;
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

    setAsyncData(next: Record<string, AsyncDataEnvelope>, opts?: { readonly merge?: boolean }): void {
      const shouldMerge = opts?.merge ?? true;
      currentAsyncData = shouldMerge ? { ...(currentAsyncData ?? {}), ...next } : { ...next };
      asyncDataDirty = true;
    },

    bindToolResult(key: string, envelope: ToolUIEnvelope): BoundToolResult {
      const forModel = stripToolEnvelopeForModel(envelope);
      const state = envelope.structuredContent ? { ...envelope.structuredContent } : {};
      const meta = envelope._meta ? { ...envelope._meta } : undefined;

      currentAsyncData = {
        ...(currentAsyncData ?? {}),
        [key]: {
          status: "resolved",
          state,
          ...(meta ? { meta } : {}),
        },
      };
      asyncDataDirty = true;

      const existingById =
        currentConstants?.__byId && typeof currentConstants.__byId === "object" && !Array.isArray(currentConstants.__byId)
          ? (currentConstants.__byId as Record<string, unknown>)
          : undefined;
      const incomingById =
        meta?.byId && typeof meta.byId === "object" && !Array.isArray(meta.byId)
          ? (meta.byId as Record<string, unknown>)
          : undefined;

      currentConstants = {
        ...(currentConstants ?? {}),
        [key]: {
          ...state,
          ...(meta ? { _meta: meta } : {}),
        },
        ...(incomingById ? { __byId: { ...(existingById ?? {}), ...incomingById } } : {}),
      };
      constantsDirty = true;

      return { key, forModel };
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
      try {
        const { payload } = compileMdx(prepared, {
          programId: options.programId,
          generation: nextGen,
          streaming: true,
          fallbackMarkdown: prepared,
          constants: constantsDirty ? currentConstants : undefined,
          asyncData: asyncDataDirty ? currentAsyncData : undefined,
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
        asyncDataDirty = false;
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
      try {
        const { payload } = compileMdx(prepared, {
          programId: options.programId,
          generation: nextGen,
          streaming: false,
          fallbackMarkdown: fallback,
          constants: finalConstants,
          asyncData: currentAsyncData,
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
        asyncDataDirty = false;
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
      const finalConstants = resolveFinalConstants(prepared);
      const outcome = await compileWithRepair(
        prepared,
        {
          programId: options.programId,
          generation: nextGen,
          streaming: false,
          fallbackMarkdown: fallback,
          constants: finalConstants,
          asyncData: currentAsyncData,
          composites: options.composites,
          stripDisallowedProps,
          validateInitialRender,
          failOnRenderAnomaly,
          autoGenerateFallbackMarkdown,
          maxSteps: options.maxSteps,
        },
        repairFn
      );
      generation = nextGen;
      lastCompileAt = clock();
      lastPayload = outcome.payload;
      lastError = null;
      constantsDirty = false;
      asyncDataDirty = false;
      return outcome;
    },

    reset(): void {
      buffer = "";
      lastCompileAt = null;
      lastPayload = null;
      lastError = null;
    },
  };
}
