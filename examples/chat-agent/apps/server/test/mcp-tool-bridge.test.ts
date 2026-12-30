import assert from "node:assert/strict";
import test from "node:test";
import { projectFlyaiCallToolResult } from "../src/tools/flyai/component-results.mjs";
import { projectWeatherCallToolResult } from "../src/tools/local/client.mjs";
import { extractComponentResults } from "../src/tools/mcp-tool-bridge.mjs";
import { createFlyaiTools } from "../src/tools/flyai/tools";
import { createLocationTools } from "../src/tools/local/tools";
import { createWebTools } from "../src/tools/web/tools";
import { createImageSearchTool } from "../src/tools/images/tools";

test("MCP CallToolResult places compact model facts in content and UI componentResults in structuredContent", () => {
  const hotel = projectFlyaiCallToolResult("flyai_search_hotels", {
    items: [{ name: "Hotel A", price: 1300, imageUrl: "https://cdn.example/a.jpg", bookingUrl: "https://book.example/a" }],
  });
  assert.equal("_meta" in hotel, false);
  assert.equal(hotel.content.length, 1);
  assert.doesNotMatch(hotel.content[0]!.text, /cdn\.example|book\.example/);
  const parsed = JSON.parse(hotel.content[0]!.text);
  assert.equal(parsed.items[0].id, "h1");
  const results = extractComponentResults(hotel);
  assert.equal(results.h1.status, "resolved");
  if (results.h1.status === "resolved") {
    assert.equal(results.h1.state.imageUrl, "https://cdn.example/a.jpg");
    assert.equal(results.h1.state.bookingUrl, "https://book.example/a");
  }

  const weather = projectWeatherCallToolResult({
    city: "Tokyo",
    current: { tempC: 15, condition: "Clear" },
    tip: "Light coat",
  });
  assert.equal("_meta" in weather, false);
  assert.equal(JSON.parse(weather.content[0]!.text).id, "w1");
  const w1 = extractComponentResults(weather).w1;
  assert.equal(w1.status, "resolved");
  if (w1.status === "resolved") assert.equal(w1.state.tip, "Light coat");
});

test("all 9 non-system tools emit standard MCP content and structuredContent envelopes", async t => {
  t.mock.method(globalThis, "fetch", async (input: URL | string) => {
    const url = String(input);
    if (url.includes("geocoding-api.open-meteo.com")) {
      return Response.json({ results: [{ name: "Hangzhou", country: "China", latitude: 30.25, longitude: 120.15 }] });
    }
    if (url.includes("api.open-meteo.com")) {
      return Response.json({
        current: { temperature_2m: 18, relative_humidity_2m: 60, wind_speed_10m: 9, weather_code: 1 },
        hourly: { time: ["2026-12-30T09:00"], temperature_2m: [16], weather_code: [1], precipitation_probability: [10] },
        daily: { time: ["2026-12-30"], weather_code: [1], temperature_2m_max: [20], temperature_2m_min: [12], precipitation_probability_max: [15] },
      });
    }
    if (url.includes("nominatim.openstreetmap.org")) {
      return Response.json([{ display_name: "West Lake, Hangzhou, China", lat: "30.243", lon: "120.148" }]);
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  });

  const flyaiTools = createFlyaiTools(async command => {
    if (command === "search_hotels") return { status: 0, data: { itemList: [{ name: "Hotel X", price: 680, mainPic: "https://img.test/h.jpg", detailUrl: "https://book.test/h" }] } };
    if (command === "search_poi") return { status: 0, data: { itemList: [{ name: "West Lake", mainPic: "https://img.test/p.jpg", jumpUrl: "https://book.test/p", ticketInfo: { price: 0 } }] } };
    if (command === "search_flight") return { status: 0, data: { itemList: [{ ticketPrice: "890", jumpUrl: "https://book.test/f", journeys: [{ segments: [{ marketingTransportNo: "CA123", depStationName: "PEK", arrStationName: "HGH", depDateTime: "2026-12-31 08:00", arrDateTime: "2026-12-31 10:15" }] }] }] } };
    return { status: 0, data: { itemList: [{ price: "553", jumpUrl: "https://book.test/t", journeys: [{ segments: [{ marketingTransportNo: "G31", depStationName: "北京南", arrStationName: "杭州东", depDateTime: "2026-12-31 09:00", arrDateTime: "2026-12-31 13:30" }] }] }] } };
  });
  const locationTools = createLocationTools();
  const webTools = createWebTools(async path => path === "search"
    ? { results: [{ title: "Guide", url: "https://example.test/guide", snippet: "Summary" }] }
    : { title: "Guide", content: "# Hello" });
  const imageTool = createImageSearchTool(async () => ({
    query: { pages: [{ index: 1, title: "File:Lake.jpg", imageinfo: [{ mime: "image/jpeg", url: "https://upload.wikimedia.org/lake.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Lake.jpg" }] }] },
  }));

  const calls: Array<[any, Record<string, unknown>, boolean]> = [
    [flyaiTools.find(tool => tool.name === "flyai_search_hotels")!, { destName: "杭州" }, true],
    [flyaiTools.find(tool => tool.name === "flyai_search_poi")!, { cityName: "杭州" }, true],
    [flyaiTools.find(tool => tool.name === "flyai_search_flight")!, { origin: "北京", destination: "杭州" }, true],
    [flyaiTools.find(tool => tool.name === "flyai_search_domestic_train")!, { origin: "北京", destination: "杭州" }, true],
    [locationTools.find(tool => tool.name === "get_weather")!, { city: "Hangzhou" }, true],
    [locationTools.find(tool => tool.name === "search_places")!, { query: "West Lake Hangzhou" }, false],
    [webTools.find(tool => tool.name === "web_search")!, { query: "Hangzhou guide" }, false],
    [webTools.find(tool => tool.name === "web_fetch")!, { url: "https://example.test/guide" }, false],
    [imageTool, { query: "West Lake" }, true],
  ];

  for (const [tool, args, expectsComponentResults] of calls) {
    const res = await tool.execute(`call-${tool.name}`, args);
    assert.equal(res.isError, undefined, tool.name);
    assert.equal(res.content.length, 1, tool.name);
    assert.equal(res.content[0].type, "text", tool.name);
    assert.equal(typeof res.structuredContent, "object", tool.name);
    assert.ok(res.structuredContent && !Array.isArray(res.structuredContent), tool.name);
    assert.equal(Object.hasOwn(res.details, "structuredContent"), false, tool.name);
    assert.ok("rawResult" in res.details, tool.name);
    assert.equal((res.details as any)._meta?.componentResults, undefined, tool.name);
    const componentResults = extractComponentResults(res);
    assert.equal(Object.keys(componentResults).length > 0, expectsComponentResults, tool.name);
  }
});
