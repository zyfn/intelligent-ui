import { spawn } from "node:child_process";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const processes = ["@open-ui-pi/server", "@open-ui-pi/web"].map((workspace) =>
  spawn(npm, ["run", "dev", "--workspace", workspace], { stdio: "inherit" }),
);
let closing = false;
function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of processes) child.kill("SIGTERM");
  process.exitCode = code;
}
process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());
for (const child of processes) {
  child.on("exit", (code) => shutdown(code ?? 1));
  child.on("error", () => shutdown(1));
}
