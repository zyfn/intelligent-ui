import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRIMITIVES } from "@intelligent-ui/protocol";
import { replay, selectCases, validateCases } from "../core.mjs";
import { grade, summarize } from "../report.mjs";
import { dashboard } from "../dashboard.mjs";
import { cases as d } from "../suites/01.mjs";
import { cases as p } from "../suites/02.mjs";
import { cases as l } from "../suites/03.mjs";
import { cases as s, controls } from "../suites/04.mjs";
import { cases as x } from "../suites/05.mjs";

const all = [...d,...p,...l,...s,...x];

test("Frozen inventory, entity and selection boundaries", () => {
  assert.deepEqual([d,p,l,s,x].map(a => a.length), [30,85,30,180,55]);
  validateCases(all);
  assert.throws(() => validateCases([d[0],d[0]]), /duplicate/);
  assert.deepEqual(new Set(p.map(c => c.primitive)), new Set(PRIMITIVES.map(t => t.tag)));
  for (const group of ["commerce","editorial"]) {
    const filtered = selectCases(all, {group});
    assert.equal(filtered.length,90);
    assert.equal(new Set(filtered.map(c => c.family)).size,15);
    assert.equal(selectCases(all,{group,pilot:true}).length,15);
    for(const family of new Set(filtered.map(c => c.family))) {
      const rows = filtered.filter(c=>c.family===family);
      assert.equal(rows.length,6);
      assert.equal(new Set(rows.map(c => JSON.stringify([c.mdx,c.componentResults]))).size,6,family);
    }
  }
  assert.throws(() => selectCases(all,{case:[s[0].id,"missing"]}));
  assert.throws(() => selectCases(all,{group:"commerce",suite:"02"}));
});

test("Every fixture compiles, mounts, satisfies its assertions and renders a Web VNode", () => {
  const failures = [];
  for (const c of all) {
    const {result} = replay(c);
    if (result.errors.length) failures.push([c.id,result.errors]);
    if (c.interaction) assert.ok(result.after?.opCount, c.id);
    for (const image of result.images ?? []) assert.match(image, /^https:\/\/gallery\.intelligent-ui\.local\//, c.id);
  }
  assert.deepEqual(failures, []);
});

test("Wrong visible fields, invalid inputs and failed updates cannot pass", () => {
  const swapped = {...d[0],mdx:'<Map routes={[{points:[[120,30],[120,31]]}]} />'};
  assert.match(replay(swapped).result.errors[0], /Invalid route/);
  const input = {...d[0],mdx:"<Text>¥12</Text>",expect:{tags:["button"],text:["¥13"]}};
  assert.deepEqual(replay(input).result.errors, ["Missing tag button","Missing text ¥13"]);
  assert.match(replay({...input,mdx:"<Unknown />"}).result.errors[0], /compile/);
  const callback = s.find(c => c.interaction);
  assert.ok(callback);
  assert.ok(replay({...callback,interaction:{...callback.interaction,text:["__impossible__"]}}).result.errors.length);
});

test("Paired layout diagnostics retain content and assets without inflating the suite", () => {
  const pairs = validateCases(controls());
  assert.equal(pairs.length,8);
  for (const trial of pairs.filter(c => c.controlFor)) {
    assert.ok(!all.find(c => c.id === trial.id));
    const base = replay(all.find(c => c.id === trial.controlFor)).result;
    const alternate = replay(trial).result;
    assert.deepEqual(alternate.errors, []);
    assert.deepEqual(alternate.images,base.images);
    assert.deepEqual(alternate.expect,base.expect);
  }
});

const run = {version:1,runId:"ui-1",suiteHash:"f".repeat(64),rubricHash:"b".repeat(64)};
const one = {...s[0],errors:[],capture:{evidenceHash:"d".repeat(64)}};
const review = {id:one.id,evidenceHash:one.capture.evidenceHash,scores:[5,4,4,5,4],note:"价格列在图下对齐",severity:null,owner:null,capability:null};
const doc = {...run,reviewer:"Testing",model:"unknown",reviews:[review]};
const checked = {...run,cases:[one]};
test("Missing evidence, stale or duplicate grades, invalid scores and inflated passes", () => {
  assert.equal(summarize(grade(checked,doc)).median,88);
  assert.equal(summarize(grade(checked,{...doc,reviews:[]})).median,null);
  assert.equal(summarize(grade(checked,{...doc,reviews:[{...review,scores:null}]})).pending,1);
  assert.throws(()=>grade({...run,cases:[{...one,capture:null}]},doc));
  for (const change of [{rubricHash:"x"},{suiteHash:"x"},{runId:"x"},{reviewer:" "},{reviews:[review,review]}]) {
    assert.throws(()=>grade(checked,{...doc,...change}));
  }
  for (const change of [{scores:[5]},{scores:[5,4,4,4,6]},{note:""},{severity:"P2"},{evidenceHash:"x"}]) {
    assert.throws(()=>grade(checked,{...doc,reviews:[{...review,...change}]}));
  }
  for (const change of [{severity:"P1",owner:"unknown"},{scores:[2,5,5,5,5]}]) {
    assert.equal(summarize(grade(checked,{...doc,reviews:[{...review,...change}]})).visualPass,0);
  }
  assert.throws(()=>grade({...run,cases:[{...one,suite:"05"}]},doc));
});

test("Static viewer treats MDX and comments as data, never executable markup", () => {
  const sample = "</script><script>alert(1)</script>";
  const html = dashboard({},[{mdx:sample}],{});
  assert.ok(!html.includes(sample));
  const scripts = Array.from(html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g));
  assert.equal(JSON.parse(scripts[0][1]).cases[0].mdx,sample);
  assert.doesNotThrow(()=>new Function(scripts[1][1]));
  const schema = JSON.parse(readFileSync(new URL("../review.schema.json",import.meta.url)));
  assert.equal(schema.properties.version.const,run.version);
});
