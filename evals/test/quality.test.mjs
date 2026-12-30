import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { art, focusNames, offlineMedia, selectBriefs, validateBriefs } from "../runner/briefs.mjs";
import { imageViolations } from "../runner/interaction.mjs";
import { loadPack, prepare } from "../runner/pack.mjs";
import { replayDraft } from "../runner/replay.mjs";
import { axes, blankReview } from "../report/assessment.mjs";
import { grade, summarize, compareApproaches, coverage } from "../report/index.mjs";

const briefs = selectBriefs({all:true});
const target = id => briefs.find(b => b.id===id);
const contents = file => JSON.parse(readFileSync(new URL(file,import.meta.url),"utf8"));
const image = slug => '<Image alt="图" src="'+art(slug).src+'" />';

async function replay(t,id,answers) {
  const dir=mkdtempSync(join(tmpdir(),"iui-quality-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const pack=join(dir,"pack");
  prepare(pack,[target(id)]);
  answers.forEach((mdx,i) => writeFileSync(join(pack,"responses",id+"-0"+(i+1)+".mdx"),mdx));
  const cases=[];
  for (const c of loadPack(pack).cases) cases.push((await replayDraft(c)).result);
  return cases;
}

// Synthetic review inputs exercise decision boundaries only. They never enter a design report.
function sample(cases) {
  const run={version:2,runId:"test",lightOnly:true,suiteHash:"task",rubricHash:"rubric",cases};
  for (const c of cases) {
    assert.deepEqual(c.errors,[]);
    c.capture={evidenceHash:"h",steps:{light:c.interaction?.steps.length ?? 0}};
  }
  const review=blankReview(run);
  review.reviewer="fixture";review.model="unit";
  for (const [index,r] of review.reviews.entries()) {
    Object.assign(r,{scores:[4,4,4,4,4],note:"校准输入",owner:"generation",capability:"A",
      difference:[null,"structural","adapted"][index],preference:index===1?"tie":null});
    axes.forEach(k=>r.visual[k]=k+"观察");
    for (const c of r.checks) Object.assign(c,{status:"pass",evidence:"模拟证据"});
  }
  return {run,review,rows:()=>grade(run,review),reviews:review.reviews};
}

test("Balanced tasks, private follow-up evidence and reproducible CC0 material",()=>{
  const fields=["request","followUp","title"];
  for (const field of fields) assert.equal(new Set(briefs.map(b=>b[field])).size,32);
  for (const focus of Object.keys(focusNames)) for (const group of ["commerce","editorial"]) {
    const matching=selectBriefs({focus,group});
    assert.equal(matching.length,2);
    assert.equal(matching.filter(b=>+b.id.slice(1)>16).length,1);
  }
  for (const b of briefs) {
    assert.equal(b.checks.length,3);
    assert.ok(b.followUpChecks.length>=2);
    assert.ok(![b.request,...b.facts,b.followUp].some(s=>/<[A-Z]|\.mdx|<\//.test(s)));
  }
  for (const patch of [{images:{initial:4,changed:0}},{images:{initial:["ink-bowl"],changed:0}},
    {design:{...briefs[0].design,focus:"guess"}},{probe:{initial:" "}},{followUpChecks:[]}]) {
    assert.throws(()=>validateBriefs([{...briefs[0],...patch}]));
  }
  const media=offlineMedia(briefs.map(b=>({assets:b.assets.map(art)})));
  assert.equal(Object.keys(media).length,8);
  for (const entry of contents("../media/manifest.json")) {
    assert.equal(entry.license,"CC0");
    assert.equal(Buffer.from(media[art(entry.slug).src],"base64").subarray(0,2).toString("hex"),"ffd8");
  }
  assert.throws(()=>offlineMedia([{assets:[{...art("ink-bowl"),sha256:"changed"}]}]),/Unverified/);
});

test("Calibrate answer keys using enumeration and independent totals",()=>{
  function cheapest(veg,max) {
    const options=[];
    for (let a=0;a<=2;a++) for(let b=0;b<=3;b++) for(let c=0;c<=6;c++) {
      const v=6*a+3*c,n=v+4*b;
      if (v>=veg && n>=18 && n<=max) options.push([54*a+32*b+30*c+15,a,b,c]);
    }
    return options.sort((x,y)=>x[0]-y[0])[0];
  }
  assert.deepEqual(cheapest(6,18),[165,1,3,0]);
  assert.deepEqual(cheapest(9,20),[183,2,0,2]);
  const totals=[279+349,679-60+25,249+15+359+32];
  for(const n of totals) assert.ok(target("G01").checks.join().includes(String(n)));
  for(const [n,expected] of [[96,496],[160,800]]) {
    const cheapest=Math.min(...Array.from({length:Math.ceil(n/20)+1},(_,i)=>i*100+Math.max(0,n-i*20)*6));
    assert.equal(cheapest,expected);
    assert.ok(target("G04")[n===96?"checks":"followUpChecks"].join().includes(String(cheapest)));
  }
  const g06=target("G06");
  assert.ok(g06.checks.join().includes(String(cheapest(6,18)[0])));
  assert.ok(g06.followUpChecks.join().includes(String(cheapest(9,20)[0])));
  const g20=target("G20");
  assert.equal(Math.sign(60*4-240),0);
  assert.ok(g20.followUpChecks.join().includes(String(60*5-(240-30))));
  const g22=target("G22");
  for (const [room,fee,tax,deposit] of [[460,90,10,90],[480,0,12,70],[490,50,8,0]]) {
    for (const n of [3*room+fee,3*tax,3*tax+deposit]) assert.ok(g22.checks.join().includes(String(n)));
  }
});

test("Pictures in alt, duplicate URLs and partial fulfillment cannot earn a pass",async t=>{
  const cases=await replay(t,"G09",["天气晴朗。",image("lamp-top")+"\n\n"+image("lamp-top"),
    image("lamp-top")+"\n\n"+image("studio-square")]);
  const {rows}=sample(cases);
  assert.deepEqual(rows().map(c=>c.grade.fulfillment),["fail","fail","pass"]);
  assert.deepEqual(rows().map(c=>c.grade.accepted),[false,false,true]);
  assert.equal(summarize(rows()).requiredMissing,2);
  const reach=coverage(rows());
  assert.deepEqual(reach.initialTags.image,{tasks:1,drafts:2});
  assert.equal(reach.stages["首稿"].groups.editorial.accepted,0);
  assert.equal(reach.stages["追问"].groups.editorial.accepted,1);
  const {rows:missing}=sample(await replay(t,"G20",["3 人", "四人平价", "5 人"]));
  assert.throws(missing,/task evidence/);
  const exact={assets:target("G17").assets.map(art),imageRule:{only:["jade-bowl"]}};
  assert.equal(imageViolations(exact,[art("jade-bowl").src]).length,0);
  assert.ok(imageViolations(exact,[art("jade-bowl").src,art("ink-bowl").src]).length);
  assert.equal(imageViolations({...exact,imageRule:0},[]).length,0);
  assert.ok(imageViolations({...exact,imageRule:{only:[]}},[art("jade-bowl").src]).length);
});

test("Separate visual floor, task status, severity, capability, pairing and evidence",async t=>{
  const cases=await replay(t,"G24",["灯口待查。","先查底座。","E27。"]);
  const {run,review,rows,reviews:[a,b,c]}=sample(cases);
  assert.equal(summarize(rows()).accepted,3);
  a.scores=[5,2,5,5,4];
  assert.equal(rows()[0].grade.score,84);
  assert.equal(rows()[0].grade.visualPass,false);
  a.scores=[4,4,4,4,4];
  for (const x of ["B","C","D","E","unknown"]) {
    a.capability=x;
    assert.equal(rows()[0].grade.accepted,false);
  }
  a.capability="A";a.severity="P1";
  assert.equal(rows()[0].grade.accepted,false);
  assert.equal(rows()[0].grade.visualPass,true);
  a.severity=null;
  a.checks[0].status="unknown";
  assert.equal(rows()[0].grade.fulfillment,"unknown");
  a.checks[1].status="fail";
  assert.equal(rows()[0].grade.fulfillment,"fail");
  b.difference="constrained";c.difference="missed";
  assert.equal(rows()[1].grade.accepted,true);
  assert.equal(rows()[2].grade.accepted,false);
  for (const patch of [{visual:{}},{checks:[]},{checks:a.checks.toReversed()},{fulfillment:"pass"},{accepted:true}]) {
    const copy=structuredClone(review);
    Object.assign(copy.reviews[0],patch);
    assert.throws(()=>grade(run,copy));
  }
  assert.throws(()=>grade(run,{...review,reviews:[a,c]}));
  assert.throws(()=>grade(run,{...review,reviews:[a,b,b]}));
  assert.throws(()=>grade({...run,cases:cases.slice(1)},review));
  run.cases[0].mdx="后来修改的";
  assert.throws(rows,/Changed run/);
});

test("Initial evidence cannot substitute for a working local interaction or an alternate route",async t=>{
  const {rows,reviews}=sample(await replay(t,"G20",["同稿","同稿","新稿"]));
  for(const r of reviews) r.behavior={method:"none",status:"fail",evidence:"没有控件"};
  assert.throws(rows,/paired review/);
  reviews[1].difference="constrained";
  assert.throws(rows,/paired review/);
  reviews[1].difference="cosmetic";
  assert.equal(summarize(rows()).accepted,0);
  reviews[0].behavior={method:"native",status:"pass",evidence:"只看了初态"};
  assert.throws(rows,/task evidence/);
  reviews[0].behavior.method="manual";
  assert.throws(rows,/task evidence/);
});

test("Compare only reviewed original-task pairs, even when the changed task passes",()=>{
  const rows=[];
  for (const [id,a,b] of [["G01",true,true],["G02",true,false],["G03",false,true],["G04",false,false],["G05",null,true]]) {
    [a,b,true].forEach((result,i)=>rows.push({family:id,stage:i+1,taskHash:i===2?"other":"same",
      grade:result===null?null:{accepted:result,difference:[null,"structural","adapted"][i]}}));
  }
  assert.deepEqual(compareApproaches(rows),{total:5,compared:4,both:["G01"],firstOnly:["G02"],
    alternateOnly:["G03"],neither:["G04"],incomplete:["G05"],constrained:[]});
  rows[1].taskHash="changed";
  assert.deepEqual(compareApproaches(rows).incomplete,["G01","G05"]);
});

test("Real sandbox trace preserves previous chart values, reversal, stale recommendation and return",async t=>{
  const mdx=`const [cups, setCups] = useState(3);
const count = cups * 32;
const mix = Math.floor(count / 20) * 100 + Math.min(count % 20 * 6, 100);
const rent = 290 + count * 2.5;

## 每天多喝一杯，结论会变吗？

<Col>
  <Text weight="semibold">每天 {cups} 杯 · 八周共 {count} 杯</Text>
  <Slider min={1} max={6} step={1} value={cups} onChange={(v) => setCups(v)} />
  <Chart xAxis="plan" data={[{plan:"券和散买",cost:mix},{plan:"租机",cost:rent},{plan:"全散买",cost:6 * count}]} series={[{type:"bar",dataKey:"cost",label:"八周总支出"}]} valuePrefix="¥" showValueLabels={true} />
  <Text weight="semibold">{mix === rent ? "租机和最省的到店买法同价" : (mix < rent ? "到店买省 " : "租机省 ") + Math.abs(rent - mix) + " 元"}</Text>
</Col>

### 按现在的三杯安排

32 天共 96 杯。买 4 张 20 杯券，再单买 16 杯，合计 **496 元**。第 5 张券要 100 元，比散买剩下的 16 杯贵 4 元，过期不退。全散买要 576 元。

租金 260 元、配送回收 30 元、粉每杯 2.50 元，共 530 元。每天一起拿只跑一次，八周约花 256 分钟。除非省下这段路值得多付 34 元再做 32 次清理，否则选杯券。`;
  const c=(await replay(t,"G04",[mdx]))[0];
  assert.equal(c.interaction.status,"replayed");
  const {before,steps}=c.interaction;
  const five=steps.find(s=>s.args[0]===5).after;
  assert.deepEqual(five.graphics[0].props.data.map(d=>d.cost),[800,690,960]);
  assert.equal(five.controls[0].props.value,5);
  assert.match(five.markdown,/租机省 110 元/);
  assert.match(five.markdown,/按现在的三杯安排/);
  assert.equal(steps.at(-1).after.markdown,before.markdown);
});

test("Capture toggle states and refuse a foreign image revealed only after a tap",async t=>{
  const text='const [show, setShow] = useState(false);\n\n<Button label="开关" onClick={() => setShow(!show)} />\n\n';
  const [a,b]=await replay(t,"G28",[text+'<Text>{show ? "已显示" : "未显示"}</Text>',
    text+'{show && <Image src="https://outside.invalid/example" alt="图" />}']);
  assert.equal(a.interaction.status,"replayed");
  assert.match(a.interaction.steps[0].after.markdown,/已显示/);
  assert.equal(a.interaction.before.markdown,a.interaction.steps.at(-1).after.markdown);
  assert.match(b.errors.join(),/outside this task/);
});

test("A callback that leaves every probed state identical is not proof of interactivity",async t=>{
  const mdx='const [hint, setHint] = useState(false);\n\n<Button label="显示" onClick={() => setHint(false)} />\n\n'+image("snow-river");
  const [c]=await replay(t,"G28",[mdx]);
  assert.equal(c.interaction.status,"unchanged");
  assert.match(c.violations.join(),/未改变/);
  const {rows,reviews}=sample([c]);
  reviews[0].behavior={method:"native",status:"pass",evidence:"按钮可以调用"};
  assert.throws(rows,/task evidence/);
  reviews[0].behavior.status="fail";
  assert.equal(rows()[0].grade.accepted,false);
});
