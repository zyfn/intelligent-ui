import { createHash } from "node:crypto";
import { SYSTEM_PROMPT } from "./prompt.mjs";

export const uiComponentPrompt = SYSTEM_PROMPT;
export const uiContractRevision = createHash("sha256").update(SYSTEM_PROMPT).digest("hex");
