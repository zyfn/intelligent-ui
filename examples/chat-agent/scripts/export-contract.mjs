import { writeFileSync } from "node:fs";
import { SYSTEM_PROMPT } from "../apps/server/src/ui/prompt.mjs";

writeFileSync(new URL("../contracts/intelligent-ui/prompt.txt", import.meta.url), SYSTEM_PROMPT + "\n");
