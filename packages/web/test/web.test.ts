import test from "node:test";
import assert from "node:assert/strict";
import { PRIMITIVES, VirtualNodeStore, type PatchOp } from "@intelligent-ui/protocol";
import { compileMdx } from "@intelligent-ui/compiler";
import {
  WEB_SUPPORTED_PRIMITIVES,
  WebProgramSessionController,
  renderStoreToHtml,
  renderStoreToVNode,
} from "../dist-ts/index.js";

test("@intelligent-ui/web renders all 35 primitives safely and handles static folding + interactive sandbox", async () => {
  assert.equal(WEB_SUPPORTED_PRIMITIVES.length, 35);
  assert.deepEqual([...WEB_SUPPORTED_PRIMITIVES].sort(), PRIMITIVES.map((p) => p.tag).sort());

  // Render every single one of the 35 primitives into safe HTML5
  const store = new VirtualNodeStore();
  const ops: PatchOp[] = [[1, 1, "col"], [4, 1, 0, 0]];
  let nextId = 2;
  for (let i = 0; i < PRIMITIVES.length; i++) {
    const id = nextId++;
    ops.push([1, id, PRIMITIVES[i]!.tag], [4, id, 1, i]);
  }
  store.apply(ops, 1);
  const html = renderStoreToHtml(store);
  assert.ok(html.includes('data-iui="card"'));
  assert.ok(html.includes('data-iui="button"'));
  assert.ok(html.includes('data-iui="svg"'));
  assert.ok(html.includes('data-iui="map"'));
  assert.ok(html.includes('data-iui="math"'));

  // Declarative button action dispatches with ZERO sandbox on Web too
  const { payload } = compileMdx(
    '<Card variant="default"><Title level={3}>Tea House</Title><Button label="Open" action={{ type: "open_url", payload: { url: "/api/redir/tea" } }} /></Card>',
    { programId: "web-static-1", fallbackMarkdown: "Tea House" }
  );
  assert.equal(payload.body.mode, "static");
  const ctrl = new WebProgramSessionController("web-static-1");
  await ctrl.load(payload);

  const actions: unknown[] = [];
  const handlers: Array<() => void> = [];
  renderStoreToVNode(
    ctrl.store,
    (tag, props, ...children) => {
      if (tag === "button" && typeof props?.onClick === "function") {
        handlers.push(props.onClick as () => void);
      }
      return { tag, props, children };
    },
    { onAction: (a) => actions.push(a) }
  );
  assert.equal(handlers.length, 1);
  handlers[0]!();
  assert.deepEqual(actions, [{ type: "open_url", payload: { url: "/api/redir/tea" } }]);

  // Interactive signal program runs through WebProgramSessionController
  const { payload: interactive } = compileMdx(
    'export const n = signal(1);\n<Card><Text>{"Val " + n.value}</Text><Button label="Inc" onClick={() => n.set(n.value + 1)} /></Card>',
    { programId: "web-int-1", fallbackMarkdown: "Val 1" }
  );
  assert.equal(interactive.body.mode, "interactive");
  const ctrl2 = new WebProgramSessionController("web-int-1");
  await ctrl2.load(interactive);
  assert.match(renderStoreToHtml(ctrl2.store), /Val 1/);
  const btn = ctrl2.store.findElementsByType("button")[0]!;
  const cbId = (btn.props.onClick as { $cb: number }).$cb;
  await ctrl2.dispatchCallback(cbId, []);
  assert.match(renderStoreToHtml(ctrl2.store), /Val 2/);
  await ctrl2.unmount();

  // Orthogonal macro-only primitive props compile cleanly inside a host macro and render on Web
  const { payload: orthogonalPayload } = compileMdx(
    '<ActionRow title="Step 1" cta="Continue" />',
    {
      programId: "web-orthogonal-props",
      fallbackMarkdown: "Step 1",
      composites: {
        ActionRow: {
          source: `(props) => (
            <Row align="stretch">
              <Image src="https://example.com/a.jpg" alt="Thumb" size="thumb" aspectRatio={0.67} radius="md" />
              <Col grow={true} justify="between">
                <Row grow={true} align="center"><Icon name="circle" size="xs" /><Text>{String(props.title)}</Text></Row>
                <Button variant="elevated" pill={true} iconEnd="arrow-right" label={String(props.cta)} action={{ type: "continue_conversation", payload: { message: String(props.cta) } }} />
              </Col>
              <Divider orientation="vertical" />
            </Row>
          )`,
        },
      },
    }
  );
  assert.equal(orthogonalPayload.body.mode, "static");
  const orthoStore = new VirtualNodeStore();
  orthoStore.apply(orthogonalPayload.body.ops, 1);
  const orthoHtml = renderStoreToHtml(orthoStore);
  assert.ok(orthoHtml.includes('data-variant="elevated"'));
  assert.ok(orthoHtml.includes('data-icon-end="arrow-right"'));
  assert.ok(orthoHtml.includes('data-size="thumb"'));
  assert.ok(orthoHtml.includes('data-size="xs"'));
  assert.ok(orthoHtml.includes("flex:1 1 0%"));
  assert.ok(orthoHtml.includes("align-items:stretch"));
  assert.ok(orthoHtml.includes("justify-content:space-between"));
});
