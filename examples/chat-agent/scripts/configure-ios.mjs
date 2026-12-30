import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config, workspaceRoot } from "@chat-agent/config";

const directory = join(workspaceRoot, ".build/config");
mkdirSync(directory, { recursive: true });
// Xcode treats // as a comment; the empty build-setting expansion preserves it.
const url = config.public.apiBaseUrl.replaceAll("//", "/$()/");
writeFileSync(join(directory, "ios.xcconfig"), `// Generated public settings; contains no credentials.\nIUI_CHAT_API_BASE_URL = ${url}\n`);
console.log("Generated public iOS configuration.");
