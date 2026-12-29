#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

const steps = [
  { name: "1. Build & sync shared JS sandbox runtime", cmd: "npm", args: ["run", "build:runtime"] },
  { name: "2. Fail-Closed architecture & sync gate", cmd: "node", args: ["scripts/check-architecture.mjs"] },
  { name: "3. TypeScript strict typecheck", cmd: "npm", args: ["run", "typecheck"] },
  { name: "4. TypeScript unit & golden fixture tests", cmd: "npm", args: ["run", "test:ts"] },
  { name: "5. Gallery replay, agent fixtures and evaluation calibration", cmd: "npm", args: ["run", "test:eval"] },
  { name: "6. Generative task packs, evidence and scoring", cmd: "node", args: ["--test", "evals/test/*.test.mjs"] },
  { name: "7. Swift host unit, JSC sandbox & component tests", cmd: "swift", args: ["test"] },
];

for (const step of steps) {
  console.log(`\n=== ${step.name} ===`);
  const result = spawnSync(step.cmd, step.args, {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) {
    console.error(`\n[verify] FAILED at step: ${step.name} (exit ${result.status ?? 1})`);
    process.exit(result.status ?? 1);
  }
}

console.log("\n[verify] ALL GATES & CROSS-LANGUAGE TESTS PASSED");
