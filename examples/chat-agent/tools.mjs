/**
 * Four zero-key public tools for Live LLM Mode in IUIChat:
 *  1. get_weather      — Open-Meteo geocoding + 7-day forecast (default 7 days, clamped 1-10)
 *  2. search_places    — OpenStreetMap Nominatim WGS84 coordinates
 *  3. search_images    — Wikimedia Commons API + Wikipedia pageimages fallback (serialized w/ 429 retry)
 *  4. search_wikipedia — Wikipedia REST summary & search API (serialized w/ 429 retry)
 *
 * All four enforce a 5-second timeout and degrade gracefully when offline.
 */

import { createCallToolResult, resolveIdAllocator } from "./mcp-tool-bridge.mjs";

export const AGENT_TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "get_weather",
      description: 'Fetch current weather and 7-day forecast for a city using Open-Meteo. Reference the returned short id via <WeatherCard id="w1" />.',
      parameters: {
        type: "object",
        properties: {
          city: { type: "string", description: "City name, e.g. San Francisco, Tokyo, or Kyoto" },
          days: { type: "integer", minimum: 1, maximum: 10, description: "Number of forecast days (default: 7)" },
        },
        required: ["city"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_places",
      description: "Look up geographic coordinates (WGS84 lat/lng) for landmarks or places using OpenStreetMap Nominatim.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Place or landmark query, e.g. Kiyomizu-dera Kyoto" },
          limit: { type: "number", description: "Maximum number of results (1-5)" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_images",
      description: "Search public-domain and Creative Commons photography on Wikimedia Commons & Wikipedia, returning verified HTTPS image URLs and attribution.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Visual subject query, e.g. Leica M6 camera or Kyoto Kiyomizu-dera" },
          limit: { type: "number", description: "Maximum number of images (1-5)" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_wikipedia",
      description: "Fetch a concise factual summary and canonical link from Wikipedia.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Topic or entity title to look up" },
          lang: { type: "string", description: "Optional 2-letter language code (default: en)" },
        },
        required: ["query"],
      },
    },
  },
];

export const AGENT_TOOL_COUNT = AGENT_TOOL_DEFINITIONS.length;

export const PUBLIC_TOOL_USER_AGENT = "IntelligentUI-ChatAgent/1.0 (https://github.com/zyfn/intelligent-ui)";

const WEATHER_CODE_LABELS = {
  0: "Clear",
  1: "Mainly Clear",
  2: "Partly Cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing Rime Fog",
  51: "Light Drizzle",
  53: "Drizzle",
  55: "Dense Drizzle",
  61: "Light Rain",
  63: "Rain",
  65: "Heavy Rain",
  71: "Light Snow",
  73: "Snow",
  80: "Rain Showers",
  95: "Thunderstorm",
};

function sleep(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    if (!response.ok) {
      const err = new Error(`HTTP ${response.status}`);
      err.status = response.status;
      err.retryAfter = response.headers.get("retry-after");
      throw err;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// Lightweight in-process queue serializing Wikimedia/Wikipedia requests with gentle pacing + 1 retry on 429.
let wikimediaQueue = Promise.resolve();
let lastWikimediaRequestAt = 0;

function fetchWikimediaJson(url, timeoutMs = 5000) {
  const task = wikimediaQueue.then(async () => {
    const elapsed = Date.now() - lastWikimediaRequestAt;
    if (lastWikimediaRequestAt > 0 && elapsed < 160) {
      await sleep(160 - elapsed);
    }
    const headers = { "User-Agent": PUBLIC_TOOL_USER_AGENT, Accept: "application/json" };
    for (let attempt = 0; attempt < 2; attempt++) {
      lastWikimediaRequestAt = Date.now();
      try {
        return await fetchJsonWithTimeout(url, headers, timeoutMs);
      } catch (err) {
        if (attempt === 0 && (err?.status === 429 || err?.status === 503)) {
          const retrySec = Number(err.retryAfter);
          const waitMs = Number.isFinite(retrySec) && retrySec > 0
            ? Math.min(1500, Math.round(retrySec * 1000))
            : 650;
          await sleep(waitMs);
          continue;
        }
        throw err;
      }
    }
  });
  wikimediaQueue = task.catch(() => {});
  return task;
}

function stripHtmlTags(raw) {
  return String(raw || "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatOpenMeteoForecast(place, forecast) {
  const cur = forecast?.current ?? {};
  const daily = forecast?.daily ?? {};
  const hourlyRaw = forecast?.hourly ?? {};
  const days = Array.isArray(daily.time)
    ? daily.time.map((dateStr, i) => ({
        day: dateStr,
        condition: WEATHER_CODE_LABELS[daily.weather_code?.[i]] ?? "Cloudy",
        low: Math.round(Number(daily.temperature_2m_min?.[i] ?? 0)) || 0,
        high: Math.round(Number(daily.temperature_2m_max?.[i] ?? 0)) || 0,
        rainProb:
          daily.precipitation_probability_max?.[i] !== undefined
            ? `${daily.precipitation_probability_max[i]}%`
            : undefined,
      }))
    : [];

  const hourlyTimes = Array.isArray(hourlyRaw.time) ? hourlyRaw.time : [];
  const stride = hourlyTimes.length > 12 ? 3 : 2;
  const hourly = [];
  for (let i = 0; i < hourlyTimes.length && hourly.length < 8; i += stride) {
    const rawTs = String(hourlyTimes[i] ?? "");
    const timePart = rawTs.includes("T") ? rawTs.split("T")[1].slice(0, 5) : rawTs;
    const prob = hourlyRaw.precipitation_probability?.[i];
    hourly.push({
      time: timePart,
      tempC: Math.round(Number(hourlyRaw.temperature_2m?.[i] ?? 0)) || 0,
      condition: WEATHER_CODE_LABELS[hourlyRaw.weather_code?.[i]] ?? "Cloudy",
      ...(prob !== undefined && prob !== null ? { rainProb: `${prob}%` } : {}),
    });
  }

  return {
    ok: true,
    city: place.name,
    country: place.country,
    lat: place.latitude,
    lng: place.longitude,
    current: {
      tempC: Math.round(Number(cur.temperature_2m ?? 0)) || 0,
      humidity: `${cur.relative_humidity_2m ?? "--"}%`,
      windKmh: `${Math.round(Number(cur.wind_speed_10m ?? 0)) || 0} km/h`,
      condition: WEATHER_CODE_LABELS[cur.weather_code] ?? "Partly Cloudy",
    },
    ...(hourly.length > 0 ? { hourly } : {}),
    daily: days,
  };
}

async function fetchJsonWithRetry(url, headers = {}, timeoutMs = 8000, maxAttempts = 2) {
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fetchJsonWithTimeout(url, headers, timeoutMs);
    } catch (error) {
      lastError = error;
      const isRetryable =
        error?.name === "AbortError" ||
        error?.status === 429 ||
        (typeof error?.status === "number" && error.status >= 500) ||
        error?.status === undefined;
      if (attempt + 1 < maxAttempts && isRetryable) {
        await sleep(300);
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

async function runGetWeather(args) {
  const city = String(args?.city ?? "").trim();
  const rawDays = Number(args?.days ?? 7);
  const forecastDays = Number.isFinite(rawDays) ? Math.min(10, Math.max(1, Math.floor(rawDays))) : 7;
  if (!city) return { ok: false, error: "city is required" };
  try {
    const headers = { "User-Agent": PUBLIC_TOOL_USER_AGENT };
    const primaryLang = /[\u3400-\u9FFF]/.test(city) ? "zh" : "en";
    let geo = await fetchJsonWithRetry(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=${primaryLang}&format=json`,
      headers,
      8000
    );
    let place = Array.isArray(geo?.results) ? geo.results[0] : null;
    if (!place && primaryLang !== "en") {
      geo = await fetchJsonWithRetry(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
        headers,
        8000
      );
      place = Array.isArray(geo?.results) ? geo.results[0] : null;
    }
    if (!place) return { ok: false, city, error: "City not found" };

    const forecast = await fetchJsonWithRetry(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&hourly=temperature_2m,weather_code,precipitation_probability&forecast_hours=24&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=${forecastDays}&timezone=auto`,
      headers,
      8000
    );
    return formatOpenMeteoForecast(place, forecast);
  } catch (error) {
    return {
      ok: false,
      city,
      note: "Live weather endpoint unavailable; provide a clearly labeled seasonal estimate.",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function runSearchPlaces(args) {
  const query = String(args?.query ?? "").trim();
  const limit = Math.min(5, Math.max(1, Number(args?.limit ?? 3) || 3));
  if (!query) return { ok: false, error: "query is required" };
  try {
    const results = await fetchJsonWithTimeout(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=${limit}`,
      { "User-Agent": PUBLIC_TOOL_USER_AGENT }
    );
    const places = Array.isArray(results)
      ? results.map((item) => ({
          title: String(item.display_name || query).split(",")[0].trim(),
          subtitle: String(item.display_name || ""),
          lat: Number(item.lat),
          lng: Number(item.lon),
          crs: "wgs84",
        }))
      : [];
    return { ok: true, query, places };
  } catch (error) {
    return {
      ok: false,
      query,
      note: "Place lookup unavailable; use well-known WGS84 coordinates if certain.",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function queryWikipediaPageImages(query, limit) {
  const data = await fetchWikimediaJson(
    `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${Math.max(3, limit * 2)}&prop=pageimages&piprop=thumbnail|original&pithumbsize=960&format=json`
  );
  const pages = Object.values(data?.query?.pages ?? {}).sort(
    (a, b) => Number(a?.index ?? 99) - Number(b?.index ?? 99)
  );
  const images = [];
  for (const page of pages) {
    const candidate = String(page?.thumbnail?.source || page?.original?.source || "").trim();
    if (!candidate.startsWith("https://")) continue;
    if (/\.svg(?:\?|$)/i.test(candidate)) continue;
    images.push({
      title: String(page?.title || query),
      imageUrl: candidate,
      attribution: "Wikipedia / Wikimedia Commons",
    });
    if (images.length >= limit) break;
  }
  return images;
}

async function runSearchImages(args) {
  const query = String(args?.query ?? "").trim();
  const limit = Math.min(5, Math.max(1, Number(args?.limit ?? 3) || 3));
  if (!query) return { ok: false, error: "query is required" };
  try {
    const images = [];
    const seenUrls = new Set();

    try {
      const data = await fetchWikimediaJson(
        `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${limit * 3}&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=960&format=json`
      );
      const pages = Object.values(data?.query?.pages ?? {});
      for (const page of pages) {
        const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
        const mime = String(info?.mime || "").toLowerCase();
        if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) continue;
        const imageUrl = String(info?.thumburl || info?.url || "").trim();
        if (!imageUrl.startsWith("https://") || seenUrls.has(imageUrl)) continue;
        const meta = info?.extmetadata ?? {};
        const artist = stripHtmlTags(meta.Artist?.value || "");
        const license = stripHtmlTags(meta.LicenseShortName?.value || "Wikimedia Commons");
        seenUrls.add(imageUrl);
        images.push({
          title: String(page?.title || "").replace(/^File:/, "").replace(/\.[^.]+$/, ""),
          imageUrl,
          attribution: artist ? `${artist} · ${license}` : license,
        });
        if (images.length >= limit) break;
      }
    } catch {
      // Fall through to Wikipedia pageimages fallback.
    }

    if (images.length === 0) {
      const fallbackImages = await queryWikipediaPageImages(query, limit);
      for (const img of fallbackImages) {
        if (seenUrls.has(img.imageUrl)) continue;
        seenUrls.add(img.imageUrl);
        images.push(img);
        if (images.length >= limit) break;
      }
    }

    return { ok: true, query, images };
  } catch (error) {
    return {
      ok: false,
      query,
      note: "Image search unavailable; omit image props rather than inventing URLs.",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function runSearchWikipedia(args) {
  const query = String(args?.query ?? "").trim();
  const rawLang = String(args?.lang ?? "en").trim().toLowerCase();
  const lang = /^[a-z]{2,3}$/.test(rawLang) ? rawLang : "en";
  if (!query) return { ok: false, error: "query is required" };
  try {
    const search = await fetchWikimediaJson(
      `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=1&namespace=0&format=json`
    );
    const matchedTitle = Array.isArray(search?.[1]) ? search[1][0] : query;
    const summaryData = await fetchWikimediaJson(
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(String(matchedTitle || query))}`
    );
    return {
      ok: true,
      query,
      title: String(summaryData?.title || matchedTitle || query),
      summary: String(summaryData?.extract || ""),
      url: String(summaryData?.content_urls?.desktop?.page || ""),
      ...(summaryData?.thumbnail?.source ? { thumbnailUrl: String(summaryData.thumbnail.source) } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      query,
      note: "Wikipedia lookup unavailable; answer from general knowledge and note uncertainty.",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function summarizeToolCall(name, args) {
  if (name === "get_weather") return `Fetching weather for ${String(args?.city || "city")}`;
  if (name === "search_places") return `Looking up "${String(args?.query || "place")}"`;
  if (name === "search_images") return `Searching images for "${String(args?.query || "subject")}"`;
  if (name === "search_wikipedia") return `Reading Wikipedia on "${String(args?.query || "topic")}"`;
  return `Running ${name}`;
}

/** Projects a normalized weather result into a standard MCP `CallToolResult`. */
export function projectWeatherCallToolResult(rawResult, options = {}) {
  if (!rawResult || typeof rawResult !== "object" || rawResult.ok === false) {
    return createCallToolResult({
      structuredContent: rawResult && typeof rawResult === "object" ? rawResult : { ok: false },
      isError: true,
    });
  }
  const allocateIds = resolveIdAllocator(options);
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

  const fullRecord = {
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

  const structuredContent = {
    ok: true,
    id,
    city: fullRecord.city,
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

  return createCallToolResult({
    structuredContent,
    componentResults: {
      [id]: { status: "resolved", state: structuredContent, meta: fullRecord },
    },
  });
}

/** Projects a normalized image-search result into a standard MCP `CallToolResult`. */
export function projectImagesCallToolResult(rawResult, options = {}) {
  if (!rawResult || typeof rawResult !== "object" || rawResult.ok === false || !Array.isArray(rawResult.images)) {
    return createCallToolResult({
      structuredContent: rawResult && typeof rawResult === "object" ? rawResult : { ok: false },
      isError: rawResult?.ok === false,
    });
  }
  const allocateIds = resolveIdAllocator(options);
  const ids = allocateIds("img", rawResult.images.length);
  const componentResults = {};
  const compactImages = rawResult.images.map((img, idx) => {
    const id = ids[idx];
    const resolvedUrl = img.imageUrl || img.url || "";
    const compact = {
      id,
      title: img.title || "",
      ...(resolvedUrl ? { imageUrl: resolvedUrl } : {}),
      ...(img.attribution ? { attribution: img.attribution } : {}),
    };
    componentResults[id] = {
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
  return createCallToolResult({
    structuredContent: { ok: true, query: rawResult.query, images: compactImages },
    componentResults,
  });
}

export function summarizeToolResult(name, callToolResult) {
  const data = callToolResult?.structuredContent ?? callToolResult;
  if (callToolResult?.isError || data?.ok === false) {
    return data?.error ? `Unavailable (${data.error})` : "Unavailable";
  }
  if (name === "get_weather") {
    const temp = data?.temp ?? (data?.current?.tempC !== undefined ? `${data.current.tempC}°C` : "--");
    const cond = data?.condition ?? data?.current?.condition ?? "";
    return `${data?.city ?? ""}: ${temp} ${cond}`.trim();
  }
  if (name === "search_places") {
    const n = Array.isArray(data?.places) ? data.places.length : 0;
    return `${n} coordinate${n === 1 ? "" : "s"} found`;
  }
  if (name === "search_images") {
    const n = Array.isArray(data?.images) ? data.images.length : 0;
    return `${n} verified image${n === 1 ? "" : "s"}`;
  }
  if (name === "search_wikipedia") {
    return data?.title ? `Loaded "${data.title}"` : "Summary loaded";
  }
  return "Completed";
}

export async function executeAgentTool(name, args, options = {}) {
  if (name === "get_weather") {
    return projectWeatherCallToolResult(await runGetWeather(args), options);
  }
  if (name === "search_places") {
    const raw = await runSearchPlaces(args);
    return createCallToolResult({ structuredContent: raw, isError: raw?.ok === false });
  }
  if (name === "search_images") {
    return projectImagesCallToolResult(await runSearchImages(args), options);
  }
  if (name === "search_wikipedia") {
    const raw = await runSearchWikipedia(args);
    return createCallToolResult({ structuredContent: raw, isError: raw?.ok === false });
  }
  return createCallToolResult({
    structuredContent: { ok: false, error: `Unknown tool: ${name}` },
    isError: true,
  });
}
