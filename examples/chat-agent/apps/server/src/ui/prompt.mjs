import { generateSystemPromptSchema } from "@intelligent-ui/compiler";
import { AGENT_COMPONENTS } from "./components.mjs";

export const SYSTEM_PROMPT = generateSystemPromptSchema({ components: AGENT_COMPONENTS, examples: false });

const MAX_CONTEXT_BYTES = 8192;
const MAX_CONTEXT_DEPTH = 6;

function cloneBoundedJson(val, depth = 0) {
  if (depth > MAX_CONTEXT_DEPTH) return undefined;
  if (val === null || typeof val === "boolean" || typeof val === "string") return val;
  if (typeof val === "number") return Number.isFinite(val) ? val : undefined;
  if (Array.isArray(val)) {
    const out = [];
    for (let i = 0; i < val.length && i < 64; i++) {
      const next = cloneBoundedJson(val[i], depth + 1);
      if (next !== undefined) out.push(next);
    }
    return out;
  }
  if (typeof val === "object") {
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(val)) {
      if (count >= 64) break;
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      const next = cloneBoundedJson(v, depth + 1);
      if (next !== undefined) {
        out[k] = next;
        count++;
      }
    }
    return out;
  }
  return undefined;
}

/**
 * Validates and bounds an optional client interactive-state / action context object
 * passed on `POST /api/sessions/:id/messages` or `POST /api/chat`.
 */
export function sanitizeClientContext(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const cleaned = cloneBoundedJson(raw, 0);
  if (!cleaned || typeof cleaned !== "object" || Object.keys(cleaned).length === 0) return null;
  const serialized = JSON.stringify(cleaned);
  if (Buffer.byteLength(serialized, "utf8") > MAX_CONTEXT_BYTES) {
    return { ok: false, error: `context exceeds maximum ${MAX_CONTEXT_BYTES} bytes` };
  }
  return { ok: true, value: cleaned };
}

export function formatClientContext(content, context) {
  if (!context || typeof context !== "object" || Object.keys(context).length === 0) return content;
  return `${content}\n\n[User's current interactive UI state]: ${JSON.stringify(context)}`;
}
