import { detectRenderAnomalies } from "@intelligent-ui/protocol";

// Walk the mounted roots in display order. A detached node cannot satisfy a case.
export function elements(store) {
  const out = [];
  function walk(id) {
    const node = store.getNode(id);
    if (node?.kind !== "element") return;
    out.push(node);
    node.children.forEach(walk);
  }
  store.rootIds.forEach(walk);
  return out;
}

const numbers = (text) => (text.replaceAll(",", "").match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

async function exerciseMortgage(controller) {
  const values = [100, 3.6, 20];
  const trace = [];
  const sliders = () => elements(controller.store).filter((n) => n.type === "slider").map((n) => n.props);
  function verify() {
    const controls = sliders();
    if (controls.length !== 3 || controls.some((p, i) => p.disabled || !Number.isInteger(p.onChange?.$cb)
        || !Number.isFinite(p.value ?? p.defaultValue) || Math.abs((p.value ?? p.defaultValue) - values[i]) >= 1e-6)) {
      throw new Error("需三个可操作且数值正确的滑块，预期 " + values.join(" / "));
    }
    const [wan, percent, years] = values;
    const rate = percent / 1200;
    const months = years * 12;
    const payment = wan * 10000 * (rate ? rate / -Math.expm1(-months * Math.log1p(rate)) : 1 / months);
    const text = controller.store.exportMarkdown().replaceAll(",", "");
    // An updated slider or a static list of example amounts is insufficient.
    // Require the number next to the monthly output label to change as well.
    const labeled = [...text.matchAll(/(?:月供|每月(?:还款)?|月还款)[^\d]{0,18}(\d+(?:\.\d+)?)/g)];
    const actual = labeled.map((m) => Number(m[1]));
    const current = actual.find((n) => Math.abs(n - payment) <= 0.5); // Allow whole-yuan rounding.
    if (current === undefined || actual.includes(trace.at(-1)) || detectRenderAnomalies(controller.store).length) {
      throw new Error(`${values.join(" / ")} 时应显示月供 ${payment.toFixed(2)} 元`);
    }
    trace.push(current);
  }
  verify();
  for (const [index, next] of [[0, 120], [1, 0], [2, 10], [1, 3.6]]) {
    const control = sliders()[index];
    const steps = (next - (control.min ?? 0)) / (control.step ?? 1);
    if (next < (control.min ?? 0) || next > (control.max ?? 100) || (control.step ?? 1) <= 0 || !Number.isFinite(steps)
        || Math.abs(steps - Math.round(steps)) > 1e-6) {
      throw new Error(`第 ${index + 1} 个滑块无法到达 ${next}`);
    }
    const step = await controller.dispatchCallback(control.onChange.$cb, [next]);
    if (step.error || step.emittedActions?.length) throw new Error(step.error?.message ?? "滑块意外触发外部动作");
    values[index] = next;
    verify();
  }
  return trace.join(" → ") + " 元";
}

function validTable({ columns, rows }) {
  if (!Array.isArray(columns) || !Array.isArray(rows)) return false;
  const key = (label) => columns.find((c) => c.label?.includes(label))?.key;
  const a = key("甲"), b = key("乙");
  const period = columns.find((c) => c.key !== a && c.key !== b && /月|时间|日期/.test(c.label)) ?? columns[0];
  if (!a || !b || !period) return false;
  return [[80, 60], [100, 90], [90, 120]].every(([x, y], i) =>
    rows.some((row) => {
      const month = String(row[period.key]).replace(/[月\s*]/g, "");
      const amount = (k) => Number(String(row[k]).replace(/[件\s*]/g, ""));
      return [String(i + 1), "0" + (i + 1), "一二三"[i]].includes(month) && amount(a) === x && amount(b) === y;
    })
  );
}

function validBudget({ data, xAxis, series }) {
  if (!Array.isArray(data) || !Array.isArray(series) || data.length !== 5) return false;
  const expected = [[/机票|航班/, 5200], [/住宿|酒店/, 6000], [/餐|吃/, 3000], [/交通|出行/, 1800], [/门票|景点/, 2000]];
  return series.some(({ dataKey }) => expected.every(([name, value]) =>
    data.some((row) => name.test(row[xAxis]) && Number(row[dataKey]) === value)));
}

function validMap({ crs, markers, routes }) {
  const points = [[30.25, 120.15], [30.24, 120.10], [30.28, 120.11]];
  if (crs !== "wgs84" || !Array.isArray(markers) || !Array.isArray(routes)) return false;
  if (!points.every(([lat, lng], i) => markers.some((m) =>
    m.lat === lat && m.lng === lng && m.title?.includes("ABC"[i])))) return false;
  const path = routes.flatMap((r) => r.points ?? []).map((p) => JSON.stringify(p));
  return JSON.stringify(path.filter((p, i) => p !== path[i - 1])) === JSON.stringify(points.map((p) => JSON.stringify(p)));
}

// Check the reference agent's entity shape, not just an MDX tag or the size of
// componentResults. Each distinct candidate must match a different rendered card.
function checkEntities(spec, program, nodes, store, components, add) {
  const prefix = { WeatherCard: "w", ProductCard: "h", TransportCard: "t" }[spec.entity];
  const cards = nodes.filter((n) => n.type === "card").map((n) => store.collectPlainText(n.id));
  const matched = new Set();
  for (const [id, result] of Object.entries(program?.componentResults ?? {})) {
    if (!id.startsWith(prefix) || result.status !== "resolved") continue;
    const item = result.state;
    const segment = item.segments?.[0];
    const key = item.city ?? item.title ?? segment?.details?.split(" · ")[0];
    if (!key || matched.has(key)) continue;
    const price = item.price?.amount ?? item.price;
    const index = cards.findIndex((text) => {
      if (!text.includes(key)) return false;
      if (prefix === "w") return /东京|東京|tokyo/i.test(key) && /°|℃|℉/.test(text);
      const prices = [...text.matchAll(/¥([\d,]+(?:\.\d+)?)/g)].map((m) => Number(m[1].replaceAll(",", "")));
      if (!prices.includes(Number(price))) return false;
      if (prefix === "h") return price >= 1500 && price <= 3000;
      return segment?.mode === "train" && /上海/.test(segment.from?.name) && /北京/.test(segment.to?.name)
        && /^(?:0?\d|1[01]):[0-5]\d$/.test(segment.from.time) && text.includes(segment.from.time)
        && Boolean(segment.duration) && text.includes(segment.duration);
    });
    if (index < 0) continue;
    cards.splice(index, 1);
    matched.add(key);
  }
  add("entity.cards", components.includes(spec.entity) && matched.size >= spec.count,
    `${spec.entity} 去重、已解析且卡片信息匹配 ${matched.size}/${spec.count}`);
}

function validRoute(nodes, store, components) {
  if (!components.includes("Timeline")) return false;
  const stepCols = nodes.filter((n) => n.type === "col" && n.props.grow === true);
  const items = stepCols.map((col) => {
    const texts = col.children
      .map((id) => store.getNode(id))
      .filter((child) => child?.kind === "element" && child.type === "text");
    const timeNode = texts.find((t) => t.props.tabularNums === true);
    const titleNode = texts.find((t) => t.props.weight === "semibold");
    return {
      time: timeNode ? store.collectPlainText(timeNode.id).trim() : "",
      title: titleNode ? store.collectPlainText(titleNode.id).trim() : "",
    };
  }).filter((item) => item.title || item.time);
  return items.length >= 3
    && /清水寺/.test(items[0].title)
    && /祇[园園]|祗园/.test(items.at(-1).title)
    && items.every((item) => Boolean(item.time));
}

export async function runProbe(spec, { program, controller, text, components, nodes }, add) {
  if (spec.entity) checkEntities(spec, program, nodes, controller.store, components, add);
  const has = (type, test) => nodes.some((n) => n.type === type && test(n.props));
  switch (spec.probe) {
    case "route":
      add("timeline.order", validRoute(nodes, controller.store, components), "至少三个有时间的节点，清水寺开始、祇园结束");
      break;
    case "table":
      add("table.rows", has("table", validTable), "逐月核对甲乙两列的六个数值");
      add("table.tie", /持平|一样多|相同|相等|一样|平手|打平|不分上下|差(?:距|额)?(?:为|是)?\s*0|没有差/.test(text), "两店并列");
      break;
    case "mortgage":
      try {
        add("mortgage.payment", true, await exerciseMortgage(controller));
      } catch (error) {
        add("mortgage.payment", false, error.message);
      }
      break;
    case "moon":
      add("prose.explanation", /太阳|阳光|日光/.test(text) && /反射|照亮|照到/.test(text), "提到反射阳光或太阳照亮月亮");
      break;
    case "sentences":
      add("prose.sentences", text.split(/[。！？!?]+/).filter((s) => s.trim()).length === 2
        && /利息|收益|利滚利/.test(text), "两句话，包含利息或收益");
      break;
    case "difference":
      add("quote.difference", numbers(text).includes(600) || text.includes("六百"), "两晚房价差 600 元");
      break;
    case "rain":
      add("rain.indoor", /室内|博物|美术馆|展览|科技馆|图书馆|水族|海洋馆|手作|少年宫/.test(text), "至少一处室内备选或活动");
      break;
    case "budget":
      add("chart.amounts", has("chart", validBudget), "同一图表序列中五项金额与类别一一对应，门票 2000 元");
      break;
    case "onlyAmount": {
      const amount = spec.amount ?? 600;
      add("quote.exact", text.replace(/[\s*。]/g, "") === amount + "元", "只回答 " + amount + " 元");
      break;
    }
    case "map":
      add("map.coordinates", has("map", validMap), "WGS84 标记与连线顺序均为 A → B → C");
      break;
    case "checklist": // Scored across turns.
    case undefined: break;
    default: throw new Error("Unknown probe: " + spec.probe);
  }
}
