import { publishFrame } from "./program-stream";
import { useEffect, useRef } from "react";
import { useThread, useThreadList, type Message } from "@openuidev/react-headless";
import { chatStorage } from "./chat-storage";

export function SessionSync() {
  const running = useThread((state) => state.isRunning);
  const messages = useThread((state) => state.messages);
  const setMessages = useThread((state) => state.setMessages);
  const selected = useThreadList((state) => state.selectedThreadId);
  const loadThreads = useThreadList((state) => state.loadThreads);
  const previous = useRef(false);
  const previousThread = useRef<string | null>(null);
  const revision = useRef(0);
  const current = useRef({ selected, running, messages });
  current.current = { selected, running, messages };
  useEffect(() => {
    if (previousThread.current && previousThread.current !== selected) {
      publishFrame(previousThread.current, undefined);
    }
    previousThread.current = selected;
  }, [selected]);
  useEffect(() => {
    const version = ++revision.current;
    const finished = previous.current && !running;
    previous.current = running;
    if (!finished || !selected) return;
    const finishedThread = selected;
    void chatStorage.thread.getMessages(finishedThread).then((messages) => {
      if (revision.current === version && current.current.selected === finishedThread && !current.current.running) {
        const existing = current.current.messages;
        const equal = (a: Message | undefined, b: Message) => a?.role === b.role && a.content === b.content;
        // Even text-only turns need the server's creation time after optimistic delivery.
        setMessages(messages.map((message, index) => equal(existing[index], message) ? { ...message, id: existing[index]!.id } : message));
        publishFrame(finishedThread, undefined);
        loadThreads();
      } else if (current.current.selected !== finishedThread) {
        publishFrame(finishedThread, undefined);
      }
    }).catch(() => {
      if (current.current.selected !== finishedThread) {
        publishFrame(finishedThread, undefined);
      }
      /* The SDK retains its connection error and visible messages. */
    });
  }, [running, selected, setMessages, loadThreads]);
  return null;
}
