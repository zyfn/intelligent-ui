import { writeFileSync } from "node:fs";
import { SYSTEM_PROMPT } from "../apps/server/src/openui/prompt.mjs";

writeFileSync(new URL("../contracts/openui/prompt.txt", import.meta.url), SYSTEM_PROMPT + "\n");
