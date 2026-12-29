import { generate } from "astring";
import {
  resolvePrimitiveTag,
  STATE_LIMITS,
  type ComponentResultEnvelope,
  type SandboxStepResult,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import {
  CompilerError,
  parseRestrictedMdx,
  validateAst,
  type AstNode,
  type CompilerDiagnostic,
} from "./ast-guard.js";
import {
  extractCompositePropsMap,
  resolveComposites,
  type CompositeRegistry,
} from "./composite-inliner.js";
import { preprocessRestrictedMdx } from "./mdx-preprocessor.js";
import {
  buildMarkdownFallbackPayload,
  checkNonSignalValueAccess,
  errorToRepairDiagnostics,
  evaluateRenderedTreeQuality,
  stripResidualToolMarkup,
  type CompileRepairFn,
  type CompileWithRepairOutput,
} from "./quality-guard.js";
import {
  astContainsJsx,
  computeRenderScopedStatements,
  extractJsxStatementExpr,
  isJsxStatement,
} from "./render-scope.js";
import { injectStepGuard } from "./step-guard.js";
import { closeStreamingMdx } from "./stream-closer.js";

export interface CompileOptions {
  readonly programId: string;
  readonly generation?: number;
  readonly fallbackMarkdown: string;
  readonly constants?: Record<string, unknown>;
  readonly componentResults?: Record<string, ComponentResultEnvelope>;
  readonly composites?: CompositeRegistry;
  readonly streaming?: boolean;
  readonly stripDisallowedProps?: boolean;
  readonly validateInitialRender?: boolean;
  /**
   * When true (default when `validateInitialRender` is enabled), fails compilation with
   * `RENDER_ANOMALY` if the initial render produces `NaN`, `Infinity`, `[object Object]`,
   * or standalone `undefined`. Set `false` to collect `RENDER_ANOMALY` as warning diagnostics.
   */
  readonly failOnRenderAnomaly?: boolean;
  readonly autoGenerateFallbackMarkdown?: boolean;
  readonly maxSteps?: number;
}

export interface CompileOutput {
  readonly payload: UIProgramPayload;
  readonly wasAutoClosed: boolean;
  readonly diagnostics?: readonly CompilerDiagnostic[];
}

function cleanJsxText(raw: string): string | null {
  if (!raw.includes("\n")) {
    return raw.length > 0 ? raw : null;
  }
  const lines = raw.split(/\r\n|\n|\r/);
  const cleaned: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    if (i > 0) line = line.replace(/^\s+/, "");
    if (i < lines.length - 1) line = line.replace(/\s+$/, "");
    if (line.length > 0) cleaned.push(line);
  }
  if (cleaned.length === 0) return null;
  return cleaned.join(" ");
}

const LAYOUT_CONTAINERS_WITH_MARKDOWN_TEXT: ReadonlySet<string> = new Set([
  "card",
  "col",
  "row",
  "grid",
  "stack-item",
]);

const INLINE_MARKDOWN_SYNTAX_RE = /\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\)|~~[^~\n]+~~/;

function makeMarkdownElementCall(text: string): AstNode {
  return {
    type: "CallExpression",
    callee: {
      type: "MemberExpression",
      object: { type: "Identifier", name: "DIL" },
      property: { type: "Identifier", name: "jsx" },
      computed: false,
      optional: false,
    },
    arguments: [
      { type: "Literal", value: "markdown", raw: '"markdown"' },
      { type: "Literal", value: null, raw: "null" },
      { type: "Literal", value: text, raw: JSON.stringify(text) },
    ],
    optional: false,
  };
}

function transformJsxToDilCalls(node: AstNode, registeredComposites: ReadonlySet<string>): AstNode {
  const convert = (n: AstNode): AstNode => {
    if (!n || typeof n !== "object") return n;

    if (n.type === "JSXElement") {
      const opening = n.openingElement as AstNode;
      const rawTag = String((opening.name as AstNode).name);
      const spec = resolvePrimitiveTag(rawTag);

      let typeExpr: AstNode;
      if (registeredComposites.has(rawTag)) {
        typeExpr = { type: "Identifier", name: rawTag };
      } else {
        const canonical = spec ? spec.tag : rawTag;
        typeExpr = { type: "Literal", value: canonical, raw: JSON.stringify(canonical) };
      }

      const propsProperties: AstNode[] = [];
      for (const attr of (opening.attributes as AstNode[]) ?? []) {
        const propName = String((attr.name as AstNode).name);
        let valueNode: AstNode;
        if (attr.value === null) {
          valueNode = { type: "Literal", value: true, raw: "true" };
        } else {
          const attrVal = attr.value as AstNode;
          const unwrappedMathLit: AstNode | null =
            (rawTag === "Math" || rawTag === "math") && propName === "value"
              ? attrVal.type === "Literal"
                ? attrVal
                : attrVal.type === "JSXExpressionContainer" && (attrVal.expression as AstNode)?.type === "Literal"
                  ? (attrVal.expression as AstNode)
                  : null
              : null;

          if (
            unwrappedMathLit &&
            typeof unwrappedMathLit.value === "string" &&
            typeof unwrappedMathLit.raw === "string" &&
            unwrappedMathLit.raw.length >= 2
          ) {
            // Preserve raw LaTeX backslashes (`\frac`, `\pm`, `\sqrt`, `\left`, `\quad`) in `<Math value="..." />` and `<Math value={'...'} />`
            const rawInner = unwrappedMathLit.raw
              .slice(1, -1)
              .replace(/\\\\/g, "\\")
              .replace(/\\"/g, '"')
              .replace(/\\'/g, "'");
            valueNode = { type: "Literal", value: rawInner, raw: JSON.stringify(rawInner) };
          } else if (attrVal.type === "JSXExpressionContainer") {
            valueNode = convert(attrVal.expression as AstNode);
          } else {
            valueNode = convert(attrVal);
          }
        }
        propsProperties.push({
          type: "Property",
          key: { type: "Literal", value: propName, raw: JSON.stringify(propName) },
          value: valueNode,
          kind: "init",
          method: false,
          shorthand: false,
          computed: false,
        });
      }

      const propsExpr: AstNode =
        propsProperties.length > 0
          ? { type: "ObjectExpression", properties: propsProperties }
          : { type: "Literal", value: null, raw: "null" };

      const childArgs: AstNode[] = [];
      const wrapContainerMarkdownText =
        !registeredComposites.has(rawTag) &&
        spec !== undefined &&
        LAYOUT_CONTAINERS_WITH_MARKDOWN_TEXT.has(spec.tag);
      for (const child of (n.children as AstNode[]) ?? []) {
        if (child.type === "JSXText") {
          const text = cleanJsxText(String(child.value));
          if (text !== null) {
            if (wrapContainerMarkdownText && INLINE_MARKDOWN_SYNTAX_RE.test(text)) {
              childArgs.push(makeMarkdownElementCall(text));
            } else {
              childArgs.push({ type: "Literal", value: text, raw: JSON.stringify(text) });
            }
          }
        } else if (child.type === "JSXExpressionContainer") {
          const expr = child.expression as AstNode;
          if (expr.type !== "JSXEmptyExpression") {
            childArgs.push(convert(expr));
          }
        } else if (child.type === "JSXElement" || child.type === "JSXFragment") {
          childArgs.push(convert(child));
        }
      }

      return {
        type: "CallExpression",
        callee: {
          type: "MemberExpression",
          object: { type: "Identifier", name: "DIL" },
          property: { type: "Identifier", name: "jsx" },
          computed: false,
          optional: false,
        },
        arguments: [typeExpr, propsExpr, ...childArgs],
        optional: false,
      };
    }

    if (n.type === "JSXFragment") {
      const childArgs: AstNode[] = [];
      for (const child of (n.children as AstNode[]) ?? []) {
        if (child.type === "JSXText") {
          const text = cleanJsxText(String(child.value));
          if (text !== null) {
            childArgs.push({ type: "Literal", value: text, raw: JSON.stringify(text) });
          }
        } else if (child.type === "JSXExpressionContainer") {
          const expr = child.expression as AstNode;
          if (expr.type !== "JSXEmptyExpression") {
            childArgs.push(convert(expr));
          }
        } else if (child.type === "JSXElement" || child.type === "JSXFragment") {
          childArgs.push(convert(child));
        }
      }
      return {
        type: "CallExpression",
        callee: {
          type: "MemberExpression",
          object: { type: "Identifier", name: "DIL" },
          property: { type: "Identifier", name: "jsx" },
          computed: false,
          optional: false,
        },
        arguments: [
          {
            type: "MemberExpression",
            object: { type: "Identifier", name: "DIL" },
            property: { type: "Identifier", name: "Fragment" },
            computed: false,
            optional: false,
          },
          { type: "Literal", value: null, raw: "null" },
          ...childArgs,
        ],
        optional: false,
      };
    }

    for (const [key, val] of Object.entries(n)) {
      if (key === "type" || key === "start" || key === "end") continue;
      if (Array.isArray(val)) {
        n[key] = val.map((item) => (item && typeof item === "object" && "type" in item ? convert(item as AstNode) : item));
      } else if (val && typeof val === "object" && "type" in val) {
        n[key] = convert(val as AstNode);
      }
    }
    return n;
  };

  return convert(node);
}

function attachSignalVariableNames(stmt: AstNode): AstNode {
  const decl = stmt.type === "ExportNamedDeclaration" ? (stmt.declaration as AstNode) : stmt;
  if (decl?.type === "VariableDeclaration") {
    for (const d of (decl.declarations as AstNode[]) ?? []) {
      const id = d.id as AstNode;
      const init = d.init as AstNode;
      const callee = init?.type === "CallExpression" ? (init.callee as AstNode) : null;
      if (callee?.type === "Identifier" && (callee.name === "signal" || callee.name === "useState")) {
        const args = (init.arguments as AstNode[]) ?? [];
        if (args.length === 1) {
          let boundName: string | null = null;
          if (id?.type === "Identifier") {
            boundName = String(id.name);
          } else if (id?.type === "ArrayPattern" && callee.name === "useState") {
            const first = ((id.elements as Array<AstNode | null>) ?? [])[0];
            if (first?.type === "Identifier") {
              boundName = String(first.name);
            }
          }
          if (boundName) {
            args.push({ type: "Literal", value: boundName, raw: JSON.stringify(boundName) });
          }
        }
      }
    }
  }
  return decl;
}

const SAFE_STATIC_MEMBER_FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Rewrites every dynamic computed `obj[expr]` property access into `obj[DIL.safeKey(expr)]`
 * so expressions like `f["con" + "structor"]` or `obj[dynamicKey]` can never reach
 * `constructor`, `__proto__`, `prototype`, or Symbol intrinsics at runtime while preserving
 * `this` binding, optional chaining, and assignment targets.
 */
function guardDynamicMemberAccess(ast: AstNode): AstNode {
  const walk = (node: AstNode | null | undefined): void => {
    if (!node || typeof node !== "object") return;

    for (const [key, val] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object" && "type" in item) {
            walk(item as AstNode);
          }
        }
      } else if (val && typeof val === "object" && "type" in val) {
        walk(val as AstNode);
      }
    }

    if (node.type === "MemberExpression" && node.computed === true) {
      const prop = node.property as AstNode | undefined;
      if (!prop) return;
      if (
        prop.type === "Literal" &&
        (typeof prop.value === "number" ||
          (typeof prop.value === "string" && !SAFE_STATIC_MEMBER_FORBIDDEN.has(prop.value)))
      ) {
        return;
      }
      node.property = {
        type: "CallExpression",
        callee: {
          type: "MemberExpression",
          object: { type: "Identifier", name: "DIL" },
          property: { type: "Identifier", name: "safeKey" },
          computed: false,
          optional: false,
        },
        arguments: [prop],
        optional: false,
      };
    }
  };
  walk(ast);
  return ast;
}

interface CachedNodeVmRuntime {
  readonly vm: {
    createContext: (sandbox: object, opts?: Record<string, unknown>) => object;
    runInContext: (code: string, ctx: object, opts?: { timeout?: number; filename?: string }) => unknown;
    Script: new (code: string, opts?: { filename?: string }) => {
      runInContext: (ctx: object, opts?: { timeout?: number }) => unknown;
    };
  };
  readonly script: { runInContext: (ctx: object, opts?: { timeout?: number }) => unknown };
}

let cachedNodeVmRuntime: CachedNodeVmRuntime | null | undefined;

function getIsolatedNodeVmRuntime(): CachedNodeVmRuntime | null {
  if (cachedNodeVmRuntime !== undefined) return cachedNodeVmRuntime;
  try {
    const proc = (
      globalThis as {
        process?: { getBuiltinModule?: (id: string) => unknown };
      }
    ).process;
    if (!proc || typeof proc.getBuiltinModule !== "function") {
      cachedNodeVmRuntime = null;
      return null;
    }
    const vmMod = proc.getBuiltinModule("node:vm") as CachedNodeVmRuntime["vm"] | undefined;
    const fsMod = proc.getBuiltinModule("node:fs") as { readFileSync: (p: string, enc: string) => string } | undefined;
    const modUtil = proc.getBuiltinModule("node:module") as
      | { createRequire: (url: string) => { resolve: (id: string) => string } }
      | undefined;
    if (!vmMod || !fsMod || !modUtil) {
      cachedNodeVmRuntime = null;
      return null;
    }
    const req = modUtil.createRequire(import.meta.url);
    const bundlePath = req.resolve("@intelligent-ui/sandbox-runtime/bundle");
    const bundleSrc = fsMod.readFileSync(bundlePath, "utf8");
    const script = new vmMod.Script(bundleSrc, { filename: "sandbox-runtime.js" });
    cachedNodeVmRuntime = { vm: vmMod, script };
    return cachedNodeVmRuntime;
  } catch {
    cachedNodeVmRuntime = null;
    return null;
  }
}

const DRY_RUN_TIMEOUT_MS = 1000;

function runIsolatedDryRun(
  generatedCode: string,
  options: CompileOptions,
  maxSteps: number
): SandboxStepResult {
  const nodeVm = getIsolatedNodeVmRuntime();
  if (nodeVm) {
    // Disposable V8 vm context with zero host objects, V8 codeGeneration disabled (strings: false, wasm: false),
    // full realm hardening inside the VM, and a hard wall-clock interrupt timeout.
    const vmCtx = nodeVm.vm.createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false },
    });
    try {
      nodeVm.script.runInContext(vmCtx, { timeout: DRY_RUN_TIMEOUT_MS });
      nodeVm.vm.runInContext(
        `__IUI_SANDBOX__.registerPrecompiled(function(DIL, __budget, globalThis, window, self, Function) {"use strict";\n${generatedCode}\n});`,
        vmCtx,
        { timeout: DRY_RUN_TIMEOUT_MS, filename: "dry-run-program.js" }
      );
      const reqJson = JSON.stringify({
        method: "mount",
        contextId: "compile-dry-run",
        code: "__precompiled__",
        constants: options.constants ?? {},
        componentResults: options.componentResults ?? {},
      });
      const rawOut = nodeVm.vm.runInContext(
        `__IUI_SANDBOX__.handleMessage(${JSON.stringify(reqJson)})`,
        vmCtx,
        { timeout: DRY_RUN_TIMEOUT_MS, filename: "dry-run-mount.js" }
      );
      if (typeof rawOut !== "string") {
        return {
          ops: [],
          error: { code: "SANDBOX_RUNTIME_ERROR", message: "Isolated dry-run returned non-string response" },
        };
      }
      return JSON.parse(rawOut) as SandboxStepResult;
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(e?.message ?? "")) {
        throw new CompilerError(
          "SANDBOX_TIMEOUT",
          `Initial render dry-run timed out after ${DRY_RUN_TIMEOUT_MS}ms`
        );
      }
      throw new CompilerError(e?.code ?? "SANDBOX_RUNTIME_ERROR", e?.message ?? String(err));
    }
  }

  // Fallback for non-Node environments (e.g. Apple JavaScriptCore compiler-bundle.js, which already runs inside an isolated JSVirtualMachine).
  const evaluator = createSandboxHost({ maxContexts: 1, maxSteps });
  const dryRun = evaluator.mount(
    "compile-dry-run",
    generatedCode,
    options.constants,
    options.componentResults
  );
  evaluator.unmount("compile-dry-run");
  return dryRun;
}

function findImplicitRootExpression(bodyStmts: AstNode[]): { expr: AstNode; consumeIdx: number } | null {
  for (let i = bodyStmts.length - 1; i >= 0; i--) {
    const stmt = bodyStmts[i]!;
    if (stmt.type === "ExpressionStatement" && astContainsJsx(stmt.expression as AstNode)) {
      return { expr: stmt.expression as AstNode, consumeIdx: i };
    }
    if (
      stmt.type === "FunctionDeclaration" &&
      ((stmt.params as AstNode[]) ?? []).length === 0 &&
      (stmt.id as AstNode | null)?.type === "Identifier" &&
      astContainsJsx(stmt.body as AstNode)
    ) {
      const name = String((stmt.id as AstNode).name);
      return {
        expr: {
          type: "CallExpression",
          callee: { type: "Identifier", name },
          arguments: [],
          optional: false,
        },
        consumeIdx: -1,
      };
    }
    if (stmt.type === "VariableDeclaration") {
      const decls = (stmt.declarations as AstNode[]) ?? [];
      for (let j = decls.length - 1; j >= 0; j--) {
        const d = decls[j]!;
        const id = d.id as AstNode | null;
        const init = d.init as AstNode | null;
        if (
          id?.type === "Identifier" &&
          init &&
          (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression") &&
          ((init.params as AstNode[]) ?? []).length === 0 &&
          astContainsJsx(init.body as AstNode)
        ) {
          return {
            expr: {
              type: "CallExpression",
              callee: { type: "Identifier", name: String(id.name) },
              arguments: [],
              optional: false,
            },
            consumeIdx: -1,
          };
        }
        if (id?.type === "Identifier" && init && astContainsJsx(init)) {
          return {
            expr: { type: "Identifier", name: String(id.name) },
            consumeIdx: -1,
          };
        }
      }
    }
  }
  return null;
}

export function compileMdx(source: string, options: CompileOptions): CompileOutput {
  const maxSteps = options.maxSteps ?? STATE_LIMITS.maxExecutionSteps;
  const registeredComposites = new Set(Object.keys(options.composites ?? {}));
  const collectedDiagnostics: CompilerDiagnostic[] = [];

  let effectiveSource = source;
  const scrubbed = stripResidualToolMarkup(effectiveSource);
  effectiveSource = scrubbed.cleaned;
  collectedDiagnostics.push(...scrubbed.diagnostics);

  let wasAutoClosed = false;
  if (options.streaming) {
    const closed = closeStreamingMdx(effectiveSource);
    effectiveSource = closed.closed;
    wasAutoClosed = closed.wasAutoClosed;
  }

  const preprocessed = preprocessRestrictedMdx(effectiveSource);
  effectiveSource = preprocessed.code;

  const ast = parseRestrictedMdx(effectiveSource);
  const guardReport = validateAst(ast, {
    registeredComposites,
    compositeProps: extractCompositePropsMap(options.composites),
    stripDisallowedProps: options.stripDisallowedProps ?? false,
  });
  if (guardReport.diagnostics?.length) {
    collectedDiagnostics.push(...guardReport.diagnostics);
  }
  collectedDiagnostics.push(...checkNonSignalValueAccess(ast));

  const compositeResult = resolveComposites(
    guardReport.usedComposites,
    options.composites
  );

  const requiredPrimitives = [
    ...new Set([...guardReport.requiredPrimitives, ...compositeResult.requiredPrimitives]),
  ].sort();

  const rawBodyStmts = [...((ast.body as AstNode[]) ?? [])];
  // Normalize `export const ...` / `export default ...` before partitioning
  const bodyStmts: AstNode[] = [];
  let defaultExportRoot: AstNode | null = null;
  for (const rawStmt of rawBodyStmts) {
    if (rawStmt.type === "ExportDefaultDeclaration") {
      const decl = rawStmt.declaration as AstNode;
      if (decl.type === "JSXElement" || decl.type === "JSXFragment") {
        defaultExportRoot = decl;
      } else if (decl.type === "FunctionDeclaration") {
        if ((decl.id as AstNode | null)?.type === "Identifier") {
          bodyStmts.push(decl);
          defaultExportRoot = {
            type: "CallExpression",
            callee: { type: "Identifier", name: String((decl.id as AstNode).name) },
            arguments: [],
            optional: false,
          };
        } else {
          defaultExportRoot = {
            type: "CallExpression",
            callee: { ...decl, type: "FunctionExpression" },
            arguments: [],
            optional: false,
          };
        }
      } else if (decl.type === "ArrowFunctionExpression" || decl.type === "FunctionExpression") {
        defaultExportRoot = {
          type: "CallExpression",
          callee: decl,
          arguments: [],
          optional: false,
        };
      } else {
        defaultExportRoot = decl;
      }
    } else {
      bodyStmts.push(attachSignalVariableNames(rawStmt));
    }
  }

  const rootJsxIdx = bodyStmts.findIndex(isJsxStatement);
  let implicitRoot: { expr: AstNode; consumeIdx: number } | null = null;
  if (defaultExportRoot === null && rootJsxIdx === -1) {
    implicitRoot = findImplicitRootExpression(bodyStmts);
    if (!implicitRoot) {
      throw new CompilerError("MISSING_JSX_ROOT", "MDX source must contain a top-level JSX root element");
    }
  }

  // Split statements into:
  // 1) Module-level persistent state (signal/computed declarations & pure constants/helpers whose
  //    transitive closure does NOT depend on render-local reactive bindings)
  // 2) Reactive render statements — executed in exact authored lexical order inside `DIL.render`!
  const moduleStmts: AstNode[] = [];
  const renderStmts: AstNode[] = [];
  const jsxRoots: AstNode[] = [];
  const renderScopedSet = computeRenderScopedStatements(
    bodyStmts,
    implicitRoot ? implicitRoot.consumeIdx : -1
  );

  for (let i = 0; i < bodyStmts.length; i++) {
    if (implicitRoot && i === implicitRoot.consumeIdx) {
      jsxRoots.push(implicitRoot.expr);
      continue;
    }
    const stmt = bodyStmts[i]!;
    if (isJsxStatement(stmt)) {
      jsxRoots.push(extractJsxStatementExpr(stmt));
    } else if (!renderScopedSet.has(stmt)) {
      moduleStmts.push(stmt);
    } else {
      renderStmts.push(stmt);
    }
  }
  if (defaultExportRoot !== null) {
    jsxRoots.push(defaultExportRoot);
  } else if (implicitRoot && implicitRoot.consumeIdx === -1) {
    jsxRoots.push(implicitRoot.expr);
  }

  const rewrittenModuleStmts = moduleStmts.map(attachSignalVariableNames);

  const combinedRootJsx: AstNode =
    jsxRoots.length === 1
      ? jsxRoots[0]!
      : {
          type: "JSXFragment",
          openingFragment: { type: "JSXOpeningFragment" },
          closingFragment: { type: "JSXClosingFragment" },
          children: jsxRoots,
        };

  const compositeAstStmts: AstNode[] = [];
  for (const inlined of compositeResult.inlinedDeclarations) {
    const compAst = parseRestrictedMdx(`const ${inlined.name} = ${inlined.source};`);
    compositeAstStmts.push(...((compAst.body as AstNode[]) ?? []));
  }

  const finalProgramAst: AstNode = {
    type: "Program",
    sourceType: "script",
    body: [
      ...compositeAstStmts,
      ...rewrittenModuleStmts,
      {
        type: "ExpressionStatement",
        expression: {
          type: "CallExpression",
          callee: {
            type: "MemberExpression",
            object: { type: "Identifier", name: "DIL" },
            property: { type: "Identifier", name: "render" },
            computed: false,
            optional: false,
          },
          arguments: [
            {
              type: "ArrowFunctionExpression",
              params: [],
              async: false,
              expression: false,
              body: {
                type: "BlockStatement",
                body: [
                  ...renderStmts,
                  {
                    type: "ReturnStatement",
                    argument: combinedRootJsx,
                  },
                ],
              },
            },
          ],
          optional: false,
        },
      },
    ],
  };

  transformJsxToDilCalls(finalProgramAst, registeredComposites);
  guardDynamicMemberAccess(finalProgramAst);
  injectStepGuard(finalProgramAst, maxSteps);

  const preamble =
    "const { signal, computed, batch, effect, useState, useComponentResult, useAction, theme, breakpoint, locale, constants } = DIL;\n";
  const generatedCode = preamble + generate(finalProgramAst as never);

  const failOnAnomaly = options.failOnRenderAnomaly ?? Boolean(options.validateInitialRender);
  const shouldDryRun =
    !options.streaming &&
    (Boolean(options.validateInitialRender) || Boolean(options.autoGenerateFallbackMarkdown));

  let resolvedFallback = options.fallbackMarkdown;
  if (shouldDryRun) {
    const dryRun = runIsolatedDryRun(generatedCode, options, maxSteps);
    if (dryRun.error) {
      throw new CompilerError(dryRun.error.code, dryRun.error.message);
    }
    if (dryRun.nodeErrors && dryRun.nodeErrors.length > 0) {
      const firstErr = dryRun.nodeErrors[0]!;
      throw new CompilerError(
        "SANDBOX_RUNTIME_ERROR",
        `${firstErr.component}: ${firstErr.message}`
      );
    }
    const quality = evaluateRenderedTreeQuality(dryRun.ops, {
      failOnRenderAnomaly: Boolean(options.validateInitialRender && !options.streaming && failOnAnomaly),
      autoGenerateFallbackMarkdown: Boolean(options.autoGenerateFallbackMarkdown),
      extraTagNames: [...registeredComposites],
    });
    collectedDiagnostics.push(...quality.diagnostics);
    if (quality.exportedMarkdown) resolvedFallback = quality.exportedMarkdown;
  }

  return {
    wasAutoClosed,
    ...(collectedDiagnostics.length > 0 ? { diagnostics: collectedDiagnostics } : {}),
    payload: {
      version: 1,
      programId: options.programId,
      generation: options.generation ?? 1,
      code: generatedCode,
      ...(options.constants ? { constants: options.constants } : {}),
      ...(options.componentResults ? { componentResults: options.componentResults } : {}),
      ...(requiredPrimitives.length > 0 ? { requiredPrimitives } : {}),
      fallbackMarkdown: resolvedFallback,
    },
  };
}

/**
 * Compiles Restricted MDX with 1 bounded self-repair round on syntax, guard, or render-anomaly
 * failure, falling back cleanly to a guaranteed-valid Markdown payload if repair fails.
 */
export async function compileWithRepair(
  mdx: string,
  options: CompileOptions,
  repairFn?: CompileRepairFn
): Promise<CompileWithRepairOutput> {
  try {
    const first = compileMdx(mdx, options);
    return { ...first, repaired: false, fellBackToMarkdown: false };
  } catch (initialError) {
    const repairDiagnostics = errorToRepairDiagnostics(initialError);
    if (repairFn) {
      try {
        const candidate = await repairFn(repairDiagnostics, mdx);
        if (typeof candidate === "string" && candidate.trim().length > 0) {
          const second = compileMdx(candidate, options);
          return {
            ...second,
            repaired: true,
            fellBackToMarkdown: false,
            repairDiagnostics,
          };
        }
      } catch (repairErr) {
        repairDiagnostics.push(...errorToRepairDiagnostics(repairErr));
      }
    }
    return {
      payload: buildMarkdownFallbackPayload(
        options.programId,
        options.generation ?? 1,
        options.fallbackMarkdown
      ),
      wasAutoClosed: false,
      repaired: false,
      fellBackToMarkdown: true,
      repairDiagnostics,
    };
  }
}
