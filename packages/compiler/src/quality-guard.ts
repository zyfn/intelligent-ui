import { interruptedMarkup } from "./stream-text.js";
import {
  detectRenderAnomalies,
  VirtualNodeStore,
  type PatchOp,
  type RenderAnomaly,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";
import { CompilerError, type AstNode, type CompilerDiagnostic } from "./ast-guard.js";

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

type BindingKind = "signal" | "plain" | "unknown";

const BUILTIN_SIGNALS: ReadonlySet<string> = new Set([
  "theme",
  "breakpoint",
  "locale",
]);

function objectHasValueProp(objExpr: AstNode): boolean {
  for (const prop of (objExpr.properties as AstNode[]) ?? []) {
    if (prop.type === "SpreadElement") return true;
    const key = prop.key as AstNode | undefined;
    if (
      prop.computed === false &&
      ((key?.type === "Identifier" && key.name === "value") ||
        (key?.type === "Literal" && key.value === "value"))
    ) {
      return true;
    }
  }
  return false;
}

function classifyInitializer(init: AstNode | null | undefined, lookup: (name: string) => BindingKind): BindingKind {
  if (!init || typeof init !== "object") return "unknown";
  if (init.type === "CallExpression") {
    const callee = init.callee as AstNode | undefined;
    if (callee?.type === "Identifier" && (callee.name === "signal" || callee.name === "computed" || callee.name === "useState")) {
      return "signal";
    }
    return "unknown";
  }
  if (init.type === "Identifier") {
    return lookup(String(init.name));
  }
  if (
    init.type === "Literal" ||
    init.type === "TemplateLiteral" ||
    init.type === "ArrayExpression" ||
    init.type === "UnaryExpression" ||
    init.type === "BinaryExpression"
  ) {
    return "plain";
  }
  if (init.type === "ObjectExpression") {
    return objectHasValueProp(init) ? "unknown" : "plain";
  }
  return "unknown";
}

function collectPatternIdentifiers(pattern: AstNode | null | undefined, out: string[]): void {
  if (!pattern || typeof pattern !== "object") return;
  if (pattern.type === "Identifier") {
    out.push(String(pattern.name));
  } else if (pattern.type === "ArrayPattern") {
    for (const el of (pattern.elements as (AstNode | null)[]) ?? []) collectPatternIdentifiers(el, out);
  } else if (pattern.type === "ObjectPattern") {
    for (const p of (pattern.properties as AstNode[]) ?? []) {
      collectPatternIdentifiers(p.type === "RestElement" ? (p.argument as AstNode) : (p.value as AstNode), out);
    }
  } else if (pattern.type === "AssignmentPattern") {
    collectPatternIdentifiers(pattern.left as AstNode, out);
  } else if (pattern.type === "RestElement") {
    collectPatternIdentifiers(pattern.argument as AstNode, out);
  }
}

/**
 * Static AST quality check flagging `.value` property reads on local identifiers
 * initialized to plain literals, numbers, strings, arrays, or value-less objects
 * (`NON_SIGNAL_VALUE_ACCESS`), catching the common LLM bug of calling `.value` on non-signals.
 */
export function checkNonSignalValueAccess(program: AstNode): CompilerDiagnostic[] {
  const diagnostics: CompilerDiagnostic[] = [];
  const scopes: Map<string, BindingKind>[] = [new Map()];
  for (const name of BUILTIN_SIGNALS) scopes[0]!.set(name, "signal");

  const lookup = (name: string): BindingKind => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const found = scopes[i]!.get(name);
      if (found) return found;
    }
    return "unknown";
  };

  const define = (name: string, kind: BindingKind): void => {
    scopes[scopes.length - 1]!.set(name, kind);
  };

  const walk = (node: AstNode | null | undefined): void => {
    if (!node || typeof node !== "object") return;

    if (node.type === "VariableDeclaration") {
      for (const d of (node.declarations as AstNode[]) ?? []) {
        const id = d.id as AstNode | undefined;
        const init = d.init as AstNode | null | undefined;
        walk(init);
        if (id?.type === "Identifier") {
          define(String(id.name), classifyInitializer(init, lookup));
        } else {
          const names: string[] = [];
          collectPatternIdentifiers(id, names);
          for (const n of names) define(n, "unknown");
        }
      }
      return;
    }

    if (
      node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression"
    ) {
      if (node.type === "FunctionDeclaration" && (node.id as AstNode | null)?.type === "Identifier") {
        define(String((node.id as AstNode).name), "unknown");
      }
      const fnScope = new Map<string, BindingKind>();
      const paramNames: string[] = [];
      for (const p of (node.params as AstNode[]) ?? []) collectPatternIdentifiers(p, paramNames);
      for (const n of paramNames) fnScope.set(n, "unknown");
      scopes.push(fnScope);
      walk(node.body as AstNode);
      scopes.pop();
      return;
    }

    if (node.type === "BlockStatement") {
      scopes.push(new Map());
      for (const stmt of (node.body as AstNode[]) ?? []) walk(stmt);
      scopes.pop();
      return;
    }

    if (node.type === "MemberExpression") {
      const obj = node.object as AstNode | undefined;
      const prop = node.property as AstNode | undefined;
      if (
        node.computed === false &&
        obj?.type === "Identifier" &&
        prop?.type === "Identifier" &&
        prop.name === "value"
      ) {
        const name = String(obj.name);
        if (lookup(name) === "plain") {
          const start = node.loc?.start;
          diagnostics.push({
            severity: "warning",
            code: "NON_SIGNAL_VALUE_ACCESS",
            message: `Identifier "${name}" is a plain non-signal value; reading "${name}.value" produces undefined.`,
            ...(start ? { line: start.line, column: start.column } : {}),
          });
        }
      }
      walk(obj);
      if (node.computed) walk(prop);
      return;
    }

    for (const [key, val] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
      if (node.type === "Property" && key === "key" && node.computed === false) continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object" && "type" in item) walk(item as AstNode);
        }
      } else if (val && typeof val === "object" && "type" in val) {
        walk(val as AstNode);
      }
    }
  };

  walk(program);
  return diagnostics;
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
