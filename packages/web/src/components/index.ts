import {
  PRIMITIVES,
  SVG_ALLOWED_TAGS,
  VirtualNodeStore,
  isCallbackHandle,
  type ActionEnvelope,
  type PropValue,
  type UIProgramPayload,
  type VirtualElementNode,
} from "@intelligent-ui/protocol";
import {
  DEFAULT_WEB_THEME_TOKENS,
  parseDeclarativeAction,
  resolvedBodyLineHeight,
  resolvedCaptionLineHeight,
  resolveHorizontalSpacing,
  resolveSemanticColor,
  resolveVerticalSpacing,
  type WebThemeTokens,
} from "../core/index.js";
import { renderChartElement, renderTableElement } from "./chart-table.js";
import { renderProgressElement, renderTimelineElement } from "./progress-timeline.js";

export type CreateElementFn<TNode = unknown> = (
  tag: string,
  props: Record<string, unknown> | null,
  ...children: (TNode | string | null | undefined)[]
) => TNode;

export interface WebRenderConfig {
  readonly tokens?: WebThemeTokens;
  readonly baseUrl?: string;
  readonly onCallback?: (callbackId: number, args: readonly PropValue[]) => void;
  readonly onAction?: (action: ActionEnvelope) => void;
  readonly onImagePreview?: (url: string, alt: string) => void;
}

export interface WebRendererContract {
  readonly supportedPrimitives: readonly string[];
  render(
    payload: UIProgramPayload,
    onCallback: (callbackId: number, args: readonly PropValue[]) => void
  ): unknown;
}

export const WEB_SUPPORTED_PRIMITIVES: readonly string[] = PRIMITIVES.map((p) => p.tag);

function str(val: PropValue | undefined, fallback = ""): string {
  return typeof val === "string" ? val : typeof val === "number" ? String(val) : fallback;
}

function num(val: PropValue | undefined, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function bool(val: PropValue | undefined, fallback = false): boolean {
  return typeof val === "boolean" ? val : fallback;
}

function resolveUrl(src: string, baseUrl?: string): string | null {
  if (!src) return null;
  try {
    const resolved = baseUrl ? new URL(src, baseUrl) : new URL(src);
    if (resolved.protocol === "https:" || resolved.protocol === "http:") {
      return resolved.toString();
    }
    return null;
  } catch {
    return src.startsWith("/") ? src : null;
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Framework-agnostic Web VNode renderer covering all 31 Core + 6 Extended = 37 pure native primitives.
 * Works directly with React (`React.createElement`), Preact (`h`), or the built-in HTML5 serializer.
 */
export function renderStoreToVNode<TNode>(
  store: VirtualNodeStore,
  h: CreateElementFn<TNode>,
  config: WebRenderConfig = {}
): TNode {
  const tokens = config.tokens ?? DEFAULT_WEB_THEME_TOKENS;

  const nodeType = (id: number): string => {
    const n = store.getNode(id);
    if (!n) return "text";
    return n.kind === "element" ? n.type : "text";
  };

  const resolveScalePx = (raw: PropValue | undefined): number | undefined => {
    switch (str(raw)) {
      case "none": return 0;
      case "xs": return tokens.spacing.xs;
      case "sm": return tokens.spacing.sm;
      case "md": return tokens.spacing.md;
      case "lg": return tokens.spacing.lg;
      case "xl": return tokens.spacing.xl;
      default: return undefined;
    }
  };

  const renderVStack = (
    childIds: readonly number[],
    align: string,
    inGrid = false,
    extraStyle: Record<string, unknown> = {},
    justify?: string,
    explicitGap?: number
  ): TNode => {
    const items = childIds.map((id, idx) => {
      const topGap =
        idx === 0
          ? 0
          : (explicitGap ?? resolveVerticalSpacing(nodeType(childIds[idx - 1]!), nodeType(id), inGrid, tokens.spacing));
      const child = renderNode(id, false, inGrid);
      return topGap > 0 ? h("div", { key: `v-${id}`, style: { marginTop: `${topGap}px` } }, child) : child;
    });
    const alignItems = align === "center" ? "center" : align === "end" ? "flex-end" : align === "stretch" ? "stretch" : "flex-start";
    const justifyMap: Record<string, string> = {
      start: "flex-start",
      center: "center",
      end: "flex-end",
      between: "space-between",
      around: "space-around",
      evenly: "space-evenly",
    };
    const justifyContent = justify ? justifyMap[justify] : undefined;
    return h("div", { style: { display: "flex", flexDirection: "column", alignItems, justifyContent, ...extraStyle } }, ...items);
  };

  const renderHStack = (el: VirtualElementNode): TNode => {
    const scrollable = bool(el.props.scrollable);
    const wrap = !scrollable && str(el.props.wrap) === "wrap";
    const explicitGap = resolveScalePx(el.props.gap);
    const explicitPad = resolveScalePx(el.props.padding);
    const hasBorder = str(el.props.border) === "subtle";
    const justifyMap: Record<string, string> = {
      start: "flex-start",
      center: "center",
      end: "flex-end",
      between: "space-between",
      around: "space-around",
      evenly: "space-evenly",
    };
    const alignMap: Record<string, string> = {
      start: "flex-start",
      center: "center",
      end: "flex-end",
      stretch: "stretch",
      baseline: "baseline",
    };
    const justifyContent = justifyMap[str(el.props.justify)] ?? "flex-start";
    const alignItems = alignMap[str(el.props.align)] ?? "center";
    const isTrack = el.children.some((cid) => {
      const c = store.getNode(cid);
      return c?.kind === "element" && c.type === "divider" && str(c.props.variant) === "dashed";
    });
    const gap =
      explicitGap ??
      (scrollable
        ? Math.max(tokens.spacing.xs, tokens.spacing.sm - 2)
        : wrap
          ? tokens.spacing.sm
          : isTrack
            ? tokens.spacing.xs
            : resolveHorizontalSpacing(
                el.children[0] ? nodeType(el.children[0]) : "text",
                el.children[1] ? nodeType(el.children[1]) : "text",
                isTrack,
                tokens.spacing
              ));
    const items = el.children.map((cid) => {
      const rendered = renderNode(cid, true, false);
      if (!scrollable) return rendered;
      return h("div", { key: `sr-${cid}`, style: { flex: "0 0 auto", minWidth: "62px" } }, rendered);
    });
    return h(
      "div",
      {
        "data-iui": "row",
        ...(scrollable ? { "data-scrollable": "true" } : {}),
        ...(hasBorder ? { "data-border": "subtle" } : {}),
        style: {
          display: "flex",
          flexDirection: "row",
          flexWrap: wrap ? "wrap" : "nowrap",
          overflowX: scrollable ? "auto" : undefined,
          padding: explicitPad !== undefined ? `${explicitPad}px` : scrollable ? `${tokens.spacing.xs}px 0` : undefined,
          border: hasBorder ? `1px solid ${tokens.cardBorder}` : undefined,
          justifyContent: scrollable ? "flex-start" : justifyContent,
          alignItems,
          gap: `${gap}px`,
          flex: bool(el.props.grow) ? "1 1 0%" : undefined,
          width: scrollable || wrap || el.props.justify || isTrack || hasBorder ? "100%" : undefined,
        },
      },
      ...items
    );
  };

  const renderElement = (el: VirtualElementNode, insideRow: boolean, insideGrid: boolean): TNode => {
    const key = `n-${el.id}`;
    switch (el.type) {
      case "row":
        return renderHStack(el);
      case "col": {
        const colPad = resolveScalePx(el.props.padding);
        const colBorder = str(el.props.border) === "subtle";
        return renderVStack(
          el.children,
          str(el.props.align, "start"),
          insideGrid,
          {
            flex: bool(el.props.grow) ? "1 1 0%" : undefined,
            width: insideRow && !bool(el.props.grow) && !colBorder ? undefined : "100%",
            padding: colPad !== undefined ? `${colPad}px` : undefined,
            border: colBorder ? `1px solid ${tokens.cardBorder}` : undefined,
          },
          str(el.props.justify) || undefined,
          resolveScalePx(el.props.gap)
        );
      }
      case "stack":
        return h(
          "div",
          { key, "data-iui": "stack", style: { position: "relative", width: bool(el.props.block) ? "100%" : undefined } },
          ...el.children.map((cid) => renderNode(cid, false, insideGrid))
        );
      case "stack-item":
        return h(
          "div",
          {
            key,
            "data-iui": "stack-item",
            "aria-hidden": bool(el.props.decorative) ? "true" : undefined,
            style: { position: "absolute", inset: "8px", pointerEvents: "none" },
          },
          ...el.children.map((cid) => renderNode(cid, false, insideGrid))
        );
      case "spacer":
        return h("div", { key, "data-iui": "spacer", style: { flex: "1 1 auto" } });
      case "card": {
        const rawVariant = str(el.props.variant, "default");
        const isSelfCardedNode = (nid: number): boolean => {
          const n = store.getNode(nid);
          if (!n || n.kind !== "element") return false;
          if (n.type === "card") return str(n.props.variant, "default") !== "clear";
          return n.type === "carousel" || n.type === "table" || n.type === "chart" || n.type === "map";
        };
        const isRedundantWrapper =
          rawVariant !== "clear" &&
          el.children.length > 0 &&
          el.children.every((cid) => {
            if (isSelfCardedNode(cid)) return true;
            const ch = store.getNode(cid);
            if (!ch || ch.kind !== "element") return false;
            return (
              (ch.type === "col" || ch.type === "row" || ch.type === "grid") &&
              str(ch.props.surface, "clear") === "clear" &&
              ch.children.length > 0 &&
              ch.children.every(isSelfCardedNode)
            );
          });
        const variant = isRedundantWrapper ? "clear" : rawVariant;
        const isDefault = variant === "default";
        const isSoft = variant === "soft";
        const cardPad =
          variant === "clear"
            ? 0
            : isSoft
              ? tokens.spacing.md
              : tokens.spacing.lg;
        const mediaInset = tokens.spacing.sm;
        const firstChildNode = el.children.length > 0 ? store.getNode(el.children[0]!) : undefined;
        const firstImgSize = firstChildNode?.kind === "element" ? str(firstChildNode.props.size) : "";
        const hasLeadingCoverMedia =
          variant !== "clear" &&
          firstChildNode?.kind === "element" &&
          firstChildNode.type === "image" &&
          (!firstImgSize || firstImgSize === "full");
        const hasLeadingSideMedia =
          variant !== "clear" &&
          !hasLeadingCoverMedia &&
          el.children.length === 1 &&
          firstChildNode?.kind === "element" &&
          firstChildNode.type === "row" &&
          str(firstChildNode.props.align) === "stretch" &&
          firstChildNode.children.length > 0 &&
          (() => {
            const firstRowChild = store.getNode(firstChildNode.children[0]!);
            return firstRowChild?.kind === "element" && firstRowChild.type === "image";
          })();
        const cardStyle: Record<string, unknown> = {
          width: "100%",
          boxSizing: "border-box",
          borderRadius: variant === "clear" ? "0" : `${tokens.radiusCard}px`,
          background: isDefault ? tokens.cardSurface : isSoft ? tokens.cardSoftSurface : "transparent",
          border: isDefault ? `0.5px solid ${tokens.cardBorder}` : "none",
          boxShadow: isDefault ? "0 2px 8px rgba(0,0,0,0.045)" : "none",
          padding: hasLeadingCoverMedia
            ? "0"
            : hasLeadingSideMedia
              ? `${mediaInset}px ${cardPad}px ${mediaInset}px ${mediaInset}px`
              : `${cardPad}px`,
          overflow: variant === "clear" ? "visible" : "hidden",
        };
        if (hasLeadingCoverMedia) {
          const restIds = el.children.slice(1);
          const bodyTop = Math.max(mediaInset, tokens.spacing.md);
          return h(
            "section",
            { key, "data-iui": "card", style: cardStyle },
            h(
              "div",
              { style: { padding: `${mediaInset}px ${mediaInset}px 0 ${mediaInset}px` } },
              renderNode(el.children[0]!, false, false)
            ),
            restIds.length > 0
              ? h("div", { style: { padding: `${bodyTop}px ${cardPad}px ${cardPad}px ${cardPad}px` } }, renderVStack(restIds, "start", false))
              : null
          );
        }
        return h("section", { key, "data-iui": "card", style: cardStyle }, renderVStack(el.children, "start", false));
      }
      case "grid": {
        const colPreset = str(el.props.columns, "md");
        const minW = colPreset === "sm" ? 76 : colPreset === "lg" ? 220 : 132;
        return h(
          "div",
          {
            key,
            "data-iui": "grid",
            style: {
              display: "grid",
              gridTemplateColumns: `repeat(auto-fit, minmax(${minW}px, 1fr))`,
              gap: `${tokens.spacing.md}px`,
              width: "100%",
            },
          },
          ...el.children.map((cid) => renderNode(cid, false, true))
        );
      }
      case "carousel":
        return h(
          "div",
          {
            key,
            "data-iui": "carousel",
            style: {
              display: "flex",
              gap: `${Math.max(10, tokens.spacing.md)}px`,
              overflowX: "auto",
              scrollSnapType: "x mandatory",
              padding: `${tokens.spacing.xs}px 0`,
            },
          },
          ...el.children.map((cid) =>
            h("div", { key: `c-${cid}`, style: { flex: "0 0 276px", scrollSnapAlign: "start", display: "flex" } }, renderNode(cid, false, false))
          )
        );
      case "table":
        return renderTableElement(el, key, h, tokens);
      case "divider": {
        const isVertical = str(el.props.orientation) === "vertical";
        const isDashed = str(el.props.variant) === "dashed";
        return h("hr", {
          key,
          "data-iui": "divider",
          style: isVertical
            ? { width: "0.5px", alignSelf: "stretch", border: "none", background: tokens.separatorColor, margin: "0" }
            : {
                flex: insideRow ? "1 1 auto" : undefined,
                width: "100%",
                border: "none",
                borderTop: isDashed ? `1px dashed ${tokens.separatorColor}` : `0.5px solid ${tokens.separatorColor}`,
                margin: "0",
              },
        });
      }
      case "title": {
        const level = Math.min(Math.max(num(el.props.level, 2), 1), 3);
        const fontSize = level === 1 ? tokens.title1Size : level === 3 ? tokens.title3Size : tokens.title2Size;
        return h(
          `h${level}`,
          {
            key,
            "data-iui": "title",
            style: { margin: "0", fontSize: `${fontSize}px`, fontWeight: 600, color: tokens.textPrimary, fontVariantNumeric: bool(el.props.tabularNums) ? "tabular-nums" : undefined },
          },
          store.collectPlainText(el.id)
        );
      }
      case "text": {
        const variant = str(el.props.variant, "body");
        const sizeMap: Record<string, number> = {
          body: tokens.bodySize,
          caption: tokens.captionSize,
          micro: tokens.microSize,
          "number-sm": tokens.numberSmSize,
          "number-md": tokens.numberMdSize,
          "number-lg": tokens.numberLgSize,
        };
        const isNum = variant.startsWith("number-");
        const style: Record<string, unknown> = {
          fontSize: `${sizeMap[variant] ?? tokens.bodySize}px`,
          fontFamily: isNum && tokens.displayNumberFontFamily ? tokens.displayNumberFontFamily : undefined,
          fontWeight: bool(el.props.strong) ? 600 : str(el.props.weight) === "bold" || isNum ? 700 : str(el.props.weight) === "semibold" ? 600 : str(el.props.weight) === "medium" ? 500 : 400,
          color: resolveSemanticColor(str(el.props.color) || undefined, tokens),
          fontStyle: bool(el.props.italic) ? "italic" : undefined,
          textDecoration: bool(el.props.strikethrough) ? "line-through" : undefined,
          fontVariantNumeric: bool(el.props.tabularNums) || isNum ? "tabular-nums" : undefined,
          lineHeight:
            variant === "body"
              ? resolvedBodyLineHeight(tokens)
              : variant === "caption"
                ? resolvedCaptionLineHeight(tokens)
                : undefined,
        };
        const hasInlineText = el.children.some((cid) => {
          const c = store.getNode(cid);
          return c?.kind === "element" && c.type === "text";
        });
        if (hasInlineText) {
          return h("span", { key, "data-iui": "text", style }, ...el.children.map((cid) => renderNode(cid, true, false)));
        }
        return h("span", { key, "data-iui": "text", style }, store.collectPlainText(el.id));
      }
      case "badge": {
        const colorName = str(el.props.color, "secondary");
        const solid = str(el.props.variant) === "solid";
        const base = resolveSemanticColor(colorName, tokens);
        return h(
          "span",
          {
            key,
            "data-iui": "badge",
            style: {
              display: "inline-flex",
              alignItems: "center",
              padding: "3px 8px",
              fontSize: `${Math.max(11, tokens.captionSize - 1)}px`,
              fontWeight: 500,
              borderRadius: bool(el.props.pill) ? "999px" : `${tokens.radiusSmall}px`,
              color: solid ? tokens.onAccentColor : colorName === "secondary" ? tokens.textSecondary : base,
              background: solid ? base : colorName === "secondary" ? tokens.cardSoftSurface : `${base}1F`,
            },
          },
          store.collectPlainText(el.id)
        );
      }
      case "markdown":
        return h(
          "div",
          {
            key,
            "data-iui": "markdown",
            style: {
              fontSize: `${tokens.bodySize}px`,
              color: tokens.textPrimary,
              lineHeight: resolvedBodyLineHeight(tokens),
            },
          },
          str(el.props.children) || store.collectPlainText(el.id)
        );
      case "button": {
        const label = str(el.props.label) || store.collectPlainText(el.id);
        const variant = str(el.props.variant, "solid");
        const colorName = str(el.props.color, "primary");
        const iconStart = str(el.props.iconStart);
        const iconEnd = str(el.props.iconEnd);
        const tint = colorName === "danger" ? tokens.dangerColor : colorName === "secondary" ? tokens.textSecondary : tokens.accentColor;
        const isBlockGhost = variant === "ghost" && bool(el.props.block);
        const cb = isCallbackHandle(el.props.onClick) ? el.props.onClick.$cb : undefined;
        const declAction = parseDeclarativeAction(el.props.action);
        const endGlyph = iconEnd === "arrow-right" ? "→" : iconEnd === "chevron-right" ? "›" : iconEnd ? "•" : "";
        return h(
          "button",
          {
            key,
            type: "button",
            "data-iui": "button",
            "data-variant": variant,
            "data-icon-start": iconStart || undefined,
            "data-icon-end": iconEnd || undefined,
            disabled: bool(el.props.disabled) || bool(el.props.loading),
            onClick: () => {
              if (cb !== undefined) config.onCallback?.(cb, []);
              else if (declAction) config.onAction?.(declAction);
            },
            style: {
              display: "inline-flex",
              alignItems: "center",
              justifyContent: isBlockGhost ? "space-between" : "center",
              textAlign: isBlockGhost ? "left" : "center",
              gap: iconStart || iconEnd ? "8px" : undefined,
              padding: isBlockGhost ? "10px 2px" : "7px 14px",
              borderRadius: bool(el.props.pill) ? "999px" : `${tokens.radiusMedium}px`,
              border: variant === "outline" ? `1px solid ${tint}` : "none",
              background: variant === "solid" ? tint : variant === "soft" ? `${tint}22` : "transparent",
              color: isBlockGhost ? tokens.textPrimary : variant === "solid" ? tokens.onAccentColor : tint,
              fontWeight: isBlockGhost ? 400 : 500,
              fontSize: `${Math.max(13, tokens.captionSize + 1)}px`,
              width: bool(el.props.block) ? "100%" : undefined,
              cursor: "pointer",
            },
          },
          iconStart ? h("span", { "aria-hidden": "true", "data-iui-icon": iconStart }, "•") : null,
          label,
          endGlyph ? h("span", { "aria-hidden": "true", style: isBlockGhost ? { color: tokens.textTertiary } : undefined }, endGlyph) : null
        );
      }
      case "pressable": {
        const cb = isCallbackHandle(el.props.onClick) ? el.props.onClick.$cb : undefined;
        const declAction = parseDeclarativeAction(el.props.action);
        return h(
          "div",
          {
            key,
            role: "button",
            "aria-label": str(el.props.ariaLabel) || undefined,
            "data-iui": "pressable",
            onClick: () => {
              if (bool(el.props.disabled)) return;
              if (cb !== undefined) config.onCallback?.(cb, []);
              else if (declAction) config.onAction?.(declAction);
            },
            style: { cursor: bool(el.props.disabled) ? "default" : "pointer" },
          },
          ...el.children.map((cid) => renderNode(cid, false, insideGrid))
        );
      }
      case "input": {
        const cb = isCallbackHandle(el.props.onChange) ? el.props.onChange.$cb : undefined;
        return h("input", {
          key,
          "data-iui": "input",
          type: str(el.props.inputType, "text"),
          value: str(el.props.value, str(el.props.defaultValue)),
          placeholder: str(el.props.placeholder),
          disabled: bool(el.props.disabled),
          onChange: (ev: { target?: { value?: string } }) => cb !== undefined && config.onCallback?.(cb, [ev.target?.value ?? ""]),
        });
      }
      case "textarea": {
        const cb = isCallbackHandle(el.props.onChange) ? el.props.onChange.$cb : undefined;
        return h("textarea", {
          key,
          "data-iui": "textarea",
          rows: num(el.props.rows, 3),
          value: str(el.props.value, str(el.props.defaultValue)),
          placeholder: str(el.props.placeholder),
          disabled: bool(el.props.disabled),
          onChange: (ev: { target?: { value?: string } }) => cb !== undefined && config.onCallback?.(cb, [ev.target?.value ?? ""]),
        });
      }
      case "checkbox": {
        const cb = isCallbackHandle(el.props.onChange) ? el.props.onChange.$cb : undefined;
        const checked = bool(el.props.checked, bool(el.props.defaultChecked));
        return h(
          "label",
          { key, "data-iui": "checkbox", style: { display: "inline-flex", alignItems: "center", gap: "8px" } },
          h("input", {
            type: "checkbox",
            checked,
            disabled: bool(el.props.disabled),
            onChange: () => cb !== undefined && config.onCallback?.(cb, [!checked]),
          }),
          h("span", { style: { textDecoration: bool(el.props.lineThrough) && checked ? "line-through" : undefined } }, str(el.props.label))
        );
      }
      case "radio-group":
      case "tabs":
      case "select": {
        const opts = Array.isArray(el.props.options) ? (el.props.options as Record<string, PropValue>[]) : [];
        const val = str(el.props.value, str(el.props.defaultValue));
        const cb = isCallbackHandle(el.props.onChange) ? el.props.onChange.$cb : undefined;
        if (el.type === "select") {
          return h(
            "select",
            {
              key,
              "data-iui": "select",
              value: val,
              disabled: bool(el.props.disabled),
              onChange: (ev: { target?: { value?: string } }) => cb !== undefined && config.onCallback?.(cb, [ev.target?.value ?? ""]),
            },
            ...opts.map((o, i) => h("option", { key: `o-${i}`, value: str(o.value) }, str(o.label, str(o.value))))
          );
        }
        return h(
          "div",
          { key, "data-iui": el.type, style: { display: "flex", gap: "6px", flexWrap: "wrap" } },
          ...opts.map((o, i) => {
            const ov = str(o.value);
            return h(
              "button",
              {
                key: `opt-${i}`,
                type: "button",
                "aria-pressed": ov === val ? "true" : "false",
                onClick: () => cb !== undefined && config.onCallback?.(cb, [ov]),
                style: {
                  padding: "6px 12px",
                  borderRadius: "999px",
                  border: `1px solid ${ov === val ? tokens.accentColor : tokens.cardBorder}`,
                  background: ov === val ? tokens.accentColor : tokens.cardSoftSurface,
                  color: ov === val ? tokens.onAccentColor : tokens.textPrimary,
                },
              },
              str(o.label, ov)
            );
          })
        );
      }
      case "slider": {
        const cb = isCallbackHandle(el.props.onChange) ? el.props.onChange.$cb : undefined;
        const marks = Array.isArray(el.props.marks) ? el.props.marks : [];
        return h(
          "div",
          { key, "data-iui": "slider", style: { width: "100%" } },
          h("input", {
            type: "range",
            min: num(el.props.min, 0),
            max: num(el.props.max, 100),
            step: num(el.props.step, 1),
            value: num(el.props.value, num(el.props.defaultValue, 0)),
            disabled: bool(el.props.disabled),
            style: { width: "100%", accentColor: tokens.accentColor },
            onChange: (ev: { target?: { value?: string } }) => cb !== undefined && config.onCallback?.(cb, [Number(ev.target?.value ?? 0)]),
          }),
          marks.length > 0
            ? h(
                "div",
                { style: { display: "flex", justifyContent: "space-between", fontSize: `${tokens.microSize}px`, color: tokens.textTertiary } },
                ...marks.map((m, i) => h("span", { key: `m-${i}` }, str(m)))
              )
            : null
        );
      }
      case "date-picker": {
        const cb = isCallbackHandle(el.props.onChange) ? el.props.onChange.$cb : undefined;
        return h("input", {
          key,
          "data-iui": "date-picker",
          type: "date",
          value: str(el.props.value, str(el.props.defaultValue)),
          min: str(el.props.min) || undefined,
          max: str(el.props.max) || undefined,
          disabled: bool(el.props.disabled),
          onChange: (ev: { target?: { value?: string } }) => cb !== undefined && config.onCallback?.(cb, [ev.target?.value ?? ""]),
        });
      }
      case "collapsible": {
        const title = str(el.props.title);
        const subtitle = str(el.props.subtitle);
        const isOpen = el.props.open !== undefined ? bool(el.props.open) : bool(el.props.defaultOpen);
        const cb = isCallbackHandle(el.props.onOpenChange) ? el.props.onOpenChange.$cb : undefined;
        return h(
          "details",
          {
            key,
            "data-iui": "collapsible",
            open: isOpen ? true : undefined,
            onToggle: cb !== undefined ? () => config.onCallback?.(cb, [!isOpen]) : undefined,
            style: { borderBottom: `1px solid ${tokens.separatorColor}`, width: "100%" },
          },
          h(
            "summary",
            { style: { cursor: "pointer", padding: `${tokens.spacing.md}px 0`, fontWeight: 600, fontSize: `${tokens.bodySize}px`, color: tokens.textPrimary } },
            title,
            subtitle ? h("div", { style: { fontSize: `${tokens.captionSize}px`, fontWeight: 400, color: tokens.textSecondary } }, subtitle) : null
          ),
          h("div", { style: { paddingBottom: `${tokens.spacing.md}px` } }, renderVStack(el.children, "start", false))
        );
      }
      case "image": {
        const safeUrl = resolveUrl(str(el.props.src), config.baseUrl);
        if (!safeUrl) return bool(el.props.hideOnFailure) ? h("span", { key }) : h("div", { key, "data-iui": "image-fallback" }, str(el.props.alt, "Image"));
        const alt = str(el.props.alt);
        const sizeToken = str(el.props.size, "full");
        const ratio = el.props.aspectRatio ? num(el.props.aspectRatio, 1.77) : undefined;
        const sizeWidth =
          sizeToken === "thumb" ? (ratio && ratio < 0.85 ? "104px" : "88px")
          : sizeToken === "sm" ? "120px"
          : sizeToken === "md" ? "180px"
          : sizeToken === "lg" ? "260px"
          : "100%";
        const radiusProp = str(el.props.radius);
        const imgRadius =
          radiusProp === "none" ? 0
          : radiusProp === "sm" ? tokens.radiusSmall
          : radiusProp === "md" ? tokens.radiusMedium
          : radiusProp === "lg" ? tokens.radiusMedia
          : radiusProp === "xl" ? tokens.radiusCard
          : radiusProp === "full" ? 999
          : tokens.radiusMedia;
        return h("img", {
          key,
          "data-iui": "image",
          "data-size": sizeToken,
          src: safeUrl,
          alt,
          onClick: () => config.onImagePreview?.(safeUrl, alt),
          style: {
            width: sizeWidth,
            aspectRatio: ratio ? String(ratio) : undefined,
            objectFit: str(el.props.fit, "cover"),
            borderRadius: `${imgRadius}px`,
            display: "block",
          },
        });
      }
      case "icon": {
        const iconSizeMap: Record<string, string> = { xs: "8px", sm: "12px", md: "16px", lg: "22px" };
        const iconSize = str(el.props.size, "md");
        const iconName = str(el.props.name);
        const weatherGlyphs: Record<string, string> = {
          sun: "☀",
          cloud: "☁",
          "cloud-sun": "⛅",
          "cloud-rain": "☂",
          "cloud-snow": "❄",
          "cloud-bolt": "⚡",
          wind: "≋",
          droplets: "💧",
        };
        const glyph = weatherGlyphs[iconName] ?? (iconName === "circle" ? "○" : "•");
        return h(
          "span",
          {
            key,
            "data-iui": "icon",
            "data-icon": iconName,
            "data-size": iconSize,
            "aria-hidden": "true",
            style: {
              fontSize: iconSizeMap[iconSize] ?? "16px",
              color: resolveSemanticColor(str(el.props.color) || undefined, tokens),
            },
          },
          glyph
        );
      }
      case "loading":
        return h("div", { key, "data-iui": "loading", role: "status", style: { color: tokens.textSecondary, fontSize: `${tokens.captionSize}px` } }, str(el.props.label, "Loading..."));
      case "popover":
      case "popover-trigger":
      case "popover-content":
        return h("div", { key, "data-iui": el.type }, ...el.children.map((cid) => renderNode(cid, false, insideGrid)));
      case "chart":
        return renderChartElement(el, key, h, tokens);
      case "map": {
        const markers = Array.isArray(el.props.markers) ? (el.props.markers as Record<string, PropValue>[]) : [];
        return h(
          "div",
          { key, "data-iui": "map", "data-crs": str(el.props.crs, "gcj02"), style: { borderRadius: `${tokens.radiusCard}px`, padding: "12px", background: tokens.cardSoftSurface } },
          ...markers.map((m, i) => h("span", { key: `pin-${i}`, style: { marginRight: "8px", fontSize: `${tokens.captionSize}px` } }, str(m.title, str(m.id))))
        );
      }
      case "svg": {
        const elems = Array.isArray(el.props.elements) ? (el.props.elements as Record<string, PropValue>[]) : [];
        const safeElems = elems
          .filter((item) => SVG_ALLOWED_TAGS.has(str(item.tag).toLowerCase()))
          .map((item, i) => {
            const { tag, text, ...attrs } = item;
            return h(str(tag).toLowerCase(), { key: `s-${i}`, ...attrs }, typeof text === "string" ? text : undefined);
          });
        return h("svg", { key, "data-iui": "svg", viewBox: str(el.props.viewBox, "0 0 100 100"), role: "img", "aria-label": str(el.props.alt) }, ...safeElems);
      }
      case "math":
        return h("code", { key, "data-iui": "math", style: { fontFamily: "serif", fontStyle: "italic" } }, str(el.props.value));
      case "progress":
        return renderProgressElement(el, key, h, tokens);
      case "timeline":
        return renderTimelineElement(el, key, h, tokens);
      default:
        return h("span", { key });
    }
  };

  const renderNode = (nodeId: number, insideRow: boolean, insideGrid: boolean): TNode => {
    const n = store.getNode(nodeId);
    if (!n) return h("span", null);
    if (n.kind === "text") return h("span", { key: `t-${n.id}` }, n.text);
    return renderElement(n, insideRow, insideGrid);
  };

  return renderVStack(store.rootIds, "start", false, { width: "100%" });
}

interface HtmlNode {
  readonly html: string;
}

const htmlCreateElement: CreateElementFn<HtmlNode> = (tag, props, ...children) => {
  const attrParts: string[] = [];
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false || k === "key" || k.startsWith("on")) continue;
      if (k === "style" && typeof v === "object") {
        const css = Object.entries(v as Record<string, unknown>)
          .filter(([, sv]) => sv !== undefined && sv !== null)
          .map(([sk, sv]) => `${sk.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${String(sv)}`)
          .join(";");
        if (css) attrParts.push(`style="${escapeHtml(css)}"`);
      } else if (v === true) {
        attrParts.push(escapeHtml(k));
      } else {
        attrParts.push(`${escapeHtml(k)}="${escapeHtml(String(v))}"`);
      }
    }
  }
  const inner = children
    .filter((c): c is HtmlNode | string => c !== null && c !== undefined)
    .map((c) => (typeof c === "string" ? escapeHtml(c) : c.html))
    .join("");
  const attrStr = attrParts.length > 0 ? " " + attrParts.join(" ") : "";
  if (tag === "img" || tag === "input" || tag === "hr") {
    return { html: `<${tag}${attrStr} />` };
  }
  return { html: `<${tag}${attrStr}>${inner}</${tag}>` };
};

export function renderStoreToHtml(store: VirtualNodeStore, config: WebRenderConfig = {}): string {
  return renderStoreToVNode(store, htmlCreateElement, config).html;
}
