import { readFileSync } from "node:fs";
import { hasText, sha } from "./shared.mjs";

export const focusNames = {
  binding:"图文与对象归属", comparison:"同口径比较", sequence:"顺序与路径", state:"状态与联动",
  priority:"首屏优先级", density:"高密度信息", detail:"局部与边界", restraint:"克制与不确定性",
};
const media = new Map(JSON.parse(readFileSync(new URL("../media/manifest.json", import.meta.url), "utf8"))
  .map(item => [item.slug,item]));
export const assets = new Map([
  ["lamp-top", ["黄铜圆罩台灯，暖光集中在桌面", "16:9"]],
  ["espresso-top", ["咖啡机与杯子", "16:9"]],
  ["headphones-top", ["深色背景上的头戴耳机", "16:9"]],
  ["chair-portrait", ["浅色拱墙前的陶土色扶手椅", "2:3"]],
  ["camera-portrait", ["银色顶盖、红点、镜片带反光的相机", "2:3"]],
  ["studio-square", ["画框、木桌、绿釉花器和斜向的光", "1:1"]],
  ["coastal-wide", ["海岸、低处的太阳、反光与右侧灯塔", "720:340"]],
  ...[...media].map(([slug,m]) => [slug,[m.description,m.ratio]]),
]);
export function art(slug) {
  const [description, ratio] = assets.get(slug);
  const entry = media.get(slug);
  return entry
    ? {description,ratio,src:"https://media.intelligent-ui.local/" + slug,sha256:entry.sha256}
    : {description,ratio,src:"https://gallery.intelligent-ui.local/media/" + slug};
}

// The iOS test receives only the media in this pack. No live image requests.
export function offlineMedia(cases) {
  const selected = new Map(cases.flatMap(c => c.assets.map(a => [a.src,a])));
  const data = {};
  for (const [slug,m] of media) {
    const {src} = art(slug);
    if (!selected.has(src)) continue;
    const bytes = readFileSync(new URL("../media/" + slug + ".jpg",import.meta.url));
    if (m.license !== "CC0" || sha(bytes) !== m.sha256 || selected.get(src).sha256 !== m.sha256) {
      throw new Error("Unverified evaluation asset " + slug);
    }
    data[src] = bytes.toString("base64");
  }
  return data;
}

const list = a => Array.isArray(a) && a.length > 0 && a.every(hasText) && new Set(a).size === a.length;
function validImages(rule, slugs) {
  if (Number.isInteger(rule)) return rule >= 0 && rule <= slugs.length;
  const required = Array.isArray(rule) ? rule : rule?.only;
  return Array.isArray(required) && (required.length || !Array.isArray(rule)) &&
    new Set(required).size === required.length && required.every(s => slugs.includes(s));
}

export function validateBriefs(items) {
  if (!Array.isArray(items) || !items.length) throw new Error("No briefs selected");
  const ids = new Set();
  for (const b of items) {
    if (!/^G[0-9]{2}$/.test(b?.id) || ids.has(b.id) || !["commerce","editorial"].includes(b.group) ||
        ![b.title,b.request,b.followUp,b.design?.first,b.design?.change,b.design?.trap].every(hasText) ||
        !Object.hasOwn(focusNames,b.design.focus) || ![b.facts,b.checks,b.followUpChecks].every(list) ||
        !Array.isArray(b.assets) || !b.assets.every(a => assets.has(a)) || new Set(b.assets).size !== b.assets.length ||
        (b.group === "editorial" && !b.assets.length) ||
        !["initial","changed"].every(k => validImages(b.images?.[k],b.assets)) ||
        (b.probe !== undefined && (!b.probe || !Object.keys(b.probe).length ||
          !Object.entries(b.probe).every(([k,v]) => ["initial","changed"].includes(k) && hasText(v)))) ||
        (b.allowSimilar !== undefined && typeof b.allowSimilar !== "boolean")) {
      throw new Error("Invalid or duplicate brief " + b?.id);
    }
    ids.add(b.id);
  }
  return items;
}

export function selectBriefs(v) {
  const path = v.briefs ?? new URL("../briefs.json", import.meta.url);
  const source = validateBriefs(JSON.parse(readFileSync(path, "utf8")));
  const ids = new Set(v.brief ?? []);
  const chosen = source.filter(b => (!v.group || b.group === v.group) &&
    (!v.focus || b.design.focus === v.focus) && (!ids.size || ids.has(b.id)));
  if (!chosen.length || (ids.size && ids.size !== chosen.length)) throw new Error("Empty selection or unknown brief ID");
  return v.list || v.group || v.focus || v.all || ids.size || v.briefs ? chosen : chosen.filter(b => ["G01","G09"].includes(b.id));
}
