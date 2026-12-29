import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRIMITIVES } from "@intelligent-ui/protocol";
import { replay } from "./replay.mjs";
import { cases as d } from "./design.mjs";
import { cases as p } from "./primitives.mjs";
import { cases as l } from "./composition.mjs";
import { cases as s, controls } from "../../scripts/experience-specs.mjs";
import { cases as x } from "./expressiveness.mjs";

const all = [...d,...p,...l,...s,...x];

const known = new Set(PRIMITIVES.map(p => p.tag));
const idPattern = /^[DCELPX]\d{2}-\d{2}$/;
const hasText = value => typeof value === "string" && value.trim().length > 0;
const groups = {design:"01", primitives:"02", composition:"03", commerce:"04", editorial:"04", expressiveness:"05"};

function validateCases(cases) {
  const ids = new Set();
  for (const c of cases) {
    if (ids.has(c.id) || !idPattern.test(c.id) || !c.id.startsWith(c.family + "-") ||
        groups[c.group] !== c.suite ||
        ![c.title, c.target, c.check, c.mdx, c.variant].every(hasText) ||
        !["macro", "public"].includes(c.tier) ||
        !Array.isArray(c.expect?.tags) || !c.expect.tags.length || !c.expect.tags.every(t => known.has(t)) ||
        !Array.isArray(c.expect.text) || !c.expect.text.every(hasText) ||
        (c.interaction && (!["onChange","onClick"].includes(c.interaction.event) ||
          !Array.isArray(c.interaction.args) || !c.interaction.text?.length || !c.interaction.text.every(hasText)))) {
      throw new Error("Invalid or duplicate fixture " + c.id);
    }
    ids.add(c.id);
  }
  return cases;
}

test("Frozen gallery inventory and fixture boundaries", () => {
  assert.deepEqual([d,p,l,s,x].map(a => a.length), [30,85,30,180,55]);
  validateCases(all);
  assert.throws(() => validateCases([d[0],d[0]]), /duplicate/);
  assert.deepEqual(new Set(p.map(c => c.primitive)), new Set(PRIMITIVES.map(t => t.tag)));
  for (const group of ["commerce","editorial"]) {
    const filtered = s.filter(c => c.group === group);
    assert.equal(filtered.length,90);
    assert.equal(new Set(filtered.map(c => c.family)).size,15);
    assert.equal(filtered.filter(c => c.id.endsWith("-01")).length,15);
    for(const family of new Set(filtered.map(c => c.family))) {
      const rows = filtered.filter(c=>c.family===family);
      assert.equal(rows.length,6);
      assert.equal(new Set(rows.map(c => JSON.stringify([c.mdx,c.componentResults]))).size,6,family);
    }
  }
});

test("Every fixture compiles, mounts, satisfies its assertions and renders a Web VNode", () => {
  assert.equal(all.filter(c => c.interaction).length,24);
  const failures = [];
  for (const c of all) {
    const {result} = replay(c);
    if (result.errors.length) failures.push([c.id,result.errors]);
    if (c.interaction) assert.ok(result.after?.opCount, c.id);
    for (const image of result.images ?? []) assert.match(image, /^https:\/\/gallery\.intelligent-ui\.local\//, c.id);
  }
  assert.deepEqual(failures, []);
});

test("The 36 featured presets share their source, data, and programs with the regression fixtures", () => {
  const catalog = JSON.parse(readFileSync(new URL("../../Resources/gallery-catalog.json", import.meta.url)));
  const source = new Map([...s, ...controls()].map(c => [c.id,c]));
  const ids = new Set();
  for (const scene of catalog.featured) {
    assert.ok(["commerce", "editorial"].includes(scene.sectionId));
    assert.equal(scene.variants.length, 2);
    for (const preset of [scene,...scene.variants]) {
      assert.ok(!ids.has(preset.id),preset.id);
      ids.add(preset.id);
      const sample = source.get(preset.id);
      assert.equal(sample.group,scene.sectionId);
      assert.equal(preset.mdx,sample.mdx);
      assert.equal(preset.payload.programId,preset.id);
      assert.deepEqual(preset.payload.componentResults,sample.componentResults);
      const { result, payload } = replay(sample);
      assert.deepEqual(result.errors,[]);
      assert.equal(payload.code,preset.payload.code,preset.id);
      assert.deepEqual(payload.definitions,preset.payload.definitions,preset.id);
    }
  }
  assert.equal(ids.size,36);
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
