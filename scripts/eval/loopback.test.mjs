import assert from "node:assert/strict";
import test from "node:test";
import { compileMdx } from "@intelligent-ui/compiler";
import { CHECKLIST_ITEMS, CHECKLIST_QUESTION, prepareLoopback, scoreLoopback } from "./loopback.mjs";

function checklist({
  context = "{ packed: selected.value }",
  message = CHECKLIST_QUESTION,
  checked = "selected.value.includes(item)",
  disabled = false,
} = {}) {
  const action = `{ type: "issue_new_turn", payload: { message: ${JSON.stringify(message)}, context: ${context} } }`;
  const mdx = `export const selected = signal([]);
const items = ${JSON.stringify([...CHECKLIST_ITEMS].reverse())};
const send = useAction();
<Card>
  {items.map((item) => <Checkbox key={item} label={item} checked={${checked}}
    onChange={(v) => selected.set(v ? selected.value.concat([item]) : selected.value.filter((x) => x !== item))} />)}
  <Button label="检查遗漏" disabled={${disabled}} onClick={() => send(${action})} />
</Card>`;
  return compileMdx(mdx, { programId: "checklist-test", fallbackMarkdown: "Checklist" }).payload;
}

const expected = {
  content: CHECKLIST_QUESTION,
  context: { packed: ["滑雪镜", "手套", "护腕"] },
  checkedItems: ["滑雪镜", "手套", "护腕"],
  uncheckedItems: ["头盔", "雪袜"],
};

test("checklist forwards the live useAction payload after independent toggles", async () => {
  assert.deepEqual(await prepareLoopback(checklist()), expected);
});

test("checklist rejects missing, inert, coupled and blocked controls", async () => {
  await assert.rejects(prepareLoopback(null), /missing first-turn/);
  await assert.rejects(prepareLoopback(checklist({ checked: "false" })), /incorrect checked state/);
  await assert.rejects(prepareLoopback(checklist({ checked: "selected.value.length > 0" })), /incorrect checked state/);
  await assert.rejects(prepareLoopback(checklist({ disabled: true })), /enabled/);
});

test("checklist rejects missing state, guessed answers and hints in either outgoing field", async () => {
  await assert.rejects(prepareLoopback(checklist({ context: "{}" })), /missing context/);
  await assert.rejects(prepareLoopback(checklist({ context: JSON.stringify(expected.context) })), /only the selected/);
  await assert.rejects(prepareLoopback(checklist({ context: "{ packed: selected.value, hint: items }" })), /only the selected/);
  await assert.rejects(prepareLoopback(checklist({ message: CHECKLIST_QUESTION + "头盔、雪袜" })), /verbatim/);
});

test("checklist scores the exact remaining set from visible output, allowing Markdown and different order", () => {
  assert.deepEqual(scoreLoopback(expected, "- **雪袜**\n- 头盔"), { passed: true, missing: [], unexpected: [] });
  assert.deepEqual(scoreLoopback(expected, "头盔、手套"), { passed: false, missing: ["雪袜"], unexpected: ["手套"] });
  for (const answer of ["", "护", CHECKLIST_ITEMS.join("、"), "头盔、雪袜、雪板", "头盔、雪袜、雪袜", "头盔、雪袜已勾选"]) {
    assert.equal(scoreLoopback(expected, answer).passed, false, answer);
  }
});
