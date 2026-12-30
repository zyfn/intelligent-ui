#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

const MAX_SOURCE_LINES = 850;
// Built dynamically so this gate script never triggers its own purity scan.
const FORBIDDEN_RUNTIME_BRAND_TERMS = [
  ["chat", "gpt"].join(""),
  ["open", "ai"].join(""),
];
const LOCAL_MACHINE_PATH_RE = /(?:^|[\s"'`(=:])(?:\/Users\/|\/home\/)|C:\\Users\\/i;
const DISALLOWED_CITATION_SCHEME_RE = /(?<![a-z0-9-])(?!iui-citation:\/\/)[a-z0-9-]+-citation:\/\//i;
const LOCKFILE_RESOLVED_URL_RE = /"resolved"\s*:\s*"(https?:\/\/[^"]+)"/g;
const PUBLIC_NPM_REGISTRY_PREFIX = "https://registry.npmjs.org/";

const CJK_LITERAL_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;

const IGNORED_DIRS = new Set([
  "node_modules",
  ".build",
  "dist-ts",
  ".git",
  ".output",
  ".derived-macos",
  ".gradle",
  "DerivedData",
  ".swiftpm",
  "xcuserdata",
]);

function walkFiles(dir, extensions, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry) || entry.startsWith(".derived") || entry.endsWith(".xcodeproj")) {
      continue;
    }
    const full = join(dir, entry);
    // The independent demo owns private session records and Vite output.
    if (dir === join(REPO_ROOT, "examples/chat-agent") && ["data", "dist", ".data"].includes(entry)) continue;
    const st = statSync(full);
    if (st.isDirectory()) {
      walkFiles(full, extensions, out);
    } else if (!extensions || extensions.some((ext) => full.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

export function checkImportBoundaries(filesByLayer) {
  const violations = [];
  const rules = [
    {
      layer: "swiftCore",
      ruleId: "LAYER_SWIFT_CORE_PURE",
      forbidden: /^\s*import\s+(SwiftUI|JavaScriptCore|UIKit|AppKit|Charts|MapKit)\b/m,
      message: "IntelligentUICore must remain pure Swift (no SwiftUI/JavaScriptCore/UIKit/AppKit/Charts/MapKit)",
    },
    {
      layer: "swiftSandbox",
      ruleId: "LAYER_SWIFT_SANDBOX_NO_UI",
      forbidden: /^\s*import\s+(SwiftUI|UIKit|AppKit|IntelligentUIComponents)\b/m,
      message: "IntelligentUISandbox must not import UI frameworks or IntelligentUIComponents",
    },
    {
      layer: "swiftComponents",
      ruleId: "LAYER_SWIFT_COMPONENTS_NO_SANDBOX",
      forbidden: /^\s*import\s+(JavaScriptCore|IntelligentUISandbox)\b/m,
      message: "IntelligentUIComponents must not import JavaScriptCore or IntelligentUISandbox",
    },
    {
      layer: "webCore",
      ruleId: "LAYER_WEB_CORE_PURE",
      forbidden: /from\s+["'](react|react-dom)["']/,
      message: "packages/web/src/core must remain pure TypeScript (no React)",
    },
  ];

  for (const rule of rules) {
    const files = filesByLayer[rule.layer] ?? [];
    for (const file of files) {
      if (rule.forbidden.test(file.content)) {
        violations.push({
          ruleId: rule.ruleId,
          file: file.path,
          message: rule.message,
        });
      }
    }
  }
  return violations;
}

function isBrandReferenceDoc(filePath) {
  return filePath === "README.md" || filePath.startsWith("docs/") ||
    filePath.startsWith("examples/chat-agent/docs/") || filePath === "examples/chat-agent/README.md" ||
    // Provider identifiers and dependency names are literal protocol metadata.
    ["examples/chat-agent/config/models.json", "examples/chat-agent/tests/config.test.ts",
     "examples/chat-agent/package-lock.json"].includes(filePath);
}

export function checkProductPurity(files) {
  const violations = [];
  for (const file of files) {
    if (file.path === "package-lock.json" || file.path.endsWith("/package-lock.json")) {
      LOCKFILE_RESOLVED_URL_RE.lastIndex = 0;
      let match;
      while ((match = LOCKFILE_RESOLVED_URL_RE.exec(file.content)) !== null) {
        const resolvedUrl = match[1];
        if (!resolvedUrl.startsWith(PUBLIC_NPM_REGISTRY_PREFIX)) {
          violations.push({
            ruleId: "PACKAGE_LOCK_REGISTRY",
            file: file.path,
            message: `Non-public npm registry URL in ${file.path} ("${resolvedUrl}"); expected ${PUBLIC_NPM_REGISTRY_PREFIX}`,
          });
        }
      }
    }

    const localPathMatch = LOCAL_MACHINE_PATH_RE.exec(file.content);
    if (localPathMatch) {
      violations.push({
        ruleId: "NO_LOCAL_PATHS",
        file: file.path,
        message: `Absolute local machine path detected ("${localPathMatch[0].trim()}")`,
      });
    }

    const citationMatch = DISALLOWED_CITATION_SCHEME_RE.exec(file.content);
    if (citationMatch) {
      violations.push({
        ruleId: "CITATION_SCHEME_PURITY",
        file: file.path,
        message: `Non-standard citation URL scheme detected ("${citationMatch[0]}"); use "iui-citation://"`,
      });
    }

    if (!isBrandReferenceDoc(file.path)) {
      const lower = file.content.toLowerCase();
      for (const term of FORBIDDEN_RUNTIME_BRAND_TERMS) {
        if (lower.includes(term)) {
          violations.push({
            ruleId: "PRODUCT_PURITY",
            file: file.path,
            message: `Forbidden runtime brand term detected ("${term}")`,
          });
        }
      }
    }
  }
  return violations;
}

const CJK_EXEMPT_SWIFT_FILES = new Set([
  "swift/Sources/IntelligentUIComponents/IntelligentUIStrings.swift",
]);

export function checkNoHardcodedCjk(files) {
  const violations = [];
  for (const file of files) {
    if (CJK_EXEMPT_SWIFT_FILES.has(file.path)) continue;
    const lines = file.content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (CJK_LITERAL_RE.test(lines[i])) {
        violations.push({
          ruleId: "SWIFT_HARDCODED_CJK",
          file: `${file.path}:${i + 1}`,
          message: "Hardcoded CJK literal in product-agnostic Swift source; use IntelligentUIStrings or Unicode escapes",
        });
      }
    }
  }
  return violations;
}

export function checkPrimitiveSync(specTags, targetSets) {
  const violations = [];
  const expected = [...new Set(specTags)].sort();
  if (expected.length !== 32) {
    violations.push({
      ruleId: "PRIMITIVE_COUNT",
      file: "spec/schema/primitives.schema.json",
      message: `Expected exactly 32 primitives, found ${expected.length}`,
    });
  }
  for (const [label, tags] of Object.entries(targetSets)) {
    const actual = [...new Set(tags)].sort();
    const missing = expected.filter((t) => !actual.includes(t));
    const extra = actual.filter((t) => !expected.includes(t));
    if (missing.length > 0 || extra.length > 0) {
      violations.push({
        ruleId: "PRIMITIVE_SYNC",
        file: label,
        message: `Primitive drift in ${label}: missing=[${missing.join(",")}] extra=[${extra.join(",")}]`,
      });
    }
  }
  return violations;
}

export function checkPropAndEnumSync(label, expectedPropsByTag, expectedEnumsByKey, actualPropsByTag, actualEnumsByKey) {
  const violations = [];
  for (const [tag, expectedProps] of Object.entries(expectedPropsByTag)) {
    const actualRaw = actualPropsByTag[tag];
    if (!actualRaw) {
      violations.push({
        ruleId: "PROP_SYNC",
        file: label,
        message: `Missing prop map for primitive "${tag}" in ${label}`,
      });
      continue;
    }
    const exp = [...new Set(expectedProps.filter((p) => p !== "key"))].sort();
    const act = [...new Set(actualRaw.filter((p) => p !== "key"))].sort();
    const missing = exp.filter((p) => !act.includes(p));
    const extra = act.filter((p) => !exp.includes(p));
    if (missing.length > 0 || extra.length > 0) {
      violations.push({
        ruleId: "PROP_SYNC",
        file: label,
        message: `Prop drift on "${tag}" in ${label}: missing=[${missing.join(",")}] extra=[${extra.join(",")}]`,
      });
    }
  }
  for (const tag of Object.keys(actualPropsByTag)) {
    if (!Object.prototype.hasOwnProperty.call(expectedPropsByTag, tag)) {
      violations.push({
        ruleId: "PROP_SYNC",
        file: label,
        message: `Unexpected primitive "${tag}" in ${label} prop map`,
      });
    }
  }

  for (const [enumKey, expectedVals] of Object.entries(expectedEnumsByKey)) {
    const actualRaw = actualEnumsByKey[enumKey];
    if (!actualRaw) {
      violations.push({
        ruleId: "ENUM_SYNC",
        file: label,
        message: `Missing enum values for "${enumKey}" in ${label}`,
      });
      continue;
    }
    const exp = [...new Set(expectedVals.map(String))].sort();
    const act = [...new Set(actualRaw.map(String))].sort();
    const missing = exp.filter((v) => !act.includes(v));
    const extra = act.filter((v) => !exp.includes(v));
    if (missing.length > 0 || extra.length > 0) {
      violations.push({
        ruleId: "ENUM_SYNC",
        file: label,
        message: `Enum drift on "${enumKey}" in ${label}: missing=[${missing.join(",")}] extra=[${extra.join(",")}]`,
      });
    }
  }
  for (const enumKey of Object.keys(actualEnumsByKey)) {
    if (!Object.prototype.hasOwnProperty.call(expectedEnumsByKey, enumKey)) {
      violations.push({
        ruleId: "ENUM_SYNC",
        file: label,
        message: `Unexpected enum entry "${enumKey}" in ${label}`,
      });
    }
  }
  return violations;
}

export function checkHashEquality(labelA, hashA, labelB, hashB) {
  if (!hashA || !hashB || hashA !== hashB) {
    return [
      {
        ruleId: "RUNTIME_HASH_MISMATCH",
        file: labelB,
        message: `Runtime bundle hash mismatch between ${labelA} (${hashA ?? "missing"}) and ${labelB} (${hashB ?? "missing"})`,
      },
    ];
  }
  return [];
}

function extractTagsFromPattern(content, regex) {
  const tags = [];
  let match;
  while ((match = regex.exec(content)) !== null) {
    if (match[1]) tags.push(match[1]);
  }
  return tags;
}

function extractBalancedSection(source, openIndex, openChar, closeChar) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return source.slice(openIndex + 1, i);
    }
  }
  return null;
}

function parseQuotedOrNumericLiterals(listText) {
  const values = [];
  const re = /"([^"]+)"|(-?\d+(?:\.\d+)?)/g;
  let m;
  while ((m = re.exec(listText)) !== null) {
    values.push(m[1] !== undefined ? m[1] : m[2]);
  }
  return values;
}

function parseProtocolPrimitivesTs(content) {
  const startMatch = /export\s+const\s+PRIMITIVES\b[^=]*=\s*\[/.exec(content);
  if (!startMatch) return { propsByTag: {}, enumsByKey: {}, internalPropsByTag: {}, internalEnumsByKey: {} };
  const body = extractBalancedSection(content, startMatch.index + startMatch[0].length - 1, "[", "]");
  if (!body) return { propsByTag: {}, enumsByKey: {}, internalPropsByTag: {}, internalEnumsByKey: {} };

  const propsByTag = {};
  const enumsByKey = {};
  const internalPropsByTag = {};
  const internalEnumsByKey = {};
  let i = 0;
  while (i < body.length) {
    const braceIdx = body.indexOf("{", i);
    if (braceIdx === -1) break;
    const objText = extractBalancedSection(body, braceIdx, "{", "}");
    if (objText === null) break;
    i = braceIdx + objText.length + 2;

    const tagMatch = /\btag:\s*"([a-z-]+)"/.exec(objText);
    if (!tagMatch) continue;
    const tag = tagMatch[1];

    const allowedStart = /\ballowedProps:\s*\[/.exec(objText);
    if (allowedStart) {
      const arrText = extractBalancedSection(objText, allowedStart.index + allowedStart[0].length - 1, "[", "]");
      propsByTag[tag] = arrText ? parseQuotedOrNumericLiterals(arrText) : [];
    }

    const internalPropsStart = /\binternalProps:\s*\[/.exec(objText);
    if (internalPropsStart) {
      const arrText = extractBalancedSection(objText, internalPropsStart.index + internalPropsStart[0].length - 1, "[", "]");
      const vals = arrText ? parseQuotedOrNumericLiterals(arrText) : [];
      if (vals.length > 0) internalPropsByTag[tag] = vals;
    }

    const enumStart = /\benumProps:\s*\{/.exec(objText);
    if (enumStart) {
      const enumBody = extractBalancedSection(objText, enumStart.index + enumStart[0].length - 1, "{", "}");
      if (enumBody) {
        const entryRe = /([A-Za-z0-9_]+)\s*:\s*\[([^\]]*)\]/g;
        let em;
        while ((em = entryRe.exec(enumBody)) !== null) {
          enumsByKey[`${tag}.${em[1]}`] = parseQuotedOrNumericLiterals(em[2]);
        }
      }
    }

    const internalEnumStart = /\binternalEnumValues:\s*\{/.exec(objText);
    if (internalEnumStart) {
      const enumBody = extractBalancedSection(objText, internalEnumStart.index + internalEnumStart[0].length - 1, "{", "}");
      if (enumBody) {
        const entryRe = /([A-Za-z0-9_]+)\s*:\s*\[([^\]]*)\]/g;
        let em;
        while ((em = entryRe.exec(enumBody)) !== null) {
          internalEnumsByKey[`${tag}.${em[1]}`] = parseQuotedOrNumericLiterals(em[2]);
        }
      }
    }
  }
  return { propsByTag, enumsByKey, internalPropsByTag, internalEnumsByKey };
}

function parseSwiftStringListDict(content, propertyName) {
  const declRe = new RegExp(`\\b${propertyName}\\s*:[^=]*=\\s*\\[`);
  const match = declRe.exec(content);
  if (!match) return null;
  const body = extractBalancedSection(content, match.index + match[0].length - 1, "[", "]");
  if (body === null) return null;

  const out = {};
  const entryRe = /"([^"]+)"\s*:\s*\[([^\]]*)\]/g;
  let m;
  while ((m = entryRe.exec(body)) !== null) {
    out[m[1]] = parseQuotedOrNumericLiterals(m[2]);
  }
  return out;
}

function runSelfTest() {
  const failures = [];

  const cleanImports = checkImportBoundaries({
    swiftCore: [{ path: "Core.swift", content: "import Foundation\npublic struct Node {}" }],
    swiftSandbox: [{ path: "Sandbox.swift", content: "import Foundation\nimport JavaScriptCore\nimport IntelligentUICore" }],
    swiftComponents: [{ path: "View.swift", content: "import SwiftUI\nimport IntelligentUICore" }],
    webCore: [{ path: "core.ts", content: "export const ok = true;" }],
  });
  if (cleanImports.length !== 0) {
    failures.push(`Self-test positive import check failed: ${JSON.stringify(cleanImports)}`);
  }

  if (!checkImportBoundaries({ swiftCore: [{ path: "Bad.swift", content: "import SwiftUI\n" }] }).some((v) => v.ruleId === "LAYER_SWIFT_CORE_PURE")) {
    failures.push("Self-test failed to reject SwiftUI import inside IntelligentUICore");
  }
  if (!checkImportBoundaries({ swiftComponents: [{ path: "Bad.swift", content: "import JavaScriptCore\n" }] }).some((v) => v.ruleId === "LAYER_SWIFT_COMPONENTS_NO_SANDBOX")) {
    failures.push("Self-test failed to reject JavaScriptCore import inside IntelligentUIComponents");
  }
  if (!checkHashEquality("a.js", "aaa", "b.js", "bbb").some((v) => v.ruleId === "RUNTIME_HASH_MISMATCH")) {
    failures.push("Self-test failed to reject runtime SHA-256 mismatch");
  }

  const tags32 = Array.from({ length: 32 }, (_, i) => `tag-${i}`);
  if (!checkPrimitiveSync(tags32, { mock: tags32.slice(0, 31) }).some((v) => v.ruleId === "PRIMITIVE_SYNC")) {
    failures.push("Self-test failed to reject missing primitive tag");
  }
  if (!checkProductPurity([{ path: "docs/leak.md", content: "See /Users/dev/project/README.md" }]).some((v) => v.ruleId === "NO_LOCAL_PATHS")) {
    failures.push("Self-test failed to reject /Users/ local machine path");
  }
  if (!checkProductPurity([{ path: "Leak.ts", content: 'const dir = "/home/dev/app";' }]).some((v) => v.ruleId === "NO_LOCAL_PATHS")) {
    failures.push("Self-test failed to reject /home/ local machine path");
  }
  if (!checkProductPurity([{ path: "Leak.ts", content: 'const dir = "C:\\Users\\dev\\app";' }]).some((v) => v.ruleId === "NO_LOCAL_PATHS")) {
    failures.push("Self-test failed to reject Windows C:\\Users\\ local machine path");
  }
  if (checkProductPurity([{ path: "docs/guide.md", content: "Visit https://example.com/home/overview" }]).length !== 0) {
    failures.push("Self-test falsely flagged web URL containing /home/");
  }
  if (!checkProductPurity([{ path: "Leak.swift", content: 'let u = "acme-citation://1"' }]).some((v) => v.ruleId === "CITATION_SCHEME_PURITY")) {
    failures.push("Self-test failed to reject non-standard custom citation scheme");
  }
  if (checkProductPurity([{ path: "Ok.swift", content: 'let u = "iui-citation://1"' }]).length !== 0) {
    failures.push("Self-test falsely rejected standard iui-citation:// scheme");
  }
  if (!checkProductPurity([{ path: "package-lock.json", content: '"resolved": "https://registry.corp.example/esbuild/-/esbuild-0.28.2.tgz"' }]).some((v) => v.ruleId === "PACKAGE_LOCK_REGISTRY")) {
    failures.push("Self-test failed to reject non-public registry URL inside package-lock.json");
  }
  if (checkProductPurity([{ path: "package-lock.json", content: '"resolved": "https://registry.npmjs.org/esbuild/-/esbuild-0.28.2.tgz"' }]).length !== 0) {
    failures.push("Self-test falsely rejected public registry.npmjs.org URL inside package-lock.json");
  }
  if (!checkProductPurity([{ path: "examples/gallery/Leak.swift", content: `let b = "${FORBIDDEN_RUNTIME_BRAND_TERMS[0]}"` }]).some((v) => v.ruleId === "PRODUCT_PURITY")) {
    failures.push("Self-test failed to reject runtime brand term in examples/");
  }
  if (checkProductPurity([{ path: "docs/study.md", content: `Reference: ${FORBIDDEN_RUNTIME_BRAND_TERMS[1]}` }]).length !== 0) {
    failures.push("Self-test falsely rejected external research brand citation in docs/");
  }
  if (!checkNoHardcodedCjk([{ path: "View.swift", content: 'Text("\u5168\u90e8")' }]).some((v) => v.ruleId === "SWIFT_HARDCODED_CJK")) {
    failures.push("Self-test failed to reject hardcoded CJK literal in Swift source");
  }
  if (checkNoHardcodedCjk([{ path: "swift/Sources/IntelligentUIComponents/IntelligentUIStrings.swift", content: 'let all = "\u5168\u90e8"' }]).length !== 0) {
    failures.push("Self-test failed to exempt IntelligentUIStrings.swift localization SSOT");
  }
  if (checkNoHardcodedCjk([{ path: "View.swift", content: 'let pat = "\\u{3001}"' }]).length !== 0) {
    failures.push("Self-test falsely flagged Unicode escape sequence");
  }

  const propDrift = checkPropAndEnumSync(
    "mock",
    { button: ["variant", "label"] },
    { "button.variant": ["solid", "outline"] },
    { button: ["variant"] },
    { "button.variant": ["solid"] }
  );
  if (!propDrift.some((v) => v.ruleId === "PROP_SYNC") || !propDrift.some((v) => v.ruleId === "ENUM_SYNC")) {
    failures.push("Self-test failed to reject prop/enum drift");
  }

  if (failures.length > 0) {
    console.error("[check-architecture] SELF-TEST FAILED:");
    for (const f of failures) console.error("  -", f);
    process.exit(1);
  }
}

function main() {
  runSelfTest();

  const violations = [];

  // 1. Validate spec/schema/* files
  const requiredSchemas = [
    "primitives.schema.json",
    "patch-ops.schema.json",
    "payload.schema.json",
    "state-limits.json",
    "theme-tokens.schema.json",
    "actions.schema.json",
    "sandbox-rpc.schema.json",
  ];
  for (const name of requiredSchemas) {
    const p = join(REPO_ROOT, "spec/schema", name);
    if (!existsSync(p)) {
      violations.push({ ruleId: "MISSING_SCHEMA", file: `spec/schema/${name}`, message: `Missing required schema ${name}` });
    } else {
      try {
        JSON.parse(readFileSync(p, "utf8"));
      } catch (err) {
        violations.push({ ruleId: "INVALID_SCHEMA_JSON", file: `spec/schema/${name}`, message: String(err) });
      }
    }
  }

  const primitivesSchemaPath = join(REPO_ROOT, "spec/schema/primitives.schema.json");
  const stateLimitsPath = join(REPO_ROOT, "spec/schema/state-limits.json");
  const primitivesSpec = JSON.parse(readFileSync(primitivesSchemaPath, "utf8"));
  const stateLimits = JSON.parse(readFileSync(stateLimitsPath, "utf8"));

  const corePrimitives = primitivesSpec.primitives.filter((p) => p.tier === "core");
  const extendedPrimitives = primitivesSpec.primitives.filter((p) => p.tier === "extended");
  if (corePrimitives.length !== 28 || extendedPrimitives.length !== 4 || primitivesSpec.primitives.length !== 32) {
    violations.push({
      ruleId: "SPEC_PRIMITIVE_COUNTS",
      file: "spec/schema/primitives.schema.json",
      message: `Expected 28 core + 4 extended = 32 primitives, got ${corePrimitives.length} + ${extendedPrimitives.length}`,
    });
  }

  const forbiddenPropSet = new Set(primitivesSpec.forbiddenProps ?? []);
  const semanticSizeAllowed = new Set(primitivesSpec.semanticSizeEnumPrimitives ?? ["icon", "image"]);
  const expectedPropsByTag = {};
  const expectedEnumsByKey = {};
  const expectedInternalPropsByTag = {};
  const expectedInternalEnumsByKey = {};

  for (const p of primitivesSpec.primitives) {
    if (!p.copySemantics) {
      violations.push({
        ruleId: "SPEC_COPY_SEMANTICS",
        file: "spec/schema/primitives.schema.json",
        message: `Primitive "${p.tag}" is missing copySemantics`,
      });
    }
    const propEntries = Object.entries(p.props ?? {});
    expectedPropsByTag[p.tag] = propEntries.map(([k]) => k);
    if (Array.isArray(p.internalProps) && p.internalProps.length > 0) {
      expectedInternalPropsByTag[p.tag] = p.internalProps.map(String);
    }
    if (p.internalEnumValues && typeof p.internalEnumValues === "object") {
      for (const [propName, vals] of Object.entries(p.internalEnumValues)) {
        if (Array.isArray(vals) && vals.length > 0) {
          expectedInternalEnumsByKey[`${p.tag}.${propName}`] = vals.map(String);
        }
      }
    }
    for (const [propName, propDef] of propEntries) {
      if (propDef && propDef.type === "enum" && Array.isArray(propDef.values)) {
        expectedEnumsByKey[`${p.tag}.${propName}`] = propDef.values.map(String);
      }
      if (forbiddenPropSet.has(propName)) {
        const allowedSemanticSize =
          propName === "size" && semanticSizeAllowed.has(p.tag) && propDef?.type === "enum";
        const allowedInternalSpacingToken =
          (propName === "gap" || propName === "padding") &&
          (p.tag === "row" || p.tag === "col") &&
          propDef?.type === "enum" &&
          Array.isArray(p.internalProps) &&
          p.internalProps.includes(propName);
        if (!allowedSemanticSize && !allowedInternalSpacingToken) {
          violations.push({
            ruleId: "SPEC_FORBIDDEN_PROP",
            file: "spec/schema/primitives.schema.json",
            message: `Primitive "${p.tag}" exposes forbidden layout/style prop "${propName}"`,
          });
        }
      }
    }
  }

  if (stateLimits.statePersistence.maxBytes !== 8192 || stateLimits.statePersistence.maxDepth !== 8 || stateLimits.statePersistence.maxKeys !== 128) {
    violations.push({
      ruleId: "SPEC_STATE_LIMITS",
      file: "spec/schema/state-limits.json",
      message: "State limits must stay locked at 8192 bytes / depth 8 / 128 keys",
    });
  }
  if (stateLimits.realmHardening.blockedFunctionConstructors.length !== 4 || stateLimits.realmHardening.frozenBuiltins.length !== 33) {
    violations.push({
      ruleId: "SPEC_REALM_HARDENING",
      file: "spec/schema/state-limits.json",
      message: `Expected 4 blocked function constructors and 33 frozen builtins, got ${stateLimits.realmHardening.blockedFunctionConstructors.length} and ${stateLimits.realmHardening.frozenBuiltins.length}`,
    });
  }

  // 2. Layer boundary checks + Swift CJK literal check
  const readLayer = (relDir, exts) =>
    walkFiles(join(REPO_ROOT, relDir), exts).map((full) => ({
      path: relative(REPO_ROOT, full),
      content: readFileSync(full, "utf8"),
    }));

  const layers = {
    swiftFacade: readLayer("swift/Sources/IntelligentUI", [".swift"]),
    swiftCore: readLayer("swift/Sources/IntelligentUICore", [".swift"]),
    swiftSandbox: readLayer("swift/Sources/IntelligentUISandbox", [".swift"]),
    swiftComponents: readLayer("swift/Sources/IntelligentUIComponents", [".swift"]),
    webCore: readLayer("packages/web/src/core", [".ts", ".tsx"]),
  };
  violations.push(...checkImportBoundaries(layers));
  violations.push(
    ...checkNoHardcodedCjk([...layers.swiftFacade, ...layers.swiftCore, ...layers.swiftSandbox, ...layers.swiftComponents])
  );

  // 3. Byte-exact sandbox-runtime.js hash check
  const distRuntimePath = join(REPO_ROOT, "packages/sandbox-runtime/dist/sandbox-runtime.js");
  const swiftRuntimePath = join(REPO_ROOT, "swift/Sources/IntelligentUISandbox/Resources/sandbox-runtime.js");
  const distHash = existsSync(distRuntimePath) ? sha256File(distRuntimePath) : null;
  const swiftHash = existsSync(swiftRuntimePath) ? sha256File(swiftRuntimePath) : null;
  violations.push(
    ...checkHashEquality(
      "packages/sandbox-runtime/dist/sandbox-runtime.js",
      distHash,
      "swift/Sources/IntelligentUISandbox/Resources/sandbox-runtime.js",
      swiftHash
    )
  );

  // 4. 33-primitive SSOT sync (tags, prop names, AND enum values) across spec, TS protocol, Swift Core, and Swift Components
  const specTags = primitivesSpec.primitives.map((p) => p.tag);
  const targetSets = {};

  const protocolPrimitivesPath = join(REPO_ROOT, "packages/protocol/src/primitives.ts");
  if (!existsSync(protocolPrimitivesPath)) {
    violations.push({
      ruleId: "MISSING_PROTOCOL_PRIMITIVES",
      file: "packages/protocol/src/primitives.ts",
      message: "Missing packages/protocol/src/primitives.ts",
    });
  } else {
    const protoContent = readFileSync(protocolPrimitivesPath, "utf8");
    targetSets["packages/protocol/src/primitives.ts"] = extractTagsFromPattern(
      protoContent,
      /tag:\s*"([a-z-]+)"/g
    );
    const parsedProto = parseProtocolPrimitivesTs(protoContent);
    violations.push(
      ...checkPropAndEnumSync(
        "packages/protocol/src/primitives.ts",
        expectedPropsByTag,
        expectedEnumsByKey,
        parsedProto.propsByTag,
        parsedProto.enumsByKey
      ),
      ...checkPropAndEnumSync(
        "packages/protocol/src/primitives.ts (internal)",
        expectedInternalPropsByTag,
        expectedInternalEnumsByKey,
        parsedProto.internalPropsByTag,
        parsedProto.internalEnumsByKey
      )
    );
  }

  const swiftRegistryPath = join(REPO_ROOT, "swift/Sources/IntelligentUICore/PrimitiveRegistry.swift");
  if (!existsSync(swiftRegistryPath)) {
    violations.push({
      ruleId: "MISSING_SWIFT_REGISTRY",
      file: "swift/Sources/IntelligentUICore/PrimitiveRegistry.swift",
      message: "Missing swift/Sources/IntelligentUICore/PrimitiveRegistry.swift",
    });
  } else {
    const registryContent = readFileSync(swiftRegistryPath, "utf8");
    const enumMatch = registryContent.match(/public\s+enum\s+PrimitiveTag\b[^{]*\{([\s\S]*?)\n\}/);
    targetSets["swift/Sources/IntelligentUICore/PrimitiveRegistry.swift"] = enumMatch
      ? extractTagsFromPattern(enumMatch[1], /case\s+\w+\s*=\s*"([a-z-]+)"/g)
      : [];
    const swiftProps = parseSwiftStringListDict(registryContent, "allowedPropsByTag");
    const swiftEnums = parseSwiftStringListDict(registryContent, "enumValuesByProp");
    const swiftInternalProps = parseSwiftStringListDict(registryContent, "internalPropsByTag");
    const swiftInternalEnums = parseSwiftStringListDict(registryContent, "internalEnumValuesByProp");
    if (!swiftProps || !swiftEnums || !swiftInternalProps || !swiftInternalEnums) {
      violations.push({
        ruleId: "SWIFT_PROP_ENUM_TABLE_MISSING",
        file: "swift/Sources/IntelligentUICore/PrimitiveRegistry.swift",
        message: "PrimitiveRegistry.swift must declare allowedPropsByTag, enumValuesByProp, internalPropsByTag, and internalEnumValuesByProp for SSOT verification",
      });
    } else {
      violations.push(
        ...checkPropAndEnumSync(
          "swift/Sources/IntelligentUICore/PrimitiveRegistry.swift",
          expectedPropsByTag,
          expectedEnumsByKey,
          swiftProps,
          swiftEnums
        ),
        ...checkPropAndEnumSync(
          "swift/Sources/IntelligentUICore/PrimitiveRegistry.swift (internal)",
          expectedInternalPropsByTag,
          expectedInternalEnumsByKey,
          swiftInternalProps,
          swiftInternalEnums
        )
      );
    }
  }

  const swiftRendererPath = join(REPO_ROOT, "swift/Sources/IntelligentUIComponents/PrimitiveRenderer.swift");
  if (!existsSync(swiftRendererPath)) {
    violations.push({
      ruleId: "MISSING_SWIFT_RENDERER",
      file: "swift/Sources/IntelligentUIComponents/PrimitiveRenderer.swift",
      message: "Missing swift/Sources/IntelligentUIComponents/PrimitiveRenderer.swift",
    });
  } else {
    const rendererText = readFileSync(swiftRendererPath, "utf8");
    const rendererTags = [];
    const re = /\/\/\s*tag:([a-z-]+)/g;
    let m;
    while ((m = re.exec(rendererText)) !== null) rendererTags.push(m[1]);
    targetSets["swift/Sources/IntelligentUIComponents/PrimitiveRenderer.swift"] = rendererTags;
  }

  violations.push(...checkPrimitiveSync(specTags, targetSets));

  // 5. Product purity & source file length guardrail
  const allCheckedFiles = [
    ...walkFiles(join(REPO_ROOT, "spec"), [".json", ".mdx"]),
    ...walkFiles(join(REPO_ROOT, "packages"), [".ts", ".tsx", ".mjs", ".json", ".md"]),
    ...walkFiles(join(REPO_ROOT, "swift"), [".swift"]),
    ...walkFiles(join(REPO_ROOT, "docs"), [".md"]),
    join(REPO_ROOT, "AGENTS.md"),
    join(REPO_ROOT, "README.md"),
    join(REPO_ROOT, "LICENSE"),
    join(REPO_ROOT, "Package.swift"),
  ]
    .filter((f) => existsSync(f))
    .map((full) => ({
      path: relative(REPO_ROOT, full),
      content: readFileSync(full, "utf8"),
    }));

  const examplePurityFiles = walkFiles(join(REPO_ROOT, "examples"), [
    ".swift",
    ".mjs",
    ".ts",
    ".md",
    ".json",
  ])
    .filter(
      (f) =>
        existsSync(f) &&
        !f.endsWith("compiler-bundle.js") &&
        !f.endsWith("gallery-catalog.json")
    )
    .map((full) => ({
      path: relative(REPO_ROOT, full),
      content: readFileSync(full, "utf8"),
    }));

  const manifestPurityFiles = [
    join(REPO_ROOT, "package.json"),
    join(REPO_ROOT, "package-lock.json"),
  ]
    .filter((f) => existsSync(f))
    .map((full) => ({
      path: relative(REPO_ROOT, full),
      content: readFileSync(full, "utf8"),
    }));

  violations.push(...checkProductPurity([...allCheckedFiles, ...examplePurityFiles, ...manifestPurityFiles]));

  for (const file of allCheckedFiles) {
    if (file.path.endsWith(".json") || file.path.endsWith("sandbox-runtime.js")) continue;
    const lineCount = file.content.split("\n").length;
    if (lineCount > MAX_SOURCE_LINES) {
      violations.push({
        ruleId: "FILE_TOO_LONG",
        file: file.path,
        message: `File has ${lineCount} lines (limit ${MAX_SOURCE_LINES}); split for modularity`,
      });
    }
  }

  if (violations.length > 0) {
    console.error(`[check-architecture] FAILED with ${violations.length} violation(s):`);
    for (const v of violations) {
      console.error(`  [${v.ruleId}] ${v.file}: ${v.message}`);
    }
    process.exit(1);
  }

  console.log(
    `[check-architecture] PASSED (self-test ok, 28+4=32 primitives + props + enums synced across spec/TS/Swift, runtime SHA-256=${distHash.slice(0, 12)}..., 0 boundary/purity/CJK violations)`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
