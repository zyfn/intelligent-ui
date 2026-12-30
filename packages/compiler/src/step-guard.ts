import { STATE_LIMITS } from "@intelligent-ui/protocol";
import type { AstNode } from "./ast-guard.js";

function makeStepCheckCall(limit: number): AstNode {
  return {
    type: "CallExpression",
    callee: { type: "Identifier", name: "__budget" },
    arguments: [{ type: "Literal", value: limit, raw: String(limit) }],
    optional: false,
  };
}

function makeStepCheckStatement(limit: number): AstNode {
  return {
    type: "ExpressionStatement",
    expression: makeStepCheckCall(limit),
  };
}

function makeStepCheckExpression(limit: number, expr: AstNode): AstNode {
  return {
    type: "SequenceExpression",
    expressions: [makeStepCheckCall(limit), expr],
  };
}

function instrumentParamDefaults(params: AstNode[] | undefined, maxSteps: number): void {
  if (!Array.isArray(params)) return;
  const guardPattern = (pat: AstNode | null | undefined): void => {
    if (!pat || typeof pat !== "object") return;
    if (pat.type === "AssignmentPattern") {
      const right = pat.right as AstNode | undefined;
      if (right && right.type !== "Literal") {
        pat.right = makeStepCheckExpression(maxSteps, right);
      }
      guardPattern(pat.left as AstNode | undefined);
      return;
    }
    if (pat.type === "ArrayPattern") {
      for (const el of (pat.elements as Array<AstNode | null>) ?? []) guardPattern(el);
      return;
    }
    if (pat.type === "ObjectPattern") {
      for (const prop of (pat.properties as AstNode[]) ?? []) {
        if (prop.type === "Property") guardPattern(prop.value as AstNode | undefined);
        else if (prop.type === "RestElement") guardPattern(prop.argument as AstNode | undefined);
      }
      return;
    }
    if (pat.type === "RestElement") {
      guardPattern(pat.argument as AstNode | undefined);
    }
  };
  for (const p of params) guardPattern(p);
}

/**
 * Deterministically instruments every loop, function entry, and non-literal default parameter
 * initializer in the AST with `++__budget.steps > maxSteps` checks so runaway loops or recursion
 * (including default-parameter recursion `const f = (a = f()) => 0`) terminate deterministically.
 */
export function injectStepGuard(ast: AstNode, maxSteps: number = STATE_LIMITS.maxExecutionSteps): AstNode {
  const walk = (node: AstNode | null | undefined): void => {
    if (!node || typeof node !== "object") return;

    // First recurse into children
    for (const [key, val] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end") continue;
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

    if (node.type === "ForStatement" || node.type === "ForOfStatement" || node.type === "ForInStatement") {
      const body = node.body as AstNode;
      if (body.type === "BlockStatement") {
        (body.body as AstNode[]).unshift(makeStepCheckStatement(maxSteps));
      } else {
        node.body = {
          type: "BlockStatement",
          body: [makeStepCheckStatement(maxSteps), body],
        };
      }
      return;
    }

    if (
      node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression"
    ) {
      instrumentParamDefaults(node.params as AstNode[] | undefined, maxSteps);
      const body = node.body as AstNode;
      if (body.type === "BlockStatement") {
        (body.body as AstNode[]).unshift(makeStepCheckStatement(maxSteps));
      } else {
        node.expression = false;
        node.body = {
          type: "BlockStatement",
          body: [
            makeStepCheckStatement(maxSteps),
            {
              type: "ReturnStatement",
              argument: body,
            },
          ],
        };
      }
    }
  };

  walk(ast);
  return ast;
}
