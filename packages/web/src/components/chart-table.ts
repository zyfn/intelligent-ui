import type { PropValue, VirtualElementNode } from "@intelligent-ui/protocol";
import type { WebThemeTokens } from "../core/index.js";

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

function num(v: PropValue | undefined, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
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

function safeCssColor(raw: PropValue | undefined, fallback: string): string {
  const s = str(raw).trim();
  if (!s || !SAFE_CSS_COLOR_RE.test(s)) return fallback;
  return s;
}

export function renderTableElement<TNode>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens
): TNode {
  const cols = Array.isArray(el.props.columns) ? (el.props.columns as Record<string, PropValue>[]) : [];
  const rows = Array.isArray(el.props.rows) ? (el.props.rows as Record<string, PropValue>[]) : [];
  return h(
    "div",
    {
      key,
      "data-iui": "table",
      style: {
        overflowX: "auto",
        borderRadius: `${tokens.radiusTable}px`,
        background: tokens.cardSurface,
        border: `0.5px solid ${tokens.tableGridColor}`,
        width: "100%",
      },
    },
    h(
      "table",
      { style: { width: "100%", borderCollapse: "collapse", fontSize: `${tokens.captionSize + 1}px` } },
      h(
        "thead",
        null,
        h(
          "tr",
          { style: { background: tokens.tableHeaderSurface } },
          ...cols.map((c, i) =>
            h(
              "th",
              {
                key: `h-${i}`,
                style: {
                  textAlign: safeTextAlign(c.align),
                  padding: "10px 14px",
                  color: tokens.textSecondary,
                  fontWeight: 600,
                },
              },
              str(c.label, str(c.key))
            )
          )
        )
      ),
      h(
        "tbody",
        null,
        ...rows.map((r, ri) =>
          h(
            "tr",
            { key: `r-${ri}`, style: { borderTop: `0.5px solid ${tokens.tableGridColor}` } },
            ...cols.map((c, ci) =>
              h(
                "td",
                {
                  key: `d-${ri}-${ci}`,
                  style: {
                    textAlign: safeTextAlign(c.align),
                    padding: "10px 14px",
                    fontVariantNumeric: "tabular-nums",
                  },
                },
                str(r[str(c.key)])
              )
            )
          )
        )
      )
    )
  );
}

interface ChartSeriesDef {
  readonly type: string;
  readonly dataKey: string;
  readonly label: string;
  readonly color: string;
}

export function renderChartElement<TNode>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens
): TNode {
  const data = Array.isArray(el.props.data) ? (el.props.data as Record<string, PropValue>[]) : [];
  const xAxis = str(el.props.xAxis, "x");
  const orientation = str(el.props.orientation) === "horizontal" ? "horizontal" : "vertical";
  const stacked = bool(el.props.stacked);
  const showValues = bool(el.props.showValues);
  const prefix = str(el.props.valuePrefix);
  const suffix = str(el.props.valueSuffix);
  const rawSeries = Array.isArray(el.props.series) ? (el.props.series as Record<string, PropValue>[]) : [];
  const palette = tokens.chartPalette.length > 0 ? tokens.chartPalette : [tokens.accentColor];
  const series: ChartSeriesDef[] = rawSeries.map((s, idx) => ({
    type: str(s.type, "bar").toLowerCase(),
    dataKey: str(s.dataKey),
    label: str(s.label, str(s.dataKey)),
    color: safeCssColor(s.color, palette[idx % palette.length] ?? tokens.accentColor),
  }));

  const types = series.map((s) => s.type);
  const fmt = (v: number): string => `${prefix}${Number.isInteger(v) ? v : Number(v.toFixed(2))}${suffix}`;

  const contentNodes: TNode[] = [];

  if (orientation === "horizontal" && series.some((s) => s.type === "bar")) {
    const barSeries = series.filter((s) => s.type === "bar");
    const maxTotal = Math.max(
      1,
      ...data.map((row) =>
        stacked
          ? barSeries.reduce((sum, s) => sum + Math.max(0, num(row[s.dataKey], 0)), 0)
          : Math.max(...barSeries.map((s) => Math.max(0, num(row[s.dataKey], 0))), 0)
      )
    );
    const barRows = data.map((row, rIdx) => {
      const cat = str(row[xAxis], String(rIdx + 1));
      if (stacked) {
        const total = barSeries.reduce((sum, s) => sum + Math.max(0, num(row[s.dataKey], 0)), 0);
        return h(
          "div",
          {
            key: `hr-${rIdx}`,
            style: { display: "grid", gridTemplateColumns: "minmax(72px, 120px) 1fr auto", alignItems: "center", gap: "8px" },
          },
          h("span", { style: { fontSize: `${tokens.captionSize}px`, color: tokens.textPrimary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, cat),
          h(
            "div",
            { style: { display: "flex", height: "14px", borderRadius: "4px", overflow: "hidden", background: tokens.cardSoftSurface } },
            ...barSeries.map((s, sIdx) => {
              const v = Math.max(0, num(row[s.dataKey], 0));
              return h("div", {
                key: `seg-${sIdx}`,
                title: `${s.label}: ${fmt(v)}`,
                style: { width: `${(v / maxTotal) * 100}%`, background: s.color, height: "100%" },
              });
            })
          ),
          h("span", { style: { fontSize: `${tokens.microSize}px`, color: tokens.textSecondary, fontVariantNumeric: "tabular-nums" } }, fmt(total))
        );
      }
      return h(
        "div",
        { key: `hr-${rIdx}`, style: { display: "flex", flexDirection: "column", gap: "4px" } },
        h("span", { style: { fontSize: `${tokens.captionSize}px`, color: tokens.textPrimary } }, cat),
        ...barSeries.map((s, sIdx) => {
          const v = Math.max(0, num(row[s.dataKey], 0));
          return h(
            "div",
            { key: `hb-${sIdx}`, style: { display: "flex", alignItems: "center", gap: "8px" } },
            h(
              "div",
              { style: { flex: "1", height: "10px", borderRadius: "4px", background: tokens.cardSoftSurface, overflow: "hidden" } },
              h("div", { style: { width: `${(v / maxTotal) * 100}%`, height: "100%", background: s.color, borderRadius: "4px" } })
            ),
            h("span", { style: { fontSize: `${tokens.microSize}px`, color: tokens.textSecondary, fontVariantNumeric: "tabular-nums" } }, fmt(v))
          );
        })
      );
    });
    contentNodes.push(h("div", { key: "hbar", style: { display: "flex", flexDirection: "column", gap: "8px" } }, ...barRows));
  } else if (series.some((s) => s.type === "scatter")) {
    const scatterSeries = series.filter((s) => s.type === "scatter");
    const xs = data.map((r, i) => (typeof r[xAxis] === "number" ? (r[xAxis] as number) : i));
    const ys = data.flatMap((r) => scatterSeries.map((s) => num(r[s.dataKey], 0)));
    const minX = Math.min(0, ...xs);
    const maxX = Math.max(1, ...xs);
    const minY = Math.min(0, ...ys);
    const maxY = Math.max(1, ...ys);
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const dots: TNode[] = [];
    for (let sIdx = 0; sIdx < scatterSeries.length; sIdx++) {
      const s = scatterSeries[sIdx]!;
      for (let i = 0; i < data.length; i++) {
        const cx = 24 + ((xs[i]! - minX) / spanX) * 260;
        const cy = 128 - ((num(data[i]![s.dataKey], 0) - minY) / spanY) * 110;
        dots.push(
          h("circle", {
            key: `pt-${sIdx}-${i}`,
            cx: cx.toFixed(1),
            cy: cy.toFixed(1),
            r: 4.5,
            fill: s.color,
            opacity: 0.85,
          })
        );
      }
    }
    contentNodes.push(
      h(
        "svg",
        { key: "scatter", viewBox: "0 0 300 144", style: { width: "100%", height: "160px", display: "block" } },
        h("line", { x1: 20, y1: 128, x2: 290, y2: 128, stroke: tokens.separatorColor, strokeWidth: 1 }),
        h("line", { x1: 20, y1: 14, x2: 20, y2: 128, stroke: tokens.separatorColor, strokeWidth: 1 }),
        ...dots
      )
    );
  } else {
    const activeSeries = series.length > 0 ? series : [];
    const maxVal = Math.max(
      1,
      ...data.map((row) =>
        stacked
          ? activeSeries.reduce((sum, s) => sum + Math.max(0, num(row[s.dataKey], 0)), 0)
          : Math.max(...activeSeries.map((s) => Math.max(0, num(row[s.dataKey], 0))), 0)
      )
    );
    const colW = data.length > 0 ? 260 / data.length : 40;
    const svgShapes: TNode[] = [
      h("line", { key: "ax", x1: 20, y1: 122, x2: 290, y2: 122, stroke: tokens.separatorColor, strokeWidth: 1 }),
    ];
    for (let i = 0; i < data.length; i++) {
      const row = data[i]!;
      const baseX = 24 + i * colW;
      let stackOffset = 0;
      for (let sIdx = 0; sIdx < activeSeries.length; sIdx++) {
        const s = activeSeries[sIdx]!;
        const v = Math.max(0, num(row[s.dataKey], 0));
        const hPx = (v / maxVal) * 102;
        if (s.type === "bar") {
          const barW = stacked ? Math.max(8, colW * 0.62) : Math.max(5, (colW * 0.72) / Math.max(1, activeSeries.length));
          const x = stacked ? baseX + (colW - barW) / 2 : baseX + 2 + sIdx * (barW + 2);
          const y = stacked ? 122 - stackOffset - hPx : 122 - hPx;
          stackOffset += hPx;
          svgShapes.push(h("rect", { key: `b-${i}-${sIdx}`, x: x.toFixed(1), y: y.toFixed(1), width: barW.toFixed(1), height: hPx.toFixed(1), rx: 2, fill: s.color }));
        } else {
          const cx = baseX + colW / 2;
          const cy = 122 - hPx;
          svgShapes.push(h("circle", { key: `d-${i}-${sIdx}`, cx: cx.toFixed(1), cy: cy.toFixed(1), r: 3.5, fill: s.color }));
        }
      }
      svgShapes.push(
        h("text", { key: `lbl-${i}`, x: (baseX + colW / 2).toFixed(1), y: 136, textAnchor: "middle", fill: tokens.textTertiary, fontSize: 9 }, str(row[xAxis]))
      );
    }
    contentNodes.push(
      h("svg", { key: "vchart", viewBox: "0 0 300 144", style: { width: "100%", height: "160px", display: "block" } }, ...svgShapes)
    );
  }

  const legend = series.length > 0
    ? h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" } },
        ...series.map((s, idx) =>
          h(
            "span",
            { key: `lg-${idx}`, style: { display: "inline-flex", alignItems: "center", gap: "5px", fontSize: `${tokens.microSize}px`, color: tokens.textSecondary } },
            h("span", { style: { width: "8px", height: "8px", borderRadius: "999px", background: s.color, display: "inline-block" } }),
            s.label
          )
        )
      )
    : null;

  return h(
    "figure",
    {
      key,
      "data-iui": "chart",
      "data-orientation": orientation,
      "data-stacked": stacked ? "true" : "false",
      "data-series-types": types.join(","),
      style: {
        margin: "0",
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
    ...contentNodes
  );
}
