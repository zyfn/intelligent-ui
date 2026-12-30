import { createHash } from "node:crypto";
import { SYSTEM_PROMPT } from "./prompt.mjs";

export const openuiComponentPrompt = SYSTEM_PROMPT;
export const openuiContractRevision = createHash("sha256").update(SYSTEM_PROMPT).digest("hex");
