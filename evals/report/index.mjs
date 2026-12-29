import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hasText, idPattern, sha } from "../runner/shared.mjs";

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

export function evidence(dir, id, lightOnly = false) {
  if (!idPattern.test(id)) throw new Error("Invalid case id");
  return sha(themes(lightOnly).map(theme => {
    const png = readFileSync(file(dir, id, theme));
    if (png.length < 1000 || png.subarray(0,8).toString("hex") !== "89504e470d0a1a0a" ||
        png.readUInt32BE(16) !== 786 || !png.readUInt32BE(20)) throw new Error("Invalid PNG for " + id);
    return sha(png);
  }).join("/"));
}

export function grade(run, review) {
  if (run.version !== 1 || review.version !== 1 || !Array.isArray(review.reviews) ||
      ["runId","suiteHash","rubricHash"].some(k => !hasText(run[k]) || review[k] !== run[k])) {
    throw new Error("Run, cases or rubric differ from the review");
  }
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
    ...(rows.some(c => c.suite === "explore") ? {
      fulfilled: grades.filter(g => g.fulfillment === "pass").length,
      accepted: grades.filter(g => g.accepted).length,
    } : {}),
  };
}

export function makeReport(dir) {
  const run = read(dir, "run.json");
  const reviews = read(dir, "review.json");
  const rows = grade(run, reviews);
  const shots = {};
  const lightOnly = Boolean(run.generation && run.lightOnly);
  for (const c of rows.filter(r => r.capture)) {
    if (evidence(dir,c.id,lightOnly) !== c.capture.evidenceHash) throw new Error("Recapture or recover the original evidence for " + c.id);
    shots[c.id] = themes(lightOnly).map(t => readFileSync(file(dir, c.id, t)).toString("base64"));
  }
  const groups = [...new Set(rows.map(c => c.group))];
  const { cases, ...meta } = run;
  const report = {
    ...meta, reviewer: reviews.reviewer, model: reviews.model, summary: summarize(rows),
    groups: Object.fromEntries(groups.map(g => [g, summarize(rows.filter(c => c.group === g))])),
    ...(run.generation ? { stages:Object.fromEntries([...new Set(rows.map(c => c.variant))]
      .map(variant => [variant, summarize(rows.filter(c => c.variant === variant))])) } : {}),
    results: rows.map(c => ({ id:c.id, caseHash:c.caseHash, errors:c.errors, grade:c.grade,
      ...(run.generation ? {taskHash:c.taskHash, draftHash:c.draftHash, stage:c.stage, observations:c.observations, captureError:c.captureError} : {}) })),
  };
  writeFileSync(join(dir, "scores.json"), JSON.stringify(report, null, 2) + "\n");
  writeFileSync(join(dir, "index.html"), dashboard(report, rows, shots));
  for (const [name, s] of Object.entries(report.stages ?? { "固定回归": report.summary })) {
    const vision = s.reviewed ? "视觉达标 " + s.visualPass + "/" + s.reviewed : "未评视觉";
    const task = s.fulfilled === undefined || !s.reviewed ? "" : " · 任务满足 " + s.fulfilled + "/" + s.reviewed;
    console.log(name + " · 结构通过 " + s.structuralPass + "/" + s.total + " · 已采图 " + s.captured + " · " + vision + task);
  }
  console.log("报告 " + join(dir, "index.html"));
  return report;
}
