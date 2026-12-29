import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { generateSystemPromptSchema } from "@intelligent-ui/compiler";
import { hasText, sha } from "../core.mjs";

const read = name => readFileSync(new URL(name, import.meta.url), "utf8");
const pretty = obj => JSON.stringify(obj, null, 2) + "\n";
const assets = new Map([
  ["lamp-top", ["黄铜圆罩台灯，暖光集中在桌面", "16:9"]],
  ["espresso-top", ["咖啡机与杯子", "16:9"]],
  ["headphones-top", ["深色背景上的头戴耳机", "16:9"]],
  ["chair-portrait", ["浅色拱墙前的陶土色扶手椅", "2:3"]],
  ["camera-portrait", ["银色顶盖、红点、镜片带反光的相机", "2:3"]],
  ["studio-square", ["画框、木桌、绿釉花器和斜向的光", "1:1"]],
  ["coastal-wide", ["海岸、低处的太阳、反光与右侧灯塔", "720:340"]],
]);
const art = slug => {
  const [description, ratio] = assets.get(slug);
  return { description, ratio, src: "https://gallery.intelligent-ui.local/media/" + slug };
};
const stages = ["首稿", "另一解法", "追问"];
const hash = value => sha(JSON.stringify(value));
const contract = () => generateSystemPromptSchema({ examples:false, registeredComposites:{} });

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

export function prepare(dir, briefs) {
  validateBriefs(briefs);
  const schema = contract();
  const questions = briefs.map(({id,group,title,request,facts,assets:slugs}) =>
    ({id,group,title,request,facts,assets:slugs.map(art)}));
  const changes = briefs.map(({id,followUp}) => ({id,followUp}));
  const checks = briefs.map(({id,checks,followUpCheck}) => ({id,checks,followUpCheck}));
  const files = {
    "author.md": read("author.md") + "\n\n---\n\n" + schema,
    "alternate.md": read("alternate.md"), "change.md": read("change.md"),
    "questions.json": pretty(questions), "changes.json": pretty(changes),
    "review-only.json": pretty(checks),
  };
  mkdirSync(dirname(dir), {recursive:true});
  mkdirSync(dir);
  mkdirSync(join(dir,"responses"));
  for (const [key,value] of Object.entries(files)) writeFileSync(join(dir,key),value);
  const manifest = {
    version:1, contractHash:sha(schema), taskHash:hash([questions,changes]), checkHash:hash(checks),
    promptHash:hash([files["author.md"], files["alternate.md"], files["change.md"]]),
    filesHash:hash(files),
  };
  writeFileSync(join(dir,"manifest.json"),pretty(manifest));
  return manifest;
}

// Responses are data, never imported as JavaScript. Snapshot the exact bytes before compilation.
export function loadPack(dir, { seal = true } = {}) {
  const get = file => readFileSync(join(dir,file),"utf8");
  const meta = JSON.parse(get("manifest.json"));
  const files = Object.fromEntries(["author.md","alternate.md","change.md","questions.json","changes.json","review-only.json"]
    .map(f => [f,get(f)]));
  const questions = JSON.parse(files["questions.json"]);
  const changes = JSON.parse(files["changes.json"]);
  const checks = JSON.parse(files["review-only.json"]);
  if (meta.version !== 1 || meta.filesHash !== hash(files) || meta.contractHash !== sha(contract()) ||
      meta.promptHash !== hash([files["author.md"],files["alternate.md"],files["change.md"]]) ||
      meta.taskHash !== hash([questions,changes]) || meta.checkHash !== hash(checks)) {
    throw new Error("Changed task pack or SDK contract. Prepare a new generation run.");
  }
  const bySrc = new Map([...assets.keys()].map(k => [art(k).src,k]));
  const briefs = validateBriefs(questions.map((q,i) => {
    if (changes[i]?.id !== q.id || checks[i]?.id !== q.id) throw new Error("Brief ID mismatch");
    return {...q, assets:q.assets.map(a => bySrc.get(a.src)), followUp:changes[i].followUp,
      checks:checks[i].checks, followUpCheck:checks[i].followUpCheck};
  }));
  const cases = briefs.flatMap((b,i) => stages.map((variant,index) => {
    const id = b.id + "-0" + (index+1);
    const file = join(dir,"responses",id+".mdx");
    const mdx = existsSync(file) ? readFileSync(file,"utf8") : "";
    const target = index === 2 ? b.request + "\n追问　" + b.followUp : b.request;
    return {
      id, group:b.group, suite:"explore", family:b.id, variant, stage:index+1,
      title:b.title + " · " + variant, target, facts:b.facts, assets:questions[i].assets,
      check:index === 2 ? (checks[i].followUpCheck ?? "以追问为准，核对新增约束和仍适用的原要求。") : b.checks.join(" "),
      taskHash:hash([questions[i], index === 2 ? b.followUp : null]),
      tier:"public", mdx, draftHash:sha(mdx), expect:{tags:[],text:[]},
      ...(index === 1 ? {controlFor:b.id+"-01"} : {}),
    };
  }));
  const expected = new Set(cases.map(c => c.id+".mdx"));
  for (const f of readdirSync(join(dir,"responses"))) {
    if (f.endsWith(".mdx") && !expected.has(f)) throw new Error("Unknown draft " + f);
  }
  const submitted = pretty(Object.fromEntries(cases.map(c => [c.id,c.draftHash])));
  const lock = join(dir,"submission.json");
  if (existsSync(lock)) {
    if (get("submission.json") !== submitted) throw new Error("Draft changed after submission. Keep the original and create a new pack.");
  } else if (seal) writeFileSync(lock, submitted, {flag:"wx"});
  return { cases, meta, files };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {values:v} = parseArgs({options:{
    out:{type:"string"}, brief:{type:"string",multiple:true}, group:{type:"string"},
    briefs:{type:"string"}, list:{type:"boolean"}, all:{type:"boolean"},
  }});
  const source = validateBriefs(JSON.parse(v.briefs ? readFileSync(v.briefs,"utf8") : read("briefs.json")));
  const ids = new Set(v.brief ?? []);
  const chosen = source.filter(b => (!v.group || b.group === v.group) && (!ids.size || ids.has(b.id)));
  if (!chosen.length || (ids.size && ids.size !== chosen.length)) throw new Error("Empty selection or unknown brief ID");
  const subset = v.list || v.group || v.all || ids.size || v.briefs ? chosen : chosen.filter(b => ["G01","G09"].includes(b.id));
  for (const b of subset) console.log(b.id,b.group,b.title);
  if (!v.list) {
    if (!v.out) throw new Error("Supply --out <new task directory>");
    const dir = resolve(v.out);
    prepare(dir,subset);
    console.log("Open author.md and questions.json first in",dir);
    console.log("Write the first drafts, then open alternate.md, then change.md and changes.json.");
    console.log("After all",subset.length*3,"drafts, run npm run eval:ui -- --drafts",JSON.stringify(dir));
  }
}
