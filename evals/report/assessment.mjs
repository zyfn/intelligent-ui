import { hasText, sha } from "../runner/shared.mjs";

export const axes = ["视觉层级","排版细节","空间构图","色彩与表面","任务呈现"];
const roles = ["design","primitive","composition","macro","host","fixture","generation","unknown"];
const statuses = ["pass","fail","unknown"];
const digest = run => sha(JSON.stringify(run));

export function blankReview(run) {
  return {
    version:2, runId:run.runId, suiteHash:run.suiteHash, rubricHash:run.rubricHash, runHash:digest(run),
    reviewer:"", model:"", reviews:run.cases.filter(c => c.capture).map(c => ({
      id:c.id, evidenceHash:c.capture.evidenceHash, scores:null, visual:Object.fromEntries(axes.map(k => [k,""])),
      checks:c.criteria.map(criterion => ({criterion,status:null,evidence:""})),
      behavior:c.interaction ? {method:null,status:null,evidence:""} : null,
      note:"", severity:null, owner:null, capability:null, difference:null, preference:null,
    })),
  };
}

function validateBehavior(c,b,lightOnly) {
  if (!c.interaction) return b === null;
  if (!statuses.includes(b?.status) || !hasText(b.evidence) ||
      !["native","sandbox","manual","none"].includes(b.method)) return false;
  if (b.method === "none") return b.status !== "pass";
  const {status,steps} = c.interaction;
  if (b.method === "native" && !(lightOnly ? ["light"] : ["light","dark"])
    .every(t => steps.length > 0 && c.capture.steps?.[t] === steps.length && !c.capture.interactionErrors?.[t])) return false;
  if (b.method === "sandbox" && status !== "replayed") return false;
  if (b.status === "pass" && (status === "error" || status === "noCallback" ||
    (status === "manual" && b.method !== "manual") || Object.keys(c.capture.interactionErrors ?? {}).length)) return false;
  return true;
}

function validateChange(c,r,byId) {
  const first = byId.get(c.family + "-01");
  const identical = first?.mdx.trim() === c.mdx.trim();
  if (c.stage === 1) return r.difference === null && r.preference === null;
  if (c.stage === 3) return r.preference === null && ["adapted","missed","unknown"].includes(r.difference) &&
    !(identical && r.difference === "adapted" && c.target !== first.target);
  if (c.stage !== 2 || !first || c.taskHash !== first.taskHash) return false;
  if (r.difference === "unknown") return r.preference === "unknown";
  if (!first.capture || !["first","alternate","tie"].includes(r.preference)) return false;
  if (r.difference === "constrained") return c.allowSimilar === true;
  return r.difference === "cosmetic" || (r.difference === "structural" && !identical);
}

export function assess(run, review) {
  const byId = new Map(run.cases.map(c => [c.id,c]));
  if (review.runHash !== digest(run) || byId.size !== run.cases.length || !byId.size ||
      review.reviews.length !== run.cases.filter(c => c.capture).length) {
    throw new Error("Changed run or incomplete evidence roster");
  }
  const graded = new Map();
  for (const r of review.reviews) {
    const c = byId.get(r.id);
    if (!c?.capture || c.errors.length || !hasText(r.evidenceHash) || c.capture.evidenceHash !== r.evidenceHash ||
        graded.has(r.id)) throw new Error("Unmatched or duplicate evidence " + r.id);
    graded.set(r.id,null);
    if (r.scores === null) continue;
    if (![review.reviewer,review.model,r.note].every(hasText) || !Array.isArray(r.scores) || r.scores.length !== axes.length ||
        !r.scores.every(x => Number.isInteger(x) && x >= 0 && x <= 5) ||
        !axes.every(k => hasText(r.visual?.[k])) || new Set(axes.map(k => r.visual[k].trim())).size !== axes.length ||
        ![null,"P0","P1","P2","P3"].includes(r.severity) || !(r.owner === null || roles.includes(r.owner)) ||
        !["A","B","C","D","E","unknown"].includes(r.capability) ||
        !validateChange(c,r,byId)) throw new Error("Invalid visual or paired review " + r.id);
    if (!Array.isArray(r.checks) || !r.checks.length || r.checks.length !== c.criteria.length ||
        !r.checks.every((v,i) => v.criterion === c.criteria[i] && statuses.includes(v.status) && hasText(v.evidence)) ||
        !validateBehavior(c,r.behavior,run.lightOnly) || "fulfillment" in r || "accepted" in r) {
      throw new Error("Incomplete or inconsistent task evidence " + r.id);
    }
    const outcomes = r.checks.map(v => v.status);
    if (r.behavior) outcomes.push(r.behavior.status);
    if (c.violations.length) outcomes.push("fail");
    const fulfillment = outcomes.includes("fail") ? "fail" : outcomes.includes("unknown") ? "unknown" : "pass";
    if ((r.severity || fulfillment !== "pass" || r.capability !== "A") && !r.owner) {
      throw new Error("Provide the first layer to investigate " + r.id);
    }
    const score = r.scores.reduce((sum,v) => sum+v,0) * 4;
    const visualPass = score >= 80 && Math.min(...r.scores) >= 3;
    const blockers = [
      ...(!visualPass ? ["视觉未达标"] : []),
      ...c.violations,
      ...(fulfillment === "pass" ? [] : [fulfillment === "fail" ? "需求未满足" : "需求待验证"]),
      ...(["P0","P1"].includes(r.severity) ? [r.severity] : []),
      ...(r.capability !== "A" ? ["公开能力未证实"] : []),
      ...(![null,"structural","adapted","constrained"].includes(r.difference) ? ["变化未证实"] : []),
    ];
    graded.set(r.id,{...r,score,visualPass,fulfillment,blockers,accepted:!blockers.length});
  }
  return run.cases.map(c => ({...c,grade:graded.get(c.id) ?? null}));
}
