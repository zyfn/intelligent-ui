/**
 * Reference three-channel `ToolUIEnvelope` adapter (`content` + `structuredContent` + `_meta`)
 * for `examples/chat-agent`.
 *
 * Splits verbose tool outputs so:
 * - `structuredContent` gives the model compact decision fields + short `id` references
 *   (e.g. `h1`, `p1`, `f1`, `t1`, `img1`) with ZERO long image URLs or booking links.
 * - `_meta.byId` holds the full verified media URLs, booking URLs, and structured card records
 *   delivered out-of-band via `UISession.bindToolResult(...)` -> `constants.__byId`.
 */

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

/**
 * Converts a raw agent tool result into a three-channel `ToolUIEnvelope`.
 */
export function toToolUIEnvelope(toolName, rawResult, batchIndex = 1) {
  if (!rawResult || typeof rawResult !== "object" || rawResult.ok === false) {
    return {
      structuredContent: rawResult && typeof rawResult === "object" ? rawResult : { ok: false },
    };
  }

  const suffix = batchIndex > 1 ? `_${batchIndex}` : "";

  if (toolName === "flyai_search_hotels" && Array.isArray(rawResult.items)) {
    const byId = {};
    const compactItems = rawResult.items.map((item, idx) => {
      const id = `h${idx + 1}${suffix}`;
      const price = item.price != null ? { amount: item.price, currency: "¥", unit: "/晚" } : undefined;
      const tags = [item.star, item.brandName].filter(Boolean).slice(0, 3);
      byId[id] = {
        id,
        title: item.name || "",
        subtitle: item.address || item.interestsPoi || "",
        ...(price ? { price } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
        ...(item.bookingUrl ? { bookingUrl: item.bookingUrl } : {}),
      };
      return {
        id,
        name: item.name,
        ...(item.address ? { address: item.address } : {}),
        ...(item.star ? { star: item.star } : {}),
        ...(item.price != null ? { price: item.price } : {}),
        ...(item.latitude != null ? { latitude: item.latitude } : {}),
        ...(item.longitude != null ? { longitude: item.longitude } : {}),
        hasImage: Boolean(item.imageUrl),
        hasBookingLink: Boolean(item.bookingUrl),
      };
    });
    return {
      structuredContent: { ok: true, provider: rawResult.provider, count: compactItems.length, items: compactItems },
      _meta: { byId },
    };
  }

  if (toolName === "flyai_search_poi" && Array.isArray(rawResult.items)) {
    const byId = {};
    const compactItems = rawResult.items.map((item, idx) => {
      const id = `p${idx + 1}${suffix}`;
      const price = item.ticketPrice != null ? { amount: item.ticketPrice, currency: "¥" } : undefined;
      const tags = [item.poiLevel, item.category].filter(Boolean).slice(0, 3);
      byId[id] = {
        id,
        title: item.name || "",
        subtitle: item.address || item.openTime || "",
        ...(price ? { price } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
        ...(item.bookingUrl ? { bookingUrl: item.bookingUrl } : {}),
      };
      return {
        id,
        name: item.name,
        ...(item.address ? { address: item.address } : {}),
        ...(item.poiLevel ? { poiLevel: item.poiLevel } : {}),
        ...(item.ticketPrice != null ? { ticketPrice: item.ticketPrice } : {}),
        ...(item.latitude != null ? { latitude: item.latitude } : {}),
        ...(item.longitude != null ? { longitude: item.longitude } : {}),
        hasImage: Boolean(item.imageUrl),
        hasBookingLink: Boolean(item.bookingUrl),
      };
    });
    return {
      structuredContent: { ok: true, provider: rawResult.provider, count: compactItems.length, items: compactItems },
      _meta: { byId },
    };
  }

  if (
    (toolName === "flyai_search_flight" || toolName === "flyai_search_domestic_train") &&
    Array.isArray(rawResult.items)
  ) {
    const isTrain = toolName === "flyai_search_domestic_train";
    const prefix = isTrain ? "t" : "f";
    const mode = isTrain ? "train" : "flight";
    const byId = {};
    const compactItems = rawResult.items.map((item, idx) => {
      const id = `${prefix}${idx + 1}${suffix}`;
      const segments = normalizeFlyaiTransportSegments(item, mode);
      const price = item.price != null ? { amount: item.price, currency: "¥" } : undefined;
      byId[id] = {
        id,
        segments,
        ...(price ? { price } : {}),
        ...(item.bookingUrl ? { bookingUrl: item.bookingUrl } : {}),
      };
      return {
        id,
        segments,
        ...(item.price != null ? { price: item.price } : {}),
        hasBookingLink: Boolean(item.bookingUrl),
      };
    });
    return {
      structuredContent: { ok: true, provider: rawResult.provider, count: compactItems.length, items: compactItems },
      _meta: { byId },
    };
  }

  if (toolName === "search_images" && Array.isArray(rawResult.images)) {
    const byId = {};
    const compactImages = rawResult.images.map((img, idx) => {
      const id = `img${idx + 1}${suffix}`;
      byId[id] = {
        id,
        title: img.title || "",
        imageUrl: img.url || "",
        ...(img.pageUrl ? { url: img.pageUrl } : {}),
        ...(img.attribution ? { subtitle: img.attribution } : {}),
      };
      return {
        id,
        title: img.title || "",
        ...(img.attribution ? { attribution: img.attribution } : {}),
        hasImage: Boolean(img.url),
      };
    });
    return {
      structuredContent: { ok: true, query: rawResult.query, images: compactImages },
      _meta: { byId },
    };
  }

  return { structuredContent: rawResult };
}
