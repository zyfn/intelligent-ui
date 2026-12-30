import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { simulator: { type: "string" }, out: { type: "string" } } });
if (!values.simulator) throw new Error("Pass --simulator <UDID> to select a simulator for the live weather test.");
const cwd = resolve(import.meta.dirname, "..");
execFileSync("npm", ["run", "configure:ios"], { cwd, stdio: "inherit" });
execFileSync("xcodebuild", [
  "test", "-project", "apps/ios/OpenUIPi.xcodeproj", "-scheme", "OpenUIPi",
  "-destination", "platform=iOS Simulator,id=" + values.simulator,
  "-derivedDataPath", ".build/ios", "-parallel-testing-enabled", "NO",
  "-only-testing:OpenUIPiUITests/LiveChatUITests/testWeatherThroughNativeChat",
  ...(values.out ? ["-resultBundlePath", resolve(values.out)] : []),
], { cwd, stdio: "inherit", env: { ...process.env, TEST_RUNNER_OPENUI_PI_LIVE_SMOKE: "1" } });
