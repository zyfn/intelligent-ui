# Evaluating intelligent-ui

Use the layer that owns the claim. A model choosing the wrong hotel, a host component pairing the wrong price with a photo, and a renderer clipping the correct amount require different fixes.

| Question | Run | Evidence |
| --- | --- | --- |
| Does the SDK preserve meaning and behavior? | `npm run eval:golden` | Fixed MDX, emitted trees, actions, state and Web renderer output. Includes calibration tests for the grader. |
| Do TypeScript and Swift agree? | `node scripts/verify.mjs` | Architecture checks, shared fixtures, TypeScript, offline evaluation tests and SwiftPM tests. |
| Does the native UI look right? | `npm run gallery:export` | Simulator screenshots, scene manifest and a page for human review. |
| What can the public library express from an open brief? | [Generative design evaluation](../evals/README.md) · `npm run eval` | The executing agent writes three responses per task, reviews native output and checks changed states against explicit criteria. |
| Does Pi Assistant generate an appropriate reply? | `npm run eval:quick` or `npm run eval:full` | Separate HTTP sessions, model output, tools, repair, mounted content and task checks. |

Run `npm install` first. The offline command builds the packages and needs no model, credentials or external tools. Its CLI integration test runs against scripted native SSE events. Run `npm run test:agent` separately for the reference host's storage, tool and HTTP contracts.

## Fixed regression cases

- [Compiler goldens](../packages/compiler/test/eval-corpus.test.ts) specify expected copy, node counts or props and, where applicable, event arguments, action envelopes and `programState` snapshots. Rejections must match the expected diagnostic. The stream case checks that an incomplete host component keeps the last usable frame and recovers.
- [Web replay](../scripts/eval/gallery.test.mjs) mounts the shipped Gallery payloads unchanged. The catalog contains 69 presets for 32 primitives, 12 presets for five example host components and 18 technical scenes. The Web suite renders 17 scenes and checks the missing-capability contract separately for scene 18. It exercises the renderer's own control handlers. HTML assertions can detect dropped content but cannot measure browser layout.
- [Entity cases](../scripts/eval/entities.test.mjs) bind synthetic photos, prices and destinations to short IDs. They cover reverse hydration, partial failure, reordering, pruning, reopening a saved payload and zero versus missing prices. An emitted action establishes its intended destination. No external page is opened.
- [Calibration](../scripts/eval/calibration.test.mjs) runs [paired examples](../scripts/eval/references.mjs) through the same scorer as the live harness. Each negative must fail the designated check while retaining the positive example's compilation status. For example, the budget chart swaps two amounts while keeping the total correct. Record the calibration result separately from model performance.

When reporting a regression, keep the smallest input, component results, platform, host context, action sequence, first failed assertion and actual output. If a host component fails, try the equivalent primitive composition before assigning the cause to the SDK.

## Native visual review

Run on macOS with Xcode and an available iPhone simulator. A fresh output directory keeps captures from different revisions separate.

```sh
npm run gallery:export -- --output-dir .eval-runs/native-review
# Rebuild the review page from the existing catalog and captures
npm run gallery:export -- --html-only --output-dir .eval-runs/native-review
```

Open `gallery.html` inside the output directory. Keep its sibling `screenshots/` directory. The home screen, 12 featured scenes and 18 technical scenes produce 62 PNGs. The native test expects valid trees in both themes except for technical scene 18, which must display fallback Markdown. Missing images fail export unless `--allow-missing` is set. Use the same catalog revision when rebuilding HTML.

Review the original-size images in both themes. Check the first thing a reader sees, text and number alignment, image crops, labels, contrast and action ownership. Mark each relevant item **pass**, **needs fix** or **unreviewed**. Record the scene, theme, visible symptom and user impact. A missing screenshot stays unreviewed. A blank screen, misleading amount or wrong action target blocks acceptance even if other checks pass. Verify interaction and scrolling in the host separately. A successful export only confirms the capture and structural checks.

## Agent evaluation

Start [Pi Assistant](../examples/chat-agent/README.md) with a configured live model in a separate terminal. The default URL is `http://127.0.0.1:8787`. Configure the model and relevant tool credentials before starting.

```sh
npm run eval:quick -- --list
npm run eval:quick
npm run eval:full -- --gate
npm run eval:full -- --case 05-calculator --case 07-checklist-loopback
npm run eval:dashboard
```

The [quick set](../scripts/eval/cases.mjs) contains eight cases. Full adds eight more. Prompts are checked for exact duplication against the example host's system prompt. The scorer sends only the prompt or follow-up and real action context. It keeps answer keys and review instructions local.

| Cases | Automated check | Human check |
| --- | --- | --- |
| 01, 02, 06 | Successful matching tool, expected host component and distinct resolved entities visible in cards. Hotel and train cases need the corresponding travel tools enabled. | Dates, forecast relevance, inventory, price units, caveats and recommendation quality |
| 03, 04, 12, 15 | Timeline endpoints, six monthly sales cells and a tie, five chart amounts, map coordinates and route order | Feasibility, readable legends and actual map presentation |
| 05, 07 | Change each mortgage slider and recompute payments including zero interest. Toggle complementary checklist selections, inspect the emitted action and compare the second answer to the exact remaining set. | Control labels, units and clarity of feedback |
| 08–11, 13, 16 | Prose restraint, sentence and keyword checks, price differences and a revised quote in the same session | Explanation accuracy, advice, tone and acceptable alternative wording |
| 14 | Successful image search and two distinct image sources | Download success, provenance, subject identity, cropping and caption pairing |

### Reading a run

Reports live in `.eval-runs/<runId>/run.json` and `report.md`. `--runs-dir` changes the parent directory. `--no-save` suppresses the default run directory. `--out` and `--md` still write explicit copies. The timeout defaults to 180000 ms per request and can be set with `--timeout-ms`. After a successful health check, individual HTTP failures and missing final events count as failed cases and the run continues. `--gate` exits nonzero for any failed case or a non-live run.

**Automated pass** uses all attempted cases. Every required turn and check must pass. Other metrics describe the first turn. **Response** requires a completed nonempty reply. **UI mount** divides successful clean mounts by replies carrying a program. **Required UI** divides clean structured answers by cases explicitly asking for UI. Prose success can never inflate either count. A zero denominator displays as `n/a`. Required tool failures remain in the totals, with configuration and invocation details. The Pi server reports compiler errors as turn failures. It does not provide repair telemetry, so repair remains unknown.

The dashboard compares runs sharing a suite hash and execution mode. Check the actual model, tools and prompt hash before attributing changes. The Git SHA describes the local evaluator checkout. An external server may run another revision. The run records MDX and tool summaries, so review it before sharing. Complete entity payloads stay with the host. Use the session ID to retrieve the saved answer.

Agent screenshots are collected separately. Put the first turn at `screenshots/<id>.png` and the second at `screenshots/<id>-2.png` inside the run, then regenerate the dashboard. Missing evidence, failed automated checks and pending human reviews have separate filters. Visual verdicts are browser-local and do not rewrite the automated score.

### Extending the suite

For a review pack, pass `node scripts/eval-natural.mjs --cases path/to/pack.json --list` to validate the questions without contacting the host. Remove `--list` to run them. Each row requires a unique ID, a unique prompt and a review criterion. Optional fields include `group`, `needsImage` and a same-session `followUp` string.

```json
[
  {
    "id": "A01",
    "group": "Comparison",
    "prompt": "Show two different roof shapes with photos.",
    "needsImage": true,
    "followUp": "Which one would shed rain more quickly?",
    "check": "Both roofs are visible and the explanation refers back to the pictured slopes."
  }
]
```

External packs get read-only, render and optional first-turn image checks. A reviewer judges the free-form criterion. For a new built-in task, add a case and review focus, a falsifiable [probe](../scripts/eval/probes.mjs), a paired reference and its expected failure ID. Change the rubric revision in `suiteHash` when grading semantics change. Re-run `npm run eval:golden` before comparing new results.
