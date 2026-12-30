import assert from "node:assert/strict";
import test from "node:test";
import { Type } from "@earendil-works/pi-ai";
import type { FlyaiCommand } from "../src/tools/flyai/client";
import { createAgentTool } from "../src/tools/define-tool";
import { flyaiResultAdapter, normalizeFlyaiResult } from "../src/tools/flyai/result-adapter";
import { extractComponentResults } from "../src/tools/mcp-tool-bridge.mjs";

const image = "https://images.example.test/hotel.jpg?size=large";
const destination = "https://booking.example.test/detail?id=12&tracking=original";

test("the tool adapter separates MCP content and structuredContent from the untouched supplier result", async () => {
  const raw = { status: 0, systemMessage: "supplier display instructions", data: { itemList: [
    { shId: "12", name: "测试酒店", mainPic: image, detailUrl: destination, price: "¥129", latitude: "0", longitude: "0" },
  ] } };
  const original = structuredClone(raw);
  const tool = createAgentTool("fixture", "fixture", "fixture", Type.Object({}), async () => raw, flyaiResultAdapter("search_hotels"));
  const result = await tool.execute("adapter-test", {});
  const block = result.content[0];
  assert.equal(block.type, "text");
  if (block.type !== "text") throw new Error("Missing model content");
  const model = JSON.parse(block.text);
  assert.equal(model.systemMessage, undefined);
  assert.equal(model.items.length, 1);
  const item = model.items[0];
  assert.equal(item.name, "测试酒店");
  assert.equal(item.price, "¥129");
  assert.equal(item.lat, 0);
  assert.equal(item.lng, 0);
  assert.equal(item.hasImage, true);
  assert.equal(item.hasBookingLink, true);
  assert.equal(item.imageUrl, undefined);
  assert.equal(item.bookingUrl, undefined);
  const componentResults = extractComponentResults(result);
  const envelope = componentResults[item.id];
  assert.equal(envelope.status, "resolved");
  if (envelope.status === "resolved") {
    assert.equal(envelope.state.imageUrl, image);
    assert.equal(envelope.state.bookingUrl, destination);
    assert.equal(envelope.state.lat, 0);
    assert.equal(envelope.state.lng, 0);
  }
  assert.equal(Object.hasOwn(result.details, "structuredContent"), false);
  assert.deepEqual((result.details as { rawResult: unknown }).rawResult, original);
  assert.deepEqual(raw, original);
});

test("each FlyAI result shape maps only its documented image and destination fields", () => {
  const cases: Array<[FlyaiCommand, Record<string, unknown>]> = [
    ["search_poi", { name: "测试景点", mainPic: null, jumpUrl: destination, freePoiStatus: "NOT_FREE", ticketInfo: { price: "" } }],
    ["search_flight", { journeys: [{ segments: [{ marketingTransportNo: "TEST1" }] }], jumpUrl: destination, ticketPrice: "1090.00" }],
    ["search_domestic_train", { journeys: [], jumpUrl: destination, price: "23.50" }],
  ];
  for (const [command, item] of cases) {
    const normalized = normalizeFlyaiResult(command, { status: "0", data: { itemList: [item] } });
    const actual = normalized.data.itemList[0] as any;
    assert.equal(actual.bookingUrl, destination);
    assert.equal(actual.jumpUrl, undefined);
    assert.equal(actual.imageUrl, undefined);
    if (command === "search_poi") {
      assert.equal(actual.freePoiStatus, "NOT_FREE");
      assert.equal(actual.price, undefined);
      assert.equal(actual.ticketInfo, undefined);
    }
    if (command === "search_flight") assert.equal(actual.journeys[0].segments[0].marketingTransportNo, "TEST1");
  }
});

test("model limits preserve all raw items and supplier failures remain errors", async () => {
  const raw = { status: 0, data: { itemList: Array.from({ length: 21 }, (_, id) => ({ shId: String(id), name: `酒店 ${id}`, price: null })) } };
  const tool = createAgentTool("fixture", "fixture", "fixture", Type.Object({}), async () => raw, flyaiResultAdapter("search_hotels"));
  const result = await tool.execute("limit-test", {});
  const block = result.content[0];
  assert.equal(block.type, "text");
  if (block.type !== "text") throw new Error("Missing model content");
  const model = JSON.parse(block.text);
  assert.equal(model.items.length, 20);
  assert.equal(model.totalReturned, 21);
  assert.equal(model.truncated, true);
  assert.equal((result.details?.rawResult as typeof raw).data.itemList.length, 21);
  assert.equal(model.items[0].price, undefined);
  const failedTool = createAgentTool("fixture", "fixture", "fixture", Type.Object({}),
    async () => ({ status: 500, message: "供应商失败", data: { itemList: [] } }), flyaiResultAdapter("search_hotels"));
  const failure = await failedTool.execute("failed", {});
  assert.equal(failure.isError, true);
});

test("core projections omit commissions and internal fields while preserving paths, stock zero and local times", () => {
  const raw = { status: 0, systemMessage: "supplier hint", data: { itemList: [{
    ticketPrice: "0", totalDuration: "120", jumpUrl: "/booking/flight/12", commissionMoneyYuan: "50", internal: "omit",
    journeys: [{ journeyType: "1", totalDuration: "120", segments: [{ marketingTransportNo: "TEST12",
      depDateTime: "2026-11-01 08:00:00", arrDateTime: "2026-11-01 10:00:00", quantity: "0", depCityCode: "internal",
      miles: "1000", seatClassName: "经济舱", duration: "120" }] }],
  }] } };
  const normalized = normalizeFlyaiResult("search_flight", raw);
  const item = normalized.data.itemList[0] as any, segment = item.journeys[0].segments[0];
  assert.equal(item.bookingUrl, "/booking/flight/12");
  assert.equal(item.price, "0");
  assert.equal(item.ticketPrice, undefined);
  assert.equal(segment.quantity, "0");
  assert.equal(segment.depDateTime, "2026-11-01 08:00:00");
  for (const field of ["commissionMoneyYuan", "internal"]) assert.equal(item[field], undefined);
  for (const field of ["depCityCode", "miles"]) assert.equal(segment[field], undefined);
});

test("all four query results expose top-level price and links without changing source values or ticket context", () => {
  const cases: Array<[FlyaiCommand, Record<string, unknown>, unknown]> = [
    ["search_hotels", { name: "酒店", price: "¥129", mainPic: image, detailUrl: destination }, "¥129"],
    ["search_poi", { name: "景点", mainPic: image, jumpUrl: destination,
      ticketInfo: { ticketName: "成人票", price: 0, priceDate: "2026-11-01" } }, 0],
    ["search_flight", { ticketPrice: "1090.00", jumpUrl: destination, journeys: [] }, "1090.00"],
    ["search_domestic_train", { price: "23.50", jumpUrl: destination, journeys: [] }, "23.50"],
  ];
  for (const [command, source, expectedPrice] of cases) {
    const raw = { status: 0, data: { itemList: [source] } };
    const original = structuredClone(raw);
    const normalized = normalizeFlyaiResult(command, raw);
    const item = normalized.data.itemList[0] as any;
    assert.equal(item.price, expectedPrice, command);
    assert.equal(item.bookingUrl, destination);
    assert.equal(item.ticketPrice, undefined);
    assert.equal(item.ticketInfo, undefined);
    if (command === "search_poi") {
      assert.equal(item.ticketName, "成人票");
      assert.equal(item.priceDate, "2026-11-01");
    }
    if (source.mainPic) assert.equal(item.imageUrl, image);
    assert.deepEqual(raw, original);
  }
});

test("explicit successful no-match envelope is empty, while malformed success remains an error", () => {
  const raw = { status: 0, data: null, message: "empty", systemMessage: null };
  const normalized = normalizeFlyaiResult("search_poi", raw);
  assert.deepEqual(normalized, { status: 0, data: { itemList: [] }, totalReturned: 0, truncated: false });
  const mcp = flyaiResultAdapter("search_poi")(raw, {});
  assert.equal(JSON.parse(mcp.content[0]!.text).count, 0);
  assert.deepEqual(extractComponentResults(mcp), {});
  assert.throws(() => normalizeFlyaiResult("search_poi", { status: 0, data: null }), /缺少结果列表/);
});
