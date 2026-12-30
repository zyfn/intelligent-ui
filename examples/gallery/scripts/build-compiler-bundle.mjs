#!/usr/bin/env node
/**
 * Bundles `@intelligent-ui/compiler` + the standard Tier-2 host components into
 * `examples/gallery/Resources/compiler-bundle.js` (pure ES2020 IIFE with ZERO
 * Node built-in dependencies for native Apple JavaScriptCore).
 *
 * Exposes:
 *   globalThis.__IUI_GALLERY_COMPILER__.compile(mdx, options)
 *   -> JSON string:
 *      { ok: true, payload, wasAutoClosed }
 *    | { ok: false, error: { code, message, line?, column? } }
 */
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import * as esbuild from "esbuild";

const __dirname = dirname(fileURLToPath(import.meta.url));
const GALLERY_ROOT = resolve(__dirname, "..");
const OUTPUT_PATH = resolve(GALLERY_ROOT, "Resources/compiler-bundle.js");

const COMPILER_ENTRY_SOURCE = `
import { compileMdx, CompilerError } from "../../../packages/compiler/dist-ts/index.js";
import { STANDARD_COMPONENTS } from "./gallery-components.mjs";

function parseOptions(raw) {
  if (!raw) return {};
  if (typeof raw === "string") {
    try { return JSON.parse(raw); } catch { return {}; }
  }
  return typeof raw === "object" ? raw : {};
}

function compile(mdx, rawOptions) {
  const opts = parseOptions(rawOptions);
  const streaming = Boolean(opts.streaming);
  const programId = typeof opts.programId === "string" && opts.programId.length > 0
    ? opts.programId
    : "gallery-live";
  const generation = typeof opts.generation === "number" && Number.isFinite(opts.generation)
    ? Math.max(1, Math.floor(opts.generation))
    : 1;

  const componentResults = opts.componentResults && typeof opts.componentResults === "object" && !Array.isArray(opts.componentResults)
    ? opts.componentResults
    : undefined;

  try {
    const result = compileMdx(String(mdx ?? ""), {
      programId,
      generation,
      fallbackMarkdown: String(mdx ?? ""),
      ...(componentResults ? { componentResults } : {}),
      components: STANDARD_COMPONENTS,
      streaming,
      validateInitialRender: !streaming,
      autoGenerateFallbackMarkdown: !streaming,
    });
    return JSON.stringify({
      ok: true,
      payload: result.payload,
      wasAutoClosed: result.wasAutoClosed,
    });
  } catch (err) {
    if (err instanceof CompilerError) {
      return JSON.stringify({
        ok: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.line !== undefined ? { line: err.line } : {}),
          ...(err.column !== undefined ? { column: err.column } : {}),
        },
      });
    }
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : String(err);
    return JSON.stringify({
      ok: false,
      error: {
        code: "COMPILE_ERROR",
        message: msg,
      },
    });
  }
}

Object.defineProperty(globalThis, "__IUI_GALLERY_COMPILER__", {
  value: Object.freeze({ compile }),
  writable: false,
  enumerable: false,
  configurable: false,
});
`;

async function main() {
  mkdirSync(dirname(OUTPUT_PATH), { recursive: true });

  const inlineSharedComponentsPlugin = {
    name: "inline-shared-jsx-components",
    setup(build) {
      build.onLoad({ filter: /examples\/shared\/components\/sources\.mjs$/ }, (args) => {
        const compDir = dirname(args.path);
        const names = ["PriceDisplay", "ProductCard", "TransportCard", "WeatherCard", "Timeline", "FollowUp", "Image", "Map"];
        const map = {};
        for (const n of names) {
          map[n] = readFileSync(resolve(compDir, `${n}.jsx`), "utf8").trim();
        }
        return {
          contents: `export const COMPONENT_SOURCES = Object.freeze(${JSON.stringify(map)});`,
          loader: "js",
        };
      });
    },
  };

  await esbuild.build({
    stdin: {
      contents: COMPILER_ENTRY_SOURCE,
      resolveDir: __dirname,
      loader: "js",
    },
    plugins: [inlineSharedComponentsPlugin],
    bundle: true,
    format: "iife",
    target: "es2020",
    platform: "neutral",
    mainFields: ["module", "main"],
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    minify: true,
    legalComments: "none",
    outfile: OUTPUT_PATH,
  });

  // Smoke-test inside a completely bare vm.Context (NO require, NO process, NO Buffer, NO TextEncoder, NO crypto)
  const bundleCode = readFileSync(OUTPUT_PATH, "utf8");
  const bareSandbox = {};
  vm.createContext(bareSandbox);
  vm.runInContext(bundleCode, bareSandbox, { filename: "compiler-bundle.js" });

  const api = bareSandbox.__IUI_GALLERY_COMPILER__;
  if (!api || typeof api.compile !== "function") {
    throw new Error("compiler-bundle.js did not expose globalThis.__IUI_GALLERY_COMPILER__.compile");
  }

  // 1. Stateless card compile test
  const staticRes = JSON.parse(
    api.compile('<Card variant="default"><Title level={2}>Hello Workbench</Title><Text>Zero Node deps</Text></Card>', {
      programId: "smoke-static",
    })
  );
  if (!staticRes.ok || typeof staticRes.payload?.code !== "string" || staticRes.payload.code.length === 0) {
    throw new Error(`Smoke stateless compile failed: ${JSON.stringify(staticRes)}`);
  }

  // 2. Interactive React useState test
  const interactiveRes = JSON.parse(
    api.compile('const [n, setN] = useState(1);\n<Button label={"Count " + n} onClick={() => setN(v => v + 1)} />', {
      programId: "smoke-interactive",
    })
  );
  if (!interactiveRes.ok || typeof interactiveRes.payload?.code !== "string" || interactiveRes.payload.code.length === 0) {
    throw new Error(`Smoke interactive compile failed: ${JSON.stringify(interactiveRes)}`);
  }

  // 3. Streaming progressive closure test
  const streamRes = JSON.parse(
    api.compile('<Card variant="default"><Title level={3}>Streaming Preview', {
      programId: "smoke-stream",
      streaming: true,
    })
  );
  if (!streamRes.ok || !streamRes.wasAutoClosed) {
    throw new Error(`Smoke streaming compile failed: ${JSON.stringify(streamRes)}`);
  }

  // 4. Standard Tier-2 host component compilation smoke tests (ID-only ProductCard via componentResults, Timeline, FollowUp)
  const compSmokeRes = JSON.parse(
    api.compile(
      '<Col><ProductCard id="lamp" /><Timeline title="Build" items={[{ step: "1", title: "Ready" }]} /><FollowUp value="Next step" /></Col>',
      {
        programId: "smoke-standard-components",
        componentResults: {
          lamp: {
            status: "resolved",
            state: {
              title: "Studio Lamp",
              price: { amount: 189, currency: "$" },
              tags: ["Dimmable"],
            },
          },
        },
      }
    )
  );
  if (!compSmokeRes.ok || typeof compSmokeRes.payload?.code !== "string" || compSmokeRes.payload.code.length === 0) {
    throw new Error(`Smoke standard components compile failed: ${JSON.stringify(compSmokeRes)}`);
  }

  // 5. Pinpoint (line, column) AST error test
  const errRes = JSON.parse(
    api.compile('<Card>\n  <UnknownComponent foo="bar" />\n</Card>', { programId: "smoke-err" })
  );
  if (errRes.ok || errRes.error?.code !== "UNKNOWN_PRIMITIVE" || errRes.error?.line !== 2) {
    throw new Error(`Smoke pinpoint error check failed: ${JSON.stringify(errRes)}`);
  }

  const sizeKb = (statSync(OUTPUT_PATH).size / 1024).toFixed(1);
  console.log(
    `[gallery:compiler-bundle] Built ${sizeKb} KB pure-ES2020 JSC bundle (bare vm smoke + 5 host components + streaming + pinpoint error PASSED) -> ${OUTPUT_PATH}`
  );
}

main().catch((err) => {
  console.error("[gallery:compiler-bundle] FAILED:", err);
  process.exit(1);
});
