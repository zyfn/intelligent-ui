import { readableInk } from "./semantic-ink.js";
import {
  validateActionEnvelope,
  type ActionEnvelope,
  type PropValue,
} from "@intelligent-ui/protocol";

/**
 * Clean 5-step linear spacing ruler (`xs / sm / md / lg / xl`) + reading line spacing,
 * mirroring Swift `AutoSpacingTokens` 1:1.
 */
export interface WebSpacingTokens {
  readonly xs: number;
  readonly sm: number;
  readonly md: number;
  readonly lg: number;
  readonly xl: number;
  readonly bodyLineSpacing: number;
  readonly captionLineSpacing: number;
}

export const COMPACT_WEB_SPACING: WebSpacingTokens = {
  xs: 4,
  sm: 6,
  md: 8,
  lg: 12,
  xl: 18,
  bodyLineSpacing: 4,
  captionLineSpacing: 3,
};

export const STANDARD_WEB_SPACING: WebSpacingTokens = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  bodyLineSpacing: 6,
  captionLineSpacing: 4,
};

export const RELAXED_WEB_SPACING: WebSpacingTokens = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 20,
  xl: 28,
  bodyLineSpacing: 8,
  captionLineSpacing: 6,
};

export interface WebThemeTokens {
  readonly spacing: WebSpacingTokens;
  readonly radiusCard: number;
  readonly radiusMedia: number;
  readonly radiusTable: number;
  readonly radiusMedium: number;
  readonly radiusSmall: number;
  readonly radiusLarge?: number;
  readonly radiusXL?: number;
  readonly title1Size: number;
  readonly title2Size: number;
  readonly title3Size: number;
  readonly bodySize: number;
  readonly captionSize: number;
  readonly microSize: number;
  readonly numberSmSize: number;
  readonly numberMdSize: number;
  readonly numberLgSize: number;
  readonly displayNumberFontFamily?: string;
  readonly bodyFontFamily?: string;
  readonly titleFontFamily?: string;
  readonly cardShadowOpacity?: number;
  readonly accentColor: string;
  readonly onAccentColor: string;
  readonly highlightColor: string;
  readonly dangerColor: string;
  readonly successColor: string;
  readonly warningColor: string;
  readonly infoColor: string;
  readonly discoveryColor: string;
  readonly cardSurface: string;
  readonly cardSoftSurface: string;
  readonly cardBorder: string;
  readonly separatorColor: string;
  readonly tableHeaderSurface: string;
  readonly tableGridColor: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textTertiary: string;
  readonly linkColor?: string;
  readonly chartPalette: readonly string[];
}

export const DEFAULT_WEB_THEME_TOKENS: WebThemeTokens = {
  spacing: STANDARD_WEB_SPACING,
  radiusCard: 20,
  radiusMedia: 12,
  radiusTable: 20,
  radiusMedium: 8,
  radiusSmall: 6,
  radiusLarge: 10,
  radiusXL: 12,
  title1Size: 22,
  title2Size: 20,
  title3Size: 17,
  bodySize: 16,
  captionSize: 14,
  microSize: 11,
  numberSmSize: 16,
  numberMdSize: 21,
  numberLgSize: 28,
  accentColor: "#000000",
  onAccentColor: "#FFFFFF",
  highlightColor: "#FF7C09",
  dangerColor: "#FF3333",
  successColor: "#1AAD5D",
  warningColor: "#FF5533",
  infoColor: "#0481FF",
  discoveryColor: "#5C5F66",
  cardSurface: "#FFFFFF",
  cardShadowOpacity: 0.025,
  cardSoftSurface: "rgba(200,205,209,0.20)",
  cardBorder: "rgba(102,102,102,0.07)",
  separatorColor: "rgba(102,102,102,0.07)",
  tableHeaderSurface: "#F7F8FA",
  tableGridColor: "rgba(236,236,233,0.50)",
  textPrimary: "#000000",
  textSecondary: "#585F67",
  textTertiary: "#686F77",
  linkColor: "#FF7C09",
  chartPalette: ["#E6B94C", "#C28B37", "#7D9B8B", "#6982A0", "#B97A6B", "#9A9082"],
};

export const DARK_WEB_THEME_TOKENS: WebThemeTokens = {
  ...DEFAULT_WEB_THEME_TOKENS,
  accentColor: "#F5F6FA",
  onAccentColor: "#0F131A",
  infoColor: "#93C5FD",
  successColor: "#86EFAC",
  warningColor: "#FF856B",
  dangerColor: "#FF7070",
  discoveryColor: "#C2C4CC",
  highlightColor: "#FF9F43",
  cardSurface: "#24252A",
  cardShadowOpacity: 0.16,
  cardSoftSurface: "#1F2024",
  cardBorder: "#34373E",
  separatorColor: "#34373E",
  tableHeaderSurface: "#33353B",
  tableGridColor: "#494C54",
  textPrimary: "#F0F1F3",
  textSecondary: "#CCD0D5",
  textTertiary: "#ACB1BA",
  linkColor: "#FF9F43",
  chartPalette: ["#F6D477", "#E6B260", "#86C2A3", "#8AB4E8", "#E39B8B", "#BEB5A8"],
};

export function withWebSpacing(tokens: WebThemeTokens, spacing: WebSpacingTokens): WebThemeTokens {
  return { ...tokens, spacing };
}

export function resolvedBodyLineHeight(tokens: WebThemeTokens): number {
  return Number(((tokens.bodySize + tokens.spacing.bodyLineSpacing * 1.5) / tokens.bodySize).toFixed(2));
}

export function resolvedCaptionLineHeight(tokens: WebThemeTokens): number {
  return Number(((tokens.captionSize + tokens.spacing.captionLineSpacing * 1.5) / tokens.captionSize).toFixed(2));
}

const FORM_CONTROL_TAGS = new Set([
  "button",
  "input",
  "textarea",
  "checkbox",
  "radio-group",
  "tabs",
  "select",
  "slider",
  "date-picker",
]);

const MAJOR_VISUAL_TAGS = new Set(["card", "table", "chart", "map", "carousel", "timeline"]);

/**
 * Pure deterministic auto-spacing resolver mapping to the 5-step linear ruler,
 * mirroring Swift `AutoSpacingResolver` 1:1.
 */
export function resolveVerticalSpacing(
  prevType: string,
  nextType: string,
  inGrid = false,
  spacing: WebSpacingTokens = STANDARD_WEB_SPACING
): number {
  if (prevType === "divider" || nextType === "divider") return spacing.lg;
  if (nextType === "title" && prevType !== "title" && prevType !== "image" && prevType !== "map") {
    return inGrid ? spacing.md : spacing.xl;
  }
  if (prevType === "title") return nextType === "text" ? spacing.sm : spacing.md;
  if (!inGrid && (MAJOR_VISUAL_TAGS.has(prevType) || MAJOR_VISUAL_TAGS.has(nextType))) return spacing.xl;
  if (prevType === "image" || prevType === "map") {
    return inGrid && (nextType === "title" || nextType === "text") ? spacing.sm : spacing.lg;
  }
  if (prevType === "text" && nextType === "text") return spacing.xs;
  if (nextType === "text") return spacing.md;
  if (nextType === "button") return prevType === "button" ? spacing.sm : spacing.md;
  return spacing.md;
}

export function resolveHorizontalSpacing(
  prevType: string,
  nextType: string,
  isInlineTrack = false,
  spacing: WebSpacingTokens = STANDARD_WEB_SPACING
): number {
  if (isInlineTrack) return spacing.xs;
  if (prevType === "divider" || nextType === "divider") return spacing.md;
  if (prevType === "icon" && nextType === "icon") return Math.max(2, spacing.xs / 2);
  if (FORM_CONTROL_TAGS.has(prevType) && FORM_CONTROL_TAGS.has(nextType)) return Math.max(spacing.xs, spacing.sm - 2);
  return spacing.sm;
}

export function parseDeclarativeAction(
  prop: PropValue | undefined,
  seen: Set<object> = new Set(),
  depth = 0
): ActionEnvelope | null {
  if (!prop || typeof prop !== "object" || Array.isArray(prop) || depth > 8 || seen.has(prop)) {
    return null;
  }
  seen.add(prop);
  const obj = prop as Record<string, PropValue>;
  if (typeof obj.type !== "string" || obj.type.trim().length === 0) return null;
  let fallback: ActionEnvelope | undefined;
  if (obj.fallbackAction !== undefined) {
    const parsedFallback = parseDeclarativeAction(obj.fallbackAction, seen, depth + 1);
    if (!parsedFallback) return null;
    fallback = parsedFallback;
  }
  const envelope: ActionEnvelope = {
    type: obj.type,
    ...(obj.payload && typeof obj.payload === "object" && !Array.isArray(obj.payload)
      ? { payload: obj.payload as Record<string, PropValue> }
      : {}),
    ...(fallback ? { fallbackAction: fallback } : {}),
  };
  const check = validateActionEnvelope(envelope);
  return check.ok ? envelope : null;
}

export function resolveSemanticColor(name: string | undefined, tokens: WebThemeTokens): string {
  switch (name) {
    case "secondary": return tokens.textSecondary;
    case "tertiary": return tokens.textTertiary;
    case "success": return readableInk(tokens.successColor, tokens.cardSurface);
    case "warning": return readableInk(tokens.warningColor, tokens.cardSurface);
    case "danger": return readableInk(tokens.dangerColor, tokens.cardSurface);
    case "info": return readableInk(tokens.infoColor, tokens.cardSurface);
    case "discovery": return readableInk(tokens.discoveryColor, tokens.cardSurface);
    case "highlight": return readableInk(tokens.highlightColor, tokens.cardSurface);
    case "link": return readableInk(tokens.linkColor ?? tokens.infoColor, tokens.cardSurface);
    default: return tokens.textPrimary;
  }
}

// Shared display roles used only by trusted composites. Never infer these
// from a number's position in a generic row or its callback binding.
export function displaySize(tokens: WebThemeTokens, role: PropValue | undefined): number | undefined {
  switch (role) {
    case "detail": return Math.round(tokens.captionSize * 13 / 14);
    case "annotation": return Math.round(tokens.microSize * 12 / 11);
    case "figure": return tokens.numberLgSize;
    case "amount": return tokens.numberMdSize;
    case "currency": return Math.max(11, Math.round(tokens.numberMdSize * .57));
    case "fraction": return Math.max(12, Math.round(tokens.numberMdSize * .67));
    case "comparison": return Math.max(10, Math.round(tokens.numberMdSize * .48));
    case "unit": return tokens.microSize;
    default: return undefined;
  }
}
