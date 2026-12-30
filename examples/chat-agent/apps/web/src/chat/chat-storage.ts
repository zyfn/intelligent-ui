import type { ChatSessionSummary } from "@open-ui-pi/chat-contract";
import type { ChatStorage, Message, Thread } from "@openuidev/react-headless";
import { chatApi } from "../api/chat-api";

function toThread(session: ChatSessionSummary): Thread {
  return { id: session.id, title: session.title, createdAt: session.updatedAt };
}

/** Adapter from the application's session API to the official chat UI storage interface. */
export const chatStorage: ChatStorage = {
  thread: {
    async listThreads() { return { threads: (await chatApi.listSessions()).map(toThread) }; },
    async createThread() { return toThread(await chatApi.createSession()); },
    async getMessages(id: string): Promise<Message[]> {
      return (await chatApi.getSession(id)).messages.map(({ id, role, content, uiProgram, createdAt }) => ({ id, role, content, uiProgram, createdAt }));
    },
    async updateThread(thread: Thread) { return toThread(await chatApi.renameSession(thread.id, thread.title)); },
    async deleteThread(id: string) { await chatApi.deleteSession(id); },
  },
};
