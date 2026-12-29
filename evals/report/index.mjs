import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, inflateSync } from "node:zlib";
import { hasText, idPattern, sha } from "../runner/shared.mjs";
import { focusNames } from "../runner/briefs.mjs";
import { assess, axes } from "./assessment.mjs";

// Keep the report portable, including on a machine without Node or the repository.
export function dashboard(report, cases, images) {
  const template = readFileSync(new URL("viewer.html", import.meta.url), "utf8");
  const { results, ...meta } = report;
  const json = JSON.stringify({ meta, cases, images }).replaceAll("<", "\\u003c");
  return template.replace("/*EVIDENCE*/", () => json);
}

const read = (dir, name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const themes = lightOnly => lightOnly ? ["light"] : ["light", "dark"];
const owners = ["design", "primitive", "composition", "macro", "host", "fixture", "generation", "unknown"];
const abilities = ["A", "B", "C", "D", "E", "unknown"];
const file = (dir, id, theme) => join(dir, "screenshots", id + "-" + theme + ".png");

function validPng(png) {
  if (png.length < 1000 || png.subarray(0,8).toString("hex") !== "89504e470d0a1a0a" ||
      png.toString("ascii",12,16) !== "IHDR" || png.readUInt32BE(16) !== 786 ||
      !png.readUInt32BE(20) || png.readUInt32BE(20) > 13600) return false;
  const data = [];
  for (let i = 8; i+12 <= png.length;) {
    const end = i+8+png.readUInt32BE(i);
    const type = png.toString("ascii",i+4,i+8);
    if (end+4 > png.length || crc32(png.subarray(i+4,end)) !== png.readUInt32BE(end)) return false;
    if (type === "IDAT") data.push(png.subarray(i+8,end));
    if (type === "IEND") {
      if (!data.length || end+4 !== png.length) return false;
      try {
        const bytes = inflateSync(Buffer.concat(data),{maxOutputLength:96*1024*1024});
        return bytes.length >= png.readUInt32BE(20)*786;
      } catch { return false; }
    }
    i = end+4;
  }
  return false;
}

function frames(lightOnly,steps) {
  const base = themes(lightOnly);
  return [...base,...base.flatMap(t => {
    const count = steps?.[t] ?? 0;
    if (!Number.isInteger(count) || count < 0 || count > 10) throw new Error("Invalid frame count");
    return Array.from({length:count},(_,i) => t+"-step"+(i+1));
  })];
}

export function evidence(dir, id, lightOnly = false, steps) {
  if (!idPattern.test(id)) throw new Error("Invalid case id");
  return sha(frames(lightOnly,steps).map(theme => {
    const png = readFileSync(file(dir, id, theme));
    if (!validPng(png)) throw new Error("Invalid PNG for " + id);
    return sha(png);
  }).join("/"));
}

export function grade(run, review) {
  if (![1,2].includes(run.version) || review.version !== run.version || !Array.isArray(review.reviews) ||
      ["runId","suiteHash","rubricHash"].some(k => !hasText(run[k]) || review[k] !== run[k])) {
    throw new Error("Run, cases or rubric differ from the review");
  }
  if (run.version === 2) return assess(run,review);
  // Keep the original meaning of historical reports. Never apply v2 scores retroactively.
  const byId = new Map(run.cases.map(c => [c.id,c]));
  const seen = new Set();
  const scored = new Map();
  for (const r of review.reviews) {
    const c = byId.get(r.id);
    if (!c?.capture || !hasText(c.capture.evidenceHash) || c.capture.evidenceHash !== r.evidenceHash ||
        c.errors.length || seen.has(r.id)) throw new Error("Unmatched or duplicate evidence " + r.id);
    seen.add(r.id);
    if (r.scores === null) continue;
    if (c.suite === "explore") {
      const choices = [[null],["structural","cosmetic","unknown"],["adapted","missed","unknown"]];
      const original = byId.get(c.controlFor);
      if (!["pass","fail","unknown"].includes(r.fulfillment) || !choices[c.stage-1]?.includes(r.difference) ||
          !abilities.includes(r.capability) || (r.fulfillment !== "pass" && !r.owner) ||
          (c.stage === 2 && !original?.capture && r.difference !== "unknown") ||
          (r.difference === "structural" && original?.mdx.trim() === c.mdx.trim())) {
        throw new Error("Invalid generation assessment " + r.id);
      }
    }
    if (![review.reviewer, review.model, r.note].every(hasText) || !Array.isArray(r.scores) ||
        r.scores.length !== 5 || !r.scores.every(x => Number.isInteger(x) && x >= 0 && x <= 5) ||
        ![null,"P0","P1","P2","P3"].includes(r.severity) ||
        !(owners.includes(r.owner) || (!r.severity && r.owner === null)) ||
        !(abilities.includes(r.capability) || (c.suite !== "05" && r.capability === null))) {
      throw new Error("Invalid review " + r.id);
    }
    const score = r.scores.reduce((a,b) => a+b,0) * 4;
    const visualPass = score >= 80 && Math.min(...r.scores) >= 3 && !["P0","P1"].includes(r.severity);
    const assessment = { ...r, score, visualPass };
    if (c.suite === "explore") {
      assessment.accepted = visualPass && r.fulfillment === "pass" &&
        [null,"structural","adapted"].includes(r.difference);
    }
    scored.set(r.id, assessment);
  }
  return run.cases.map(c => ({ ...c, grade: scored.get(c.id) ?? null }));
}

export function summarize(rows) {
  const grades = rows.flatMap(c => c.grade ? [c.grade] : []);
  const scores = grades.map(g => g.score).sort((a,b) => a-b);
  const n = grades.length;
  return {
    total: rows.length, structuralPass: rows.filter(c => !c.errors.length).length,
    captured: rows.filter(c => c.capture).length, reviewed: n, pending: rows.length - n,
    visualPass: grades.filter(g => g.visualPass).length,
    median: n ? (scores[Math.floor((n-1)/2)] + scores[Math.floor(n/2)]) / 2 : null,
    p10: n ? scores[Math.ceil(n/10)-1] : null,
    blockers: grades.filter(g => ["P0","P1"].includes(g.severity)).length,
    ...(rows.some(c => c.focus) ? {
      requiredMissing: rows.filter(c => c.violations?.length).length,
      failed: grades.filter(g => g.fulfillment === "fail").length,
      unverified: grades.filter(g => g.fulfillment === "unknown").length,
      publicDemonstrated: grades.filter(g => g.capability === "A" && g.fulfillment === "pass").length,
      interactive: rows.filter(c => c.interaction).length,
      interactionVerified: grades.filter(g => g.behavior?.status === "pass").length,
      ...(!rows.some(c => c.stage === 2) ? {} : {
        preferences:Object.fromEntries(["first","alternate","tie","unknown"].map(k => [k,grades.filter(g => g.preference === k).length])),
      }),
    } : {}),
    ...(rows.some(c => c.suite === "explore") ? {
      fulfilled: grades.filter(g => g.fulfillment === "pass").length,
      accepted: grades.filter(g => g.accepted).length,
    } : {}),
  };
}

// Count a question once. Follow-up requirements and unreviewed pairs cannot
// establish that a different expression solves the original problem.
export function compareApproaches(rows) {
  const stats = {both:[],firstOnly:[],alternateOnly:[],neither:[],incomplete:[],constrained:[]};
  const tasks = new Set(rows.map(c => c.family));
  for (const id of tasks) {
    const a = rows.find(c => c.family === id && c.stage === 1);
    const b = rows.find(c => c.family === id && c.stage === 2);
    if (!a?.grade || !b?.grade || a.taskHash !== b.taskHash || b.grade.difference === "unknown") {
      stats.incomplete.push(id);
      continue;
    }
    if (b.grade.difference === "constrained") stats.constrained.push(id);
    const key = a.grade.accepted
      ? (b.grade.accepted ? "both" : "firstOnly")
      : (b.grade.accepted ? "alternateOnly" : "neither");
    stats[key].push(id);
  }
  return {total:tasks.size,compared:tasks.size-stats.incomplete.length,...stats};
}

// A node count measures reach, never visual quality. Count distinct tasks and
// drafts separately, with all stages kept visible for each scene group.
export function coverage(rows) {
  const seen = new Map();
  for (const c of rows) {
    if (c.errors.length) continue;
    for (const key of Object.keys(c.counts ?? {})) {
      if (!seen.has(key)) seen.set(key,{tasks:new Set(),drafts:0});
      const record = seen.get(key);
      record.tasks.add(c.family);
      record.drafts++;
    }
  }
  const allGroups=[...new Set(rows.map(c=>c.group))];
  const counts = Object.fromEntries([...seen.keys()].sort().map(tag => {
    const {tasks,drafts}=seen.get(tag);
    return [tag,{tasks:tasks.size,drafts}];
  }));
  const stages=Object.fromEntries([...new Set(rows.map(c=>c.variant))].map(stage=>{
    const subset=rows.filter(c=>c.variant===stage);
    return [stage,{
      groups:Object.fromEntries(allGroups.map(g=>[g,summarize(subset.filter(c=>c.group===g))])),
      atMostThree:Object.fromEntries(axes.map((axis,i)=>[axis,subset.filter(c=>c.grade && c.grade.scores[i]<=3).length])),
    }];
  }));
  return {initialTags:counts,stages};
}

export function makeReport(dir) {
  const run = read(dir, "run.json");
  const reviews = read(dir, "review.json");
  if (run.version === 2) {
    const {files} = read(dir,"authoring.json");
    if (sha(JSON.stringify(read(dir,"instructions.json"))) !== run.rubricHash ||
        sha(JSON.stringify(files)) !== run.generation.filesHash) throw new Error("Changed instructions or task archive");
  }
  const rows = grade(run, reviews);
  const shots = {};
  const lightOnly = Boolean(run.generation && run.lightOnly);
  for (const c of rows.filter(r => r.capture)) {
    if (evidence(dir,c.id,lightOnly,c.capture.steps) !== c.capture.evidenceHash) throw new Error("Recapture or recover the original evidence for " + c.id);
    shots[c.id] = frames(lightOnly,c.capture.steps).map(t => readFileSync(file(dir,c.id,t)).toString("base64"));
  }
  const groups = [...new Set(rows.map(c => c.group))];
  const { cases, ...meta } = run;
  const report = {
    ...meta, reviewer: reviews.reviewer, model: reviews.model, summary: summarize(rows),
    groups: Object.fromEntries(groups.map(g => [g, summarize(rows.filter(c => c.group === g))])),
    ...(run.version === 2 ? {
      focusNames, runHash:reviews.runHash, pairs:compareApproaches(rows), coverage:coverage(rows),
      byFocus:Object.fromEntries([...new Set(rows.map(c => c.focus))].map(f => [f,
        Object.fromEntries([...new Set(rows.map(c => c.variant))].map(v =>
          [v,summarize(rows.filter(c => c.focus === f && c.variant === v))]))])),
    } : {}),
    ...(run.generation ? { stages:Object.fromEntries([...new Set(rows.map(c => c.variant))]
      .map(variant => [variant, summarize(rows.filter(c => c.variant === variant))])) } : {}),
    results: rows.map(c => ({ id:c.id, caseHash:c.caseHash, errors:c.errors, grade:c.grade,
      ...(run.version === 2 ? {focus:c.focus,violations:c.violations,interaction:c.interaction?.status} : {}),
      ...(run.generation ? {taskHash:c.taskHash, draftHash:c.draftHash, stage:c.stage, observations:c.observations, captureError:c.captureError} : {}) })),
  };
  writeFileSync(join(dir, "scores.json"), JSON.stringify(report, null, 2) + "\n");
  writeFileSync(join(dir, "index.html"), dashboard(report, rows, shots));
  for (const [name, s] of Object.entries(report.stages ?? { "固定回归": report.summary })) {
    const vision = s.reviewed ? "视觉达标 " + s.visualPass + "/" + s.reviewed : "未评视觉";
    const task = s.fulfilled === undefined || !s.reviewed ? "" : " · 任务满足 " + s.fulfilled + "/" + s.reviewed;
    const outcome = run.version === 2 ? " · 综合达标 " + s.accepted + "/" + s.total + " · 待评 " + s.pending : "";
    console.log(name + " · 结构通过 " + s.structuralPass + "/" + s.total + " · 已采图 " + s.captured + " · " + vision + task + outcome);
  }
  const p=report.pairs;
  if (p) console.log("原题对照 · 已比较 " + p.compared + "/" + p.total + " · 两稿均达标 " + p.both.length +
    " · 仅首稿 " + p.firstOnly.length + " · 仅另一稿 " + p.alternateOnly.length + " · 两稿均未达标 " + p.neither.length);
  console.log("报告 " + join(dir, "index.html"));
  return report;
}
