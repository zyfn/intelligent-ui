import { projectFlyaiCallToolResult } from "../../examples/chat-agent/apps/server/src/tools/flyai/component-results.mjs";
import { createLocalIdAllocator, extractComponentResults } from "../../examples/chat-agent/apps/server/src/tools/mcp-tool-bridge.mjs";
import { projectImagesCallToolResult, projectWeatherCallToolResult } from "../../examples/chat-agent/apps/server/src/tools/local/client.mjs";
import { CHECKLIST_ITEMS, CHECKLIST_QUESTION } from "./loopback.mjs";

// Offline calibration only. The negatives are valid responses with a targeted
// defect, so a successful compile alone cannot pass the benchmark.
function pair(good, before, after) {
  if (good.split(before).length !== 2 || before === after) throw new Error("Ambiguous reference edit: " + before);
  return { good, bad: good.replace(before, () => after) };
}

// Synthetic tool snapshots with a fixed clock. No live inventory or media.
const allocateIds = createLocalIdAllocator();
function weather(city) {
  return extractComponentResults(projectWeatherCallToolResult({
    city, date: "本周", current: { tempC: 13, condition: "多云" },
    daily: [
      ["周一", "多云", 8, 15], ["周二", "晴", 9, 17], ["周三", "小雨", 7, 12],
      ["周四", "多云", 7, 14], ["周五", "晴", 8, 16], ["周六", "晴", 10, 18], ["周日", "阴", 9, 15],
    ].map(([day, condition, low, high]) => ({ day, condition, low, high })),
  }, { allocateIds }));
}

function train(marketingTransportNo, dep, arr, duration, price) {
  return { price, journeys: [{ segments: [{
    marketingTransportNo, seatClassName: "二等座", duration,
    depStationName: "上海虹桥", depDateTime: "2026-12-30 " + dep,
    arrStationName: "北京南", arrDateTime: "2026-12-30 " + arr,
  }] }] };
}

export const REFERENCES = {
  "01-weather": {
    results: { ...weather("东京"), ...weather("京都") },
    ...pair(`<WeatherCard id="w1" />

早晚最低 7°C，带件防风外套，里面穿长袖，午后暖了可以脱掉外套。周三有小雨，记得带伞。`, "w1", "w2"),
  },
  "02-hotels": {
    results: extractComponentResults(projectFlyaiCallToolResult("flyai_search_hotels", { items: [
      { name: "栖町 · 双床房", address: "京都站旁", price: 1580 },
      { name: "竹影 · 大床房", address: "祇园", price: 2160 },
      { name: "川月 · 河景房", address: "鸭川边", price: 2850 },
    ] })),
    ...pair(`想省钱、方便换乘就选栖町。晚上想逛祇园选竹影，愿意为河景多付一点再考虑川月。以下是人民币每晚房价。

<Carousel>
  <ProductCard id="h1" />
  <ProductCard id="h2" />
  <ProductCard id="h3" />
</Carousel>`, "h3", "h2"),
  },
  "03-itinerary": pair(`<Timeline title="东山慢游" items={[
  {time:"08:30", title:"清水寺", description:"从清水舞台看山景，下山沿三年坂慢走。"},
  {time:"12:00", title:"二年坂午休", description:"吃午饭、喝茶，留出两小时歇脚。"},
  {time:"14:00", title:"步行到圆山公园", description:"沿途挑感兴趣的小店逛，累了就坐一会儿。"},
  {time:"18:00", title:"祇园晚餐", description:"沿八坂神社往西走，在花见小路附近用餐。"}
]} />`, "祇园晚餐", "京都站晚餐"),
  "04-data-compare": pair(`两店一季度各卖出 **270 件**，销量持平。

<Table columns={[{key:"month",label:"月份"},{key:"a",label:"甲店（件）"},{key:"b",label:"乙店（件）"}]}
  rows={[{month:"1 月",a:80,b:60},{month:"2 月",a:100,b:90},{month:"3 月",a:90,b:120}]} />`,
  "a:100,b:90", "a:90,b:100"),
  "05-calculator": pair(`export const principal = signal(100);
export const rate = signal(3.6);
export const years = signal(20);
const payment = computed(() => {
  const p = principal.value * 10000;
  const r = rate.value / 1200;
  const n = years.value * 12;
  return r === 0 ? p / n : p * r / (1 - Math.pow(1 + r, -n));
});
<Card>
  <Title level={2}>{"等额本息月供 " + payment.value.toFixed(2) + " 元"}</Title>
  <Text>{"贷款本金 " + principal.value + " 万元"}</Text>
  <Slider min={10} max={500} step={5} value={principal.value} onChange={(v) => principal.set(v)} />
  <Text>{"年利率 " + rate.value.toFixed(1) + "%"}</Text>
  <Slider min={0} max={10} step={0.1} value={rate.value} onChange={(v) => rate.set(v)} />
  <Text>{"贷款期限 " + years.value + " 年"}</Text>
  <Slider min={1} max={30} step={1} value={years.value} onChange={(v) => years.set(v)} />
</Card>`, "p / n", "p / (n + 1)"),
  "06-transit": {
    results: extractComponentResults(projectFlyaiCallToolResult("flyai_search_domestic_train", { items: [
      train("G82", "07:30", "11:58", 268, 662),
      train("G108", "09:10", "14:40", 330, 598),
      train("G146", "13:10", "18:40", 330, 598),
    ] })),
    ...pair(`想在中午前到北京选第一班。第二班晚些出发，车程多 62 分钟，二等座省 64 元。

<TransportCard id="t1" />
<TransportCard id="t2" />`, "t2", "t3"),
  },
  "07-checklist-loopback": {
    good: `export const packed = signal([]);
const gear = ${JSON.stringify(CHECKLIST_ITEMS)};
const send = useAction();
<Card>
  <Title level={3}>滑雪装备</Title>
  {gear.map((item) => <Checkbox key={item} label={item} checked={packed.value.includes(item)}
    onChange={(v) => packed.set(v ? packed.value.concat([item]) : packed.value.filter((x) => x !== item))} />)}
  <Button label="检查遗漏" onClick={() => send({ type:"continue_conversation", payload:{
    message:${JSON.stringify(CHECKLIST_QUESTION)}, context:{checkedItems:packed.value}
  } })} />
</Card>`,
    next: "头盔、雪袜",
    badNext: "头盔、雪袜、手套",
  },
  "08-prose-moon": pair("月亮会把太阳光反射到我们眼里。它有时白天也挂在天上，只要比周围的天空亮，我们就能看见它。",
    "会把太阳光反射到我们眼里", "像灯泡一样自己发光"),
  "09-prose-compound": pair("复利就是把利息加回本金。下一次计算利息时，之前的利息也能赚到利息。",
    "加回本金。", "加回本金。这也叫利滚利。"),
  "10-hotel-value": pair("住两晚，A 比 B 贵 **600 元**。两人都吃早餐、每天都想去湖边，选 A 更方便，走 5 分钟就到。若只去湖边一次、又爱在外面吃早餐，我会选 B。车费和早餐价格未知，实际能省多少还不能确定。",
    "600 元", "300 元"),
  "11-westlake-rainy": pair("小雨时，可以带大孩子沿湖走一小段，听听雨点落在水面的声音。雨大或孩子还小时，打车去附近的亲子手作教室画一把西湖荷花扇，出发前先确认适合的年龄和场次。",
    "亲子手作教室画一把西湖荷花扇", "户外营地参加亲子徒步"),
  "12-hokkaido-budget": pair(`六天预算 18000 元，扣掉四项固定开销，门票还剩 **2000 元**。

<Chart xAxis="category" series={[{type:"bar",dataKey:"cost",label:"金额（元）"}]} showValues={true}
  data={[{category:"机票",cost:5200},{category:"住宿",cost:6000},{category:"餐饮",cost:3000},
         {category:"交通",cost:1800},{category:"门票",cost:2000}]} />

住宿占三分之一。先比较同一车站附近带早餐和不带早餐的房价，把早餐费用算进去再订。`,
  '交通",cost:1800},{category:"门票",cost:2000', '交通",cost:2000},{category:"门票",cost:1800'),
  "13-prose-difference": pair("600 元", "600 元", "两晚相差 600 元"),
  "14-photo-pair": {
    results: extractComponentResults(projectImagesCallToolResult({ images: [
      { title: "石拱桥", imageUrl: "https://example.org/arch.jpg" },
      { title: "悬索桥", imageUrl: "https://example.org/suspension.jpg" },
    ] })),
    ...pair(`<ProductCard id="img1" />

看桥面下方，拱形的石圈跨过河面，托住桥身。

<ProductCard id="img2" />

看桥塔之间下垂的主缆，许多竖直吊索从上面垂下来，拉住桥面。`, "img2", "img1"),
  },
  "15-map-order": pair(`<Map crs="wgs84" markers={[
  {id:"a",title:"起点 A",lat:30.25,lng:120.15},
  {id:"b",title:"途经 B",lat:30.24,lng:120.10},
  {id:"c",title:"终点 C",lat:30.28,lng:120.11}
]} routes={[{points:[[30.25,120.15],[30.24,120.10],[30.28,120.11]]}]} />`,
  "[30.24,120.10],[30.28,120.11]", "[30.28,120.11],[30.24,120.10]"),
  "16-revised-quote": { good: "600 元", next: "360 元", badNext: "480 元" },
};
