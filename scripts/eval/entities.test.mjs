import assert from "node:assert/strict";
import test from "node:test";
import { createUISession } from "@intelligent-ui/compiler";
import { renderStoreToVNode, WebProgramSessionController } from "@intelligent-ui/web";
import { AGENT_COMPONENTS } from "../../examples/chat-agent/apps/server/src/openui/components.mjs";

function session(componentResults) {
  return createUISession({
    programId: "products", components: AGENT_COMPONENTS, throttleMs: 0, fallbackOnError: false,
    componentResults,
  });
}

function client(t) {
  const controller = new WebProgramSessionController("products");
  t.after(() => controller.unmount());
  return controller;
}

// Read in display order and click both targets through the Web renderer.
// Keep each card's content and actions together, independent of node IDs and wrappers.
async function observe(controller, step) {
  assert.ifError(step.error);
  assert.deepEqual(step.anomalies ?? [], []);
  const rawCards = [];
  const pending = [];
  renderStoreToVNode(controller.store, (_, props, ...children) => {
    const text = children.join("");
    switch (props?.["data-iui"]) {
      case "loading": return "pending";
      case "title": return text + " ";
      case "text": return props.style?.textDecoration === "line-through" ? "~~" + text + "~~" : text;
      case "image":
        props.onClick();
        assert.deepEqual(pending.at(-1), { kind: "action", action: { type: "open_image_lightbox", payload: { src: props.src, alt: props.alt } } });
        return "";
      case "button":
        assert.ok(!props.disabled && text.trim());
        props.onClick();
        return "";
      case "card":
        rawCards.push({ text: text.trim(), events: pending.splice(0) });
        return "";
      default: return text;
    }
  }, {
    onAction: (action) => pending.push({ kind: "action", action }),
    onCallback: (id, args) => pending.push({ kind: "callback", id, args }),
  });
  assert.deepEqual(pending, []);
  const cards = [];
  for (const card of rawCards) {
    const actions = [];
    for (const event of card.events) {
      if (event.kind === "action") {
        actions.push(event.action);
      } else {
        const cbStep = await controller.dispatchCallback(event.id, event.args);
        assert.ifError(cbStep.error);
        actions.push(...(cbStep.emittedActions ?? []));
      }
    }
    cards.push({ text: card.text, actions });
  }
  return cards;
}

test("ProductCard keeps price, photo and actions paired through reverse hydration, failure, replay and reordering", async (t) => {
  const h10 = {
    status: "resolved",
    state: {
      title: "Lake A",
      price: { amount: 899.5, currency: "CNY", original: 1299, unit: "/晚" },
      imageUrl: "https://cdn.example/a.jpg",
      bookingUrl: "https://book.example/a",
    },
  };
  const h2 = {
    status: "resolved",
    state: {
      title: "Lake B",
      price: { amount: "¥1,280", unit: "/晚" },
      renderAs: "leading",
      imageUrl: "https://cdn.example/b.jpg",
      bookingUrl: "https://book.example/b",
    },
  };
  const h3 = { status: "failed", code: "unavailable", retryable: false };
  const product = ({ state }, price) => ({
    text: state.title + " " + price,
    actions: [
      { type: "open_image_lightbox", payload: { src: state.imageUrl, alt: state.title } },
      { type: "open_url", payload: { url: state.bookingUrl } },
    ],
  });
  const a = product(h10, "¥899.50/晚~~¥1,299~~");
  const b = product(h2, "¥1,280/晚");
  const loading = { text: "pending", actions: [] };
  const pending = { status: "pending" };
  const ui = session({ h1: { status: "resolved", state: { title: "Unused" } }, h10: pending, h2: pending, h3: pending });
  const web = client(t);
  const first = ui.push('<Col><ProductCard id="h10" />');
  assert.deepEqual(first.componentResults, { h10: pending });
  assert.deepEqual(await observe(web, await web.load(first)), [loading]);
  const rest = ui.push('<ProductCard id="h3" /><ProductCard id="h2" /></Col>');
  assert.deepEqual(rest.componentResults, { h10: pending, h2: pending, h3: pending });
  assert.deepEqual(await observe(web, await web.load(rest)), [loading, loading, loading]);
  for (const [patch, expected] of [
    [{ h2 }, [loading, loading, b]],
    [{ h10 }, [a, loading, b]],
    [{ h3 }, [a, b]],
  ]) {
    ui.setComponentResults(patch);
    assert.deepEqual(await observe(web, await web.updateComponentResults(patch)), expected);
  }

  const full = session({ h10, h2, h3 });
  full.push(ui.source);
  const final = JSON.parse(JSON.stringify(ui.finish()));
  assert.deepEqual(final.componentResults, { h10, h2, h3 });
  assert.doesNotMatch(final.code, /cdn\.example|book\.example|Unused/);
  for (const [target, payload] of [[web, final], [client(t), final], [client(t), full.finish()]]) {
    assert.deepEqual(await observe(target, await target.load(payload)), [a, b]);
    assert.equal(target.store.exportMarkdown(), final.fallbackMarkdown);
  }
  ui.reset();
  const reversed = ui.push('<Col><ProductCard id="h2" /><ProductCard id="h10" /></Col>');
  assert.deepEqual(await observe(web, await web.load(reversed)), [b, a]);
});

test("ProductCard distinguishes an absent price, zero and an unquoted amount", async (t) => {
  const ui = session({
    a: { status: "resolved", state: { title: "Missing" } },
    b: { status: "resolved", state: { title: "Free", price: 0 } },
    c: { status: "resolved", state: { title: "Ask", price: { amount: "待询价", currency: "CNY" } } },
  });
  ui.push('<Col><ProductCard id="a" /><ProductCard id="b" /><ProductCard id="c" /></Col>');
  const web = client(t);
  assert.deepEqual(await observe(web, await web.load(ui.finish())), [
    { text: "Missing", actions: [] }, { text: "Free 0", actions: [] }, { text: "Ask 待询价", actions: [] },
  ]);
});
