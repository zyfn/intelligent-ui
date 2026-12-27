import { generate } from "astring";
import {
  resolvePrimitiveTag,
  STATE_LIMITS,
  VirtualNodeStore,
  type AsyncDataEnvelope,
  type ClientMacroCapabilities,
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
import { injectStepGuard } from "./step-guard.js";
import { closeStreamingMdx } from "./stream-closer.js";

export interface CompileOptions {
  readonly programId: string;
  readonly generation?: number;
  readonly fallbackMarkdown: string;
  readonly constants?: Record<string, unknown>;
  readonly asyncData?: Record<string, AsyncDataEnvelope>;
  readonly composites?: CompositeRegistry;
  readonly clientCapabilities?: ClientMacroCapabilities;
  readonly externalComponentRefs?: boolean;
  readonly streaming?: boolean;
  readonly allowHtmlView?: boolean;
  readonly stripDisallowedProps?: boolean;
  readonly validateInitialRender?: boolean;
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
  "popover-content",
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
      if (id?.type === "Identifier" && callee?.type === "Identifier" && (callee.name === "signal" || callee.name === "useState")) {
        const args = (init.arguments as AstNode[]) ?? [];
        if (args.length === 1) {
          args.push({ type: "Literal", value: String(id.name), raw: JSON.stringify(String(id.name)) });
        }
      }
    }
  }
  return decl;
}

function astContainsJsx(node: AstNode | null | undefined): boolean {
  if (!node || typeof node !== "object") return false;
  if (node.type === "JSXElement" || node.type === "JSXFragment") return true;
  for (const [key, val] of Object.entries(node)) {
    if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === "object" && "type" in item && astContainsJsx(item as AstNode)) {
          return true;
        }
      }
    } else if (val && typeof val === "object" && "type" in val && astContainsJsx(val as AstNode)) {
      return true;
    }
  }
  return false;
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

function isJsxStatement(stmt: AstNode): boolean {
  if (stmt.type === "ReturnStatement") {
    const arg = stmt.argument as AstNode | null;
    return arg !== null && (arg.type === "JSXElement" || arg.type === "JSXFragment");
  }
  if (stmt.type !== "ExpressionStatement") return false;
  const expr = stmt.expression as AstNode;
  return expr.type === "JSXElement" || expr.type === "JSXFragment";
}

function extractJsxStatementExpr(stmt: AstNode): AstNode {
  return stmt.type === "ReturnStatement" ? (stmt.argument as AstNode) : (stmt.expression as AstNode);
}

const RENDER_ONLY_IDENTIFIERS: ReadonlySet<string> = new Set([
  "useState",
  "useAppData",
  "useAction",
  "theme",
  "breakpoint",
  "locale",
]);

function collectDeclaredNames(pattern: AstNode | null | undefined, out: Set<string>): void {
  if (!pattern || typeof pattern !== "object") return;
  switch (pattern.type) {
    case "Identifier":
      out.add(String(pattern.name));
      return;
    case "ArrayPattern":
      for (const el of (pattern.elements as (AstNode | null)[]) ?? []) {
        collectDeclaredNames(el, out);
      }
      return;
    case "ObjectPattern":
      for (const prop of (pattern.properties as AstNode[]) ?? []) {
        if (prop.type === "RestElement") collectDeclaredNames(prop.argument as AstNode, out);
        else collectDeclaredNames(prop.value as AstNode, out);
      }
      return;
    case "AssignmentPattern":
      collectDeclaredNames(pattern.left as AstNode, out);
      return;
    case "RestElement":
      collectDeclaredNames(pattern.argument as AstNode, out);
      return;
  }
}

function expressionReadsReactiveOrRenderState(
  expr: AstNode | null | undefined,
  renderBindings: ReadonlySet<string>
): boolean {
  let reactive = false;
  const walk = (node: AstNode | null | undefined): void => {
    if (reactive || !node || typeof node !== "object") return;
    if (node.type === "Identifier") {
      const name = String(node.name);
      if (RENDER_ONLY_IDENTIFIERS.has(name) || renderBindings.has(name)) {
        reactive = true;
      }
      return;
    }
    if (node.type === "MemberExpression") {
      const prop = node.property as AstNode | undefined;
      if (node.computed === false && prop?.type === "Identifier" && prop.name === "value") {
        reactive = true;
        return;
      }
      walk(node.object as AstNode);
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
  walk(expr);
  return reactive;
}

function astReferencesAnyBinding(
  root: AstNode | null | undefined,
  bindings: ReadonlySet<string>
): boolean {
  if (bindings.size === 0 || !root) return false;
  let hit = false;
  const walk = (node: AstNode | null | undefined): void => {
    if (hit || !node || typeof node !== "object") return;
    if (node.type === "Identifier") {
      if (bindings.has(String(node.name))) hit = true;
      return;
    }
    if (node.type === "MemberExpression") {
      walk(node.object as AstNode);
      if (node.computed) walk(node.property as AstNode);
      return;
    }
    for (const [key, val] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
      if (node.type === "Property" && key === "key" && node.computed === false) continue;
      if ((node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression") && (key === "id" || key === "params")) {
        continue;
      }
      if (node.type === "VariableDeclarator" && key === "id") continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object" && "type" in item) walk(item as AstNode);
        }
      } else if (val && typeof val === "object" && "type" in val) {
        walk(val as AstNode);
      }
    }
  };
  walk(root);
  return hit;
}

function collectStmtDeclaredNames(stmt: AstNode, out: Set<string>): void {
  if (stmt.type === "FunctionDeclaration" && (stmt.id as AstNode | null)?.type === "Identifier") {
    out.add(String((stmt.id as AstNode).name));
    return;
  }
  if (stmt.type === "VariableDeclaration") {
    for (const d of (stmt.declarations as AstNode[]) ?? []) {
      collectDeclaredNames(d.id as AstNode, out);
    }
  }
}

function isModuleCandidateIgnoringDeps(stmt: AstNode): boolean {
  if (stmt.type === "ExportNamedDeclaration") return true;
  if (stmt.type === "FunctionDeclaration") return true;
  if (stmt.type === "ExpressionStatement") {
    const expr = stmt.expression as AstNode;
    if (expr.type === "CallExpression") {
      const callee = expr.callee as AstNode;
      if (callee.type === "Identifier" && callee.name === "effect") return true;
    }
    return false;
  }
  if (stmt.type !== "VariableDeclaration" || stmt.kind !== "const") return false;
  const declarations = (stmt.declarations as AstNode[]) ?? [];
  return declarations.every((d) => {
    const init = d.init as AstNode | null;
    if (!init) return false;
    if (astContainsJsx(init)) return false;
    if (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression") return true;
    if (init.type === "CallExpression") {
      const callee = init.callee as AstNode;
      if (callee.type === "Identifier" && (callee.name === "signal" || callee.name === "computed")) {
        return true;
      }
    }
    return !expressionReadsReactiveOrRenderState(init, new Set());
  });
}

/**
 * Computes the fixed-point set of statements that MUST stay inside `DIL.render(() => { ... })`
 * in exact authored lexical order so no hoisted function or `computed()` can ever reference a
 * render-local variable and throw `ReferenceError` at runtime.
 */
function computeRenderScopedStatements(
  bodyStmts: readonly AstNode[],
  consumedIdx: number
): Set<AstNode> {
  const renderStmts = new Set<AstNode>();
  const renderBindings = new Set<string>();

  for (let i = 0; i < bodyStmts.length; i++) {
    if (i === consumedIdx) continue;
    const stmt = bodyStmts[i]!;
    if (isJsxStatement(stmt)) continue;
    if (!isModuleCandidateIgnoringDeps(stmt)) {
      renderStmts.add(stmt);
      collectStmtDeclaredNames(stmt, renderBindings);
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < bodyStmts.length; i++) {
      if (i === consumedIdx) continue;
      const stmt = bodyStmts[i]!;
      if (isJsxStatement(stmt) || renderStmts.has(stmt)) continue;
      if (astReferencesAnyBinding(stmt, renderBindings)) {
        renderStmts.add(stmt);
        collectStmtDeclaredNames(stmt, renderBindings);
        changed = true;
      }
    }
  }

  return renderStmts;
}

export function compileMdx(source: string, options: CompileOptions): CompileOutput {
  const maxSteps = options.maxSteps ?? STATE_LIMITS.maxExecutionSteps;
  const registeredComposites = new Set(Object.keys(options.composites ?? {}));

  let effectiveSource = source;
  let wasAutoClosed = false;
  if (options.streaming) {
    const closed = closeStreamingMdx(source);
    effectiveSource = closed.closed;
    wasAutoClosed = closed.wasAutoClosed;
  }

  const preprocessed = preprocessRestrictedMdx(effectiveSource);
  effectiveSource = preprocessed.code;

  const ast = parseRestrictedMdx(effectiveSource);
  const guardReport = validateAst(ast, {
    allowHtmlView: options.allowHtmlView ?? false,
    registeredComposites,
    compositeProps: extractCompositePropsMap(options.composites),
    stripDisallowedProps: options.stripDisallowedProps ?? false,
  });

  const compositeResult = resolveComposites(
    guardReport.usedComposites,
    options.composites,
    {
      allowHtmlView: options.allowHtmlView ?? false,
      clientCapabilities: options.clientCapabilities,
      allowExternalRefs: options.externalComponentRefs ?? false,
    }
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
  injectStepGuard(finalProgramAst, maxSteps);

  const preamble =
    "const { signal, computed, batch, effect, useState, useAppData, useAction, theme, breakpoint, locale, constants } = DIL;\n";
  const generatedCode = preamble + generate(finalProgramAst as never);

  const buildDryRunCode = (): string => {
    if (compositeResult.externalizedDeclarations.length === 0) return generatedCode;
    const extAstStmts: AstNode[] = [];
    for (const ext of compositeResult.externalizedDeclarations) {
      const extAst = parseRestrictedMdx(`const ${ext.name} = ${ext.source};`);
      extAstStmts.push(...((extAst.body as AstNode[]) ?? []));
    }
    const extProgram: AstNode = { type: "Program", sourceType: "script", body: extAstStmts };
    transformJsxToDilCalls(extProgram, registeredComposites);
    injectStepGuard(extProgram, maxSteps);
    return preamble + generate(extProgram as never) + "\n" + generate(finalProgramAst as never);
  };

  const hasDynamicInputs =
    guardReport.isInteractive ||
    compositeResult.isInteractive ||
    (options.constants !== undefined && Object.keys(options.constants).length > 0) ||
    (options.asyncData !== undefined && Object.keys(options.asyncData).length > 0) ||
    Object.keys(compositeResult.componentRefs).length > 0;

  if (!hasDynamicInputs) {
    // Pure static card: evaluate once on the server and emit zero-sandbox `mode: "static"` ops!
    const evaluator = createSandboxHost({ maxContexts: 1, maxSteps });
    const result = evaluator.mount("static-eval", generatedCode);
    evaluator.unmount("static-eval");
    if (result.error) {
      throw new CompilerError(result.error.code, result.error.message);
    }
    let resolvedFallback = options.fallbackMarkdown;
    if (options.autoGenerateFallbackMarkdown) {
      const store = new VirtualNodeStore();
      store.apply(result.ops, 1);
      const exported = store.exportMarkdown().trim();
      if (exported.length > 0) resolvedFallback = exported;
    }
    return {
      wasAutoClosed,
      ...(guardReport.diagnostics?.length ? { diagnostics: guardReport.diagnostics } : {}),
      payload: {
        version: 1,
        programId: options.programId,
        generation: options.generation ?? 1,
        body: {
          mode: "static",
          ops: result.ops,
        },
        ...(requiredPrimitives.length > 0 ? { requiredPrimitives } : {}),
        fallbackMarkdown: resolvedFallback,
      },
    };
  }

  let resolvedInteractiveFallback = options.fallbackMarkdown;
  if (options.validateInitialRender && !options.streaming) {
    const evaluator = createSandboxHost({ maxContexts: 1, maxSteps });
    const dryRun = evaluator.mount(
      "interactive-dry-run",
      buildDryRunCode(),
      options.constants,
      options.asyncData
    );
    evaluator.unmount("interactive-dry-run");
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
    if (options.autoGenerateFallbackMarkdown) {
      const store = new VirtualNodeStore();
      store.apply(dryRun.ops, 1);
      const exported = store.exportMarkdown().trim();
      if (exported.length > 0) resolvedInteractiveFallback = exported;
    }
  }

  return {
    wasAutoClosed,
    ...(guardReport.diagnostics?.length ? { diagnostics: guardReport.diagnostics } : {}),
    payload: {
      version: 1,
      programId: options.programId,
      generation: options.generation ?? 1,
      body: {
        mode: "interactive",
        code: generatedCode,
        ...(options.constants ? { constants: options.constants } : {}),
        ...(Object.keys(compositeResult.componentRefs).length > 0
          ? { componentRefs: compositeResult.componentRefs }
          : {}),
      },
      ...(options.asyncData ? { asyncData: options.asyncData } : {}),
      ...(requiredPrimitives.length > 0 ? { requiredPrimitives } : {}),
      fallbackMarkdown: resolvedInteractiveFallback,
    },
  };
}
