import { interruptedMarkup } from "./stream-text.js";
import {
  detectRenderAnomalies,
  VirtualNodeStore,
  type PatchOp,
  type RenderAnomaly,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";
import { CompilerError, type CompilerDiagnostic } from "./ast-guard.js";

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

/**
 * Evaluates rendered patch ops through `VirtualNodeStore` + `detectRenderAnomalies`,
 * returning `RENDER_ANOMALY` diagnostics and optionally failing compilation cleanly.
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
  readonly repaired: boolean;
  readonly fellBackToMarkdown: boolean;
  readonly repairDiagnostics?: readonly RepairDiagnostic[];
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
