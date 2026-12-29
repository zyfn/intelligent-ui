/**
 * Built-in flagship monochrome Web Chat UI (IUIChat Web) and offline studio SVG media assets
 * served directly by examples/chat-agent/server.mjs (zero external CDN or bundler dependencies).
 */
import { visibleAssistantText } from "./stream-presentation.mjs";
import { createPresenter } from "./playground-presentation.mjs";
import { STARTER_PROMPTS } from "./demo-scenarios.mjs";

const DEMO_MEDIA_SPECS = {
  "lamp-top": {
    w: 640, h: 360, bg: "#F4F3EF", accent: "#171717", label: "LINEN DESK LAMP · 2700K",
    shapes: `<ellipse cx="320" cy="296" rx="84" ry="12" fill="#DDDAD2"/><rect x="314" y="168" width="12" height="126" rx="4" fill="#262626"/><path d="M236 174 L268 82 L372 82 L404 174 Z" fill="#FFFFFF" stroke="#D4D0C8" stroke-width="2"/><ellipse cx="320" cy="292" rx="44" ry="8" fill="#171717"/>`,
  },
  "espresso-top": {
    w: 640, h: 360, bg: "#F3F3F5", accent: "#171717", label: "PRECISION SCALE · 0.1G",
    shapes: `<rect x="190" y="110" width="260" height="156" rx="18" fill="#1E1E21"/><rect x="208" y="128" width="224" height="86" rx="10" fill="#2B2B30"/><text x="320" y="248" text-anchor="middle" fill="#F5F5F7" font-family="ui-monospace,monospace" font-size="22" font-weight="600">18.0 g  ·  0:27</text>`,
  },
  "chair-portrait": {
    w: 360, h: 540, bg: "#F5F2EC", accent: "#262626", label: "WHITE OAK LOUNGE",
    shapes: `<path d="M106 390 L124 252 L236 252 L254 390" stroke="#7A5C43" stroke-width="14" stroke-linecap="round" fill="none"/><rect x="108" y="242" width="144" height="24" rx="10" fill="#D8D2C7"/><path d="M116 154 Q180 128 244 154 L236 226 L124 226 Z" fill="#E7E2D8" stroke="#C8C1B4" stroke-width="2"/>`,
  },
  "camera-portrait": {
    w: 360, h: 540, bg: "#EFEFF2", accent: "#171717", label: "35MM RANGEFINDER",
    shapes: `<rect x="76" y="186" width="208" height="132" rx="18" fill="#1D1D20"/><rect x="96" y="168" width="60" height="20" rx="6" fill="#D4D4D8"/><circle cx="192" cy="254" r="46" fill="#2B2B30" stroke="#A1A1AA" stroke-width="5"/><circle cx="192" cy="254" r="24" fill="#0F0F12"/><rect x="102" y="208" width="28" height="16" rx="4" fill="#52525B"/>`,
  },
};

function escapeXml(raw) {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderDemoMediaSvg(rawSlug) {
  const decoded = (() => {
    try {
      return decodeURIComponent(String(rawSlug || ""));
    } catch {
      return String(rawSlug || "");
    }
  })();
  const slug = decoded.replace(/\.svg$/i, "").trim();
  const safeFallbackLabel = slug.replace(/[^a-zA-Z0-9._ -]/g, "").trim().slice(0, 32).toUpperCase() || "STUDIO";
  const spec = DEMO_MEDIA_SPECS[slug] ?? {
    w: 640, h: 360, bg: "#F4F4F5", accent: "#27272A", label: safeFallbackLabel,
    shapes: `<rect x="220" y="106" width="200" height="148" rx="16" fill="#E4E4E7"/><circle cx="320" cy="180" r="36" fill="#A1A1AA"/>`,
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${spec.w} ${spec.h}" width="${spec.w}" height="${spec.h}">
  <rect width="${spec.w}" height="${spec.h}" fill="${spec.bg}"/>
  ${spec.shapes}
  <text x="${Math.round(spec.w / 2)}" y="${spec.h - 22}" text-anchor="middle" fill="#71717A" font-family="-apple-system,BlinkMacSystemFont,sans-serif" font-size="12" letter-spacing="1.4">${escapeXml(spec.label)}</text>
</svg>`;
}

function safeInlineJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function renderPlaygroundHtml(health, modelsPayload = { defaultModelId: "demo-stream", models: [] }) {
  const startersJson = safeInlineJson(STARTER_PROMPTS);
  const initialHealthJson = safeInlineJson(health);
  const initialModelsJson = safeInlineJson(modelsPayload);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>IUIChat</title>
  <style>
    :root {
      --bg: #ffffff;
      --bg-subtle: #f5f5f7;
      --sidebar-bg: #f9f9f9;
      --surface: #ffffff;
      --composer-bg: #f4f4f4;
      --border: rgba(0, 0, 0, 0.085);
      --text: #0d0d0d;
      --text-secondary: #5d5d5d;
      --text-tertiary: #8f8f8f;
      --user-bg: #f4f4f4;
      --user-fg: #0d0d0d;
      --accent-bg: #0d0d0d;
      --accent-fg: #ffffff;
      --hover: rgba(0, 0, 0, 0.045);
      --shadow-pill: 0 2px 12px rgba(0, 0, 0, 0.06);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #212121;
        --bg-subtle: #2f2f33;
        --sidebar-bg: #171717;
        --surface: #262629;
        --composer-bg: #2f2f2f;
        --border: rgba(255, 255, 255, 0.09);
        --text: #f4f4f5;
        --text-secondary: #a1a1aa;
        --text-tertiary: #71717a;
        --user-bg: #2f2f2f;
        --user-fg: #f4f4f5;
        --accent-bg: #f4f4f5;
        --accent-fg: #111113;
        --hover: rgba(255, 255, 255, 0.06);
        --shadow-pill: 0 4px 18px rgba(0, 0, 0, 0.28);
      }
    }
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
    .app { display: flex; height: 100%; overflow: hidden; }
    aside.sidebar { width: 260px; flex-shrink: 0; background: var(--sidebar-bg); display: flex; flex-direction: column; transition: width 0.16s ease; }
    aside.sidebar.collapsed { width: 0; overflow: hidden; }
    .sidebar-top { padding: 14px 12px 8px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .sidebar-brand { font-size: 14px; font-weight: 600; letter-spacing: -0.01em; padding-left: 4px; }
    .icon-btn { border: 0; background: transparent; color: var(--text-secondary); width: 32px; height: 32px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; font-size: 15px; transition: background 0.12s, color 0.12s; }
    .icon-btn:hover { background: var(--hover); color: var(--text); }
    .session-list { flex: 1; overflow-y: auto; padding: 6px 8px 16px; display: flex; flex-direction: column; gap: 2px; }
    .session-item { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 9px 10px; border-radius: 10px; cursor: pointer; font-size: 13.5px; color: var(--text-secondary); }
    .session-item:hover { background: var(--hover); color: var(--text); }
    .session-item.active { background: var(--hover); color: var(--text); font-weight: 500; }
    .session-meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
    .session-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .session-preview { font-size: 11.5px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 400; }
    .session-del { opacity: 0; border: 0; background: transparent; color: var(--text-tertiary); cursor: pointer; padding: 2px 6px; border-radius: 6px; font-size: 14px; }
    .session-item:hover .session-del { opacity: 1; }
    .session-del:hover { background: var(--hover); color: var(--text); }
    .sidebar-footer { padding: 10px 12px 14px; }
    .sidebar-settings-btn { width: 100%; border: 0; background: transparent; color: var(--text-secondary); border-radius: 10px; padding: 8px 10px; text-align: left; font: inherit; font-size: 13px; cursor: pointer; display: flex; align-items: center; gap: 8px; }
    .sidebar-settings-btn:hover { background: var(--hover); color: var(--text); }
    .workspace { flex: 1; min-width: 0; display: flex; flex-direction: column; height: 100%; position: relative; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; background: var(--bg); }
    .header-left, .header-right { display: flex; align-items: center; gap: 6px; }
    .model-select { border: 0; background: transparent; color: var(--text); border-radius: 8px; padding: 6px 8px; font: inherit; font-size: 15px; font-weight: 600; letter-spacing: -0.01em; cursor: pointer; }
    .model-select:hover { background: var(--hover); }
    main { flex: 1; overflow-y: auto; padding: 18px 20px 120px; }
    .column { max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; }
    .empty { min-height: 54vh; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; gap: 24px; padding: 24px 0; }
    .empty-mark { width: 34px; height: 34px; border-radius: 10px; background: var(--composer-bg); border: 0.5px solid var(--border); display: inline-flex; align-items: center; justify-content: center; font-size: 15px; color: var(--text); }
    .empty h1 { margin: 0; font-size: 26px; font-weight: 600; letter-spacing: -0.025em; }
    .starters { width: 100%; max-width: 580px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .chip { text-align: left; border: 0.5px solid var(--border); background: var(--surface); color: var(--text); border-radius: 14px; padding: 13px 15px; font: inherit; font-size: 13.5px; line-height: 1.4; cursor: pointer; transition: background 0.14s, border-color 0.14s; }
    .chip:hover { background: var(--hover); }
    .msg { display: flex; flex-direction: column; gap: 8px; }
    .msg-user { align-items: flex-end; }
    .msg-user .bubble { max-width: 78%; background: var(--user-bg); color: var(--user-fg); padding: 10px 16px; border-radius: 20px; font-size: 15px; line-height: 1.5; white-space: pre-wrap; }
    .msg-assistant { align-items: stretch; }
    .tool-summary { font-size: 13px; color: var(--text-secondary); }
    .tool-summary summary { cursor: pointer; list-style: none; display: inline-flex; align-items: center; gap: 6px; padding: 2px 0; user-select: none; }
    .tool-summary summary::-webkit-details-marker { display: none; }
    .tool-summary summary::after { content: "›"; font-size: 14px; color: var(--text-tertiary); transition: transform 0.15s; }
    .tool-summary[open] summary::after { transform: rotate(90deg); }
    .tool-summary ul { margin: 6px 0 4px; padding-left: 16px; color: var(--text-tertiary); font-size: 12.5px; line-height: 1.55; }
    .status-line { font-size: 13px; color: var(--text-tertiary); }
    .surface { width: 100%; font-size: 15px; line-height: 1.65; }
    .surface img { max-width: 100%; }
    .surface[data-plain] > * { margin: .65em 0 0; }
    .surface[data-plain] > :first-child { margin-top: 0; }
    .surface[data-plain] h1, .surface[data-plain] h2 { font-size: 1.25em; line-height: 1.35; }
    .surface[data-plain] blockquote { padding-inline-start: 12px; border-inline-start: 2px solid var(--border); color: var(--text-secondary); }
    .surface[data-plain] pre { background: var(--bg-subtle); border-radius: 12px; overflow: auto; padding: 12px; }
    .surface[data-plain] code { background: var(--bg-subtle); padding: 2px 5px; border-radius: 5px; }
    .surface:empty, .status-line:empty { display:none; }
    .surface button { font: inherit; cursor: pointer; }
    .msg-footer { display: flex; align-items: center; gap: 4px; margin-top: 2px; }
    .msg-footer details { display: inline-block; }
    .msg-footer summary { list-style: none; cursor: pointer; border-radius: 8px; padding: 4px 8px; font-size: 12px; color: var(--text-tertiary); }
    .msg-footer summary::-webkit-details-marker { display: none; }
    .msg-footer summary:hover { background: var(--hover); color: var(--text); }
    .msg-footer pre { margin: 8px 0 0; padding: 12px; border-radius: 12px; background: var(--bg-subtle); border: 0.5px solid var(--border); color: var(--text-secondary); font-size: 12px; max-height: 240px; overflow: auto; white-space: pre-wrap; word-break: break-word; }
    .composer-wrap { position: sticky; bottom: 0; padding: 0 20px 20px; pointer-events: none; background: linear-gradient(to top, var(--bg) 68%, transparent); }
    .composer { pointer-events: auto; max-width: 720px; margin: 0 auto; display: flex; align-items: flex-end; gap: 8px; padding: 8px 10px 8px 18px; border-radius: 26px; background: var(--composer-bg); border: 0.5px solid var(--border); box-shadow: var(--shadow-pill); }
    .composer textarea { flex: 1; resize: none; border: 0; background: transparent; color: var(--text); font: inherit; font-size: 15px; line-height: 1.45; min-height: 26px; max-height: 140px; padding: 4px 0; }
    .composer textarea::placeholder { color: var(--text-tertiary); }
    .composer textarea:focus { outline: none; }
    .send-circle { width: 34px; height: 34px; flex-shrink: 0; border: 0; border-radius: 50%; background: var(--accent-bg); color: var(--accent-fg); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; font-size: 16px; font-weight: 600; transition: opacity 0.14s; }
    .send-circle:disabled { opacity: 0.28; cursor: default; }
    .drawer { position: fixed; top: 54px; right: 18px; width: 316px; background: var(--surface); border: 0.5px solid var(--border); border-radius: 16px; padding: 16px; box-shadow: 0 14px 36px rgba(0, 0, 0, 0.18); display: none; flex-direction: column; gap: 12px; z-index: 25; }
    .drawer.open { display: flex; }
    .drawer h3 { margin: 0; font-size: 14px; font-weight: 600; }
    .drawer label { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--text-secondary); }
    .drawer input { padding: 8px 10px; border-radius: 10px; border: 0.5px solid var(--border); background: var(--bg); color: var(--text); font: inherit; font-size: 13px; }
    .drawer p { margin: 0; font-size: 11.5px; color: var(--text-tertiary); line-height: 1.45; }
    @media (max-width: 720px) {
      aside.sidebar { position: fixed; inset: 0 auto 0 0; z-index: 20; box-shadow: 4px 0 24px rgba(0, 0, 0, 0.14); }
      .starters { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="app">
    <aside id="sidebar" class="sidebar">
      <div class="sidebar-top">
        <span class="sidebar-brand">IUIChat</span>
        <button id="new-chat-btn" class="icon-btn" type="button" title="New chat" aria-label="New chat">✎</button>
      </div>
      <div id="session-list" class="session-list"></div>
      <div class="sidebar-footer">
        <button id="sidebar-settings-btn" class="sidebar-settings-btn" type="button">⚙ Connection Settings</button>
      </div>
    </aside>
    <div class="workspace">
      <header>
        <div class="header-left">
          <button id="toggle-sidebar-btn" class="icon-btn" type="button" aria-label="Toggle sidebar">☰</button>
          <select id="model-select" class="model-select" aria-label="Select model"></select>
        </div>
        <div class="header-right">
          <button id="settings-btn" class="icon-btn" type="button" title="Settings" aria-label="Settings">⚙</button>
        </div>
      </header>
      <div id="settings-drawer" class="drawer" role="dialog" aria-label="Connection Settings">
        <h3>Connection Settings</h3>
        <label>API Key (kept in memory only)
          <input id="cfg-key" type="password" placeholder="Optional LLM_API_KEY override" autocomplete="off" />
        </label>
        <label>Base URL
          <input id="cfg-base" type="text" placeholder="https://api.deepseek.com/v1" />
        </label>
        <label>Model Override
          <input id="cfg-model" type="text" placeholder="deepseek-chat" />
        </label>
        <p>Leave API Key blank to use server configuration, Local Ollama, or Demo mode.</p>
      </div>
      <main id="scroll-area">
        <div id="thread" class="column"></div>
      </main>
      <div class="composer-wrap">
        <form id="composer-form" class="composer">
          <textarea id="prompt-input" rows="1" placeholder="Ask anything"></textarea>
          <button id="send-btn" class="send-circle" type="submit" aria-label="Send">↑</button>
        </form>
      </div>
    </div>
  </div>
  <script>
    const STARTERS = ${startersJson};
    const initialHealth = ${initialHealthJson};
    let modelsData = ${initialModelsJson};
    let sessions = [];
    let activeSessionId = null;
    let messages = [];
    let chineseExamples = (navigator.language || "").toLowerCase().startsWith("zh");
    let activeAbort = null;
    const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

    const sidebarEl = document.getElementById("sidebar");
    const sessionListEl = document.getElementById("session-list");
    const modelSelectEl = document.getElementById("model-select");
    const threadEl = document.getElementById("thread");
    const scrollArea = document.getElementById("scroll-area");
    const promptInput = document.getElementById("prompt-input");
    const sendBtn = document.getElementById("send-btn");
    const settingsDrawer = document.getElementById("settings-drawer");
    const cfgKey = document.getElementById("cfg-key");
    const cfgBase = document.getElementById("cfg-base");
    const cfgModel = document.getElementById("cfg-model");

    if (initialHealth.baseUrl) cfgBase.value = initialHealth.baseUrl;

    function populateModels() {
      modelSelectEl.innerHTML = "";
      for (const m of (modelsData.models || [])) {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = m.label;
        modelSelectEl.appendChild(opt);
      }
      modelSelectEl.value = modelsData.defaultModelId || "demo-stream";
    }
    populateModels();
    modelSelectEl.addEventListener("change", () => { if (!messages.length) renderThread(); });

    document.getElementById("toggle-sidebar-btn").addEventListener("click", () => sidebarEl.classList.toggle("collapsed"));
    document.getElementById("settings-btn").addEventListener("click", () => settingsDrawer.classList.toggle("open"));
    document.getElementById("sidebar-settings-btn").addEventListener("click", () => settingsDrawer.classList.toggle("open"));
    document.getElementById("new-chat-btn").addEventListener("click", () => {
      if (activeAbort) { activeAbort.abort(); activeAbort = null; }
      activeSessionId = null;
      messages = [];
      renderSessions();
      renderThread();
      promptInput.focus();
    });

    darkQuery.addEventListener("change", () => renderThread());

    async function refreshSessions() {
      try {
        const res = await fetch("/api/sessions");
        if (!res.ok) return;
        const data = await res.json();
        sessions = Array.isArray(data.sessions) ? data.sessions : [];
        renderSessions();
      } catch {}
    }

    async function selectSession(id) {
      if (activeAbort) { activeAbort.abort(); activeAbort = null; }
      try {
        const res = await fetch("/api/sessions/" + encodeURIComponent(id));
        if (!res.ok) return;
        const data = await res.json();
        if (!data.session) return;
        activeSessionId = data.session.id;
        if (data.session.modelId) modelSelectEl.value = data.session.modelId;
        messages = (data.session.messages || []).map((m) => ({ ...m, done: true, toolEvents: m.toolEvents || [] }));
        renderSessions();
        renderThread();
      } catch {}
    }

    async function deleteSession(id, ev) {
      ev.stopPropagation();
      try {
        await fetch("/api/sessions/" + encodeURIComponent(id), { method: "DELETE" });
        if (activeSessionId === id) {
          activeSessionId = null;
          messages = [];
          renderThread();
        }
        await refreshSessions();
      } catch {}
    }

    function renderSessions() {
      sessionListEl.innerHTML = "";
      if (sessions.length === 0) {
        const empty = document.createElement("div");
        empty.style.cssText = "padding:14px 10px;font-size:12.5px;color:var(--text-tertiary)";
        empty.textContent = "No conversations yet";
        sessionListEl.appendChild(empty);
        return;
      }
      for (const s of sessions) {
        const row = document.createElement("div");
        row.className = "session-item" + (s.id === activeSessionId ? " active" : "");
        row.addEventListener("click", () => selectSession(s.id));
        const meta = document.createElement("div");
        meta.className = "session-meta";
        const title = document.createElement("div");
        title.className = "session-title";
        title.textContent = s.title || "New Chat";
        meta.appendChild(title);
        if (s.preview) {
          const prev = document.createElement("div");
          prev.className = "session-preview";
          prev.textContent = s.preview;
          meta.appendChild(prev);
        }
        const del = document.createElement("button");
        del.className = "session-del";
        del.type = "button";
        del.title = "Delete";
        del.textContent = "×";
        del.addEventListener("click", (ev) => deleteSession(s.id, ev));
        row.appendChild(meta);
        row.appendChild(del);
        sessionListEl.appendChild(row);
      }
    }

    const visibleText = ${visibleAssistantText.toString()};
    const presenter = (${createPresenter.toString()})({
      scrollArea, darkQuery, handleAction, visibleAssistantText: visibleText, request: window.fetch.bind(window)
    });
    function renderPayloadToDom(target, payload, callback) {
      delete target.dataset.plain;
      return presenter.render(target, payload, callback);
    }

    function openExpandModal(sourceEl, kind) {
      const existing = document.getElementById("iui-expand-overlay");
      if (existing) existing.remove();
      const overlay = document.createElement("div");
      overlay.id = "iui-expand-overlay";
      overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.58);display:flex;align-items:center;justify-content:center;padding:24px;";
      const panel = document.createElement("div");
      panel.style.cssText = "background:var(--bg);color:var(--ink);border:1px solid var(--border);border-radius:16px;max-width:92vw;max-height:88vh;width:min(960px,92vw);overflow:auto;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,0.35);";
      const bar = document.createElement("div");
      bar.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;";
      const heading = document.createElement("strong");
      heading.textContent = kind === "table" ? "Expanded Table" : "Expanded Chart";
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.textContent = "×";
      closeBtn.setAttribute("aria-label", "Close");
      closeBtn.style.cssText = "border:1px solid var(--border);background:var(--surface);color:var(--ink);border-radius:8px;width:28px;height:28px;cursor:pointer;font-size:16px;";
      const close = () => overlay.remove();
      closeBtn.addEventListener("click", close);
      overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
      const clone = sourceEl.cloneNode(true);
      clone.querySelectorAll("[data-iui-expand]").forEach((b) => b.remove());
      bar.append(heading, closeBtn);
      panel.append(bar, clone);
      overlay.appendChild(panel);
      document.body.appendChild(overlay);
    }

    function openImageLightbox(src, alt) {
      try {
        const u = new URL(src, window.location.origin);
        if (u.protocol !== "https:" && u.protocol !== "http:") return;
        const existing = document.getElementById("iui-lightbox-overlay");
        if (existing) existing.remove();
        const overlay = document.createElement("div");
        overlay.id = "iui-lightbox-overlay";
        overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.82);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;gap:12px;";
        const img = document.createElement("img");
        img.src = u.toString();
        img.alt = typeof alt === "string" ? alt : "";
        img.style.cssText = "max-width:92vw;max-height:82vh;border-radius:12px;object-fit:contain;";
        overlay.appendChild(img);
        if (typeof alt === "string" && alt.trim()) {
          const cap = document.createElement("div");
          cap.textContent = alt.trim();
          cap.style.cssText = "color:#f4f4f5;font-size:13px;max-width:80vw;text-align:center;";
          overlay.appendChild(cap);
        }
        overlay.addEventListener("click", () => overlay.remove());
        document.body.appendChild(overlay);
      } catch {}
    }

    function handleAction(action) {
      if (!action || typeof action !== "object") return;
      const payload = action.payload || {};
      if (action.type === "open_url" && typeof payload.url === "string") {
        try {
          const u = new URL(payload.url, window.location.origin);
          if (u.protocol === "https:" || u.protocol === "http:") window.open(u.toString(), "_blank", "noopener,noreferrer");
        } catch {}
      } else if (action.type === "continue_conversation" && typeof payload.message === "string" && payload.message.trim()) {
        const ctx = (payload.context && typeof payload.context === "object") ? payload.context : undefined;
        sendMessage(payload.message.trim(), ctx);
      } else if (action.type === "copy_text" && typeof payload.text === "string" && payload.text.trim()) {
        navigator.clipboard?.writeText(payload.text).catch(() => {});
      } else if (action.type === "open_image_lightbox" && typeof payload.src === "string" && payload.src.trim()) {
        openImageLightbox(payload.src.trim(), payload.alt);
      }
    }

    threadEl.addEventListener("click", (ev) => {
      const expandBtn = ev.target.closest("[data-iui-expand]");
      if (expandBtn) {
        const target = expandBtn.closest('[data-iui="chart"],[data-iui="table"]');
        if (target) openExpandModal(target, expandBtn.dataset.iuiExpand);
        return;
      }
      const btn = ev.target.closest("[data-iui-action],[data-iui-cb]");
      if (!btn || btn.matches("input, textarea, select, details") || btn.disabled) return;
      const msgNode = btn.closest("[data-msg-id]");
      const msg = msgNode ? messages.find((m) => m.id === msgNode.dataset.msgId) : null;
      if (btn.dataset.iuiCb && msg && msg.uiProgram) {
        const cbId = Number(btn.dataset.iuiCb);
        const args = btn.dataset.iuiArgs ? JSON.parse(btn.dataset.iuiArgs) : [];
        const surface = msgNode.querySelector(".surface");
        if (surface) renderPayloadToDom(surface, msg.uiProgram, { id: cbId, args });
        return;
      }
      if (btn.dataset.iuiAction) {
        try { handleAction(JSON.parse(btn.dataset.iuiAction)); } catch {}
      }
    });

    const recentInput = new WeakMap();
    function editControl(ev) {
      const el = ev.target.closest("[data-iui-cb]");
      if (!el || (el.tagName !== "INPUT" && el.tagName !== "SELECT" && el.tagName !== "TEXTAREA")) return;
      const msgNode = el.closest("[data-msg-id]");
      const msg = msgNode ? messages.find((m) => m.id === msgNode.dataset.msgId) : null;
      if (!msg || !msg.uiProgram) return;
      const cbId = Number(el.dataset.iuiCb);
      const val = el.type === "range" ? Number(el.value) : (el.type === "checkbox" ? el.checked : el.value);
      if (ev.isComposing || el.disabled) return;
      if (ev.type === "change" && recentInput.get(el) === val) { recentInput.delete(el); return; }
      if (ev.type === "input") recentInput.set(el, val);
      const surface = msgNode.querySelector(".surface");
      if (surface) renderPayloadToDom(surface, msg.uiProgram, { id: cbId, args: [val] });
    }
    threadEl.addEventListener("input", editControl);
    threadEl.addEventListener("change", editControl);

    threadEl.addEventListener("toggle", (ev) => {
      const el = ev.target;
      if (!el || el.tagName !== "DETAILS" || !el.dataset.iuiCb) return;
      const msgNode = el.closest("[data-msg-id]");
      const msg = msgNode ? messages.find((m) => m.id === msgNode.dataset.msgId) : null;
      if (!msg || !msg.uiProgram) return;
      const surface = msgNode.querySelector(".surface");
      if (surface) renderPayloadToDom(surface, msg.uiProgram, { id: Number(el.dataset.iuiCb), args: [Boolean(el.open)] });
    }, true);

    function humanizeToolGroup(toolEvents, hasFinalContent) {
      const visible = (toolEvents || []).filter((t) => !(hasFinalContent && !t.ok && /^Unknown tool/i.test(t.summary || "")));
      if (visible.length === 0) return null;
      const running = visible.find((t) => t.running);
      if (running) return { label: running.summary || ("Checking " + running.name + "..."), items: visible };
      const counts = new Map();
      for (const t of visible) counts.set(t.name, (counts.get(t.name) || 0) + 1);
      const labels = [];
      const names = {
        get_weather: "Checked weather",
        search_places: "Looked up places",
        search_images: "Found images",
        search_wikipedia: "Checked Wikipedia",
        flyai_search_hotels: "Searched hotels",
        flyai_search_poi: "Searched places",
        flyai_search_flight: "Searched flights",
        flyai_search_domestic_train: "Searched trains",
      };
      for (const [k, count] of counts.entries()) {
        const base = names[k] || "Used tool";
        labels.push(count > 1 ? base + " (" + count + ")" : base);
      }
      return { label: labels.slice(0, 2).join(" & "), items: visible };
    }

    function buildToolSummaryNode(toolEvents, hasFinalContent) {
      const group = humanizeToolGroup(toolEvents, hasFinalContent);
      if (!group) return null;
      const details = document.createElement("details");
      details.className = "tool-summary";
      const summary = document.createElement("summary");
      summary.textContent = group.label;
      details.appendChild(summary);
      const list = document.createElement("ul");
      for (const t of group.items) {
        const li = document.createElement("li");
        li.textContent = (t.summary || t.name) + (t.running ? " …" : (t.ok ? "" : " (unavailable)"));
        list.appendChild(li);
      }
      details.appendChild(list);
      return details;
    }

    function renderThread(forceBottom=false) {
      const stick=forceBottom || presenter.nearBottom();
      if (messages.length === 0) {
        threadEl.replaceChildren();
        const empty = document.createElement("div");
        empty.className = "empty";
        const personal = chineseExamples && modelSelectEl.value === "demo-stream";
        const heading = document.createElement("h1");
        heading.textContent = personal ? "今天想做什么？" : "What can I help with?";
        empty.appendChild(heading);
        const grid = document.createElement("div");
        grid.className = "starters";
        for (const s of STARTERS) {
          if ((s.language === "zh") !== personal) continue;
          const b = document.createElement("button");
          b.type = "button";
          b.className = "chip";
          b.textContent = s.label;
          b.addEventListener("click", () => sendMessage(s.prompt));
          grid.appendChild(b);
        }
        empty.appendChild(grid);
        if (modelSelectEl.value === "demo-stream") {
          const language = document.createElement("button");
          language.type = "button";
          language.className = "icon-btn";
          language.style.cssText = "width:auto;min-height:44px;padding:0 14px;";
          language.textContent = personal ? "English examples" : "中文示例";
          language.addEventListener("click", () => { chineseExamples = !chineseExamples; renderThread(); });
          empty.appendChild(language);
        }
        threadEl.appendChild(empty);
        return;
      }
      const keep = new Set();
      for (const m of messages) {
        const node = presenter.row(m,threadEl);
        keep.add(node);
        if (node.dataset.settled==="yes" && node.dataset.dark===String(darkQuery.matches)) continue;
        node.dataset.dark=String(darkQuery.matches);
        node.dataset.settled=(m.role==="user" || m.done)?"yes":"no";
        for(const child of Array.from(node.children)) if(!child.classList.contains("surface")) child.remove();
        if (m.role === "user") {
          const b = document.createElement("div");
          b.className = "bubble";
          b.textContent = m.content;
          node.appendChild(b);
        } else {
          const toolNode = buildToolSummaryNode(m.toolEvents, Boolean(m.done && (m.uiProgram || m.content)));
          const prior=node.querySelector(".surface");
          if (toolNode) node.insertBefore(toolNode,prior);
          if (m.status) {
            const st = document.createElement("div");
            st.className = "status-line";
            st.textContent = m.status;
            node.insertBefore(st,prior);
          }
          const surface = prior || document.createElement("div");
          surface.className = "surface";
          if (!prior) node.appendChild(surface);
          if (m.uiProgram) {
            renderPayloadToDom(surface, m.uiProgram);
          } else {
            presenter.plain(surface, m.content, m.done);
          }
          if (m.done && m.content) {
            const footer = document.createElement("div");
            footer.className = "msg-footer";
            const copyBtn = document.createElement("button");
            copyBtn.type = "button";
            copyBtn.className = "icon-btn";
            copyBtn.title = "Copy";
            copyBtn.textContent = "⧉";
            copyBtn.addEventListener("click", () => navigator.clipboard?.writeText(m.uiProgram?.fallbackMarkdown || m.content));
            footer.appendChild(copyBtn);
            const det = document.createElement("details");
            det.innerHTML = "<summary>&lt;/&gt;</summary>";
            const pre = document.createElement("pre");
            pre.textContent = m.content;
            det.appendChild(pre);
            footer.appendChild(det);
            node.appendChild(footer);
          }
        }
      }
      for(const stale of Array.from(threadEl.children))if(!keep.has(stale))stale.remove();
      presenter.follow(stick);
    }

    function setBusyUi(running) {
      sendBtn.textContent = running ? "■" : "↑";
      sendBtn.type = running ? "button" : "submit";
      sendBtn.setAttribute("aria-label", running ? "Stop" : "Send");
    }

    sendBtn.addEventListener("click", () => {
      if (activeAbort) {
        activeAbort.abort();
        activeAbort = null;
        setBusyUi(false);
        setTimeout(refreshSessions, 250);
      }
    });

    async function sendMessage(text, context) {
      if (activeAbort || !text.trim()) return;
      settingsDrawer.classList.remove("open");

      if (!activeSessionId) {
        const createRes = await fetch("/api/sessions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ modelId: modelSelectEl.value }),
        });
        if (!createRes.ok) return;
        const created = await createRes.json();
        activeSessionId = created.session.id;
      }

      const userMsg = { id: "u-" + Date.now(), role: "user", content: text.trim() };
      const assistantMsg = { id: "a-" + Date.now(), role: "assistant", content: "", status: "Thinking…", uiProgram: null, toolEvents: [], done: false };
      messages.push(userMsg, assistantMsg);
      renderThread(true);

      const controller = new AbortController();
      activeAbort = controller;
      setBusyUi(true);

      const msgEl = () => threadEl.querySelector('[data-msg-id="' + assistantMsg.id + '"]');
      try {
        const body = { content: text.trim(), modelId: modelSelectEl.value };
        if (context && typeof context === "object" && Object.keys(context).length > 0) body.context = context;
        if (cfgKey.value.trim()) body.apiKey = cfgKey.value.trim();
        if (cfgBase.value.trim()) body.baseUrl = cfgBase.value.trim();
        if (cfgModel.value.trim()) body.model = cfgModel.value.trim();

        const res = await fetch("/api/sessions/" + encodeURIComponent(activeSessionId) + "/messages", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || ("Server returned HTTP " + res.status));
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let nl = buf.indexOf("\\n");
          while (nl !== -1) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            nl = buf.indexOf("\\n");
            if (!line.startsWith("data: ")) continue;
            const ev = JSON.parse(line.slice(6));
            const follow=presenter.nearBottom();
            const el = msgEl();
            if (ev.type === "tool_start") {
              assistantMsg.toolEvents.push({ toolId: ev.toolId, name: ev.name, summary: ev.summary, ok: true, running: true });
              renderThread();
            } else if (ev.type === "tool_end") {
              const existing = assistantMsg.toolEvents.find((t) => t.toolId === ev.toolId);
              if (existing) {
                existing.ok = Boolean(ev.ok);
                existing.summary = ev.summary;
                existing.running = false;
              } else {
                assistantMsg.toolEvents.push({ toolId: ev.toolId, name: ev.name, ok: Boolean(ev.ok), summary: ev.summary, running: false });
              }
              renderThread();
            } else if (ev.type === "status") {
              assistantMsg.status = ev.text;
              const st = el && el.querySelector(".status-line");
              if (st) st.textContent = ev.text;
            } else if (ev.type === "text_delta") {
              assistantMsg.content += ev.delta;
              if (!assistantMsg.uiProgram) {
                const sf = el && el.querySelector(".surface");
                if (sf) presenter.plain(sf, assistantMsg.content);
              }
            } else if (ev.type === "ui_program" && ev.uiProgram) {
              if (ev.messageId) assistantMsg.id = ev.messageId;
              assistantMsg.uiProgram = ev.uiProgram;
              assistantMsg.status = "";
              if (el) {
                el.dataset.msgId = assistantMsg.id;
                const st = el.querySelector(".status-line");
                if (st) st.textContent = "";
                const sf = el.querySelector(".surface");
                if (sf) renderPayloadToDom(sf, ev.uiProgram);
              }
            } else if (ev.type === "done") {
              if (ev.messageId) assistantMsg.id = ev.messageId;
              assistantMsg.content = ev.content || assistantMsg.content;
              assistantMsg.uiProgram = ev.uiProgram || null;
              if (Array.isArray(ev.toolEvents)) assistantMsg.toolEvents = ev.toolEvents;
              assistantMsg.status = "";
              assistantMsg.done = true;
              renderThread();
            } else if (ev.type === "error") {
              if (!assistantMsg.uiProgram) assistantMsg.content=visibleText(assistantMsg.content);
              assistantMsg.status = "Error: " + ev.message;
              assistantMsg.done = true;
              renderThread();
            }
            presenter.follow(follow);
          }
        }
      } catch (err) {
        if (err && err.name === "AbortError") {
          assistantMsg.status = "";
        } else {
          assistantMsg.status = "Error: " + (err && err.message ? err.message : String(err));
        }
        if(!assistantMsg.uiProgram)assistantMsg.content=visibleText(assistantMsg.content);
        assistantMsg.done = true;
        renderThread();
      } finally {
        if (activeAbort === controller) activeAbort = null;
        setBusyUi(false);
        await refreshSessions();
        promptInput.focus();
      }
    }

    document.getElementById("composer-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (activeAbort) return;
      const val = promptInput.value.trim();
      if (!val) return;
      promptInput.value = "";
      sendMessage(val);
    });
    promptInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        if (!activeAbort) document.getElementById("composer-form").requestSubmit();
      }
    });

    renderThread();
    refreshSessions();
  </script>
</body>
</html>`;
}
