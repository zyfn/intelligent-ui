import type { PatchOp, RenderAnomaly, RenderAnomalyPattern } from "@intelligent-ui/protocol";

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

const KNOWN_JSX_TAG_NAMES = new Set([
  "Row",
  "Col",
  "Stack",
  "StackItem",
  "Spacer",
  "Card",
  "Grid",
  "Carousel",
  "Table",
  "Divider",
  "Title",
  "Text",
  "Badge",
  "Markdown",
  "Image",
  "Icon",
  "Loading",
  "Popover",
  "PopoverTrigger",
  "PopoverContent",
  "Button",
  "Pressable",
  "Input",
  "Textarea",
  "Checkbox",
  "RadioGroup",
  "Tabs",
  "Select",
  "Slider",
  "DatePicker",
  "Collapsible",
  "Chart",
  "Map",
  "Svg",
  "Math",
  "Progress",
  "Timeline",
  "ProductCard",
  "TransportCard",
  "Price",
  "WeatherCard",
  "FollowUpBar",
]);

const IGNORED_PROP_KEYS = new Set([
  "onClick",
  "onChange",
  "onOpenChange",
  "onMarkerClick",
  "action",
  "src",
  "url",
]);

function hasRawJsxLeak(raw: string): boolean {
  if (!raw.includes("<")) return false;
  const stripped = raw.replace(FENCED_CODE_RE, " ").replace(INLINE_CODE_RE, " ");
  RAW_PASCAL_JSX_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = RAW_PASCAL_JSX_RE.exec(stripped)) !== null) {
    if (KNOWN_JSX_TAG_NAMES.has(match[1]!)) return true;
  }
  return false;
}

function classify(raw: string, checkRawJsx: boolean): RenderAnomalyPattern | null {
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
  if (checkRawJsx && hasRawJsxLeak(raw)) {
    return "raw_jsx_leak";
  }
  return null;
}

function scanValue(
  nodeId: number,
  propPath: string | undefined,
  val: unknown,
  out: RenderAnomaly[],
  checkRawJsx: boolean,
  depth = 0
): void {
  if (depth > 6 || out.length >= 32 || val === null || val === undefined) return;
  if (typeof val === "number") {
    if (Number.isNaN(val)) {
      out.push({ nodeId, ...(propPath ? { prop: propPath } : {}), value: "NaN", pattern: "NaN" });
    } else if (!Number.isFinite(val)) {
      out.push({ nodeId, ...(propPath ? { prop: propPath } : {}), value: String(val), pattern: "Infinity" });
    }
    return;
  }
  if (typeof val === "string") {
    const pattern = classify(val, checkRawJsx);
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
      scanValue(nodeId, propPath ? `${propPath}[${i}]` : `[${i}]`, val[i], out, false, depth + 1);
    }
    return;
  }
  if (typeof val === "object") {
    const record = val as Record<string, unknown>;
    if (typeof record.$cb === "number" && Object.keys(record).length === 1) return;
    for (const [k, v] of Object.entries(record)) {
      if (out.length >= 32) break;
      if (IGNORED_PROP_KEYS.has(k)) continue;
      scanValue(nodeId, propPath ? `${propPath}.${k}` : k, v, out, false, depth + 1);
    }
  }
}

export function scanPatchOpAnomalies(ops: readonly PatchOp[]): RenderAnomaly[] {
  const anomalies: RenderAnomaly[] = [];
  for (const op of ops) {
    if (anomalies.length >= 32) break;
    if (op[0] === 2 || op[0] === 6) {
      scanValue(op[1], undefined, op[2], anomalies, true);
    } else if (op[0] === 5 && !IGNORED_PROP_KEYS.has(op[2])) {
      scanValue(op[1], op[2], op[3], anomalies, false);
    }
  }
  return anomalies;
}
