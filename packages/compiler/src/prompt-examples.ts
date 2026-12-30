/**
 * Optional curated few-shot cases for `generateSystemPromptSchema({ examples })`.
 *
 * Built-in defaults (`DEFAULT_PROMPT_EXAMPLES`) are strictly domain-agnostic and rely ONLY on
 * native primitives (zero host-component or industry coupling). Every built-in case compiles cleanly
 * under `compileMdx(..., { validateInitialRender: true })`.
 *
 * Hosts can keep `DEFAULT_PROMPT_EXAMPLES` (default), supply domain-specific cases via
 * `options.examples`, or disable examples entirely via `options.examples: false`.
 */

export interface PromptExample {
  readonly id: string;
  readonly scenario: string;
  readonly userPrompt: string;
  /** Optional concise summary of grounded tool/context data available in this turn. */
  readonly groundedContext?: string;
  /** Complete, concrete Restricted MDX reply. */
  readonly idealMdx: string;
  /** Host components referenced in `idealMdx`; built-in cases auto-filter if unregistered. */
  readonly requiredComponents?: readonly string[];
  /** Core or extended primitives referenced in `idealMdx`; built-in cases auto-filter if disabled. */
  readonly requiredPrimitives?: readonly string[];
  /** Extended primitives referenced in `idealMdx`; built-in cases auto-filter if disabled. */
  readonly requiredExtendedPrimitives?: readonly string[];
  /** Set true if `idealMdx` uses interactive form controls or `useState()`. */
  readonly requiresInteractiveForms?: boolean;
}

export const DEFAULT_PROMPT_EXAMPLES: readonly PromptExample[] = [
  {
    id: "data-chart-table",
    scenario: "Structured comparison with chart and table",
    userPrompt: "Compare Q1–Q4 revenue ($k) for Plan A vs Plan B.",
    groundedContext: "Quarterly revenue in thousands of dollars. Plan A [120, 135, 142, 150]. Plan B [95, 128, 165, 196].",
    idealMdx: `Plan B passed A in **Q3**. It finished Q4 ahead by **$46k**. Over the whole year the lead was $37k ($584k vs $547k).

<Chart
  xAxis="quarter"
  valuePrefix="$"
  valueSuffix="k"
  data={[
    { quarter: "Q1", planA: 120, planB: 95 },
    { quarter: "Q2", planA: 135, planB: 128 },
    { quarter: "Q3", planA: 142, planB: 165 },
    { quarter: "Q4", planA: 150, planB: 196 }
  ]}
  series={[
    { type: "line", dataKey: "planA", label: "Plan A" },
    { type: "line", dataKey: "planB", label: "Plan B" }
  ]}
/>

| Quarter | Plan A | Plan B | B vs A |
| --- | ---: | ---: | ---: |
| Q1 | $120k | $95k | -21% |
| Q2 | $135k | $128k | -5% |
| Q3 | $142k | $165k | +16% |
| Q4 | $150k | $196k | +31% |`,
    requiredPrimitives: ["table"],
    requiredExtendedPrimitives: ["chart"],
  },
  {
    id: "interactive-calculator",
    scenario: "Interactive reactive calculator",
    userPrompt: "Build a quick monthly savings estimator.",
    idealMdx: `const [monthly, setMonthly] = useState(500);
const annual = monthly * 12;

<Card>
  <Row justify="between" align="baseline">
    <Text>Monthly deposit</Text>
    <Text weight="semibold" tabularNums={true}>{"$" + monthly}</Text>
  </Row>
  <Slider min={100} max={2000} step={50} value={monthly} onChange={setMonthly} />
  <Row justify="between" align="baseline">
    <Text>After 12 months</Text>
    <Text variant="number-lg" tabularNums={true}>{"$" + annual}</Text>
  </Row>
  <Text variant="caption" color="secondary">Twelve equal deposits. Excludes interest and fees.</Text>
</Card>`,
    requiredPrimitives: ["card", "row", "text", "slider"],
    requiresInteractiveForms: true,
  },
];

export function filterApplicablePromptExamples(
  examples: readonly PromptExample[],
  registeredComponents: ReadonlySet<string>,
  disabledPrimitives: ReadonlySet<string>,
  allowStateHooks: boolean,
  enforceRequirements: boolean
): readonly PromptExample[] {
  if (!enforceRequirements) return examples;
  return examples.filter((ex) => {
    const componentsOk = (ex.requiredComponents ?? []).every((name) => registeredComponents.has(name));
    const neededPrims = [...(ex.requiredPrimitives ?? []), ...(ex.requiredExtendedPrimitives ?? [])];
    const primsOk = neededPrims.every((tag) => !disabledPrimitives.has(tag));
    const stateOk = !ex.requiresInteractiveForms || allowStateHooks;
    return componentsOk && primsOk && stateOk;
  });
}

export function formatPromptExamplesSection(examples: readonly PromptExample[]): string[] {
  if (examples.length === 0) return [];
  const lines: string[] = ["", "## Examples"];
  for (const ex of examples) {
    lines.push("", `### ${ex.scenario}`);
    lines.push(`User: ${ex.userPrompt}`);
    if (ex.groundedContext) {
      lines.push(`Data: ${ex.groundedContext}`);
    }
    lines.push("Reply:");
    lines.push(ex.idealMdx);
  }
  return lines;
}
