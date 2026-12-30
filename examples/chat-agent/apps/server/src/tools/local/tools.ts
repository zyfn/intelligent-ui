import { Type } from "@earendil-works/pi-ai";
import { projectWeatherCallToolResult, runGetWeather, runSearchPlaces } from "./client.mjs";
import { createAgentTool } from "../define-tool";
import { asObject } from "../json";
import { createCallToolResult, createTurnIdAllocator } from "../mcp-tool-bridge.mjs";

export function createLocationTools() {
  return [
    createAgentTool("get_weather", "天气", "查询城市天气和逐日预报，成功后用 WeatherCard 展示返回的短 id。",
      Type.Object({ city: Type.String({ minLength: 1 }), days: Type.Optional(Type.Integer({ minimum: 1, maximum: 10 })) }),
      runGetWeather, raw => {
        const payload = asObject(raw);
        if (!payload || payload.ok === false) throw new Error("天气查询失败，无法核实预报");
        return projectWeatherCallToolResult(payload, { allocateIds: createTurnIdAllocator() });
      }),
    createAgentTool("search_places", "地点", "查询地点的 WGS84 坐标。用城市限定同名地点。",
      Type.Object({ query: Type.String({ minLength: 1 }), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 5 })) }),
      runSearchPlaces, raw => {
        const payload = asObject(raw);
        if (!payload || payload.ok === false) throw new Error("地点查询失败");
        const places = Array.isArray(payload.places) ? payload.places : [];
        return createCallToolResult({
          content: payload,
          structuredContent: { query: payload.query, places },
        });
      }),
  ];
}
