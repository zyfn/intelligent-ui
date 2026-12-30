import { prepareLab } from "./native.mjs";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildInput, stream } from "./trace.mjs";
import { loadPack } from "../../evals/runner/pack.mjs";
import { replayDraft } from "../../evals/runner/replay.mjs";
import { art, offlineMedia } from "../../evals/runner/briefs.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { values } = parseArgs({
  options: {
    focus: { type: "string" },
    out: { type: "string" },
    simulator: { type: "string" },
    node: { type: "boolean" },
    release: { type: "boolean" },
    pack: { type: "string" },
    perf: { type: "boolean" },
    workload: { type: "string" },
  },
});
if (!values.out)
  throw Error(
    "Use --out <fresh-directory> [--simulator <UDID>] [--perf] [--node] [--release] [--pack <sealed generation pack>]",
  );
const dir = resolve(values.out);
const configuration = values.release ? "Release" : "Debug";
const sim = values.simulator ?? process.env.GALLERY_SIMULATOR_UDID;
if (!values.node && !sim) throw Error("Specify --simulator or GALLERY_SIMULATOR_UDID");
if (existsSync(dir)) throw Error("Use a new directory to keep old evidence intact.");
mkdirSync(dir, { recursive: true });
const { input, results } = buildInput();
// For a controlled comparison pin the native scrolling workload, even if
// the new compiler emits fewer generations. Filmstrips always use the new build.
if (values.workload) {
  const prior = JSON.parse(readFileSync(join(values.workload, "input.json"), "utf8"));
  input.feed = prior.feed;
  input.pinnedCases = [];
  for (const id of ["feed", "reader", "math", "chart", "tool", "stress"]) {
    const sample = (prior.pinnedCases ?? prior.cases).find((c) => c.id === id);
    if (!sample) throw Error("Missing reference workload " + id);
    input.pinnedCases.push(sample);
  }
}
let extra = [];
if (values.pack) {
  const dir = resolve(values.pack);
  if (!existsSync(join(dir, "submission.json"))) throw Error("Use a sealed generation pack");
  const pack = loadPack(dir, { seal: false });
  extra = pack.cases;
  results.drafts = { meta: pack.meta, checks: [] };
  // Keep a separate denominator. Only the official public contract may be
  // used for generated drafts. Do not substitute a host macro or edit a draft.
  for (const item of extra) {
    const { result } = await replayDraft(item);
    if (result.errors.length || result.violations.length) {
      throw Error(
        "Draft unavailable for native replay " +
          item.id +
          ": " +
          [...result.errors, ...result.violations].join(", "),
      );
    }
    const { stats } = stream(item);
    const film = stream(item, 5);
    if (stats.finalText !== film.stats.finalText) throw Error("Unstable final " + item.id);
    results.drafts.checks.push({ ...stats, draftHash: item.draftHash });
    input.film.push({ id: item.id, characters: stats.characters, frames: film.frames });
  }
  input.focus = extra.map((item) => item.id);
}
if (values.focus) {
  const selected = [...new Set(values.focus.split(","))];
  if (selected.some((id) => ![...input.cases, ...input.film].some((c) => c.id === id)))
    throw Error("Unknown --focus scene");
  input.focus = selected;
}
const save = (name, obj) => writeFileSync(join(dir, name + ".json"), JSON.stringify(obj, null, 2) + "\n");
save("input", {
  ...input,
  perfOnly: !!values.perf,
  media: offlineMedia([{ assets: ["jade-bowl", "snow-valley"].map(art) }, ...extra]),
});
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
save("trace", {
  revision: git("rev-parse", "HEAD"),
  dirty: !!git("status", "--porcelain"),
  node: process.version,
  configuration: values.node ? undefined : configuration,
  workload: values.workload,
  focus: input.focus,
  generated: new Date().toISOString(),
  ...results,
});
console.table(
  results.checks.map(({ id, characters, emitted, errors, events, empty, sameCode }) => ({
    id,
    characters,
    emitted,
    errors,
    events: events.length,
    empty,
    sameCode,
  })),
);
if (results.drafts) {
  console.table(
    results.drafts.checks.map(({ id, characters, emitted, first, errors, events, empty }) => ({
      id,
      characters,
      emitted,
      first,
      errors,
      events: events.length,
      empty,
    })),
  );
}
console.log("Node interaction", results.actions);
if (!values.node) {
  execFileSync(
    "xcodebuild",
    [
      "test",
      "-quiet",
      "-configuration",
      configuration,
      ...(values.release ? ["ENABLE_TESTABILITY=YES"] : []),
      "-project",
      prepareLab(root, configuration),
      "-scheme",
      "IUIGalleryiOS",
      "-destination",
      "platform=iOS Simulator,id=" + sim,
      "-derivedDataPath",
      join(root, values.release ? ".derived-iui-craft-release" : ".derived-iui-craft"),
      "-parallel-testing-enabled",
      "NO",
      ...["testRawStreamPreview", "testInterruptedPresentation", "testProgramTextCoalescing", "testTranscriptOwnership", "testCraftLab"]
        .map(name => "-only-testing:IUIGallerySnapshotTests/IUIGallerySnapshotTests/" + name),
    ],
    { cwd: root, stdio: "inherit", env: { ...process.env, TEST_RUNNER_IUI_CRAFT_DIR: dir } },
  );
  const report = JSON.parse(readFileSync(join(dir, "native.json"), "utf8"));
  const { frameIntervals, ...summary } = report.benchmark;
  console.log("iOS", summary);
}
console.log("Evidence", dir);
