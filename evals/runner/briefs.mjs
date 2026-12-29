import { readFileSync } from "node:fs";
import { hasText } from "./shared.mjs";

export const assets = new Map([
  ["lamp-top", ["黄铜圆罩台灯，暖光集中在桌面", "16:9"]],
  ["espresso-top", ["咖啡机与杯子", "16:9"]],
  ["headphones-top", ["深色背景上的头戴耳机", "16:9"]],
  ["chair-portrait", ["浅色拱墙前的陶土色扶手椅", "2:3"]],
  ["camera-portrait", ["银色顶盖、红点、镜片带反光的相机", "2:3"]],
  ["studio-square", ["画框、木桌、绿釉花器和斜向的光", "1:1"]],
  ["coastal-wide", ["海岸、低处的太阳、反光与右侧灯塔", "720:340"]],
]);
export const art = slug => {
  const [description, ratio] = assets.get(slug);
  return { description, ratio, src: "https://gallery.intelligent-ui.local/media/" + slug };
};

export function validateBriefs(items) {
  if (!Array.isArray(items) || !items.length) throw new Error("No briefs selected");
  const ids = new Set();
  for (const b of items) {
    if (!/^G[0-9]{2}$/.test(b.id) || ids.has(b.id) || !["commerce","editorial"].includes(b.group) ||
        ![b.title,b.request,b.followUp].every(hasText) || (b.followUpCheck !== undefined && !hasText(b.followUpCheck)) ||
        ![b.facts,b.checks].every(a => Array.isArray(a) && a.length && a.every(hasText)) ||
        !Array.isArray(b.assets) || !b.assets.every(a => assets.has(a)) || new Set(b.assets).size !== b.assets.length ||
        (b.group === "editorial" && !b.assets.length)) throw new Error("Invalid or duplicate brief " + b.id);
    ids.add(b.id);
  }
  return items;
}

export function selectBriefs(v) {
  const path = v.briefs ?? new URL("../briefs.json", import.meta.url);
  const source = validateBriefs(JSON.parse(readFileSync(path, "utf8")));
  const ids = new Set(v.brief ?? []);
  const chosen = source.filter(b => (!v.group || b.group === v.group) && (!ids.size || ids.has(b.id)));
  if (!chosen.length || (ids.size && ids.size !== chosen.length)) throw new Error("Empty selection or unknown brief ID");
  return v.list || v.group || v.all || ids.size || v.briefs ? chosen : chosen.filter(b => ["G01","G09"].includes(b.id));
}
