import type { AstNode } from "./ast-guard.js";

const RENDER_ONLY_IDENTIFIERS: ReadonlySet<string> = new Set([
  "useState",
  "useComponentResult",
  "useAction",
  "theme",
  "breakpoint",
  "locale",
]);

export function astContainsJsx(node: AstNode | null | undefined): boolean {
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

export function isJsxStatement(stmt: AstNode): boolean {
  if (stmt.type === "ReturnStatement") {
    const arg = stmt.argument as AstNode | null;
    return arg !== null && (arg.type === "JSXElement" || arg.type === "JSXFragment");
  }
  if (stmt.type !== "ExpressionStatement") return false;
  const expr = stmt.expression as AstNode;
  return expr.type === "JSXElement" || expr.type === "JSXFragment";
}

export function extractJsxStatementExpr(stmt: AstNode): AstNode {
  return stmt.type === "ReturnStatement" ? (stmt.argument as AstNode) : (stmt.expression as AstNode);
}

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
      if (
        (node.type === "FunctionDeclaration" ||
          node.type === "FunctionExpression" ||
          node.type === "ArrowFunctionExpression") &&
        (key === "id" || key === "params")
      ) {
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
 * Computes the fixed-point set of statements that MUST stay inside `__iui.render(() => { ... })`
 * in exact authored lexical order so no hoisted function or `computed()` can ever reference a
 * render-local variable and throw `ReferenceError` at runtime.
 */
export function computeRenderScopedStatements(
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

export function findImplicitRootExpression(bodyStmts: AstNode[]): { expr: AstNode; consumeIdx: number } | null {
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
