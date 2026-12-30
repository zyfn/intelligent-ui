// Offline replies used by the demo Agent and the iOS craft lab. Each is a
// single self-contained restricted MDX program, with no external side effects.
const photo = name => "https://gallery.intelligent-ui.local/media/" + name;
function example(id, label, prompt, mdx, checks = []) {
  return { id, label, prompt, mdx, checks, status: "正在整理示例…" };
}

export const personalExamples = [
  example("packing","出门前的清单","给我一份出发前的随身清单，要能补记，也能逐项划掉。",`export const items = signal([
  {name:"证件放进随身包",done:false},
  {name:"保温杯倒空",done:false},
  {name:"确认车次和检票口",done:true}
]);
export const note = signal("");
const left = computed(() => items.value.filter(item=>!item.done).length);
const next = computed(() => note.value.trim());
const duplicate = computed(() => items.value.some(entry=>entry.name===next.value));

<Row justify="between" align="baseline">
  <Title level={2}>出发前的最后十分钟</Title>
  <Text variant="caption" color="secondary">{left.value ? "还剩 "+left.value+" 项":"全都好了"}</Text>
</Row>

<Col>
  {items.value.map((item,i)=>(
    <Checkbox key={item.name} label={item.name} checked={item.done} lineThrough
      onChange={checked=>items.set(items.value.map((other,j)=>i===j?{name:other.name,done:checked}:other))} />
  ))}
</Col>

<Col>
  <Text variant="caption" color={duplicate.value?"danger":"secondary"}>
    {duplicate.value?"清单里已经有这一项。":"再记一件事"}
  </Text>
  <Row align="center">
    <Col><Input value={note.value} placeholder="例如，带一把伞" invalid={duplicate.value} onChange={v=>note.set(v)} /></Col>
    <Button label="添加" disabled={!next.value || duplicate.value}
      onClick={()=>{ if(next.value && !duplicate.value){items.set(items.value.concat([{name:next.value,done:false}])); note.set("");} }} />
  </Row>
</Col>`,[
    ["input","onChange","带上折叠伞","带上折叠伞"],
    ["button","onClick",null,"还剩 3 项"],
    ["checkbox","onChange",true,"还剩 2 项"],
    ["input","onChange","带上折叠伞","清单里已经有这一项。"],
  ]),
  example("rooms","两家客房一起算","我偏爱湖景。两家选一家，住两晚算上押金，¥2,700 够吗？三晚呢？",`export const stay = signal("2");
export const budget = signal(2700);
export const reserve = signal(true);
export const receipt = signal(false);
const nights = computed(()=>Number(stay.value));
const price = n => "¥"+(n<1000 ? String(n) : String(Math.floor(n/1000))+","+String(n%1000+1000).slice(1));
const a = computed(()=>1080*nights.value+80+(reserve.value?200:0));
const b = computed(()=>790*nights.value+110+(reserve.value?100:0));
const available = computed(()=>a.value<=budget.value?2:b.value<=budget.value?1:0);
const balance = cost => (cost<=budget.value?"余 ¥":"超出 ¥")+Math.abs(budget.value-cost);

<Col>
  <Title level={2}>{available.value===2?"两家都够，优先选湖景":available.value===1?"只有庭院房在预算内":"两家都超出预算"}</Title>
  <Text variant="caption" color="secondary">{"示例报价 · "+stay.value+" 晚合计 · "+(reserve.value?"含清洁费和可退押金":"含清洁费，到店另备押金")}</Text>
</Col>

<Grid columns="sm">
  <Col>
    <Image src="${photo("lakeside")}" alt="湖景大床房，窗外可见湖面" aspectRatio={1.45} />
    <Text>湖景大床房</Text>
    <Text variant="number-md" tabularNums>{price(a.value)}</Text>
    <Text variant="caption" color={a.value<=budget.value?"success":"danger"} tabularNums>{balance(a.value)}</Text>
  </Col>
  <Col>
    <Image src="${photo("courtyard")}" alt="竹影庭院房与露台" aspectRatio={1.45} />
    <Text>竹影庭院房</Text>
    <Text variant="number-md" tabularNums>{price(b.value)}</Text>
    <Text variant="caption" color={b.value<=budget.value?"success":"danger"} tabularNums>{balance(b.value)}</Text>
  </Col>
</Grid>

<SegmentedControl options={[{value:"1",label:"1 晚"},{value:"2",label:"2 晚"},{value:"3",label:"3 晚"},{value:"4",label:"4 晚"}]} value={stay.value} onChange={v=>stay.set(v)} />

<Row justify="between" align="baseline"><Text>预算上限</Text><Text weight="semibold" tabularNums>{price(budget.value)}</Text></Row>
<Slider min={1000} max={5000} step={100} value={budget.value} onChange={v=>budget.set(v)} />
<Row justify="between" align="center">
  <Checkbox label="预留可退押金" checked={reserve.value} onChange={v=>reserve.set(v)} />
  <Button variant="outline" label={receipt.value?"收起明细":"费用明细"} onClick={()=>receipt.set(!receipt.value)} />
</Row>

{receipt.value ? <Table columns={[
    {key:"fee",label:"示例报价"},{key:"a",label:"湖景房",align:"end"},{key:"b",label:"庭院房",align:"end"}
  ]} rows={[
    {fee:"每晚单价",a:"¥1,080",b:"¥790"},
    {fee:"房价 × "+stay.value+" 晚",a:price(1080*nights.value),b:price(790*nights.value)},
    {fee:"一次清洁费",a:"¥80",b:"¥110"},
    reserve.value?{fee:"含可退押金",a:"¥200",b:"¥100"}:{fee:"住宿合计",a:price(a.value),b:price(b.value)},
    reserve.value?{fee:"到店需备",a:price(a.value),b:price(b.value)}:{fee:"另备押金",a:"¥200",b:"¥100"}
  ]} /> : null}
<Text variant="caption" color="secondary">{reserve.value?"清洁费只收一次，押金可退。":"到店另备押金。湖景 ¥200，庭院 ¥100。"}</Text>`,[
    ["segmented-control","onChange","3","只有庭院房在预算内"],
    ["checkbox","onChange",false,"到店另备押金"],
    ["button","onClick",null,"收起明细"],
    ["slider","onChange",2000,"两家都超出预算"],
    ["segmented-control","onChange","1","两家都够"],
    ["button","onClick",null,"费用明细"],
  ]),
  example("supper","两个人的晚餐","两个人吃晚饭，一共 100 元。清汤面每人 36 元，另外一家每人 52 元。选哪家？",`## 两个人吃面，还能留 ¥28

<Card>
  <Image src="${photo("noodle")}" alt="清汤面示意，青菜、笋片和香菇浮在汤面上" aspectRatio={16/9} radius="none" />
  <Row justify="between" align="baseline">
    <Title level={3}>笋片香菇汤面</Title>
    <Text variant="number-md" tabularNums>¥72</Text>
  </Row>
  <Text variant="caption" color="secondary">两碗，每碗 ¥36 · 图片为示意</Text>
</Card>

另一家两人一共 **¥104**，超出预算 ¥4。两家都按人均价算，没加饮料。`),
  example("agenda","会议晚结束了","9:30 开会，原定 10 点结束，11 点要评审。留 10 分钟准备，帮我看看临时拖堂后还有没有 40 分钟写作。",`export const delay = signal(15);
const minutes = computed(()=>50-delay.value);
const finish = computed(()=>"10:"+(delay.value<10?"0":"")+delay.value);

<Title level={2}>{minutes.value>=40?"还能完整写 40 分钟":"写作时间只剩 "+minutes.value+" 分钟"}</Title>

<Row justify="between" align="baseline"><Text>会议延长</Text><Text variant="number-md">{delay.value+" 分钟"}</Text></Row>
<Slider min={0} max={45} step={5} value={delay.value} marks={[{value:0,label:"准时"},{value:45,label:"45 分钟"}]} onChange={v=>delay.set(v)} />

<Timeline items={[
  {time:"09:30",title:"开会",description:"预计 "+finish.value+" 结束"},
  {time:finish.value,title:"写作",description:minutes.value>=40?"完成 40 分钟专注写作":"先写 "+minutes.value+" 分钟，剩余 "+(40-minutes.value)+" 分钟另排"},
  {time:"10:50",title:"准备评审",description:"预留 10 分钟核对材料"},
  {time:"11:00",title:"评审"}
]} />

<Text variant="caption" color="secondary">时间试算，不会更改日历。</Text>`,[
    ["slider","onChange",10,"还能完整写 40 分钟"],
    ["slider","onChange",45,"剩余 35 分钟另排"],
    ["slider","onChange",0,"10:00"],
  ]),
  example("study","同一盏灯，两种光","同一张桌子，白天和晚上看起来为什么不一样？让我自己切换看看。",`export const time = signal("day");

## 先看杯子，再看书脊

<SegmentedControl value={time.value} options={[{value:"day",label:"上午"},{value:"night",label:"入夜"}]} onChange={v=>time.set(v)} />

<Col>
  <Image src={time.value==="day"?"${photo("day-lamp")}":"${photo("brass-lamp")}"}
    alt={time.value==="day"?"日光下的黄铜灯，杯影落向右边":"夜间开灯，书页的中心亮起来"} aspectRatio={16/9} />
  <Text variant="caption" color="secondary">{time.value==="day"?"杯影往右延伸，窗框的影子斜过墙面。":"墙面暗了下去，亮处集中在书脊两侧。"}</Text>
</Col>

两幅示意图里的摆设相同。白天，窗光把杯子的影子拉长了。到了晚上，灯罩收拢了光，摊开的书页最亮。`,[
    ["segmented-control","onChange","night","亮处集中在书脊两侧"],
    ["segmented-control","onChange","day","窗框的影子斜过墙面"],
  ]),
  example("flows","区分存款和收益","账户月初 1 万元，存进 2 千，月末 11940。明明余额变多，为什么还说这个月亏了？",`## 余额增加了，投资部分亏了 ¥60

先把新存入的钱扣掉。只看余额变化，会把这笔钱也算成收益。

| 这个月 | 金额 |
|---|---:|
| 月初余额 | ¥10,000 |
| 新存入 | +¥2,000 |
| 月末余额 | ¥11,940 |
| 扣除入金后的变化 | −¥60 |

$$
11940-10000-2000=-60
$$

这里假设没有其他出入金。要算考虑资金占用时间的收益率，还需要知道哪一天存入了这笔钱。`),
];
