/**
 * Four public FlyAI travel tools powered by the public `@fly-ai/flyai-cli` npm package:
 *  - flyai_search_poi
 *  - flyai_search_hotels
 *  - flyai_search_flight
 *  - flyai_search_domestic_train
 *
 * Automatically active when `FLYAI_API_KEY` is configured and gracefully inactive otherwise.
 */
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const MAX_MODEL_ITEMS = 20;
const MAX_MODEL_CHARACTERS = 160_000;
const DEFAULT_TIMEOUT_MS = 15_000;

export const FLYAI_POI_CATEGORIES = [
  "自然风光", "山湖田园", "森林丛林", "峡谷瀑布", "沙滩海岛", "沙漠草原",
  "人文古迹", "古镇古村", "历史古迹", "园林花园", "宗教场所", "公园乐园",
  "主题乐园", "水上乐园", "影视基地", "动物园", "植物园", "海洋馆",
  "体育场馆", "演出赛事", "剧院剧场", "博物馆", "纪念馆", "展览馆",
  "地标建筑", "市集", "文创街区", "城市观光", "户外活动", "滑雪",
  "漂流", "冲浪", "潜水", "露营", "温泉",
];

export const FLYAI_OPERATIONS = {
  search_poi: {
    command: "search-poi",
    fields: ["keyword", "cityName", "poiLevel", "category"],
  },
  search_hotels: {
    command: "search-hotel",
    fields: [
      "keyWords", "destName", "poiName", "checkInDate", "checkOutDate",
      "maxPrice", "hotelStars", "hotelTypes", "sort", "hotelBedTypes",
    ],
  },
  search_flight: {
    command: "search-flight",
    fields: [
      "origin", "destination", "depDate", "backDate", "depDateStart", "depDateEnd",
      "backDateStart", "backDateEnd", "journeyType", "seatClassName", "transportNo",
      "transferCity", "depHourStart", "depHourEnd", "arrHourStart", "arrHourEnd",
      "totalDurationHour", "maxPrice", "sortType",
    ],
  },
  search_domestic_train: {
    command: "search-train",
    fields: [
      "origin", "destination", "depDate", "backDate", "depDateStart", "depDateEnd",
      "backDateStart", "backDateEnd", "depHourStart", "depHourEnd", "arrHourStart",
      "arrHourEnd", "totalDurationHour", "seatClassName", "transportNo",
      "journeyType", "transferCity", "sortType", "maxPrice",
    ],
  },
};

const USAGE_BOUNDARY =
  'Reference returned items by their short id in <ProductCard id="..." reason="..." /> or <TransportCard id="..." />; verified photos and booking URLs hydrate out-of-band from tool metadata. Never fabricate IDs or URLs, and never claim a booking is completed.';

export const FLYAI_TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "flyai_search_poi",
      description: `Search attractions, tickets, verified photos, and details via FlyAI. ${USAGE_BOUNDARY}`,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          keyword: { type: "string", description: "Attraction keyword" },
          cityName: { type: "string", description: "City name (required)", minLength: 1 },
          poiLevel: { type: "integer", minimum: 1, maximum: 5, description: "Optional POI grade (1-5)" },
          category: { type: "string", enum: FLYAI_POI_CATEGORIES, description: "Optional attraction category" },
        },
        required: ["cityName"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "flyai_search_hotels",
      description: `Search hotels, verified photos, booking links, and reference rates via FlyAI. ${USAGE_BOUNDARY}`,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          keyWords: { type: "string", description: "Hotel keyword" },
          destName: { type: "string", description: "Destination country, province, city, or district (required)" },
          poiName: { type: "string", description: "Nearby landmark or district" },
          checkInDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Check-in date YYYY-MM-DD" },
          checkOutDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Check-out date YYYY-MM-DD" },
          maxPrice: { type: "integer", minimum: 0, description: "Maximum nightly price" },
          hotelStars: { type: "string", description: "Hotel star level" },
          hotelTypes: { type: "string", description: "Hotel category" },
          sort: { type: "string", description: "Sort order" },
          hotelBedTypes: { type: "string", description: "Bed types: king, twin, multi (comma-separated)" },
        },
        required: ["destName"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "flyai_search_flight",
      description: `Search direct and connecting flights via FlyAI (local times, duration in minutes). ${USAGE_BOUNDARY}`,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          origin: { type: "string", description: "Origin city or airport" },
          destination: { type: "string", description: "Destination city or airport" },
          depDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Departure date YYYY-MM-DD" },
          backDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Return date YYYY-MM-DD" },
          depDateStart: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          depDateEnd: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          backDateStart: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          backDateEnd: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          journeyType: { type: "integer", minimum: 1, maximum: 2, description: "1=direct, 2=transfer" },
          seatClassName: { type: "string", description: "Cabin class filter" },
          transportNo: { type: "string", description: "Flight number filter" },
          transferCity: { type: "string", description: "Transfer city filter" },
          depHourStart: { type: "integer", minimum: 0, maximum: 23 },
          depHourEnd: { type: "integer", minimum: 0, maximum: 23 },
          arrHourStart: { type: "integer", minimum: 0, maximum: 23 },
          arrHourEnd: { type: "integer", minimum: 0, maximum: 23 },
          totalDurationHour: { type: "number", minimum: 0 },
          maxPrice: { type: "integer", minimum: 0 },
          sortType: { type: "integer", minimum: 1, maximum: 8 },
        },
        required: ["origin", "destination"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "flyai_search_domestic_train",
      description: `Search domestic high-speed rail and train routes via FlyAI (local times, duration in minutes). ${USAGE_BOUNDARY}`,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          origin: { type: "string", description: "Origin city or station" },
          destination: { type: "string", description: "Destination city or station" },
          depDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Departure date YYYY-MM-DD" },
          backDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Return date YYYY-MM-DD" },
          depDateStart: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          depDateEnd: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          backDateStart: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          backDateEnd: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          depHourStart: { type: "integer", minimum: 0, maximum: 23 },
          depHourEnd: { type: "integer", minimum: 0, maximum: 23 },
          arrHourStart: { type: "integer", minimum: 0, maximum: 23 },
          arrHourEnd: { type: "integer", minimum: 0, maximum: 23 },
          totalDurationHour: { type: "number", minimum: 0 },
          seatClassName: { type: "string", description: "Seat class filter" },
          transportNo: { type: "string", description: "Train number filter" },
          journeyType: { type: "integer", minimum: 1, maximum: 2 },
          transferCity: { type: "string" },
          sortType: { type: "integer", minimum: 1, maximum: 8 },
          maxPrice: { type: "integer", minimum: 0 },
        },
        required: ["origin", "destination"],
      },
    },
  },
];

/** Explicit operation & flag allowlist for `@fly-ai/flyai-cli@1.0.16`. */
export function flyaiCommandArguments(command, args = {}) {
  const operation = FLYAI_OPERATIONS[command];
  if (!operation) throw new Error(`Unregistered FlyAI command: ${String(command)}`);
  const argv = [operation.command];
  for (const field of operation.fields) {
    if (args && args[field] !== undefined && args[field] !== null) {
      const flag = `--${field.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`;
      argv.push(flag, String(args[field]));
    }
  }
  return argv;
}

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function pick(source, fields) {
  const out = {};
  for (const field of fields) {
    const val = source[field];
    if (val == null || (typeof val === "string" && !val.trim())) continue;
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      out[field] = val;
    }
  }
  return out;
}

function addUrl(target, field, value) {
  if (typeof value === "string" && value.trim()) {
    target[field] = value;
  }
}

function projectStops(value) {
  return (Array.isArray(value) ? value : []).flatMap((item) => {
    const stop = asObject(item);
    return stop
      ? [pick(stop, ["cityName", "stationName", "depTerm", "arrTerm", "depDateTime", "arrDateTime", "duration"])]
      : [];
  });
}

function projectJourneys(value) {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const journey = asObject(entry);
    if (!journey) return [];
    const projected = pick(journey, ["journeyType", "totalDuration", "transferDuration"]);
    projected.segments = (Array.isArray(journey.segments) ? journey.segments : []).flatMap((segEntry) => {
      const segment = asObject(segEntry);
      if (!segment) return [];
      const out = pick(segment, [
        "marketingTransportNo", "marketingTransportName", "depCityName", "arrCityName",
        "depStationName", "arrStationName", "depStationCode", "arrStationCode",
        "depTerm", "arrTerm", "depDateTime", "arrDateTime", "seatClassName", "quantity", "duration",
      ]);
      const stopInfos = projectStops(segment.stopInfos);
      if (stopInfos.length) out.stopInfos = stopInfos;
      return [out];
    });
    return [projected];
  });
}

function projectCoreItem(command, item) {
  if (command === "search_hotels") {
    const out = pick(item, [
      "shId", "name", "address", "brandName", "star", "price",
      "decorationTime", "interestsPoi", "latitude", "longitude",
    ]);
    addUrl(out, "imageUrl", item.mainPic);
    addUrl(out, "bookingUrl", item.detailUrl);
    return out;
  }
  if (command === "search_poi") {
    const out = pick(item, [
      "id", "name", "address", "description", "category",
      "poiLevel", "freePoiStatus", "latitude", "longitude",
    ]);
    addUrl(out, "imageUrl", item.mainPic);
    addUrl(out, "bookingUrl", item.jumpUrl);
    const ticket = asObject(item.ticketInfo);
    if (ticket) Object.assign(out, pick(ticket, ["ticketName", "price", "priceDate"]));
    return out;
  }
  const out = pick(
    { price: command === "search_flight" ? item.ticketPrice : item.price, totalDuration: item.totalDuration },
    ["price", "totalDuration"]
  );
  addUrl(out, "bookingUrl", item.jumpUrl);
  out.journeys = projectJourneys(item.journeys);
  if (command === "search_flight" && Array.isArray(item.tags)) {
    const tags = item.tags.filter((t) => typeof t === "string" && t.trim());
    if (tags.length) out.tags = tags;
  }
  return out;
}

/** Normalizes raw FlyAI CLI JSON into compact allowlisted model facts. */
export function adaptFlyaiResult(command, rawResult) {
  const payload = asObject(rawResult);
  if (!payload || (payload.status !== 0 && payload.status !== "0")) {
    throw new Error(`FlyAI query failed: ${typeof payload?.message === "string" ? payload.message : "invalid status"}`);
  }
  const data = payload.data === null && payload.message === "empty" ? { itemList: [] } : asObject(payload.data);
  if (!Array.isArray(data?.itemList)) {
    throw new Error("FlyAI response is missing itemList");
  }
  const items = data.itemList.slice(0, MAX_MODEL_ITEMS).flatMap((entry) => {
    const item = asObject(entry);
    return item ? [projectCoreItem(command, item)] : [];
  });
  const normalized = {
    ok: true,
    status: 0,
    data: { itemList: items },
    totalReturned: data.itemList.length,
    truncated: data.itemList.length > items.length,
  };
  if (JSON.stringify(normalized).length > MAX_MODEL_CHARACTERS) {
    throw new Error("FlyAI result exceeded size cap; narrow your query");
  }
  return normalized;
}

function cleanSubprocessEnv(env, apiKey) {
  const safe = {};
  for (const key of ["PATH", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"]) {
    if (env[key] !== undefined) safe[key] = String(env[key]);
  }
  safe.FLYAI_API_KEY = apiKey;
  safe.FLYAI_JSON = "1";
  return safe;
}

export function isFlyaiToolName(name) {
  return typeof name === "string" && name.startsWith("flyai_") && Object.prototype.hasOwnProperty.call(FLYAI_OPERATIONS, name.slice(6));
}

export function createFlyaiExecutor(env = {}) {
  const apiKey = String(env.FLYAI_API_KEY || "").trim();
  const parsedTimeout = Number(env.FLYAI_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout >= 1000 && parsedTimeout <= 120_000
    ? Math.floor(parsedTimeout)
    : DEFAULT_TIMEOUT_MS;
  const enabled = Boolean(apiKey);

  const toolDefinitions = enabled ? FLYAI_TOOL_DEFINITIONS : [];
  const toolNames = toolDefinitions.map((t) => t.function.name);

  async function execute(name, args = {}, signal) {
    if (!enabled) {
      return { ok: false, error: "FLYAI_API_KEY is not configured" };
    }
    if (!isFlyaiToolName(name)) {
      return { ok: false, error: `Unknown FlyAI tool: ${String(name)}` };
    }
    const command = name.slice(6);
    try {
      const entry = join(dirname(require.resolve("@fly-ai/flyai-cli/package.json")), "dist/flyai-bundle.cjs");
      const argv = flyaiCommandArguments(command, args);
      const { stdout } = await execFileAsync(process.execPath, [entry, ...argv], {
        encoding: "utf8",
        timeout: timeoutMs,
        maxBuffer: 1_000_000,
        signal,
        env: cleanSubprocessEnv(env, apiKey),
      });
      const raw = JSON.parse(stdout.trim());
      return adaptFlyaiResult(command, raw);
    } catch (error) {
      if (signal?.aborted) throw error;
      const failure = error || {};
      const stderr = typeof failure.stderr === "string" ? failure.stderr : "";
      const argErr =
        stderr.match(/^Error: (--[a-z-]+ [^\r\n]+)/m)?.[1] ??
        stderr.match(/^error: (required option '--[a-z-]+(?: <[^>]+>)?' not specified)/m)?.[1];
      if (argErr) {
        const redacted = argErr.split(apiKey).join("[redacted]").slice(0, 400);
        return { ok: false, error: `FlyAI argument error: ${redacted}` };
      }
      if (failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
        return { ok: false, error: "FlyAI result exceeded buffer limit; narrow query filters" };
      }
      if (failure.killed) {
        return { ok: false, error: "FlyAI query timed out" };
      }
      return { ok: false, error: error instanceof Error ? error.message.split(apiKey).join("[redacted]") : "FlyAI execution failed" };
    }
  }

  function summarizeCall(name, args = {}) {
    if (name === "flyai_search_hotels") return `Searching hotels in ${String(args.destName || "destination")}`;
    if (name === "flyai_search_poi") return `Searching attractions in ${String(args.cityName || "city")}`;
    if (name === "flyai_search_flight") return `Searching flights ${String(args.origin || "")} -> ${String(args.destination || "")}`.trim();
    if (name === "flyai_search_domestic_train") return `Searching trains ${String(args.origin || "")} -> ${String(args.destination || "")}`.trim();
    return `Running ${name}`;
  }

  function summarizeResult(name, result) {
    if (!result?.ok) return result?.error ? `Unavailable (${result.error})` : "Unavailable";
    const count = Array.isArray(result?.data?.itemList) ? result.data.itemList.length : 0;
    if (name === "flyai_search_hotels") return `${count} hotel${count === 1 ? "" : "s"} found`;
    if (name === "flyai_search_poi") return `${count} attraction${count === 1 ? "" : "s"} found`;
    if (name === "flyai_search_flight") return `${count} flight option${count === 1 ? "" : "s"}`;
    if (name === "flyai_search_domestic_train") return `${count} train option${count === 1 ? "" : "s"}`;
    return `${count} result${count === 1 ? "" : "s"}`;
  }

  return { enabled, toolDefinitions, toolNames, execute, summarizeCall, summarizeResult };
}
