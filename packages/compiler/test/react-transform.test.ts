import assert from "node:assert/strict";
import test from "node:test";
import { VirtualNodeStore } from "@intelligent-ui/protocol";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { compileMdx, CompilerError, closeStreamingMdx, defineComponent } from "../dist-ts/index.js";

test("Host defineComponent supports real JSX ErrorBoundary, createContext/Provider, Fragment, and local helpers", () => {
  const hostComp = defineComponent({
    description: "Host component exercising React 19 ErrorBoundary, Context, Fragment, and helper JSX",
    props: { boom: { type: "boolean" } },
    source: `(props) => {
      const ThemeCtx = createContext("amber");
      function Leaf({ crash }) {
        const tone = useContext(ThemeCtx);
        if (crash) throw new Error("leaf-boom");
        return <Text>{"tone=" + tone}</Text>;
      }
      return (
        <ThemeCtx.Provider value="jade">
          <Fragment>
            <ErrorBoundary resetKey={props.boom} fallback={<Text>caught-in-jsx</Text>}>
              <Leaf crash={props.boom} />
            </ErrorBoundary>
          </Fragment>
        </ThemeCtx.Provider>
      );
    }`,
  });

  const okCompiled = compileMdx("<RichHost boom={false} />", {
    programId: "host-jsx-ok",
    components: { RichHost: hostComp },
    fallbackMarkdown: "fallback",
    validateInitialRender: true,
  });
  const host = createSandboxHost();
  const res1 = host.mount("host-jsx-ok", okCompiled.payload.code, okCompiled.payload.definitions);
  assert.equal(res1.error, undefined);
  const store = new VirtualNodeStore();
  store.apply(res1.ops, 1);
  assert.equal(store.exportMarkdown(), "tone=jade");

  const crashCompiled = compileMdx("<RichHost boom={true} />", {
    programId: "host-jsx-ok",
    generation: 2,
    components: { RichHost: hostComp },
    fallbackMarkdown: "fallback",
    validateInitialRender: true,
  });
  const res2 = host.updateGeneration("host-jsx-ok", 2, crashCompiled.payload.code, crashCompiled.payload.definitions);
  assert.equal(res2.error, undefined);
  store.apply(res2.ops, 2);
  assert.equal(store.exportMarkdown(), "caught-in-jsx");
});

test("export default function App() and implicit zero-arg function roots preserve keyed programState and streaming hookSignature", () => {
  const gen1 = compileMdx(
    `export default function App() {
      const [count, setCount] = useState(5);
      return <Col><Text>{"Count=" + count}</Text><Button label="+" onClick={() => setCount(c => c + 1)} /></Col>;
    }`,
    { programId: "default-fn-root", generation: 1, fallbackMarkdown: "fallback", validateInitialRender: true }
  );
  const host = createSandboxHost();
  const m1 = host.mount("default-fn-root", gen1.payload.code);
  assert.equal(m1.error, undefined);
  assert.equal(m1.programState?.count, 5);

  const store = new VirtualNodeStore();
  store.apply(m1.ops, 1);
  const cb = (store.findElementsByType("button")[0]!.props.onClick as { $cb: number }).$cb;
  const clicked = host.dispatchCallback("default-fn-root", cb, [], true);
  assert.equal(clicked.error, undefined);
  assert.equal(clicked.programState?.count, 6);

  // Streaming chunk adds a new useState ABOVE `count` -> hookSignature changes cleanly and preserves count=6
  const gen2 = compileMdx(
    `export default function App() {
      const [label, setLabel] = useState("Pro");
      const [count, setCount] = useState(5);
      return <Col><Text>{label + ":" + count}</Text><Button label="+" onClick={() => setCount(c => c + 1)} /></Col>;
    }`,
    { programId: "default-fn-root", generation: 2, fallbackMarkdown: "fallback", validateInitialRender: true }
  );
  const m2 = host.updateGeneration("default-fn-root", 2, gen2.payload.code);
  assert.equal(m2.error, undefined);
  assert.equal(m2.programState?.count, 6);
  assert.equal(m2.programState?.label, "Pro");
});

test("Destructured derived variables, default parameter references to state, fallible top-level const, and validateInitialRender:false work safely", () => {
  // 1. Destructured object & array fallbacks avoid fatal TypeError on faulty derived expressions
  const destructured = compileMdx(
    `const [src, setSrc] = useState(null);
const { a, b } = src.nested;
const [first] = src.list;
<Col>
  <Text>{String(a ?? "fallback-a")}</Text>
  <Text>{String(first ?? "fallback-first")}</Text>
  <Text>Alive</Text>
</Col>`,
    { programId: "safe-destructured", fallbackMarkdown: "fallback", validateInitialRender: false }
  );
  const host = createSandboxHost();
  const res1 = host.mount("safe-destructured", destructured.payload.code);
  assert.equal(res1.error, undefined);
  const store1 = new VirtualNodeStore();
  store1.apply(res1.ops, 1);
  assert.ok(store1.exportMarkdown().includes("fallback-a"));
  assert.ok(store1.exportMarkdown().includes("fallback-first"));
  assert.ok(store1.exportMarkdown().includes("Alive"));

  // 2. Helper default parameter referencing state stays in render scope (no ReferenceError)
  const defaultParam = compileMdx(
    `const [base, setBase] = useState(10);
function add(x = base) { return x + 5; }
<Text>{"Sum=" + add()}</Text>`,
    { programId: "default-param-scope", fallbackMarkdown: "fallback", validateInitialRender: true }
  );
  const res2 = host.mount("default-param-scope", defaultParam.payload.code);
  assert.equal(res2.error, undefined);
  const store2 = new VirtualNodeStore();
  store2.apply(res2.ops, 1);
  assert.equal(store2.exportMarkdown(), "Sum=15");

  // 3. Fallible top-level const stays guarded inside Program() + validateInitialRender:false with collectAccessedComponentResultIds never throws
  const fallible = compileMdx(
    `const broken = (undefined).missing.prop;
<Col><Text>{String(broken ?? "safe")}</Text><Text>Survived</Text></Col>`,
    {
      programId: "fallible-const",
      fallbackMarkdown: "fallback",
      validateInitialRender: false,
      collectAccessedComponentResultIds: true,
    }
  );
  const res3 = host.mount("fallible-const", fallible.payload.code);
  assert.equal(res3.error, undefined);
  const store3 = new VirtualNodeStore();
  store3.apply(res3.ops, 1);
  assert.ok(store3.exportMarkdown().includes("Survived"));
});

test("Audit regressions: zero-arg useState(), prose JS keywords, comparison ops, JS string streaming closure, and dry-run maxSteps", () => {
  const host = createSandboxHost();

  // 1. P1 #9: Zero-arg useState() defaults to null instead of undefined (no STATE_UNSUPPORTED_TYPE)
  const zeroArg = compileMdx(
    `const [picked, setPicked] = useState();
<Text>{picked === null ? "null-ok" : "bad"}</Text>`,
    { programId: "zero-arg-state", fallbackMarkdown: "fb", validateInitialRender: true }
  );
  const zRes = host.mount("zero-arg-state", zeroArg.payload.code);
  assert.equal(zRes.error, undefined);
  assert.equal(zRes.programState?.picked, null);

  // 2. P1 #10: English prose starting with JS keywords does not trigger JS statement misparse
  const proseKeywords = [
    "let's plan your weekend trip.",
    "",
    "return to the station before dusk.",
    "",
    "try the roasted chestnuts near the bridge.",
    "",
    "do not miss the morning ferry.",
    "",
    "Price < Budget > 0 for all three options.",
    "",
    "<Text>Done</Text>",
  ].join("\n");
  const proseCompiled = compileMdx(proseKeywords, {
    programId: "prose-keywords",
    fallbackMarkdown: "fb",
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  assert.ok(proseCompiled.payload.fallbackMarkdown.includes("let's plan your weekend trip."));
  assert.ok(proseCompiled.payload.fallbackMarkdown.includes("return to the station"));
  assert.ok(proseCompiled.payload.fallbackMarkdown.includes("try the roasted chestnuts"));
  assert.ok(proseCompiled.payload.fallbackMarkdown.includes("do not miss the morning ferry."));
  assert.ok(proseCompiled.payload.fallbackMarkdown.includes("Price < Budget > 0"));

  // 3. P1 #11B: `return <Text>A > B</Text>` normalizes bare `>` inside JSX returned after keyword
  const returnJsx = compileMdx(
    `export default function App() { return <Text>A > B</Text>; }`,
    { programId: "return-jsx-gt", fallbackMarkdown: "fb", validateInitialRender: true, autoGenerateFallbackMarkdown: true }
  );
  assert.ok(returnJsx.payload.fallbackMarkdown.includes("A > B"));

  // 4. P1 #12: closeStreamingMdx ignores JSX tags, backticks, and braces inside top-level JS string literals
  const jsStringMdx = `const sep = "\`";\nconst tag = "<Grid>";\nconst brace = "foo { bar";\n<Text>{sep.length + ":" + tag.length + ":" + brace.length}</Text>`;
  const closed = closeStreamingMdx(jsStringMdx);
  assert.equal(closed.closed.includes("</Grid>"), false, "Must not synthesize </Grid> from JS string literal");
  const jsStringCompiled = compileMdx(closed.closed, { programId: "js-string-closer", fallbackMarkdown: "fb", validateInitialRender: true, autoGenerateFallbackMarkdown: true });
  assert.equal(jsStringCompiled.payload.fallbackMarkdown, "1:6:9");

  // 5. P2 #16: dry-run honors custom maxSteps option
  assert.throws(
    () =>
      compileMdx(
        `let s = 0;\nfor (let i = 0; i < 40; i++) { s += i; }\n<Text>{String(s)}</Text>`,
        { programId: "dry-run-steps", fallbackMarkdown: "fb", validateInitialRender: true, maxSteps: 10 }
      ),
    (err: unknown) => err instanceof CompilerError && err.code === "STEP_LIMIT_EXCEEDED"
  );
});
