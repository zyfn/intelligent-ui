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

function computeDayOffset(depDate, arrDate) {
  if (!depDate || !arrDate || depDate === arrDate) return 0;
  const depMs = Date.parse(`${depDate}T00:00:00Z`);
  const arrMs = Date.parse(`${arrDate}T00:00:00Z`);
  if (!Number.isFinite(depMs) || !Number.isFinite(arrMs)) return 0;
  const diff = Math.round((arrMs - depMs) / 86_400_000);
  return diff > 0 ? diff : 0;
}

function makePriceObject(amount, unit) {
  if (amount === null || amount === undefined || amount === "") return undefined;
  const bareNumeric = typeof amount === "number" || /^-?\d/.test(String(amount).trim());
  return {
    amount,
    ...(bareNumeric ? { currency: "¥" } : {}),
    ...(unit ? { unit } : {}),
  };
}

function mapJourneyTag(journeyType, hasStops, isTransfer) {
  if (isTransfer) return "transfer";
  if (hasStops) return "stopover";
  const raw = String(journeyType ?? "").trim().toLowerCase();
  if (raw === "1" || raw === "outbound" || raw === "go") return "outbound";
  if (raw === "2" || raw === "return" || raw === "back") return "return";
  return undefined;
}

function normalizeFlyaiTransportSegments(item, mode) {
  const journeys = Array.isArray(item.journeys) ? item.journeys : [];
  const out = [];
  for (const journey of journeys) {
    const segs = Array.isArray(journey?.segments) ? journey.segments : [];
    const isTransfer = segs.length > 1;
    for (const seg of segs) {
      const dep = splitTimeAndDate(seg.depDateTime);
      const arr = splitTimeAndDate(seg.arrDateTime);
      const dayOffset = computeDayOffset(dep.date, arr.date);
      const fromName = [seg.depStationName || seg.depCityName || "", seg.depTerm || ""].filter(Boolean).join(" ");
      const toName = [seg.arrStationName || seg.arrCityName || "", seg.arrTerm || ""].filter(Boolean).join(" ");
      const stopInfos = Array.isArray(seg.stopInfos) ? seg.stopInfos : [];
      const stopNames = stopInfos.map((s) => s?.cityName || s?.stationName).filter(Boolean);
      const details = [
        seg.marketingTransportNo,
        seg.marketingTransportName,
        seg.seatClassName,
        stopNames.length > 0 ? `经停 ${stopNames.join("/")}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const tag = mapJourneyTag(journey?.journeyType, stopInfos.length > 0, isTransfer);
      out.push({
        mode,
        from: { name: fromName, ...(dep.time ? { time: dep.time } : {}), ...(dep.date ? { date: dep.date } : {}) },
        to: {
          name: toName,
          ...(arr.time ? { time: arr.time } : {}),
          ...(arr.date ? { date: arr.date } : {}),
          ...(dayOffset > 0 ? { dayOffset } : {}),
        },
        ...(formatDurationMinutes(seg.duration ?? journey.totalDuration)
          ? { duration: formatDurationMinutes(seg.duration ?? journey.totalDuration) }
          : {}),
        ...(tag ? { tag } : {}),
        ...(details ? { details } : {}),
        ...(seg.quantity !== undefined && seg.quantity !== null ? { quantity: seg.quantity } : {}),
        ...(stopInfos.length > 0 ? { stopInfos } : {}),
        ...(journey?.journeyType != null ? { journeyType: journey.journeyType } : {}),
        ...(journey?.transferDuration != null ? { transferDuration: journey.transferDuration } : {}),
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
      const price = makePriceObject(item.price, "/晚");
      const tags = [item.star, item.brandName].filter(Boolean).slice(0, 3);
      const lat = parseCoord(item.lat ?? item.latitude, -90, 90);
      const lng = parseCoord(item.lng ?? item.longitude, -180, 180);
      const hasCoords = lat !== undefined && lng !== undefined;
      const compact = {
        id,
        name: item.name,
        ...(item.address ? { address: item.address } : {}),
        ...(item.brandName ? { brandName: item.brandName } : {}),
        ...(item.star ? { star: item.star } : {}),
        ...(item.decorationTime ? { decorationTime: item.decorationTime } : {}),
        ...(item.interestsPoi ? { interestsPoi: item.interestsPoi } : {}),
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
          ...(item.address && item.interestsPoi ? { description: item.interestsPoi } : {}),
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
      const price = makePriceObject(rawTicketPrice);
      const tags = [item.poiLevel, item.category, item.ticketName].filter(Boolean).slice(0, 3);
      const lat = parseCoord(item.lat ?? item.latitude, -90, 90);
      const lng = parseCoord(item.lng ?? item.longitude, -180, 180);
      const hasCoords = lat !== undefined && lng !== undefined;
      const compact = {
        id,
        name: item.name,
        ...(item.address ? { address: item.address } : {}),
        ...(item.poiLevel ? { poiLevel: item.poiLevel } : {}),
        ...(item.freePoiStatus ? { freePoiStatus: item.freePoiStatus } : {}),
        ...(item.ticketName ? { ticketName: item.ticketName } : {}),
        ...(item.priceDate ? { priceDate: item.priceDate } : {}),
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
          ...(item.freePoiStatus ? { freePoiStatus: item.freePoiStatus } : {}),
          ...(item.ticketName ? { ticketName: item.ticketName } : {}),
          ...(item.priceDate ? { priceDate: item.priceDate } : {}),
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
      const price = makePriceObject(item.price);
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
