/**
 * Layer 2 — Tool Gateway / Data Separation Adapter.
 *
 * Splits verbose raw tool outputs directly into two clean, explicit channels:
 * - `forModel`: compact decision JSON with session-unique short `id` references
 *   (e.g. `h1..h10`, next search `h11..h20`, `t1..t10`, `w1`) and ZERO long image URLs or booking links.
 * - `entityResults`: `Record<id, ComponentResultEnvelope>` ready to persist in `tool_artifacts` and
 *   hydrate out-of-band via `uiSession.setComponentResults(entityResults)` -> `useComponentResult(id)`.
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

function extractFlyaiItems(rawResult) {
  if (Array.isArray(rawResult.data?.itemList)) return rawResult.data.itemList;
  if (Array.isArray(rawResult.items)) return rawResult.items;
  return null;
}

/**
 * In-request monotonic ID allocator for stateless endpoints (`POST /api/chat`).
 * Session-backed turns instead pass `SessionStore.allocateEntityIds(...)` so IDs stay unique across turns.
 */
export function createLocalIdAllocator() {
  const counters = Object.create(null);
  return (prefix, count) => {
    const start = counters[prefix] || 0;
    const ids = [];
    for (let i = 1; i <= count; i++) {
      ids.push(`${prefix}${start + i}`);
    }
    counters[prefix] = start + count;
    return ids;
  };
}

function resolveAllocator(optionsOrBatchIndex) {
  if (optionsOrBatchIndex && typeof optionsOrBatchIndex === "object" && typeof optionsOrBatchIndex.allocateIds === "function") {
    return optionsOrBatchIndex.allocateIds;
  }
  const batchIndex = typeof optionsOrBatchIndex === "number" ? optionsOrBatchIndex : 1;
  const suffix = batchIndex > 1 ? `_${batchIndex}` : "";
  return (prefix, count) => {
    const ids = [];
    for (let i = 1; i <= count; i++) {
      ids.push(`${prefix}${i}${suffix}`);
    }
    return ids;
  };
}

/**
 * Adapts a raw agent tool result into `{ forModel, entityResults }`:
 * - `forModel` enters LLM context (strictly stripped of verified media/booking URLs).
 * - `entityResults` maps each entity `id` to a `ComponentResultEnvelope` ready for `tool_artifacts`
 *   persistence and `uiSession.setComponentResults(...)`.
 */
export function adaptToolResult(toolName, rawResult, optionsOrBatchIndex = 1) {
  if (!rawResult || typeof rawResult !== "object" || rawResult.ok === false) {
    return {
      forModel: rawResult && typeof rawResult === "object" ? rawResult : { ok: false },
      entityResults: {},
    };
  }

  const allocateIds = resolveAllocator(optionsOrBatchIndex);

  if (toolName === "get_weather") {
    const [id] = allocateIds("w", 1);
    const daily = Array.isArray(rawResult.daily) ? rawResult.daily : [];
    const hourly = Array.isArray(rawResult.hourly) ? rawResult.hourly : [];
    const cur = rawResult.current && typeof rawResult.current === "object" ? rawResult.current : {};
    const firstDay = daily[0];
    const temp = cur.tempC !== undefined ? `${cur.tempC}°C` : rawResult.temp;
    const condition = cur.condition ?? rawResult.condition ?? firstDay?.condition ?? "";
    const tempRange =
      rawResult.tempRange ??
      (firstDay && firstDay.low !== undefined && firstDay.high !== undefined
        ? `${firstDay.low}°–${firstDay.high}°C`
        : undefined);
    const date = rawResult.date ?? (daily.length >= 2 ? `${daily.length}-Day` : firstDay?.day);
    const humidity = cur.humidity ?? rawResult.humidity;
    const wind = cur.windKmh ?? rawResult.wind;

    const record = {
      id,
      city: rawResult.city || "",
      ...(date ? { date } : {}),
      ...(condition ? { condition } : {}),
      ...(temp !== undefined ? { temp } : {}),
      ...(tempRange ? { tempRange } : {}),
      ...(humidity ? { humidity } : {}),
      ...(wind ? { wind } : {}),
      ...(rawResult.tip ? { tip: rawResult.tip } : {}),
      ...(hourly.length > 0 ? { hourly } : {}),
      ...(daily.length > 0 ? { daily } : {}),
    };

    const forModel = {
      ok: true,
      id,
      city: record.city,
      ...(rawResult.country ? { country: rawResult.country } : {}),
      ...(rawResult.lat != null ? { lat: rawResult.lat } : {}),
      ...(rawResult.lng != null ? { lng: rawResult.lng } : {}),
      ...(date ? { date } : {}),
      ...(condition ? { condition } : {}),
      ...(temp !== undefined ? { temp } : {}),
      ...(tempRange ? { tempRange } : {}),
      ...(humidity ? { humidity } : {}),
      ...(wind ? { wind } : {}),
      ...(daily.length > 0
        ? {
            dailySummary: daily.slice(0, 7).map((d) => ({
              day: d.day,
              condition: d.condition,
              low: d.low,
              high: d.high,
              ...(d.rainProb ? { rainProb: d.rainProb } : {}),
            })),
          }
        : {}),
    };

    return {
      forModel,
      entityResults: {
        [id]: { status: "resolved", state: forModel, meta: record },
      },
    };
  }

  if (toolName === "flyai_search_hotels") {
    const rawItems = extractFlyaiItems(rawResult);
    if (!rawItems) return { forModel: rawResult, entityResults: {} };
    const ids = allocateIds("h", rawItems.length);
    const entityResults = {};
    const compactItems = rawItems.map((item, idx) => {
      const id = ids[idx];
      const price = item.price != null ? { amount: item.price, currency: "¥", unit: "/晚" } : undefined;
      const tags = [item.star, item.brandName].filter(Boolean).slice(0, 3);
      const compact = {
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
      entityResults[id] = {
        status: "resolved",
        state: compact,
        meta: {
          id,
          title: item.name || "",
          subtitle: item.address || item.interestsPoi || "",
          ...(price ? { price } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
          ...(item.bookingUrl ? { bookingUrl: item.bookingUrl } : {}),
        },
      };
      return compact;
    });
    return {
      forModel: { ok: true, count: compactItems.length, items: compactItems },
      entityResults,
    };
  }

  if (toolName === "flyai_search_poi") {
    const rawItems = extractFlyaiItems(rawResult);
    if (!rawItems) return { forModel: rawResult, entityResults: {} };
    const ids = allocateIds("p", rawItems.length);
    const entityResults = {};
    const compactItems = rawItems.map((item, idx) => {
      const id = ids[idx];
      const rawTicketPrice = item.ticketPrice ?? item.price;
      const price = rawTicketPrice != null ? { amount: rawTicketPrice, currency: "¥" } : undefined;
      const tags = [item.poiLevel, item.category].filter(Boolean).slice(0, 3);
      const compact = {
        id,
        name: item.name,
        ...(item.address ? { address: item.address } : {}),
        ...(item.poiLevel ? { poiLevel: item.poiLevel } : {}),
        ...(rawTicketPrice != null ? { ticketPrice: rawTicketPrice } : {}),
        ...(item.latitude != null ? { latitude: item.latitude } : {}),
        ...(item.longitude != null ? { longitude: item.longitude } : {}),
        hasImage: Boolean(item.imageUrl),
        hasBookingLink: Boolean(item.bookingUrl),
      };
      entityResults[id] = {
        status: "resolved",
        state: compact,
        meta: {
          id,
          title: item.name || "",
          subtitle: item.address || item.openTime || "",
          ...(item.description ? { description: item.description } : {}),
          ...(price ? { price } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
          ...(item.bookingUrl ? { bookingUrl: item.bookingUrl } : {}),
        },
      };
      return compact;
    });
    return {
      forModel: { ok: true, count: compactItems.length, items: compactItems },
      entityResults,
    };
  }

  if (toolName === "flyai_search_flight" || toolName === "flyai_search_domestic_train") {
    const rawItems = extractFlyaiItems(rawResult);
    if (!rawItems) return { forModel: rawResult, entityResults: {} };
    const isTrain = toolName === "flyai_search_domestic_train";
    const prefix = isTrain ? "t" : "f";
    const mode = isTrain ? "train" : "flight";
    const ids = allocateIds(prefix, rawItems.length);
    const entityResults = {};
    const compactItems = rawItems.map((item, idx) => {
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
        ...(item.price != null ? { price: item.price } : {}),
        hasBookingLink: Boolean(item.bookingUrl),
      };
      entityResults[id] = {
        status: "resolved",
        state: compact,
        meta: {
          id,
          ...(carrierName ? { carrierName } : {}),
          segments,
          ...(Array.isArray(item.tags) && item.tags.length > 0 ? { tags: item.tags } : {}),
          ...(price ? { price } : {}),
          ...(item.bookingUrl ? { bookingUrl: item.bookingUrl } : {}),
        },
      };
      return compact;
    });
    return {
      forModel: { ok: true, count: compactItems.length, items: compactItems },
      entityResults,
    };
  }

  if (toolName === "search_images" && Array.isArray(rawResult.images)) {
    const ids = allocateIds("img", rawResult.images.length);
    const entityResults = {};
    const compactImages = rawResult.images.map((img, idx) => {
      const id = ids[idx];
      const resolvedUrl = img.imageUrl || img.url || "";
      const compact = {
        id,
        title: img.title || "",
        ...(resolvedUrl ? { imageUrl: resolvedUrl } : {}),
        ...(img.attribution ? { attribution: img.attribution } : {}),
      };
      entityResults[id] = {
        status: "resolved",
        state: compact,
        meta: {
          id,
          title: img.title || "",
          imageUrl: resolvedUrl,
          ...(img.pageUrl ? { url: img.pageUrl } : {}),
          ...(img.attribution ? { subtitle: img.attribution } : {}),
        },
      };
      return compact;
    });
    return {
      forModel: { ok: true, query: rawResult.query, images: compactImages },
      entityResults,
    };
  }

  return { forModel: rawResult, entityResults: {} };
}
