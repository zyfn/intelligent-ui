import type { AstNode } from "./ast-guard.js";

export const HOOK_NAME_RE = /^use[A-Z]/;

export function isFunctionNode(node: AstNode | null | undefined): boolean {
  return Boolean(
    node &&
      (node.type === "FunctionDeclaration" ||
        node.type === "FunctionExpression" ||
        node.type === "ArrowFunctionExpression")
  );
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

/**
 * Returns true if `expr` directly invokes a React hook (`useState`, `useMemo`, `useHostContext`, etc.)
 * OUTSIDE nested function bodies (hooks inside helper components belong to that helper component,
 * not to top-level `Program()`).
 */
export function containsDirectHookCall(expr: AstNode | null | undefined): boolean {
  if (!expr || typeof expr !== "object") return false;
  if (isFunctionNode(expr)) return false;
  if (expr.type === "CallExpression") {
    const callee = expr.callee as AstNode | undefined;
    if (callee?.type === "Identifier" && HOOK_NAME_RE.test(String(callee.name))) {
      return true;
    }
  }
  for (const [key, val] of Object.entries(expr)) {
    if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
    if (expr.type === "Property" && key === "key" && expr.computed === false) continue;
    if (expr.type === "MemberExpression" && key === "property" && expr.computed === false) continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === "object" && "type" in item && containsDirectHookCall(item as AstNode)) {
          return true;
        }
      }
    } else if (val && typeof val === "object" && "type" in val && containsDirectHookCall(val as AstNode)) {
      return true;
    }
  }
  return false;
}

function isSafeStaticInit(node: AstNode | null | undefined): boolean {
  if (!node || typeof node !== "object") return true;
  switch (node.type) {
    case "Literal":
      return true;
    case "TemplateLiteral":
      return ((node.expressions as AstNode[]) ?? []).every((e) => isSafeStaticInit(e));
    case "UnaryExpression":
      return (
        (node.operator === "-" || node.operator === "+" || node.operator === "!" || node.operator === "~") &&
        isSafeStaticInit(node.argument as AstNode)
      );
    case "ArrayExpression":
      return ((node.elements as Array<AstNode | null>) ?? []).every(
        (el) => el === null || (el.type !== "SpreadElement" && isSafeStaticInit(el))
      );
    case "ObjectExpression":
      return ((node.properties as AstNode[]) ?? []).every(
        (p) =>
          p.type === "Property" &&
          !p.computed &&
          isSafeStaticInit(p.value as AstNode)
      );
    default:
      return false;
  }
}

function astReferencesAnyBinding(
  root: AstNode | null | undefined,
  bindings: ReadonlySet<string>
): boolean {
  if (bindings.size === 0 || !root) return false;
  let hit = false;
  const walkPattern = (pattern: AstNode | null | undefined): void => {
    if (hit || !pattern || typeof pattern !== "object") return;
    switch (pattern.type) {
      case "Identifier":
        return;
      case "AssignmentPattern":
        walkPattern(pattern.left as AstNode);
        walk(pattern.right as AstNode);
        return;
      case "RestElement":
        walkPattern(pattern.argument as AstNode);
        return;
      case "ArrayPattern":
        for (const el of (pattern.elements as Array<AstNode | null>) ?? []) {
          walkPattern(el);
        }
        return;
      case "ObjectPattern":
        for (const prop of (pattern.properties as AstNode[]) ?? []) {
          if (prop.type === "RestElement") {
            walkPattern(prop.argument as AstNode);
          } else {
            if (prop.computed) walk(prop.key as AstNode);
            walkPattern(prop.value as AstNode);
          }
        }
        return;
    }
  };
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
    if (isFunctionNode(node)) {
      for (const param of (node.params as AstNode[]) ?? []) {
        walkPattern(param);
      }
      walk(node.body as AstNode);
      return;
    }
    if (node.type === "VariableDeclarator") {
      walkPattern(node.id as AstNode);
      walk(node.init as AstNode);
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

/**
 * Pure module-level hoisting candidate:
 * - Pure `function Helper(...) { ... }` declarations (hoisted so helper component Fiber identities stay stable!)
 * - Pure `const` constants & pure helper arrow/function expressions (no top-level hook calls, no JSX value)
 * Everything else (top-level `useState`/`useMemo`/`useHostContext`, derived state, `let`/`var`, control flow)
 * stays inside `function Program() { ... }` in exact authored lexical order.
 */
function isPureModuleHoistCandidate(stmt: AstNode): boolean {
  if (stmt.type === "FunctionDeclaration") return true;
  if (stmt.type !== "VariableDeclaration" || stmt.kind !== "const") return false;
  const declarations = (stmt.declarations as AstNode[]) ?? [];
  return declarations.every((d) => {
    const init = d.init as AstNode | null;
    if (!init) return false;
    if (isFunctionNode(init)) return true;
    if (astContainsJsx(init)) return false;
    if (containsDirectHookCall(init)) return false;
    return isSafeStaticInit(init);
  });
}

/**
 * Computes the fixed-point set of statements that MUST execute inside `function Program() { ... }`
 * in exact authored lexical order so no hoisted pure helper can reference a Program-scoped variable.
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
    if (!isPureModuleHoistCandidate(stmt)) {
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
    if (
      stmt.type === "ExpressionStatement" &&
      !isFunctionNode(stmt.expression as AstNode) &&
      astContainsJsx(stmt.expression as AstNode)
    ) {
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
        if (id?.type === "Identifier" && init && !isFunctionNode(init) && astContainsJsx(init)) {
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

function isZeroArgFunction(node: AstNode | null | undefined): boolean {
  return Boolean(
    node &&
      (node.type === "FunctionDeclaration" ||
        node.type === "FunctionExpression" ||
        node.type === "ArrowFunctionExpression") &&
      ((node.params as AstNode[]) ?? []).length === 0
  );
}

function extractFunctionBodyForProgram(fnNode: AstNode): { extraStmts: AstNode[]; rootExpr: AstNode } {
  const fnBody = fnNode.body as AstNode;
  if (fnBody.type !== "BlockStatement") {
    return { extraStmts: [], rootExpr: fnBody };
  }
  const stmts = [...((fnBody.body as AstNode[]) ?? [])];
  if (stmts.length > 0 && stmts[stmts.length - 1]!.type === "ReturnStatement") {
    const lastRet = stmts.pop()!;
    return {
      extraStmts: stmts,
      rootExpr: (lastRet.argument as AstNode | null) ?? { type: "Literal", value: null, raw: "null" },
    };
  }
  return { extraStmts: stmts, rootExpr: { type: "Literal", value: null, raw: "null" } };
}

export function tryInlineDefaultExportFunction(
  decl: AstNode,
  rawStmt: AstNode,
  rawBodyStmts: readonly AstNode[]
): { extraStmts: AstNode[]; rootExpr: AstNode } | null {
  if (!isZeroArgFunction(decl)) return null;
  const fnName = (decl.id as AstNode | null)?.type === "Identifier" ? String((decl.id as AstNode).name) : null;
  if (fnName) {
    const refSet = new Set([fnName]);
    if (astReferencesAnyBinding(decl.body as AstNode, refSet)) return null;
    if (rawBodyStmts.some((s) => s !== rawStmt && astReferencesAnyBinding(s, refSet))) return null;
  }
  return extractFunctionBodyForProgram(decl);
}

export function tryInlineImplicitRootFunction(
  implicitRoot: { expr: AstNode; consumeIdx: number },
  bodyStmts: AstNode[]
): { extraStmts: AstNode[]; rootExpr: AstNode } | null {
  if (
    implicitRoot.consumeIdx !== -1 ||
    implicitRoot.expr.type !== "CallExpression" ||
    (implicitRoot.expr.callee as AstNode | undefined)?.type !== "Identifier" ||
    ((implicitRoot.expr.arguments as AstNode[]) ?? []).length !== 0
  ) {
    return null;
  }
  const targetName = String((implicitRoot.expr.callee as AstNode).name);
  const declIdx = bodyStmts.findIndex(
    (s) =>
      (s.type === "FunctionDeclaration" && (s.id as AstNode | null)?.name === targetName) ||
      (s.type === "VariableDeclaration" &&
        ((s.declarations as AstNode[]) ?? []).length === 1 &&
        ((s.declarations as AstNode[])[0]?.id as AstNode | null)?.name === targetName)
  );
  if (declIdx < 0) return null;
  const declStmt = bodyStmts[declIdx]!;
  const fnNode =
    declStmt.type === "FunctionDeclaration"
      ? declStmt
      : ((declStmt.declarations as AstNode[])[0]?.init as AstNode | null);
  const refSet = new Set([targetName]);
  const referencedElsewhere = bodyStmts.some((s, idx) => idx !== declIdx && astReferencesAnyBinding(s, refSet));
  if (!isZeroArgFunction(fnNode) || referencedElsewhere || astReferencesAnyBinding(fnNode!.body as AstNode, refSet)) {
    return null;
  }
  bodyStmts.splice(declIdx, 1);
  return extractFunctionBodyForProgram(fnNode!);
}
