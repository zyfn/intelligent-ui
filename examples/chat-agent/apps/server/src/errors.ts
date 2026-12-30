import { config } from "@chat-agent/config";

export class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function safeErrorMessage(error: unknown): string {
  let text = error instanceof Error ? error.message : String(error);
  for (const secret of config.secretValues) text = text.split(secret).join("[redacted]");
  return text.slice(0, 700);
}
