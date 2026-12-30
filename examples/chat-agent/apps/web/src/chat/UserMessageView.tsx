import { useState } from "react";
import type { UserMessage } from "@openuidev/react-headless";
import { MessageActions } from "./MessageActions";

const timestamp = new Intl.DateTimeFormat("zh-CN", {
  weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function UserMessageView({ message }: { message: UserMessage }) {
  const raw = typeof message.content === "string" ? message.content : "";
  const [sent] = useState(() => new Date());
  const date = "createdAt" in message && typeof message.createdAt === "string" ? new Date(message.createdAt) : sent;
  return <div className="lab-user-message">
    {Number.isFinite(date.getTime()) && <time className="chat-time" dateTime={date.toISOString()}>{timestamp.format(date)}</time>}
    <div className="chat-bubble outgoing">{raw}</div>
    <MessageActions content={raw} />
  </div>;
}
