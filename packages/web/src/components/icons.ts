import type { PropValue, VirtualElementNode } from "@intelligent-ui/protocol";
import { icons as LUCIDE_ICONS, type IconNode } from "lucide";
import { resolveSemanticColor, type WebThemeTokens } from "../core/index.js";
import type { VNodeCreateElement } from "./chart-table.js";

/**
 * Legacy short aliases preserved for 100% compatibility with earlier semantic icon names
 * that differ from canonical Lucide names.
 */
export const LEGACY_ICON_ALIASES: Readonly<Record<string, string>> = {
  close: "x",
  "cloud-bolt": "cloud-lightning",
  location: "navigation",
  more: "ellipsis",
  refresh: "refresh-cw",
  warning: "triangle-alert",
};

const WEATHER_ACCENT_COLORS: Readonly<Record<string, string>> = {
  sun: "#F59E0B",
  "cloud-sun": "#F59E0B",
  cloud: "#64748B",
  "cloud-rain": "#3B82F6",
  "cloud-snow": "#38BDF8",
  "cloud-bolt": "#EAB308",
  "cloud-lightning": "#EAB308",
  wind: "#0EA5E9",
  droplets: "#3B82F6",
};

const ICON_SIZE_PX: Readonly<Record<string, number>> = {
  xs: 8,
  sm: 14,
  md: 18,
  lg: 24,
};

function pascalToKebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .replace(/([a-z])([0-9])/g, "$1-$2")
    .toLowerCase();
}

interface LucideIndex {
  readonly exact: ReadonlyMap<string, IconNode>;
  readonly compact: ReadonlyMap<string, IconNode>;
  readonly names: readonly string[];
}

let cachedIndex: LucideIndex | null = null;

function getLucideIndex(): LucideIndex {
  if (cachedIndex) return cachedIndex;
  const exact = new Map<string, IconNode>();
  const compact = new Map<string, IconNode>();
  for (const [pascalKey, iconNode] of Object.entries(LUCIDE_ICONS)) {
    const kebab = pascalToKebab(pascalKey);
    if (!exact.has(kebab)) exact.set(kebab, iconNode);
    const compactKey = pascalKey.toLowerCase();
    if (!compact.has(compactKey)) compact.set(compactKey, iconNode);
  }
  const allNames = new Set<string>(exact.keys());
  for (const alias of Object.keys(LEGACY_ICON_ALIASES)) {
    allNames.add(alias);
  }
  cachedIndex = {
    exact,
    compact,
    names: [...allNames].sort(),
  };
  return cachedIndex;
}

/** Full list of Lucide icon names and compatibility aliases supported by `@intelligent-ui/web`. */
export const WEB_ICON_NAMES: readonly string[] = getLucideIndex().names;

/** Resolve any Lucide kebab-case name (or official/legacy alias) to its `IconNode` tuple array. */
export function resolveLucideIconNode(rawName: string): IconNode | undefined {
  const trimmed = rawName.trim().toLowerCase().replace(/_/g, "-");
  if (!trimmed || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed)) return undefined;
  const mapped = LEGACY_ICON_ALIASES[trimmed] ?? trimmed;
  const index = getLucideIndex();
  return index.exact.get(mapped) ?? index.compact.get(mapped.replace(/-/g, ""));
}

function str(val: PropValue | undefined, fallback = ""): string {
  return typeof val === "string" ? val : typeof val === "number" ? String(val) : fallback;
}

export function renderIconSvg<TNode>(
  name: string,
  sizePx: number,
  color: string,
  h: VNodeCreateElement<TNode>,
  extraProps: Record<string, unknown> = {}
): TNode | null {
  const iconNode = resolveLucideIconNode(name);
  if (!iconNode) return null;
  const strokeWidth = sizePx <= 14 ? 2.1 : 1.9;
  const children = iconNode.map(([tag, attrs], idx) =>
    h(tag, { key: `${tag}-${idx}`, ...attrs })
  );
  return h(
    "svg",
    {
      viewBox: "0 0 24 24",
      width: sizePx,
      height: sizePx,
      fill: "none",
      stroke: color,
      strokeWidth,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      style: {
        display: "inline-block",
        verticalAlign: "middle",
        flexShrink: 0,
      },
      ...extraProps,
    },
    ...children
  );
}

export function renderIconElement<TNode>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens,
  iconResolver?: (name: string) => TNode | null | undefined,
  options?: { readonly inheritColor?: boolean; readonly defaultSizePx?: number }
): TNode {
  const iconName = str(el.props.name).trim();
  const explicitSize = str(el.props.size);
  const sizeToken = explicitSize || "md";
  const isWeatherHero = sizeToken === "lg" && Boolean(WEATHER_ACCENT_COLORS[iconName]);
  const sizePx = isWeatherHero
    ? 36
    : explicitSize
      ? (ICON_SIZE_PX[sizeToken] ?? 18)
      : (options?.defaultSizePx ?? ICON_SIZE_PX[sizeToken] ?? 18);
  const explicitColor = str(el.props.color);
  const resolvedColor =
    !explicitColor && options?.inheritColor
      ? "currentColor"
      : (!explicitColor || explicitColor === "default") && WEATHER_ACCENT_COLORS[iconName]
        ? WEATHER_ACCENT_COLORS[iconName]!
        : resolveSemanticColor(explicitColor || undefined, tokens);

  const custom = iconResolver?.(iconName);
  if (custom !== undefined && custom !== null) {
    return h(
      "span",
      {
        key,
        "data-iui": "icon",
        "data-icon": iconName,
        "data-size": sizeToken,
        "aria-hidden": "true",
        style: {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: `${sizePx}px`,
          height: `${sizePx}px`,
          color: resolvedColor,
        },
      },
      custom
    );
  }

  const svg = renderIconSvg(iconName, sizePx, resolvedColor, h);
  if (!svg) {
    return h("span", {
      key,
      "data-iui": "icon",
      "data-icon": iconName,
      "aria-hidden": "true",
      style: { display: "none" },
    });
  }
  return h(
    "span",
    {
      key,
      "data-iui": "icon",
      "data-icon": iconName,
      "data-size": sizeToken,
      "aria-hidden": "true",
      style: {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        lineHeight: 0,
        color: resolvedColor,
      },
    },
    svg
  );
}
