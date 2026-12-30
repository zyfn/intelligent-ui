import { GenUIUserMessage } from "@openuidev/react-ui";
import type { UserMessage } from "@openuidev/react-headless";

import { MessageActions } from "./MessageActions";

export function UserMessageView({ message }: { message: UserMessage }) {
  const raw = typeof message.content === "string" ? message.content : "";
  return <div className="lab-user-message">
    <GenUIUserMessage message={message} />
    <MessageActions content={raw} />
  </div>;
}
