// Shared with the offline Playground. Keep this function self-contained:
// the Playground embeds it verbatim and does not ship a client compiler.
export function visibleAssistantText(source, complete = false) {
  const lines = String(source || "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const statements = ["export const ", "const ", "let ", "var ", "function "];
  const out = [];
  let fence;
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index],
      line = raw.trim();
    if (fence) {
      out.push(raw);
      if (line.startsWith(fence)) fence = null;
      continue;
    }
    const code = /^(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (code) {
      const kind = code[2].trim().toLowerCase();
      if (
        (!complete && ["mdx", "jsx", "tsx"].includes(kind)) ||
        (!complete && index === lines.length - 1 && ["mdx", "jsx", "tsx"].some((s) => s.startsWith(kind)))
      )
        break;
      fence = code[1];
      out.push(raw);
      continue;
    }
    if (!line) {
      out.push("");
      continue;
    }
    if (/^(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*=|^function\s+[\w$]+\s*\(/.test(line)) break;
    if (!complete && !/^(?:const|let|var|function)\s+[\p{L}_$][\p{L}\p{N}_$]*\s+\p{L}/u.test(line) && statements.some((p) => line.startsWith(p) || p.startsWith(line))) break;
    if (line.startsWith("|") && (!complete || /^\s*\|[\s:|-]*-/.test(lines[index + 1] ?? ""))) break;
    // Inline samples, comparisons and amounts remain text. No partial
    // component prop, expression, or formula enters the message preview.
    let cut = -1;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === "\x60") {
        let ticks = 1;
        while (raw[i + ticks] === "\x60") ticks++;
        const end = raw.indexOf("\x60".repeat(ticks), i + ticks);
        if (end < 0) {
          cut = i;
          break;
        }
        i = end + ticks - 1;
        continue;
      }
      if (ch === "\\") {
        const next = raw[i + 1];
        if (next === "[" || next === "(") {
          const end = raw.indexOf(next === "[" ? "\\]" : "\\)", i + 2);
          if (end < 0 || !complete) {
            cut = i;
            break;
          }
          i = end + 1;
        } else if (next) i++;
        else if (!complete) cut = i;
        continue;
      }
      if (
        ch === "<" &&
        (/^<\/?(?:[A-Z]|message[_-]break|[a-z][\w-]*[\s/>]|$)/.test(raw.slice(i)) ||
          (!complete && /^<\/?[a-z][\w-]*$/.test(raw.slice(i))))
      ) {
        cut = i;
        break;
      }
      if (ch === "{" && (!complete || /^(?:\{|\s*[\w$]+[.\[]|$)/.test(raw.slice(i + 1)))) {
        cut = i;
        break;
      }
      if (ch !== "$") continue;
      const rest = raw.slice(i + 1);
      if ((!rest && !complete) || rest.startsWith("$")) {
        cut = i;
        break;
      }
      const end = raw.indexOf("$", i + 1);
      if (end > i && !/\s$/.test(raw.slice(i + 1, end)) && !/^\d[\d,.]*\s/.test(rest)) {
        i = end;
        continue;
      }
      if (/^(?:\\[a-zA-Z]|[a-zA-Z][\w]*(?:[\\^_=]|$))/.test(rest)) {
        cut = i;
        break;
      }
    }
    if (cut >= 0) {
      out.push(raw.slice(0, cut));
      break;
    }
    out.push(raw);
  }
  let visible = out.join("\n").trim();
  if (!complete && !fence) {
    visible = visible.replace(/(!?)\[([^\]\n]*)\]\([^)\n]*$/, (_m, image, label) => (image ? "" : label));
    visible = visible.replace(/(?:^|\n)\s*(?:#+|[*+\-]|\d+[.)])\s*$/, "");
    if ((visible.match(/\*\*/g) ?? []).length % 2) {
      const mark = visible.lastIndexOf("**");
      visible = visible.slice(0, mark) + visible.slice(mark + 2).replace(/\*$/, "");
    }
    if (visible.endsWith("*") && (visible.match(/\*/g) ?? []).length % 2) visible = visible.slice(0, -1);
  }
  return visible.trim();
}

// A transmitted delta omits previously sent definitions and entity data.
// An interrupted turn must be independently mountable after process restart.
export class StreamSnapshot {
  #frame = null;
  append(payload) {
    const prior = this.#frame;
    const merged = { ...payload };
    if (prior?.definitions) merged.definitions = { ...prior.definitions, ...payload.definitions };
    if (!payload.componentResults && prior?.componentResults) merged.componentResults = prior.componentResults;
    this.#frame = merged;
  }
  reset() {
    this.#frame = null;
  }
  get current() {
    return this.#frame;
  }
}
