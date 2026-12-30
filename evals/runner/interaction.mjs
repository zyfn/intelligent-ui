import { observe } from "../../examples/shared/observe-tree.mjs";
import { art } from "./briefs.mjs";

// An image in source, alt or a conditional branch is not a mounted image.
// This is a lower bound. Cropping, loading, ordering and attribution need a human-readable review.
export function imageViolations(item, urls) {
  if (urls.some(url => !item.assets.some(a => a.src === url))) {
    throw new Error("Image outside this task's asset list");
  }
  const rule = item.imageRule ?? 0;
  const mounted = new Set(urls);
  if (typeof rule === "number") return mounted.size >= rule
    ? [] : ["要求至少 " + rule + " 张不同图片，仅挂载 " + mounted.size + " 张"];
  const required = Array.isArray(rule) ? rule : rule.only;
  const errors = required.filter(s => !mounted.has(art(s).src)).map(s => "缺图 " + s);
  if (rule.only && urls.length !== required.length) errors.push("本稿限定 " + required.length + " 张，实际挂载 " + urls.length + " 张");
  return errors;
}

function inspect(store) {
  const controls = [], graphics = [];
  function visit(id) {
    const n = store.getNode(id);
    if (n.kind === "text") return;
    const p = n.props;
    const event = ["button","pressable"].includes(n.type) ? "onClick" : "onChange";
    if (["slider","select","radio-group","segmented-control","checkbox","button","pressable","input","textarea","date-picker"].includes(n.type)
      || p[event]?.$cb !== undefined) controls.push({tag:n.type,props:p,event});
    if (["chart","table","image"].includes(n.type)) graphics.push({tag:n.type,props:p});
    n.children.forEach(visit);
  }
  store.rootIds.forEach(visit);
  return {controls,graphics};
}

const enabled = c => !c.props.disabled && !c.props.loading && Number.isInteger(c.props[c.event]?.$cb);

// Compare all reachable props, including visual-only changes such as emphasis.
// Node and callback handles may be reallocated without a visible change.
function signature(tree) {
  function read(id) {
    const n = tree.getNode(id);
    return n.kind === "text" ? n.text : [n.type,n.props,n.children.map(read)];
  }
  return JSON.stringify(tree.rootIds.map(read),(key,v) => key === "$cb" ? 0 : v);
}

// Bound work for large domains. Always test returning to the initial value.
// For a single toggle button the second press may close it; never follow a host action.
function argumentsFor({tag,props:p}) {
  if (["button","pressable"].includes(tag)) return [[],[]];
  if (tag === "checkbox") {
    const value = p.checked ?? p.defaultChecked ?? false;
    return [[!value],[value]];
  }
  let values, current = p.value ?? p.defaultValue;
  if (tag === "slider") {
    const min = p.min ?? 0, max = p.max ?? 100, step = p.step ?? 1;
    if (!(step > 0 && max > min)) return [];
    const count = Math.floor((max-min)/step + 1e-9);
    if (!Number.isSafeInteger(count) || !count) return [];
    const indices = count <= 8 ? Array.from({length:count+1},(_,i) => i) : [0,Math.floor(count/2),count];
    values = indices.map(i => Number((min+i*step).toPrecision(12)));
    current ??= min;
  } else if (["radio-group","segmented-control","select"].includes(tag)) {
    values = (p.options ?? []).filter(o => !o.disabled).map(o => o.value);
    if (values.length > 9) values = [values[0],values[Math.floor(values.length/2)],values.at(-1)];
  } else return [];
  if (current === undefined || !values.some(v => v !== current)) return [];
  const pivot = values.indexOf(current);
  const rest = pivot < 0 ? values : values.slice(pivot+1).concat(values.slice(0,pivot).reverse());
  return [...new Set(rest.filter(v => v !== current)),current].map(v => [v]);
}

export async function probeInteraction(item, tree, dispatch) {
  const initial = inspect(tree);
  if (!initial.controls.length && !item.probe) return null;
  const state = () => {
    const seen = observe(tree,item.expect);
    if (seen.errors.length || !tree.rootIds.length) throw new Error("Invalid state " + seen.errors.join(", "));
    // Reject unlisted URLs on every transition. Initial-image requirements may change after a tap.
    imageViolations({...item,imageRule:0},seen.images);
    // Store patches mutate props in place. A retained reference would show
    // the restored values for every intermediate chart and control.
    return structuredClone({markdown:seen.markdown,...inspect(tree)});
  };
  const trace = {before:state(),steps:[]};
  if (!initial.controls.some(enabled)) return {...trace,status:"noCallback"};
  if (initial.controls.length !== 1) return {...trace,status:"manual"};
  const {tag,event} = initial.controls[0];
  const inputs = argumentsFor(initial.controls[0]);
  if (!inputs.length) return {...trace,status:"manual"};
  try {
    const start = signature(tree);
    let unchanged = true;
    for (const args of inputs) {
      const matches = inspect(tree).controls.filter(c => c.tag === tag && c.event === event && enabled(c));
      if (matches.length !== 1) return {...trace,status:"manual"};
      const next = await dispatch(matches[0].props[event].$cb,args);
      if (next.emittedActions?.length) return {...trace,status:"manual"};
      const after = state();
      if (signature(tree) !== start) unchanged = false;
      trace.steps.push({tag,event,args,after});
    }
    // A callable no-op is not evidence that the user can change anything.
    return {...trace,status:unchanged ? "unchanged" : "replayed"};
  } catch (error) {
    if (error.message.includes("outside this task")) throw error;
    return {...trace,status:"error",error:error.message};
  }
}
