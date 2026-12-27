/**
 * Normalizes clean structural MDX/JSX variants before Stage-1/2 scanning while masking
 * fenced code blocks and inline backtick code spans:
 * 1. Bracket transpose repair (`items={["a"] />}` -> `items={["a"]} />`)
 * 2. HTML-style `<table>` / `<Table>` with `<tr>`/`<th>`/`<td>` children -> `<Table columns={[...]} rows={[...]} dividers={true} />`
 */

function maskCodeRegions(src: string): { readonly masked: string; readonly restore: (s: string) => string } {
  const saved: string[] = [];
  const stash = (raw: string): string => {
    const id = saved.length;
    saved.push(raw);
    return `\ue002CODE${id}\ue003`;
  };

  let out = "";
  let i = 0;
  const len = src.length;
  while (i < len) {
    const atLineStart = i === 0 || src[i - 1] === "\n";
    if (atLineStart) {
      const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(src.slice(i));
      if (fenceMatch) {
        const marker = fenceMatch[1]!;
        const ch = marker[0]!;
        const mLen = marker.length;
        const bodyStart = i + fenceMatch[0].length;
        const closeRe = new RegExp(`^[ \\t]{0,3}${ch}{${mLen},}[ \\t]*(?:\\n|$)`, "m");
        const closeMatch = closeRe.exec(src.slice(bodyStart));
        const end = closeMatch ? bodyStart + closeMatch.index + closeMatch[0].length : len;
        out += stash(src.slice(i, end));
        i = end;
        continue;
      }
    }
    if (src[i] === "`") {
      const ticks = /^`+/.exec(src.slice(i))![0];
      const close = src.indexOf(ticks, i + ticks.length);
      if (close !== -1) {
        out += stash(src.slice(i, close + ticks.length));
        i = close + ticks.length;
        continue;
      }
    }
    out += src[i]!;
    i += 1;
  }

  return {
    masked: out,
    restore: (s: string) => s.replace(/\ue002CODE(\d+)\ue003/g, (_, idx: string) => saved[Number(idx)] ?? ""),
  };
}

export function normalizeStructuralJsxShorthands(input: string): string {
  const { masked, restore } = maskCodeRegions(input);
  // 1. Repair accidental `items={["a", "b" ] />}` bracket transpose into `items={["a", "b"]} />`
  let out = masked.replace(/(\]\s*)\/>\s*\}/g, "$1} />");

  // 2. Convert HTML `<table>` / `<Table>` with `<tr>` rows into canonical `columns` + `rows` props
  out = out.replace(
    /<(?:table|Table)\b(?![^>]*\bcolumns\s*=)[^>]*>([\s\S]*?)<\/(?:table|Table)>/g,
    (full, body: string) => {
      if (!/<tr\b/i.test(body)) return full;
      const trMatches = Array.from(body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi));
      if (trMatches.length === 0) return full;
      const stripCellHtml = (html: string): string =>
        html
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, "**$1**")
          .replace(/<\/?[A-Za-z][^>]*>/g, "")
          .replace(/&nbsp;/gi, " ")
          .replace(/[ \t]+/g, " ")
          .trim();
      const parsedRows = trMatches
        .map((m) => {
          const rowHtml = m[1] ?? "";
          const ths = Array.from(rowHtml.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)).map((c) => stripCellHtml(c[1] ?? ""));
          if (ths.length > 0) return { isHeader: true, cells: ths };
          const tds = Array.from(rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)).map((c) => stripCellHtml(c[1] ?? ""));
          return { isHeader: false, cells: tds };
        })
        .filter((r) => r.cells.length > 0);
      if (parsedRows.length === 0) return full;
      const headerRow = parsedRows[0]!.isHeader
        ? parsedRows[0]!.cells
        : parsedRows[0]!.cells.map((_, idx) => `Col ${idx + 1}`);
      const dataRows = parsedRows[0]!.isHeader ? parsedRows.slice(1) : parsedRows;
      const colsCode = headerRow
        .map((label, idx) => `{ key: ${JSON.stringify(`c${idx}`)}, label: ${JSON.stringify(label)}, align: "start" }`)
        .join(", ");
      const rowsCode = dataRows
        .map((r) => {
          const entries = headerRow.map((_, idx) => `${JSON.stringify(`c${idx}`)}: ${JSON.stringify(r.cells[idx] ?? "")}`);
          return `{ ${entries.join(", ")} }`;
        })
        .join(", ");
      return `<Table columns={[${colsCode}]} rows={[${rowsCode}]} dividers={true} />`;
    }
  );

  return restore(out);
}
