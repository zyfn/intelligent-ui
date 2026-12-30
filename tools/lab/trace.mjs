import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { compileMdx, createUISession, defineComponent } from "@intelligent-ui/compiler";
import { VirtualNodeStore, parseUIProgramPayload } from "@intelligent-ui/protocol";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { STANDARD_COMPONENTS as components } from "../../examples/gallery/scripts/gallery-components.mjs";
import { personalExamples } from "../../examples/shared/personal-examples.mjs";
import { fixtures, probes, photographic, diagnostics } from "../../examples/shared/testing/scenarios.mjs";

const context = {theme:"light",breakpoint:"compact",locale:"zh-CN"};
const round = x => Math.round(x*1000)/1000;
function profile(values) {
  const sorted = [...values].sort((a,b)=>a-b);
  const q = f => sorted[Math.max(0,Math.ceil(f*sorted.length)-1)] ?? 0;
  return {n:values.length,median:round(q(.5)),p95:round(q(.95)),max:round(q(1))};
}
function compile(item, componentsForCase = components) {
  const result = compileMdx(item.mdx,{programId:"craft-"+item.id,generation:1,components:componentsForCase,fallbackMarkdown:"",
    componentResults:item.componentResults,validateInitialRender:true,failOnRenderAnomaly:true,
    stripDisallowedProps:false,autoGenerateFallbackMarkdown:true}).payload;
  return parseUIProgramPayload(JSON.parse(JSON.stringify(result)));
}

// These are targeted checks against this corpus only. Do not attempt to
// classify arbitrary prose, fenced code examples or prices as generated source.
function inspect(tree) {
  const texts = [];
  const tags = [];
  const paths = new Set();
  let duplicate = false;
  function visit(id) {
    if (paths.has(id)) { duplicate=true; return; }
    paths.add(id);
    const n=tree.getNode(id);
    if (!n) return;
    if (n.kind==="text") { texts.push(n.text); return; }
    if (n.type === "markdown" && typeof n.props.children === "string") texts.push(n.props.children);
    tags.push(n.type);
    n.children.forEach(visit);
  }
  tree.rootIds.forEach(visit);
  const body = texts.join("\n");
  const leak = /<\/?[A-Z][\w-]*|(?:^|\n)\s*(?:export(?:\s+const)?|const\s+\w+\s*=)|\b(?:signal|computed)\(|\b\w+\.value|\{\s*\w+[.?]|\\(?:frac|bar|times)|\$\$|(?:^|\n)\s*\|[^\n]*\|/.test(body);
  const visible = !!body.trim() || tags.some(t=>!["card","row","col","grid","title","text","markdown","message-break","spacer"].includes(t));
  return {visible,leak,duplicate,text:body.slice(-112)};
}

export function stream(item, step=1) {
  const session=createUISession({programId:"craft-"+item.id,components:item.tier==="public"?{}:components,componentResults:item.componentResults,
    throttleMs:0,fallbackOnError:false,stripDisallowedProps:false});
  const host=createSandboxHost({maxContexts:1});
  const tree=new VirtualNodeStore();
  const frames=[],timings=[],mountTimes=[],events=[];
  const points=[...item.mdx];
  let hadVisible=false, active=false, prior="",attempts=0,errors=0,sameCode=0,bytes=0,empty=0;
  function accept(payload,read,final) {
    if(!payload) {
      if(session.lastError) errors++;
      return;
    }
    const t=performance.now();
    const wire=JSON.stringify(payload);
    const p=parseUIProgramPayload(JSON.parse(wire));
    const result=active?host.updateGeneration(item.id,p.generation,p.code,p.definitions,context,p.componentResults)
      :host.mount(item.id,p.code,p.definitions,p.componentResults,undefined,context);
    if(!result.error) active=true;
    const invalid=result.ops.some(op=>op[0]===1 && typeof op[2]!=="string");
    if(!result.error && !invalid) tree.apply(result.ops,p.generation);
    mountTimes.push(performance.now()-t);
    const seen=inspect(tree);
    const problem=[];
    if (result.error || invalid) problem.push("runtime");
    if (seen.leak) problem.push("source");
    if (seen.duplicate) problem.push("duplicate");
    if (!seen.visible && hadVisible) problem.push("disappeared");
    if (!seen.visible) empty++;
    if (problem.length) events.push({read,problem,text:seen.text,error:result.error?.code});
    hadVisible ||= seen.visible;
    if (prior===p.code && !p.componentResults && !p.definitions) sameCode++;
    prior=p.code;
    bytes+=Buffer.byteLength(wire);
    frames.push({read,final,payload:p});
  }
  // Always include exactly the four filmstrip boundaries for batched streams.
  const marks=[15,40,70].map(p=>Math.ceil(p*points.length/100));
  let offset=0;
  while(offset<points.length) {
    const end=Math.min(offset+step,marks.find(mark=>mark>offset)??points.length);
    const delta=points.slice(offset,end).join("");
    const t=performance.now();
    const payload=session.push(delta);
    timings.push(performance.now()-t);
    attempts++;
    offset=end;
    accept(payload,end,false);
  }
  const final=session.finish();
  if (!final) throw new Error("Final failed: "+item.id+" "+session.lastError);
  accept(final,points.length,true);
  host.unmount(item.id);
  return {frames,stats:{id:item.id,characters:points.length,attempts,errors,emitted:frames.length,
    empty,sameCode,bytes,compileMS:profile(timings),applyMS:profile(mountTimes),events,
    first:frames[0]?.read??null,finalText:tree.exportMarkdown()}};
}

export function exercise(payload, count=600) {
  const host=createSandboxHost({maxContexts:1});
  const tree=new VirtualNodeStore();
  const m=host.mount("stress",payload.code,payload.definitions,payload.componentResults,undefined,context);
  if (m.error) throw Error(m.error.message);
  tree.apply(m.ops,payload.generation);
  const elapsed=[], ops=[], sizes=[];
  for(let i=0;i<count+40;i++){
    const tabs=i%6===5;
    const target=tree.findElementsByType(tabs?"tabs":"slider")[0];
    const value=tabs ? ["single","room","all"][Math.floor(i/6)%3] : 1+(i*5)%12;
    const start=performance.now();
    const next=host.dispatchCallback("stress",target.props.onChange.$cb,[value],true);
    const encoded=JSON.stringify(next);
    tree.apply(JSON.parse(encoded).ops,payload.generation);
    if(next.error || next.nodeErrors?.length) throw Error("Interaction failed at "+i);
    if (i>=40) { elapsed.push(performance.now()-start);ops.push(next.ops.length);sizes.push(Buffer.byteLength(encoded)); }
    if (tree.findElementsByType(tabs?"tabs":"slider")[0].props.value !== value) throw Error("Stale value "+value);
  }
  host.unmount("stress");
  return {callbackMS:profile(elapsed),ops:profile(ops),wireBytes:profile(sizes)};
}

export function buildInput() {
  const cases=[...fixtures,...photographic,...diagnostics,...personalExamples].map(item=>({
    id:item.id,label:item.label,payload:compile(item),
    ...(item.checks?.length ? {steps:item.checks.map(([tag,event,value,expected])=>({
      tag,event,args:value===null?[]:[value],expected,
    }))} : {}),
  }));
  // Loading.lines belongs to trusted hosts. Keep this fixture outside the
  // model-visible registry and exercise the real compiler guard.
  const skeleton = {id:"six-lines", label:"通用六行加载", mdx:"<SixLines />"};
  cases.push({...skeleton, payload:compile(skeleton, {
    SixLines: defineComponent({source:'() => <Card><Loading variant="skeleton" lines={6} /></Card>'}),
  })});
  const ordered=cases.filter(c=>Object.keys(c.payload.definitions??{}).length>=2).map(({id,payload:p})=>{
    const host=createSandboxHost({maxContexts:2});
    const nodes=[];
    for (const defs of [p.definitions,Object.fromEntries(Object.entries(p.definitions).reverse())]) {
      const result=host.mount(id,p.code,defs,p.componentResults,undefined,context);
      nodes.push({count:result.ops.filter(o=>o[0]===1||o[0]===2).length,
        invalid:result.ops.filter(o=>o[0]===1 && typeof o[2]!=="string").length,error:result.error?.code});
      host.unmount(id);
    }
    return {id,nodes};
  });
  const streams=fixtures.filter(f=>f.stream).concat(probes);
  stream(probes[0]); // warm up
  const checks=streams.map(item=>stream(item).stats);
  const film=streams.filter(f=>f.label).map(item=>{
    const {frames,stats}=stream(item,5);
    if (stats.finalText!==checks.find(x=>x.id===item.id).finalText) throw Error("Unstable final "+item.id);
    return {id:item.id,characters:stats.characters,frames};
  });
  const actions=exercise(cases.find(c=>c.id==="stress").payload);
  const streamFingerprint=createHash("sha256").update(JSON.stringify(streams)).digest("hex");
  const fingerprint=createHash("sha256").update(JSON.stringify([fixtures,probes])).digest("hex");
  const reader=fixtures.find(f=>f.id==="reader");
  const feed=stream({id:"conversation",mdx:Array(5).fill(reader.mdx).join("\n\n")},6).frames;
  return {input:{cases,film,feed},results:{fingerprint,streamFingerprint,checks,ordered,actions}};
}
