#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { focusNames, selectBriefs } from "./runner/briefs.mjs";
import { root } from "./runner/shared.mjs";

const help = `Intelligent UI · 生成式评测

  npm run eval -- list                           查看题目
  npm run eval -- prepare [--out <题包>]         准备需求、素材和创作提示词
  npm run eval -- run <题包> [--ios <UDID>]      封存原稿、回放并采图
  npm run eval -- report <运行目录>              填写评语后更新报告

prepare 默认选两题，可指定 --group commerce、--group editorial、--focus state、--brief G03 或 --all。
--brief 可重复，--briefs <JSON> 加载自定义题库。执行 Agent 按题包指令创作并评审。
run 默认只查结构。--ios 只拍浅色，--both-themes 加拍深色。--out 可指定新运行目录。
report --gate 要求选集中的每份稿件都通过评审。

静态示例请用 npm run gallery，自动回归请用 npm run test:gallery。`;

const string = { type: "string" };
const flag = { type: "boolean" };

function build() {
  // Help, listing and rebuilding reports work without compiled SDK packages.
  execFileSync("npm", ["run", "--silent", "typecheck"], { cwd: root, stdio: "inherit" });
}

async function prepare(args, list) {
  const { values } = parseArgs({ args, options: {
    brief: { type: "string", multiple: true }, briefs: string, group: string, focus: string, all: flag,
    ...(list ? {} : { out: string, list: flag }),
  } });
  const briefs = selectBriefs({ ...values, list: list || values.list });
  for (const b of briefs) console.log(b.id, b.group, b.title, ...(list || values.list ? [b.design.focus, focusNames[b.design.focus]] : []));
  if (list || values.list) return;

  build();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = resolve(values.out ?? join(root, ".eval-runs", "explore", stamp));
  const { prepare: writePack } = await import("./runner/pack.mjs");
  writePack(dir, briefs);
  console.log("题包 " + dir);
  console.log("从 author.md 和 questions.json 开始。先完成首稿，再打开另一解法和追问。");
  console.log("将 " + briefs.length * 3 + " 份稿件写入 responses/ 后回放。采图时追加 --ios <UDID>。");
  console.log("npm run eval -- run " + JSON.stringify(dir));
}

async function main([command, ...args]) {
  if (!command || ["help","--help","-h"].includes(command) || args.includes("--help") || args.includes("-h")) {
    return console.log(help);
  }
  if (command === "prepare" || command === "list") return prepare(args, command === "list");
  if (command !== "run" && command !== "report") throw new Error("Unknown action " + command + "\n" + help);

  // Support the old npm scripts' named --drafts and --run arguments as well.
  const positional = args[0] && !args[0].startsWith("-") ? args.shift() : undefined;
  const report = command === "report";
  const { values } = parseArgs({ args, options: report
    ? { run: string, gate: flag }
    : { drafts: string, ios: string, out: string, "both-themes": flag, list: flag }
  });
  const named = report ? values.run : values.drafts;
  if (positional && named) throw new Error("Supply one directory");
  if (!positional && !named) throw new Error((report ? "需要运行目录。" : "需要生成式题包。") + "\n" + help);
  const dir = resolve(positional ?? named);
  if (report) {
    const { makeReport } = await import("./report/index.mjs");
    const { summary } = makeReport(dir);
    if (values.gate && (summary.structuralPass !== summary.total ||
        (summary.accepted ?? summary.visualPass) !== summary.total)) process.exitCode = 1;
    return;
  }

  if (values.ios !== undefined && !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(values.ios)) {
    throw new Error("--ios requires a simulator UDID");
  }
  build();
  const { loadPack } = await import("./runner/pack.mjs");
  const pack = loadPack(dir, { seal: false });
  if (values.list) {
    for (const c of pack.cases) console.log(c.id, c.group, c.title);
    return;
  }
  const { runEvaluation } = await import("./runner/run.mjs");
  await runEvaluation({
    pack, outputRoot: join(dir, "runs"), out: values.out, ios: values.ios, bothThemes: values["both-themes"],
  });
}

main(process.argv.slice(2)).catch(error => {
  console.error("[eval] " + error.message);
  process.exitCode = error.status || 1;
});
