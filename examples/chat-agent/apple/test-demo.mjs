import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createAgentServer } from "../server.mjs";

const { values } = parseArgs({ options: { simulator: { type: "string" }, out: { type: "string" } } });
const device = values.simulator ?? process.env.GALLERY_SIMULATOR_UDID;
if (!device || !/^[a-f0-9-]{36}$/i.test(device)) throw Error("Pass --simulator <iOS Simulator UDID>");
const root = fileURLToPath(new URL("../../../", import.meta.url));
const out = resolve(values.out ?? join(root, ".derived-iui-chat-ui", "run-" + Date.now()));
if (existsSync(out)) throw Error("Use a fresh --out directory to retain prior results");
mkdirSync(out, { recursive: true });
const result = join(out, "IUIChat.xcresult");

const demo = createAgentServer({
  skipDotEnv: true,
  sessionsDir: ":memory:",
  env: {
    LLM_API_KEY: "",
    LLM_BASE_URL: "",
    LLM_MODEL: "",
    DEEPSEEK_API_KEY: "",
    OLLAMA_MODEL: "",
    OLLAMA_BASE_URL: "",
    FLYAI_ENABLED: "0",
  },
  demoChunkDelayMs: 65,
  throttleMs: 50,
});
await demo.ready;
try {
  if (demo.buildHealth().mode !== "demo") throw Error("Local demo mode is required");
  demo.server.listen(0, "127.0.0.1");
  await once(demo.server, "listening");
  const runner = spawn(
    "xcodebuild",
    [
      "test",
      "-project",
      "examples/chat-agent/apple/IUIChat.xcodeproj",
      "-scheme",
      "IUIChat",
      "-destination",
      "platform=iOS Simulator,id=" + device,
      "-derivedDataPath",
      join(root, ".derived-iui-chat-ui"),
      "-parallel-testing-enabled",
      "NO",
      "-resultBundlePath",
      result,
      "-only-testing:IUIChatUITests",
    ],
    {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, TEST_RUNNER_IUI_CHAT_DEMO_PORT: String(demo.server.address().port) },
    },
  );
  const [code] = await once(runner, "exit");
  process.exitCode = code ?? 1;
  if (existsSync(result)) {
    execFileSync(
      "xcrun",
      ["xcresulttool", "export", "attachments", "--path", result, "--output-path", join(out, "screenshots")],
      { stdio: "inherit" },
    );
    if (code === 0) {
      const manifest = JSON.parse(readFileSync(join(out, "screenshots", "manifest.json"), "utf8"));
      const names = new Set(
        manifest.flatMap((test) => test.attachments).map((file) => file.suggestedHumanReadableName.split("_")[0]),
      );
      for (const name of [
        "ChatTwo",
        "ChatThree",
        "ChatUnreserved",
        "ChatLow",
        "ChatHigh",
        "ChatFees",
        "ChatMorning",
        "ChatEvening",
        "ChatReturned",
        "PackingEntered",
        "PackingChecked",
        "PackingDuplicate",
        "PackingFinished",
        "PackingCorrected",
        "BudgetChart",
        "BudgetValues",
      ]) {
        if (!names.has(name)) throw Error("Incomplete IUIChat UI run, missing " + name);
      }
    }
    console.log("IUIChat UI evidence", out);
  }
} finally {
  if (demo.server.listening) {
    demo.server.closeAllConnections();
    await new Promise((resolve) => demo.server.close(resolve));
  } else demo.close();
}
