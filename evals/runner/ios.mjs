import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./shared.mjs";
import { evidence } from "../report/index.mjs";

export function captureIOS(dir, run, udid, save) {
  const lightOnly = Boolean(run.lightOnly);
  const sims = JSON.parse(execFileSync("xcrun", ["simctl", "list", "devices", "available", "-j"], {encoding:"utf8"}));
  const [runtime, devices] = Object.entries(sims.devices).find(([key, list]) =>
    key.includes("iOS-") && list.some(d => d.udid === udid)) ?? [];
  if (!devices) throw new Error("Unavailable iOS simulator " + udid);
  run.device = { runtime, name: devices.find(d => d.udid === udid).name,
    xcode: execFileSync("xcodebuild", ["-version"], {encoding:"utf8"}).trim() };
  save("run.json", run);
  mkdirSync(join(dir, "screenshots"));
  execFileSync("xcodebuild", [
    "test", "-quiet", "-project", "examples/gallery/IUIGallery.xcodeproj", "-scheme", "IUIGalleryiOS",
    "-destination", "platform=iOS Simulator,id=" + udid,
    "-derivedDataPath", join(root, ".derived-iui-evals"), "-parallel-testing-enabled", "NO",
    "-only-testing:IUIGallerySnapshotTests/IUIGallerySnapshotTests/testExportCapabilitySnapshots",
  ], { cwd: root, stdio: "inherit", env: { ...process.env, TEST_RUNNER_IUI_EVAL_RUN_DIR: dir } });
  const { entries, failures = {} } = JSON.parse(readFileSync(join(dir, "capture.json"), "utf8"));
  if (entries.length + Object.keys(failures).length !== run.cases.filter(c => !c.errors.length).length) throw new Error("Incomplete iOS capture manifest");
  for (const c of run.cases.filter(c => !c.errors.length)) {
    if (run.generation && failures[c.id]) {
      c.captureError = failures[c.id];
      console.error(c.id, "iOS capture failed", c.captureError);
      process.exitCode = 1;
      continue;
    }
    const entry = entries.find(item => item.id === c.id);
    if (!entry || !entry.nodeCount || !entry.lightHeightPt || (!lightOnly && !entry.darkHeightPt)) {
      throw new Error("Missing capture " + c.id);
    }
    c.capture = { ...entry, evidenceHash: evidence(dir, c.id, lightOnly, entry.steps) };
    if (Object.keys(entry.interactionErrors ?? {}).length) {
      c.observations.push("iOS 状态采图未完成 " + JSON.stringify(entry.interactionErrors));
      process.exitCode = 1;
    }
  }
}
