import test from "node:test";
import assert from "node:assert/strict";
import { compileMdx, createUISession, closeStreamingMdx } from "@intelligent-ui/compiler";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { type UIProgramPayload, VirtualNodeStore } from "@intelligent-ui/protocol";

function streamAll(source: string) {
  const session=createUISession({programId:"excerpt", throttleMs:0, fallbackOnError:false});
  const tree=new VirtualNodeStore(), host=createSandboxHost();
  const snapshots: {value:string; offset:number; payload:UIProgramPayload; id:number|undefined}[]=[];
  function apply(payload:UIProgramPayload, offset:number) {
    const r=snapshots.length ? host.updateGeneration("excerpt",payload.generation,payload.code,payload.definitions,undefined,payload.componentResults)
      : host.mount("excerpt",payload.code,payload.definitions,payload.componentResults);
    assert.equal(r.error,undefined);
    assert.ok(tree.apply(r.ops,payload.generation));
    assert.ok(tree.getMessageSegments().length>0, "empty frame at "+offset);
    assert.equal(payload.generation,snapshots.length+1);
    const value = tree.rootIds.map(id=>tree.collectPlainText(id)).join("\n");
    const firstTitle = tree.findElementsByType("title")[0];
    snapshots.push({value,offset,payload,id:firstTitle?.id});
  }
  let length=0;
  for (const part of source) {
    length+=part.length;
    const payload=session.push(part);
    if (payload) apply(payload,length);
  }
  const final=session.finish();
  assert.ok(final);
  apply(final,length);
  const expected=compileMdx(source,{programId:"excerpt",fallbackMarkdown:""}).payload;
  assert.equal(final.code,expected.code);
  return {snapshots,tree};
}

test("Single-scalar deltas retain the first node while formulas, declarations and tables are incomplete",()=>{
  const source=[
    "export const count = signal(2);",
    "## 现在出发",
    "两位。先付 $100，退款 $25。",
    "$$\n\\frac{1}{2} + x\n$$",
    "| Item | Price |\n| --- | ---: |\n| a | 74.50 |\n| b | 1280.00 |",
    "<MessageBreak />",
    "<Text>{count.value} 位</Text>",
  ].join("\n\n");
  const {snapshots,tree}=streamAll(source);
  for (const {value,id,offset,payload} of snapshots) {
    assert.doesNotMatch(value,/export|signal|const |\$\$|\\frac|\||<Text|count\.value/);
    if (payload === snapshots.at(-1)!.payload) {
      // The final fallback is a complete, copyable Markdown document.
      assert.equal(payload.fallbackMarkdown,tree.exportMarkdown());
      assert.match(payload.fallbackMarkdown,/\| a \| 74\.50 \|/);
      assert.match(payload.fallbackMarkdown,/\$\$\n\\frac\{1\}\{2\} \+ x\n\$\$/);
    } else {
      assert.doesNotMatch(payload.fallbackMarkdown,/export|\$\$|<Text|^\|/m);
    }
    assert.equal(id,snapshots[0]!.id,"replaced title at "+offset);
    assert.ok(value.startsWith("现"),value);
  }
  assert.ok(snapshots[0]!.id);
  assert.equal(tree.getMessageSegments().length,2);
  assert.equal(tree.findElementsByType("math").length,1);
  assert.equal(tree.findElementsByType("table").length,1);
  assert.match(tree.exportMarkdown(),/\$100.*\$25/);
  assert.ok(snapshots.length < source.length/2);
});

test("Currency, code examples, escaped pipes, backtick spans and valid angle comparisons survive",()=>{
  for(const text of [
    "Price $100 and $250.00", "x < 3 and y > 2", "USD 1,280.00", "A \\$5 coupon",
    "A `$$ <Card> {` example", "```python\nprint('$$')\n| a | b |\n```",
    "Text $x^2$ and $a$ after", "\\[a+b\\]", "| a | b |\n| --- | --- |\n| a \\| x | b |",
  ]) assert.equal(closeStreamingMdx(text).closed,text);
  for(const tail of ["$$x", "\\[x", "$x^2", "\\(x", "| Key | Value |\n| --", "`half a tag <Text>"]) {
    assert.equal(closeStreamingMdx("Summary\n\n"+tail).closed.trim(),"Summary");
  }
});

test("Repeated incomplete tails wait, data-only updates and completed boundaries still deliver",()=>{
  const session=createUISession({programId:"status",throttleMs:0,
    components:{Tile:{source:'p => <Text>{useComponentResult(p.id).status}</Text>'}},
    componentResults:{a:{status:"pending"}}});
  const first=session.push('<Tile id="a" />');
  assert.ok(first);
  assert.equal(session.push("\n\n<"),null);
  assert.equal(session.push("Ca"),null);
  session.setComponentResults({a:{status:"resolved",state:{label:"ok"}}});
  assert.equal(session.push("")?.componentResults?.a?.status,"resolved");
  assert.ok(session.push("rd><Title>Next"));
  assert.ok(session.push("</Title></Card>"));
  session.reset();
  assert.ok(session.push('<Tile id="a" />')?.definitions?.Tile);
});

test("An interactive first block retains both node and callback identity across a new segment",()=>{
  const ui=createUISession({programId:"row",throttleMs:0});
  const a=ui.push('export const n = signal(1);\n\n<Slider value={n.value} min={1} max={9} onChange={x=>n.set(x)} />');
  assert.ok(a);
  const host=createSandboxHost(), tree=new VirtualNodeStore();
  tree.apply(host.mount("row",a.code).ops,a.generation);
  const before=tree.findElementsByType("slider")[0]!;
  const callback=(before.props.onChange as {$cb:number}).$cb;
  const b=ui.push("\n\n<MessageBreak />\n\nMore text");
  assert.ok(b);
  const patch=host.updateGeneration("row",b.generation,b.code);
  assert.ok(!patch.ops.some(op=>op[0]===3 && op[1]===before.id));
  tree.apply(patch.ops,b.generation);
  tree.apply(host.dispatchCallback("row",callback,[7],true).ops,b.generation);
  const slider=tree.findElementsByType("slider")[0]!;
  assert.equal(slider.id,before.id);
  assert.equal(slider.props.value,7);
  assert.equal(tree.getMessageSegments().length,2);
});


test("A final interruption never promotes source held during the stream into a visible fallback", async () => {
  for (const suffix of ["<Card><Text>{n.val", "<UnknownToken foo='abc' />", "$$\\frac", "$\\frac{a}{b}", "| price | q |\n|---", "<MessageBreak />\n\n<Row"]) {
    const doc = "Ready\n\n" + suffix;
    for (const repair of [false,true]) {
      const stream=createUISession({programId:"interrupted",throttleMs:0,validateInitialRender:true});
      stream.push(doc);
      const final = repair ? (await stream.finishWithRepair(async()=>null))!.payload : stream.finish()!;
      assert.equal(final.fallbackMarkdown,"Ready",doc);
      const result=createSandboxHost().mount("finish",final.code,final.definitions);
      const store=new VirtualNodeStore();
      store.apply(result.ops,1);
      assert.equal(store.exportMarkdown(),"Ready",doc);
    }
  }
});

test("Complete tables without a trailing pipe, literal code, inline math and money stay intact",()=>{
  for(const [input,visible] of [
    ["| A | B |\n|---|---|\n| One | Two","Two"],
    ["Price $100 or $105","$105"],
    ["Use \x60<Row\x60 as an example.","<Row"],
    ["\x60\x60\x60swift\nlet f = \"$$\\\\frac\"\n\x60\x60\x60","frac"],
    ["Here $x^2$ is the square.","x^2"],
    ["Less than < 10","< 10"],
  ] as const) {
    const session=createUISession({programId:"complete",throttleMs:0,validateInitialRender:true});
    session.push(input);
    const final=session.finish()!;
    assert.equal(session.lastError,null,input);
    assert.ok(final.fallbackMarkdown.includes(visible),final.fallbackMarkdown);
  }
});

test("A generated heading waits for a complete first value instead of mounting an empty title", () => {
  const preamble = "export const people = signal(3);\n\n";
  const heading = "# {people.value}";
  const source = preamble + heading + " people\n\n<Text>{people.value * 60} total</Text>";
  const { snapshots } = streamAll(source);
  assert.equal(snapshots[0]?.offset, (preamble + heading).length);
  assert.ok(snapshots.every(frame => frame.value.startsWith("3")));
  for (const leader of ["# ", "### ", "- ", "1. "]) {
    for (const partial of ["{people.val", "$$n", "<Tit", "[name](https://local"]) {
      const prefix = "Earlier\n\n" + leader + partial;
      const closed = closeStreamingMdx(prefix).closed.trimEnd();
      assert.equal(closed, partial.startsWith("[name]") ? "Earlier\n\n" + leader + "name" : "Earlier", prefix);
    }
  }
  assert.equal(closeStreamingMdx("### Calculate $100").closed, "### Calculate $100");
  assert.equal(closeStreamingMdx("## Total {people.value}").closed, "## Total {people.value}");
});

test("Interactive tags never expose a guessed value, action or enabled state before the opening tag closes", () => {
  for (const source of [
    '<Slider min={1} max={6} step={1} value={3} onChange={v=>set(v)} />',
    '<SegmentedControl options={[{label:"a",value:"1"},{label:"b",value:"2"}]} value="2" disabled />',
    '<Button label="Confirm" onClick={()=>set(3)} disabled />',
    '<Checkbox label="Include" checked={true} disabled />',
    '<Input placeholder="Note" defaultValue="a" disabled />',
    '<Select options={[{label:"a",value:"1"}]} defaultValue="1" disabled />',
    '<DatePicker value="2027-03-02" disabled />',
  ]) {
    for (let i = 1; i < source.length; i++) {
      const prefix = "Current answer\n\n" + source.slice(0,i);
      assert.equal(closeStreamingMdx(prefix).closed.trim(), "Current answer", prefix);
    }
    assert.equal(closeStreamingMdx(source).closed, source);
  }
  const mdx = "export const n = signal(3);\n\n# {n.value} guests\n\n" +
    '<Slider min={1} max={6} value={n.value} onChange={v=>n.set(v)} />';
  const { snapshots, tree } = streamAll(mdx);
  const first = snapshots.find(s => s.payload.code.includes('"slider"'));
  assert.equal(first?.offset, mdx.length);
  assert.equal(tree.findElementsByType("slider")[0]!.props.value, 3);
});

test("Data previews retain complete rows and withhold partial amounts, map points and chart observations", () => {
  const start = '<Table columns={[{ key:"amount",label:"Amount" }]} rows={[';
  assert.equal(closeStreamingMdx(start + '{amount:12').closed, "");
  const table = closeStreamingMdx(start + '{amount:220},{amount:12').closed;
  assert.match(table, /220/);
  assert.doesNotMatch(table, /12/);
  assert.equal(closeStreamingMdx('<Chart series={[{type:"bar",dataKey:"v"}]} data={[{v:100').closed, "");
  const map = closeStreamingMdx('<Map markers={[{lat:45,lng:10,title:"A"},{lat:42,lng:1').closed;
  assert.match(map, /"A"/);
  assert.doesNotMatch(map, /42/);
  assert.equal(closeStreamingMdx('<Quote price={{amount:12').closed, "");
});

test("Adaptive grids wait for complete peers and can still stream long groups one item at a time", () => {
  const intro = "Compare the quoted totals.\n\n";
  const peer = (i: number) => '<Col><Image src="https://example.com/' + i + '" /><Text>Item ' + i + '</Text></Col>';
  const open = '<Grid columns="sm">';
  const first = intro + open + peer(1);
  const two = first + peer(2);
  const three = two + peer(3);
  for (const prefix of [first, two, two + '<Col><Text>Next', two + '<Image src="par']) {
    const result = closeStreamingMdx(prefix);
    assert.equal(result.closed.trim(), intro.trim(), prefix);
    assert.equal(result.wasAutoClosed,true);
    assert.equal(result.unclosedTags[0],"Grid");
  }
  assert.equal(closeStreamingMdx(two + "</Grid>").closed,two + "</Grid>");
  const partial = closeStreamingMdx(three + "<Col><Text>Fourth");
  assert.equal(partial.closed, three + "</Grid>");
  assert.equal(closeStreamingMdx("<Card><Text>Keep</Text><Grid>" + peer(1)).closed,
               "<Card><Text>Keep</Text></Card>");
  assert.equal(closeStreamingMdx("<Grid><Grid>" + peer(1) + "</Grid>").closed,"");
  const source = two + "</Grid>\n\nDone.";
  const {snapshots, tree} = streamAll(source);
  const published = snapshots.find(s => s.payload.code.includes('"grid"'));
  assert.equal(published?.offset,two.length + "</Grid>".length);
  assert.equal(tree.findElementsByType("image").length,2);
});

test("Currency before query strings and English prose survive previews and strict final compilation", () => {
  for (const source of ["Flights from $299 — [View](https://example.com/?q=tokyo)", "Deposit: $100 = 20%",
                        "Price $100 - [Order](https://example.com/?x=1)", "Cost $123.45 per_unit",
                        "$299/night — [Book](https://example.com/?q=tokyo)", "$100-200 (tax = 10%)",
                        "Deposit $100 + fees = 20%", "let me compare flights"]) {
    const {snapshots} = streamAll(source);
    assert.ok(snapshots.length > 1);
    assert.equal(closeStreamingMdx(source).closed, source);
    assert.doesNotThrow(() => compileMdx(source, {programId:"prose",fallbackMarkdown:"",
      validateInitialRender:true,failOnRenderAnomaly:true}));
  }
  assert.equal(closeStreamingMdx("Result $3^2").closed.trim(), "Result");
  assert.equal(closeStreamingMdx('<Quote terms={{amount:12').closed, "");
});

test("Plain fallback retains closed inline math, including braces, and stops before an unfinished suffix", () => {
  for (const source of ["The value $x^2$ is positive", "Result $\\frac{1}{2}$ is positive"]) {
    const session = createUISession({programId:"formula-fallback", throttleMs:0, autoGenerateFallbackMarkdown:false});
    session.push(source);
    assert.equal(session.finish()?.fallbackMarkdown,source);
  }
});
