import {
  VirtualNodeStore,
  validateActionEnvelope,
  type ActionEnvelope,
  type PatchOp,
  type PropValue,
} from "@intelligent-ui/protocol";

export interface WebNodeStoreContract {
  readonly generation: number;
  apply(ops: readonly PatchOp[], generation: number): boolean;
  exportMarkdown(): string;
}

export interface WebThemeTokens {
  readonly radiusCard: number;
  readonly radiusMedia: number;
  readonly radiusTable: number;
  readonly radiusMedium: number;
  readonly radiusSmall: number;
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
  readonly chartPalette: readonly string[];
}

export const DEFAULT_WEB_THEME_TOKENS: WebThemeTokens = {
  radiusCard: 16,
  radiusMedia: 12,
  radiusTable: 12,
  radiusMedium: 10,
  radiusSmall: 6,
  title1Size: 20,
  title2Size: 17.5,
  title3Size: 15.5,
  bodySize: 15,
  captionSize: 13,
  microSize: 11.5,
  numberSmSize: 14,
  numberMdSize: 19.5,
  numberLgSize: 25,
  accentColor: "#0D0D0D",
  onAccentColor: "#FFFFFF",
  highlightColor: "#C2410C",
  dangerColor: "#D92D20",
  successColor: "#008040",
  warningColor: "#B25000",
  infoColor: "#0265DC",
  discoveryColor: "#6D28D9",
  cardSurface: "#FFFFFF",
  cardSoftSurface: "#F5F5F7",
  cardBorder: "rgba(0,0,0,0.085)",
  separatorColor: "rgba(0,0,0,0.08)",
  tableHeaderSurface: "#F7F7F8",
  tableGridColor: "rgba(0,0,0,0.07)",
  textPrimary: "#0D0D0D",
  textSecondary: "#5D5D5D",
  textTertiary: "#8F8F8F",
  chartPalette: ["#2563EB", "#EA580C", "#059669", "#7C3AED", "#DB2777", "#0891B2"],
};

export const DARK_WEB_THEME_TOKENS: WebThemeTokens = {
  ...DEFAULT_WEB_THEME_TOKENS,
  accentColor: "#F5F5F7",
  onAccentColor: "#0D0D0D",
  infoColor: "#4DA3FF",
  successColor: "#34D399",
  warningColor: "#FBBF24",
  dangerColor: "#F87171",
  discoveryColor: "#A78BFA",
  highlightColor: "#FB923C",
  cardSurface: "#262629",
  cardSoftSurface: "#2F2F33",
  cardBorder: "rgba(255,255,255,0.09)",
  separatorColor: "rgba(255,255,255,0.09)",
  tableHeaderSurface: "#2D2D31",
  tableGridColor: "rgba(255,255,255,0.09)",
  textPrimary: "#F4F4F5",
  textSecondary: "#A1A1AA",
  textTertiary: "#71717A",
  chartPalette: ["#60A5FA", "#FB923C", "#34D399", "#A78BFA", "#F472B6", "#22D3EE"],
};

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

/**
 * Pure deterministic auto-spacing matrix mirroring Swift `AutoSpacingResolver` 1:1.
 */
export function resolveVerticalSpacing(prevType: string, nextType: string, inGrid = false): number {
  if (prevType === "divider" || nextType === "divider") return 10;
  if (prevType === "title") return nextType === "text" ? 4 : 12;
  if (prevType === "image" || prevType === "map") {
    return inGrid && (nextType === "title" || nextType === "text") ? 8 : 12;
  }
  if (prevType === "text" && nextType === "text") return 4;
  if (nextType === "text") return 8;
  if (nextType === "button") return prevType === "button" ? 8 : 12;
  return 8;
}

export function resolveHorizontalSpacing(prevType: string, nextType: string, isInlineTrack = false): number {
  if (isInlineTrack) return 4;
  if (prevType === "divider" || nextType === "divider") return 12;
  if (prevType === "icon" && nextType === "icon") return 2;
  if (FORM_CONTROL_TAGS.has(prevType) && FORM_CONTROL_TAGS.has(nextType)) return 6;
  return 8;
}

export function parseDeclarativeAction(prop: PropValue | undefined): ActionEnvelope | null {
  if (!prop || typeof prop !== "object" || Array.isArray(prop)) return null;
  const obj = prop as Record<string, PropValue>;
  if (typeof obj.type !== "string" || obj.type.trim().length === 0) return null;
  const envelope: ActionEnvelope = {
    type: obj.type,
    ...(typeof obj.handler === "string" ? { handler: obj.handler } : {}),
    ...(obj.payload && typeof obj.payload === "object" && !Array.isArray(obj.payload)
      ? { payload: obj.payload as Record<string, PropValue> }
      : {}),
    ...(obj.fallbackAction ? { fallbackAction: parseDeclarativeAction(obj.fallbackAction) ?? undefined } : {}),
  };
  const check = validateActionEnvelope(envelope);
  return check.ok ? envelope : null;
}

export function resolveSemanticColor(name: string | undefined, tokens: WebThemeTokens): string {
  switch (name) {
    case "secondary": return tokens.textSecondary;
    case "tertiary": return tokens.textTertiary;
    case "success": return tokens.successColor;
    case "warning": return tokens.warningColor;
    case "danger": return tokens.dangerColor;
    case "info": return tokens.infoColor;
    case "discovery": return tokens.discoveryColor;
    case "highlight": return tokens.highlightColor;
    default: return tokens.textPrimary;
  }
}

export class WebVirtualSurfaceStore implements WebNodeStoreContract {
  readonly store = new VirtualNodeStore();

  get generation(): number {
    return this.store.generation;
  }

  apply(ops: readonly PatchOp[], generation: number): boolean {
    return this.store.apply(ops, generation);
  }

  exportMarkdown(): string {
    return this.store.exportMarkdown();
  }
}
