// Embedded by the standalone Playground. Everything in this closure is
// browser-native. Only renderer output can enter a template as HTML.
export function createPresenter({ scrollArea, darkQuery, handleAction, visibleAssistantText, request }) {
  const rows = new WeakMap();
  const surfaces = new WeakMap();
  const fingerprints = new WeakMap();
  const nearBottom = () => scrollArea.scrollHeight - scrollArea.clientHeight - scrollArea.scrollTop < 72;
  const follow = (enabled) => {
    if (enabled) scrollArea.scrollTop = scrollArea.scrollHeight;
  };

  function patch(parent, proposed, protect) {
    const count = proposed.childNodes.length;
    for (let index = 0; index < count; index++) {
      const next = proposed.childNodes[index],
        old = parent.childNodes[index];
      if (!old) {
        parent.appendChild(next.cloneNode(true));
        continue;
      }
      if (
        old.nodeName !== next.nodeName ||
        old.nodeType !== next.nodeType ||
        (old.nodeType === 1 &&
          ["data-iui", "data-iui-cb", "data-chart-id", "type"].some((k) => old.getAttribute(k) !== next.getAttribute(k)))
      ) {
        old.replaceWith(next.cloneNode(true));
        continue;
      }
      if (old.nodeType === 3) {
        if (old.nodeValue !== next.nodeValue) old.nodeValue = next.nodeValue;
        continue;
      }
      if (old.nodeType !== 1) continue;
      const field = old.matches("input,textarea,select");
      const keep =
        field && (protect || (old === document.activeElement && old.type !== "range" && old.type !== "checkbox"));
      const disclosure = old.matches('details[data-iui="chart-values"]');
      for (const a of Array.from(old.attributes)) {
        if (disclosure && a.name === "open") continue;
        if (!next.hasAttribute(a.name) && !(keep && (a.name === "value" || a.name === "checked")))
          old.removeAttribute(a.name);
      }
      for (const a of Array.from(next.attributes)) {
        if (keep && (a.name === "value" || a.name === "checked")) continue;
        if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
      }
      if (keep) continue;
      patch(old, next, protect);
      if (field) {
        if (old.type === "checkbox") old.checked = next.checked;
        else if (old.value !== next.value) old.value = next.value;
      }
    }
    while (parent.childNodes.length > count) parent.lastChild.remove();
  }

  // Retain the rendered surface and serialize its requests. This ensures a
  // small definition delta cannot overtake the earlier frame that owns it.
  function render(target, payload, callback) {
    const theme = darkQuery.matches ? "dark" : "light";
    let state = surfaces.get(target);
    if (!state) {
      state = { latest: 0, tail: Promise.resolve(), failed: false };
      surfaces.set(target, state);
    }
    if (
      !callback &&
      state.last === payload.programId &&
      state.generation === payload.generation &&
      state.theme === theme &&
      !state.failed
    )
      return state.tail;
    const order = ++state.latest;
    state.last = payload.programId;
    state.generation = payload.generation;
    state.theme = theme;
    state.tail = state.tail
      .then(async () => {
        if (!target.isConnected || surfaces.get(target) !== state) return;
        const res = await request("/api/render-html", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ uiProgram: payload, theme, callbackId: callback?.id, args: callback?.args }),
        });
        if (!res.ok) throw new Error("Preview unavailable");
        const data = await res.json();
        if (!target.isConnected || surfaces.get(target) !== state) return;
        const stick = nearBottom();
        if (data.html) {
          const template = document.createElement("template");
          template.innerHTML = data.html;
          if (!template.content.querySelector('[data-iui="surface-empty"]') || !target.hasChildNodes()) {
            patch(target, template.content, order !== state.latest);
          }
        }
        state.failed = false;
        if (data.error?.code === "CALLBACK_NOT_FOUND") {
          const notice = document.createElement("span");
          notice.className = "status-line";
          notice.setAttribute("role", "status");
          notice.textContent = "Content refreshed. Try again.";
          target.appendChild(notice);
        }
        follow(stick);
        if (Array.isArray(data.emittedActions)) for (const action of data.emittedActions) handleAction(action);
      })
      .catch(() => {
        state.failed = true;
        if (!target.hasChildNodes() && payload.fallbackMarkdown) target.textContent = payload.fallbackMarkdown;
      });
    return state.tail;
  }

  function plain(target, source, complete = false) {
    surfaces.delete(target);
    const visible = visibleAssistantText(source, complete);
    if (visible === fingerprints.get(target) && target.dataset.plain === "yes") return;
    fingerprints.set(target, visible);
    target.dataset.plain = "yes";
    const fragment = document.createDocumentFragment();
    let fence = null;
    for (const raw of visible.split("\n")) {
      if (fence) {
        if (raw.trimStart().startsWith(fence.marker)) fence = null;
        else fence.element.textContent += raw + "\n";
        continue;
      }
      const opening = /^\s*(\x60{3,}|~{3,})/.exec(raw);
      if (opening) {
        const pre = document.createElement("pre");
        fragment.appendChild(pre);
        fence = { marker: opening[1], element: pre };
        continue;
      }
      if (!raw.trim()) continue;
      const title = /^(#{1,4})\s+/.exec(raw),
        quote = /^>\s?/.exec(raw);
      const block = document.createElement(title ? "h" + title[1].length : quote ? "blockquote" : "p");
      const content = raw.slice((title?.[0] ?? quote?.[0] ?? "").length).replace(/^[-*]\s+/, "• ");
      let start = 0;
      for (const m of content.matchAll(/\*\*([^*\n]+)\*\*|\x60([^\x60]+)\x60/g)) {
        block.append(content.slice(start, m.index));
        const inline = document.createElement(m[1] ? "strong" : "code");
        inline.textContent = m[1] ?? m[2];
        block.append(inline);
        start = m.index + m[0].length;
      }
      block.append(content.slice(start));
      fragment.append(block);
    }
    patch(target, fragment, false);
  }

  function row(message, thread) {
    let node = rows.get(message);
    if (!node) {
      node = document.createElement("div");
      rows.set(message, node);
      node.className = "msg msg-" + message.role;
      thread.appendChild(node);
    }
    node.dataset.msgId = message.id;
    return node;
  }
  return { row, plain, render, nearBottom, follow };
}
