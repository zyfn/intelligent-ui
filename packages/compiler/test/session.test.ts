import assert from "node:assert/strict";
import test from "node:test";
import {
  compileMdx,
  CompilerError,
  createUISession,
  defineComponent,
  generateSystemPromptSchema,
  pruneComponentResultsByAccessedIds,
} from "@intelligent-ui/compiler";
import { createHydratingPrimitiveWrappers } from "../../../examples/shared/components/index.mjs";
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
    components: {
      InfoPill: defineComponent({ source: `(props) => <Badge>{String(props.label)}</Badge>` }),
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
  // streaming push() deduplicates definitions & lazily emits referenced componentResults once, and finish() prunes by runtime accessedComponentResultIds
  const HotelCard = defineComponent({
    props: { id: { type: "string", required: true } },
    source: `(props) => {
      const res = useComponentResult(props.id);
      if (res.status === "pending") return <Card><Loading variant="skeleton" /></Card>;
      if (res.status !== "resolved") return null;
      const item = res.state || {};
      const dispatch = useAction();
      return (
        <Card>
          <Image src={String(item.imageUrl || "")} alt={String(item.title || item.name || "")} />
          <Text>{String(item.title || item.name || "")}</Text>
          <Button label="Book" onClick={() => dispatch({ type: "open_url", payload: { url: String(item.bookingUrl || "") } })} />
        </Card>
      );
    }`,
  });
  const sepSession = createUISession({
    programId: "session-data-sep",
    throttleMs: 0,
    components: { HotelCard },
  });
  sepSession.setComponentResults({
    h1: {
      status: "resolved",
      state: {
        id: "h1",
        title: "West Lake Villa",
        imageUrl: "https://cdn.example/very-long-signed-photo-h1.jpg",
        bookingUrl: "https://book.example/checkout?id=h1&sig=secret",
      },
    },
    h2: {
      status: "resolved",
      state: {
        id: "h2",
        title: "Unused Hotel",
        imageUrl: "https://cdn.example/unused-h2.jpg",
        bookingUrl: "https://book.example/checkout?id=h2",
      },
    },
  });

  const frame1 = sepSession.push('<HotelCard id="h1" />');
  assert.ok(frame1?.definitions?.HotelCard, "First streaming frame must ship compiled HotelCard definition");
  assert.ok(frame1?.componentResults?.h1, "First streaming frame must carry referenced entity componentResults[h1]");
  assert.equal("h2" in (frame1?.componentResults ?? {}), false, "Streaming frame must lazily omit unreferenced h2");

  const frame2 = sepSession.push("\n\n推荐这家。");
  assert.ok(frame2);
  assert.equal(frame2.definitions, undefined, "Subsequent streaming frame must deduplicate already-sent definitions");
  assert.equal(frame2.componentResults, undefined, "Subsequent unchanged streaming frame must omit componentResults");

  // Running Gen 1 -> Gen 2 in sandbox preserves definitions & componentResults across the omitted Gen 2 frame
  const sepHost = createSandboxHost({ maxContexts: 2 });
  const r1 = sepHost.mount("session-data-sep", frame1.code, frame1.definitions, frame1.componentResults);
  assert.equal(r1.error, undefined);
  const r2 = sepHost.updateGeneration("session-data-sep", frame2.generation, frame2.code, frame2.definitions, undefined, frame2.componentResults);
  assert.equal(r2.error, undefined);
  const sepStore = new VirtualNodeStore();
  sepStore.apply(r1.ops, frame1.generation);
  sepStore.apply(r2.ops, frame2.generation);
  assert.ok(sepStore.exportMarkdown().includes("West Lake Villa"));
  assert.ok(sepStore.exportMarkdown().includes("推荐这家。"));
  assert.equal(sepStore.findElementsByType("image")[0]?.props.src, "https://cdn.example/very-long-signed-photo-h1.jpg");

  // finish() emits self-contained definitions & componentResults pruned to ONLY runtime-accessed "h1"
  const finalSep = sepSession.finish();
  assert.ok(finalSep?.definitions?.HotelCard, "Final persisted payload must be self-contained with definitions");
  assert.ok(finalSep?.componentResults);
  assert.ok("h1" in finalSep.componentResults);
  assert.equal("h2" in finalSep.componentResults, false, "Unreferenced entity h2 must be pruned from persisted componentResults");
  assert.equal("search_hotels" in finalSep.componentResults, false, "Unreferenced batch key must be pruned");
});

test("host components with declared props deterministically enforce prop allowlists", () => {
  const components = {
    EntityCard: defineComponent({
      description: "Pure ID entity card",
      props: {
        id: { type: "string", required: true },
      },
      source: `(props) => {
        const res = useComponentResult(props.id);
        if (res.status !== "resolved") return null;
        const item = res.state || {};
        return <Card><Title level={3}>{String(item.title || "")}</Title></Card>;
      }`,
    }),
  };

  // Strict mode rejects undeclared URL / entity props with UNKNOWN_PROP
  assert.throws(
    () =>
      compileMdx('<EntityCard id="h1" title="Spoofed" imageUrl="https://evil.example/a.jpg" />', {
        programId: "component-strict-allowlist",
        fallbackMarkdown: "x",
        components,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "UNKNOWN_PROP"
  );

  // `key` is always allowed alongside declared props
  const withKey = compileMdx(
    '<Col>{["h1"].map((id) => <EntityCard key={id} id={id} />)}</Col>',
    {
      programId: "component-key-allowed",
      fallbackMarkdown: "x",
      componentResults: { h1: { status: "resolved", state: { title: "Lake Villa" } } },
      components,
    }
  );
  assert.ok(withKey.payload.code.includes("EntityCard"));
  assert.ok(withKey.payload.definitions?.EntityCard);

  // Tolerant LLM mode strips undeclared props before emission
  const stripped = compileMdx(
    '<EntityCard id="h1" imageUrl="https://evil.example/a.jpg" reason="Extra" />',
    {
      programId: "component-strip-undeclared",
      fallbackMarkdown: "x",
      componentResults: { h1: { status: "resolved", state: { title: "Lake Villa" } } },
      components,
      stripDisallowedProps: true,
    }
  );
  assert.equal(stripped.payload.code.includes("evil.example"), false);
  assert.equal(stripped.payload.code.includes("Extra"), false);
});

test("LLM-authored MDX cannot emit open_url or Map marker image/url; host components retain full trusted access", () => {
  // 1. Legacy declarative action prop on Button/Pressable is rejected with UNKNOWN_PROP
  assert.throws(
    () =>
      compileMdx(
        '<Button label="Visit" action={{ type: "issue_new_turn", payload: { message: "hi" } }} />',
        { programId: "block-legacy-action-prop", fallbackMarkdown: "x" }
      ),
    (err: unknown) => err instanceof CompilerError && err.code === "UNKNOWN_PROP"
  );

  // 2. Direct useAction() and indirect object alias open_url are blocked in LLM MDX
  assert.throws(
    () =>
      compileMdx(
        'const dispatch = useAction();\n<Button label="Visit" onClick={() => dispatch({ type: "open_url", payload: { url: "https://evil.example" } })} />',
        { programId: "block-llm-open-url-btn", fallbackMarkdown: "x" }
      ),
    (err: unknown) => err instanceof CompilerError && err.code === "INTERNAL_ACTION_DISALLOWED"
  );
  assert.throws(
    () =>
      compileMdx(
        'const dispatch = useAction();\nconst a = { type: "open_url", payload: { url: "https://evil.example" } };\n<Button label="Go" onClick={() => dispatch(a)} />',
        { programId: "block-llm-open-url-alias", fallbackMarkdown: "x" }
      ),
    (err: unknown) => err instanceof CompilerError && err.code === "INTERNAL_ACTION_DISALLOWED"
  );

  // 3. Nested fallbackAction open_url is blocked in LLM MDX
  assert.throws(
    () =>
      compileMdx(
        'const dispatch = useAction();\n<Button label="Go" onClick={() => dispatch({ type: "issue_new_turn", payload: { message: "hi" }, fallbackAction: { type: "open_url", payload: { url: "https://evil.example" } } })} />',
        { programId: "block-llm-open-url-fallback", fallbackMarkdown: "x" }
      ),
    (err: unknown) => err instanceof CompilerError && err.code === "INTERNAL_ACTION_DISALLOWED"
  );

  // 4. Map markers with raw image/url are rejected in strict mode and stripped under stripDisallowedProps
  const dirtyMap =
    '<Map center={[35.0, 135.7]} markers={[{ id: "m1", lat: 35.0, lng: 135.7, title: "Spot", image: "https://evil.example/p.jpg", url: "https://evil.example" }]} />';
  assert.throws(
    () => compileMdx(dirtyMap, { programId: "block-llm-map-url", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "INTERNAL_PROP_DISALLOWED"
  );
  const strippedMap = compileMdx(dirtyMap, {
    programId: "strip-llm-map-url",
    fallbackMarkdown: "x",
    stripDisallowedProps: true,
  });
  assert.equal(strippedMap.payload.code.includes("evil.example"), false);
  assert.ok(strippedMap.diagnostics?.some((d) => d.code === "DROPPED_INTERNAL_MARKER_PROP"));

  // 4b. LLM-authored MDX cannot call useComponentResult() directly (prevents leaking host-only meta)
  assert.throws(
    () =>
      compileMdx('const r = useComponentResult("h1");\n<Text>{String(r.status)}</Text>', {
        programId: "block-llm-use-component-result",
        fallbackMarkdown: "x",
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "INTERNAL_API_DISALLOWED"
  );

  // 5. Single-entity componentResults[id] (e.g. weather) hydrates cleanly via setComponentResults
  const weatherSession = createUISession({
    programId: "weather-single-entity",
    components: {
      WeatherBox: defineComponent({
        props: { id: { type: "string", required: true } },
        source: `(props) => {
          const res = useComponentResult(props.id);
          if (res.status !== "resolved") return null;
          const d = res.state || {};
          return <Card><Text>{String(d.city) + " " + String(d.temp)}</Text></Card>;
        }`,
      }),
    },
  });
  weatherSession.setComponentResults({
    w1: {
      status: "resolved",
      state: { id: "w1", city: "Kyoto", temp: "14°C", daily: [{ day: "Mon", low: 6, high: 15 }] },
    },
  });
  weatherSession.push('<WeatherBox id="w1" />');
  const fin = weatherSession.finish();
  assert.ok(fin?.componentResults?.w1 && fin.componentResults.w1.status === "resolved");
  assert.ok(fin?.fallbackMarkdown.includes("Kyoto 14°C"));
});

test("UISession prunes componentResults by runtime accessed IDs, streams lazily, and re-prunes after repair", async () => {
  const CardComp = defineComponent({
    props: { id: { type: "string", required: true } },
    source: `(props) => {
      const res = useComponentResult(props.id);
      if (res.status !== "resolved") return null;
      const d = res.state || {};
      return <Card><Text>{String(d.title || "")}</Text></Card>;
    }`,
  });

  // 1. Exact ID pruning: accessing "h12" must NOT match "h1" or "h2"
  const pool = {
    h1: { status: "resolved" as const, state: { title: "Hotel One" } },
    h2: { status: "resolved" as const, state: { title: "Hotel Two" } },
    h12: { status: "resolved" as const, state: { title: "Hotel Twelve" } },
    h15: { status: "resolved" as const, state: { title: "Hotel Fifteen" } },
  };
  const pruned = pruneComponentResultsByAccessedIds(pool, ["h12"]);
  assert.deepEqual(Object.keys(pruned ?? {}), ["h12"]);

  // 2. Lazy streaming delivery: prose-only first frame sends 0 componentResults; each card streams ONLY referenced entities
  const ui = createUISession({
    programId: "lazy-stream-session",
    throttleMs: 0,
    components: { CardComp },
    componentResults: pool,
  });

  const f1 = ui.push("先介绍背景，稍后上卡。\n\n");
  assert.ok(f1);
  assert.equal(f1.componentResults, undefined, "Prose-only streaming frame must omit unreferenced pool entities");

  const f2 = ui.push('<CardComp id="h12" />\n');
  assert.ok(f2?.componentResults);
  assert.deepEqual(Object.keys(f2.componentResults), ["h12"]);

  const f3 = ui.push("继续补充说明。");
  assert.ok(f3);
  assert.equal(f3.componentResults, undefined, "Unchanged referenced set must omit componentResults on next frame");

  const f4 = ui.push('\n<CardComp id="h15" />');
  assert.ok(f4?.componentResults);
  assert.deepEqual(Object.keys(f4.componentResults).sort(), ["h12", "h15"]);

  const fin = ui.finish();
  assert.deepEqual(Object.keys(fin?.componentResults ?? {}).sort(), ["h12", "h15"]);

  // 3. finishWithRepair keeps full pool available during repair and re-prunes against repaired MDX
  const repairUi = createUISession({
    programId: "repair-reprune-session",
    throttleMs: 0,
    components: { CardComp },
    componentResults: pool,
  });
  repairUi.push('<Card><Text>{"¥" + Number("bad")}</Text><CardComp id="h1" /></Card>');
  const repaired = await repairUi.finishWithRepair(async () => '<Col><CardComp id="h12" /></Col>');
  assert.ok(repaired);
  assert.equal(repaired.repaired, true);
  assert.deepEqual(Object.keys(repaired.payload.componentResults ?? {}), ["h12"]);
  assert.ok(repaired.payload.fallbackMarkdown.includes("Hotel Twelve"));
});

test("A2 same-name Map/Image wrappers hydrate via useComponentResults while blocking LLM imageUrl/src", () => {
  const wrappers = createHydratingPrimitiveWrappers(defineComponent);

  // LLM still cannot author imageUrl directly on Map markers (both raw primitive and A2 wrapper)
  for (const comps of [undefined, wrappers]) {
    assert.throws(
      () =>
        compileMdx(
          '<Map markers={[{ id: "p1", lat: 30.25, lng: 120.15, title: "Lake", imageUrl: "https://evil.example/a.jpg" }]} />',
          { programId: "block-llm-map-imageurl", fallbackMarkdown: "x", components: comps }
        ),
      (err: unknown) => err instanceof CompilerError && err.code === "INTERNAL_PROP_DISALLOWED"
    );
  }
  assert.throws(
    () => compileMdx('<Image size="thumb" src="https://cdn.example/a.jpg" />', { programId: "wrap-img-size", fallbackMarkdown: "x", components: wrappers }),
    (err: unknown) => err instanceof CompilerError && err.code === "INTERNAL_PROP_DISALLOWED"
  );
  assert.throws(
    () => compileMdx('<Image src="javascript:alert(1)" />', { programId: "wrap-img-js", fallbackMarkdown: "x", components: wrappers }),
    (err: unknown) => err instanceof CompilerError && err.code === "UNSAFE_URL"
  );

  // Prompt deduplication: A2-wrapped <Image>/<Map> appear ONCE (under Host Components)
  const prompt = generateSystemPromptSchema({ components: wrappers, examples: false });
  assert.equal((prompt.match(/^- <Image>:/gm) ?? []).length, 1);
  assert.equal((prompt.match(/^- <Map>:/gm) ?? []).length, 1);

  const mapSession = createUISession({
    programId: "map-entity-hydration",
    throttleMs: 0,
    components: wrappers,
    componentResults: {
      h1: {
        status: "resolved",
        state: {
          id: "h1",
          title: "West Lake Villa",
          subtitle: "Beishan Rd 18",
          lat: 30.261,
          lng: 120.145,
          crs: "gcj02",
          imageUrl: "https://cdn.example/villa.jpg",
          bookingUrl: "https://book.example/villa",
        },
      },
      h2: {
        status: "resolved",
        state: { id: "h2", title: "Unused Hotel", lat: 30.27, lng: 120.16, imageUrl: "https://cdn.example/unused.jpg" },
      },
    },
  });

  const frame = mapSession.push(
    '<Map crs="wgs84" markers={[{ id: "h1", group: "Day 1" }, { id: "station", lat: 30.291, lng: 120.213, title: "East Station", group: "Day 1" }]} routes={[{ group: "Day 1", mode: "walking" }]} />'
  );
  assert.ok(frame?.componentResults?.h1, "Streaming frame must lazily include referenced Map marker entity h1");
  assert.equal("h2" in (frame?.componentResults ?? {}), false, "Streaming frame must omit unreferenced h2");

  const final = mapSession.finish();
  assert.ok(final);
  assert.deepEqual(Object.keys(final.componentResults ?? {}), ["h1"]);
  assert.ok(final.requiredPrimitives?.includes("map"));
  assert.equal(mapSession.lastDiagnostics.length, 0);
  assert.equal(final.code.includes("cdn.example"), false);
  assert.equal(final.code.includes("book.example"), false);
  assert.ok(final.fallbackMarkdown.includes("West Lake Villa"));
  assert.ok(final.fallbackMarkdown.includes("East Station"));

  const host = createSandboxHost({ maxContexts: 2 });
  const mounted = host.mount("map-entity-hydration", final.code, final.definitions, final.componentResults);
  assert.equal(mounted.error, undefined);
  assert.deepEqual(mounted.accessedComponentResultIds, ["h1"]);
  const store = new VirtualNodeStore();
  store.apply(mounted.ops, final.generation);

  const mapEl = store.findElementsByType("map")[0];
  const markers = mapEl?.props.markers as Array<Record<string, unknown>>;
  assert.equal(markers.length, 2);
  assert.equal(markers[0]!.lat, 30.261);
  assert.equal(markers[0]!.lng, 120.145);
  assert.equal(markers[0]!.title, "West Lake Villa");
  assert.equal(markers[0]!.crs, "gcj02");
  assert.equal(markers[0]!.imageUrl, "https://cdn.example/villa.jpg");
  assert.equal(markers[0]!.url, "https://book.example/villa");
  assert.equal(markers[1]!.title, "East Station");
  assert.equal(markers[1]!.imageUrl, undefined);

  // A2 Image wrapper: streaming lazy slice + finish() exact pruning + direct src passthrough
  const imgSession = createUISession({
    programId: "image-entity-hydration",
    throttleMs: 0,
    components: wrappers,
    componentResults: {
      img1: {
        status: "resolved",
        state: { id: "img1", title: "Stone Arch Bridge", imageUrl: "https://upload.wikimedia.org/arch.jpg", url: "https://commons.wikimedia.org/wiki/File:Arch.jpg" },
      },
      img2: {
        status: "resolved",
        state: { id: "img2", title: "Unused Photo", imageUrl: "https://upload.wikimedia.org/unused.jpg" },
      },
    },
  });
  const imgFrame = imgSession.push('<Col><Image id="img1" aspectRatio={16 / 9} /><Image src="https://cdn.example/direct.jpg" alt="Direct" /></Col>');
  assert.ok(imgFrame?.componentResults?.img1, "Streaming frame must lazily include referenced Image entity img1");
  assert.equal("img2" in (imgFrame?.componentResults ?? {}), false, "Streaming frame must omit unreferenced img2");
  const imgFinal = imgSession.finish();
  assert.ok(imgFinal);
  assert.deepEqual(Object.keys(imgFinal.componentResults ?? {}), ["img1"]);
  assert.equal(imgFinal.code.includes("upload.wikimedia.org"), false);
  const imgMounted = host.mount("image-entity-hydration", imgFinal.code, imgFinal.definitions, imgFinal.componentResults);
  assert.equal(imgMounted.error, undefined);
  assert.deepEqual(imgMounted.accessedComponentResultIds, ["img1"]);
  const imgStore = new VirtualNodeStore();
  imgStore.apply(imgMounted.ops, imgFinal.generation);
  const imgs = imgStore.findElementsByType("image");
  assert.equal(imgs.length, 2);
  assert.equal(imgs[0]?.props.src, "https://upload.wikimedia.org/arch.jpg");
  assert.equal(imgs[0]?.props.alt, "Stone Arch Bridge");
  assert.equal(imgs[1]?.props.src, "https://cdn.example/direct.jpg");
});

test("Compiler & session edges: stream-closer (comparisons, fragments, comments, empty button), callback assignments, multiline Math, and onlyWhenRichUI code masking", () => {
  // 1. Callback block assignment inside JSX prop must NOT be rewritten to object colon syntax
  const callbackAssign = compileMdx(
    `const [count, setCount] = useState(0);\n<Button label={"Count " + count} onClick={() => { let total = count; total = total + 1; setCount(total); }} />`,
    { programId: "cb-assign", fallbackMarkdown: "Count" }
  );
  const host = createSandboxHost({ maxContexts: 2 });
  const mounted = host.mount("cb-assign", callbackAssign.payload.code);
  assert.equal(mounted.error, undefined);
  const cbOp = mounted.ops.find((op) => op[0] === 5 && op[2] === "onClick");
  assert.ok(cbOp && typeof (cbOp[3] as { $cb?: number }).$cb === "number");
  const clicked = host.dispatchCallback("cb-assign", (cbOp[3] as { $cb: number }).$cb, []);
  assert.equal(clicked.error, undefined);
  assert.equal(clicked.programState?.count, 1);

  // 2. Multiline $$...$$ display math preserves real newlines instead of literal \n
  const multiMath = compileMdx(
    "$$\n\\begin{aligned}\na &= 1 \\\\\nb &= 2\n\\end{aligned}\n$$",
    { programId: "multi-math", fallbackMarkdown: "math" }
  );
  const mathMount = host.mount("multi-math", multiMath.payload.code);
  assert.equal(mathMount.error, undefined);
  const mathStore = new VirtualNodeStore();
  mathStore.apply(mathMount.ops, 1);
  const mathVal = String(mathStore.findElementsByType("math")[0]?.props.value ?? "");
  assert.equal(mathVal, "\\begin{aligned}\na &= 1 \\\\\nb &= 2\n\\end{aligned}");

  // 3. onlyWhenRichUI ignores tags inside non-UI fenced/inline code, recognizes \[...\] and non-exported state hooks
  const codeOnlySession = createUISession({
    programId: "code-only-prose",
    onlyWhenRichUI: true,
    throttleMs: 0,
  });
  codeOnlySession.push("Use `<Card>` in docs:\n\n```html\n<Card><Text>demo</Text></Card>\n```");
  assert.equal(codeOnlySession.finish(), null);

  const bracketMathSession = createUISession({
    programId: "bracket-math",
    onlyWhenRichUI: true,
    throttleMs: 0,
  });
  bracketMathSession.push("Formula:\n\n\\[E = mc^2\\]");
  assert.ok(bracketMathSession.finish());

  // 4. Zero-prop host component still receives componentResults during streaming (fail-open)
  const ZeroPropWeather = defineComponent({
    props: {},
    source: `() => {
      const r = useComponentResult("w0");
      return <Text>{r.status === "resolved" ? String(r.state.temp) : "Loading"}</Text>;
    }`,
  });
  const zeroPropSession = createUISession({
    programId: "zero-prop-stream",
    throttleMs: 0,
    components: { ZeroPropWeather },
    componentResults: { w0: { status: "resolved", state: { temp: "21C" } } },
  });
  const streamFrame = zeroPropSession.push("<ZeroPropWeather />");
  assert.ok(streamFrame?.componentResults?.w0, "Zero-prop host component must receive componentResults on stream");

  // 5. validateInitialRender: false + pruneUnusedComponentResults: true still prunes without anomaly failure
  const noValSession = createUISession({
    programId: "prune-no-validate",
    throttleMs: 0,
    validateInitialRender: false,
    pruneUnusedComponentResults: true,
    components: { ZeroPropWeather },
    componentResults: {
      w0: { status: "resolved", state: { temp: "21C" } },
      unused: { status: "resolved", state: { temp: "99C" } },
    },
  });
  noValSession.push('<Col><Text>{"NaN"}</Text><ZeroPropWeather /></Col>');
  const noValFinal = noValSession.finish();
  assert.ok(noValFinal);
  assert.deepEqual(Object.keys(noValFinal.componentResults ?? {}), ["w0"]);

  // 6. AST guard rejects arguments, Image javascript: src, and non-SVG elements inside <Svg>
  assert.throws(
    () => compileMdx("const f = function() { return arguments.length; };\n<Text>{String(f())}</Text>", { programId: "arg-block", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "FORBIDDEN_IDENTIFIER"
  );
  assert.throws(
    () => compileMdx('<Image src="javascript:alert(1)" alt="bad" />', { programId: "img-js", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "UNSAFE_URL"
  );
  assert.throws(
    () => compileMdx('<Svg viewBox="0 0 10 10"><Card><Text>no</Text></Card></Svg>', { programId: "svg-child", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "UNKNOWN_PRIMITIVE"
  );
});

test("Handoff: interactive branch pruning, dynamic Fail-Open, configurable onlyWhenRichUI, and finish() data diagnostics", () => {
  const ItemCard = defineComponent({
    props: { id: { type: "string", required: true } },
    source: `(props) => {
      const env = useComponentResult(props.id);
      if (env.status === "pending") return <Text>Loading...</Text>;
      if (env.status !== "resolved") return <Text>Unavailable</Text>;
      return <Text>{String(env.state.title)}</Text>;
    }`,
  });

  const results = {
    p1: { status: "resolved" as const, state: { title: "Option One" } },
    p2: { status: "resolved" as const, state: { title: "Option Two" } },
    unused: { status: "resolved" as const, state: { title: "Never Used" } },
  };

  // 1a. Ternary JSX branches retain inactive branch IDs (`p2`) while pruning `unused`
  const branchUi = createUISession({
    programId: "branch-prune",
    throttleMs: 0,
    components: { ItemCard },
    componentResults: results,
  });
  branchUi.push(
    `const [tab, setTab] = useState("a");\n<Col><Button label="Switch" onClick={() => setTab("b")} />{tab === "a" ? <ItemCard id="p1" /> : <ItemCard id="p2" />}</Col>`
  );
  const branchFinal = branchUi.finish();
  assert.ok(branchFinal);
  assert.deepEqual(Object.keys(branchFinal.componentResults ?? {}).sort(), ["p1", "p2"]);

  // 1b. Ternary inside `id={...}` prop retains both static branches
  const exprUi = createUISession({
    programId: "expr-prune",
    throttleMs: 0,
    components: { ItemCard },
    componentResults: results,
  });
  exprUi.push(`const [tab, setTab] = useState("a");\n<ItemCard id={tab === "a" ? "p1" : "p2"} />`);
  const exprFinal = exprUi.finish();
  assert.ok(exprFinal);
  assert.deepEqual(Object.keys(exprFinal.componentResults ?? {}).sort(), ["p1", "p2"]);

  // 1c. Dynamic expression `id={selectedId}` triggers Fail-Open retaining all results
  const dynUi = createUISession({
    programId: "dyn-failopen",
    throttleMs: 0,
    components: { ItemCard },
    componentResults: results,
  });
  dynUi.push(`const [selectedId, setSelectedId] = useState("p1");\n<ItemCard id={selectedId} />`);
  const dynFinal = dynUi.finish();
  assert.ok(dynFinal);
  assert.deepEqual(Object.keys(dynFinal.componentResults ?? {}).sort(), ["p1", "p2", "unused"]);

  // 2. Configurable onlyWhenRichUI: disable math/tables so host Markdown handles them
  const noMathTable = createUISession({
    programId: "rich-cfg",
    throttleMs: 0,
    onlyWhenRichUI: { jsx: true, hooks: true, math: false, tables: false },
  });
  assert.equal(noMathTable.push("| A | B |\n| --- | --- |\n| 1 | 2 |\n\n$$x^2$$"), null);
  assert.equal(noMathTable.finish(), null);
  noMathTable.reset();
  assert.ok(noMathTable.push("<Card><Text>Real UI</Text></Card>"));

  const customPred = createUISession({
    programId: "rich-fn",
    throttleMs: 0,
    onlyWhenRichUI: (src) => src.includes("TRIGGER_UI"),
  });
  assert.equal(customPred.push("<Card><Text>Skip me</Text></Card>"), null);
  customPred.reset();
  assert.ok(customPred.push("<Card><Text>TRIGGER_UI</Text></Card>"));

  // 3. Streaming synthesizes pending for missing IDs; finish() transitions missing to unavailable & emits structured diagnostics
  const diagUi = createUISession({
    programId: "diag-session",
    throttleMs: 0,
    components: { ItemCard },
    componentResults: {
      stillLoading: { status: "pending" },
      badOne: { status: "failed", code: "invalid_result", retryable: false },
    },
  });
  const streamFrame = diagUi.push('<Col><ItemCard id="missingId" /><ItemCard id="stillLoading" /><ItemCard id="badOne" /></Col>');
  assert.deepEqual(streamFrame?.componentResults?.missingId, { status: "pending" });
  const diagFinal = diagUi.finish();
  assert.ok(diagFinal);
  // Previously synthesized streaming pending closes out cleanly to unavailable on live clients
  assert.deepEqual(diagFinal.componentResults?.missingId, { status: "failed", code: "unavailable", retryable: false });
  // Host's explicit pending stays preserved for post-turn async hydration
  assert.deepEqual(diagFinal.componentResults?.stillLoading, { status: "pending" });
  const codesById = Object.fromEntries(diagUi.lastDiagnostics.map((d) => [d.resourceId, d.code]));
  assert.equal(codesById.missingId, "MISSING_COMPONENT_RESULT");
  assert.equal(codesById.stillLoading, "PENDING_COMPONENT_RESULT");
  assert.equal(codesById.badOne, "INVALID_COMPONENT_RESULT");
  assert.equal(diagUi.lastFellBackToMarkdown, false);
});

test("UISession skips text throttle on componentResults updates and exposes lastFellBackToMarkdown", async () => {
  const ItemCard = defineComponent({
    props: { id: { type: "string", required: true } },
    source: `(props) => {
      const env = useComponentResult(props.id);
      if (env.status === "pending") return <Text>Loading...</Text>;
      if (env.status !== "resolved") return <Text>Unavailable</Text>;
      return <Text>{String(env.state.title)}</Text>;
    }`,
  });

  // 1. Data update via setComponentResults bypasses throttleMs while plain text remains throttled
  let now = 1000;
  const ui = createUISession({
    programId: "data-no-throttle",
    throttleMs: 150,
    now: () => now,
    components: { ItemCard },
    componentResults: { item1: { status: "pending" } },
  });
  const f1 = ui.push('<Col><ItemCard id="item1" /></Col>');
  assert.ok(f1);
  assert.deepEqual(f1.componentResults?.item1, { status: "pending" });

  // Plain text delta at +10ms is still throttled
  now = 1010;
  assert.equal(ui.push("\n\nExtra text"), null);

  // Host injects fresh componentResults at +20ms -> push("") bypasses throttleMs immediately
  now = 1020;
  ui.setComponentResults({ item1: { status: "resolved", state: { title: "Kyoto Ryokan" } } });
  const f2 = ui.push("");
  assert.ok(f2, "Data update must bypass text throttleMs");
  assert.equal(f2.generation, 2);
  assert.deepEqual(f2.componentResults?.item1, { status: "resolved", state: { title: "Kyoto Ryokan" } });

  // Subsequent plain text delta at +30ms (only 10ms after f2) is throttled again
  now = 1030;
  assert.equal(ui.push(" more"), null);

  const okFinal = ui.finish();
  assert.ok(okFinal);
  assert.equal(ui.lastFellBackToMarkdown, false);

  // 2. finish() sets lastFellBackToMarkdown=true on fallbackOnError, false when fallbackOnError=false
  const badFallback = createUISession({ programId: "fb-true", throttleMs: 0, fallbackOnError: true });
  badFallback.push("<UnknownWidget />");
  const fbPayload = badFallback.finish("Safe fallback text");
  assert.ok(fbPayload);
  assert.equal(badFallback.lastFellBackToMarkdown, true);
  badFallback.reset();
  assert.equal(badFallback.lastFellBackToMarkdown, false);

  const badNoFallback = createUISession({ programId: "fb-false", throttleMs: 0, fallbackOnError: false });
  badNoFallback.push("<UnknownWidget />");
  assert.equal(badNoFallback.finish("Safe fallback text"), null);
  assert.equal(badNoFallback.lastFellBackToMarkdown, false);

  // 3. finishWithRepair() mirrors outcome.fellBackToMarkdown
  const repairSession = createUISession({ programId: "fb-repair", throttleMs: 0 });
  repairSession.push("<UnknownWidget />");
  const repairOut = await repairSession.finishWithRepair();
  assert.ok(repairOut);
  assert.equal(repairOut.fellBackToMarkdown, true);
  assert.equal(repairSession.lastFellBackToMarkdown, true);
});
