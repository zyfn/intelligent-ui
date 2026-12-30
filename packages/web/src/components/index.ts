import { onFill, tintSurface } from "../core/semantic-ink.js";
import {
  PRIMITIVES,
  VirtualNodeStore,
  isCallbackHandle,
  validateActionEnvelope,
  type ActionEnvelope,
  type PropValue,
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
import { htmlCreateElement, renderSvgElement, resolveUrl } from "./html-serializer.js";
import { renderIconElement, renderIconSvg, WEB_ICON_NAMES } from "./icons.js";
import { parseMathLatex, renderMapElement, renderMathElement } from "./math-map.js";
import {
  containerStyle,
  imageRadiusPx,
  justifyContentFor,
  lineClampStyle,
  resolveScalePx,
  stackItemStyle,
  stretchGapWrapper,
  textAlignment,
} from "./layout.js";
import { renderFormControl } from "./form-controls.js";
import { measuredText, renderMarkdown } from "./markdown.js";
import { renderTimelineElement } from "./timeline.js";

export { parseMathLatex, WEB_ICON_NAMES };

export type CreateElementFn<TNode = unknown> = (
  tag: string,
  props: Record<string, unknown> | null,
  ...children: (TNode | string | null | undefined)[]
) => TNode;

export interface WebRenderConfig {
  readonly tokens?: WebThemeTokens;
  readonly baseUrl?: string;
  readonly nodeIds?: readonly number[];
  readonly onCallback?: (callbackId: number, args: readonly PropValue[]) => void;
  readonly onAction?: (action: ActionEnvelope) => void;
  readonly onImagePreview?: (url: string, alt: string) => void;
  readonly iconResolver?: (name: string) => unknown;
  /** When true, emits `data-iui-cb`, `data-iui-args`, and `data-iui-action` attributes directly on interactive elements. */
  readonly emitInteractiveAttributes?: boolean;
  /** Custom HTML serializers need HTML field attributes even without event delegation. */
  readonly htmlFormAttributes?: boolean;
  /** Supply localized labels without changing the chart data or its accessible table. */
  readonly chartLabels?: { view: string; data: string; category: string; missing: string };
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

/**
 * Framework-agnostic Web VNode renderer covering all 28 Core + 5 Extended = 33 pure native primitives.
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

  const imageLimit = "360px";

  const isGhostLinkRow = (id: number): boolean => {
    const n = store.getNode(id);
    return Boolean(n?.kind === "element" && n.type === "button" && str(n.props.variant) === "ghost" && bool(n.props.block));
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
      const prevId = idx > 0 ? childIds[idx - 1]! : -1;
      const prevType = idx > 0 ? nodeType(prevId) : "text";
      const currType = nodeType(id);
      const zeroGhostGap =
        idx > 0 &&
        ((isGhostLinkRow(prevId) && (currType === "divider" || isGhostLinkRow(id))) ||
          (isGhostLinkRow(id) && prevType === "divider"));
      const topGap =
        idx === 0
          ? 0
          : (explicitGap ?? (zeroGhostGap ? 0 : resolveVerticalSpacing(prevType, currType, inGrid, tokens.spacing)));
      const child = renderNode(id, false, inGrid);
      if (topGap <= 0) return child;
      const stretch = stretchGapWrapper(store.getNode(id));
      return h("div", { key: `v-${id}`, style: { marginTop: `${topGap}px`, alignSelf: stretch ? "stretch" : undefined } }, child);
    });
    const alignItems = align === "center" ? "center" : align === "end" ? "flex-end" : align === "stretch" ? "stretch" : "flex-start";
    const justifyContent = justifyContentFor(justify);
    return h("div", { style: { display: "flex", flexDirection: "column", minWidth: 0, maxWidth: "100%", alignItems, justifyContent, ...extraStyle } }, ...items);
  };

  const renderHStack = (el: VirtualElementNode, media = false): TNode => {
    const layout = el.props.layout;
    const balanced = el.children.length === 3 && (layout === "balanced" || layout === "summary");
    const scrollable = bool(el.props.scrollable);
    const last = store.getNode(el.children[1] ?? -1);
    const actionPair = el.children.length === 2 && el.props.justify === "between" && last?.kind === "element" && last.type === "button";
    const compactPair = actionPair && !bool(last.props.block);
    const wrap = !scrollable && (str(el.props.wrap) === "wrap" || actionPair || media);
    const explicitGap = resolveScalePx(el.props.gap, tokens);
    const box = containerStyle(el, tokens, nodeType);
    const hasBorder = str(el.props.border) === "subtle";
    const alignMap: Record<string, string> = {
      start: "flex-start",
      center: "center",
      end: "flex-end",
      stretch: "stretch",
      baseline: "baseline",
    };
    const justifyContent = justifyContentFor(el.props.justify) ?? "flex-start";
    const alignItems = alignMap[str(el.props.align)] ?? "center";
    const isTrack = el.children.some((cid) => {
      const c = store.getNode(cid);
      return c?.kind === "element" && c.type === "divider" && str(c.props.variant) === "dashed";
    });
    const gap =
      media ? tokens.spacing.md : explicitGap ??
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
    const items = el.children.map((cid, idx) => {
      const rendered = renderNode(cid, true, false, media && idx === 0);
      if (media && idx === 1) {
        return h("div", { key: `copy-${cid}`, style: { display: "flex", flex: "999 1 144px", minWidth: 0 } }, rendered);
      }
      if (balanced) {
        const middle = idx === 1;
        const center = layout === "balanced" ? "clamp(64px,33%,136px)" : "max-content";
        return h("div", { key: `cell-${cid}`, style: {
          minWidth: middle ? "64px" : 0, maxWidth: middle ? "34%" : undefined,
          flex: middle ? "0 1 " + center : "1 1 0%", alignSelf: middle ? "center" : undefined,
        } }, rendered);
      }
      if (compactPair) {
        const isAction = cid === last.id;
        return h("div", { key: `footer-${cid}`, style: {
          maxWidth: "100%",
          flex: isAction ? "0 0 auto" : "1 1 120px",
          minWidth: isAction ? undefined : 0,
          marginInlineStart: isAction ? "auto" : undefined,
          minHeight: isAction ? "44px" : undefined,
          display: "flex",
          alignItems: "center",
        } }, rendered);
      }
      if (!scrollable) return rendered;
      return h("div", { key: `sr-${cid}`, style: { flex: "1 0 auto", minWidth: "32px", scrollSnapAlign: "start" } }, rendered);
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
          ...box,
          overflowX: scrollable ? "auto" : undefined,
          scrollSnapType: scrollable ? "x proximity" : undefined,
          padding: box.padding ?? (scrollable ? `${tokens.spacing.xs}px 0` : undefined),
          justifyContent: scrollable ? "flex-start" : justifyContent,
          alignItems,
          gap: `${gap}px`,
          flex: bool(el.props.grow) ? "1 1 0%" : undefined,
          width: scrollable || wrap || el.props.justify || isTrack || hasBorder || box.background || balanced || el.props.align === "stretch" ? "100%" : undefined,
          minWidth: 0,
          maxWidth: "100%",
        },
      },
      ...items
    );
  };

  const emitAttrs = Boolean(config.emitInteractiveAttributes);
  const interactiveAttrs = (
    cb?: number,
    action?: ActionEnvelope | null,
    args?: readonly PropValue[]
  ): Record<string, string> => {
    if (!emitAttrs) return {};
    if (cb !== undefined) {
      return args
        ? { "data-iui-cb": String(cb), "data-iui-args": JSON.stringify(args) }
        : { "data-iui-cb": String(cb) };
    }
    return action ? { "data-iui-action": JSON.stringify(action) } : {};
  };

  const renderElement = (el: VirtualElementNode, insideRow: boolean, insideGrid: boolean, mediaSlot: boolean): TNode => {
    const key = `n-${el.id}`;
    switch (el.type) {
      case "row":
        return renderHStack(el);
      case "col": {
        const box = containerStyle(el, tokens, nodeType);
        return renderVStack(
          el.children,
          str(el.props.align, "start"),
          insideGrid,
          {
            flex: bool(el.props.grow) ? "1 1 0%" : undefined,
            minWidth: bool(el.props.grow) ? "0" : undefined,
            width: insideRow && !bool(el.props.grow) && !box.border && !box.background ? undefined : "100%",
            ...box,
          },
          str(el.props.justify) || undefined,
          resolveScalePx(el.props.gap, tokens)
        );
      }
      case "stack":
        return h(
          "div",
          { key, "data-iui": "stack", style: { position: "relative", width: bool(el.props.block) ? "100%" : undefined } },
          ...el.children.map((cid) => renderNode(cid, false, insideGrid))
        );
      case "stack-item": {
        const placement = str(el.props.placement, "top-start");
        const decorative = bool(el.props.decorative);
        return h(
          "div",
          {
            key,
            "data-iui": "stack-item",
            "data-placement": placement,
            "aria-hidden": decorative ? "true" : undefined,
            style: stackItemStyle(placement, decorative),
          },
          ...el.children.map((cid) => renderNode(cid, false, insideGrid))
        );
      }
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
        const hasLeadingSideMedia = el.props.layout === "media" && el.children.length === 1 &&
          firstChildNode?.kind === "element" && firstChildNode.type === "row" && firstChildNode.children.length === 2 &&
          nodeType(firstChildNode.children[0]!) === "image";
        const hasSplitStub = isDefault && el.props.layout === "split" && el.children.length >= 3 &&
          nodeType(el.children[el.children.length - 2]!) === "divider";
        const cardStyle: Record<string, unknown> = {
          width: "100%",
          boxSizing: "border-box",
          borderRadius: variant === "clear" ? "0" : `${isSoft ? tokens.radiusLarge ?? 10 : tokens.radiusCard}px`,
          background: isDefault ? tokens.cardSurface : isSoft ? tokens.cardSoftSurface : "transparent",
          border: isDefault ? `0.5px solid ${tokens.cardBorder}` : "none",
          boxShadow: isDefault ? `0 2px 8px rgba(0,0,0,${tokens.cardShadowOpacity ?? 0.025})` : "none",
          padding: hasLeadingCoverMedia || hasSplitStub
            ? "0"
            : hasLeadingSideMedia
              ? `${mediaInset}px`
              : `${cardPad}px`,
          overflow: variant === "clear" ? "visible" : "hidden",
        };
        if (hasSplitStub) {
          const topIds = el.children.slice(0, -2);
          const footerId = el.children[el.children.length - 1]!;
          return h(
            "section",
            { key, "data-iui": "card", "data-layout": "split", style: cardStyle },
            h("div", { style: { padding: `${cardPad}px ${cardPad}px ${tokens.spacing.sm}px ${cardPad}px` } }, renderVStack(topIds, "start", false)),
            h("hr", { style: { width: "100%", border: "none", borderTop: `1px dashed ${tokens.separatorColor}`, margin: "0" } }),
            h("div", { style: { padding: `${tokens.spacing.md}px ${cardPad}px` } }, renderNode(footerId, false, false))
          );
        }
        if (hasLeadingSideMedia) {
          return h("section", { key, "data-iui": "card", "data-layout": "media", style: cardStyle }, renderHStack(firstChildNode, true));
        }
        if (hasLeadingCoverMedia) {
          const restIds = el.children.slice(1);
          const bodyTop = Math.max(mediaInset, tokens.spacing.md);
          const flush = firstChildNode.props.radius === "none";
          return h(
            "section",
            { key, "data-iui": "card", style: cardStyle },
            h(
              "div",
              { style: { padding: flush ? "0" : `${mediaInset}px ${mediaInset}px 0 ${mediaInset}px` } },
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
        let minW = colPreset === "sm" ? 96 : colPreset === "lg" ? 220 : 148;
        if (el.children.length <= 16) for (const cid of el.children) {
          const child = store.getNode(cid);
          if (child?.kind !== "element" || child.type !== "col" || !child.props.surface || child.props.surface === "clear") continue;
          if (!child.children.every(id=>["title","text","markdown","badge"].includes(nodeType(id)))) continue;
          for (const id of child.children) {
            const line = store.getNode(id);
            if (line?.kind !== "element" || !["text","markdown"].includes(line.type) || line.props.maxLines !== undefined ||
                str(line.props.variant,"body") !== "body") continue;
            const raw = str(line.props.children) || store.collectPlainText(id);
            if (raw.length <= 18) continue;
            // Approximate typographic measure without a DOM in the renderer.
            const em = [...raw.slice(0,200)].reduce((sum,ch)=>sum+(ch.codePointAt(0)! > 0x2e7f ? 1 : 0.55),0);
            minW = Math.max(minW, Math.min(280, Math.ceil(em * tokens.bodySize / 3) + 2 * tokens.spacing.md));
          }
        }
        return h(
          "div",
          {
            key,
            "data-iui": "grid",
            style: {
              display: "grid",
              gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${minW}px), 1fr))`,
              gap: `${tokens.spacing.md}px`,
              width: "100%",
            },
          },
          ...el.children.map((cid) => renderNode(cid, false, true))
        );
      }
      case "carousel": {
        const snap = str(el.props.snap) === "proximity" ? "proximity" : "mandatory";
        const snapAlignRaw = str(el.props.snapAlign);
        const snapAlign = snapAlignRaw === "center" || snapAlignRaw === "end" ? snapAlignRaw : "start";
        const single = el.children.length === 1;
        return h(
          "div",
          {
            key,
            "data-iui": "carousel",
            "data-snap": snap,
            "data-snap-align": snapAlign,
            style: {
              display: "flex",
              gap: `${Math.max(10, tokens.spacing.md)}px`,
              overflowX: "auto",
              scrollSnapType: `x ${snap}`,
              padding: `${tokens.spacing.xs}px 0`,
            },
          },
          ...el.children.map((cid) =>
            h(
              "div",
              { key: `c-${cid}`, style: { flex: single ? "1 1 100%" : "0 0 min(276px, 85%)", scrollSnapAlign: snapAlign, display: "flex" } },
              renderNode(cid, false, false)
            )
          )
        );
      }
      case "table":
        return renderTableElement(el, key, h, tokens);
      case "divider": {
        const isVertical = str(el.props.orientation) === "vertical";
        const isDashed = str(el.props.variant) === "dashed";
        return h("hr", {
          key,
          "data-iui": "divider",
          style: isVertical
            ? {
                width: "0",
                minHeight: "16px",
                alignSelf: "stretch",
                border: "none",
                borderLeft: isDashed ? `1px dashed ${tokens.separatorColor}` : `1px solid ${tokens.separatorColor}`,
                margin: "0",
              }
            : {
                flex: insideRow ? "1 1 auto" : undefined,
                width: "100%",
                border: "none",
                borderTop: isDashed ? `1px dashed ${tokens.separatorColor}` : `0.5px solid ${tokens.separatorColor}`,
                margin: "0",
              },
        });
      }
      case "message-break":
        return h("span", { key, "data-iui": "message-break", style: { display: "none" } });
      case "title": {
        const level = Math.min(Math.max(num(el.props.level, 2), 1), 3);
        const fontSize = level === 1 ? tokens.title1Size : level === 3 ? tokens.title3Size : tokens.title2Size;
        return h(
          `h${level}`,
          {
            key,
            "data-iui": "title",
            style: {
              margin: "0", fontSize: `${fontSize}px`, fontFamily: tokens.titleFontFamily, lineHeight: 1.3, fontWeight: 600, color: tokens.textPrimary,
              ...lineClampStyle(el.props.maxLines, bool(el.props.truncate)),
              fontVariantNumeric: bool(el.props.tabularNums) ? "tabular-nums" : undefined,
              ...textAlignment(el.props.textAlign, insideRow),
            },
          },
          store.collectPlainText(el.id)
        );
      }
      case "text": {
        const variant = str(el.props.variant, "body");
        const sizeMap: Record<string, number> = {
          body: tokens.bodySize, caption: tokens.captionSize, micro: tokens.microSize,
          "number-sm": tokens.numberSmSize, "number-md": tokens.numberMdSize, "number-lg": tokens.numberLgSize,
        };
        const isNum = variant.startsWith("number-");
        const pxSize = sizeMap[variant] ?? tokens.bodySize;
        const clampStyle = lineClampStyle(el.props.maxLines, bool(el.props.truncate), true);
        const rawMinLines = el.props.minLines !== undefined ? Math.max(0, Math.floor(num(el.props.minLines, 0))) : 0;
        const rawWeight = str(el.props.weight);
        const fontWeight =
          rawWeight === "bold" ? 700
            : rawWeight === "semibold" || bool(el.props.strong) ? 600
              : rawWeight === "medium" ? 500
                : rawWeight === "normal" ? 400
                  : variant === "number-sm" ? 600
                    : isNum ? 700 : 400;
        const style: Record<string, unknown> = {
          ...textAlignment(el.props.textAlign, insideRow),
          whiteSpace: isNum && Object.keys(clampStyle).length === 0 ? "nowrap" : undefined,
          fontSize: `${pxSize}px`,
          fontFamily: isNum ? tokens.displayNumberFontFamily : tokens.bodyFontFamily,
          fontWeight,
          color: resolveSemanticColor(str(el.props.color) || undefined, tokens),
          fontStyle: bool(el.props.italic) ? "italic" : undefined,
          textDecoration: bool(el.props.strikethrough) ? "line-through" : undefined,
          fontVariantNumeric: bool(el.props.tabularNums) || isNum ? "tabular-nums" : undefined,
          minHeight: rawMinLines > 0 ? `${Math.round(rawMinLines * pxSize * 1.38)}px` : undefined,
          lineHeight: variant === "body" ? resolvedBodyLineHeight(tokens) : variant === "caption" ? resolvedCaptionLineHeight(tokens) : 1.2,
          ...clampStyle,
        };
        const hasInlineElements = el.children.some((cid) => {
          const c = store.getNode(cid);
          return c?.kind === "element" && (c.type === "text" || c.type === "math");
        });
        if (hasInlineElements) {
          return h("span", { key, "data-iui": "text", style }, ...el.children.map((cid) => renderNode(cid, true, false)));
        }
        const text = store.collectPlainText(el.id);
        return h("span", { key, "data-iui": "text", style }, ...(isNum ? [text] : measuredText(text, key, h)));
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
              whiteSpace: "nowrap",
              flexShrink: 0,
              padding: "3px 8px",
              fontSize: `${Math.max(11, tokens.captionSize - 1)}px`,
              fontWeight: 500,
              borderRadius: bool(el.props.pill) ? "999px" : `${tokens.radiusSmall}px`,
              color: solid ? onFill(base, tokens.onAccentColor) : colorName === "secondary" ? tokens.textSecondary : base,
              background: solid ? base : colorName === "secondary" ? tokens.cardSoftSurface : tintSurface(base, 9),
            },
          },
          store.collectPlainText(el.id)
        );
      }
      case "markdown":
        return renderMarkdown(el, key, str(el.props.children) || store.collectPlainText(el.id), h, tokens, config);
      case "button": {
        const label = str(el.props.label) || store.collectPlainText(el.id);
        const variant = str(el.props.variant, "solid");
        const colorName = str(el.props.color, "primary");
        const pill = el.props.pill !== false;
        const iconStart = str(el.props.iconStart);
        const iconEnd = str(el.props.iconEnd);
        const tint = colorName === "danger" ? resolveSemanticColor("danger", tokens) : colorName === "secondary" ? tokens.textSecondary : tokens.accentColor;
        const isBlockGhost = variant === "ghost" && bool(el.props.block);
        const inline = insideRow && !bool(el.props.block);
        const busy = bool(el.props.loading);
        const disabled = busy || bool(el.props.disabled);
        const foreground = variant === "solid" ? onFill(tint, tokens.onAccentColor) : colorName === "danger" ? tint : tokens.textPrimary;
        const cb = isCallbackHandle(el.props.onClick) ? el.props.onClick.$cb : undefined;
        const declAction = parseDeclarativeAction(el.props.action);
        const iconColor = isBlockGhost ? tokens.textTertiary : foreground;
        const startIconNode = iconStart ? renderIconSvg(iconStart, 14, iconColor, h, { "data-iui-icon": iconStart }) : null;
        const endIconNode = iconEnd ? renderIconSvg(iconEnd, 14, iconColor, h, { "data-iui-icon": iconEnd }) : null;
        const appearance = {
          display: "inline-flex",
          minHeight: inline ? "32px" : "44px",
          minWidth: inline ? "38px" : "44px",
          maxWidth: "100%", lineHeight: 1.35, whiteSpace: "normal", overflowWrap: "anywhere",
          boxSizing: "border-box",
          alignItems: "center",
          justifyContent: isBlockGhost ? "flex-start" : "center",
          textAlign: isBlockGhost ? "left" : "center",
          gap: iconStart || iconEnd ? "8px" : undefined,
          padding: isBlockGhost ? "10px 2px" : inline ? "6px 12px" : "8px 14px",
          borderRadius: pill ? "999px" : `${tokens.radiusMedium}px`,
          border: variant === "outline" ? `1px solid ${colorName === "danger" ? tint : tokens.cardBorder}` : "none",
          background: variant === "solid" ? tint : variant === "soft" ? (colorName === "danger" ? tintSurface(tint, 12) : tokens.cardSoftSurface) : "transparent",
          color: isBlockGhost ? tokens.textPrimary : foreground,
          font: "inherit",
          fontFamily: tokens.bodyFontFamily,
          fontWeight: isBlockGhost ? 400 : inline || variant !== "solid" ? 500 : 600,
          fontSize: `${Math.max(14, tokens.captionSize)}px`,
          opacity: busy ? 0.82 : disabled ? 0.38 : 1,
          width: bool(el.props.block) ? "100%" : undefined,
          cursor: disabled ? "default" : "pointer",
        };
        // Leave the full action area on the button, not on a non-clickable parent.
        const target = inline ? {
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          minWidth: "44px", minHeight: "44px", maxWidth: "100%", padding: "0", border: "none",
          background: "transparent", font: "inherit", cursor: disabled ? "default" : "pointer",
        } : appearance;
        const trailingEnd = isBlockGhost && endIconNode
          ? h("span", { style: { marginInlineStart: "auto", display: "inline-flex", flexShrink: 0 } }, endIconNode)
          : endIconNode;
        return h(
          "button",
          {
            key,
            type: "button",
            "data-iui": "button",
            "data-variant": variant,
            "aria-label": label || iconStart || iconEnd || undefined,
            "data-icon-start": iconStart || undefined,
            "data-icon-end": iconEnd || undefined,
            ...interactiveAttrs(cb, declAction),
            disabled, "aria-busy": busy ? "true" : undefined,
            onClick: () => {
              if (disabled) return;
              if (cb !== undefined) config.onCallback?.(cb, []);
              else if (declAction) config.onAction?.(declAction);
            },
            style: target,
          },
          ...(inline ? [h("span", { style: appearance }, busy ? "… " : startIconNode, label, trailingEnd)] : [busy ? "… " : startIconNode, label, trailingEnd])
        );
      }
      case "pressable": {
        const disabled = bool(el.props.disabled);
        const cb = isCallbackHandle(el.props.onClick) ? el.props.onClick.$cb : undefined;
        const declAction = parseDeclarativeAction(el.props.action);
        const interactive = !disabled && (cb !== undefined || declAction !== null);
        const fire = () => {
          if (!interactive) return;
          if (cb !== undefined) config.onCallback?.(cb, []);
          else if (declAction) config.onAction?.(declAction);
        };
        return h(
          "div",
          {
            key,
            role: cb !== undefined || declAction !== null ? "button" : undefined,
            tabIndex: interactive ? 0 : undefined,
            "aria-disabled": disabled ? "true" : undefined,
            "aria-label": str(el.props.ariaLabel) || undefined,
            "data-iui": "pressable",
            ...interactiveAttrs(cb, declAction),
            onClick: fire,
            onKeyDown: (ev: { key?: string; preventDefault?: () => void }) => {
              if (ev?.key === "Enter" || ev?.key === " ") {
                ev.preventDefault?.();
                fire();
              }
            },
            style: { cursor: interactive ? "pointer" : "default", opacity: disabled ? 0.45 : undefined },
          },
          ...el.children.map((cid) => renderNode(cid, false, insideGrid))
        );
      }
      case "input":
      case "textarea":
      case "checkbox":
      case "radio-group":
      case "tabs":
      case "select":
      case "slider":
      case "date-picker":
        return renderFormControl(el, key, h, tokens, config);
      case "image": {
        const safeUrl = resolveUrl(str(el.props.src), config.baseUrl);
        const fallbackText = str(el.props.fallback) || str(el.props.alt, "Image");
        const hideOnFailure = bool(el.props.hideOnFailure);
        if (!safeUrl) return hideOnFailure ? h("span", { key }) : h("div", { key, "data-iui": "image-fallback" }, fallbackText);
        const alt = str(el.props.alt);
        const sizeToken = str(el.props.size, "full");
        const ratio = el.props.aspectRatio ? num(el.props.aspectRatio, 1.77) : undefined;
        const sizeWidth =
          sizeToken === "thumb" ? (ratio && ratio < 0.85 ? "104px" : "88px")
          : sizeToken === "sm" ? "120px"
          : sizeToken === "md" ? "180px"
          : sizeToken === "lg" ? "260px"
          : "100%";
        const imgRadius = imageRadiusPx(str(el.props.radius), tokens);
        return h("img", {
          key,
          "data-iui": "image",
          "data-size": sizeToken,
          src: safeUrl,
          alt,
          onError: hideOnFailure
            ? (ev: { currentTarget?: { style?: { display?: string } } }) => {
                if (ev?.currentTarget?.style) ev.currentTarget.style.display = "none";
              }
            : undefined,
          onClick: () => {
            if (config.onImagePreview) {
              config.onImagePreview(safeUrl, alt);
            } else if (config.onAction) {
              const payload: Record<string, PropValue> = { src: safeUrl };
              if (alt) payload.alt = alt;
              const action: ActionEnvelope = { type: "open_image_lightbox", payload };
              if (validateActionEnvelope(action).ok) {
                config.onAction(action);
              }
            }
          },
          style: {
            width: mediaSlot ? "104px" : sizeWidth,
            flex: mediaSlot ? "1 0 104px" : undefined,
            alignSelf: mediaSlot ? "flex-start" : undefined,
            maxHeight: imageLimit, maxWidth: "100%",
            aspectRatio: mediaSlot ? "16/9" : ratio && ratio > 0 ? String(ratio) : undefined,
            objectFit: ratio && (ratio < 0.33 || ratio > 3) ? "contain" : str(el.props.fit, "cover"),
            borderRadius: `${imgRadius}px`,
            display: "block",
          },
        });
      }
      case "icon":
        return renderIconElement(
          el,
          key,
          h,
          tokens,
          config.iconResolver as ((name: string) => TNode | null | undefined) | undefined
        );
      case "loading": {
        const variant = str(el.props.variant, "skeleton");
        const label = str(el.props.label);
        if (variant === "spinner") {
          return h(
            "div",
            {
              key,
              "data-iui": "loading",
              "data-variant": "spinner",
              role: "status",
              style: { display: "inline-flex", alignItems: "center", gap: "8px", color: tokens.textSecondary, fontSize: `${tokens.captionSize}px` },
            },
            h("span", {
              "aria-hidden": "true",
              style: {
                width: "14px",
                height: "14px",
                borderRadius: "999px",
                border: `2px solid ${tokens.cardBorder}`,
                borderTopColor: tokens.textSecondary,
                display: "inline-block",
              },
            }),
            label || "Loading..."
          );
        }
        const rawLines = num(el.props.lines, 2);
        const lineCount = Math.min(6, Math.max(1, Math.round(rawLines)));
        const rawRatio = el.props.aspectRatio !== undefined ? num(el.props.aspectRatio, NaN) : NaN;
        const mediaRatio = Number.isFinite(rawRatio) && rawRatio > 0 ? Math.min(3.5, Math.max(0.4, rawRatio)) : undefined;
        const lineWidths = ["100%", "72%", "56%", "84%", "64%", "44%"];
        return h(
          "div",
          {
            key,
            "data-iui": "loading",
            "data-variant": "skeleton",
            "data-lines": String(lineCount),
            role: "status",
            "aria-label": label || "Loading",
            style: { width: "100%", display: "flex", flexDirection: "column", gap: "8px" },
          },
          mediaRatio !== undefined
            ? h("div", {
                "data-iui": "skeleton-media",
                style: {
                  width: "100%",
                  aspectRatio: String(mediaRatio),
                  maxHeight: imageLimit,
                  borderRadius: `${tokens.radiusMedia}px`,
                  background: tokens.cardSoftSurface,
                },
              })
            : null,
          ...Array.from({ length: lineCount }, (_, i) =>
            h("div", {
              key: `sk-${i}`,
              style: {
                width: lineWidths[i % lineWidths.length],
                height: i === 0 ? "16px" : "13px",
                borderRadius: `${tokens.radiusSmall}px`,
                background: tokens.cardSoftSurface,
              },
            })
          ),
          label ? h("span", { style: { fontSize: `${tokens.microSize + 1}px`, color: tokens.textSecondary } }, label) : null
        );
      }
      case "chart":
        return renderChartElement(el, key, h, tokens, config.chartLabels);
      case "map":
        return renderMapElement(el, key, h, tokens, config.onCallback, emitAttrs);
      case "svg":
        return renderSvgElement(el, key, store, h);
      case "math":
        return renderMathElement(el, key, h, tokens);
      case "timeline":
        return renderTimelineElement(el, key, h, tokens);
      default:
        return h("span", { key });
    }
  };

  const renderNode = (nodeId: number, insideRow: boolean, insideGrid: boolean, mediaSlot = false): TNode => {
    const n = store.getNode(nodeId);
    if (!n) return h("span", null);
    if (n.kind === "text") return h("span", { key: `t-${n.id}` }, n.text);
    return renderElement(n, insideRow, insideGrid, mediaSlot);
  };

  if (config.nodeIds) {
    return renderVStack(config.nodeIds, "start", false, { width: "100%" });
  }
  const segments = store.getMessageSegments();
  if (segments.length === 0) {
    return h("div", { "data-iui": "surface-empty", style: { width: "100%" } });
  }
  if (segments.length > 1) {
    return h(
      "div",
      {
        "data-iui": "message-segments",
        style: {
          display: "flex",
          flexDirection: "column",
          gap: `${tokens.spacing.xl}px`,
          width: "100%",
        },
      },
      ...segments.map((seg) =>
        h(
          "div",
          { key: `seg-${seg.index}`, "data-iui": "message-segment", "data-segment-index": seg.index },
          renderVStack(seg.nodeIds, "start", false, { width: "100%" })
        )
      )
    );
  }
  return renderVStack(segments[0]!.nodeIds, "start", false, { width: "100%" });
}

export function renderStoreToHtml(store: VirtualNodeStore, config: WebRenderConfig = {}): string {
  return renderStoreToVNode(store, htmlCreateElement, config).html;
}
