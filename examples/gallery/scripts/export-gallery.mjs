#!/usr/bin/env node
/**
 * One-command IUIGallery Light & Dark visual review exporter:
 *  1. Bundles `examples/gallery/Resources/compiler-bundle.js` (pure ES2020 JSC compiler)
 *  2. Compiles `examples/gallery/Resources/gallery-catalog.json` (Schema v2: primitives, host components and scenes)
 *  3. Runs `IUIGallerySnapshotTests` on an available iPhone Simulator to capture
 *     Light & Dark PNG snapshots of App Home + the default state of every scene
 *  4. Generates a local HTML gallery alongside its screenshots at
 *     `examples/gallery/.output/gallery.html`
 *
 * Flags:
 *  --html-only      Regenerate gallery.html from the existing catalog and screenshots without builds
 *  --output-dir     Directory for gallery.html, screenshots/ and DerivedData/ (default: .output)
 *  --allow-missing  Allow generating HTML even if some screenshot PNGs are missing
 *  --destination    Override xcodebuild -destination (default: auto-selected iPhone Simulator)
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const GALLERY_ROOT = resolve(__dirname, "..");
const REPO_ROOT = resolve(GALLERY_ROOT, "../..");
const BUILD_COMPILER_SCRIPT = resolve(__dirname, "build-compiler-bundle.mjs");
const BUILD_CATALOG_SCRIPT = resolve(__dirname, "build-catalog.mjs");
const CATALOG_PATH = resolve(GALLERY_ROOT, "Resources/gallery-catalog.json");
const PROJECT_PATH = resolve(GALLERY_ROOT, "IUIGallery.xcodeproj");

function parseArgs(argv) {
  const opts = {
    htmlOnly: false,
    allowMissing: false,
    outputDir: resolve(GALLERY_ROOT, ".output"),
    destination: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--html-only") opts.htmlOnly = true;
    else if (arg === "--allow-missing") opts.allowMissing = true;
    else if (arg === "--destination" || arg === "--output-dir") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`${arg} needs a value`);
      if (arg === "--destination") opts.destination = value;
      else opts.outputDir = resolve(value);
    } else {
      throw new Error(`Unknown gallery export option: ${arg}`);
    }
  }
  return opts;
}

function selectIosSimulatorDestination() {
  if (process.env.GALLERY_SIMULATOR_UDID) {
    return {
      destination: `id=${process.env.GALLERY_SIMULATOR_UDID}`,
      label: `env:${process.env.GALLERY_SIMULATOR_UDID}`,
    };
  }
  const raw = execFileSync("xcrun", ["simctl", "list", "devices", "available", "-j"], {
    encoding: "utf8",
  });
  const parsed = JSON.parse(raw);
  const candidates = [];

  for (const [runtimeId, devices] of Object.entries(parsed.devices ?? {})) {
    if (!runtimeId.includes("iOS")) continue;
    const versionMatch = runtimeId.match(/iOS-(\d+)-(\d+)/);
    const runtimeScore = versionMatch
      ? Number(versionMatch[1]) * 100 + Number(versionMatch[2])
      : 0;

    for (const dev of devices ?? []) {
      if (!dev.isAvailable || !dev.name || !dev.name.startsWith("iPhone")) continue;
      const isBooted = dev.state === "Booted";
      const modelMatch = dev.name.match(/iPhone\s+(\d+)/);
      const modelGen = modelMatch ? Number(modelMatch[1]) : 0;
      const isPro = dev.name.includes("Pro") && !dev.name.includes("Max");
      const score =
        (isBooted ? 1_000_000 : 0) +
        runtimeScore * 1_000 +
        modelGen * 10 +
        (isPro ? 5 : 0);
      candidates.push({
        udid: dev.udid,
        name: dev.name,
        state: dev.state,
        score,
      });
    }
  }

  if (candidates.length === 0) {
    throw new Error(
      "No available iPhone Simulator found via `xcrun simctl list devices available -j`. Install an iOS Simulator runtime in Xcode."
    );
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  return {
    destination: `id=${best.udid}`,
    label: `${best.name} (${best.state}, ${best.udid})`,
  };
}

function runCommand(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    stdio: "inherit",
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${cmd} ${args.join(" ")}`);
  }
}

// A package used by both the app and a test bundle can switch between
// static modules and dynamic package frameworks. The old .swiftmodule can
// shadow the new framework even after Xcode has built the new sources.
function derivedDataFor(outputDir) {
  const variant = createHash("sha256")
    .update(execFileSync("xcodebuild", ["-version"]))
    .update(readFileSync(join(REPO_ROOT, "Package.swift")))
    .update(readFileSync(join(PROJECT_PATH, "project.pbxproj")))
    .digest("hex").slice(0, 16);
  return join(outputDir, "DerivedData", variant);
}

function expectedScreenshotFiles(catalog) {
  const files = ["app-home-light.png", "app-home-dark.png"];
  for (const item of [...(catalog.featured ?? []), ...catalog.items]) {
    files.push(`${item.id}-light.png`, `${item.id}-dark.png`);
  }
  return files;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildPayloadSummary(payload) {
  if (!payload) return null;
  const codeBytes = typeof payload.code === "string" ? Buffer.byteLength(payload.code, "utf8") : 0;
  return {
    generation: payload.generation ?? 1,
    codeBytes,
    requiredPrimitives: Array.isArray(payload.requiredPrimitives) ? payload.requiredPrimitives : [],
    fallbackPreview: String(payload.fallbackMarkdown ?? "").slice(0, 320),
  };
}

// Visual checks for the actual pixels. Behavior is tested separately in
// scripts/eval/gallery.test.mjs and the native host tests.
const reviewFocus = {
  "01-surfaces-layout": "Check grid edges and overlay placement. Badges should leave the subject visible.",
  "02-carousel-snap": "Compare card heights and check that the next card is discoverable.",
  "03-typography-badges-icons": "Check title hierarchy, number alignment and the contrast of secondary labels.",
  "04-markdown-rich": "Find the inline equation between its surrounding words. Check citations, list indentation and table alignment.",
  "05-media-images": "Compare crops and letterboxing. Distinguish the hidden failure, visible placeholder and loading states.",
  "06-data-table": "Trace a row across all five columns. Keep signs, amounts and units together.",
  "07-charts-suite": "Follow each series from its legend. Check the edge of the area fill against the dark background.",
  "08-spatial-map": "Match pins to place names and the route. Check whether shortened labels still distinguish the stops.",
  "09-svg-and-math": "Check arrowheads, diagram labels, fraction bars and formula baselines in both themes.",
  "10-reactive-calculator": "Compare the displayed total, breakdown and chart. The selected controls should be identifiable.",
  "11-form-controls": "Distinguish selected, editable and disabled states. Check that labels and input values fit.",
  "12-tabs-inspector": "Identify the active tab and match it to the visible panel and disclosure state.",
  "13-component-product-top-carousel": "Match each photo with its title, current price and action. Compare original and current price emphasis.",
  "14-component-product-leading": "Check thumbnail crops and long currency amounts next to the action label.",
  "15-component-transport-multileg": "Follow each leg from departure to arrival. Check station labels, time baselines and next-day markers.",
  "16-component-timeline-weather-followup": "Match times to events. Separate forecast details and suggested replies from itinerary steps.",
  "17-host-context-reactive": "Compare the theme badge with the displayed context. State preservation needs a separate interaction test.",
  "18-fallback-resilience": "Expect readable Markdown including the table. A placeholder canvas or an empty surface is a failure.",
};

function renderGalleryHtml(catalog, screenshotStatus, evidence) {
  const generatedAt = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const scenes = [...(catalog.featured ?? []), ...catalog.items];
  const primitiveTags = catalog.components.map((component) => component.tag);
  const sceneTags = new Set(scenes.flatMap((item) => item.primitives));
  const coveredPrimitives = primitiveTags.filter((tag) => sceneTags.has(tag));
  const coverage = `${coveredPrimitives.length}/${primitiveTags.length} Primitives`;
  const hostComponentCount = catalog.hostComponents.length;
  const totalScenes = scenes.length;
  const snapshots = Object.values(screenshotStatus);

  const clientData = {
    sections: catalog.sections,
    primitiveTags,
    coveredPrimitives,
    items: scenes.map(item => ({
      id: item.id,
      sectionId: item.sectionId,
      titleZh: item.titleZh,
      titleEn: item.titleEn,
      subtitleZh: item.subtitleZh,
      subtitleEn: item.subtitleEn,
      reviewFocus: reviewFocus[item.id],
      snapshot: evidence.get(item.id),
      primitives: item.primitives.filter((tag) => primitiveTags.includes(tag)),
      mdx: item.mdx,
      payloadSummary: buildPayloadSummary(item.payload),
      shots: {
        light: `screenshots/${item.id}-light.png`,
        dark: `screenshots/${item.id}-dark.png`,
        lightExists: Boolean(screenshotStatus[`${item.id}-light.png`]),
        darkExists: Boolean(screenshotStatus[`${item.id}-dark.png`]),
      },
    })),
    appHome: {
      light: "screenshots/app-home-light.png",
      dark: "screenshots/app-home-dark.png",
      lightExists: Boolean(screenshotStatus["app-home-light.png"]),
      darkExists: Boolean(screenshotStatus["app-home-dark.png"]),
    },
  };

  const embeddedJson = JSON.stringify(clientData).replaceAll("<", "\\u003c");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>IUIGallery — Light &amp; Dark Visual Review (${coverage} · ${hostComponentCount} Components · ${totalScenes} Scenes)</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f5f5f7;
    --surface: #ffffff;
    --surface-soft: #f0f0f2;
    --ink: #0d0d0d;
    --ink-2: #5d5d5d;
    --ink-3: #8f8f8f;
    --border: rgba(0, 0, 0, 0.08);
    --accent: #18181b;
    --accent-soft: rgba(0, 0, 0, 0.06);
    --accent-fg: #ffffff;
    --shadow: 0 2px 10px rgba(0, 0, 0, 0.04);
    --phone-bg-light: #f5f5f7;
    --phone-bg-dark: #111214;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0f1012;
      --surface: #18191d;
      --surface-soft: #24252a;
      --ink: #f4f4f5;
      --ink-2: #a1a1aa;
      --ink-3: #71717a;
      --border: rgba(255, 255, 255, 0.10);
      --accent: #f4f4f5;
      --accent-soft: rgba(255, 255, 255, 0.09);
      --accent-fg: #0d0d0d;
      --shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
    background: var(--bg);
    color: var(--ink);
    line-height: 1.5;
  }
  .wrap { max-width: 1360px; margin: 0 auto; padding: 28px 24px 72px; }
  header.hero {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 20px;
    padding: 24px 26px;
    box-shadow: var(--shadow);
    margin-bottom: 20px;
  }
  .hero-top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
  }
  .hero h1 { margin: 0 0 6px; font-size: 24px; letter-spacing: -0.02em; }
  .hero p { margin: 0; color: var(--ink-2); font-size: 14px; }
  .stats { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .stat-pill {
    font-size: 12px; font-weight: 600; padding: 5px 11px; border-radius: 999px;
    background: var(--surface-soft); color: var(--ink); border: 1px solid var(--border);
    font-variant-numeric: tabular-nums;
  }
  .stat-pill.ok, .stat-pill.accent, .stat-pill.discovery {
    background: var(--surface-soft); color: var(--ink); border-color: var(--border);
  }
  .coverage-box { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--border); }
  .coverage-head {
    display: flex; justify-content: space-between; align-items: center;
    flex-wrap: wrap; gap: 6px; cursor: pointer; font-size: 13px; color: var(--ink-2); font-weight: 600;
  }
  .coverage-box[open] .coverage-head { margin-bottom: 10px; }
  details:not([open]) > summary > span:first-child::before { content: "▸  "; }
  details[open] > summary > span:first-child::before { content: "▾  "; }
  .prim-cloud { display: flex; flex-wrap: wrap; gap: 6px; }
  .prim-chip {
    border: 1px solid var(--border); background: var(--surface-soft); color: var(--ink-2);
    font-size: 11px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    padding: 3px 8px; border-radius: 999px; cursor: pointer; transition: all 0.14s ease;
  }
  .prim-chip:hover { border-color: var(--ink); color: var(--ink); }
  .prim-chip:disabled { opacity: 0.5; cursor: default; }
  .prim-chip.active { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
  .controls {
    position: sticky; top: 0; z-index: 20;
    background: color-mix(in srgb, var(--bg) 88%, transparent);
    backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    padding: 12px 0 14px; margin-bottom: 14px; border-bottom: 1px solid var(--border);
  }
  .controls-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
  .section-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
  .tab-btn {
    border: 1px solid var(--border); background: var(--surface); color: var(--ink-2);
    font-size: 12.5px; font-weight: 500; padding: 6px 12px; border-radius: 999px; cursor: pointer;
  }
  .tab-btn:hover { color: var(--ink); border-color: var(--accent); }
  .tab-btn.active { background: var(--ink); color: var(--bg); border-color: var(--ink); font-weight: 600; }
  .right-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .search-input {
    border: 1px solid var(--border); background: var(--surface); color: var(--ink);
    border-radius: 10px; padding: 7px 12px; font-size: 13px; min-width: 220px; outline: none;
  }
  .search-input:focus { border-color: var(--accent); }
  .segmented {
    display: inline-flex; padding: 3px; background: var(--surface-soft);
    border: 1px solid var(--border); border-radius: 10px; gap: 2px;
  }
  .seg-btn {
    border: none; background: transparent; color: var(--ink-2);
    font-size: 12px; font-weight: 600; padding: 5px 10px; border-radius: 7px; cursor: pointer;
  }
  .seg-btn.active { background: var(--surface); color: var(--ink); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12); }
  details.home-preview {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 16px; padding: 14px 18px; margin-bottom: 20px; box-shadow: var(--shadow);
  }
  details.home-preview summary {
    cursor: pointer; font-weight: 600; font-size: 14px;
    display: flex; align-items: center; justify-content: space-between; list-style: none;
  }
  details.home-preview summary::-webkit-details-marker { display: none; }
  .scene-list { display: flex; flex-direction: column; gap: 20px; }
  .scene-card {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 20px; padding: 20px 22px; box-shadow: var(--shadow);
  }
  .scene-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: flex-start; margin-bottom: 14px; }
  .scene-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .scene-num {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 8px;
    background: var(--surface-soft); color: var(--ink); border: 1px solid var(--border);
  }
  .scene-title { margin: 0; font-size: 17px; letter-spacing: -0.01em; }
  .scene-title-zh { color: var(--ink-2); font-weight: 500; font-size: 14px; }
  .scene-sub { margin: 4px 0 0; font-size: 13px; color: var(--ink-2); }
  .meta-badges { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .badge {
    font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 999px;
    background: var(--surface-soft); color: var(--ink-2); font-variant-numeric: tabular-nums;
  }
  .badge.static, .badge.interactive, .badge.evolved, .badge.warn {
    background: var(--surface-soft); color: var(--ink-2); border: 1px solid var(--border);
  }
  .shots-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin: 14px 0; }
  .shots-grid.single { grid-template-columns: minmax(0, 440px); }
  @media (max-width: 820px) {
    .wrap { padding: 12px 12px 56px; }
    header.hero, .scene-card { padding: 16px; }
    .controls { position: static; }
    .section-tabs { flex-wrap: nowrap; overflow-x: auto; max-width: 100%; padding-bottom: 4px; }
    .tab-btn { flex: none; min-height: 36px; }
    .right-tools { width: 100%; }
    .search-input { flex: 1 1 144px; min-width: 0; }
    .shots-grid { grid-template-columns: minmax(0,1fr); }
  }
  .shot-frame { border: 1px solid var(--border); border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; }
  .shot-frame.light { background: var(--phone-bg-light); }
  .shot-frame.dark { background: var(--phone-bg-dark); }
  .shot-bar {
    display: flex; justify-content: space-between; align-items: center;
    padding: 8px 12px; font-size: 11.5px; font-weight: 600;
    border-bottom: 1px solid var(--border); background: var(--surface-soft); color: var(--ink-2);
  }
  .shot-img-wrap { padding: 12px; display: flex; justify-content: center; align-items: flex-start; min-height: 160px; }
  .shot-img-wrap img { max-width: 100%; height: auto; border-radius: 12px; cursor: zoom-in; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12); display: block; }
  .missing-shot { padding: 36px 16px; text-align: center; font-size: 12.5px; color: var(--ink-3); }
  .evo-bar {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 14px; border-radius: 12px; background: var(--surface-soft); border: 1px solid var(--border); margin-bottom: 10px; font-size: 12.5px;
  }
  .scene-footer { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 10px; }
  details.source-drawer { border: 1px solid var(--border); border-radius: 12px; padding: 8px 12px; background: var(--surface-soft); }
  details.source-drawer summary { cursor: pointer; font-size: 12px; font-weight: 600; color: var(--ink-2); }
  pre.code-block {
    margin: 10px 0 4px; padding: 12px; border-radius: 10px; background: var(--surface);
    border: 1px solid var(--border); overflow-x: auto; font-size: 11.5px; line-height: 1.5;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--ink);
  }
  .empty-state { text-align: center; padding: 48px 20px; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; color: var(--ink-2); }
  dialog.lightbox { padding: 0; border: none; border-radius: 16px; max-width: 94vw; max-height: 94vh; background: var(--surface); color: var(--ink); box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55); }
  dialog.lightbox::backdrop { background: rgba(0, 0, 0, 0.72); backdrop-filter: blur(4px); }
  .lightbox-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-bottom: 1px solid var(--border); font-size: 13px; font-weight: 600; }
  .lightbox-body { padding: 14px; overflow: auto; max-height: calc(94vh - 48px); }
  .lightbox-body img { display: block; margin: 0 auto; max-width: 100%; height: auto; border-radius: 10px; }
  .close-btn { border: 1px solid var(--border); background: var(--surface-soft); color: var(--ink); border-radius: 8px; padding: 4px 10px; cursor: pointer; font-size: 12px; font-weight: 600; }
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <div class="hero-top">
      <div>
        <h1>IUIGallery</h1>
        <p>Browse native iOS snapshots. Open the app to change examples or try the controls.</p>
      </div>
      <div class="stats">
        <span class="stat-pill ok">${coverage}</span>
        <span class="stat-pill">${hostComponentCount} Components</span>
        <span class="stat-pill accent">${totalScenes} Scenes</span>
        <span class="stat-pill">${snapshots.filter(Boolean).length}/${snapshots.length} Snapshots</span>
        <span class="stat-pill">${escapeHtml(generatedAt)}</span>
      </div>
    </div>
    <details class="coverage-box">
      <summary class="coverage-head">
        <span>Filter by primitive</span>
        <span id="primFilterStatus">Showing all primitives</span>
      </summary>
      <div class="prim-cloud" id="primCloud"></div>
    </details>
  </header>

  <div class="controls">
    <div class="controls-row">
      <div class="section-tabs" id="sectionTabs"></div>
      <div class="right-tools">
        <input class="search-input" id="searchInput" type="search" placeholder="Search scenes or primitives…" />
        <div class="segmented" id="themeToggle">
          <button class="seg-btn active" data-mode="both">Light + Dark</button>
          <button class="seg-btn" data-mode="light">Light</button>
          <button class="seg-btn" data-mode="dark">Dark</button>
        </div>
      </div>
    </div>
  </div>

  <details class="home-preview">
    <summary>
      <span>Gallery iOS Home Screen</span>
      <span class="badge">IUIGalleryiOS · SwiftUI</span>
    </summary>
    <div id="homeShots" style="margin-top: 12px;"></div>
  </details>

  <main class="scene-list" id="sceneList"></main>
</div>

<dialog class="lightbox" id="lightbox">
  <div class="lightbox-head">
    <span id="lightboxTitle">Snapshot</span>
    <button class="close-btn" id="lightboxClose">Close (Esc)</button>
  </div>
  <div class="lightbox-body">
    <img id="lightboxImg" alt="Zoomed snapshot" />
  </div>
</dialog>

<script id="gallery-data" type="application/json">${embeddedJson}</script>
<script>
(() => {
  const data = JSON.parse(document.getElementById("gallery-data").textContent);
  const state = { section: "all", primitive: null, query: "", viewMode: "both" };
  const sectionMap = Object.fromEntries(data.sections.map(s => [s.id, s]));
  const primCloudEl = document.getElementById("primCloud");
  const primFilterStatusEl = document.getElementById("primFilterStatus");
  const sectionTabsEl = document.getElementById("sectionTabs");
  const searchInputEl = document.getElementById("searchInput");
  const themeToggleEl = document.getElementById("themeToggle");
  const homeShotsEl = document.getElementById("homeShots");
  const sceneListEl = document.getElementById("sceneList");
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxTitle = document.getElementById("lightboxTitle");

  function esc(s) {
    return String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  function renderShotFrame(label, src, exists, appearance) {
    const cls = appearance === "dark" ? "dark" : "light";
    if (!exists) {
      return \`<div class="shot-frame \${cls}"><div class="shot-bar"><span>\${esc(label)}</span><span>Missing</span></div><div class="missing-shot">Run <code>npm run gallery:export</code> to capture <code>\${esc(src)}</code></div></div>\`;
    }
    return \`<div class="shot-frame \${cls}"><div class="shot-bar"><span>\${esc(label)}</span><span>\${appearance === "dark" ? "Dark" : "Light"}</span></div><div class="shot-img-wrap"><img loading="lazy" src="\${esc(src)}" alt="\${esc(label)}" data-zoom-src="\${esc(src)}" data-zoom-title="\${esc(label)}" /></div></div>\`;
  }

  function renderHomeShots() {
    const h = data.appHome;
    const frames = [];
    if (state.viewMode === "both" || state.viewMode === "light") frames.push(renderShotFrame("Gallery Home · Light", h.light, h.lightExists, "light"));
    if (state.viewMode === "both" || state.viewMode === "dark") frames.push(renderShotFrame("Gallery Home · Dark", h.dark, h.darkExists, "dark"));
    homeShotsEl.innerHTML = \`<div class="shots-grid \${frames.length === 1 ? "single" : ""}">\${frames.join("")}</div>\`;
  }

  function renderPrimCloud() {
    primCloudEl.innerHTML = data.primitiveTags.map(tag => {
      const active = state.primitive === tag ? " active" : "";
      const availability = data.coveredPrimitives.includes(tag) ? "" : ' disabled title="No catalog scenes"';
      return \`<button class="prim-chip\${active}" data-prim="\${esc(tag)}"\${availability}>\${esc(tag)}</button>\`;
    }).join("");
    primFilterStatusEl.textContent = state.primitive
      ? \`Filtered by primitive: <\${state.primitive}> (click again to clear)\`
      : \`\${data.coveredPrimitives.length} / \${data.primitiveTags.length} primitives covered\`;
  }

  function renderSectionTabs() {
    const counts = { all: data.items.length };
    for (const item of data.items) counts[item.sectionId] = (counts[item.sectionId] || 0) + 1;
    const tabs = [{ id: "all", label: \`All (\${counts.all})\` }].concat(
      data.sections.map(s => ({ id: s.id, label: \`\${s.titleEn} (\${counts[s.id] || 0})\` }))
    );
    sectionTabsEl.innerHTML = tabs.map(t => {
      const active = state.section === t.id ? " active" : "";
      return \`<button class="tab-btn\${active}" data-section="\${esc(t.id)}">\${esc(t.label)}</button>\`;
    }).join("");
  }

  function renderScenes() {
    const q = state.query.trim().toLowerCase();
    const filtered = data.items.filter(item => {
      if (state.section !== "all" && item.sectionId !== state.section) return false;
      if (state.primitive && !item.primitives.includes(state.primitive)) return false;
      if (q) {
        const hay = [item.id, item.titleEn, item.titleZh, item.subtitleEn, item.subtitleZh, ...item.primitives].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      sceneListEl.innerHTML = \`<div class="empty-state">No scenes match the current filter. Clear search or primitive tag to view all \${data.items.length} scenes.</div>\`;
      return;
    }

    sceneListEl.innerHTML = filtered.map(item => {
      const sec = sectionMap[item.sectionId];
      const num = esc(item.id.split("-")[0]);
      const ps = item.payloadSummary;
      const badges = [];
      if (item.snapshot) {
        const { lightHeightPt, darkHeightPt, fallbackActive } = item.snapshot;
        badges.push(\`<span class="badge">\${fallbackActive ? "Markdown fallback" : "Native tree"} · \${esc(lightHeightPt)} / \${esc(darkHeightPt)} pt</span>\`);
      }
      if (ps) badges.push(\`<span class="badge interactive">JSC · \${ps.codeBytes} B</span>\`);
      if (ps?.requiredPrimitives.length) badges.push(\`<span class="badge warn">Requires · \${esc(ps.requiredPrimitives.join(", "))}</span>\`);

      const f = [];
      if (state.viewMode === "both" || state.viewMode === "light") f.push(renderShotFrame(\`\${item.id} · Light\`, item.shots.light, item.shots.lightExists, "light"));
      if (state.viewMode === "both" || state.viewMode === "dark") f.push(renderShotFrame(\`\${item.id} · Dark\`, item.shots.dark, item.shots.darkExists, "dark"));
      const shotsHtml = \`<div class="shots-grid \${f.length === 1 ? "single" : ""}">\${f.join("")}</div>\`;

      const primPills = item.primitives.map(p => {
        const active = state.primitive === p ? " active" : "";
        return \`<button class="prim-chip\${active}" data-prim="\${esc(p)}">\${esc(p)}</button>\`;
      }).join("");

      const summaryJson = JSON.stringify({ payload: ps }, null, 2);

      return \`
        <article class="scene-card" id="scene-\${esc(item.id)}">
          <div class="scene-head">
            <div>
              <div class="scene-title-row">
                <span class="scene-num">#\${num}</span>
                <h2 class="scene-title">\${esc(item.titleEn)}</h2>
                <span class="scene-title-zh" lang="zh">\${esc(item.titleZh)}</span>
                <span class="badge">\${esc(sec ? sec.titleEn : item.sectionId)}</span>
              </div>
              <p class="scene-sub">\${esc(item.reviewFocus ?? item.subtitleEn)}</p>
            </div>
            <div class="meta-badges">\${badges.join("")}</div>
          </div>
          \${shotsHtml}
          <div class="scene-footer">
            <div class="prim-cloud">\${primPills}</div>
            <details class="source-drawer">
              <summary>Authored Restricted MDX Source &amp; Compiled Payload Summary</summary>
              <pre class="code-block">\${esc(item.mdx)}</pre>
              <pre class="code-block">\${esc(summaryJson)}</pre>
            </details>
          </div>
        </article>\`;
    }).join("");
  }

  function renderAll() {
    renderPrimCloud();
    renderSectionTabs();
    renderHomeShots();
    renderScenes();
  }

  document.addEventListener("click", (ev) => {
    const primBtn = ev.target.closest("[data-prim]");
    if (primBtn) {
      const p = primBtn.getAttribute("data-prim");
      state.primitive = state.primitive === p ? null : p;
      renderAll();
      return;
    }
    const secBtn = ev.target.closest("[data-section]");
    if (secBtn) {
      state.section = secBtn.getAttribute("data-section");
      renderAll();
      return;
    }
    const modeBtn = ev.target.closest("[data-mode]");
    if (modeBtn) {
      state.viewMode = modeBtn.getAttribute("data-mode");
      for (const b of themeToggleEl.querySelectorAll(".seg-btn")) b.classList.toggle("active", b === modeBtn);
      renderHomeShots();
      renderScenes();
      return;
    }
    const zoomImg = ev.target.closest("[data-zoom-src]");
    if (zoomImg) {
      lightboxImg.src = zoomImg.getAttribute("data-zoom-src");
      lightboxTitle.textContent = zoomImg.getAttribute("data-zoom-title") || "Snapshot";
      lightbox.showModal();
    }
  });

  searchInputEl.addEventListener("input", () => {
    state.query = searchInputEl.value;
    renderScenes();
  });

  document.getElementById("lightboxClose").addEventListener("click", () => lightbox.close());
  lightbox.addEventListener("click", (ev) => {
    if (ev.target === lightbox) lightbox.close();
  });

  renderAll();
})();
</script>
</body>
</html>
`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const screenshotsDir = join(opts.outputDir, "screenshots");
  const htmlPath = join(opts.outputDir, "gallery.html");
  let captured = screenshotsDir;

  if (!opts.htmlOnly) {
    console.log("[gallery:export] Step 1/4: Building JSC compiler-bundle.js...");
    runCommand(process.execPath, [BUILD_COMPILER_SCRIPT], { cwd: REPO_ROOT });
    console.log("[gallery:export] Step 2/4: Compiling Schema v2 gallery-catalog.json...");
    runCommand(process.execPath, [BUILD_CATALOG_SCRIPT], { cwd: REPO_ROOT });
  } else if (!existsSync(CATALOG_PATH)) {
    throw new Error(`Missing catalog at ${CATALOG_PATH}. Run npm run gallery:build before --html-only.`);
  }

  const catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));

  if (!opts.htmlOnly) {
    mkdirSync(screenshotsDir, { recursive: true });
    if (!existsSync(PROJECT_PATH)) {
      throw new Error(
        `Xcode project not found at ${PROJECT_PATH}. Ensure IUIGallery.xcodeproj exists.`
      );
    }
    const sim = opts.destination
      ? { destination: opts.destination, label: opts.destination }
      : selectIosSimulatorDestination();
    console.log(`[gallery:export] Step 3/4: Capturing Light & Dark snapshots on ${sim.label}...`);

    const derivedData = derivedDataFor(opts.outputDir);
    // Only a fresh, complete run can replace the previous review. Retain
    // failed captures in this run's private directory for diagnosis.
    captured = mkdtempSync(join(opts.outputDir, ".capture-"));
    console.log("[gallery:export] Capturing into " + captured);
    const env = {
      ...process.env,
      GALLERY_SNAPSHOT_DIR: captured,
      TEST_RUNNER_GALLERY_SNAPSHOT_DIR: captured,
    };

    runCommand(
      "xcodebuild",
      [
        "test",
        "-project",
        PROJECT_PATH,
        "-scheme",
        "IUIGalleryiOS",
        "-destination",
        sim.destination,
        "-derivedDataPath",
        derivedData,
        "-parallel-testing-enabled", "NO",
        "-only-testing:IUIGallerySnapshotTests/IUIGallerySnapshotTests/testExportAllGallerySnapshots",
      ],
      { cwd: GALLERY_ROOT, env }
    );
  }

  const expectedFiles = expectedScreenshotFiles(catalog);
  const screenshotStatus = {};
  const missing = [];
  for (const filename of expectedFiles) {
    const file = statSync(join(captured, filename), { throwIfNoEntry: false });
    const ok = Boolean(file?.isFile() && file.size > 0);
    screenshotStatus[filename] = ok;
    if (!ok) missing.push(filename);
  }

  if (missing.length > 0 && !opts.allowMissing) {
    throw new Error(
      `Snapshot export incomplete: ${missing.length}/${expectedFiles.length} PNG(s) missing in ${captured}:\n  - ${missing.join("\n  - ")}`
    );
  }

  console.log("[gallery:export] Generating review HTML...");
  const manifest = join(captured, "manifest.json");
  if (!opts.htmlOnly && !opts.allowMissing && !existsSync(manifest)) {
    throw new Error("New capture did not write its snapshot manifest " + manifest);
  }
  const evidence = new Map();
  if (existsSync(manifest)) {
    const { entries } = JSON.parse(readFileSync(manifest, "utf8"));
    for (const entry of entries) evidence.set(entry.id, entry);
    for (const item of [...(catalog.featured ?? []), ...catalog.items]) {
      const entry = evidence.get(item.id);
      if (!entry && opts.allowMissing) continue;
      if (!entry || entry.fallbackActive !== (item.id === "18-fallback-resilience")
          || entry.lightPng !== item.id + "-light.png" || entry.darkPng !== item.id + "-dark.png"
          || !(entry.lightHeightPt > 0 && entry.darkHeightPt > 0)) {
        throw new Error("Unexpected snapshot evidence for " + item.id);
      }
    }
  }
  const html = renderGalleryHtml(catalog, screenshotStatus, evidence);
  mkdirSync(opts.outputDir, { recursive: true });
  if (opts.htmlOnly) {
    writeFileSync(htmlPath, html, "utf8");
  } else {
    writeFileSync(join(captured, "gallery.html"), html, "utf8");
    for (const name of expectedFiles) {
      if (screenshotStatus[name]) renameSync(join(captured, name), join(screenshotsDir, name));
    }
    if (existsSync(manifest)) renameSync(manifest, join(screenshotsDir, "manifest.json"));
    renameSync(join(captured, "gallery.html"), htmlPath);
    rmSync(captured, { recursive: true, force: true });
  }

  const capturedCount = expectedFiles.length - missing.length;
  console.log(
    `[gallery:export] Done! ${capturedCount}/${expectedFiles.length} snapshots ready -> ${htmlPath}`
  );
}

main();
