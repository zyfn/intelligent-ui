import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { generateSystemPromptSchema } from "@intelligent-ui/compiler";
import { sha } from "./shared.mjs";
import { assets, art, validateBriefs } from "./briefs.mjs";

const read = name => readFileSync(new URL("../prompts/" + name, import.meta.url), "utf8");
const pretty = obj => JSON.stringify(obj, null, 2) + "\n";
const stages = ["首稿", "另一解法", "追问"];
const hash = value => sha(JSON.stringify(value));
const contract = () => generateSystemPromptSchema({ examples:false, registeredComposites:{} });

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
  function sealSnapshot() {
    if (existsSync(lock)) {
      if (get("submission.json") !== submitted) throw new Error("Draft changed after submission. Keep the original and create a new pack.");
    } else writeFileSync(lock, submitted, {flag:"wx"});
  }
  if (seal || existsSync(lock)) sealSnapshot();
  return { cases, meta, files, seal: sealSnapshot };
}
