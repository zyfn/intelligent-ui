function rates(key, hits, total) {
  const pct = total ? Math.round(1000 * hits / total) / 10 : null;
  return { [key + "Pct"]: pct, [key + "Rate"]: pct === null ? "n/a" : pct + "%" };
}

export function summarize(cases) {
  const count = (list, predicate) => list.filter(predicate).length;
  const programs = cases.filter((c) => c.programPresent);
  const required = cases.filter((c) => c.requiresUi);
  const prose = cases.filter((c) => c.expectPureProse);
  const readOnly = cases.filter((c) => !c.expectInteractiveForm);
  const loopback = cases.find((c) => c.category === "interactive-loopback");
  const totals = {
    totalCases: cases.length,
    passCount: count(cases, (c) => c.passed),
    responseCount: count(cases, (c) => c.responseOk),
    programCount: programs.length,
    compiledCount: count(programs, (c) => c.compiled),
    uiCases: required.length,
    compiledUiCases: count(required, (c) => c.hasUi && c.compiled),
    zeroAnomalyCount: count(cases, (c) => c.responseOk && !c.realError && !c.anomalies.length),
    pureProseCases: prose.length,
    pureProsePassCount: count(prose, (c) => c.pureProseRestrained),
    readOnlyCases: readOnly.length,
    unsolicitedFormCount: count(readOnly, (c) => c.hasFormControls),
    componentHitCount: count(required, (c) => c.compiled && (c.components ?? []).some((m) => m !== "FollowUp")),
    followUpCount: count(cases, (c) => c.hasFollowUp),
    repairedCount: count(cases, (c) => c.repair === "repaired"),
    fallbackCount: count(cases, (c) => c.repair === "fallback"),
    unknownRepairCount: count(cases, (c) => c.repair === "unknown"),
    loopbackPassed: loopback?.passed ?? null,
    sessionIds: cases.map(({ id, sessionId }) => ({ id, sessionId })),
  };
  return {
    ...totals,
    ...rates("pass", totals.passCount, cases.length),
    ...rates("response", totals.responseCount, cases.length),
    ...rates("compilePass", totals.compiledCount, programs.length),
    ...rates("compiledUi", totals.compiledUiCases, required.length),
    ...rates("zeroAnomaly", totals.zeroAnomalyCount, cases.length),
    ...rates("pureProseRestraint", totals.pureProsePassCount, prose.length),
    ...rates("unsolicitedForm", totals.unsolicitedFormCount, readOnly.length),
    ...rates("componentHit", totals.componentHitCount, required.length),
    ...rates("followUp", totals.followUpCount, cases.length),
  };
}

export function failures(c) {
  const failed = (turn, prefix) => (turn?.checks ?? []).filter((r) => !r.passed)
    .map((r) => prefix + r.id + " · " + r.detail);
  return [...failed(c, ""), ...failed(c.followUp, "T2/")];
}

const cell = (value) => String(value ?? "—").replaceAll("|", "\\|").replace(/[\r\n]+/g, " ")
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function markdown(report) {
  const { runId, suite, suiteHash, gitSha, health, summary: s, cases } = report;
  const ratio = (num, den, rate) => den ? `${num}/${den} (${rate})` : "n/a";
  const lines = [
    `# Intelligent UI · ${cell(suite)} · ${cell(health.mode)}`,
    "",
    `${runId} · 本地版本 ${gitSha} · 题集与规则 ${suiteHash}`,
    `模型 ${cell(health.model)} · 工具 ${health.toolCount ?? "?"} · 提示词摘要 ${health.promptHash?.slice(0, 16) ?? "未知"}`,
    "",
    `**整题自动通过 ${ratio(s.passCount, s.totalCases, s.passRate)}**。双轮题两轮均须通过。视觉、事实和建议质量仍需人工复核。`,
    "",
    "| 首轮指标 | 结果 |",
    "| --- | --- |",
    `| 有效非空响应 | ${ratio(s.responseCount, s.totalCases, s.responseRate)} |`,
    `| 载荷挂载成功 | ${ratio(s.compiledCount, s.programCount, s.compilePassRate)} |`,
    `| 要求 UI 且交付 UI | ${ratio(s.compiledUiCases, s.uiCases, s.compiledUiRate)} |`,
    `| 无渲染异常 | ${ratio(s.zeroAnomalyCount, s.totalCases, s.zeroAnomalyRate)} |`,
    `| 只需文字时保持克制 | ${ratio(s.pureProsePassCount, s.pureProseCases, s.pureProseRestraintRate)} |`,
    `| 未要求却出现表单 | ${ratio(s.unsolicitedFormCount, s.readOnlyCases, s.unsolicitedFormRate)} |`,
    `| 修复成功 / 降级 / 未知 | ${s.repairedCount} / ${s.fallbackCount} / ${s.unknownRepairCount} |`,
    "",
    "| 题号 | 自动结果 | 呈现 | 工具 | 总耗时 | 失败原因或复核重点 |",
    "| --- | --- | --- | ---: | ---: | --- |",
  ];
  for (const c of cases) {
    const mode = c.mode + (c.followUp ? " → " + (c.followUp.mode ?? "跳过") : "");
    lines.push(`| ${c.id} | ${c.passed ? "PASS" : "FAIL"} | ${mode} | ${c.toolCount + (c.followUp?.toolCount ?? 0)} | ${(c.elapsedMs / 1000).toFixed(1)}s | ${cell(failures(c).join(" · ") || c.check)} |`);
  }
  return lines.join("\n") + "\n";
}
