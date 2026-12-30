import assert from "node:assert/strict";
import test from "node:test";
import { projectFlyaiCallToolResult } from "../src/tools/flyai/component-results.mjs";
import { projectWeatherCallToolResult } from "../src/tools/local/client.mjs";
import { extractComponentResults } from "../src/tools/mcp-tool-bridge.mjs";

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
  assert.equal(results.h1.meta.imageUrl, "https://cdn.example/a.jpg");
  assert.equal(results.h1.meta.bookingUrl, "https://book.example/a");

  const weather = projectWeatherCallToolResult({
    city: "Tokyo",
    current: { tempC: 15, condition: "Clear" },
    tip: "Light coat",
  });
  assert.equal("_meta" in weather, false);
  assert.equal(JSON.parse(weather.content[0]!.text).id, "w1");
  assert.equal(extractComponentResults(weather).w1.meta.tip, "Light coat");
});
