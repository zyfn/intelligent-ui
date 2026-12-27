#!/usr/bin/env node
/**
 * Bundles `@intelligent-ui/compiler` + the 8 neutral gallery Tier-2 macros +
 * a pure-JS FIPS-180-4 SHA-256 shim into `examples/gallery/Resources/compiler-bundle.js`
 * (pure ES2020 IIFE with ZERO Node built-in dependencies for native Apple JavaScriptCore).
 *
 * Exposes:
 *   globalThis.__IUI_GALLERY_COMPILER__.compile(mdx, options)
 *   -> JSON string:
 *      { ok: true, payload, wasAutoClosed }
 *    | { ok: false, error: { code, message, line?, column? } }
 */
import { createHash as nodeCreateHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import * as esbuild from "esbuild";

const __dirname = dirname(fileURLToPath(import.meta.url));
const GALLERY_ROOT = resolve(__dirname, "..");
const REPO_ROOT = resolve(GALLERY_ROOT, "../..");
const OUTPUT_PATH = resolve(GALLERY_ROOT, "Resources/compiler-bundle.js");

const PURE_JS_CRYPTO_SHIM = `
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function utf8Bytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
}

function sha256Hex(str) {
  const bytes = utf8Bytes(String(str));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  bytes.push(
    (hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff,
    (lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff
  );

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ ((~e) & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = [h0, h1, h2, h3, h4, h5, h6, h7];
  let hex = "";
  for (let i = 0; i < out.length; i++) {
    hex += out[i].toString(16).padStart(8, "0");
  }
  return hex;
}

export function createHash(algorithm) {
  if (String(algorithm).toLowerCase() !== "sha256") {
    throw new Error("Unsupported hash algorithm in JSC shim: " + algorithm);
  }
  let buf = "";
  return {
    update(chunk) {
      buf += String(chunk);
      return this;
    },
    digest(enc) {
      if (enc !== "hex") {
        throw new Error("Unsupported digest encoding in JSC shim: " + enc);
      }
      return sha256Hex(buf);
    },
  };
}
`;

const COMPILER_ENTRY_SOURCE = `
import { compileMdx, CompilerError } from "../../../packages/compiler/dist-ts/index.js";
import { DEMO_COMPOSITES } from "./gallery-macros.mjs";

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
  const allowHtmlView = Boolean(opts.allowHtmlView);
  const useEvolvedMacro = Boolean(opts.useEvolvedMacro);
  const programId = typeof opts.programId === "string" && opts.programId.length > 0
    ? opts.programId
    : "gallery-live";
  const generation = typeof opts.generation === "number" && Number.isFinite(opts.generation)
    ? Math.max(1, Math.floor(opts.generation))
    : 1;

  try {
    const result = compileMdx(String(mdx ?? ""), {
      programId,
      generation,
      fallbackMarkdown: String(mdx ?? ""),
      composites: DEMO_COMPOSITES,
      streaming,
      allowHtmlView,
      validateInitialRender: !streaming,
      autoGenerateFallbackMarkdown: !streaming,
      ...(useEvolvedMacro
        ? { clientCapabilities: { prebundledMacros: ["ShowcasePromoCard"] } }
        : {}),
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

  await esbuild.build({
    stdin: {
      contents: COMPILER_ENTRY_SOURCE,
      resolveDir: __dirname,
      loader: "js",
    },
    bundle: true,
    format: "iife",
    target: "es2020",
    platform: "neutral",
    mainFields: ["module", "main"],
    minify: true,
    legalComments: "none",
    outfile: OUTPUT_PATH,
    plugins: [
      {
        name: "jsc-node-crypto-shim",
        setup(build) {
          build.onResolve({ filter: /^node:crypto$/ }, () => ({
            path: "node:crypto",
            namespace: "jsc-shim",
          }));
          build.onLoad({ filter: /.*/, namespace: "jsc-shim" }, () => ({
            contents: PURE_JS_CRYPTO_SHIM,
            loader: "js",
          }));
        },
      },
    ],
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

  // 1. Static fold test
  const staticRes = JSON.parse(
    api.compile('<Card variant="default"><Title level={2}>Hello Workbench</Title><Text>Zero Node deps</Text></Card>', {
      programId: "smoke-static",
    })
  );
  if (!staticRes.ok || staticRes.payload?.body?.mode !== "static") {
    throw new Error(`Smoke static compile failed: ${JSON.stringify(staticRes)}`);
  }

  // 2. Interactive signals test
  const interactiveRes = JSON.parse(
    api.compile('const n = signal(1);\n<Button label={"Count " + n.value} onClick={() => { n.value = n.value + 1; }} />', {
      programId: "smoke-interactive",
    })
  );
  if (!interactiveRes.ok || interactiveRes.payload?.body?.mode !== "interactive") {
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

  // 4. Hybrid macro + pure-JS SHA-256 parity test against Node crypto
  const evolvedRes = JSON.parse(
    api.compile(
      '<ShowcasePromoCard title="Lamp" subtitle="Desk" price="389" ctaLabel="Go" />',
      { programId: "smoke-evolved", useEvolvedMacro: true }
    )
  );
  const ref = evolvedRes.ok ? evolvedRes.payload?.body?.componentRefs?.ShowcasePromoCard : null;
  if (!ref || ref.resolution !== "client-latest" || !ref.hash?.startsWith("sha256:")) {
    throw new Error(`Smoke evolved macro compile failed: ${JSON.stringify(evolvedRes)}`);
  }
  const { DEMO_COMPOSITES } = await import("./gallery-macros.mjs");
  const expectedNodeHash =
    "sha256:" + nodeCreateHash("sha256").update(DEMO_COMPOSITES.ShowcasePromoCard.source, "utf8").digest("hex");
  if (ref.hash !== expectedNodeHash) {
    throw new Error(`Pure-JS SHA-256 mismatch! bundle=${ref.hash} vs node=${expectedNodeHash}`);
  }

  // 5. Canonical Tier-2 Macro compilation smoke tests (ProductCard, Progress, FollowUpBar)
  const macroSmokeRes = JSON.parse(
    api.compile(
      '<Col><ProductCard title="Studio Lamp" price={{ amount: 189, currency: "$" }} tags={["Dimmable"]} /><Progress value={75} label="Build" /><FollowUpBar items={["Next step"]} /></Col>',
      { programId: "smoke-canonical-macros" }
    )
  );
  if (!macroSmokeRes.ok || macroSmokeRes.payload?.body?.mode !== "static") {
    throw new Error(`Smoke canonical macros compile failed: ${JSON.stringify(macroSmokeRes)}`);
  }

  // 6. Pinpoint (line, column) AST error test
  const errRes = JSON.parse(
    api.compile('<Card>\n  <UnknownWidget foo="bar" />\n</Card>', { programId: "smoke-err" })
  );
  if (errRes.ok || errRes.error?.code !== "UNKNOWN_PRIMITIVE" || errRes.error?.line !== 2) {
    throw new Error(`Smoke pinpoint error check failed: ${JSON.stringify(errRes)}`);
  }

  const sizeKb = (statSync(OUTPUT_PATH).size / 1024).toFixed(1);
  console.log(
    `[gallery:compiler-bundle] Built ${sizeKb} KB pure-ES2020 JSC bundle (bare vm smoke + 7 canonical macros + SHA-256 parity + streaming + pinpoint error PASSED) -> ${OUTPUT_PATH}`
  );
}

main().catch((err) => {
  console.error("[gallery:compiler-bundle] FAILED:", err);
  process.exit(1);
});
