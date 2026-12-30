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
import { containerStyle, justifyContentFor, resolveScalePx, stretchGapWrapper, textAlignment } from "./layout.js";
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

  const isCardPill = (button: VirtualElementNode): boolean => {
    if (!bool(button.props.pill) || bool(button.props.block) || !button.props.action) return false;
    let parent = store.getNode(button.parentId ?? -1);
    if (parent?.kind !== "element" || parent.type !== "row") return false;
    while (parent?.kind === "element") {
      if (parent.type === "card") return true;
      parent = store.getNode(parent.parentId ?? -1);
    }
    return false;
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
      if (topGap <= 0) return child;
      const stretch = stretchGapWrapper(store.getNode(id));
      return h("div", { key: `v-${id}`, style: { marginTop: `${topGap}px`, alignSelf: stretch ? "stretch" : undefined } }, child);
    });
    const alignItems = align === "center" ? "center" : align === "end" ? "flex-end" : align === "stretch" ? "stretch" : "flex-start";
    const justifyContent = justifyContentFor(justify);
    return h("div", { style: { display: "flex", flexDirection: "column", alignItems, justifyContent, ...extraStyle } }, ...items);
  };

  const renderHStack = (el: VirtualElementNode): TNode => {
    const scrollable = bool(el.props.scrollable);
    const last = store.getNode(el.children[1] ?? -1);
    const actionPair = el.children.length === 2 && el.props.justify === "between" && last?.kind === "element" && last.type === "button";
    const compactPair = actionPair && isCardPill(last);
    const wrap = !scrollable && (str(el.props.wrap) === "wrap" || actionPair);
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
    const readings = scrollable && el.children.every((id) => {
      const item = store.getNode(id);
      return item?.kind === "element" && item.type === "col" && item.children.length && item.children.every((cid) => {
        const child = store.getNode(cid);
        return child?.kind === "element" && (child.type === "icon"
          || (child.type === "text" && ["caption", "micro"].includes(str(child.props.variant))));
      });
    });
    const items = el.children.map((cid) => {
      const rendered = renderNode(cid, true, false);
      if (compactPair) {
        // Keep the value at intrinsic width, wrapping only between it and the action.
        const isAction = cid === last.id;
        return h("div", { key: `footer-${cid}`, style: {
          maxWidth: "100%", width: "max-content", marginInlineStart: isAction ? "auto" : undefined,
          minHeight: isAction ? "44px" : undefined, display: "flex", alignItems: "center",
        } }, rendered);
      }
      if (!scrollable) return rendered;
      return h("div", { key: `sr-${cid}`, style: { flex: "1 0 auto", minWidth: readings ? "32px" : "44px", scrollSnapAlign: "start" } }, rendered);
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
          width: scrollable || wrap || el.props.justify || isTrack || hasBorder || box.background ? "100%" : undefined,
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

  const renderElement = (el: VirtualElementNode, insideRow: boolean, insideGrid: boolean): TNode => {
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
              margin: "0", fontSize: `${fontSize}px`, fontWeight: 600, color: tokens.textPrimary,
              ...(bool(el.props.truncate) && num(el.props.maxLines, 1) === 1
                ? { maxWidth: "100%", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" } : {}),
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
          body: tokens.bodySize,
          caption: tokens.captionSize,
          micro: tokens.microSize,
          "number-sm": tokens.numberSmSize,
          "number-md": tokens.numberMdSize,
          "number-lg": tokens.numberLgSize,
        };
        const isNum = variant.startsWith("number-");
        const style: Record<string, unknown> = {
          ...textAlignment(el.props.textAlign, insideRow),
          whiteSpace: isNum ? "nowrap" : undefined,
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
        return renderMarkdown(el, key, str(el.props.children) || store.collectPlainText(el.id), h, tokens, config);
      case "button": {
        const label = str(el.props.label) || store.collectPlainText(el.id);
        const variant = str(el.props.variant, "solid");
        const colorName = str(el.props.color, "primary");
        const iconStart = str(el.props.iconStart);
        const iconEnd = str(el.props.iconEnd);
        const tint = colorName === "danger" ? resolveSemanticColor("danger", tokens) : colorName === "secondary" ? tokens.textSecondary : tokens.accentColor;
        const isBlockGhost = variant === "ghost" && bool(el.props.block);
        const cardPill = insideRow && isCardPill(el);
        const row = cardPill ? store.getNode(el.parentId ?? -1) : undefined;
        const footer = row?.kind === "element" && row.props.justify === "between";
        const cb = isCallbackHandle(el.props.onClick) ? el.props.onClick.$cb : undefined;
        const declAction = parseDeclarativeAction(el.props.action);
        const iconColor = isBlockGhost ? tokens.textTertiary : variant === "solid" ? tokens.onAccentColor : tint;
        const startIconNode = iconStart ? renderIconSvg(iconStart, 14, iconColor, h, { "data-iui-icon": iconStart }) : null;
        const endIconNode = iconEnd ? renderIconSvg(iconEnd, 14, iconColor, h, { "data-iui-icon": iconEnd }) : null;
        const appearance = {
          display: "inline-flex",
          minHeight: footer ? "32px" : cardPill ? undefined : "44px",
          minWidth: cardPill ? undefined : "44px",
          boxSizing: "border-box",
          alignItems: "center",
          justifyContent: isBlockGhost ? "space-between" : "center",
          textAlign: isBlockGhost ? "left" : "center",
          gap: iconStart || iconEnd ? "8px" : undefined,
          padding: isBlockGhost ? "10px 2px" : footer ? "6px 12px" : "7px 14px",
          borderRadius: bool(el.props.pill) ? "999px" : `${tokens.radiusMedium}px`,
          border: variant === "outline" ? `1px solid ${tint}` : "none",
          background: variant === "solid" ? tint : variant === "soft" ? `${tint}22` : "transparent",
          color: isBlockGhost ? tokens.textPrimary : variant === "solid" ? tokens.onAccentColor : tint,
          fontWeight: isBlockGhost ? 400 : 500,
          fontSize: `${footer ? Math.max(14, tokens.captionSize) : Math.max(13, tokens.captionSize + 1)}px`,
          width: bool(el.props.block) ? "100%" : undefined,
          cursor: "pointer",
        };
        // Leave the full action area on the button, not on a non-clickable parent.
        const target = footer ? {
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          minWidth: "44px", minHeight: "44px", padding: "0", border: "none",
          background: "transparent", cursor: "pointer",
        } : appearance;
        return h(
          "button",
          {
            key,
            type: "button",
            "data-iui": "button",
            "data-variant": variant,
            "data-icon-start": iconStart || undefined,
            "data-icon-end": iconEnd || undefined,
            ...interactiveAttrs(cb, declAction),
            disabled: bool(el.props.disabled) || bool(el.props.loading),
            onClick: () => {
              if (cb !== undefined) config.onCallback?.(cb, []);
              else if (declAction) config.onAction?.(declAction);
            },
            style: target,
          },
          ...(footer ? [h("span", { style: appearance }, startIconNode, label, endIconNode)] : [startIconNode, label, endIconNode])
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
            ...interactiveAttrs(cb, declAction),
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
            width: sizeWidth,
            aspectRatio: ratio ? String(ratio) : undefined,
            objectFit: str(el.props.fit, "cover"),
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

  const renderNode = (nodeId: number, insideRow: boolean, insideGrid: boolean): TNode => {
    const n = store.getNode(nodeId);
    if (!n) return h("span", null);
    if (n.kind === "text") return h("span", { key: `t-${n.id}` }, n.text);
    return renderElement(n, insideRow, insideGrid);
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
