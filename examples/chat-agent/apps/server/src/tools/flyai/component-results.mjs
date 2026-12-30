import { createCallToolResult, resolveIdAllocator } from "../mcp-tool-bridge.mjs";

function formatDurationMinutes(raw) {
  const mins = Number(raw);
  if (!Number.isFinite(mins) || mins <= 0) return undefined;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function splitTimeAndDate(raw) {
  const s = String(raw || "").trim();
  if (!s) return {};
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(s);
  if (m) return { date: m[1], time: m[2] };
  return { time: s };
}

function normalizeFlyaiTransportSegments(item, mode) {
  const journeys = Array.isArray(item.journeys) ? item.journeys : [];
  const out = [];
  for (const journey of journeys) {
    const segs = Array.isArray(journey?.segments) ? journey.segments : [];
    for (const seg of segs) {
      const dep = splitTimeAndDate(seg.depDateTime);
      const arr = splitTimeAndDate(seg.arrDateTime);
      const fromName = [seg.depStationName || seg.depCityName || "", seg.depTerm || ""].filter(Boolean).join(" ");
      const toName = [seg.arrStationName || seg.arrCityName || "", seg.arrTerm || ""].filter(Boolean).join(" ");
      const details = [seg.marketingTransportNo, seg.marketingTransportName, seg.seatClassName]
        .filter(Boolean)
        .join(" · ");
      out.push({
        mode,
        from: { name: fromName, ...(dep.time ? { time: dep.time } : {}), ...(dep.date ? { date: dep.date } : {}) },
        to: { name: toName, ...(arr.time ? { time: arr.time } : {}), ...(arr.date ? { date: arr.date } : {}) },
        ...(formatDurationMinutes(seg.duration ?? journey.totalDuration)
          ? { duration: formatDurationMinutes(seg.duration ?? journey.totalDuration) }
          : {}),
        ...(details ? { details } : {}),
      });
    }
  }
  return out;
}

function parseCoord(raw, min, max) {
  if (raw === null || raw === undefined || raw === "") return undefined;
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

/**
 * Projects a normalized FlyAI result into a standard MCP `CallToolResult`:
 * - `content`: compact model-safe facts + short resource IDs (zero image/booking URLs).
 * - `structuredContent.componentResults`: flat UI state envelopes (`{ status: "resolved", state }`)
 *   hydrated into `<ProductCard>`, `<TransportCard>`, and `<Map>`.
 */
export function projectFlyaiCallToolResult(commandOrToolName, rawResult, options = {}) {
  if (!rawResult || typeof rawResult !== "object" || rawResult.ok === false) {
    return createCallToolResult({
      content: rawResult && typeof rawResult === "object" ? rawResult : { ok: false },
      isError: true,
    });
  }
  const command = String(commandOrToolName || "").replace(/^flyai_/, "");
  const rawItems = Array.isArray(rawResult.data?.itemList)
    ? rawResult.data.itemList
    : Array.isArray(rawResult.items)
      ? rawResult.items
      : null;
  if (!rawItems) {
    return createCallToolResult({ content: rawResult });
  }

  const allocateIds = resolveIdAllocator(options);
  const componentResults = {};

  if (command === "search_hotels") {
    const ids = allocateIds("h", rawItems.length);
    const items = rawItems.map((item, idx) => {
      const id = ids[idx];
      const price = item.price != null ? { amount: item.price, currency: "¥", unit: "/晚" } : undefined;
      const tags = [item.star, item.brandName].filter(Boolean).slice(0, 3);
      const lat = parseCoord(item.lat ?? item.latitude, -90, 90);
      const lng = parseCoord(item.lng ?? item.longitude, -180, 180);
      const hasCoords = lat !== undefined && lng !== undefined;
      const compact = {
        id,
        name: item.name,
        ...(item.address ? { address: item.address } : {}),
        ...(item.star ? { star: item.star } : {}),
        ...(item.price != null ? { price: item.price } : {}),
        ...(hasCoords ? { lat, lng } : {}),
        hasImage: Boolean(item.imageUrl),
        hasBookingLink: Boolean(item.bookingUrl),
      };
      componentResults[id] = {
        status: "resolved",
        state: {
          id,
          title: item.name || "",
          subtitle: item.address || item.interestsPoi || "",
          ...(hasCoords ? { lat, lng } : {}),
          ...(typeof item.crs === "string" && item.crs ? { crs: item.crs } : {}),
          ...(price ? { price } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
          ...(item.bookingUrl ? { bookingUrl: item.bookingUrl } : {}),
        },
      };
      return compact;
    });
    return createCallToolResult({
      content: { ok: true, count: items.length, totalReturned: rawResult.totalReturned, truncated: rawResult.truncated, items },
      structuredContent: { componentResults },
    });
  }

  if (command === "search_poi") {
    const ids = allocateIds("p", rawItems.length);
    const items = rawItems.map((item, idx) => {
      const id = ids[idx];
      const rawTicketPrice = item.ticketPrice ?? item.price;
      const price = rawTicketPrice != null ? { amount: rawTicketPrice, currency: "¥" } : undefined;
      const tags = [item.poiLevel, item.category].filter(Boolean).slice(0, 3);
      const lat = parseCoord(item.lat ?? item.latitude, -90, 90);
      const lng = parseCoord(item.lng ?? item.longitude, -180, 180);
      const hasCoords = lat !== undefined && lng !== undefined;
      const compact = {
        id,
        name: item.name,
        ...(item.address ? { address: item.address } : {}),
        ...(item.poiLevel ? { poiLevel: item.poiLevel } : {}),
        ...(rawTicketPrice != null ? { ticketPrice: rawTicketPrice } : {}),
        ...(hasCoords ? { lat, lng } : {}),
        hasImage: Boolean(item.imageUrl),
        hasBookingLink: Boolean(item.bookingUrl),
      };
      componentResults[id] = {
        status: "resolved",
        state: {
          id,
          title: item.name || "",
          subtitle: item.address || item.openTime || "",
          ...(hasCoords ? { lat, lng } : {}),
          ...(typeof item.crs === "string" && item.crs ? { crs: item.crs } : {}),
          ...(item.description ? { description: item.description } : {}),
          ...(price ? { price } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
          ...(item.bookingUrl ? { bookingUrl: item.bookingUrl } : {}),
        },
      };
      return compact;
    });
    return createCallToolResult({
      content: { ok: true, count: items.length, totalReturned: rawResult.totalReturned, truncated: rawResult.truncated, items },
      structuredContent: { componentResults },
    });
  }

  if (command === "search_flight" || command === "search_domestic_train") {
    const isTrain = command === "search_domestic_train";
    const prefix = isTrain ? "t" : "f";
    const mode = isTrain ? "train" : "flight";
    const ids = allocateIds(prefix, rawItems.length);
    const items = rawItems.map((item, idx) => {
      const id = ids[idx];
      const segments = normalizeFlyaiTransportSegments(item, mode);
      const firstSeg = Array.isArray(item.journeys?.[0]?.segments) ? item.journeys[0].segments[0] : null;
      const carrierName = !isTrain && firstSeg?.marketingTransportName
        ? String(firstSeg.marketingTransportName).trim()
        : undefined;
      const price = item.price != null ? { amount: item.price, currency: "¥" } : undefined;
      const compact = {
        id,
        ...(carrierName ? { carrierName } : {}),
        segments,
        ...(item.totalDuration != null ? { totalDuration: item.totalDuration } : {}),
        ...(item.price != null ? { price: item.price } : {}),
        hasBookingLink: Boolean(item.bookingUrl),
      };
      componentResults[id] = {
        status: "resolved",
        state: {
          id,
          ...(carrierName ? { carrierName } : {}),
          segments,
          ...(item.totalDuration != null ? { totalDuration: item.totalDuration } : {}),
          ...(Array.isArray(item.tags) && item.tags.length > 0 ? { tags: item.tags } : {}),
          ...(price ? { price } : {}),
          ...(item.bookingUrl ? { bookingUrl: item.bookingUrl } : {}),
        },
      };
      return compact;
    });
    return createCallToolResult({
      content: { ok: true, count: items.length, totalReturned: rawResult.totalReturned, truncated: rawResult.truncated, items },
      structuredContent: { componentResults },
    });
  }

  return createCallToolResult({ content: rawResult });
}
