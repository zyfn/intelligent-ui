import assert from "node:assert/strict";
import test from "node:test";
import {
  compileMdx,
  CompilerError,
  createUISession,
  defineComposite,
  pruneConstantsByReferencedIds,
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

  // Data separation: bindToolResult strips _meta from model view, streaming push() sends constants once, finish() prunes unreferenced IDs
  const HotelMacro = defineComposite({
    source: `(props) => {
      const byId = constants && constants.__byId ? constants.__byId : {};
      const item = byId[props.id] || {};
      return (
        <Card>
          <Image src={String(item.imageUrl || "")} alt={String(item.title || "")} />
          <Text>{String(item.title || "")}</Text>
          <Button label="Book" action={{ type: "open_url", payload: { url: String(item.bookingUrl || "") } }} />
        </Card>
      );
    }`,
  });
  const sepSession = createUISession({
    programId: "session-data-sep",
    throttleMs: 0,
    composites: { HotelMacro },
    pruneConstants: pruneConstantsByReferencedIds,
  });
  const bound = sepSession.bindToolResult("search_hotels", {
    content: "Found 2 hotels",
    structuredContent: { items: [{ id: "h1", name: "West Lake Villa" }, { id: "h2", name: "Unused Hotel" }] },
    _meta: {
      byId: {
        h1: {
          title: "West Lake Villa",
          imageUrl: "https://cdn.example/very-long-signed-photo-h1.jpg",
          bookingUrl: "https://book.example/checkout?id=h1&sig=secret",
        },
        h2: {
          title: "Unused Hotel",
          imageUrl: "https://cdn.example/unused-h2.jpg",
          bookingUrl: "https://book.example/checkout?id=h2",
        },
      },
    },
  });
  assert.equal("_meta" in bound.forModel, false);
  assert.equal(JSON.stringify(bound.forModel).includes("cdn.example"), false);
  assert.equal(JSON.stringify(bound.forModel).includes("book.example"), false);

  const frame1 = sepSession.push('<HotelMacro id="h1" />');
  assert.ok(frame1?.constants, "First streaming frame must carry dirty constants");
  assert.ok(frame1?.asyncData?.search_hotels, "First streaming frame must carry dirty asyncData");

  const frame2 = sepSession.push("\n\n推荐这家。");
  assert.ok(frame2);
  assert.equal(frame2.constants, undefined, "Subsequent unchanged streaming frame must omit constants");
  assert.equal(frame2.asyncData, undefined, "Subsequent unchanged streaming frame must omit asyncData");

  // Running Gen 1 -> Gen 2 in sandbox preserves constants across the omitted Gen 2 frame
  const sepHost = createSandboxHost({ maxContexts: 2 });
  const r1 = sepHost.mount("session-data-sep", frame1.code, frame1.constants, frame1.asyncData);
  assert.equal(r1.error, undefined);
  const r2 = sepHost.updateGeneration("session-data-sep", frame2.generation, frame2.code, frame2.constants);
  assert.equal(r2.error, undefined);
  const sepStore = new VirtualNodeStore();
  sepStore.apply(r1.ops, frame1.generation);
  sepStore.apply(r2.ops, frame2.generation);
  assert.ok(sepStore.exportMarkdown().includes("West Lake Villa"));
  assert.ok(sepStore.exportMarkdown().includes("推荐这家。"));
  assert.equal(sepStore.findElementsByType("image")[0]?.props.src, "https://cdn.example/very-long-signed-photo-h1.jpg");

  // Mid-stream setConstants marks dirty again for one frame
  sepSession.setConstants({ extraTag: "VIP" }, { merge: true });
  const frame3 = sepSession.push("\n\n含双早。");
  assert.equal((frame3?.constants as Record<string, unknown>)?.extraTag, "VIP");
  const frame4 = sepSession.push(" 免费取消。");
  assert.equal(frame4?.constants, undefined);

  // finish() emits self-contained constants pruned to ONLY referenced "h1" (h2 dropped)
  const finalSep = sepSession.finish();
  assert.ok(finalSep?.constants);
  const finalById = (finalSep.constants as Record<string, Record<string, unknown>>).__byId!;
  assert.ok("h1" in finalById);
  assert.equal("h2" in finalById, false, "Unreferenced entity h2 must be pruned from persisted payload");
});

test("composite macros with declared props deterministically enforce prop allowlists", () => {
  const composites = {
    EntityCard: defineComposite({
      description: "Pure ID entity card",
      props: {
        id: { type: "string", required: true },
        reason: { type: "string" },
      },
      source: `(props) => {
        const byId = constants && constants.__byId ? constants.__byId : {};
        const item = Object.keys(byId).includes(String(props.id || "")) ? byId[String(props.id)] : null;
        if (!item) return null;
        return <Card><Title level={3}>{String(item.title || "")}</Title>{props.reason ? <Text>{String(props.reason)}</Text> : null}</Card>;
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
    '<Col>{["h1"].map((id) => <EntityCard key={id} id={id} reason="Quiet stay" />)}</Col>',
    {
      programId: "composite-key-allowed",
      fallbackMarkdown: "x",
      constants: { __byId: { h1: { title: "Lake Villa" } } },
      composites,
    }
  );
  assert.ok(withKey.payload.code.includes("Quiet stay"));

  // Tolerant LLM mode strips undeclared props before emission
  const stripped = compileMdx(
    '<EntityCard id="h1" imageUrl="https://evil.example/a.jpg" reason="Verified stay" />',
    {
      programId: "composite-strip-undeclared",
      fallbackMarkdown: "x",
      constants: { __byId: { h1: { title: "Lake Villa" } } },
      composites,
      stripDisallowedProps: true,
    }
  );
  assert.equal(stripped.payload.code.includes("evil.example"), false);
  assert.ok(stripped.payload.code.includes("Verified stay"));
});
