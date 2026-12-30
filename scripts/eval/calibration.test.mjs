import assert from "node:assert/strict";
import test from "node:test";
import { createUISession } from "@intelligent-ui/compiler";
import { AGENT_COMPONENTS } from "../../examples/chat-agent/apps/server/src/openui/components.mjs";
import { SYSTEM_PROMPT } from "../../examples/chat-agent/apps/server/src/openui/prompt.mjs";
import { builtInCases, customCases, suiteHash } from "./cases.mjs";
import { REFERENCES } from "./references.mjs";
import { evaluateCase, scoreTurn } from "./score.mjs";
import { failures, summarize } from "./report.mjs";

const full = builtInCases("full");
const targets = {
  "01-weather": "entity.cards",
  "02-hotels": "entity.cards",
  "03-itinerary": "timeline.order",
  "04-data-compare": "table.rows",
  "05-calculator": "mortgage.payment",
  "06-transit": "entity.cards",
  "07-checklist-loopback": "T2/action.answer",
  "08-prose-moon": "prose.explanation",
  "09-prose-compound": "prose.sentences",
  "10-hotel-value": "quote.difference",
  "11-westlake-rainy": "rain.indoor",
  "12-hokkaido-budget": "chart.amounts",
  "13-prose-difference": "quote.exact",
  "14-photo-pair": "image.sources",
  "15-map-order": "map.coordinates",
  "16-revised-quote": "T2/quote.exact",
};

test("each case has a distinct prompt outside system examples, a review anchor and a paired control", () => {
  assert.deepEqual(full.map((s) => s.id), Object.keys(REFERENCES));
  assert.deepEqual(full.map((s) => s.id), Object.keys(targets));
  assert.equal(new Set(full.map((s) => s.prompt)).size, full.length);
  assert.ok(full.every((s) => s.check && !SYSTEM_PROMPT.includes(s.prompt)));
  assert.ok(builtInCases("quick").every((s) => full.includes(s)));
  assert.notEqual(suiteHash(full), suiteHash(builtInCases("quick")));
  assert.notEqual(suiteHash(full), suiteHash([{ ...full[0], prompt: "changed" }, ...full.slice(1)]));
});

function fixture(content, results, tool) {
  const ui = createUISession({
    programId: "calibration", components: AGENT_COMPONENTS, onlyWhenRichUI: true,
    fallbackOnError: false,
  });
  if (results) ui.setComponentResults(results);
  ui.push(content);
  return {
    done: { content, uiProgram: ui.finish(), uiValidation: { repair: "none" } },
    toolEvents: tool ? [{ name: tool, ok: true }] : [],
  };
}

for (const spec of full) {
  test("calibration · " + spec.id + " · " + targets[spec.id], async () => {
    const ref = REFERENCES[spec.id];
    async function play(negative) {
      let calls = 0;
      const turn = fixture(negative ? ref.bad ?? ref.good : ref.good, ref.results, spec.tool);
      const result = await evaluateCase(spec, {}, async () => {
        if (++calls === 1) return turn;
        return fixture(negative ? ref.badNext : ref.next);
      });
      assert.equal(calls, ref.next ? 2 : 1);
      return result;
    }
    const good = await play(false);
    assert.equal(good.passed, true, failures(good).join("\n"));
    const bad = await play(true);
    assert.equal(bad.passed, false);
    assert.deepEqual(failures(bad).map((s) => s.split(" · ")[0]), [targets[spec.id]]);
    assert.equal(bad.compiled, good.compiled, "A broken answer should still compile as readily as the control");
  });
}

test("response, render, required UI and prose metrics use their own populations", async () => {
  const plain = { output: "prose", expectPureProse: true };
  const rich = { output: "ui", requiresUi: true };
  const grade = async (spec, turn) => ({ ...spec, ...await scoreTurn(spec, turn, {}) });
  const text = fixture("短答");
  const ui = fixture("<Card><Text>呈现</Text></Card>");
  const cases = await Promise.all([
    grade(plain, text), grade(plain, ui), grade(rich, ui), grade(rich, text),
    grade(rich, { error: "断流" }), grade(plain, { done: { content: "   " } }),
    grade(plain, { done: { content: "降级", uiValidation: { repair: "fallback" } } }),
    grade(rich, { done: { content: "有正文", uiProgram: {} } }),
  ]);
  const s = summarize(cases);
  assert.equal(s.totalCases, 8);
  assert.equal(s.responseCount, 6);
  assert.equal(s.passCount, 2);
  assert.equal(s.zeroAnomalyCount, 4);
  assert.deepEqual([s.compiledCount, s.programCount], [2, 3]);
  assert.deepEqual([s.compiledUiCases, s.uiCases], [1, 4]);
  assert.deepEqual([s.pureProsePassCount, s.pureProseCases], [1, 4]);
  assert.equal(s.loopbackPassed, null);
  assert.equal(summarize([cases[0]]).compilePassPct, null);
  assert.equal(summarize([cases[0]]).compiledUiRate, "n/a");
});

test("leaked components, empty trees, perpetual loading, runtime exceptions and unwanted controls fail", async () => {
  const valid = fixture("<Text>OK</Text>").done.uiProgram;
  for (const turn of [
    { done: { content: '<WeatherCard id="w1" />' } },
    { done: { content: "原文", uiProgram: { ...valid, code: "__iui.render(() => null)" } } },
    { done: { content: "原文", uiProgram: { ...valid, code: "throw new Error('render failed')" } } },
    fixture("<Loading />"),
    fixture('<Card><Text>结果</Text><Input value="x" /></Card>'),
    fixture("¥undefined"),
  ]) {
    const result = await scoreTurn({ output: "any" }, turn, {});
    assert.equal(result.passed, false, result.rawMdx);
  }
});

test("tool availability and correct grounding are independent of successful mounting", async () => {
  const spec = full[0];
  const ref = REFERENCES[spec.id];
  const turn = fixture(ref.good, ref.results);
  for (const [tools, events, reason] of [
    [[], [], "服务未配置"], [[spec.tool], [], "未调用"], [[spec.tool], [{ name: spec.tool, ok: false }], "调用失败"],
  ]) {
    const result = await scoreTurn(spec, { ...turn, toolEvents: events }, { tools });
    assert.equal(result.compiled, true);
    assert.equal(result.passed, false);
    assert.ok(failures(result)[0].endsWith(reason));
  }
});

test("mortgage controls cannot pass by moving sliders beside a list of precomputed examples", async () => {
  const spec = full.find((s) => s.probe === "mortgage");
  const staticText = REFERENCES[spec.id].good.replace("payment.value.toFixed(2)", '"5851.11 元，7021 元，5000 元，10000 元，11923"');
  const result = await scoreTurn(spec, fixture(staticText), {});
  assert.equal(result.compiled, true);
  assert.equal(result.passed, false);
  assert.match(failures(result)[0], /^mortgage.payment .*120 \/ 3.6 \/ 20/);
});

test("custom packs cannot inject checks or send review notes, and second-turn errors count", async () => {
  const row = { id: "A01", prompt: "先看报价", check: "复核重点", followUp: "再看一遍", probe: "checklist" };
  for (const invalid of [[], [row, row], [{ ...row, id: "../x" }], [{ ...row, needsImage: "yes" }]]) {
    assert.throws(() => customCases(invalid));
  }
  const [spec] = customCases([row]);
  const messages = [];
  const result = await evaluateCase(spec, {}, async (...args) => {
    messages.push(args);
    if (messages.length === 2) throw new Error("HTTP 503");
    return fixture("报价");
  });
  assert.deepEqual(messages, [[row.prompt, undefined], [row.followUp, undefined]]);
  assert.equal(result.passed, false);
  assert.deepEqual(failures(result), ["T2/response · HTTP 503"]);
});
