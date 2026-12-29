import { readFileSync } from "node:fs";

// Keep the report portable, including on a machine without Node or the repository.
export function dashboard(report, cases, images) {
  const template = readFileSync(new URL("viewer.html", import.meta.url), "utf8");
  const { results, ...meta } = report;
  const json = JSON.stringify({ meta, cases, images }).replaceAll("<", "\\u003c");
  return template.replace("/*EVIDENCE*/", () => json);
}
