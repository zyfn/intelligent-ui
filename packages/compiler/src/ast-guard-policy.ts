export const FORBIDDEN_IDENTIFIERS: ReadonlySet<string> = new Set([
  "eval",
  "Function",
  "AsyncFunction",
  "GeneratorFunction",
  "AsyncGeneratorFunction",
  "RegExp",
  "Symbol",
  "constructor",
  "__proto__",
  "prototype",
  "__iui",
  "require",
  "module",
  "exports",
  "process",
  "global",
  "globalThis",
  "window",
  "self",
  "document",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "Worker",
  "SharedWorker",
  "Proxy",
  "Reflect",
  "setTimeout",
  "setInterval",
  "setImmediate",
  "queueMicrotask",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "navigator",
  "location",
  "__IUI_SANDBOX__",
  "__budget",
]);

export const FORBIDDEN_PROPERTIES: ReadonlySet<string> = new Set([
  "__proto__",
  "prototype",
  "constructor",
]);

export const SVG_ALLOWED_ATTRS: ReadonlySet<string> = new Set([
  "key",
  "d",
  "x",
  "y",
  "width",
  "height",
  "rx",
  "ry",
  "cx",
  "cy",
  "r",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "fill",
  "fillOpacity",
  "fill-opacity",
  "stroke",
  "strokeWidth",
  "stroke-width",
  "strokeDasharray",
  "stroke-dasharray",
  "strokeLinecap",
  "stroke-linecap",
  "strokeLinejoin",
  "stroke-linejoin",
  "opacity",
  "fontSize",
  "font-size",
  "fontWeight",
  "font-weight",
  "textAnchor",
  "text-anchor",
  "dominantBaseline",
  "dominant-baseline",
  "transform",
]);

export const FORBIDDEN_NODE_TYPES: ReadonlySet<string> = new Set([
  "ImportDeclaration",
  "ImportExpression",
  "ExportAllDeclaration",
  "WhileStatement",
  "DoWhileStatement",
  "WithStatement",
  "DebuggerStatement",
  "LabeledStatement",
  "ClassDeclaration",
  "ClassExpression",
  "ThisExpression",
  "Super",
  "MetaProperty",
  "AwaitExpression",
  "YieldExpression",
]);

export const INTERNAL_ACTION_TYPES: ReadonlySet<string> = new Set(["open_url"]);
export const INTERNAL_MAP_MARKER_KEYS: ReadonlySet<string> = new Set(["image", "imageUrl", "url"]);
export const INTERNAL_RUNTIME_IDENTIFIERS: ReadonlySet<string> = new Set(["useComponentResult"]);

interface PolicyAstNode {
  type: string;
  [key: string]: unknown;
}

export function extractStaticPropertyKey(prop: PolicyAstNode | null | undefined): string | null {
  if (!prop || prop.type !== "Property") return null;
  const key = prop.key as PolicyAstNode | undefined;
  if (!prop.computed && key?.type === "Identifier") return String(key.name);
  if (key?.type === "Literal" && typeof key.value === "string") return key.value;
  return null;
}

export function extractStaticString(node: PolicyAstNode | null | undefined): string | null {
  if (!node || typeof node !== "object") return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral") {
    const exprs = (node.expressions as PolicyAstNode[]) ?? [];
    const quasis = (node.quasis as Array<{ value?: { cooked?: string; raw?: string } }>) ?? [];
    if (exprs.length === 0 && quasis.length === 1) {
      return quasis[0]?.value?.cooked ?? quasis[0]?.value?.raw ?? null;
    }
  }
  return null;
}

export function findDisallowedLlmAction(
  node: PolicyAstNode | null | undefined
): { readonly actionType: string; readonly node: PolicyAstNode } | null {
  if (!node || typeof node !== "object") return null;
  if (node.type === "JSXExpressionContainer") {
    return findDisallowedLlmAction(node.expression as PolicyAstNode);
  }
  if (node.type === "ConditionalExpression") {
    return (
      findDisallowedLlmAction(node.consequent as PolicyAstNode) ??
      findDisallowedLlmAction(node.alternate as PolicyAstNode)
    );
  }
  if (node.type === "ObjectExpression") {
    const props = (node.properties as PolicyAstNode[]) ?? [];
    for (const prop of props) {
      const k = extractStaticPropertyKey(prop);
      if (k === "type") {
        const s = extractStaticString(prop.value as PolicyAstNode);
        const norm = s ? s.trim().toLowerCase() : "";
        if (norm && INTERNAL_ACTION_TYPES.has(norm)) {
          return { actionType: norm, node: prop };
        }
      }
    }
    for (const prop of props) {
      if (extractStaticPropertyKey(prop) === "fallbackAction") {
        const nested = findDisallowedLlmAction(prop.value as PolicyAstNode);
        if (nested) return nested;
      }
    }
  }
  return null;
}

export function isDisallowedLlmActionObjectWithPayload(
  node: PolicyAstNode | null | undefined
): { readonly actionType: string; readonly node: PolicyAstNode } | null {
  if (!node || node.type !== "ObjectExpression") return null;
  const props = (node.properties as PolicyAstNode[]) ?? [];
  let hasPayload = false;
  let disallowedType: string | null = null;
  for (const prop of props) {
    const k = extractStaticPropertyKey(prop);
    if (k === "payload") hasPayload = true;
    if (k === "type") {
      const s = extractStaticString(prop.value as PolicyAstNode);
      const norm = s ? s.trim().toLowerCase() : "";
      if (norm && INTERNAL_ACTION_TYPES.has(norm)) disallowedType = norm;
    }
  }
  return disallowedType && hasPayload ? { actionType: disallowedType, node } : null;
}

export function enforceMapMarkersPolicy(
  attrValue: PolicyAstNode,
  strip: boolean,
  onVisitValue: (node: PolicyAstNode) => void,
  onStripWarning: (key: string, node: PolicyAstNode) => void,
  onReject: (key: string, node: PolicyAstNode) => never
): void {
  const expr =
    attrValue.type === "JSXExpressionContainer"
      ? (attrValue.expression as PolicyAstNode)
      : attrValue;
  if (!expr || expr.type !== "ArrayExpression") return;
  for (const elem of (expr.elements as (PolicyAstNode | null)[]) ?? []) {
    if (!elem || elem.type !== "ObjectExpression") continue;
    const propsList = (elem.properties as PolicyAstNode[]) ?? [];
    const keptProps: PolicyAstNode[] = [];
    for (const p of propsList) {
      const key = extractStaticPropertyKey(p);
      if (key && INTERNAL_MAP_MARKER_KEYS.has(key)) {
        if (strip) {
          onVisitValue(p.value as PolicyAstNode);
          onStripWarning(key, p);
          continue;
        }
        onReject(key, p);
      }
      keptProps.push(p);
    }
    if (keptProps.length !== propsList.length) {
      elem.properties = keptProps;
    }
  }
}
