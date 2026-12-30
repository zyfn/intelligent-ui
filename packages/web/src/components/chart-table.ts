import type { WebRenderConfig } from "./index.js";
import { contrastingLabel } from "../core/semantic-ink.js";
import { resolveSemanticColor, type WebThemeTokens } from "../core/index.js";
import type { PropValue, VirtualElementNode } from "@intelligent-ui/protocol";

export type VNodeCreateElement<TNode> = (
  tag: string,
  props: Record<string, unknown> | null,
  ...children: (TNode | string | null | undefined)[]
) => TNode;

function str(v: PropValue | undefined, fallback = ""): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return fallback;
}

function bool(v: PropValue | undefined, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function safeTextAlign(raw: PropValue | undefined): "left" | "center" | "right" {
  switch (str(raw).toLowerCase()) {
    case "center":
      return "center";
    case "end":
    case "right":
      return "right";
    default:
      return "left";
  }
}

const SAFE_CSS_COLOR_RE =
  /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*[\d.%\s,/]+\)|hsla?\(\s*[\d.%\s,/a-z]+\)|var\(--[a-zA-Z0-9_-]+\)|[a-z]{3,20})$/i;

const SEMANTIC_CHART_COLORS = new Set(["danger", "warning", "success", "info", "discovery", "highlight", "secondary", "tertiary", "primary"]);

function safeCssColor(raw: PropValue | undefined, fallback: string, tokens?: WebThemeTokens): string {
  const s = str(raw).trim();
  if (!s) return fallback;
  const lower = s.toLowerCase();
  if (tokens && SEMANTIC_CHART_COLORS.has(lower)) {
    return lower === "primary" ? tokens.accentColor : resolveSemanticColor(lower, tokens);
  }
  if (!SAFE_CSS_COLOR_RE.test(s)) return fallback;
  return s;
}

function tabularValue(raw: string) {
  // Keep measures intact, while letting natural prose and identifiers flow.
  return (
    raw.length <= 28 &&
    /^(?:(?:[+\-−]?\p{Sc}?\s*\d[\d,.]*)(?:%|‰|°[CF]|\/[\p{L}]{1,6}|\s?(?:kg|mL|km|m²))?|\d{1,2}:\d{2}(?:\s*[–→—-]\s*\d{1,2}:\d{2})?|\d{4}-\d{2}-\d{2})$/u.test(
      raw.trim(),
    )
  );
}

export function renderTableElement<TNode>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens,
): TNode {
  const records = (value: PropValue | undefined) =>
    Array.isArray(value)
      ? value.filter((v): v is Record<string, PropValue> => v !== null && typeof v === "object" && !Array.isArray(v))
      : [];
  const cols = records(el.props.columns);
  const rows = records(el.props.rows);
  const vertical = bool(el.props.stickyHeader) && rows.length > 6;
  const gridLine = "0.5px solid " + tokens.tableGridColor;
  const first = str(cols[0]?.key);
  const canPin =
    cols.length >= 3 &&
    first !== "" &&
    [str(cols[0]?.label, first), ...rows.map((r) => str(r[first]))].every(
      (cell) => Array.from(cell).length <= 10,
    );
  function cell(col: Record<string, PropValue>, index: number, row?: Record<string, PropValue>) {
    const header = !row;
    const pinned = index === 0 && canPin;
    const label = header ? str(col.label, str(col.key)) : str(row[str(col.key)]);
    const atomic = tabularValue(label);
    const words = label.replace(/<br\s*\/?>/gi, "\n");
    const isHeading = header || (index === 0 && cols.length > 1);
    const style: Record<string, unknown> = {
      textAlign: safeTextAlign(col.align),
      padding: cols.length > 4 ? "9px 8px" : "10px 11px",
      verticalAlign: "top",
      fontVariantNumeric: "tabular-nums",
      color: header ? tokens.textSecondary : tokens.textPrimary,
      fontWeight: header ? 600 : isHeading ? 500 : 400,
      lineHeight: 1.45,
      borderBottom: header || bool(el.props.dividers, true) ? gridLine : "none",
      whiteSpace: atomic ? "nowrap" : "pre-line",
      overflowWrap: atomic ? "normal" : "anywhere",
      maxWidth: pinned ? "6.5em" : "17em",
      minWidth: atomic ? "max-content" : pinned ? "4.5em" : Array.from(label).length >= 5 ? "6em" : "3em",
      background: header ? tokens.tableHeaderSurface : tokens.cardSurface,
    };
    if (pinned || (header && vertical)) {
      style.position = "sticky";
      style.zIndex = header ? (pinned ? 3 : 2) : 1;
      if (pinned) {
        style.insetInlineStart = 0;
        style.borderInlineEnd = gridLine;
      }
      if (header && vertical) style.top = 0;
    }
    return h(
      isHeading ? "th" : "td",
      { key: "c-" + index, scope: header ? "col" : isHeading ? "row" : undefined, style },
      words,
    );
  }
  return h(
    "div",
    {
      key,
      "data-iui": "table",
      tabIndex: 0,
      style: {
        overflowX: "auto",
        overflowY: vertical ? "auto" : "hidden",
        maxHeight: vertical ? "320px" : undefined,
        boxSizing: "border-box",
        minWidth: 0,
        borderRadius: tokens.radiusTable + "px",
        background: tokens.cardSurface,
        border: gridLine,
        width: "100%",
      },
    },
    h(
      "table",
      { style: { width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: tokens.captionSize + "px" } },
      h("thead", null, h("tr", null, ...cols.map((c, i) => cell(c, i)))),
      h(
        "tbody",
        null,
        ...(rows.length
          ? rows.map((r, i) => h("tr", { key: "r-" + i }, ...cols.map((c, j) => cell(c, j, r))))
          : [
              h(
                "tr",
                { key: "empty" },
                h(
                  "td",
                  { colSpan: Math.max(1, cols.length), style: { padding: "12px", color: tokens.textSecondary } },
                  str(el.props.emptyLabel, "—"),
                ),
              ),
            ]),
      ),
    ),
  );
}

interface ChartSeriesDef {
  readonly type: string;
  readonly dataKey: string;
  readonly label: string;
  readonly color: string;
}

function scalar(value: PropValue | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

// Native disclosure works for both DOM hosts and exported markup. Use only
// the plotted columns and source values, keeping repeated categories and
// gaps. Dense cells inherit common styles rather than repeating a card theme.
function chartValues<TNode>(
  rows: Record<string, PropValue>[], series: ChartSeriesDef[], xAxis: string,
  prefix: string, suffix: string, id: number, h: VNodeCreateElement<TNode>, tokens: WebThemeTokens,
  labels: WebRenderConfig["chartLabels"],
): TNode | null {
  if (!rows.length || !series.length) return null;
  const show = (labels?.view ?? "View data") + " (" + rows.length + ")";
  let missing = false;
  const cellPad = "6px 0";
  const category = {
    position: "sticky", insetInlineStart: 0, background: tokens.cardSurface, textAlign: "start",
    maxWidth: "8em", whiteSpace: "normal", overflowWrap: "anywhere", fontWeight: 500, padding: cellPad,
  };
  const currency = /^\p{Sc}$/u.test(prefix);
  const body = rows.map((row, index) =>
    h("tr", { key: index, style: { borderTop: `0.5px solid ${tokens.tableGridColor}` } },
      h("th", { scope: "row", style: category }, str(row[xAxis], String(index + 1)) || "—"),
      ...series.map((field, offset) => {
        const value = scalar(row[field.dataKey]);
        if (value === undefined) {
          missing = true;
          return h("td", { key: offset, style: { padding: cellPad } }, "—");
        }
        const digits = String(Math.abs(value));
        const amount = currency && /^\d+\.\d$/.test(digits) ? digits + "0" : digits;
        return h("td", { key: offset, style: { padding: cellPad } }, (value < 0 ? "−" : "") + prefix + amount + suffix);
      }),
    )
  );
  return h("details", { key: "values", "data-iui": "chart-values", "data-chart-id": String(id),
    style: { minWidth: 0, fontSize: `${tokens.microSize + 1}px`, color: tokens.textSecondary } },
    h("summary", {
      style: {
        cursor: "pointer",
        color: tokens.textTertiary,
        fontWeight: 500,
        padding: "4px 0",
        userSelect: "none",
      },
    }, show),
    h("div", { style: { marginTop: "6px", maxHeight: "20em", overflow: "auto", overscrollBehavior: "contain" },
      tabIndex: 0, role: "region", "aria-label": labels?.data ?? "Chart data" },
      h("table", { style: { borderCollapse: "collapse", width: "100%", textAlign: "end",
        fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", background: tokens.cardSurface } },
        h("thead", { style: { position: "sticky", top: 0, zIndex: 1, background: tokens.tableHeaderSurface, borderBottom: `0.5px solid ${tokens.tableGridColor}` } },
          h("tr", {}, h("th", { scope: "col", style: { ...category, background: tokens.tableHeaderSurface } }, labels?.category ?? "Category"),
            ...series.map((field,i) => h("th", { key: i, scope: "col", style: { padding: "6px 0 6px 10px" } }, field.label)))),
        h("tbody", {}, ...body))),
    missing ? h("div", { style: { color: tokens.textSecondary, paddingTop: "6px" } },
      labels?.missing ?? "A dash means no value. Zeros are shown explicitly.") : null);
}

// Positive and negative stacks have independent baselines. A missing sample
// is a hole, never a zero or a connecting line across an unknown interval.
function domain(data: Record<string, PropValue>[], series: ChartSeriesDef[], stacked: boolean) {
  // Scale geometry before summing or subtracting. Even two individually
  // finite values of opposite sign may overflow a raw max - min.
  let unit = 0;
  for (const row of data) for (const s of series) unit = Math.max(unit, Math.abs(scalar(row[s.dataKey]) ?? 0));
  unit ||= 1;
  let high = 0,
    low = 0;
  for (const row of data) {
    let pos = 0, neg = 0, areaPos = 0, areaNeg = 0;
    for (const s of series) {
      const raw = scalar(row[s.dataKey]);
      if (raw === undefined) continue;
      const v = raw / unit;
      if (s.type === "bar" && stacked) {
        if (v < 0) neg += v;
        else pos += v;
      } else if (s.type === "area" && stacked) {
        if (v < 0) areaNeg += v;
        else areaPos += v;
      } else {
        low = Math.min(low, v);
        high = Math.max(high, v);
      }
    }
    low = Math.min(low, neg, areaNeg);
    high = Math.max(high, pos, areaPos);
  }
  if (high === low) high = low + 1;
  return { low, high, unit };
}

export function renderChartElement<TNode>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens,
  labels?: WebRenderConfig["chartLabels"],
): TNode {
  const isRecord = (row: PropValue): row is Record<string, PropValue> =>
    !!row && typeof row === "object" && !Array.isArray(row);
  // A malformed observation is still a gap in the series. Preserve the
  // original position so the chart and the readable values agree.
  const data: Record<string, PropValue>[] = Array.isArray(el.props.data)
    ? el.props.data.map(row => isRecord(row) ? row : {})
    : [];
  const xAxis = str(el.props.xAxis, "x");
  const layout = str(el.props.layout) === "horizontal" ? "horizontal" : "vertical";
  const stacked = bool(el.props.stacked);
  const showValueLabels = bool(el.props.showValueLabels);
  const prefix = str(el.props.valuePrefix);
  const suffix = str(el.props.valueSuffix);
  const rawSeries = Array.isArray(el.props.series) ? el.props.series.filter(isRecord) : [];
  const palette = tokens.chartPalette.length > 0 ? tokens.chartPalette : [tokens.accentColor];
  const series: ChartSeriesDef[] = rawSeries.map((s, idx) => ({
    type: str(s.type, "bar").toLowerCase(),
    dataKey: str(s.dataKey),
    label: str(s.label, str(s.dataKey)),
    color: safeCssColor(s.color, palette[idx % palette.length] ?? tokens.accentColor, tokens),
  }));

  const types = series.map((s) => s.type);
  const isCurrency = /^\p{Sc}$/u.test(prefix);
  const fmt = (v: number): string => {
    if (!Number.isFinite(v)) return "—";
    const abs = Math.abs(v);
    const number =
      abs !== 0 && (abs < 0.001 || abs >= 1e12)
        ? abs.toExponential(3)
        : isCurrency && !Number.isInteger(abs)
          ? abs.toFixed(abs === Number(abs.toFixed(2)) ? 2 : 4)
          : String(Number(abs.toPrecision(12)));
    return (v < 0 ? "−" : "") + prefix + number + suffix;
  };

  const contentNodes: TNode[] = [];

  const bars = series.filter((s) => s.type === "bar");
  const { low, high, unit } = domain(data, series, stacked);
  const span = high - low;
  const zero = -low / span;
  const axis = {
    position: "absolute",
    insetBlock: 0,
    left: zero * 100 + "%",
    width: "1px",
    background: tokens.textTertiary,
  };
  const slice = series.find((s) => s.type === "pie");
  if (slice && series.length === 1) {
    const entries = data.flatMap((row, i) => {
      const n = scalar(row[slice.dataKey]);
      return n !== undefined && n > 0
        ? [{ value: n, label: str(row[xAxis], String(i + 1)), color: palette[i % palette.length]! }]
        : [];
    });
    const scaledTotal = entries.reduce((sum, d) => sum + d.value / unit, 0);
    const total = entries.reduce((sum, d) => sum + d.value, 0);
    const ratios = entries.map(
      ({ value }) => (Number.isFinite(total) ? value / total : value / unit / scaledTotal) * 100,
    );
    // Largest remainders give a total of exactly 100 across rounded labels.
    const percents = ratios.map(Math.floor);
    const remainders = ratios
      .map((value, i) => ({ i, fraction: value - percents[i]! }))
      .sort((a, b) => b.fraction - a.fraction);
    for (const { i } of remainders.slice(0, Math.max(0, 100 - percents.reduce((a, b) => a + b, 0))))
      percents[i] = percents[i]! + 1;
    let offset = 0;
    const ring = entries.map((d, i) => {
      const pct = ratios[i]!;
      const part = h(
        "circle",
        {
          key: "part-" + i,
          cx: 60,
          cy: 60,
          r: 47,
          fill: "none",
          pathLength: 100,
          stroke: d.color,
          strokeWidth: 21,
          strokeDasharray: pct + " " + (100 - pct),
          strokeDashoffset: -offset,
          transform: "rotate(-90 60 60)",
        },
        h("title", {}, d.label + " " + fmt(d.value)),
      );
      offset += pct;
      return part;
    });
    contentNodes.push(
      h(
        "div",
        { key: "pie", style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "16px" } },
        h(
          "svg",
          {
            viewBox: "0 0 120 120",
            role: "img",
            "aria-label": slice.label + " " + fmt(total),
            style: { width: "min(100%,140px)", margin: "auto" },
          },
          ...ring,
          h(
            "text",
            {
              x: 60,
              y: 64,
              textAnchor: "middle",
              fill: tokens.textPrimary,
              fontSize: Math.min(12, 94 / Math.max(1, fmt(total).length)),
            },
            fmt(total),
          ),
        ),
        h(
          "div",
          { style: { display: "grid", gap: "8px", flex: "1 1 144px", fontVariantNumeric: "tabular-nums" } },
          ...entries.map((d, i) =>
            h(
              "div",
              {
                key: "key-" + i,
                style: { display: "flex", alignItems: "baseline", gap: "6px", fontSize: tokens.captionSize + "px" },
              },
              h("span", { style: { background: d.color, width: "9px", height: "9px", borderRadius: "2px" } }),
              d.label,
              h("strong", { style: { marginInlineStart: "auto" } }, fmt(d.value)),
              h("span", { style: { color: tokens.textSecondary } }, (percents[i] || "<1") + "%"),
            ),
          ),
        ),
      ),
    );
  } else if (layout === "horizontal" && bars.length > 0 && bars.length === series.length) {
    const lanes = data.map((row, i) => {
      const group = str(row[xAxis], String(i + 1));
      let pos = 0,
        neg = 0,
        total = 0;
      const pieces: TNode[] = [];
      const individual: TNode[] = [];
      for (const s of bars) {
        const raw = scalar(row[s.dataKey]);
        if (raw === undefined) continue;
        const v = raw / unit;
        total += raw;
        const start = stacked ? (v < 0 ? neg : pos) : 0;
        if (v < 0) neg += v;
        else pos += v;
        const name = group + " · " + s.label + " " + fmt(raw);
        const mark = h("div", {
          key: "bar-" + s.dataKey,
          title: name,
          role: "img",
          "aria-label": name,
          style: {
            position: "absolute",
            left: ((Math.min(start, start + v) - low) / span) * 100 + "%",
            width: (Math.abs(v) / span) * 100 + "%",
            insetBlock: 0,
            background: s.color,
            borderRadius: stacked ? "0" : "3px",
          },
        });
        if (stacked) pieces.push(mark);
        else
          individual.push(
            h(
              "div",
              { key: s.dataKey, style: { display: "flex", gap: "10px", alignItems: "center" } },
              h(
                "div",
                { style: { flex: 1, height: "12px", position: "relative", background: tokens.cardSoftSurface } },
                mark,
                h("span", { style: axis }),
              ),
              showValueLabels
                ? h(
                    "span",
                    { style: { fontVariantNumeric: "tabular-nums", minWidth: "4em", textAlign: "end" } },
                    fmt(raw),
                  )
                : null,
            ),
          );
      }
      const stack = stacked
        ? h(
            "div",
            { style: { height: "16px", position: "relative", background: tokens.cardSoftSurface } },
            ...pieces,
            h("span", { style: axis }),
          )
        : null;
      return h(
        "div",
        { key: "lane-" + i, style: { display: "grid", gap: "6px", fontSize: tokens.captionSize + "px" } },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", gap: "8px" } },
          group,
          stacked
            ? h("strong", { style: { fontVariantNumeric: "tabular-nums" } }, pieces.length ? fmt(total) : "—")
            : null,
        ),
        stack,
        ...individual,
        stacked && showValueLabels
          ? h(
              "div",
              { style: { color: tokens.textSecondary, fontSize: tokens.microSize + 1 + "px" } },
              bars
                .map((s) => {
                  const v = scalar(row[s.dataKey]);
                  return s.label + " " + (v === undefined ? "—" : fmt(v));
                })
                .join(" · "),
            )
          : null,
      );
    });
    contentNodes.push(h("div", { key: "hbar", style: { display: "grid", gap: "12px" } }, ...lanes));
  } else if (series.length > 0 && series.every((s) => s.type === "scatter")) {
    const scatterSeries = series.filter((s) => s.type === "scatter");
    const xs = data.map((r, i) => scalar(r[xAxis]) ?? i);
    const ys = data.flatMap((r) => scatterSeries.flatMap((s) => scalar(r[s.dataKey]) ?? []));
    const norm = (numbers: number[]) => {
      const scale = numbers.reduce((u, v) => Math.max(u, Math.abs(v)), 0) || 1;
      const l = numbers.reduce((m, v) => Math.min(m, v / scale), 0);
      const r = numbers.reduce((m, v) => Math.max(m, v / scale), 0);
      return (v: number) => (v / scale - l) / (r - l || 1);
    };
    const nx = norm(xs),
      ny = norm(ys);
    const dots: TNode[] = [];
    for (let sIdx = 0; sIdx < scatterSeries.length; sIdx++) {
      const s = scatterSeries[sIdx]!;
      for (let i = 0; i < data.length; i++) {
        const value = scalar(data[i]![s.dataKey]);
        if (value === undefined) continue;
        const cx = 24 + nx(xs[i]!) * 260;
        const cy = 128 - ny(value) * 110;
        const label = str(data[i]![xAxis], String(i + 1)) + " · " + s.label + " " + fmt(value);
        dots.push(
          h(
            "circle",
            {
              key: `pt-${sIdx}-${i}`,
              cx: cx.toFixed(1),
              cy: cy.toFixed(1),
              r: 4.5,
              fill: s.color,
              opacity: 0.85,
              role: "img",
              "aria-label": label,
            },
            h("title", {}, label),
          ),
        );
      }
    }
    contentNodes.push(
      h(
        "svg",
        { key: "scatter", viewBox: "0 0 300 144", style: { width: "100%", height: "160px", display: "block" } },
        h("line", {
          x1: 20,
          y1: 128 - ny(0) * 110,
          x2: 290,
          y2: 128 - ny(0) * 110,
          stroke: tokens.separatorColor,
          strokeWidth: 1,
        }),
        h("line", {
          x1: 24 + nx(0) * 260,
          y1: 14,
          x2: 24 + nx(0) * 260,
          y2: 128,
          stroke: tokens.separatorColor,
          strokeWidth: 1,
        }),
        ...dots,
      ),
    );
  } else {
    const numeric = (i: number, s: ChartSeriesDef) => scalar(data[i]?.[s.dataKey]);
    const longestValue = data.reduce(
      (width, r) =>
        bars.reduce((w, s) => {
          const value = scalar(r[s.dataKey]);
          return value === undefined ? w : Math.max(w, fmt(value).length * 6 + 6);
        }, width),
      0,
    );
    const slot = Math.max(
      52,
      248 / Math.max(1, data.length),
      (stacked ? 1 : bars.length) * (showValueLabels ? Math.max(41, longestValue) : 16),
    );
    const axisLabels = [high, (high + low) / 2, low].map((v) => fmt(v * unit));
    const gutter = Math.max(30, ...axisLabels.map((label) => label.length * 6 + 8));
    const width = Math.max(280, data.length * slot + 15 + gutter);
    const y = (v: number) => 18 + ((high - v) / span) * 126;
    const x = (i: number) => gutter + (i + 0.5) * slot;
    const baseline = y(0);
    const marks: TNode[] = [];
    const valueLabel = (i: number, s: ChartSeriesDef, v: number) =>
      str(data[i]?.[xAxis], String(i + 1)) + " · " + s.label + " " + fmt(v);
    for (const fraction of [0, 0.5, 1]) {
      const lineY = 18 + fraction * 126;
      marks.push(
        h(
          "text",
          {
            key: "y-" + fraction,
            x: gutter - 6,
            y: lineY + 3,
            fontSize: 10,
            textAnchor: "end",
            fill: tokens.textSecondary,
          },
          axisLabels[fraction * 2],
        ),
      );
      if (Math.abs(lineY - baseline) > 1)
        marks.push(
          h("line", {
            key: "grid-" + fraction,
            x1: gutter,
            x2: width - 10,
            y1: lineY,
            y2: lineY,
            stroke: tokens.tableGridColor,
            strokeDasharray: "3 3",
          }),
        );
    }
    marks.push(
      h("line", {
        key: "zero",
        x1: gutter,
        x2: width - 10,
        y1: baseline,
        y2: baseline,
        stroke: tokens.textTertiary,
        strokeWidth: 0.8,
      }),
    );
    for (let i = 0; i < data.length; i++) {
      let pos = 0,
        neg = 0;
      const barWidth = (slot * 0.72) / (stacked ? 1 : Math.max(bars.length, 1));
      for (const [j, s] of bars.entries()) {
        const raw = numeric(i, s);
        if (raw === undefined) continue;
        const v = raw / unit;
        const start = stacked ? (v < 0 ? neg : pos) : 0;
        if (v < 0) neg += v;
        else pos += v;
        const end = start + v;
        const left = x(i) - slot * 0.36 + (stacked ? 0 : j * barWidth);
        const label = valueLabel(i, s, raw);
        const height = Math.abs(y(end) - y(start));
        marks.push(
          h(
            "rect",
            {
              key: "b-" + i + "-" + j,
              x: left + 1,
              y: Math.min(y(start), y(end)),
              width: barWidth - 2,
              height,
              rx: stacked ? 0 : Math.min(4, height / 2),
              fill: s.color,
              role: "img",
              "aria-label": label,
            },
            h("title", {}, label),
          ),
        );
        if (showValueLabels && (!stacked || height > 17)) {
          marks.push(
            h(
              "text",
              {
                key: "bv-" + i + "-" + j,
                x: left + barWidth / 2,
                y: stacked ? (y(start) + y(end)) / 2 + 3 : y(v) + (v < 0 ? 12 : -5),
                fontSize: 10,
                textAnchor: "middle",
                fill: stacked ? contrastingLabel(s.color, tokens.textPrimary) : tokens.textSecondary,
              },
              fmt(raw),
            ),
          );
        }
      }
      const label = str(data[i]![xAxis], String(i + 1));
      const short = Array.from(label);
      const limit = Math.max(3, Math.floor((slot - 4) / (/[^\x00-\x7f]/u.test(label) ? 11 : 7)));
      marks.push(
        h(
          "text",
          { key: "cat-" + i, x: x(i), y: 172, textAnchor: "middle", fill: tokens.textSecondary, fontSize: 11 },
          short.length > limit ? short.slice(0, limit - 1).join("") + "…" : label,
          h("title", {}, label),
        ),
      );
    }
    const areaStacks = data.map(() => ({ positive: 0, negative: 0 }));
    for (const s of series.filter((s) => s.type === "line" || s.type === "area" || s.type === "scatter")) {
      let points: string[] = [], lower: string[] = [];
      let lastX = 0;
      function flush() {
        if (s.type !== "scatter" && points.length > 1) {
          const path = "M" + points.join(" L");
          if (s.type === "area")
            marks.push(
              h("path", {
                key: "area-" + s.dataKey + lastX,
                d: path + " L" + lower.reverse().join(" L") + " Z",
                fill: s.color,
                opacity: 0.14,
              }),
            );
          marks.push(
            h("path", {
              key: "line-" + s.dataKey + lastX,
              d: path,
              fill: "none",
              stroke: s.color,
              strokeWidth: 2.25,
              strokeLinejoin: "round",
            }),
          );
        }
        points = [];
        lower = [];
      }
      for (let i = 0; i < data.length; i++) {
        const v = numeric(i, s);
        if (v === undefined) {
          flush();
          continue;
        }
        const label = valueLabel(i, s, v);
        lastX = x(i);
        const side = v < 0 ? "negative" : "positive";
        const stack = stacked && s.type === "area" ? areaStacks[i] : undefined;
        const bottom = stack?.[side] ?? 0;
        const top = bottom + v / unit;
        if (stack) stack[side] = top;
        if (s.type === "area") lower.push(x(i) + " " + y(bottom));
        const ordinate = y(top);
        points.push(x(i) + " " + ordinate);
        marks.push(
          h(
            "circle",
            {
              key: "d-" + s.dataKey + i,
              cx: x(i),
              cy: ordinate,
              r: 3.5,
              fill: s.color,
              role: "img",
              "aria-label": label,
            },
            h("title", {}, label),
          ),
        );
        if (showValueLabels && series.length === 1)
          marks.push(
            h(
              "text",
              {
                key: "lv-" + i,
                x: x(i),
                y: ordinate - 7,
                fontSize: 11,
                textAnchor: "middle",
                fill: tokens.textPrimary,
              },
              fmt(v),
            ),
          );
      }
      flush();
    }
    contentNodes.push(
      h(
        "div",
        { key: "plot", style: { overflowX: "auto", width: "100%" } },
        h(
          "svg",
          {
            key: "vchart",
            viewBox: "0 0 " + width + " 180",
            style: { minWidth: (width > 300 ? width : 0) + "px", width: "100%", display: "block" },
          },
          ...marks,
        ),
      ),
    );
  }

  const legend =
    !slice && series.length > 0
      ? h(
          "div",
          { style: { display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" } },
          ...series.map((s, idx) =>
            h(
              "span",
              {
                key: `lg-${idx}`,
                style: {
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  fontSize: `${tokens.microSize}px`,
                  color: tokens.textSecondary,
                },
              },
              h("span", {
                style: {
                  width: "8px",
                  height: "8px",
                  borderRadius: "999px",
                  background: s.color,
                  display: "inline-block",
                },
              }),
              s.label,
            ),
          ),
        )
      : null;

  return h(
    "figure",
    {
      key,
      "data-iui": "chart",
      "data-layout": layout,
      "data-stacked": stacked ? "true" : "false",
      "data-series-types": types.join(","),
      style: {
        margin: "0",
        boxSizing: "border-box",
        color: tokens.textPrimary,
        minWidth: "0",
        width: "100%",
        padding: "12px",
        borderRadius: `${tokens.radiusCard}px`,
        background: tokens.cardSurface,
        border: `0.5px solid ${tokens.cardBorder}`,
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      },
    },
    legend,
    ...contentNodes,
    chartValues(data, series, xAxis, prefix, suffix, el.id, h, tokens, labels),
  );
}
