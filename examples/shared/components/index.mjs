/**
 * Single Source of Truth for the standard Tier-2 host components
 * (`ProductCard`, `TransportCard`, `WeatherCard`, `Timeline`, `FollowUp`, plus internal `PriceDisplay`)
 * backed by real `.jsx` source files and shared across `examples/gallery/` and `examples/chat-agent/`.
 */
import { COMPONENT_SOURCES } from "./sources.mjs";

export function createStandardComponents(defineComponent) {
  return {
    PriceDisplay: defineComponent({
      version: "1.1.0",
      internal: true,
      description: "Internal shared price typography helper for commerce and transport cards.",
      props: {
        price: { type: "object", required: true },
      },
      source: COMPONENT_SOURCES.PriceDisplay,
    }),

    ProductCard: defineComponent({
      version: "2.2.0",
      priority: 1,
      description:
        "Commerce card for hotels, attractions/tickets, and retail products. Pass only the tool-returned short `id`; media, pricing, tags, and booking link fill in automatically.",
      props: {
        id: { type: "string", required: true },
      },
      propsSummary: "id: string",
      source: COMPONENT_SOURCES.ProductCard,
    }),

    TransportCard: defineComponent({
      version: "2.2.0",
      priority: 1,
      description:
        "Flight, train, bus, or ferry itinerary card. Pass only the tool-returned short `id`; route segments, times, fare, and booking link fill in automatically.",
      props: {
        id: { type: "string", required: true },
      },
      propsSummary: "id: string",
      source: COMPONENT_SOURCES.TransportCard,
    }),

    WeatherCard: defineComponent({
      version: "3.1.0",
      priority: 1,
      description:
        "Weather forecast card with current conditions and hourly/daily strip. Pass only the tool-returned short `id`.",
      props: {
        id: { type: "string", required: true },
      },
      propsSummary: "id: string",
      source: COMPONENT_SOURCES.WeatherCard,
    }),

    Timeline: defineComponent({
      version: "1.0.0",
      priority: 2,
      description:
        "Chronological itinerary or numbered milestone sequence composed from Tier-1 primitives.",
      props: {
        title: { type: "string" },
        subtitle: { type: "string" },
        items: { type: "array", required: true },
      },
      propsSummary: "title?: string, subtitle?: string, items: [{ time?, step?, title, subtitle?, description?, tags?: string[] }]",
      source: COMPONENT_SOURCES.Timeline,
    }),

    FollowUp: defineComponent({
      version: "1.0.0",
      priority: 3,
      description:
        "Clickable follow-up suggestion row. Emit 1–3 sibling `<FollowUp />` tags only when logical next steps genuinely help.",
      props: {
        value: { type: "string", required: true },
        query: { type: "string" },
      },
      propsSummary: "value: string, query?: string",
      source: COMPONENT_SOURCES.FollowUp,
    }),
  };
}

/**
 * Reference A2 same-name primitive wrapper components (`Image`, `Map`) that hydrate
 * tool-returned `componentResults` IDs via `useComponentResults()` and delegate rendering
 * directly to the pure lowercase `<image>` / `<map>` primitives.
 */
export function createHydratingPrimitiveWrappers(defineComponent) {
  return {
    Image: defineComponent({
      version: "1.0.0",
      priority: 2,
      description:
        "Remote/asset image (e.g. aspectRatio={16/9}). For tool images with a short id, pass id (src and alt hydrate automatically); never invent URLs. Preserve the full subject if a crop would hide evidence.",
      props: {
        id: { type: "string" },
        src: { type: "string" },
        alt: { type: "string" },
        aspectRatio: { type: "number" },
        fit: { type: "string" },
        radius: { type: "string" },
        fallback: { type: "string" },
        hideOnFailure: { type: "boolean" },
      },
      propsSummary:
        'id?, src?, alt?, aspectRatio?: number, fit="cover|contain", radius="none|sm|md|lg|xl|full", fallback?, hideOnFailure?',
      source: COMPONENT_SOURCES.Image,
    }),

    Map: defineComponent({
      version: "1.0.0",
      priority: 2,
      description:
        "Interactive map. For tool entities with a short id, pass { id, group? } (coordinates, photo, and link hydrate automatically); supply lat/lng/title and CRS for other places. Use pins alone when route geometry is unknown.",
      props: {
        markers: { type: "array" },
        routes: { type: "array" },
        center: { type: "array" },
        zoom: { type: "number" },
        crs: { type: "string" },
        onMarkerClick: { type: "function" },
      },
      propsSummary:
        'markers=[{ id, lat?, lng?, title?, subtitle?, group? }], routes=[{ points?: [[lat, lng], ...], mode?: "line"|"walking"|"driving" (default "line"), group?, color? }], center=[lat, lng], zoom?, crs="wgs84|gcj02|bd09", onMarkerClick?',
      source: COMPONENT_SOURCES.Map,
    }),
  };
}
