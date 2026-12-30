import { createCallToolResult, resolveIdAllocator } from "../mcp-tool-bridge.mjs";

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

async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = 5000, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const response = await fetch(url, { headers, signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal });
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
          daily.precipitation_probability_max?.[i] != null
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

async function fetchJsonWithRetry(url, headers = {}, timeoutMs = 8000, signal, maxAttempts = 2) {
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fetchJsonWithTimeout(url, headers, timeoutMs, signal);
    } catch (error) {
      signal?.throwIfAborted();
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

export async function runGetWeather(args, signal) {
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
      8000, signal
    );
    let place = Array.isArray(geo?.results) ? geo.results[0] : null;
    if (!place && primaryLang !== "en") {
      geo = await fetchJsonWithRetry(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
        headers,
        8000, signal
      );
      place = Array.isArray(geo?.results) ? geo.results[0] : null;
    }
    if (!place) return { ok: false, city, error: "City not found" };

    const forecast = await fetchJsonWithRetry(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&hourly=temperature_2m,weather_code,precipitation_probability&forecast_hours=24&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=${forecastDays}&timezone=auto`,
      headers,
      8000, signal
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

export async function runSearchPlaces(args, signal) {
  const query = String(args?.query ?? "").trim();
  const limit = Math.min(5, Math.max(1, Number(args?.limit ?? 3) || 3));
  if (!query) return { ok: false, error: "query is required" };
  try {
    const results = await fetchJsonWithTimeout(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=${limit}`,
      { "User-Agent": PUBLIC_TOOL_USER_AGENT }, 5000, signal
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

export function projectWeatherCallToolResult(rawResult, options = {}) {
  if (!rawResult || typeof rawResult !== "object" || rawResult.ok === false) {
    return createCallToolResult({
      content: rawResult && typeof rawResult === "object" ? rawResult : { ok: false },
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

  const summary = {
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
    ...(daily.length <= 1 && hourly.length > 0
      ? {
          hourlySummary: hourly.slice(0, 8).map((h) => ({
            time: h.time,
            tempC: h.tempC,
            condition: h.condition,
            ...(h.rainProb ? { rainProb: h.rainProb } : {}),
          })),
        }
      : {}),
  };

  return createCallToolResult({
    content: summary,
    structuredContent: {
      componentResults: {
        [id]: { status: "resolved", state: fullRecord },
      },
    },
  });
}

/** Projects a normalized place-search result into a standard MCP `CallToolResult` with `pl` map marker IDs. */
export function projectPlacesCallToolResult(rawResult, options = {}) {
  if (!rawResult || typeof rawResult !== "object" || rawResult.ok === false) {
    return createCallToolResult({
      content: rawResult && typeof rawResult === "object" ? rawResult : { ok: false },
      isError: true,
    });
  }
  const rawPlaces = Array.isArray(rawResult.places) ? rawResult.places : [];
  const validPlaces = rawPlaces.filter((item) => {
    if (!item || typeof item !== "object") return false;
    const lat = Number(item.lat);
    const lng = Number(item.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  });
  const allocateIds = resolveIdAllocator(options);
  const ids = allocateIds("pl", validPlaces.length);
  const componentResults = {};
  const places = validPlaces.map((item, idx) => {
    const id = ids[idx];
    const lat = Number(item.lat);
    const lng = Number(item.lng);
    const title = String(item.title || rawResult.query || id).trim();
    const subtitle = typeof item.subtitle === "string" ? item.subtitle.trim() : "";
    const record = {
      id,
      title,
      ...(subtitle ? { subtitle } : {}),
      lat,
      lng,
      crs: "wgs84",
    };
    componentResults[id] = {
      status: "resolved",
      state: record,
    };
    return record;
  });
  return createCallToolResult({
    content: { ok: true, query: rawResult.query, places },
    structuredContent: {
      query: rawResult.query,
      places,
      ...(Object.keys(componentResults).length > 0 ? { componentResults } : {}),
    },
  });
}
