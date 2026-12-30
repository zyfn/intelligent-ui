import { detectRenderAnomalies, isAllowedActionUrl, parseUIProgramPayload, VirtualNodeStore } from "@intelligent-ui/protocol";
import { WebProgramSessionController } from "@intelligent-ui/web";
import { AGENT_COMPONENT_NAMES } from "../../examples/chat-agent/apps/server/src/openui/components.mjs";
import { prepareLoopback, scoreLoopback } from "./loopback.mjs";
import { elements, runProbe } from "./probes.mjs";

const controls = new Set(["slider", "radio-group", "checkbox", "input", "textarea", "select", "date-picker"]);
const componentTags = new RegExp("<(" + AGENT_COMPONENT_NAMES.join("|") + ")(?=[\\s/>])", "g");

function plainTextAnomalies(content) {
  const store = new VirtualNodeStore();
  store.apply([[1, 1, "markdown"], [2, 2, content], [4, 2, 1, 0], [4, 1, 0, 0]], 1);
  return detectRenderAnomalies(store, { extraTagNames: AGENT_COMPONENT_NAMES });
}

function checkTools(spec, tools, available, add) {
  if (spec.offline) add("tools.local", tools.every(t => t.name === "read"), "自包含任务不应调用外部工具");
  if (!spec.tool) return;
  const calls = tools.filter((t) => t.name === spec.tool);
  const ok = calls.some((t) => t.ok);
  const reason = ok ? "成功" : calls.length ? "调用失败"
    : available && !available.includes(spec.tool) ? "服务未配置" : "未调用";
  add("tools.required", ok, spec.tool + " · " + reason);
}

export async function scoreTurn(spec, turn, health) {
  const { done, frameCount = 0, toolEvents = [], streamedMdx } = turn;
  const rawMdx = typeof done?.content === "string" ? done.content : "";
  const program = done?.uiProgram;
  const repair = done?.uiValidation?.repair ?? "unknown";
  const checks = [];
  const add = (id, passed, detail) => checks.push({ id, passed: Boolean(passed), detail });
  const error = turn.error || (!done ? "未收到 SSE done" : !rawMdx.trim() ? "回复为空"
    : done.mode && health.mode && done.mode !== health.mode ? "执行模式与 health 不一致" : null);
  const result = {
    responseOk: !error, programPresent: program != null, error, realError: error, checks,
    hasUi: false, compiled: false, mode: "error", tags: [], components: [], hasFollowUp: false,
    hasCard: false, hasFormControls: false, imageCount: 0, anomalies: [],
    pureProseRestrained: spec.output === "prose" ? false : null,
    rawMdx, rawExcerpt: rawMdx.slice(0, 420), frameCount, repair,
    diagnosticCodes: done?.uiValidation?.diagnosticCodes ?? [],
    ...(streamedMdx && streamedMdx !== rawMdx ? { streamedMdx } : {}),
    toolEvents, toolCount: toolEvents.length,
  };
  add("response", !error, error ?? "收到完整的非空回复");
  if (error) return { ...result, passed: false };
  checkTools(spec, toolEvents, health.tools, add);

  const controller = new WebProgramSessionController("eval");
  try {
    let nodes = [];
    let text = rawMdx.trim();
    if (program != null) {
      const step = await controller.load(parseUIProgramPayload(program));
      if (step.error) throw new Error(step.error.code + " · " + step.error.message);
      nodes = elements(controller.store);
      text = controller.store.exportMarkdown();
      result.tags = [...new Set(nodes.map((n) => n.type))].sort();
      result.hasUi = result.tags.some((tag) => tag !== "markdown" && tag !== "message-break");
      result.hasCard = result.tags.includes("card");
      result.hasFormControls = result.tags.some((tag) => controls.has(tag));
      result.components = [...new Set([...rawMdx.matchAll(componentTags)].map((m) => m[1]))].sort();
      result.hasFollowUp = result.components.includes("FollowUp");
      result.imageCount = new Set(nodes.filter((n) => n.type === "image" && isAllowedActionUrl(n.props.src))
        .map((n) => n.props.src)).size;
      result.anomalies = detectRenderAnomalies(controller.store, { extraTagNames: AGENT_COMPONENT_NAMES });
      if (!controller.store.rootIds.length || (!text && !result.imageCount && !result.tags.includes("svg"))) {
        throw new Error("挂载后没有可见内容");
      }
      if (result.tags.includes("loading")) throw new Error("最终结果仍有加载占位");
    } else {
      result.anomalies = plainTextAnomalies(rawMdx);
    }
    result.visibleText = text;
    result.mode = repair === "fallback" ? "fallback" : program ? "ui" : "prose";
    if (repair === "fallback") result.realError = "编译修复失败，已降级";
    if (result.anomalies.length) result.realError = "异常输出 " + result.anomalies.map((a) => a.pattern).join(", ");
    add("render", !result.realError, result.realError ?? "输出无已知渲染异常");
    result.compiled = result.programPresent && !result.realError;
    if (spec.output === "ui") add("output.ui", result.hasUi && result.compiled, "需要有效的结构化界面");
    if (spec.output === "prose") {
      result.pureProseRestrained = result.mode === "prose" && !result.realError
        && !/<[A-Z][\w]*(?=[\s/>])|!\[.*?\]\(|^\s*\|.*\||^\s*```/m.test(rawMdx);
      add("output.prose", result.pureProseRestrained, "只需简短文字");
    }
    if (!spec.interactive) add("output.readOnly", !result.hasFormControls, "无需用户填写或调节");
    if (spec.needsImage) {
      const required = spec.minImages ?? 1;
      add("image.sources", result.imageCount >= required, `不同有效图片地址 ${result.imageCount}/${required}，加载与图文匹配需复核`);
    }
    await runProbe(spec, { program, controller, text, nodes, components: result.components }, add);
  } catch (err) {
    result.realError = err.message;
    add("evaluation", false, err.message);
  } finally {
    await controller.unmount();
  }
  return { ...result, passed: checks.every((c) => c.passed) };
}

// ask() takes only the user message and optional action context. Do not pass case
// descriptions, grading notes, reference answers or fabricated state to the agent.
export async function evaluateCase(spec, health, ask) {
  const start = Date.now();
  const checklist = spec.probe === "checklist";
  const category = checklist ? "interactive-loopback" : spec.interactive ? "interactive"
    : spec.output === "prose" ? "pure-prose" : "read-only";
  const send = async (content, context) => {
    try { return await ask(content, context); }
    catch (err) { return { error: err.message }; }
  };
  const first = await send(spec.prompt);
  const result = {
    id: spec.id, group: spec.group, category, prompt: spec.prompt, check: spec.check,
    expectPureProse: spec.output === "prose", expectInteractiveForm: Boolean(spec.interactive),
    requiresUi: spec.output === "ui", needsImage: Boolean(spec.needsImage),
    screenshotFile: `screenshots/${spec.id}.png`,
    ...await scoreTurn(spec, first, health),
  };

  if (spec.followUp || checklist) {
    let action;
    if (checklist) {
      try {
        action = await prepareLoopback(first.done?.uiProgram);
        result.checks.push({ id: "action.state", passed: true, detail: "两组互补勾选和动作上下文一致" });
      } catch (err) {
        result.checks.push({ id: "action.state", passed: false, detail: err.message });
      }
    }
    const prompt = action?.content ?? spec.followUp;
    if (prompt && result.responseOk) {
      const second = await send(prompt, action?.context);
      const target = spec.followUpAmount
        ? { output: "prose", offline: true, probe: "onlyAmount", amount: spec.followUpAmount }
        : { output: checklist ? "prose" : "any", offline: checklist };
      const follow = await scoreTurn(target, second, health);
      if (action) {
        const verdict = scoreLoopback(action, follow.visibleText);
        follow.checkedItems = action.checkedItems;
        follow.checks.push({ id: "action.answer", passed: verdict.passed,
          detail: `漏报 ${verdict.missing.join("、") || "无"}，多报 ${verdict.unexpected.join("、") || "无"}` });
        follow.passed &&= verdict.passed;
      }
      result.followUp = { ...follow, prompt, excerpt: follow.rawExcerpt, screenshotFile: `screenshots/${spec.id}-2.png` };
    } else {
      result.followUp = { passed: false, prompt, checks: [{ id: "turn.skipped", passed: false, detail: "首轮或动作失败，未发送追问" }] };
    }
    result.passed &&= result.followUp.passed;
  }
  result.elapsedMs = Date.now() - start;
  return result;
}
