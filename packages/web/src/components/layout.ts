import type { PropValue, VirtualElementNode, VirtualNode } from "@intelligent-ui/protocol";
import type { WebThemeTokens } from "../core/index.js";

export function textAlignment(value: PropValue | undefined, insideRow: boolean) {
  if (value !== "start" && value !== "center" && value !== "end") return {};
  return insideRow ? { textAlign: value } : { textAlign: value, display: "block", width: "100%" };
}

export function justifyContentFor(value: PropValue | undefined): string | undefined {
  switch (value) {
    case "start": return "flex-start";
    case "center": return "center";
    case "end": return "flex-end";
    case "between": return "space-between";
    case "around": return "space-around";
    case "evenly": return "space-evenly";
    default: return undefined;
  }
}

export function resolveScalePx(value: PropValue | undefined, tokens: WebThemeTokens): number | undefined {
  switch (value) {
    case "none": return 0;
    case "xs": case "sm": case "md": case "lg": case "xl": return tokens.spacing[value];
    default: return undefined;
  }
}

function radiusFor(value: PropValue | undefined, tokens: WebThemeTokens): number {
  switch (value) {
    case "none": return 0;
    case "sm": return tokens.radiusSmall;
    case "lg": return tokens.radiusLarge ?? tokens.radiusMedia;
    case "xl": return tokens.radiusXL ?? tokens.radiusMedia;
    case "full": return 999;
    default: return tokens.radiusMedium;
  }
}

// Keep gap wrappers from shrinking explicitly aligned lines and painted containers
// to their intrinsic width in flex-start columns.
export function stretchGapWrapper(node: VirtualNode | undefined): boolean {
  if (node?.kind !== "element") return false;
  if (node.type === "text" || node.type === "title") return node.props.textAlign !== undefined;
  if (["divider", "markdown", "table", "chart", "map", "grid", "carousel", "card",
    "slider", "input", "textarea", "date-picker", "select", "col"].includes(node.type)) return true;
  if (node.type === "row" && (node.props.layout || node.props.align === "stretch" || node.props.scrollable || node.props.justify || node.props.wrap === "wrap")) return true;
  if (node.type === "button" || node.type === "segmented-control") return node.props.block === true;
  return node.type === "row" &&
    (node.props.surface === "subtle" || node.props.surface === "elevated");
}

export function stackItemStyle(placement: string, decorative: boolean): Record<string, unknown> {
  const [vPos, hPos] = placement.split("-");
  const pos: Record<string, unknown> = { position: "absolute" };
  if (vPos === "bottom") pos.bottom = "8px";
  else if (vPos === "center") pos.top = "50%";
  else pos.top = "8px";
  if (hPos === "end") pos.insetInlineEnd = "8px";
  else if (hPos === "center") pos.left = "50%";
  else pos.insetInlineStart = "8px";
  const tx = hPos === "center" ? "-50%" : "0";
  const ty = vPos === "center" ? "-50%" : "0";
  if (tx !== "0" || ty !== "0") pos.transform = `translate(${tx}, ${ty})`;
  if (decorative) pos.pointerEvents = "none";
  return pos;
}

export function lineClampStyle(maxLines: PropValue | undefined, truncate: boolean, blockSingle = false): Record<string, unknown> {
  const rawMax = typeof maxLines === "number" && Number.isFinite(maxLines) ? Math.max(1, Math.floor(maxLines)) : 0;
  const lines = rawMax > 0 ? rawMax : truncate ? 1 : 0;
  if (lines === 1) {
    return {
      maxWidth: "100%",
      overflow: "hidden",
      whiteSpace: "nowrap",
      textOverflow: "ellipsis",
      ...(blockSingle ? { display: "block" } : {}),
    };
  }
  if (lines > 1) {
    return {
      maxWidth: "100%",
      overflow: "hidden",
      display: "-webkit-box",
      WebkitLineClamp: lines,
      WebkitBoxOrient: "vertical",
    };
  }
  return {};
}

export function imageRadiusPx(radiusProp: string, tokens: WebThemeTokens): number {
  switch (radiusProp) {
    case "none": return 0;
    case "sm": return tokens.radiusSmall;
    case "md": return tokens.radiusMedium;
    case "lg": return tokens.radiusLarge ?? 10;
    case "xl": return tokens.radiusXL ?? 12;
    case "full": return 999;
    default: return tokens.radiusMedia;
  }
}

export function containerStyle(el: VirtualElementNode, tokens: WebThemeTokens, nodeType: (id: number) => string) {
  const background = el.props.surface === "subtle" ? tokens.cardSoftSurface
    : el.props.surface === "elevated" ? tokens.cardSurface : undefined;
  const border = el.props.border === "subtle";
  const clip = el.props.clip === true;
  const fullBleed = el.children.length === 1 && ["image", "svg", "map"].includes(nodeType(el.children[0]!));
  const inset = resolveScalePx(el.props.padding, tokens) ?? (background && !fullBleed ? tokens.spacing.md : undefined);
  return {
    background,
    border: border ? `1px solid ${tokens.cardBorder}` : undefined,
    borderRadius: background || border || clip ? `${radiusFor(el.props.radius, tokens)}px` : undefined,
    padding: inset !== undefined ? `${inset}px` : undefined,
    boxSizing: background || border || inset !== undefined ? "border-box" : undefined,
    overflow: clip ? "hidden" : undefined,
  };
}
