import { interruptedMarkup } from "./stream-text.js";
import {
  detectRenderAnomalies,
  isComponentResultEnvelope,
  VirtualNodeStore,
  type ComponentResultEnvelope,
  type PatchOp,
  type RenderAnomaly,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";
import { CompilerError, type CompilerDiagnostic } from "./ast-guard.js";
import type { StaticComponentResultRefs } from "./component-resolver.js";

const RESIDUAL_TOOL_PATTERNS: readonly RegExp[] = [
  /<[|｜]DSML[|｜][^>\n]*>[\s\S]*?<\/[|｜]DSML[|｜][^>\n]*>/gi,
  /<[|｜]DSML[|｜][^>\n]*>[\s\S]*$/gi,
  /<tool_call\b[^>]*>[\s\S]*?<\/tool_call>/gi,
  /<tool_call\b[^>]*>[\s\S]*$/gi,
  /<function_calls\b[^>]*>[\s\S]*?<\/function_calls>/gi,
  /<function_calls\b[^>]*>[\s\S]*$/gi,
];

/**
 * Strips residual upstream tool-call XML/DSML markup before MDX parsing and emits
 * structured `RESIDUAL_TOOL_MARKUP` diagnostics whenever markup is scrubbed.
 */
export function stripResidualToolMarkup(source: string): {
  readonly cleaned: string;
  readonly diagnostics: readonly CompilerDiagnostic[];
} {
  let cleaned = source;
  const diagnostics: CompilerDiagnostic[] = [];
  for (const pattern of RESIDUAL_TOOL_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(cleaned)) !== null) {
      const prefix = cleaned.slice(0, match.index);
      const line = prefix.split("\n").length;
      diagnostics.push({
        severity: "warning",
        code: "RESIDUAL_TOOL_MARKUP",
        message: "Stripped leaked upstream tool-call markup before MDX compilation.",
        line,
        column: 0,
      });
    }
    cleaned = cleaned.replace(pattern, "");
  }
  return {
    cleaned: diagnostics.length > 0 ? cleaned.trim() : source,
    diagnostics,
  };
}

const SELF_VISIBLE_PRIMITIVES: ReadonlySet<string> = new Set([
  "image",
  "icon",
  "loading",
  "map",
  "chart",
  "svg",
  "math",
  "table",
  "input",
  "textarea",
  "checkbox",
  "radio-group",
  "segmented-control",
  "select",
  "slider",
  "date-picker",
]);

/**
 * Returns true if the mounted virtual tree contains at least one visible node:
 * non-empty text/markdown/button label, or any self-visible media/visual/data/control primitive
 * (e.g. `<Map>`, `<Image src=...>`, `<Svg>`, `<Chart>`, `<Icon>`, `<Loading>`, `<Slider>`).
 * Pure empty containers (`<Col />`, `<Card />`) and separators (`<Divider />`, `<MessageBreak />`)
 * alone do not count as visible output.
 */
function hasVisibleRenderedOutput(store: VirtualNodeStore): boolean {
  const visited = new Set<number>();
  const walk = (id: number): boolean => {
    if (visited.has(id)) return false;
    visited.add(id);
    const node = store.getNode(id);
    if (!node) return false;
    if (node.kind === "text") {
      return node.text.trim().length > 0;
    }
    if (SELF_VISIBLE_PRIMITIVES.has(node.type)) {
      if (node.type === "math") {
        return typeof node.props.value === "string" && node.props.value.trim().length > 0;
      }
      if (node.type === "icon") {
        return typeof node.props.name === "string" && node.props.name.trim().length > 0;
      }
      if (node.type === "image") {
        return (
          (typeof node.props.src === "string" && node.props.src.trim().length > 0) ||
          (typeof node.props.fallback === "string" && node.props.fallback.trim().length > 0)
        );
      }
      return true;
    }
    if (node.type === "markdown") {
      if (typeof node.props.children === "string" && node.props.children.trim().length > 0) {
        return true;
      }
    }
    if (node.type === "button") {
      if (
        (typeof node.props.label === "string" && node.props.label.trim().length > 0) ||
        node.props.loading === true
      ) {
        return true;
      }
    }
    for (const childId of node.children) {
      if (walk(childId)) return true;
    }
    return false;
  };
  for (const rootId of store.rootIds) {
    if (walk(rootId)) return true;
  }
  return false;
}

/**
 * Evaluates rendered patch ops through `VirtualNodeStore` + `detectRenderAnomalies`,
 * returning `RENDER_ANOMALY` / `EMPTY_RENDER_OUTPUT` diagnostics and optionally failing compilation cleanly.
 */
export function evaluateRenderedTreeQuality(
  ops: readonly PatchOp[],
  options: {
    readonly failOnRenderAnomaly: boolean;
    readonly autoGenerateFallbackMarkdown: boolean;
    readonly extraTagNames?: readonly string[];
  }
): {
  readonly anomalies: readonly RenderAnomaly[];
  readonly diagnostics: readonly CompilerDiagnostic[];
  readonly exportedMarkdown?: string;
} {
  const store = new VirtualNodeStore();
  store.apply(ops, 1);
  if (options.failOnRenderAnomaly) {
    for (const node of store.findElementsByType("markdown")) {
      const source = typeof node.props.children === "string" ? node.props.children : store.collectPlainText(node.id);
      if (interruptedMarkup(source)) {
        throw new CompilerError("RENDER_ANOMALY", "Incomplete generated markup remained in a prose block");
      }
    }
  }
  const anomalies = detectRenderAnomalies(store, {
    extraTagNames: options.extraTagNames,
  });
  const diagnostics: CompilerDiagnostic[] = anomalies.map((a) => ({
    severity: "warning",
    code: "RENDER_ANOMALY",
    message: `Render anomaly (${a.pattern}) in node #${a.nodeId}${a.prop ? ` prop "${a.prop}"` : ""}: ${JSON.stringify(a.value)}`,
  }));

  if (anomalies.length > 0 && options.failOnRenderAnomaly) {
    const summary = anomalies
      .slice(0, 3)
      .map((a) => `${a.pattern} (${JSON.stringify(a.value)})`)
      .join("; ");
    throw new CompilerError(
      "RENDER_ANOMALY",
      `Initial render produced malformed output: ${summary}`
    );
  }

  if (!hasVisibleRenderedOutput(store)) {
    const emptyMsg = "Initial render produced no visible output (0 mounted visible nodes).";
    diagnostics.push({
      severity: "warning",
      code: "EMPTY_RENDER_OUTPUT",
      message: emptyMsg,
    });
    if (options.failOnRenderAnomaly) {
      throw new CompilerError("EMPTY_RENDER_OUTPUT", emptyMsg);
    }
  }

  const exportedMarkdown = options.autoGenerateFallbackMarkdown
    ? store.exportMarkdown().trim()
    : undefined;

  return { anomalies, diagnostics, exportedMarkdown };
}

export interface RepairDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
}

export type CompileRepairFn = (
  diagnostics: readonly RepairDiagnostic[],
  previousMdx: string
) => Promise<string | null | undefined> | string | null | undefined;

export interface CompileWithRepairOutput {
  readonly payload: UIProgramPayload;
  readonly wasAutoClosed: boolean;
  readonly diagnostics?: readonly CompilerDiagnostic[];
  readonly accessedComponentResultIds?: readonly string[];
  readonly staticComponentResultRefs?: StaticComponentResultRefs;
  readonly repaired: boolean;
  readonly fellBackToMarkdown: boolean;
  readonly repairDiagnostics?: readonly RepairDiagnostic[];
}

/**
 * Validates referenced `componentResults` IDs on terminal compilation, returning structured
 * diagnostics (`MISSING_COMPONENT_RESULT`, `PENDING_COMPONENT_RESULT`, `INVALID_COMPONENT_RESULT`)
 * so hosts can apply their own repair, fallback, logging, or async-hydration policies.
 */
export function validateComponentResultRefs(
  referencedIds: Iterable<string>,
  componentResults: Record<string, ComponentResultEnvelope> | undefined
): CompilerDiagnostic[] {
  const diagnostics: CompilerDiagnostic[] = [];
  const seen = new Set<string>();
  const map = componentResults ?? {};

  for (const rawId of referencedIds) {
    const id = rawId.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    if (!Object.prototype.hasOwnProperty.call(map, id)) {
      diagnostics.push({
        severity: "warning",
        code: "MISSING_COMPONENT_RESULT",
        resourceId: id,
        message: `Component result "${id}" is missing at finish(); runtime will render it as unavailable.`,
      });
      continue;
    }

    const env = (map as Record<string, unknown>)[id];
    if (!isComponentResultEnvelope(env)) {
      diagnostics.push({
        severity: "warning",
        code: "INVALID_COMPONENT_RESULT",
        resourceId: id,
        message: `Component result "${id}" has an invalid envelope shape.`,
      });
      continue;
    }

    if (env.status === "pending") {
      diagnostics.push({
        severity: "warning",
        code: "PENDING_COMPONENT_RESULT",
        resourceId: id,
        message: `Component result "${id}" is still explicitly pending at finish().`,
      });
    } else if (env.status === "failed" && env.code === "invalid_result") {
      diagnostics.push({
        severity: "warning",
        code: "INVALID_COMPONENT_RESULT",
        resourceId: id,
        message: `Component result "${id}" failed validation (invalid_result).`,
      });
    }
  }

  return diagnostics;
}

export function buildMarkdownFallbackPayload(
  programId: string,
  generation: number,
  fallbackMarkdown: string
): UIProgramPayload {
  const safeText = fallbackMarkdown?.trim() || "Content could not be rendered.";
  return {
    version: 1,
    programId,
    generation,
    code: `__iui.render(() => __iui.jsx("markdown", null, ${JSON.stringify(safeText)}));\n`,
    fallbackMarkdown: safeText,
  };
}

export function errorToRepairDiagnostics(err: unknown): RepairDiagnostic[] {
  if (err instanceof CompilerError) {
    return [
      {
        code: err.code,
        message: err.message,
        ...(err.line !== undefined ? { line: err.line } : {}),
        ...(err.column !== undefined ? { column: err.column } : {}),
      },
    ];
  }
  return [
    {
      code: "COMPILE_ERROR",
      message: err instanceof Error ? err.message : String(err),
    },
  ];
}
