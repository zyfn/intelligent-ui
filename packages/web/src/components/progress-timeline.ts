import type { PropValue, VirtualElementNode } from "@intelligent-ui/protocol";
import type { WebThemeTokens } from "../core/index.js";
import type { VNodeCreateElement } from "./chart-table.js";

function str(v: PropValue | undefined, fallback = ""): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return fallback;
}

function num(v: PropValue | undefined, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function renderProgressElement<TNode>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens
): TNode {
  const maxVal = Math.max(0.0001, num(el.props.max, 100));
  const rawVal = num(el.props.value, 0);
  const clamped = Math.min(Math.max(rawVal, 0), maxVal);
  const pct = Math.round((clamped / maxVal) * 100);
  const label = str(el.props.label).trim();
  const subtext = str(el.props.subtext).trim();

  return h(
    "div",
    {
      key,
      "data-iui": "progress",
      role: "progressbar",
      "aria-valuenow": clamped,
      "aria-valuemin": 0,
      "aria-valuemax": maxVal,
      "aria-label": label || `Progress ${pct}%`,
      style: {
        width: "100%",
        boxSizing: "border-box",
        borderRadius: `${tokens.radiusCard}px`,
        padding: `${tokens.spacing.lg}px`,
        background: tokens.cardSurface,
        border: `0.5px solid ${tokens.cardBorder}`,
        display: "flex",
        flexDirection: "column",
        gap: `${tokens.spacing.sm}px`,
      },
    },
    h(
      "div",
      {
        style: {
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: `${tokens.spacing.sm}px`,
        },
      },
      h(
        "span",
        {
          style: {
            fontSize: `${tokens.captionSize}px`,
            fontWeight: 500,
            color: tokens.textPrimary,
          },
        },
        label
      ),
      h(
        "span",
        {
          style: {
            fontSize: `${tokens.numberSmSize}px`,
            fontWeight: 600,
            fontVariantNumeric: "tabular-nums",
            color: tokens.textPrimary,
          },
        },
        `${pct}%`
      )
    ),
    h(
      "div",
      {
        style: {
          width: "100%",
          height: "8px",
          borderRadius: "999px",
          background: tokens.cardSoftSurface,
          overflow: "hidden",
        },
      },
      h("div", {
        style: {
          width: `${pct}%`,
          height: "100%",
          borderRadius: "999px",
          background: tokens.accentColor,
        },
      })
    ),
    subtext
      ? h(
          "div",
          {
            style: {
              fontSize: `${tokens.microSize}px`,
              color: tokens.textSecondary,
            },
          },
          subtext
        )
      : null
  );
}

export function renderTimelineElement<TNode>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens
): TNode {
  const title = str(el.props.title).trim();
  const subtitle = str(el.props.subtitle).trim();
  const rawItems = Array.isArray(el.props.items)
    ? (el.props.items as Record<string, PropValue>[])
    : [];

  return h(
    "div",
    {
      key,
      "data-iui": "timeline",
      style: {
        width: "100%",
        boxSizing: "border-box",
        borderRadius: `${tokens.radiusCard}px`,
        padding: `${tokens.spacing.lg}px`,
        background: tokens.cardSurface,
        border: `0.5px solid ${tokens.cardBorder}`,
        display: "flex",
        flexDirection: "column",
        gap: `${tokens.spacing.md}px`,
      },
    },
    title || subtitle
      ? h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: `${tokens.spacing.xs}px` } },
          title
            ? h(
                "div",
                {
                  style: {
                    fontSize: `${tokens.title3Size}px`,
                    fontWeight: 600,
                    color: tokens.textPrimary,
                  },
                },
                title
              )
            : null,
          subtitle
            ? h(
                "div",
                {
                  style: {
                    fontSize: `${tokens.captionSize}px`,
                    color: tokens.textSecondary,
                  },
                },
                subtitle
              )
            : null
        )
      : null,
    h(
      "div",
      { style: { display: "flex", flexDirection: "column" } },
      ...rawItems.map((item, idx) => {
        const itemTitle = str(item.title).trim();
        const timeLabel = str(item.time).trim() || str(item.step).trim();
        const itemSub = str(item.subtitle).trim();
        const itemDesc = str(item.description).trim();
        const tags = Array.isArray(item.tags)
          ? item.tags.map((t) => str(t).trim()).filter(Boolean).slice(0, 3)
          : [];
        const isLast = idx === rawItems.length - 1;

        return h(
          "div",
          {
            key: `tl-${idx}`,
            style: {
              display: "flex",
              alignItems: "stretch",
              gap: `${tokens.spacing.md}px`,
            },
          },
          h(
            "div",
            {
              style: {
                width: "20px",
                flexShrink: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
              },
            },
            timeLabel
              ? h("span", {
                  style: {
                    width: "8px",
                    height: "8px",
                    boxSizing: "border-box",
                    borderRadius: "999px",
                    border: `1.5px solid ${tokens.textPrimary}`,
                    background: "transparent",
                    marginTop: "6px",
                    flexShrink: 0,
                  },
                })
              : h(
                  "span",
                  {
                    style: {
                      width: "20px",
                      height: "20px",
                      boxSizing: "border-box",
                      borderRadius: "999px",
                      border: `1.2px solid ${tokens.cardBorder}`,
                      background: "transparent",
                      color: tokens.textPrimary,
                      fontSize: `${tokens.microSize}px`,
                      fontWeight: 600,
                      fontVariantNumeric: "tabular-nums",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    },
                  },
                  String(idx + 1)
                ),
            !isLast
              ? h("span", {
                  style: {
                    width: "1.5px",
                    flex: "1 1 auto",
                    background: tokens.textTertiary,
                    opacity: 0.32,
                    borderRadius: "999px",
                    marginTop: "4px",
                  },
                })
              : null
          ),
          h(
            "div",
            {
              style: {
                flex: "1 1 0%",
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                gap: `${tokens.spacing.xs}px`,
                paddingBottom: isLast ? "0" : `${tokens.spacing.lg}px`,
              },
            },
            h(
              "div",
              {
                style: {
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "baseline",
                  gap: `${tokens.spacing.sm}px`,
                },
              },
              h(
                "span",
                {
                  style: {
                    fontSize: `${tokens.bodySize}px`,
                    fontWeight: 600,
                    color: tokens.textPrimary,
                  },
                },
                itemTitle
              ),
              timeLabel
                ? h(
                    "span",
                    {
                      style: {
                        fontSize: `${tokens.captionSize}px`,
                        fontWeight: 500,
                        fontVariantNumeric: "tabular-nums",
                        color: tokens.textSecondary,
                      },
                    },
                    timeLabel
                  )
                : null
            ),
            itemSub
              ? h(
                  "div",
                  { style: { fontSize: `${tokens.microSize}px`, color: tokens.textTertiary } },
                  itemSub
                )
              : null,
            itemDesc
              ? h(
                  "div",
                  { style: { fontSize: `${tokens.captionSize}px`, color: tokens.textSecondary } },
                  itemDesc
                )
              : null,
            tags.length > 0
              ? h(
                  "div",
                  {
                    style: {
                      display: "flex",
                      flexWrap: "wrap",
                      gap: `${tokens.spacing.xs}px`,
                      marginTop: "2px",
                    },
                  },
                  ...tags.map((tag, tIdx) =>
                    h(
                      "span",
                      {
                        key: `tag-${tIdx}`,
                        style: {
                          fontSize: `${tokens.microSize}px`,
                          color: tokens.textSecondary,
                          background: tokens.cardSoftSurface,
                          borderRadius: "999px",
                          padding: "2px 8px",
                        },
                      },
                      tag
                    )
                  )
                )
              : null
          )
        );
      })
    )
  );
}
