import type { IncomingMessage, ServerResponse } from "node:http";
import { RequestError, safeErrorMessage } from "../errors";

export function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(value));
}

export async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > 100_000) throw new RequestError(413, "请求内容过长。");
    chunks.push(bytes);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new RequestError(400, "请求体不是有效的 JSON。");
  }
}

export function sendRequestError(response: ServerResponse, error: unknown): void {
  if (!response.headersSent) sendJson(response, error instanceof RequestError ? error.status : 500, { error: safeErrorMessage(error) });
  else response.end();
}
