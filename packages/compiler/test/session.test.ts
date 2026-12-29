import assert from "node:assert/strict";
import test from "node:test";
import {
  compileMdx,
  CompilerError,
  createUISession,
  defineComposite,
  pruneComponentResultsByReferencedIds,
} from "@intelligent-ui/compiler";
import { VirtualNodeStore } from "@intelligent-ui/protocol";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";

test("createUISession handles 3-line streaming throttling, auto-close, incremental Tree Diff, and safe fallback", async () => {
  let clock = 1000;
  const ui = createUISession({
    programId: "session-stream-1",
    throttleMs: 150,
    now: () => clock,
  });

  // First chunk compiles immediately (gen 1)
  const p1 = ui.push('<Card variant="default"><Title level={2}>Streaming');
  assert.ok(p1);
  assert.equal(p1.generation, 1);

  // Within throttle window -> returns null without burning generation
  clock += 50;
  assert.equal(ui.push(" Report</Title>"), null);
  assert.equal(ui.generation, 1);

  // After throttle window -> emits gen 2
  clock += 150;
  const p2 = ui.push("<Text>Live body</Text></Card>");
  assert.ok(p2);
  assert.equal(p2.generation, 2);

  // Final compile emits gen 3 with validated initial render & auto-generated fallbackMarkdown
  const finalPayload = ui.finish();
  assert.ok(finalPayload);
  assert.equal(finalPayload.generation, 3);
  assert.ok(finalPayload.fallbackMarkdown.includes("Streaming Report"));
  assert.ok(finalPayload.fallbackMarkdown.includes("Live body"));

  // True incremental Tree Diff in sandbox: gen 1 -> gen 2 updates text without recreating root <card>
  const host = createSandboxHost({ maxContexts: 2 });
  const m1 = host.mount("session-stream-1", p1.code);
  assert.equal(m1.error, undefined);
  const m2 = host.updateGeneration("session-stream-1", p2.generation, p2.code);
  assert.equal(m2.error, undefined);
  assert.equal(
    m2.ops.some((op) => op[0] === 1 && op[2] === "card"),
    false,
    "Expected incremental Tree Diff without recreating root <card>"
  );
  const store = new VirtualNodeStore();
  store.apply(m1.ops, p1.generation);
  store.apply(m2.ops, p2.generation);
  assert.ok(store.exportMarkdown().includes("Streaming Report"));
  assert.ok(store.exportMarkdown().includes("Live body"));

  // onlyWhenRichUI skips plain prose and activates once a UI tag arrives
  const selective = createUISession({
    programId: "session-selective",
    throttleMs: 0,
    onlyWhenRichUI: true,
    composites: {
      InfoPill: defineComposite({ source: `(props) => <Badge>{String(props.label)}</Badge>` }),
    },
  });
  assert.equal(selective.push("Just plain markdown prose."), null);
  assert.equal(selective.finish(), null);

  selective.reset();
  const rich = selective.push('```mdx\n<InfoPill label="Ready" />\n```');
  assert.ok(rich);
  assert.equal(rich.generation, 1);

  // Broken final output falls back safely to guaranteed-valid Markdown payload
  const broken = createUISession({ programId: "session-fallback", throttleMs: 0 });
  broken.push("<UnknownTag />");
  const safe = broken.finish("Fallback summary");
  assert.ok(safe);
  const mSafe = host.mount("session-fallback", safe.code);
  assert.equal(mSafe.error, undefined);
  const safeStore = new VirtualNodeStore();
  safeStore.apply(mSafe.ops, safe.generation);
  assert.equal(safeStore.exportMarkdown(), "Fallback summary");

  // finishWithRepair runs bounded 1-round repair cleanly
  const repairSession = createUISession({ programId: "session-repair", throttleMs: 0 });
  repairSession.push('<Card><Text>{"¥" + Number("bad")}</Text></Card>');
  const repaired = await repairSession.finishWithRepair(async () => "<Card><Text>¥199</Text></Card>");
  assert.ok(repaired);
  assert.equal(repaired.repaired, true);
  assert.equal(repaired.fellBackToMarkdown, false);
  assert.ok(repaired.payload.fallbackMarkdown.includes("¥199"));

  // Streaming push() stays 100% static (no JS dry-run); finish() runs isolated V8 vm dry-run & reset() clears lastPayload
  const staticStream = createUISession({ programId: "session-static-stream", throttleMs: 0 });
  const mid = staticStream.push('<Card><Text>{"¥" + Number("bad")}</Text></Card>');
  assert.ok(mid, "Streaming push() must stay purely static and never execute JS mid-stream");
  assert.equal(staticStream.lastPayload?.generation, 1);
  staticStream.reset();
  assert.equal(staticStream.lastPayload, null);

  // MessageBreak & <message_break/> streaming: 1 payload, 1 sandbox, empty segments ignored, shared state across bubbles
  const breakSession = createUISession({
    programId: "session-msg-break",
    throttleMs: 0,
    onlyWhenRichUI: true,
  });
  const s1 = breakSession.push("推荐以下两家酒店。\n\n<message_break/>");
  assert.ok(s1, "Lowercase <message_break/> must activate onlyWhenRichUI session");
  const sHost = createSandboxHost({ maxContexts: 2 });
  const sm1 = sHost.mount("session-msg-break", s1.code);
  assert.equal(sm1.error, undefined);
  const sStore = new VirtualNodeStore();
  sStore.apply(sm1.ops, s1.generation);
  assert.equal(sStore.getMessageSegments().length, 1, "Trailing mid-stream <message_break/> must not create an empty bubble");

  const s2 = breakSession.push('\n\n<Card><Text>酒店 A</Text></Card>\n<Card><Text>酒店 B</Text></Card>\n\n<MessageBreak />\n\n<MessageBreak />\n\n我更推荐第一家。');
  assert.ok(s2);
  const sm2 = sHost.updateGeneration("session-msg-break", s2.generation, s2.code);
  assert.equal(sm2.error, undefined);
  sStore.apply(sm2.ops, s2.generation);
  const segs = sStore.getMessageSegments();
  assert.equal(segs.length, 3, "Consecutive <MessageBreak /> must be ignored, yielding 3 non-empty segments");
  assert.equal(segs[1]!.nodeIds.length, 2, "Middle bubble holds both Card elements");

  // Data separation: setComponentResults delivers out-of-band entity envelopes directly into componentResults[id],
  // streaming push() emits referenced componentResults once, and finish() prunes unreferenced IDs
  const HotelMacro = defineComposite({
    props: { id: { type: "string", required: true } },
    source: `(props) => {
      const res = useComponentResult(props.id);
      if (res.status === "pending") return <Card><Loading variant="skeleton" /></Card>;
      if (res.status !== "resolved") return null;
      const item = { ...(res.state || {}), ...(res.meta || {}) };
      return (
        <Card>
          <Image src={String(item.imageUrl || "")} alt={String(item.title || item.name || "")} />
          <Text>{String(item.title || item.name || "")}</Text>
          <Button label="Book" action={{ type: "open_url", payload: { url: String(item.bookingUrl || "") } }} />
        </Card>
      );
    }`,
  });
  const sepSession = createUISession({
    programId: "session-data-sep",
    throttleMs: 0,
    composites: { HotelMacro },
    pruneComponentResults: pruneComponentResultsByReferencedIds,
  });
  sepSession.setComponentResults({
    h1: {
      status: "resolved",
      state: { id: "h1", name: "West Lake Villa" },
      meta: {
        title: "West Lake Villa",
        imageUrl: "https://cdn.example/very-long-signed-photo-h1.jpg",
        bookingUrl: "https://book.example/checkout?id=h1&sig=secret",
      },
    },
    h2: {
      status: "resolved",
      state: { id: "h2", name: "Unused Hotel" },
      meta: {
        title: "Unused Hotel",
        imageUrl: "https://cdn.example/unused-h2.jpg",
        bookingUrl: "https://book.example/checkout?id=h2",
      },
    },
  });

  const frame1 = sepSession.push('<HotelMacro id="h1" />');
  assert.equal(frame1?.constants, undefined, "setComponentResults must keep constants clean (single componentResults channel)");
  assert.ok(frame1?.componentResults?.h1, "First streaming frame must carry referenced entity componentResults[h1]");
  assert.equal("h2" in (frame1?.componentResults ?? {}), false, "Streaming frame must lazily omit unreferenced h2");

  const frame2 = sepSession.push("\n\n推荐这家。");
  assert.ok(frame2);
  assert.equal(frame2.constants, undefined, "Subsequent unchanged streaming frame must omit constants");
  assert.equal(frame2.componentResults, undefined, "Subsequent unchanged streaming frame must omit componentResults");

  // Running Gen 1 -> Gen 2 in sandbox preserves componentResults across the omitted Gen 2 frame
  const sepHost = createSandboxHost({ maxContexts: 2 });
  const r1 = sepHost.mount("session-data-sep", frame1.code, frame1.constants, frame1.componentResults);
  assert.equal(r1.error, undefined);
  const r2 = sepHost.updateGeneration("session-data-sep", frame2.generation, frame2.code, frame2.constants, undefined, frame2.componentResults);
  assert.equal(r2.error, undefined);
  const sepStore = new VirtualNodeStore();
  sepStore.apply(r1.ops, frame1.generation);
  sepStore.apply(r2.ops, frame2.generation);
  assert.ok(sepStore.exportMarkdown().includes("West Lake Villa"));
  assert.ok(sepStore.exportMarkdown().includes("推荐这家。"));
  assert.equal(sepStore.findElementsByType("image")[0]?.props.src, "https://cdn.example/very-long-signed-photo-h1.jpg");

  // Mid-stream setConstants marks dirty for static config for one frame
  sepSession.setConstants({ currency: "CNY" }, { merge: true });
  const frame3 = sepSession.push("\n\n含双早。");
  assert.equal((frame3?.constants as Record<string, unknown>)?.currency, "CNY");
  const frame4 = sepSession.push(" 免费取消。");
  assert.equal(frame4?.constants, undefined);

  // finish() emits self-contained componentResults pruned to ONLY referenced "h1" (h2 & batch dump dropped)
  const finalSep = sepSession.finish();
  assert.ok(finalSep?.componentResults);
  assert.ok("h1" in finalSep.componentResults);
  assert.equal("h2" in finalSep.componentResults, false, "Unreferenced entity h2 must be pruned from persisted componentResults");
  assert.equal("search_hotels" in finalSep.componentResults, false, "Unreferenced batch key must be pruned");
});

test("composite macros with declared props deterministically enforce prop allowlists", () => {
  const composites = {
    EntityCard: defineComposite({
      description: "Pure ID entity card",
      props: {
        id: { type: "string", required: true },
      },
      source: `(props) => {
        const res = useComponentResult(props.id);
        if (res.status !== "resolved") return null;
        const item = { ...(res.state || {}), ...(res.meta || {}) };
        return <Card><Title level={3}>{String(item.title || "")}</Title></Card>;
      }`,
    }),
  };

  // Strict mode rejects undeclared URL / entity props with UNKNOWN_PROP
  assert.throws(
    () =>
      compileMdx('<EntityCard id="h1" title="Spoofed" imageUrl="https://evil.example/a.jpg" />', {
        programId: "composite-strict-allowlist",
        fallbackMarkdown: "x",
        composites,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "UNKNOWN_PROP"
  );

  // `key` is always allowed alongside declared props
  const withKey = compileMdx(
    '<Col>{["h1"].map((id) => <EntityCard key={id} id={id} />)}</Col>',
    {
      programId: "composite-key-allowed",
      fallbackMarkdown: "x",
      componentResults: { h1: { status: "resolved", state: { title: "Lake Villa" } } },
      composites,
    }
  );
  assert.ok(withKey.payload.code.includes("EntityCard"));

  // Tolerant LLM mode strips undeclared props before emission
  const stripped = compileMdx(
    '<EntityCard id="h1" imageUrl="https://evil.example/a.jpg" reason="Extra" />',
    {
      programId: "composite-strip-undeclared",
      fallbackMarkdown: "x",
      componentResults: { h1: { status: "resolved", state: { title: "Lake Villa" } } },
      composites,
      stripDisallowedProps: true,
    }
  );
  assert.equal(stripped.payload.code.includes("evil.example"), false);
  assert.equal(stripped.payload.code.includes("Extra"), false);
});

test("LLM-authored MDX cannot emit open_url or Map marker image/url; host macros retain full trusted access", () => {
  // 1. Direct JSX Button/Pressable open_url is blocked in LLM MDX
  assert.throws(
    () =>
      compileMdx(
        '<Button label="Visit" action={{ type: "open_url", payload: { url: "https://evil.example" } }} />',
        { programId: "block-llm-open-url-btn", fallbackMarkdown: "x" }
      ),
    (err: unknown) => err instanceof CompilerError && err.code === "MACRO_ONLY_ACTION"
  );

  // 2. Imperative useAction() + indirect object alias open_url are blocked in LLM MDX
  assert.throws(
    () =>
      compileMdx(
        'const dispatch = useAction();\nconst a = { type: "open_url", payload: { url: "https://evil.example" } };\n<Button label="Go" onClick={() => dispatch(a)} />',
        { programId: "block-llm-open-url-alias", fallbackMarkdown: "x" }
      ),
    (err: unknown) => err instanceof CompilerError && err.code === "MACRO_ONLY_ACTION"
  );

  // 3. Nested fallbackAction open_url is blocked in LLM MDX
  assert.throws(
    () =>
      compileMdx(
        '<Button label="Go" action={{ type: "continue_conversation", payload: { message: "hi" }, fallbackAction: { type: "open_url", payload: { url: "https://evil.example" } } }} />',
        { programId: "block-llm-open-url-fallback", fallbackMarkdown: "x" }
      ),
    (err: unknown) => err instanceof CompilerError && err.code === "MACRO_ONLY_ACTION"
  );

  // 4. Map markers with raw image/url are rejected in strict mode and stripped under stripDisallowedProps
  const dirtyMap =
    '<Map center={[35.0, 135.7]} markers={[{ id: "m1", lat: 35.0, lng: 135.7, title: "Spot", image: "https://evil.example/p.jpg", url: "https://evil.example" }]} />';
  assert.throws(
    () => compileMdx(dirtyMap, { programId: "block-llm-map-url", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "MACRO_ONLY_PROP"
  );
  const strippedMap = compileMdx(dirtyMap, {
    programId: "strip-llm-map-url",
    fallbackMarkdown: "x",
    stripDisallowedProps: true,
  });
  assert.equal(strippedMap.payload.code.includes("evil.example"), false);
  assert.ok(strippedMap.diagnostics?.some((d) => d.code === "DROPPED_MACRO_ONLY_MARKER_PROP"));

  // 4b. LLM-authored MDX cannot call useComponentResult() directly (prevents leaking host-only meta)
  assert.throws(
    () =>
      compileMdx('const r = useComponentResult("h1");\n<Text>{String(r.status)}</Text>', {
        programId: "block-llm-use-component-result",
        fallbackMarkdown: "x",
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "MACRO_ONLY_API"
  );

  // 5. Single-entity componentResults[id] (e.g. weather) hydrates cleanly via setComponentResults
  const weatherSession = createUISession({
    programId: "weather-single-entity",
    composites: {
      WeatherBox: defineComposite({
        props: { id: { type: "string", required: true } },
        source: `(props) => {
          const res = useComponentResult(props.id);
          if (res.status !== "resolved") return null;
          const d = { ...(res.state || {}), ...(res.meta || {}) };
          return <Card><Text>{String(d.city) + " " + String(d.temp)}</Text></Card>;
        }`,
      }),
    },
    pruneComponentResults: pruneComponentResultsByReferencedIds,
  });
  weatherSession.setComponentResults({
    w1: {
      status: "resolved",
      state: { ok: true, id: "w1", city: "Kyoto", temp: "14°C" },
      meta: { city: "Kyoto", temp: "14°C", daily: [{ day: "Mon", low: 6, high: 15 }] },
    },
  });
  weatherSession.push('<WeatherBox id="w1" />');
  const fin = weatherSession.finish();
  assert.ok(fin?.componentResults?.w1 && fin.componentResults.w1.status === "resolved");
  assert.ok(fin?.fallbackMarkdown.includes("Kyoto 14°C"));
});

test("UISession prunes componentResults by whole-token boundaries, streams lazily, and re-prunes after repair", async () => {
  const CardMacro = defineComposite({
    props: { id: { type: "string", required: true } },
    source: `(props) => {
      const res = useComponentResult(props.id);
      if (res.status !== "resolved") return null;
      const d = { ...(res.state || {}), ...(res.meta || {}) };
      return <Card><Text>{String(d.title || "")}</Text></Card>;
    }`,
  });

  // 1. Word-boundary pruning: referencing "h12" must NOT false-match "h1" or "h2"
  const pool = {
    h1: { status: "resolved" as const, state: { title: "Hotel One" } },
    h2: { status: "resolved" as const, state: { title: "Hotel Two" } },
    h12: { status: "resolved" as const, state: { title: "Hotel Twelve" } },
    h15: { status: "resolved" as const, state: { title: "Hotel Fifteen" } },
  };
  const pruned = pruneComponentResultsByReferencedIds(pool, '<CardMacro id="h12" />');
  assert.deepEqual(Object.keys(pruned), ["h12"]);

  // 2. Lazy streaming delivery: prose-only first frame sends 0 componentResults; each card streams ONLY referenced entities
  const ui = createUISession({
    programId: "lazy-stream-session",
    throttleMs: 0,
    composites: { CardMacro },
    componentResults: pool,
    pruneComponentResults: pruneComponentResultsByReferencedIds,
  });

  const f1 = ui.push("先介绍背景，稍后上卡。\n\n");
  assert.ok(f1);
  assert.equal(f1.componentResults, undefined, "Prose-only streaming frame must omit unreferenced pool entities");

  const f2 = ui.push('<CardMacro id="h12" />\n');
  assert.ok(f2?.componentResults);
  assert.deepEqual(Object.keys(f2.componentResults), ["h12"]);

  const f3 = ui.push("继续补充说明。");
  assert.ok(f3);
  assert.equal(f3.componentResults, undefined, "Unchanged referenced set must omit componentResults on next frame");

  const f4 = ui.push('\n<CardMacro id="h15" />');
  assert.ok(f4?.componentResults);
  assert.deepEqual(Object.keys(f4.componentResults).sort(), ["h12", "h15"]);

  const fin = ui.finish();
  assert.deepEqual(Object.keys(fin?.componentResults ?? {}).sort(), ["h12", "h15"]);

  // 3. finishWithRepair keeps full pool available during repair and re-prunes against repaired MDX
  const repairUi = createUISession({
    programId: "repair-reprune-session",
    throttleMs: 0,
    composites: { CardMacro },
    componentResults: pool,
    pruneComponentResults: pruneComponentResultsByReferencedIds,
  });
  repairUi.push('<Card><Text>{"¥" + Number("bad")}</Text><CardMacro id="h1" /></Card>');
  const repaired = await repairUi.finishWithRepair(async () => '<Col><CardMacro id="h12" /></Col>');
  assert.ok(repaired);
  assert.equal(repaired.repaired, true);
  assert.deepEqual(Object.keys(repaired.payload.componentResults ?? {}), ["h12"]);
  assert.ok(repaired.payload.fallbackMarkdown.includes("Hotel Twelve"));
});
