import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { makeReport } from "../report/index.mjs";
import { captureIOS } from "./ios.mjs";
import { replayDraft } from "./replay.mjs";
import { root, sha } from "./shared.mjs";

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

function reviewInstructions(lightOnly) {
  const paths = ["report/rubric.md", "report/diagnose.md", "prompts/review.md"];
  const docs = Object.fromEntries(paths.map(file => [file, readFileSync(join(root, "evals", file), "utf8")]));
  docs.appearance = lightOnly ? "仅评浅色生成效果，不要求深色证据。" : "本轮额外核对浅色与深色。";
  return docs;
}

export async function runEvaluation({ pack, outputRoot, out, ios, bothThemes }) {
  const selected = pack.cases;
  const lightOnly = !bothThemes;
  const revision = git("rev-parse", "HEAD");
  const generatedAt = new Date().toISOString();
  const runId = generatedAt.replace(/[:.]/g, "-") + "-" + revision.slice(0, 8);
  const dir = resolve(out ?? join(outputRoot, runId));
  const dirty = Boolean(git("status", "--porcelain"));
  mkdirSync(dirname(dir), { recursive: true });
  mkdirSync(dir);
  console.log("Run directory " + dir);
  const save = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value, null, 2) + "\n");
  const instructions = reviewInstructions(lightOnly);
  pack.seal();
  save("authoring.json", { ...pack.meta, files: pack.files });
  const run = {
    version: 1, runId, revision, generatedAt, node: process.version, dirty,
    suiteHash: sha(JSON.stringify(selected)), rubricHash: sha(JSON.stringify(instructions)),
    device: null, cases: [], generation: pack.meta, lightOnly,
  };
  save("instructions.json", instructions);

  const input = { cases: [], allowPartial: true, lightOnly };
  for (const item of selected) {
    const { result, payload } = await replayDraft(item, { lightOnly });
    if (item.controlFor) {
      const original = run.cases.find(c => c.id === item.controlFor);
      if (original.mdx.trim() === item.mdx.trim()) result.observations.push("与首稿完全相同");
    }
    run.cases.push(result);
    if (result.errors.length) console.error(item.id, result.errors);
    if (payload && !result.errors.length) input.cases.push({ id: item.id, payload });
  }
  save("input.json", input);
  save("run.json", run);
  if (input.cases.length !== selected.length) process.exitCode = 1;

  if (ios && input.cases.length) {
    captureIOS(dir, run, ios, save);
    save("run.json", run);
  }
  // Only scores from the executing agent, tied to real captures, count.
  save("review.json", {
    version: 1, runId, suiteHash: run.suiteHash, rubricHash: run.rubricHash,
    reviewer: "", model: "", reviews: run.cases.filter(c => c.capture).map(c => ({
      id: c.id, evidenceHash: c.capture.evidenceHash, scores: null, note: "", severity: null, owner: null, capability: null,
      fulfillment: null, difference: null,
    })),
  });
  makeReport(dir);
  if (run.cases.some(c => c.capture)) {
    console.log("填写 review.json 后运行 npm run eval -- report " + JSON.stringify(dir));
  }
}
