import assert from "node:assert/strict";
import test from "node:test";
import { projectFlyaiCallToolResult } from "../src/tools/flyai/component-results.mjs";
import { formatOpenMeteoForecast, projectPlacesCallToolResult, projectWeatherCallToolResult } from "../src/tools/local/client.mjs";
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
    [locationTools.find(tool => tool.name === "search_places")!, { query: "West Lake Hangzhou" }, true],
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

test("places projection, FlyAI price/dayOffset/fields, and Open-Meteo null/hourly guards work accurately", () => {
  const placesRes = projectPlacesCallToolResult({
    ok: true,
    query: "West Lake",
    places: [
      { title: "West Lake", subtitle: "Hangzhou", lat: 30.243, lng: 120.148 },
      { title: "Bad Coords", lat: Number.NaN, lng: 999 },
    ],
  });
  const placesContent = JSON.parse(placesRes.content[0]!.text);
  assert.equal(placesContent.places.length, 1);
  assert.equal(placesContent.places[0].id, "pl1");
  assert.equal(placesContent.places[0].crs, "wgs84");
  const placeEnv = extractComponentResults(placesRes).pl1;
  assert.equal(placeEnv.status, "resolved");
  if (placeEnv.status === "resolved") assert.equal(placeEnv.state.crs, "wgs84");

  const hotelRes = projectFlyaiCallToolResult("flyai_search_hotels", {
    items: [{ name: "Lake Hotel", price: "¥129", brandName: "Boutique", decorationTime: "2024", interestsPoi: "Near lake" }],
  });
  const hotelEnv = extractComponentResults(hotelRes).h1;
  assert.equal(hotelEnv.status, "resolved");
  if (hotelEnv.status === "resolved") {
    assert.deepEqual(hotelEnv.state.price, { amount: "¥129", unit: "/晚" });
  }
  const hotelContent = JSON.parse(hotelRes.content[0]!.text);
  assert.equal(hotelContent.items[0].brandName, "Boutique");
  assert.equal(hotelContent.items[0].decorationTime, "2024");
  assert.equal(hotelContent.items[0].interestsPoi, "Near lake");

  const flightRes = projectFlyaiCallToolResult("flyai_search_flight", {
    items: [{
      price: 1280,
      journeys: [{
        journeyType: "1",
        transferDuration: 65,
        segments: [{
          marketingTransportNo: "MU5101",
          depStationName: "SHA",
          arrStationName: "PEK",
          depDateTime: "2026-12-30 22:30",
          arrDateTime: "2026-12-31 01:10",
          quantity: "3",
          stopInfos: [{ cityName: "Nanjing" }],
        }],
      }],
    }],
  });
  const flightEnv = extractComponentResults(flightRes).f1;
  assert.equal(flightEnv.status, "resolved");
  if (flightEnv.status === "resolved") {
    const seg = (flightEnv.state.segments as any[])[0];
    assert.equal(seg.to.dayOffset, 1);
    assert.equal(seg.tag, "stopover");
    assert.equal(seg.quantity, "3");
    assert.equal(seg.transferDuration, 65);
  }

  const meteo = formatOpenMeteoForecast(
    { name: "Hangzhou", country: "China", latitude: 30.25, longitude: 120.15 },
    {
      current: { temperature_2m: 14, relative_humidity_2m: 55, wind_speed_10m: 8, weather_code: 0 },
      hourly: { time: ["2026-12-30T10:00"], temperature_2m: [14], weather_code: [0], precipitation_probability: [null] },
      daily: { time: ["2026-12-30"], weather_code: [0], temperature_2m_max: [17], temperature_2m_min: [9], precipitation_probability_max: [null] },
    },
  );
  assert.equal(meteo.daily[0]!.rainProb, undefined);
  assert.equal(meteo.hourly![0]!.rainProb, undefined);
  const wRes = projectWeatherCallToolResult(meteo);
  const wContent = JSON.parse(wRes.content[0]!.text);
  assert.equal(Array.isArray(wContent.hourlySummary), true);
  assert.equal(wContent.hourlySummary.length, 1);
});
