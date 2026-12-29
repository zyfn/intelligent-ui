import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dashboard, grade, summarize } from "../report/index.mjs";

const run = {version:1,runId:"ui-1",suiteHash:"f".repeat(64),rubricHash:"b".repeat(64)};
const one = {id:"C01-01", suite:"04",errors:[],capture:{evidenceHash:"d".repeat(64)}};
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
  const schema = JSON.parse(readFileSync(new URL("../report/review.schema.json",import.meta.url)));
  assert.equal(schema.properties.version.const,run.version);
});
