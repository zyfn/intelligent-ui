// Offline renderer verification only. No scripts or remote assets are loaded.
import {writeFileSync, mkdirSync} from "node:fs";
import {resolve, join} from "node:path";
import {compileMdx} from "@intelligent-ui/compiler";
import {createSandboxHost} from "@intelligent-ui/sandbox-runtime";
import {VirtualNodeStore} from "@intelligent-ui/protocol";
import {renderStoreToHtml, DARK_WEB_THEME_TOKENS, DEFAULT_WEB_THEME_TOKENS} from "@intelligent-ui/web";
import {fixtures} from "../../examples/shared/testing/scenarios.mjs";

const dir=resolve(process.argv[2]);
mkdirSync(dir,{recursive:true});
const ledger=fixtures.find(s=>s.id==="ledger").mdx;
const samples=[
  ["cost","四个月的收支差额",'<Chart data={[{m:"四月",v:525},{m:"五月",v:-182.50},{m:"六月",v:340},{m:"七月",v:-79}]} xAxis="m" series={[{type:"bar",dataKey:"v",label:"月度结余"}]} valuePrefix="¥" showValues />'],
  ["line","双序列与缺失记录",'<Chart data={[{m:"周一",a:27,b:18},{m:"周二",a:19,b:24},{m:"周三",a:23},{m:"周四",a:25,b:18},{m:"周五",a:30,b:21}]} xAxis="m" series={[{type:"area",dataKey:"a",label:"计划"},{type:"line",dataKey:"b",label:"实际"}]} />'],
  ["expense","四项支出分布",'<Chart data={[{k:"交通",n:400},{k:"住宿",n:650},{k:"餐饮",n:270},{k:"门票",n:180}]} xAxis="k" series={[{type:"pie",dataKey:"n",label:"项目"}]} valuePrefix="¥" />'],
  ["stack","抵扣与费用",'<Chart data={[{k:"五月",a:-23,b:91},{k:"六月",a:-64,b:102}]} xAxis="k" series={[{type:"bar",dataKey:"a",label:"返还"},{type:"bar",dataKey:"b",label:"支付"}]} orientation="horizontal" stacked showValues />'],
  ["ledger","宽表阅读",ledger],
  ["formula","加权平均",fixtures.find(s=>s.id==="math").mdx],
];
const host=createSandboxHost();
for(const [theme,tokens] of [["light",DEFAULT_WEB_THEME_TOKENS],["dark",DARK_WEB_THEME_TOKENS]]) {
  const examples=samples.map(([id,title,source])=>{
    const {payload:p}=compileMdx(source,{programId:id,components:{},fallbackMarkdown:"",validateInitialRender:true});
    const res=host.mount(id,p.code,p.definitions,p.componentResults,undefined,{theme,breakpoint:"compact",locale:"zh-CN"});
    if(res.error)throw Error(res.error.message);
    const store=new VirtualNodeStore();
    store.apply(res.ops,1);host.unmount(id);
    return '<section id="'+id+'"><h2>'+title+'</h2>'+renderStoreToHtml(store,{tokens})+'</section>';
  });
  const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Web · '+theme+'</title><style>body{margin:0;background:'+ (theme==="light"?"#fff":"#141518")+';color:'+tokens.textPrimary+';font:16px/1.45 system-ui;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,352px),1fr));align-items:start}section{box-sizing:border-box;padding:16px;min-width:0}h2{font-size:16px;margin:0 0 12px}</style>'+examples.join("")+'</html>';
  writeFileSync(join(dir,"web-"+theme+".html"),html);
}
