import { compileMdx } from "@intelligent-ui/compiler";
import { parseUIProgramPayload, VirtualNodeStore } from "@intelligent-ui/protocol";
import { EmbeddedWebSandboxHost, renderStoreToVNode } from "@intelligent-ui/web";
import { hasText, sha } from "./shared.mjs";
import { observe } from "../../examples/shared/observe-tree.mjs";
import { imageViolations, probeInteraction } from "./interaction.mjs";

// Keep generated input on the compiler + bundled Web sandbox path. Never import
// answer files as modules or accept precompiled payloads from the author.
export async function replayDraft(c, { lightOnly = true } = {}) {
  const result = {...c, caseHash:sha(JSON.stringify(c)), mdxBytes:Buffer.byteLength(c.mdx),
    errors:[], observations:[], violations:[]};
  let phase = "submission";
  let host;
  try {
    if (!hasText(c.mdx)) throw new Error("Missing or empty draft");
    if (/^\s*(?:```|~~~)/.test(c.mdx)) throw new Error("Unexpected code fence around answer");
    if (/<(?:Markdown|Loading)(?:[\s/>])/.test(c.mdx)) throw new Error("Host-only tag in public draft");
    phase = "compile";
    const compiled = compileMdx(c.mdx, {
      programId:"evaluation-" + c.id, generation:1, fallbackMarkdown:"EVAL FALLBACK " + c.id,
      components:{}, stripDisallowedProps:false, validateInitialRender:true,
      failOnRenderAnomaly:true,
    });
    result.diagnostics = compiled.diagnostics ?? [];
    if (result.diagnostics.some(d => d.code === "RESIDUAL_TOOL_MARKUP")) {
      throw new Error("Unexpected tool markup");
    }
    phase = "wire";
    const wire = JSON.stringify(compiled.payload);
    const payload = parseUIProgramPayload(JSON.parse(wire));
    result.payloadBytes = Buffer.byteLength(wire);
    phase = "mount";
    const tree = new VirtualNodeStore();
    host = new EmbeddedWebSandboxHost(1);
    const apply = step => {
      if (step.error) throw new Error(step.error.message);
      if (!tree.apply(step.ops,payload.generation)) throw new Error("Rejected generation");
    };
    apply(await host.mount(c.id,payload.code,payload.definitions,payload.componentResults));
    const themes = {};
    for (const theme of lightOnly ? ["light"] : ["dark","light"]) {
      apply(await host.updateHostContext(c.id,{theme,breakpoint:"compact",locale:"zh-CN"}));
      const seen = observe(tree,c.expect);
      if (seen.errors.length) throw new Error(theme + ": " + seen.errors.join(", "));
      for (const issue of imageViolations(c,seen.images)) result.violations.push(theme + " " + issue);
      if (!seen.images.length && !hasText(seen.markdown) && !Object.keys(seen.counts)
        .some(tag => ["map","chart","math","svg","input","textarea","date-picker","slider"].includes(tag))) {
        throw new Error("No visible content");
      }
      themes[theme] = seen.counts;
      const vnode = renderStoreToVNode(tree,(tag,props,...children) => ({tag,props,children}));
      if (!vnode || vnode.props?.["data-iui"] === "surface-empty") throw new Error("Empty Web surface");
      if (theme === "light") Object.assign(result,seen);
    }
    result.themeTags = themes;
    phase = "interaction";
    result.interaction = await probeInteraction(c,tree,async (id,args) => {
      const step = await host.dispatchCallback(c.id,id,args,true);
      apply(step);
      return step;
    });
    if (c.probe && result.interaction?.status === "noCallback") result.violations.push("要求交互，初始树没有可用的本地回调");
    if (c.probe && result.interaction?.status === "unchanged") result.violations.push("要求交互，所有采样输入都未改变观察内容");
    result.observations.push(...result.violations);
    if (result.interaction && result.interaction.status !== "replayed") {
      result.observations.push("需核对交互 · " + result.interaction.status);
    }
    return { result, payload };
  } catch (err) {
    result.errors.push(phase + ": " + err.message);
    return {result};
  } finally {
    if (host) await host.unmount(c.id);
  }
}
