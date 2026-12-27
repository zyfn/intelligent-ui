import { STATE_LIMITS } from "@intelligent-ui/protocol";
import type { AstNode } from "./ast-guard.js";

function makeStepCheckStatement(limit: number): AstNode {
  return {
    type: "IfStatement",
    test: {
      type: "BinaryExpression",
      operator: ">",
      left: {
        type: "UpdateExpression",
        operator: "++",
        prefix: true,
        argument: {
          type: "MemberExpression",
          object: { type: "Identifier", name: "__budget" },
          property: { type: "Identifier", name: "steps" },
          computed: false,
          optional: false,
        },
      },
      right: { type: "Literal", value: limit, raw: String(limit) },
    },
    consequent: {
      type: "ExpressionStatement",
      expression: {
        type: "CallExpression",
        callee: {
          type: "MemberExpression",
          object: { type: "Identifier", name: "__budget" },
          property: { type: "Identifier", name: "abort" },
          computed: false,
          optional: false,
        },
        arguments: [],
        optional: false,
      },
    },
    alternate: null,
  };
}

/**
 * Deterministically instruments every loop and function entry in the AST with
 * `if (++__budget.steps > 50000) __budget.abort();` so native JavaScriptCore
 * terminates runaway loops or recursion in microseconds without private APIs.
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
