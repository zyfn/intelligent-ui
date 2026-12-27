export interface StreamCloseResult {
  readonly closed: string;
  readonly wasAutoClosed: boolean;
  readonly unclosedTags: readonly string[];
}

/**
 * Safely closes truncated streaming MDX chunks at arbitrary token boundaries.
 * - Tracks Markdown fenced code blocks (` ``` ` / ` ~~~ `) so `<` or `{` inside streamed
 *   code blocks are never misclassified as unclosed JSX tags, and closes open code fences.
 * - Drops incomplete trailing JSX opening tags or unclosed `{...}` expressions inside JSX.
 * - Auto-closes any unclosed JSX tags on the stack in LIFO order.
 */
export function closeStreamingMdx(source: string): StreamCloseResult {
  const tagStack: string[] = [];
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  let braceDepth = 0;
  let inTag = false;
  let tagStartIdx = -1;
  let exprStartIdx = -1;
  let openFenceChar: string | null = null;
  let openFenceLen = 0;

  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    const atLineStart = i === 0 || source[i - 1] === "\n";

    // Track Markdown fenced code blocks at line start outside JSX tags/expressions
    if (atLineStart && !inTag && braceDepth === 0 && !inSingle && !inDouble && !inTemplate) {
      const restLine = source.slice(i);
      if (openFenceChar === null) {
        const openMatch = /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(restLine);
        if (openMatch) {
          openFenceChar = openMatch[1]![0]!;
          openFenceLen = openMatch[1]!.length;
          i += openMatch[0].length;
          continue;
        }
      } else {
        const closeRe = new RegExp(`^[ \\t]{0,3}${openFenceChar}{${openFenceLen},}[ \\t]*(?:\\n|$)`);
        const closeMatch = closeRe.exec(restLine);
        if (closeMatch) {
          openFenceChar = null;
          openFenceLen = 0;
          i += closeMatch[0].length;
          continue;
        }
      }
    }

    if (openFenceChar !== null) {
      const nextNl = source.indexOf("\n", i);
      i = nextNl === -1 ? source.length : nextNl + 1;
      continue;
    }

    if (inSingle || inDouble || inTemplate) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (inSingle && ch === "'") {
        inSingle = false;
      } else if (inDouble && ch === '"') {
        inDouble = false;
      } else if (inTemplate && ch === "`") {
        inTemplate = false;
      }
      i++;
      continue;
    }

    // Skip inline Markdown backtick spans outside JSX tags/expressions
    if (!inTag && braceDepth === 0 && ch === "`") {
      const ticks = /^`+/.exec(source.slice(i))![0];
      const close = source.indexOf(ticks, i + ticks.length);
      if (close !== -1) {
        i = close + ticks.length;
        continue;
      }
      i = source.length;
      break;
    }

    // Track string literals only inside JS expressions or JSX opening tags
    if (braceDepth > 0 || inTag) {
      if (ch === "'") {
        inSingle = true;
        i++;
        continue;
      }
      if (ch === '"') {
        inDouble = true;
        i++;
        continue;
      }
      if (ch === "`") {
        inTemplate = true;
        i++;
        continue;
      }
    }

    if (inTag) {
      if (ch === "{") {
        braceDepth++;
        i++;
        continue;
      }
      if (ch === "}" && braceDepth > 0) {
        braceDepth--;
        i++;
        continue;
      }
      if (ch === ">" && braceDepth === 0) {
        const rawTag = source.slice(tagStartIdx, i + 1);
        const selfClosing = /\/\s*>$/.test(rawTag);
        const closeMatch = rawTag.match(/^<\s*\/\s*([A-Za-z][A-Za-z0-9-]*)\s*>$/);
        const openMatch = rawTag.match(/^<\s*([A-Za-z][A-Za-z0-9-]*)/);
        if (closeMatch && closeMatch[1]) {
          const closingName = closeMatch[1];
          const idx = tagStack.lastIndexOf(closingName);
          if (idx !== -1) {
            tagStack.splice(idx);
          }
        } else if (!selfClosing && openMatch && openMatch[1]) {
          tagStack.push(openMatch[1]);
        }
        inTag = false;
        tagStartIdx = -1;
      }
      i++;
      continue;
    }

    if (ch === "{") {
      if (braceDepth === 0) exprStartIdx = i;
      braceDepth++;
      i++;
      continue;
    }
    if (braceDepth > 0 && ch === "}") {
      braceDepth--;
      if (braceDepth === 0) exprStartIdx = -1;
      i++;
      continue;
    }

    if (braceDepth === 0 && ch === "<") {
      const rest = source.slice(i);
      if (/^<\s*\/?\s*[A-Za-z]/.test(rest) || /^<\s*\/?\s*>/.test(rest) || /^<\s*\/?\s*$/.test(rest)) {
        inTag = true;
        tagStartIdx = i;
        i++;
        continue;
      }
    }

    i++;
  }

  let output = source;
  let wasAutoClosed = false;

  if (openFenceChar !== null) {
    output += `${output.endsWith("\n") ? "" : "\n"}${openFenceChar.repeat(openFenceLen)}`;
    wasAutoClosed = true;
  } else if (inTag && tagStartIdx !== -1) {
    // Trim dangling unclosed JSX opening tag (e.g. `<Badge color="su` or `<Card title="...`)
    output = output.slice(0, tagStartIdx);
    wasAutoClosed = true;
  } else if (braceDepth > 0 && exprStartIdx !== -1) {
    // Trim dangling unclosed JSX expression (e.g. `{items.map(`) whether nested or top-level
    output = output.slice(0, exprStartIdx);
    wasAutoClosed = true;
  }

  const unclosedTags = [...tagStack];
  if (unclosedTags.length > 0) {
    wasAutoClosed = true;
    for (let idx = unclosedTags.length - 1; idx >= 0; idx--) {
      output += `</${unclosedTags[idx]}>`;
    }
  }

  return {
    closed: output,
    wasAutoClosed,
    unclosedTags,
  };
}
