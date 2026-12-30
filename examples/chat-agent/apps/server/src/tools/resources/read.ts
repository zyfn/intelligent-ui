import { createReadTool } from "@earendil-works/pi-coding-agent";
import { access, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";

export function createResourceReadTool(workspaceRoot: string, skillsDirectory: string, contractDirectory: string) {
  // Use Pi's standard read tool for progressive skill loading. The assistant only
  // needs its skill resources and the SDK contract, not arbitrary host files.
  async function resourcePath(path: string): Promise<string> {
    const [resolved, root, contract] = await Promise.all([
      realpath(path), realpath(skillsDirectory), realpath(join(contractDirectory, "prompt.txt")),
    ]);
    const within = relative(root, resolved);
    if (resolved !== contract && (within === ".." || within.startsWith("../") || isAbsolute(within))) {
      throw new Error("read 只允许读取本项目的 Skill 资源及 Intelligent UI 组件规范。");
    }
    return resolved;
  }

  return createReadTool(workspaceRoot, {
    operations: {
      access: async path => access(await resourcePath(path)),
      readFile: async path => readFile(await resourcePath(path)),
    },
  });
}
