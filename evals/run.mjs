import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateCases, selectCases, replay, sha } from "./core.mjs";
import { makeReport, evidence } from "./report.mjs";
import { loadPack } from "./generative/pack.mjs";
import { replayDraft } from "./generative/replay.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const { values: opts } = parseArgs({ options: {
  group: { type: "string" }, suite: { type: "string" }, case: { type: "string", multiple: true },
  pilot: { type: "boolean" }, pairs: { type: "boolean" }, list: { type: "boolean" }, out: { type: "string" },
  ios: { type: "string" }, drafts: { type:"string" }, "both-themes": {type:"boolean"},
} });
if (opts.drafts && (opts.group || opts.suite || opts.case || opts.pilot || opts.pairs)) {
  throw new Error("Select briefs when preparing the task pack. Submit every planned draft.");
}
if (opts.pairs && opts.pilot) throw new Error("Choose either --pairs or --pilot");
const all = opts.pairs ? (await import("./suites/04.mjs")).controls() : [];
if (!opts.pairs && !opts.drafts) {
  for (const n of ["01","02","03","04","05"]) {
    const { cases } = await import("./suites/" + n + ".mjs");
    all.push(...cases);
  }
}
const pack = opts.drafts ? loadPack(resolve(opts.drafts), {seal:false}) : null;
const lightOnly = Boolean(pack && !opts["both-themes"]);
const selected = pack ? pack.cases : selectCases(validateCases(all), opts);
if (opts.list) {
  for (const c of selected) console.log([c.id, c.suite, c.title, c.variant, c.tier].join("\t"));
  console.log(selected.length + " cases");
  process.exit(0);
}
if (opts.ios !== undefined && !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(opts.ios)) {
  throw new Error("--ios requires a simulator UDID");
}

const revision = git("rev-parse", "HEAD");
const generatedAt = new Date().toISOString();
const name = generatedAt.replace(/[:.]/g, "-") + "-" + revision.slice(0, 8);
const dir = resolve(opts.out ?? join(root, ".eval-runs", "ui", name));
mkdirSync(dirname(dir), { recursive: true });
mkdirSync(dir); // Never combine new data with an existing run’s captures or scores.
console.log("Run directory " + dir);
const save = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value, null, 2) + "\n");
const docs = pack
  ? ["rubric.md","generative/review.md","prompts/diagnose.md"]
  : ["rubric.md", ...readdirSync(join(root, "evals/prompts")).sort().map(f => "prompts/" + f)];
const instructions = Object.fromEntries(docs.map(file => [file, readFileSync(join(root, "evals", file), "utf8")]));
if (pack) {
  instructions.appearance = lightOnly ? "仅评浅色生成效果，不要求深色证据。" : "本轮额外核对浅色与深色。";
  const sealed = loadPack(resolve(opts.drafts));
  if (JSON.stringify(sealed.cases) !== JSON.stringify(selected)) throw new Error("Submission changed during replay");
  save("authoring.json", { ...pack.meta, files:pack.files });
}
const run = {
  version: 1, runId: name, revision, generatedAt, node: process.version,
  dirty: Boolean(git("status", "--porcelain")), suiteHash: sha(JSON.stringify(selected)),
  rubricHash: sha(JSON.stringify(instructions)), device: null, cases: [],
  ...(pack ? {generation:pack.meta,lightOnly} : {}),
};
save("instructions.json", instructions);
const input = { cases: [], ...(pack ? {allowPartial:true,lightOnly} : {}) };
for (const item of selected) {
  const { result, payload } = pack ? await replayDraft(item, {lightOnly}) : replay(item);
  if (item.controlFor && pack) {
    const original = run.cases.find(c => c.id === item.controlFor);
    if (original.mdx.trim() === item.mdx.trim()) result.observations.push("与首稿完全相同");
  }
  run.cases.push(result);
  if (result.errors.length) console.error(item.id, result.errors);
  if (payload && !result.errors.length) input.cases.push({ id: item.id, payload });
}
save("input.json", input);
save("run.json", run);
console.log("Structural checks " + input.cases.length + "/" + selected.length);
if (input.cases.length !== selected.length) process.exitCode = 1;

if (opts.ios && input.cases.length) {
  const sims = JSON.parse(execFileSync("xcrun", ["simctl", "list", "devices", "available", "-j"], {encoding:"utf8"}));
  const [runtime, devices] = Object.entries(sims.devices).find(([key, list]) =>
    key.includes("iOS-") && list.some(d => d.udid === opts.ios)) ?? [];
  if (!devices) throw new Error("Unavailable iOS simulator " + opts.ios);
  run.device = { runtime, name: devices.find(d => d.udid === opts.ios).name,
    xcode: execFileSync("xcodebuild", ["-version"], {encoding:"utf8"}).trim() };
  save("run.json", run);
  mkdirSync(join(dir, "screenshots"));
  execFileSync("xcodebuild", [
    "test", "-quiet", "-project", "examples/gallery/IUIGallery.xcodeproj", "-scheme", "IUIGalleryiOS",
    "-destination", "platform=iOS Simulator,id=" + opts.ios,
    "-derivedDataPath", join(root, ".derived-iui-evals"), "-parallel-testing-enabled", "NO",
    "-only-testing:IUIGallerySnapshotTests/IUIGallerySnapshotTests/testExportCapabilitySnapshots",
  ], { cwd: root, stdio: "inherit", env: { ...process.env, TEST_RUNNER_IUI_EVAL_RUN_DIR: dir } });
  const { entries, failures = {} } = JSON.parse(readFileSync(join(dir, "capture.json"), "utf8"));
  if (entries.length + Object.keys(failures).length !== input.cases.length) throw new Error("Incomplete iOS capture manifest");
  for (const c of run.cases.filter(c => !c.errors.length)) {
    if (pack && failures[c.id]) {
      c.captureError = failures[c.id];
      console.error(c.id, "iOS capture failed", c.captureError);
      process.exitCode = 1;
      continue;
    }
    const entry = entries.find(item => item.id === c.id);
    if (!entry || !entry.nodeCount || !entry.lightHeightPt || (!lightOnly && !entry.darkHeightPt)) {
      throw new Error("Missing capture " + c.id);
    }
    c.capture = { ...entry, evidenceHash: evidence(dir, c.id, lightOnly) };
  }
  save("run.json", run);
}

// The executing agent fills this file after inspecting the original captures.
save("review.json", {
  version: 1, runId: run.runId, suiteHash: run.suiteHash, rubricHash: run.rubricHash,
  reviewer: "", model: "", reviews: run.cases.filter(c => c.capture).map(c => ({
    id:c.id, evidenceHash:c.capture.evidenceHash, scores:null, note:"", severity:null, owner:null, capability:null,
    ...(pack ? {fulfillment:null, difference:null} : {}),
  })),
});
makeReport(dir);
