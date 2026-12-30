import type { AstNode } from "./ast-guard.js";

const HOOK_NAME_RE = /^use[A-Z]/;

function isFunctionNode(node: AstNode | null | undefined): boolean {
  return Boolean(
    node &&
      (node.type === "FunctionDeclaration" ||
        node.type === "FunctionExpression" ||
        node.type === "ArrowFunctionExpression")
  );
}

function getDirectHookCalleeName(node: AstNode | null | undefined): string | null {
  if (!node || node.type !== "CallExpression") return null;
  const callee = node.callee as AstNode | undefined;
  if (callee?.type === "Identifier" && HOOK_NAME_RE.test(String(callee.name))) {
    return String(callee.name);
  }
  return null;
}

function containsDirectHookCall(node: AstNode | null | undefined): boolean {
  if (!node || typeof node !== "object") return false;
  if (isFunctionNode(node)) return false;
  if (getDirectHookCalleeName(node) !== null) return true;
  for (const [key, val] of Object.entries(node)) {
    if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
    if (node.type === "Property" && key === "key" && node.computed === false) continue;
    if (node.type === "MemberExpression" && key === "property" && node.computed === false) continue;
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

function extractExplicitStateKey(optionsArg: AstNode | undefined): string | null {
  if (!optionsArg || optionsArg.type !== "ObjectExpression") return null;
  for (const prop of (optionsArg.properties as AstNode[]) ?? []) {
    if (prop.type !== "Property") continue;
    const keyNode = prop.key as AstNode | undefined;
    const valNode = prop.value as AstNode | undefined;
    const isKeyProp =
      (!prop.computed && keyNode?.type === "Identifier" && keyNode.name === "key") ||
      (keyNode?.type === "Literal" && keyNode.value === "key");
    if (isKeyProp && valNode?.type === "Literal" && typeof valNode.value === "string" && valNode.value.length > 0) {
      return valNode.value;
    }
  }
  return null;
}

function makeKeyOptionsObject(keyName: string): AstNode {
  return {
    type: "ObjectExpression",
    properties: [
      {
        type: "Property",
        key: { type: "Identifier", name: "key" },
        value: { type: "Literal", value: keyName, raw: JSON.stringify(keyName) },
        kind: "init",
        method: false,
        shorthand: false,
        computed: false,
      },
    ],
  };
}

/**
 * Pass 1: Transforms top-level `Program()` hooks ONLY (never descending into nested functions):
 * - Injects `{ key: "<varName>" }` into `const [varName, setVarName] = useState(init)` calls
 *   so keyed top-level state persists across streaming generations and host snapshots.
 * - Computes a deterministic React Fast Refresh-style `hookSignature` (e.g. `"useState:amount,useState:years"`)
 *   so `ProgramRoot` reuses its Fiber tree in-place whenever the hook list is unchanged and cleanly
 *   remounts ONLY when a streaming chunk adds, removes, or reorders top-level hooks.
 */
export function transformProgramHooks(
  renderStmts: readonly AstNode[],
  rootExpr: AstNode
): string {
  const hookParts: string[] = [];
  const usedStateKeys = new Set<string>();

  const allocUniqueKey = (base: string): string => {
    if (!usedStateKeys.has(base)) {
      usedStateKeys.add(base);
      return base;
    }
    let idx = 2;
    while (usedStateKeys.has(`${base}_${idx}`)) idx += 1;
    const next = `${base}_${idx}`;
    usedStateKeys.add(next);
    return next;
  };

  const walkTopLevel = (node: AstNode | null | undefined, boundStateName: string | null): void => {
    if (!node || typeof node !== "object") return;
    if (isFunctionNode(node)) return;

    if (node.type === "VariableDeclarator") {
      const id = node.id as AstNode | undefined;
      const init = node.init as AstNode | null | undefined;
      let inferredName: string | null = null;
      if (id?.type === "ArrayPattern") {
        const first = ((id.elements as Array<AstNode | null>) ?? [])[0];
        if (first?.type === "Identifier") {
          inferredName = String(first.name);
        }
      } else if (id?.type === "Identifier") {
        inferredName = String(id.name);
      }
      walkTopLevel(init, inferredName);
      return;
    }

    if (node.type === "CallExpression") {
      const hookName = getDirectHookCalleeName(node);
      if (hookName === "useState") {
        const args = (node.arguments as AstNode[]) ?? [];
        const existingKey = extractExplicitStateKey(args[1]);
        if (existingKey) {
          usedStateKeys.add(existingKey);
          hookParts.push(`useState:${existingKey}`);
        } else if (boundStateName && args.length <= 1) {
          const finalKey = allocUniqueKey(boundStateName);
          if (args.length === 0) {
            args.push({ type: "Identifier", name: "undefined" });
          }
          args.push(makeKeyOptionsObject(finalKey));
          node.arguments = args;
          hookParts.push(`useState:${finalKey}`);
        } else {
          hookParts.push("useState");
        }
        // Still inspect initial value expression in case it contains nested expressions (not functions)
        if (args[0]) walkTopLevel(args[0], null);
        return;
      }
      if (hookName !== null) {
        // `useAction` is a non-Fiber factory in sandbox-runtime; only record Fiber hooks in hookSignature.
        if (hookName !== "useAction") {
          hookParts.push(hookName);
        }
      }
    }

    for (const [key, val] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
      if (node.type === "Property" && key === "key" && node.computed === false) continue;
      if (node.type === "MemberExpression" && key === "property" && node.computed === false) continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === "object" && "type" in item) {
            walkTopLevel(item as AstNode, null);
          }
        }
      } else if (val && typeof val === "object" && "type" in val) {
        walkTopLevel(val as AstNode, null);
      }
    }
  };

  for (const stmt of renderStmts) {
    walkTopLevel(stmt, null);
  }
  walkTopLevel(rootExpr, null);

  return hookParts.join(",");
}

function isIuiCall(node: AstNode | null | undefined, method: string): boolean {
  if (!node || node.type !== "CallExpression") return false;
  const callee = node.callee as AstNode | undefined;
  return Boolean(
    callee &&
      callee.type === "MemberExpression" &&
      callee.computed === false &&
      (callee.object as AstNode)?.type === "Identifier" &&
      (callee.object as AstNode).name === "__iui" &&
      (callee.property as AstNode)?.type === "Identifier" &&
      (callee.property as AstNode).name === method
  );
}

function isFragmentTypeArg(arg: AstNode | undefined): boolean {
  return Boolean(
    arg &&
      arg.type === "MemberExpression" &&
      arg.computed === false &&
      (arg.object as AstNode)?.type === "Identifier" &&
      (arg.object as AstNode).name === "__iui" &&
      (arg.property as AstNode)?.type === "Identifier" &&
      (arg.property as AstNode).name === "Fragment"
  );
}

function isPureStaticExpr(node: AstNode | null | undefined): boolean {
  if (!node || typeof node !== "object") return true;
  switch (node.type) {
    case "Literal":
      return true;
    case "TemplateLiteral":
      return ((node.expressions as AstNode[]) ?? []).length === 0;
    case "UnaryExpression":
      return (
        (node.operator === "-" || node.operator === "+" || node.operator === "!") &&
        isPureStaticExpr(node.argument as AstNode)
      );
    case "ArrayExpression":
      return ((node.elements as Array<AstNode | null>) ?? []).every(
        (el) => el === null || isPureStaticExpr(el)
      );
    case "ObjectExpression":
      return ((node.properties as AstNode[]) ?? []).every(
        (p) =>
          p.type === "Property" &&
          !p.computed &&
          isPureStaticExpr(p.value as AstNode)
      );
    default:
      return false;
  }
}

function wrapInSafeCall(expr: AstNode, fallback: AstNode): AstNode {
  return {
    type: "CallExpression",
    callee: {
      type: "MemberExpression",
      object: { type: "Identifier", name: "__iui" },
      property: { type: "Identifier", name: "safe" },
      computed: false,
      optional: false,
    },
    arguments: [
      {
        type: "ArrowFunctionExpression",
        params: [],
        async: false,
        expression: true,
        body: expr,
      },
      fallback,
    ],
    optional: false,
  };
}

const NULL_LITERAL: AstNode = { type: "Literal", value: null, raw: "null" };
const UNDEFINED_IDENT: AstNode = { type: "Identifier", name: "undefined" };

function wrapJsxCallNode(node: AstNode, isRootFragment: boolean): AstNode {
  if (!node || typeof node !== "object") return node;
  if (isIuiCall(node, "safe")) return node;

  if (isIuiCall(node, "jsx")) {
    const args = (node.arguments as AstNode[]) ?? [];
    const typeArg = args[0];
    const propsArg = args[1];
    const childrenArgs = args.slice(2);
    const isFrag = isFragmentTypeArg(typeArg);

    // Check whether this element has any direct dynamic props (skip wrapping if props contain a hook call).
    const propsStatic = isPureStaticExpr(propsArg);
    const propsHaveHook = containsDirectHookCall(propsArg);

    // Check if any child is a nested JSX element (`__iui.jsx`) vs direct expression/literal.
    const hasNestedJsxChild = childrenArgs.some((c) => isIuiCall(c, "jsx"));

    // Recursively process children first.
    const nextChildren = childrenArgs.map((child) => {
      if (isIuiCall(child, "jsx")) {
        return wrapJsxCallNode(child, false);
      }
      if (isPureStaticExpr(child) || containsDirectHookCall(child)) {
        return child;
      }
      // If this is a container (Fragment or element with nested JSX children & static props),
      // wrap the individual dynamic child expression (e.g. `items.map(...)`) so sibling elements survive.
      if (isFrag || (propsStatic && hasNestedJsxChild)) {
        return wrapInSafeCall(child, { ...NULL_LITERAL });
      }
      return child;
    });

    // Also recurse into JSX elements inside props (rare, e.g. fallback={<Text />})
    if (propsArg && propsArg.type === "ObjectExpression") {
      for (const prop of (propsArg.properties as AstNode[]) ?? []) {
        if (prop.type === "Property" && isIuiCall(prop.value as AstNode, "jsx")) {
          prop.value = wrapJsxCallNode(prop.value as AstNode, false);
        }
      }
    }

    node.arguments = [typeArg!, propsArg!, ...nextChildren];

    if (isRootFragment || isFrag || propsHaveHook) {
      return node;
    }

    const hasDirectDynamicChild = nextChildren.some(
      (c) => !isPureStaticExpr(c) && !isIuiCall(c, "jsx") && !isIuiCall(c, "safe")
    );
    const childrenHaveHook = nextChildren.some((c) => containsDirectHookCall(c));

    // Wrap leaf/dynamic elements whose own props or direct child expressions are dynamic.
    if ((!propsStatic || hasDirectDynamicChild) && !childrenHaveHook) {
      return wrapInSafeCall(node, { ...NULL_LITERAL });
    }
    return node;
  }

  for (const [key, val] of Object.entries(node)) {
    if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
    if (node.type === "Property" && key === "key" && node.computed === false) continue;
    if (node.type === "MemberExpression" && key === "property" && node.computed === false) continue;
    if (Array.isArray(val)) {
      node[key] = val.map((item) =>
        item && typeof item === "object" && "type" in item ? wrapJsxCallNode(item as AstNode, false) : item
      );
    } else if (val && typeof val === "object" && "type" in val) {
      node[key] = wrapJsxCallNode(val as AstNode, false);
    }
  }
  return node;
}

/**
 * Pass 2: Precision `__iui.safe(() => expr, fallback)` wrapping for LLM-authored `Program()` code
 * (runs AFTER `injectStepGuard` so synthetic safe thunks stay crisp and free of redundant `__budget` wrappers):
 * - Top-level derived variable initializers (non-static, non-hook, non-function, non-JSX) -> fallback `undefined`.
 * - Dynamic JSX elements and dynamic container child expressions -> fallback `null`.
 * - Static literals and static containers remain 100% unwrapped (zero overhead).
 */
function fallbackForPattern(id: AstNode | null | undefined): AstNode {
  if (id?.type === "ObjectPattern") {
    return { type: "ObjectExpression", properties: [] };
  }
  if (id?.type === "ArrayPattern") {
    return { type: "ArrayExpression", elements: [] };
  }
  return { ...UNDEFINED_IDENT };
}

function wrapReturnStatements(node: AstNode | null | undefined): void {
  if (!node || typeof node !== "object" || isFunctionNode(node)) return;
  if (node.type === "ReturnStatement") {
    const arg = node.argument as AstNode | null;
    if (arg) {
      node.argument = wrapJsxCallNode(arg, false);
    }
    return;
  }
  for (const [key, val] of Object.entries(node)) {
    if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === "object" && "type" in item) wrapReturnStatements(item as AstNode);
      }
    } else if (val && typeof val === "object" && "type" in val) {
      wrapReturnStatements(val as AstNode);
    }
  }
}

export function wrapProgramSafeExpressions(
  renderStmts: readonly AstNode[],
  rootExpr: AstNode
): AstNode {
  for (const stmt of renderStmts) {
    if (stmt.type === "VariableDeclaration") {
      for (const decl of (stmt.declarations as AstNode[]) ?? []) {
        const init = decl.init as AstNode | null | undefined;
        if (!init) continue;
        if (isIuiCall(init, "jsx")) {
          decl.init = wrapJsxCallNode(init, false);
          continue;
        }
        if (
          isPureStaticExpr(init) ||
          init.type === "Identifier" ||
          isFunctionNode(init) ||
          isIuiCall(init, "safe") ||
          containsDirectHookCall(init)
        ) {
          continue;
        }
        decl.init = wrapInSafeCall(init, fallbackForPattern(decl.id as AstNode | undefined));
      }
    } else {
      wrapReturnStatements(stmt);
    }
  }
  return wrapJsxCallNode(rootExpr, true);
}
