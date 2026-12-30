import assert from "node:assert/strict";
import test from "node:test";
import { Type } from "@earendil-works/pi-ai";
import type { FlyaiCommand } from "../src/tools/flyai/client";
import { createAgentTool } from "../src/tools/define-tool";
import { flyaiResultAdapter } from "../src/tools/flyai/result-adapter";

const image = "https://images.example.test/hotel.jpg?size=large";
const destination = "https://booking.example.test/detail?id=12&tracking=original";

test("the tool adapter separates model fields from the untouched supplier result", async () => {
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
  assert.deepEqual(model.data.itemList[0], {
    shId: "12", name: "测试酒店", imageUrl: image, bookingUrl: destination, price: "¥129", latitude: "0", longitude: "0",
  });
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
    const adapted = flyaiResultAdapter(command)({ status: "0", data: { itemList: [item] } }, {});
    const actual = (adapted.modelResult as any).data.itemList[0];
    const mapped = actual;
    assert.equal(mapped.bookingUrl, destination);
    assert.equal(mapped.jumpUrl, undefined);
    assert.equal(mapped.imageUrl, undefined);
    if (command === "search_poi") {
      assert.equal(actual.freePoiStatus, "NOT_FREE");
      assert.equal(actual.price, undefined);
      assert.equal(actual.ticketInfo, undefined);
    }
    if (command === "search_flight") assert.equal(actual.journeys[0].segments[0].marketingTransportNo, "TEST1");
  }
});

test("model limits preserve all raw items and supplier failures remain errors", async () => {
  const raw = { status: 0, data: { itemList: Array.from({ length: 21 }, (_, id) => ({ shId: String(id), price: null })) } };
  const adapted = flyaiResultAdapter("search_hotels")(raw, {});
  const model = adapted.modelResult as any;
  assert.equal(model.data.itemList.length, 20);
  assert.equal(model.totalReturned, 21);
  assert.equal(model.truncated, true);
  assert.equal((adapted.details?.rawResult as typeof raw).data.itemList.length, 21);
  assert.equal(model.data.itemList[0].price, undefined);
  const tool = createAgentTool("fixture", "fixture", "fixture", Type.Object({}),
    async () => ({ status: 500, message: "供应商失败", data: { itemList: [] } }), flyaiResultAdapter("search_hotels"));
  const failure = await tool.execute("failed", {});
  assert.equal(failure.isError, true);
});

test("core projections omit commissions and internal fields while preserving paths, stock zero and local times", () => {
  const raw = { status: 0, systemMessage: "supplier hint", data: { itemList: [{
    ticketPrice: "0", totalDuration: "120", jumpUrl: "/booking/flight/12", commissionMoneyYuan: "50", internal: "omit",
    journeys: [{ journeyType: "1", totalDuration: "120", segments: [{ marketingTransportNo: "TEST12",
      depDateTime: "2026-11-01 08:00:00", arrDateTime: "2026-11-01 10:00:00", quantity: "0", depCityCode: "internal",
      miles: "1000", seatClassName: "经济舱", duration: "120" }] }],
  }] } };
  const adapted = flyaiResultAdapter("search_flight")(raw, { limit: 1 });
  const model = adapted.modelResult as any;
  const item = model.data.itemList[0], segment = item.journeys[0].segments[0];
  assert.equal(item.bookingUrl, "/booking/flight/12");
  assert.equal(item.price, "0");
  assert.equal(item.ticketPrice, undefined);
  assert.equal(segment.quantity, "0");
  assert.equal(segment.depDateTime, "2026-11-01 08:00:00");
  for (const field of ["commissionMoneyYuan", "internal"]) assert.equal(item[field], undefined);
  for (const field of ["depCityCode", "miles"]) assert.equal(segment[field], undefined);
  assert.deepEqual(adapted.details?.rawResult, raw);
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
    const result = flyaiResultAdapter(command)(raw, {});
    const item = (result.modelResult as any).data.itemList[0];
    assert.equal(item.price, expectedPrice, command);
    assert.equal(item.bookingUrl, destination);
    assert.equal(item.ticketPrice, undefined);
    assert.equal(item.ticketInfo, undefined);
    if (command === "search_poi") {
      assert.equal(item.ticketName, "成人票");
      assert.equal(item.priceDate, "2026-11-01");
    }
    if (source.mainPic) assert.equal(item.imageUrl, image);
    assert.deepEqual(result.details?.rawResult, original);
    assert.deepEqual(raw, original);
  }
});


test("explicit successful no-match envelope is empty, while malformed success remains an error", () => {
  const raw = { status: 0, data: null, message: "empty", systemMessage: null };
  const adapted = flyaiResultAdapter("search_poi")(raw, {});
  assert.deepEqual(adapted.modelResult, { status: 0, data: { itemList: [] }, totalReturned: 0, truncated: false });
  assert.deepEqual(adapted.details?.rawResult, raw);
  assert.throws(() => flyaiResultAdapter("search_poi")({ status: 0, data: null }, {}), /缺少结果列表/);
});
