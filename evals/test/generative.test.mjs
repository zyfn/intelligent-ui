import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { generateSystemPromptSchema } from "@intelligent-ui/compiler";
import { prepare, loadPack } from "../runner/pack.mjs";
import { validateBriefs } from "../runner/briefs.mjs";
import { replayDraft } from "../runner/replay.mjs";
import { evidence, grade, summarize } from "../report/index.mjs";

const here = fileURLToPath(new URL("..", import.meta.url));
const briefs = JSON.parse(readFileSync(join(here,"briefs.json"),"utf8"));
function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), "iui-drafts-"));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  const pack = join(root,"pack");
  const out = join(root,"run");
  const read = name => JSON.parse(readFileSync(join(out,name),"utf8"));
  const draft = (id,mdx) => writeFileSync(join(pack,"responses",id+".mdx"),mdx);
  return {pack,out,read,draft};
}

test("Author materials use current public contract with no answer key, follow-up or Gallery example", t => {
  const {pack} = workspace(t);
  validateBriefs(briefs);
  assert.equal(briefs.length,32);
  assert.equal(briefs.filter(b=>b.group==="commerce").length,16);
  assert.ok(briefs.every(b=>b.followUpChecks.length >= 2));
  prepare(pack,briefs);
  const author = readFileSync(join(pack,"author.md"),"utf8");
  const q = readFileSync(join(pack,"questions.json"),"utf8");
  assert.ok(author.endsWith(generateSystemPromptSchema({examples:false,components:{}})));
  assert.doesNotMatch(author,/## Examples|<ProductCard/);
  for (const b of briefs) {
    for (const withheld of [b.followUp,b.design.first,b.design.trap,b.design.change,...b.followUpChecks,...b.checks,
      ...Object.values(b.probe ?? {})]) assert.ok(!(author+q).includes(withheld),b.id+" "+withheld);
  }
  const {cases} = loadPack(pack,{seal:false});
  assert.equal(cases.length,96);
  assert.equal(cases[0].taskHash,cases[1].taskHash);
  assert.notEqual(cases[0].taskHash,cases[2].taskHash);
  assert.deepEqual(cases[2].criteria,briefs[0].followUpChecks);
  assert.throws(()=>prepare(pack,briefs));
  assert.throws(()=>validateBriefs([{...briefs[0],id:"../G01"}]));
  assert.throws(()=>validateBriefs([briefs[0],briefs[0]]));
  assert.throws(()=>validateBriefs([{...briefs[0],assets:["imaginary"]}]));
});

test("Freeze source and fail closed on prompt drift, changed submissions and unknown IDs", t => {
  const {pack,draft} = workspace(t);
  prepare(pack,[briefs[0]]);
  const mdx = "  ## 题目\n\n正文\n";
  draft("G01-01",mdx);
  draft("G01-04","typo");
  assert.throws(()=>loadPack(pack),/Unknown draft/);
  rmSync(join(pack,"responses/G01-04.mdx"));
  assert.equal(loadPack(pack).cases[0].mdx,mdx);
  assert.equal(loadPack(pack).cases[0].mdx,mdx);
  draft("G01-01",mdx.trim());
  assert.throws(()=>loadPack(pack),/changed after/);
  writeFileSync(join(pack,"author.md"),"changed");
  assert.throws(()=>loadPack(pack),/Changed task/);
});

test("Failure and missing answer stay in denominator, unfulfilled but renderable draft still emitted", t => {
  const {pack,out,read,draft} = workspace(t);
  execFileSync(process.execPath,[join(here,"cli.mjs"),"prepare","--brief","G09","--out",pack]);
  draft("G09-01","<NotAComponent />");
  draft("G09-02","普通文本，缺少所有图像。");
  const args = [join(here,"cli.mjs"),"run",pack,"--out",out];
  const res = spawnSync(process.execPath,args);
  assert.equal(res.status,1);
  const run = read("run.json");
  assert.match(run.cases[0].errors[0],/compile/);
  assert.match(run.cases[2].errors[0],/Missing/);
  assert.equal(read("input.json").cases[0].id,"G09-02");
  assert.equal(read("input.json").lightOnly,true);
  assert.deepEqual(Object.keys(run.cases[1].themeTags),["light"]);
  assert.equal(read("scores.json").summary.total,3);
  assert.equal(read("scores.json").stages["首稿"].structuralPass,0);
  assert.equal(read("scores.json").summary.reviewed,0);
  assert.ok(run.cases[1].observations.length);
  assert.throws(()=>execFileSync(process.execPath,[...args,"--case","G09-02"],{stdio:"pipe"}));
  const both = out + "-both";
  const other = spawnSync(process.execPath,[args[0],"run",pack,"--out",both,"--both-themes"]);
  assert.equal(other.status,1); // same incomplete submission
  const second = JSON.parse(readFileSync(join(both,"run.json"),"utf8"));
  assert.equal(second.lightOnly,false);
  assert.deepEqual(Object.keys(second.cases[1].themeTags),["dark","light"]);
  assert.notEqual(second.rubricHash,run.rubricHash);
  assert.equal(second.suiteHash,run.suiteHash);
});

function pngFixture() {
  const chunk = (type,data) => {
    const buf = Buffer.alloc(data.length+12);
    buf.writeUInt32BE(data.length);
    buf.write(type,4);
    data.copy(buf,8);
    buf.writeUInt32BE(crc32(buf.subarray(4,-4)),buf.length-4);
    return buf;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(786);
  header.writeUInt32BE(600,4);
  header[8]=8;
  header[9]=2;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",header),
    chunk("IDAT",deflateSync(Buffer.alloc((786*3+1)*600))),chunk("IEND",Buffer.alloc(0))]);
}

test("Hash all requested appearances and interaction frames, reject an altered or truncated PNG", t => {
  const {pack} = workspace(t);
  const root = join(pack,"screenshots");
  const fixture = pngFixture();
  mkdirSync(root,{recursive:true});
  writeFileSync(join(root,"G01-01-light.png"),fixture);
  const single=evidence(pack,"G01-01",true);
  assert.throws(()=>evidence(pack,"G01-01"),/ENOENT/);
  writeFileSync(join(root,"G01-01-dark.png"),fixture);
  assert.notEqual(evidence(pack,"G01-01"),single);
  assert.equal(evidence(pack,"G01-01",true),single);
  const extra=join(root,"G01-01-light-step1.png");
  writeFileSync(extra,fixture);
  assert.notEqual(evidence(pack,"G01-01",true,{light:1}),single);
  for (const broken of [fixture.subarray(0,-5),Buffer.from(fixture)]) {
    if (broken.length===fixture.length) broken[500] ^= 1;
    writeFileSync(extra,broken);
    assert.throws(()=>evidence(pack,"G01-01",true,{light:1}),/Invalid PNG/);
  }
});

test("Reject fences, hidden tags, undeclared images and macro-only knobs. Allow ordinary Markdown", async t => {
  const {pack} = workspace(t);
  prepare(pack,[briefs[0]]);
  const c = loadPack(pack,{seal:false}).cases[0];
  for (const mdx of ["```mdx\n<Text>OK</Text>\n```","<Markdown>OK</Markdown>",
    '<Image src="https://gallery.intelligent-ui.local/media/not-in-brief" />',
    '<Image src="https://gallery.intelligent-ui.local/media/lamp-top" size="thumb" />',
    '<ProductCard id="x" />','<Spacer />']) {
    const {result} = await replayDraft({...c,mdx});
    assert.ok(result.errors.length,mdx);
  }
  assert.deepEqual((await replayDraft({...c,mdx:"**先看总价。**"})).result.errors,[]);
});

test("Task success is independent of visual passing. A duplicated second draft cannot count as original", t => {
  const {pack,draft} = workspace(t);
  prepare(pack,[briefs[0]]);
  for(const id of ["G01-01","G01-02","G01-03"])draft(id,"相同内容");
  const cases=loadPack(pack).cases.map(c=>({...c,errors:[],capture:{evidenceHash:"abc"}}));
  const run={version:1,runId:"id",suiteHash:"hash",rubricHash:"rubric",cases};
  const input={...run,reviewer:"agent",model:"unknown",reviews:cases.map((c,i)=>({
    id:c.id,evidenceHash:"abc",scores:[5,5,5,5,5],note:"画面整齐，内容缺失。",owner:"generation",
    severity:"P2",capability:"unknown",fulfillment:"fail",difference:[null,"cosmetic","missed"][i]
  }))};
  const s=summarize(grade(run,input));
  assert.deepEqual([s.total,s.fulfilled,s.visualPass,s.accepted],[3,0,3,0]);
  input.reviews[1].difference="structural";
  assert.throws(()=>grade(run,input),/generation assessment/);
  input.reviews[1].difference="cosmetic";
  assert.throws(()=>grade({...run,cases:[{...cases[0],capture:null},...cases.slice(1)]},
    {...input,reviews:input.reviews.slice(1)}),/generation assessment/);
  input.reviews[2].fulfillment=null;
  assert.throws(()=>grade(run,input),/generation assessment/);
});
