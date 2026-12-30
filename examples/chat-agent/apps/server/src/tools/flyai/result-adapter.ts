import { asObject } from "../json";
import type { ToolResultAdapter } from "../define-tool";
import type { FlyaiCommand } from "./client";
import { createTurnIdAllocator } from "../mcp-tool-bridge.mjs";
import { projectFlyaiCallToolResult } from "./component-results.mjs";

const maxModelItems = 20;
const maxModelCharacters = 160_000;

function pick(source: Record<string, unknown>, fields: string[]) {
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    const value = source[field];
    if (value == null || (typeof value === "string" && !value.trim())) continue;
    if (["string", "number", "boolean"].includes(typeof value)) result[field] = value;
  }
  return result;
}

function addURL(target: Record<string, unknown>, field: string, value: unknown) {
  if (typeof value !== "string" || !value.trim()) return;
  // Sources may provide a URL or a client-owned path. Preserve its exact value.
  target[field] = value;
}

function stops(value: unknown) {
  return (Array.isArray(value) ? value : []).flatMap(value => {
    const stop = asObject(value);
    return stop ? [pick(stop, ["cityName", "stationName", "depTerm", "arrTerm", "depDateTime", "arrDateTime", "duration"])] : [];
  });
}

function journeys(value: unknown) {
  return (Array.isArray(value) ? value : []).flatMap(value => {
    const journey = asObject(value);
    if (!journey) return [];
    const result = pick(journey, ["journeyType", "totalDuration", "transferDuration"]);
    result.segments = (Array.isArray(journey.segments) ? journey.segments : []).flatMap(value => {
      const segment = asObject(value);
      if (!segment) return [];
      const result = pick(segment, ["marketingTransportNo", "marketingTransportName", "depCityName", "arrCityName",
        "depStationName", "arrStationName", "depStationCode", "arrStationCode", "depTerm", "arrTerm",
        "depDateTime", "arrDateTime", "seatClassName", "quantity", "duration"]);
      const stopInfos = stops(segment.stopInfos);
      if (stopInfos.length) result.stopInfos = stopInfos;
      return [result];
    });
    return [result];
  });
}

function coreItem(command: FlyaiCommand, item: Record<string, unknown>) {
  let result: Record<string, unknown>;
  if (command === "search_hotels") {
    result = pick(item, ["shId", "name", "address", "brandName", "star", "price", "decorationTime", "interestsPoi", "latitude", "longitude"]);
    addURL(result, "imageUrl", item.mainPic);
    addURL(result, "bookingUrl", item.detailUrl);
  } else if (command === "search_poi") {
    result = pick(item, ["id", "name", "address", "description", "category", "poiLevel", "freePoiStatus", "latitude", "longitude"]);
    addURL(result, "imageUrl", item.mainPic);
    addURL(result, "bookingUrl", item.jumpUrl);
    const ticket = asObject(item.ticketInfo);
    if (ticket) {
      Object.assign(result, pick(ticket, ["ticketName", "price", "priceDate"]));
    }
  } else {
    result = pick({ price: command === "search_flight" ? item.ticketPrice : item.price,
      totalDuration: item.totalDuration }, ["price", "totalDuration"]);
    addURL(result, "bookingUrl", item.jumpUrl);
    result.journeys = journeys(item.journeys);
    if (command === "search_flight" && Array.isArray(item.tags)) {
      const tags = item.tags.filter(tag => typeof tag === "string" && tag.trim());
      if (tags.length) result.tags = tags;
    }
  }
  return result;
}

/** Normalizes a raw FlyAI CLI envelope using explicit allowlists before MCP projection. */
export function normalizeFlyaiResult(command: FlyaiCommand, rawResult: unknown) {
  const payload = asObject(rawResult);
  if (!payload || (payload.status !== 0 && payload.status !== "0")) {
    throw new Error(`FlyAI 查询未成功：${typeof payload?.message === "string" ? payload.message : "无有效业务状态"}`);
  }
  // The CLI represents a successful query with no matches as data:null/message:"empty".
  // Only that explicit envelope is empty; malformed successful payloads still fail.
  const data = payload.data === null && payload.message === "empty"
    ? { itemList: [] } : asObject(payload.data);
  if (!Array.isArray(data?.itemList)) throw new Error("FlyAI 响应缺少结果列表。");
  const items = data.itemList.slice(0, maxModelItems).flatMap(value => {
    const item = asObject(value);
    return item ? [coreItem(command, item)] : [];
  });
  const normalized = { status: 0, data: { itemList: items }, totalReturned: data.itemList.length, truncated: data.itemList.length > items.length };
  if (JSON.stringify(normalized).length > maxModelCharacters) throw new Error("FlyAI 结果过大，请缩小查询范围。");
  return normalized;
}

/** Projects a raw FlyAI CLI response into a standard MCP `CallToolResult`. */
export function flyaiResultAdapter(command: FlyaiCommand): ToolResultAdapter {
  return rawResult => projectFlyaiCallToolResult(
    command,
    normalizeFlyaiResult(command, rawResult),
    { allocateIds: createTurnIdAllocator() },
  );
}
