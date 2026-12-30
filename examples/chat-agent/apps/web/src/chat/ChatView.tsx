import { useMemo } from "react";
import { AgentInterface, createTheme, fetchLLM, agUIAdapter } from "@openuidev/react-ui";
import { publishFrame } from "./program-stream";
import { AssistantMessageView } from "./AssistantMessageView";
import { UserMessageView } from "./UserMessageView";
import { ModelSelector } from "./ModelSelector";
import { SessionSync } from "./SessionSync";
import { chatStorage } from "./chat-storage";

// Application brand tokens, applied through the official SDK theme API.
const theme = {
  mode: "light" as const,
  lightTheme: createTheme({
    textBrand: "#242424",
    textNeutralLink: "#242424",
    interactiveAccentDefault: "#242424",
    interactiveAccentHover: "#383838",
    interactiveAccentPressed: "#141414",
    interactiveAccentDisabled: "rgba(36, 36, 36, 0.35)",
    borderAccent: "rgba(36, 36, 36, 0.10)",
    borderAccentEmphasis: "rgba(36, 36, 36, 0.35)",
    textBodyLg: '400 20px/1.5 "Inter", sans-serif',
    textBodyLgHeavy: '600 20px/1.5 "Inter", sans-serif',
    textHeadingXs: '600 18px/1.25 "Inter", sans-serif',
    textHeadingSm: '600 20px/1.25 "Inter", sans-serif',
  }),
};

export function ChatView() {
  const llm = useMemo(() => fetchLLM({
    url: "/api/chat",
    streamAdapter: {
      async *parse(response: Response) {
        let threadId = "";
        for await (const event of agUIAdapter().parse(response)) {
          if (event.type === "RUN_STARTED") {
            threadId = event.threadId;
            publishFrame(threadId, undefined);
          }
          if (event.type === "RUN_ERROR") {
            publishFrame(threadId, undefined);
          }
          if (event.type === "CUSTOM" && event.name === "ui_program") {
            publishFrame(threadId, event.value.uiProgram);
          } else yield event;
        }
      }
    },
    fetch: (input, init) => {
      const width = document.querySelector(".openui-agent-thread-message-assistant__content")?.getBoundingClientRect().width
        || Math.min(720, document.documentElement.clientWidth - 48);
      const body = JSON.parse(String(init?.body ?? "{}"));
      const latest = body.messages.at(-1);
      return fetch(input, { ...init, body: JSON.stringify({ threadId: body.threadId, messages: [latest], context: latest.context,
        presentation: { contentWidth: width, bodyFontSize: 16, secondaryFontSize: 14 } }) });
    },
  }), []);

  return <div className="app">
    <AgentInterface
      llm={llm}
      storage={chatStorage}
      components={{ AssistantMessage: AssistantMessageView, UserMessage: UserMessageView }}
      agentName="个人助理"
      theme={theme}
      starterVariant="short"
      starters={[
        { displayText: "行程规划", prompt: "帮我安排一个轻松的周末计划，用清晰的日程展示。" },
        { displayText: "数据分析", prompt: "我有一组示例数据：一月 12、二月 18、三月 15、四月 24。帮我展示趋势并总结。" },
        { displayText: "生活建议", prompt: "我想建立一套简单的晨间习惯，帮我制定一个可执行的计划。" },
        { displayText: "预算调整", prompt: "帮我用滑块调整周末出游预算，并根据选定预算继续规划。" },
      ]}
    >
      <AgentInterface.SidebarFooter><ModelSelector /></AgentInterface.SidebarFooter>
      <SessionSync />
    </AgentInterface>
  </div>;
}
