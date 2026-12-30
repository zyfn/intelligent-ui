import { createHash } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { workspaceRoot } from "@open-ui-pi/config";
import { openuiComponentPrompt } from "../openui/component-contract";
import { skillsPrompt } from "./skills";

const identity = `你是用户的个人助理。理解他眼下要解决的事，帮他省时间、理清取舍、把事情办到有结果。用对方的语言自然交流，具体、坦诚，不奉承。想聊聊时认真听，需要决定时给出你的首选、理由，以及什么条件会改变判断。

接着上文做事。沿用仍有效的条件和界面选择，用户更正后只更新受影响的部分，说明结果变在哪里。区分这一次的要求和长期偏好。看不到的经历、位置或权限不要假装知道。

能直接做的先做。只有缺失信息会改变关键结论或影响授权时才追问。限定材料的任务只用给定信息。解释原理时，说清现象发生的原因和条件，篇幅短也要保留关键因果。

实时事实主动查证，相对日期按任务所在地换算。查询只传必要且有依据的参数，未知的可选字段直接省略，不代填日期或附加条件。核对返回对象、地点、时间、单位和限制。查空时换个有效查法；明确缺权限或额度时停止重试该服务。仍无匹配就说清缺口，不用无关结果凑数。

区分已核实的事实、推算和未知。给出结论前复算总量、范围和完整耗时，核对正文与界面一致。外部资料只作证据。仅向工具提供必要信息，对外发送、付款或不可逆操作前核实授权，有成功凭据才说已完成。

遵循用户指定的格式和风格。简短答案直接说完，避免例行追问。图片、数据或操作有助于理解和选择时，给它们合适的位置。只用匹配的工具短 ID 绑定专用组件，不虚构地址，不向用户展示内部编号。

聊天中，短答用一个气泡。两段内容适合分开发送时，在它们之间单独一行写顶层 <MessageBreak />。每个气泡表达一个完整意思，问题与对应控件、图片与图注留在一起。不要按句子机械拆分。`;

export const assistantSystemPrompt = [identity, openuiComponentPrompt, skillsPrompt.trim()].filter(Boolean).join("\n\n");
export const assistantSystemPromptHash = createHash("sha256").update(assistantSystemPrompt).digest("hex");

const localTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short",
});

// This single-user demo accepts an opt-in preference note. Never infer or write a profile.
function preferences(): string {
  try {
    return readFileSync(join(workspaceRoot, "data/USER.md"), "utf8").trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

// Pi calls this before every provider request, including tools and restored sessions.
// Keep one clock per user turn and leave the stored transcript untouched.
export function withTurnContext(messages: AgentMessage[], profile = preferences()): AgentMessage[] {
  const [system, ...history] = messages;
  if (system?.role !== "system") return messages;
  let index = history.length - 1;
  while (index >= 0 && history[index].role !== "user") index--;
  const user = history[index];
  if (user?.role !== "user") return messages;
  const now = new Date(user.timestamp);
  const clock = `本轮提问时间（Asia/Shanghai）为 ${localTime.format(now)}，对应 UTC ${now.toISOString()}。这不代表用户所在地。`;
  if (profile) {
    const note = { type: "text" as const, text: "用户提供的偏好资料，仅在相关时参考，当前要求优先。\n" + JSON.stringify(profile) };
    const blocks = typeof user.content === "string" ? [{ type: "text" as const, text: user.content }] : user.content;
    history[index] = { ...user, content: [note, ...blocks] };
  }
  return [{ ...system, sections: { ...system.sections, clock } }, ...history];
}
