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
  const revision = useRef(0);
  const current = useRef({ selected, running, messages });
  current.current = { selected, running, messages };
  useEffect(() => {
    const version = ++revision.current;
    const finished = previous.current && !running;
    previous.current = running;
    if (!finished || !selected) return;
    void chatStorage.thread.getMessages(selected).then((messages) => {
      if (revision.current === version && current.current.selected === selected && !current.current.running) {
        const existing = current.current.messages;
        const equal = (a: Message | undefined, b: Message) => a?.role === b.role && a.content === b.content;
        if (messages.some(m => "uiProgram" in m && m.uiProgram) || existing.length !== messages.length || messages.some((message, index) => !equal(existing[index], message))) {
          setMessages(messages.map((message, index) => equal(existing[index], message) ? { ...message, id: existing[index]!.id } : message));
        }
        publishFrame(selected, undefined);
        loadThreads();
      }
    }).catch(() => { /* The SDK retains its connection error and visible messages. */ });
  }, [running, selected, setMessages, loadThreads]);
  return null;
}
