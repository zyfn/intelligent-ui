import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { createChatEventStream } from "../src/http/chat-event-stream";

for (const protocol of ["native-sse", "ag-ui"] as const) {
  test(`${protocol} stays active during silent generation and stops heartbeats on disconnect`, t => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const chunks: string[] = [];
    const response = Object.assign(new EventEmitter(), {
      headersSent: false, destroyed: false, writableEnded: false, writableFinished: false,
      writeHead() { this.headersSent = true; },
      write(value: string) { chunks.push(value); return true; },
      end() { this.writableEnded = true; },
    });
    const stream = createChatEventStream(response as unknown as ServerResponse, "session", protocol);
    stream.emit({ type: "delta", text: "开始" });
    t.mock.timers.tick(90_000);
    assert.equal(chunks.filter(chunk => chunk === ": keep-alive\n\n").length, 6);
    assert.equal(chunks.filter(chunk => chunk.startsWith("data: ")).length, 1);
    response.emit("close");
    assert.equal(stream.signal.aborted, true);
    const count = chunks.length;
    t.mock.timers.tick(30_000);
    assert.equal(chunks.length, count);
    stream.close();
  });
}

test("normal stream completion clears its heartbeat", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const chunks: string[] = [];
  const response = Object.assign(new EventEmitter(), {
    headersSent: true, destroyed: false, writableEnded: false,
    write(value: string) { chunks.push(value); return true; },
    end() { this.writableEnded = true; },
  });
  const stream = createChatEventStream(response as unknown as ServerResponse, "session", "native-sse");
  stream.emit({ type: "delta", text: "完成" });
  stream.close();
  t.mock.timers.tick(60_000);
  assert.equal(chunks.length, 1);
});
