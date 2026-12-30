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
  extractComponentPropsMap,
  extractStaticComponentResultRefs,
  getPublicComponentNames,
  resolveComponents,
  type ComponentRegistry,
  type ResolvedComponentDeclaration,
  type StaticComponentResultRefs,
} from "./component-resolver.js";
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
  computeRenderScopedStatements,
  extractJsxStatementExpr,
  findImplicitRootExpression,
  isJsxStatement,
} from "./render-scope.js";
import { injectStepGuard } from "./step-guard.js";
import { closeStreamingMdx } from "./stream-closer.js";

export interface CompileOptions {
  readonly programId: string;
  readonly generation?: number;
  readonly fallbackMarkdown: string;
  readonly componentResults?: Record<string, ComponentResultEnvelope>;
  readonly components?: ComponentRegistry;
  readonly streaming?: boolean;
  readonly stripDisallowedProps?: boolean;
  readonly validateInitialRender?: boolean;
  /** Fail on NaN/Infinity/[object Object]/undefined anomalies; set false to emit warnings. */
  readonly failOnRenderAnomaly?: boolean;
  readonly autoGenerateFallbackMarkdown?: boolean;
  readonly maxSteps?: number;
}

export interface CompileOutput {
  readonly payload: UIProgramPayload;
  readonly wasAutoClosed: boolean;
  readonly diagnostics?: readonly CompilerDiagnostic[];
  /** Exact resource IDs read via `useComponentResult(id)` during initial dry-run render. */
  readonly accessedComponentResultIds?: readonly string[];
  /** Static AST prop references on host components (used for lazy streaming delivery). */
  readonly staticComponentResultRefs?: StaticComponentResultRefs;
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
      object: { type: "Identifier", name: "__iui" },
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

function transformJsxToRuntimeCalls(node: AstNode, registeredComponents: ReadonlySet<string>): AstNode {
  const convert = (n: AstNode): AstNode => {
    if (!n || typeof n !== "object") return n;

    if (n.type === "JSXElement") {
      const opening = n.openingElement as AstNode;
      const rawTag = String((opening.name as AstNode).name);
      const spec = resolvePrimitiveTag(rawTag);

      let typeExpr: AstNode;
      if (registeredComponents.has(rawTag)) {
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
        !registeredComponents.has(rawTag) &&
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
          object: { type: "Identifier", name: "__iui" },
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
          object: { type: "Identifier", name: "__iui" },
          property: { type: "Identifier", name: "jsx" },
          computed: false,
          optional: false,
        },
        arguments: [
          {
            type: "MemberExpression",
            object: { type: "Identifier", name: "__iui" },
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

/** Rewrites computed `obj[expr]` to `obj[__iui.safeKey(expr)]` to block prototype/symbol escapes. */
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
          object: { type: "Identifier", name: "__iui" },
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
  definitions: Record<string, string> | undefined,
  options: CompileOptions,
  maxSteps: number
): SandboxStepResult {
  const nodeVm = getIsolatedNodeVmRuntime();
  if (nodeVm) {
    const vmCtx = nodeVm.vm.createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false },
    });
    try {
      nodeVm.script.runInContext(vmCtx, { timeout: DRY_RUN_TIMEOUT_MS });
      const defEntries = Object.entries(definitions ?? {});
      const precompiledDefsExpr =
        defEntries.length > 0
          ? `{${defEntries
              .map(
                ([name, src]) =>
                  `${JSON.stringify(name)}: function(__iui, __budget, globalThis, window, self, Function) {"use strict";\n${src}\n}`
              )
              .join(",\n")}}`
          : "undefined";
      nodeVm.vm.runInContext(
        `__IUI_SANDBOX__.registerPrecompiled(function(__iui, __budget, globalThis, window, self, Function) {"use strict";\n${generatedCode}\n}, ${precompiledDefsExpr});`,
        vmCtx,
        { timeout: DRY_RUN_TIMEOUT_MS, filename: "dry-run-program.js" }
      );
      const reqJson = JSON.stringify({
        method: "mount",
        contextId: "compile-dry-run",
        code: "__precompiled__",
        ...(definitions && Object.keys(definitions).length > 0 ? { definitions } : {}),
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

  // Non-Node fallback (e.g. Apple JavaScriptCore compiler-bundle.js inside an isolated JSVirtualMachine).
  const evaluator = createSandboxHost({ maxContexts: 1, maxSteps });
  const dryRun = evaluator.mount(
    "compile-dry-run",
    generatedCode,
    definitions,
    options.componentResults
  );
  evaluator.unmount("compile-dry-run");
  return dryRun;
}

const RUNTIME_PREAMBLE =
  "const { signal, computed, batch, effect, useState, useComponentResult, useAction, theme, breakpoint, locale } = __iui;\n";

function compileComponentDefinition(
  decl: ResolvedComponentDeclaration,
  allComponentNames: ReadonlySet<string>,
  maxSteps: number
): string {
  const compAst = parseRestrictedMdx(`const __def = ${decl.source};`);
  const varDecl = (compAst.body as AstNode[])?.[0];
  const initExpr = ((varDecl?.declarations as AstNode[])?.[0]?.init as AstNode | undefined);
  if (!initExpr) {
    throw new CompilerError("INVALID_COMPONENT_DEFINITION", `Component "${decl.name}" must be a function expression`);
  }
  const wrapperAst: AstNode = {
    type: "Program",
    sourceType: "script",
    body: [{ type: "ReturnStatement", argument: initExpr }],
  };
  transformJsxToRuntimeCalls(wrapperAst, allComponentNames);
  guardDynamicMemberAccess(wrapperAst);
  injectStepGuard(wrapperAst, maxSteps);

  const depsLine =
    decl.dependencies.length > 0
      ? `const { ${decl.dependencies.join(", ")} } = __iui.components;\n`
      : "";
  return RUNTIME_PREAMBLE + depsLine + generate(wrapperAst as never);
}

export function compileMdx(source: string, options: CompileOptions): CompileOutput {
  const maxSteps = options.maxSteps ?? STATE_LIMITS.maxExecutionSteps;
  const publicComponents = getPublicComponentNames(options.components);
  const allComponents = new Set(Object.keys(options.components ?? {}));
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
    registeredComponents: publicComponents,
    componentProps: extractComponentPropsMap(options.components),
    stripDisallowedProps: options.stripDisallowedProps ?? false,
  });
  if (guardReport.diagnostics?.length) {
    collectedDiagnostics.push(...guardReport.diagnostics);
  }
  collectedDiagnostics.push(...checkNonSignalValueAccess(ast));

  const componentResult = resolveComponents(
    guardReport.usedComponents,
    options.components
  );
  const rawStaticRefs = extractStaticComponentResultRefs(ast, publicComponents);
  const staticComponentResultRefs =
    guardReport.usedComponents.length > 0 ||
    rawStaticRefs.ids.length > 0 ||
    rawStaticRefs.hasDynamicProps
      ? rawStaticRefs
      : undefined;

  const requiredPrimitives = [
    ...new Set([...guardReport.requiredPrimitives, ...componentResult.requiredPrimitives]),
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

  // Split top-level module bindings from render-scoped statements evaluated inside `__iui.render`.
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

  const definitions: Record<string, string> = {};
  for (const decl of componentResult.declarations) {
    definitions[decl.name] = compileComponentDefinition(decl, allComponents, maxSteps);
  }
  const hasDefinitions = Object.keys(definitions).length > 0;

  const finalProgramAst: AstNode = {
    type: "Program",
    sourceType: "script",
    body: [
      ...rewrittenModuleStmts,
      {
        type: "ExpressionStatement",
        expression: {
          type: "CallExpression",
          callee: {
            type: "MemberExpression",
            object: { type: "Identifier", name: "__iui" },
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

  transformJsxToRuntimeCalls(finalProgramAst, publicComponents);
  guardDynamicMemberAccess(finalProgramAst);
  injectStepGuard(finalProgramAst, maxSteps);

  const rootComponentsLine =
    guardReport.usedComponents.length > 0
      ? `const { ${guardReport.usedComponents.join(", ")} } = __iui.components;\n`
      : "";
  const generatedCode = RUNTIME_PREAMBLE + rootComponentsLine + generate(finalProgramAst as never);

  const failOnAnomaly = options.failOnRenderAnomaly ?? Boolean(options.validateInitialRender);
  const shouldDryRun =
    !options.streaming &&
    (Boolean(options.validateInitialRender) || Boolean(options.autoGenerateFallbackMarkdown));

  // Plain JavaScript hosts may omit this required field. Even a visual-only
  // result with no text alternative must survive the Swift Codable bridge.
  let resolvedFallback = typeof options.fallbackMarkdown === "string" ? options.fallbackMarkdown : "";
  let accessedComponentResultIds: readonly string[] | undefined;
  if (shouldDryRun) {
    const dryRun = runIsolatedDryRun(
      generatedCode,
      hasDefinitions ? definitions : undefined,
      options,
      maxSteps
    );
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
    accessedComponentResultIds = dryRun.accessedComponentResultIds;
    const quality = evaluateRenderedTreeQuality(dryRun.ops, {
      failOnRenderAnomaly: Boolean(options.validateInitialRender && !options.streaming && failOnAnomaly),
      autoGenerateFallbackMarkdown: Boolean(options.autoGenerateFallbackMarkdown),
      extraTagNames: [...publicComponents],
    });
    collectedDiagnostics.push(...quality.diagnostics);
    if (quality.exportedMarkdown) resolvedFallback = quality.exportedMarkdown;
  }

  return {
    wasAutoClosed,
    ...(collectedDiagnostics.length > 0 ? { diagnostics: collectedDiagnostics } : {}),
    ...(accessedComponentResultIds && accessedComponentResultIds.length > 0
      ? { accessedComponentResultIds }
      : {}),
    ...(staticComponentResultRefs ? { staticComponentResultRefs } : {}),
    payload: {
      version: 1,
      programId: options.programId,
      generation: options.generation ?? 1,
      code: generatedCode,
      ...(hasDefinitions ? { definitions } : {}),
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
