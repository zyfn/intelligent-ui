import type { VirtualNodeStore } from "./node-store.js";
import { PRIMITIVES } from "./primitives.js";
import type { PatchOp, PropValue, RenderAnomaly, RenderAnomalyPattern } from "./types.js";

const STANDALONE_NAN_RE = /(?:^|[^A-Za-z])NaN(?![A-Za-z])/;
const NEGATIVE_INFINITY_RE = /(?:^|[^A-Za-z0-9])-Infinity(?![A-Za-z])/;
const NUMERIC_INFINITY_RE =
  /(?:[$¥€£%+\-=/:]\s*Infinity(?![A-Za-z])|(?:^|[^A-Za-z])Infinity\s*(?:%|°|℃|℉|\/|小时|分钟|元|万|美元|日元|欧元|km\b|m\b))/;
const OBJECT_TOSTRING_RE = /\[object\s+[A-Za-z]+\]/;
const INTERPOLATED_UNDEFINED_RE =
  /(?:[$¥€£·/–—-]\s*undefined(?![A-Za-z])|(?:^|[^A-Za-z])undefined\s*(?:%|°|℃|℉|\/|·|小时|分钟|元|万|美元|日元|欧元))/;
const FENCED_CODE_RE = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
const INLINE_CODE_RE = /`[^`\n]*`/g;
const RAW_PASCAL_JSX_RE = /<([A-Z][A-Za-z0-9]*)(?=[\s/>])/g;

const STANDARD_MACRO_TAGS: readonly string[] = [
  "ProductCard",
  "TransportCard",
  "Price",
  "Timeline",
  "WeatherCard",
  "Progress",
  "FollowUpBar",
];

const DEFAULT_KNOWN_JSX_TAGS: ReadonlySet<string> = new Set([
  ...PRIMITIVES.map((p) => p.jsxName),
  ...STANDARD_MACRO_TAGS,
]);

const IGNORED_PROP_KEYS: ReadonlySet<string> = new Set([
  "onClick",
  "onChange",
  "onOpenChange",
  "onMarkerClick",
  "action",
  "html",
  "src",
  "url",
]);

export interface DetectRenderAnomaliesOptions {
  readonly extraTagNames?: readonly string[];
}

function buildKnownTagSet(extraTagNames?: readonly string[]): ReadonlySet<string> {
  if (!extraTagNames || extraTagNames.length === 0) return DEFAULT_KNOWN_JSX_TAGS;
  const merged = new Set(DEFAULT_KNOWN_JSX_TAGS);
  for (const name of extraTagNames) {
    if (/^[A-Z][A-Za-z0-9]*$/.test(name)) merged.add(name);
  }
  return merged;
}

function findLeakedJsxTag(raw: string, knownTags: ReadonlySet<string>): string | null {
  if (!raw.includes("<")) return null;
  const stripped = raw.replace(FENCED_CODE_RE, " ").replace(INLINE_CODE_RE, " ");
  RAW_PASCAL_JSX_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = RAW_PASCAL_JSX_RE.exec(stripped)) !== null) {
    const tag = match[1]!;
    if (knownTags.has(tag)) return tag;
  }
  return null;
}

function classifyStringAnomaly(
  raw: string,
  checkRawJsx: boolean,
  knownTags: ReadonlySet<string>
): RenderAnomalyPattern | null {
  if (!raw) return null;
  if (OBJECT_TOSTRING_RE.test(raw)) return "[object Object]";
  if (STANDALONE_NAN_RE.test(raw)) return "NaN";
  const trimmed = raw.trim();
  if (
    trimmed === "Infinity" ||
    trimmed === "-Infinity" ||
    NEGATIVE_INFINITY_RE.test(raw) ||
    NUMERIC_INFINITY_RE.test(raw)
  ) {
    return "Infinity";
  }
  if (trimmed === "undefined" || INTERPOLATED_UNDEFINED_RE.test(raw)) {
    return "undefined";
  }
  if (checkRawJsx && findLeakedJsxTag(raw, knownTags)) {
    return "raw_jsx_leak";
  }
  return null;
}

function scanScalarOrNested(
  nodeId: number,
  propPath: string | undefined,
  val: unknown,
  out: RenderAnomaly[],
  checkRawJsx: boolean,
  knownTags: ReadonlySet<string>,
  depth = 0
): void {
  if (depth > 6 || out.length >= 32 || val === null || val === undefined) return;
  if (typeof val === "number") {
    if (Number.isNaN(val)) {
      out.push({ nodeId, ...(propPath ? { prop: propPath } : {}), value: "NaN", pattern: "NaN" });
    } else if (!Number.isFinite(val)) {
      out.push({
        nodeId,
        ...(propPath ? { prop: propPath } : {}),
        value: String(val),
        pattern: "Infinity",
      });
    }
    return;
  }
  if (typeof val === "string") {
    const pattern = classifyStringAnomaly(val, checkRawJsx, knownTags);
    if (pattern) {
      out.push({
        nodeId,
        ...(propPath ? { prop: propPath } : {}),
        value: val.length > 120 ? val.slice(0, 120) + "…" : val,
        pattern,
      });
    }
    return;
  }
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length && i < 64 && out.length < 32; i++) {
      scanScalarOrNested(
        nodeId,
        propPath ? `${propPath}[${i}]` : `[${i}]`,
        val[i],
        out,
        false,
        knownTags,
        depth + 1
      );
    }
    return;
  }
  if (typeof val === "object") {
    const record = val as Record<string, unknown>;
    if (typeof record.$cb === "number" && Object.keys(record).length === 1) return;
    for (const [k, v] of Object.entries(record)) {
      if (out.length >= 32) break;
      if (IGNORED_PROP_KEYS.has(k)) continue;
      scanScalarOrNested(
        nodeId,
        propPath ? `${propPath}.${k}` : k,
        v,
        out,
        false,
        knownTags,
        depth + 1
      );
    }
  }
}

/**
 * Pure scanner inspecting mounted virtual tree text nodes and scalar/structured props
 * for runtime formatting accidents (`NaN`, `Infinity`, `[object Object]`, standalone `undefined`)
 * and uncompiled raw JSX tags (`raw_jsx_leak`) outside code spans/fences.
 */
export function detectRenderAnomalies(
  store: VirtualNodeStore,
  options?: DetectRenderAnomaliesOptions
): RenderAnomaly[] {
  const anomalies: RenderAnomaly[] = [];
  const visited = new Set<number>();
  const knownTags = buildKnownTagSet(options?.extraTagNames);

  const walk = (id: number, insideTextSurface: boolean): void => {
    if (visited.has(id) || anomalies.length >= 32) return;
    visited.add(id);
    const node = store.getNode(id);
    if (!node) return;

    if (node.kind === "text") {
      scanScalarOrNested(node.id, undefined, node.text, anomalies, insideTextSurface, knownTags);
      return;
    }

    const isTextSurface = node.type === "markdown" || node.type === "text";
    for (const [propKey, propVal] of Object.entries(node.props)) {
      if (anomalies.length >= 32) break;
      if (IGNORED_PROP_KEYS.has(propKey)) continue;
      scanScalarOrNested(node.id, propKey, propVal as PropValue, anomalies, false, knownTags);
    }
    for (const childId of node.children) {
      walk(childId, isTextSurface);
    }
  };

  for (const rootId of store.rootIds) {
    walk(rootId, false);
  }
  return anomalies;
}

/**
 * Lightweight anomaly scanner over raw emitted `PatchOp[]` tuples.
 */
export function detectPatchOpAnomalies(
  ops: readonly PatchOp[],
  options?: DetectRenderAnomaliesOptions
): RenderAnomaly[] {
  const anomalies: RenderAnomaly[] = [];
  const knownTags = buildKnownTagSet(options?.extraTagNames);
  for (const op of ops) {
    if (anomalies.length >= 32) break;
    if (op[0] === 2 || op[0] === 6) {
      scanScalarOrNested(op[1], undefined, op[2], anomalies, true, knownTags);
    } else if (op[0] === 5) {
      if (!IGNORED_PROP_KEYS.has(op[2])) {
        scanScalarOrNested(op[1], op[2], op[3], anomalies, false, knownTags);
      }
    }
  }
  return anomalies;
}
