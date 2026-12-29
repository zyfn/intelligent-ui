#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileMdx } from "@intelligent-ui/compiler";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

function writeJson(relPath, data) {
  writeFileSync(resolve(REPO_ROOT, relPath), `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

// Fixture 02: slider filter
{
  const mdx = readFileSync(resolve(REPO_ROOT, "spec/fixtures/02-slider-filter/input.mdx"), "utf8");
  const scenario = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures/02-slider-filter/scenario.json"), "utf8"));
  const { payload } = compileMdx(mdx, {
    programId: scenario.programId,
    generation: scenario.generation,
    fallbackMarkdown: scenario.fallbackMarkdown,
  });
  writeJson("spec/fixtures/02-slider-filter/compiled.json", payload);
}

// Fixture 03: async hydration (trusted host component reads useComponentResult)
{
  const mdx = readFileSync(resolve(REPO_ROOT, "spec/fixtures/03-async-hydration/input.mdx"), "utf8");
  const scenario = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures/03-async-hydration/scenario.json"), "utf8"));
  const { payload } = compileMdx(mdx, {
    programId: scenario.programId,
    generation: scenario.generation,
    fallbackMarkdown: scenario.fallbackMarkdown,
    components: scenario.components,
    componentResults: scenario.phases[0].componentResults,
  });
  writeJson("spec/fixtures/03-async-hydration/compiled.json", payload);
}

// Fixture 04: streaming recovery chunks
{
  const scenario = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures/04-streaming-recovery/scenario.json"), "utf8"));
  const compiledChunks = scenario.chunks.map((chunk) =>
    compileMdx(chunk.mdx, {
      programId: scenario.programId,
      generation: chunk.generation,
      fallbackMarkdown: scenario.fallbackMarkdown,
      streaming: true,
    }).payload
  );
  writeJson("spec/fixtures/04-streaming-recovery/compiled.json", { chunks: compiledChunks });
}

// Fixture 05: infinite loop runtime test payload
{
  const cases = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures/05-security-rejection/cases.json"), "utf8"));
  const { payload } = compileMdx(cases.runtimeRejections.infiniteLoopMdx, {
    programId: "fixture-05-loop-abort",
    generation: 1,
    fallbackMarkdown: "Safe fallback after execution limit.",
  });
  writeJson("spec/fixtures/05-security-rejection/compiled.json", payload);
}

console.log("[sync-compiled-fixtures] Updated spec/fixtures/02..05/compiled.json");
