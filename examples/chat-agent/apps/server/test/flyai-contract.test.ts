import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { flyaiOperations, flyaiCommandArguments, flyaiPoiCategories, createFlyaiClient, type FlyaiCommand } from "../src/tools/flyai/client";
import { createFlyaiTools } from "../src/tools/flyai/tools";

const require = createRequire(import.meta.url);

test("FlyAI exposes four tools with only fields supported by the installed CLI", () => {
  const tools = createFlyaiTools(async () => ({ status: 0, data: { itemList: [] } }));
  assert.deepEqual(tools.map(tool => tool.name), ["flyai_search_poi", "flyai_search_hotels", "flyai_search_flight", "flyai_search_domestic_train"]);
  const entry = join(dirname(require.resolve("@fly-ai/flyai-cli/package.json")), "dist/flyai-bundle.cjs");
  for (const [name, operation] of Object.entries(flyaiOperations)) {
    const schema = tools.find(tool => tool.name === `flyai_${name}`)!.parameters as any;
    assert.deepEqual(Object.keys(schema.properties).sort(), [...operation.fields].sort());
    const help = execFileSync(process.execPath, [entry, operation.command, "--help"], { encoding: "utf8", timeout: 5000 });
    for (const field of operation.fields) {
      const flag = `--${field.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`;
      assert.ok(help.includes(flag), `${name}: ${flag}`);
    }
    for (const unsupported of ["customTag", "showTicket", "limit", "limitHasStock", "trafficModel", "transferDurationHour"]) {
      assert.equal(schema.properties[unsupported], undefined);
    }
  }
  const hotel = tools.find(tool => tool.name === "flyai_search_hotels")!.parameters as any;
  assert.deepEqual(hotel.required, ["destName"]);
  const flight = tools.find(tool => tool.name === "flyai_search_flight")!.parameters as any;
  assert.deepEqual(flight.required, ["origin", "destination"]);
  assert.ok(!flight.required.includes("depDate"));
});

test("CLI argument mapping preserves values and zero while ignoring unsupported fields", () => {
  assert.deepEqual(flyaiCommandArguments("search_hotels", { destName: "杭州", keyWords: "西湖 酒店", hotelBedTypes: "大床房,双床房", limit: 20 }),
    ["search-hotel", "--key-words", "西湖 酒店", "--dest-name", "杭州", "--hotel-bed-types", "大床房,双床房"]);
  const flight = flyaiCommandArguments("search_flight", { origin: "上海", destination: "北京", depHourStart: 0, totalDurationHour: 3.5, transferDurationHour: 2 });
  assert.ok(flight.includes("--dep-hour-start"));
  assert.equal(flight[flight.indexOf("--dep-hour-start") + 1], "0");
  assert.ok(flight.includes("--total-duration-hour"));
  assert.ok(!flight.includes("--transfer-duration-hour"));
  assert.throws(() => flyaiCommandArguments("unregistered" as FlyaiCommand, {}), /未注册/);
});


test("POI category enum and required city match actual CLI validation, including stale help text", () => {
  const poi = createFlyaiTools(async () => ({ status: 0, data: { itemList: [] } })).find(tool => tool.name === "flyai_search_poi")!;
  const schema = poi.parameters as any;
  assert.ok(schema.required.includes("cityName"));
  assert.deepEqual(schema.properties.category.anyOf.map((item: any) => item.const), [...flyaiPoiCategories]);
  const entry = join(dirname(require.resolve("@fly-ai/flyai-cli/package.json")), "dist/flyai-bundle.cjs");
  assert.throws(() => execFileSync(process.execPath, [entry, "search-poi", "--city-name", "上海", "--category", "invalid-category"], { encoding: "utf8", timeout: 5000, stdio: "pipe" }), (error: any) => {
    const actual = String(error.stderr).match(/--category must be one of: (.*)/)?.[1].trim().split(", ");
    assert.deepEqual(actual, [...flyaiPoiCategories]);
    return true;
  });
});

test("CLI parameter errors remain distinguishable from timeouts without making an upstream request", async () => {
  const client = createFlyaiClient({ apiKey: "unit-test-only-key", timeoutMs: 5000 }, {});
  await assert.rejects(client("search_poi", { cityName: "上海", category: "主题公园" }), /FlyAI 参数错误：--category must be one of/);
  await assert.rejects(client("search_poi", { keyword: "景点" }), /FlyAI 参数错误：required option.*--city-name.*not specified/);
});
