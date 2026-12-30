import { detectRenderAnomalies } from "@intelligent-ui/protocol";
import { renderStoreToVNode, WebProgramSessionController } from "@intelligent-ui/web";
import { sanitizeClientContext } from "../../examples/chat-agent/apps/server/src/openui/prompt.mjs";

export const CHECKLIST_ITEMS = ["滑雪镜", "头盔", "手套", "雪袜", "护腕"];
export const CHECKLIST_QUESTION = "只列出还没勾选的装备名称，不要解释。";
const BUTTON_LABEL = "检查遗漏";
export const CHECKLIST_PROMPT =
  `做一份滑雪装备清单，只列${CHECKLIST_ITEMS.join("、")}，名称保持原样，每项可单独勾选，初始都不勾。` +
  `加一个“${BUTTON_LABEL}”按钮，点击时只把已勾选的装备名称作为上下文带给助手，发送这句话：“${CHECKLIST_QUESTION}”`;

function checkStep(controller, step) {
  if (step.error) throw new Error(`Checklist: ${step.error.code} ${step.error.message}`);
  const anomaly = step.anomalies?.[0] ?? detectRenderAnomalies(controller.store)[0];
  if (anomaly) throw new Error(`Checklist: render anomaly ${anomaly.pattern}`);
  return step.emittedActions ?? [];
}

// Use the Web renderer's own event handlers (including its callback vs. declarative
// action precedence). Every dispatch may replace handles, so re-render after each one.
function renderChecklist(controller, selected) {
  const boxes = new Map();
  const buttons = [];
  let callback;
  const actions = [];
  renderStoreToVNode(
    controller.store,
    (tag, props, ...children) => {
      const text = children.map((c) => typeof c === "string" ? c : c?.text).join("").trim();
      if (props?.["data-iui"] === "checkbox") {
        if (boxes.has(text)) throw new Error(`Checklist: duplicate checkbox "${text}"`);
        boxes.set(text, children.find((c) => c?.props?.type === "checkbox")?.props);
      }
      if ((tag === "button" || props?.role === "button") && text === BUTTON_LABEL) buttons.push(props);
      return { text: props?.["aria-hidden"] === "true" ? "" : text, props };
    },
    {
      onCallback: (id, args) => { callback = controller.dispatchCallback(id, args); },
      onAction: (action) => actions.push(action),
    }
  );
  if (boxes.size !== CHECKLIST_ITEMS.length) throw new Error(`Checklist: expected ${CHECKLIST_ITEMS.length} checkboxes, got ${boxes.size}`);
  for (const item of CHECKLIST_ITEMS) {
    const box = boxes.get(item);
    if (!box || box.disabled) throw new Error(`Checklist: missing or disabled checkbox "${item}"`);
    if (box.checked !== selected.includes(item)) throw new Error(`Checklist: incorrect checked state for "${item}"`);
  }
  return {
    async check(name) {
      boxes.get(name).onChange();
      if (!callback) throw new Error(`Checklist: no change callback for "${name}"`);
      if (checkStep(controller, await callback).length) throw new Error("Checklist: unexpected action on toggle");
    },
    async submit() {
      if (buttons.length !== 1 || buttons[0].disabled) throw new Error(`Checklist: expected one enabled "${BUTTON_LABEL}" button`);
      buttons[0].onClick();
      if (callback) actions.push(...checkStep(controller, await callback));
      if (actions.length !== 1 || actions[0].type !== "continue_conversation") {
        throw new Error("Checklist: expected one continue_conversation action");
      }
      return actions[0].payload;
    },
  };
}

async function exerciseSelection(program, checkedItems) {
  const controller = new WebProgramSessionController("eval-checklist");
  try {
    if (checkStep(controller, await controller.load(program)).length) {
      throw new Error("Checklist: unexpected action before interaction");
    }
    const selected = [];
    let view = renderChecklist(controller, selected);
    for (const item of checkedItems) {
      await view.check(item);
      selected.push(item);
      view = renderChecklist(controller, selected);
    }

    const payload = await view.submit();
    const message = payload?.message || payload?.text || payload?.prompt || payload?.label;
    if (typeof message !== "string" || message.trim() !== CHECKLIST_QUESTION) {
      throw new Error("Checklist: action must send the requested question verbatim");
    }
    // Match the actual POST /messages boundary. Never synthesize state or pass
    // the answer key (unchecked names) to the assistant.
    const context = sanitizeClientContext(payload.context);
    if (!context?.ok) throw new Error(context?.error ?? "Checklist: action is missing context");
    const serialized = JSON.stringify(context.value);
    const uncheckedItems = CHECKLIST_ITEMS.filter((item) => !checkedItems.includes(item));
    if (checkedItems.some((item) => !serialized.includes(item)) || uncheckedItems.some((item) => serialized.includes(item))) {
      throw new Error("Checklist: context must contain only the selected equipment names");
    }
    return { content: message.trim(), context: context.value, checkedItems, uncheckedItems };
  } finally {
    await controller.unmount();
  }
}

export async function prepareLoopback(program) {
  if (!program?.code) throw new Error("Checklist: missing first-turn UI program");
  // Complementary selections exercise all controls and rule out a static action
  // that happens to guess the evaluated subset. Only the second action is sent.
  await exerciseSelection(program, CHECKLIST_ITEMS.filter((_, i) => i % 2 === 1));
  return exerciseSelection(program, CHECKLIST_ITEMS.filter((_, i) => i % 2 === 0));
}

export function scoreLoopback({ checkedItems, uncheckedItems }, visibleText) {
  const text = visibleText ?? "";
  const missing = uncheckedItems.filter((item) => !text.includes(item));
  const unexpected = checkedItems.filter((item) => text.includes(item));
  // Allow Markdown lists, order changes, punctuation and simple conjunctions.
  const extra = CHECKLIST_ITEMS.reduce((s, name) => s.replace(name, ""), text)
    .replace(/[\s\p{P}\d+•和与及]/gu, "");
  if (extra) unexpected.push(extra.slice(0, 80));
  return { passed: !missing.length && !unexpected.length, missing, unexpected };
}
