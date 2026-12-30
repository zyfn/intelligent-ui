// Local, deterministic scenario data. A streaming run never interpolates a
// finished layout into earlier frames. All frames come from createUISession.
const local = name => "https://gallery.intelligent-ui.local/media/" + name;
const museum = name => "https://media.intelligent-ui.local/" + name;
const resolved = (state, meta = {}) => ({status:"resolved",state,meta});

export const stay = resolved({
  title:"杭州西湖湖滨步行街音乐喷泉店 · 湖景家庭房",
}, {
  image:{src:local("coastal-wide"),alt:"沿湖落日与远处的灯塔"},
  subtitle:"步行至湖边 6 分钟 · 38 m²",
  tags:["双早","可免费取消","近地铁"],
  price:{amount:"1,280.00",currency:"CNY",unit:"/晚",original:1599,subtext:"含税及服务费"},
  action:{label:"查看房型",message:"查看这间房的取消条款"},
});
const rail = resolved({carrierName:"城际列车 · G106",segments:[{
  mode:"train",tag:"direct",from:{name:"杭州东",time:"06:08",date:"周六 10 月 17 日"},
  to:{name:"上海虹桥",time:"07:38",date:"周六 10 月 17 日"},duration:"1 小时 30 分",details:"二等座 · 余票 6 张",
}]},{price:{amount:74.50,currency:"CNY",unit:"/人"},action:{label:"看座位",message:"看看可选座位"}});
const weather = resolved({city:"杭州",date:"周六，10 月 17 日",condition:"阵雨",temp:19,tempRange:"16–22°C",
  tip:"傍晚有阵雨，沿湖散步尽量安排在午后。",
  hourly:[["现在",19,"阴"],["14:00",21,"多云"],["16:00",22,"多云"],["18:00",19,"阵雨"],["20:00",17,"雨"]]
    .map(([time,temp,condition])=>({label:time,time,temp,condition}))});

const chart = '<Chart data={[{month:"一月",a:86,b:105},{month:"二月",a:114,b:97},{month:"三月",a:128,b:122}]} xAxis="month" series={[{type:"bar",dataKey:"a",label:"计划"},{type:"bar",dataKey:"b",label:"实际"}]} showValues valuePrefix="¥" />';
const table = [
  "| 类目 | 十月 | 十一月 | 环比 | 年累计 | 备注 |",
  "| --- | ---: | ---: | ---: | ---: | --- |",
  "| 餐饮 | ¥1,380.50 | ¥1,265.00 | −8.4% | ¥14,230 | 含工作餐 |",
  "| 交通 | ¥540.00 | ¥742.50 | +37.5% | ¥6,175 | 两次跨城 |",
  "| 学习 | ¥289.00 | ¥289.00 | 0% | ¥3,179 | 月度订阅 |",
].join("\n");
const editorial = `## 视线为什么沿山谷走？

先看山脚。**连在一起的白色**本来没有方向，弯曲的蓝色水面却能把目光引到远处。

<Image src="${museum("snow-valley")}" alt="河水穿过雪山" aspectRatio={900/449} radius="none" fit="contain" />

> 从河道拐弯的地方开始，试着找一找两张纸的接缝。

把手指移开，再看一遍。你第一眼看到的是水，还是山？`;
const math = String.raw`## 一次看懂加权平均

两段路各走了 1 小时，速度分别是 4 km/h 和 6 km/h。用**总距离除以总时间**，就能得到平均时速。

$$
\bar{v} = \frac{4\times 1 + 6\times 1}{1+1}=5
$$

如果改成**两段距离相同**，慢的一段耗时更多。

$$
\frac{2}{\frac{1}{4}+\frac{1}{6}}=4.8
$$

- 等时长取算术平均
- 等距离时先算各段时间`;
const tool = `export const people = signal(3);
export const mode = signal("all");

<Title level={2}>周末练习室</Title>

<Tabs value={mode.value} options={[{value:"all",label:"全部"},{value:"single",label:"按人付"},{value:"room",label:"包场"}]} onChange={m=>mode.set(m)} />

<Row justify="between" align="baseline">
  <Text>参加人数</Text><Text variant="number-md" tabularNums>{people.value + " 人"}</Text>
</Row>

<Slider min={1} max={12} step={1} value={people.value} onChange={n=>people.set(n)} />

{mode.value !== "room" && <Row justify="between"><Text>按人付</Text><Text weight="semibold" tabularNums>{"¥" + people.value * 60}</Text></Row>}

{mode.value !== "single" && <Row justify="between"><Text>整场固定价</Text><Text weight="semibold" tabularNums>¥240</Text></Row>}

<Text weight="semibold">{people.value === 4 ? "两种价格相同" : people.value > 4 ? "包场省 " + (people.value * 60 - 240) + " 元" : "按人付省 " + (240 - people.value * 60) + " 元"}</Text>`;

export const fixtures = [
  {id:"stay",label:"长酒店名与含税房价",mdx:'<ProductCard id="room" />',componentResults:{room:stay}},
  {id:"train",label:"早班高铁",mdx:'<TransportCard id="rail" />',componentResults:{rail}},
  {id:"weather",label:"出行天气",mdx:'<WeatherCard id="today" />',componentResults:{today:weather}},
  {id:"product",label:"选品与促销",mdx:'<ProductCard id="cup" />',componentResults:{cup:resolved(
    {title:"手作青釉茶碗 · 微开片薄胎小圈足礼盒装 180 mL"},
    {image:{src:museum("jade-bowl"),alt:"浅青釉碗"},renderAs:"leading",subtitle:"一只装 · 附礼袋",
     price:{amount:74.5,currency:"CNY",original:109,unit:"/只",promotion:"已减 ¥34.50"},
     action:{label:"查看规格",message:"查看茶碗尺寸"}}
  )}},
  {id:"broken",label:"断图退化",mdx:'<ProductCard id="book" />',componentResults:{book:resolved(
    {title:"城市漫步手册 · 增订本"},{image:{src:local("missing"),alt:"书的封面"},subtitle:"附折页地图",price:{amount:58,currency:"CNY"}}
  )}},
  {id:"article",label:"图文与精读",mdx:editorial,stream:true},
  {id:"math",label:"公式与段落",mdx:math,stream:true},
  {id:"ledger",label:"宽表与跨月分析",mdx:"## 十一月开支\n\n本月交通支出增加了 **¥202.50**。餐饮少了 ¥115.50，学习支出不变。\n\n"+table+"\n\n三项合计比上月多 ¥87.00。",stream:true},
  {id:"chart",label:"图例与数值",mdx:"## 一季度预算\n\n一月高于计划，二、三月都有结余。\n\n"+chart+"\n\n**三个月合计**，实际花费为 ¥324，计划 ¥328。",stream:true},
  {id:"tool",label:"实时人数与筛选",mdx:tool,stream:true},
  {id:"tasks",label:"行前清单",mdx:`export const packed = signal(false);

<Title level={2}>出发前的最后十分钟</Title>

<Col>
  <Checkbox label="证件和充电线放进随身包" checked={packed.value} onChange={v=>packed.set(v)} />
  <Checkbox label="保温杯倒空" defaultChecked={false} />
  <Checkbox label="确认车次和检票口" defaultChecked={true} />
</Col>

<Input placeholder="再记一件事" />

<Button label="继续整理" block action={{type:"continue_conversation",payload:{message:"帮我复核出发清单"}}} />`},
  {id:"itinerary",label:"一条消息，两段计划",stream:true,mdx:`## 早起，但不用赶

**06:08 → 07:38** 这班车留出了充裕的早餐时间。二等座 ¥74.50，建议提前到站。

<MessageBreak />

<Timeline items={[{time:"08:20",title:"先吃早餐",description:"出南口后沿小路步行 6 分钟。"},{time:"09:10",title:"逛旧书店",description:"把第一站安排在室内。"},{time:"10:30",title:"去河边",description:"天晴再走到沿江步道。"}]} />

天气有变时，第二站可以多停半小时。`},
  {id:"trip",label:"酒店与往返时刻",stream:true,mdx:`## 把早晨留给湖边

住在步道入口附近更方便。这个周末两位成人入住，房价 ¥1,280/晚，含两份早餐。

<ProductCard id="room" />

<MessageBreak />

回程选 **06:08 → 07:38**，两张票共 ¥149。

<TransportCard id="rail" />`,componentResults:{room:stay,rail}},
  {id:"route",label:"方向与相对位置",mdx:`## 湖区三处采样点

<Map markers={[{id:"a",lat:30.259,lng:120.154,title:"北侧采样点"},{id:"b",lat:30.254,lng:120.147,title:"湖心采样点"},{id:"c",lat:30.245,lng:120.146,title:"南侧采样点"}]} routes={[{points:[[30.259,120.154],[30.254,120.147],[30.245,120.146]],mode:"line"}]} />

三个坐标为演示数据，连线只表示记录顺序。`},
  {id:"reader",label:"混排与引用",mdx:"## 为什么需要检验对照组\n\n第一次有 **9 人**选了 X，第二次有 **6 人**选了 X。两轮的听众都是同样的 12 人。\n\n> 一次改变三个条件，无法判断是哪一项造成了差别。\n\n### 下次可以怎么做\n\n1. 先把试听音量调到一致。\n2. 保持次序，分别比较有无标签。\n3. 记录每位听众的选择。\n\n保留 `sample_id`，同一记录只计一次。",stream:true},
  {id:"feed",label:"聊天图文",mdx:`<Image src="${local("lamp-top")}" alt="台灯" aspectRatio={16/9} />

**灯罩的高光**和桌面的反光并不一样。灯下书页更亮，选择时留意光照范围。`},
  {id:"stress",label:"局部交互与静态内容",mdx:tool+"\n\n"+math+"\n\n"+table+"\n\n"+chart+'\n\n<Svg viewBox="0 0 240 56" alt="曲线" elements={[{tag:"path",d:"M 2 50 C 60 10 80 48 128 22 S 205 2 238 10",stroke:"#478A83",strokeWidth:3,fill:"none"}]} />'},
];

export const probes = [
  ["nested", "把两种选择分开看。\n\n<Card><Title>早一班</Title><Row><Text>车次</Text><Text>06:08 → 07:38</Text></Row></Card>"],
  ["breaks","<MessageBreak />\n\n正文 A\n\n<MessageBreak />\n\n<MessageBreak />\n\n正文 B\n\n<MessageBreak />"],
  ["fence","可以照着这个例子做。\n\n```mdx\n<Card><Title>试算</Title><Text>每天 3 杯</Text></Card>\n```"],
  ["inline", "节省 **¥74.50**，折后总价为 ¥1,280/晚。\n\n路程 $d=v\\times t$，记得统一单位。"],
  ["mixed", "先看两组数字。\n\n| 分组 | 参加 |\n| --- | ---: |\n| 甲 | 12 |\n| 乙 | 14 |\n\n<MessageBreak />\n\n<Title>变化</Title>"],
  ["declaration","export const n = signal(2);\n\n<Title>两人出行</Title>\n\n<Text>{n.value + ' 张票'}</Text>"],
].map(([id,mdx])=>({id,mdx,stream:true}));

// Supplementary same-input visual controls. These never enter the original
// 14-stream or chat benchmark denominator.
export const photographic = [
  {id:"lake",label:"临湖 · 单房型",mdx:'<ProductCard id="a" />',componentResults:{a:resolved(
    stay.state, {...stay.meta,image:{src:local("lakeside"),alt:"湖景客房示意"},price:{amount:"1,280",currency:"CNY",unit:"/晚",original:1599,subtext:"双早 · 已含税费"}}
  )}},
  {id:"garden",label:"内院 · 紧凑房型",mdx:'<ProductCard id="b" />',componentResults:{b:resolved(
    {title:"西湖畔 · 竹影庭院大床房（带独立露台与早餐）"},
    {...stay.meta,image:{src:local("courtyard"),alt:"庭院客房示意"},renderAs:"leading",subtitle:"距湖滨步行 12 分钟",price:{amount:980,currency:"CNY",unit:"/晚",original:1280}}
  )}},
  {id:"lamp",label:"黄铜阅读灯",mdx:'<ProductCard id="c" />',componentResults:{c:resolved(
    {title:"Solis 黄铜阅读灯"}, {image:{src:local("brass-lamp"),alt:"床头黄铜阅读灯"},subtitle:"2700 K 暖光 · 旋钮调光",badge:"有货",price:{amount:489,currency:"CNY",original:549},action:{label:"查看规格",message:"查看规格"}}
  )}},
];

// Stress material for second-pass inspection. Keep the original feed and
// fourteen streaming sequences comparable across revisions.
export const diagnostics = [
  {id:"portrait-limit", label:"极端竖幅高度上限", mdx:'<Image src="'+local("courtyard")+'" alt="庭院" aspectRatio={0.08} fit="contain" />'},
  {id:"action-equivalence", label:"不同动作绑定保持相同层级", mdx:`const dispatch = useAction();
<Card>
  <Row justify="between"><Col><Text variant="number-lg">1280</Text></Col><Button label="查看明细" action={{type:"continue_conversation",payload:{message:"详情"}}}/></Row>
  <Divider />
  <Row justify="between"><Col><Text variant="number-lg">1280</Text></Col><Button label="查看明细" onClick={()=>dispatch({type:"continue_conversation",payload:{message:"详情"}})}/></Row>
</Card>`},
  // Thirteen legs exceed the resolver budget. The route must remain
  // comprehensible without a network request or a fabricated road.
  {id:"unverified",label:"超出路线查询上限",mdx:'<Map crs="gcj02" routes={[{mode:"walking",points:' +
    JSON.stringify(Array.from({length:14}, (_,i)=>[30.259-i*0.001,120.154-i*0.001])) + '}]} />'},
  {id:"route-only",label:"只有轨迹的地图",mdx:'<Map crs="gcj02" routes={[{mode:"line",points:[[30.259,120.154],[30.254,120.147],[30.245,120.146]]}]} />'},
  {id:"nearby",label:"重叠站点与分组",mdx:`## 同一栋楼，上午和下午各去一次

<Map crs="gcj02" markers={[
  {id:"a",title:"入口广场",subtitle:"地铁口会合",lat:30.259,lng:120.171,group:"上午"},
  {id:"b",title:"一楼展厅",subtitle:"从同一个门进入",lat:30.254,lng:120.170,group:"上午"},
  {id:"c",title:"楼上书店",subtitle:"二楼靠窗的位置",lat:30.254,lng:120.170,group:"下午"},
  {id:"d",title:"离场集合点",lat:30.245,lng:120.169,group:"下午"}
]} routes={[{group:"上午",mode:"line"},{group:"下午",mode:"line"}]} />

地点为模拟数据，连线只展示参观顺序。`},
  {id:"week",label:"一周温差与降水",mdx:'<WeatherCard id="week" />',componentResults:{week:resolved({
    city:"杭州", date:"2026-10-17",current:{condition:"小雨",tempC:17,humidity:78,windKmh:15},
    daily:[["周六",14,19,"小雨",60],["周日",16,22,"多云",10],["周一",15,21,"晴",5],["周二",15,23,"晴",5],
      ["周三",14,21,"多云",10],["周四",13,18,"阵雨",40],["周五",14,20,"多云",10]].map(([day,low,high,condition,rainProb])=>({day,low,high,condition,rainProb})),
    tip:"打算去湖边的话，周日比周六合适。"
  })}},
  {id:"red-eye",label:"跨午夜与换乘",mdx:'<TransportCard id="next" />',componentResults:{next:resolved(
    {carrierName:"周末联程 · 示例班次",segments:[
      {mode:"flight",from:{name:"上海浦东国际机场 T2",time:"23:50",date:"周五 10 月 16 日"},
        to:{name:"成都天府国际机场 T2",time:"03:05",date:"周六 10 月 17 日",dayOffset:1},
        duration:"3 小时 15 分",tag:"direct",details:"到达后取行李，前往机场高铁站。"},
      {mode:"train",from:{name:"天府机场",time:"07:40",date:"周六 10 月 17 日"},
        to:{name:"成都东",time:"08:11",date:"周六 10 月 17 日"},duration:"31 分钟",details:"两段分开购票，预留 4 小时 35 分。"}
    ]},{price:{amount:1124.5,currency:"CNY",unit:"/人"},action:{label:"核对换乘",message:"两段如何换乘"}})}},
  {id:"loss",label:"盈亏与缺失月",mdx:`## 五月和七月超支了

<Chart data={[{m:"四月",v:525},{m:"五月",v:-182.50},{m:"六月",v:340},{m:"七月",v:-79}]} xAxis="m" series={[{type:"bar",dataKey:"v",label:"月度结余"}]} valuePrefix="¥" showValues />

**周三没有记录**，不能算成零。

<Chart data={[{m:"周一",a:27,b:18},{m:"周二",a:19,b:24},{m:"周三",a:23},{m:"周四",a:25,b:18},{m:"周五",a:30,b:21}]} xAxis="m" series={[{type:"area",dataKey:"a",label:"计划"},{type:"line",dataKey:"b",label:"实际"}]} />`},
  {id:"columns",label:"多行行名与货币单位",mdx:`## 哪趟车来得及？

| 车次及换乘站 | 区间 | 出发 | 票价 | 退改 | 到站后 |
|---|---|---|---:|---|---|
| G106 直达 | 06:08 → 07:38 | 杭州东 | ¥74.50 | 可退 | 步行去展馆 |
| 城际转市域线 | 06:35 → 08:20 | 杭州南 | ¥52.00 | 分段 | 需再转一次公交 |
| 快车与接驳巴士 | 06:40 → 08:45 | 杭州 | ¥66.50 | 分段 | 有接驳 |`},
  {id:"notations",label:"数学记号和层级",mdx:String.raw`## 平均值与误差

先求平均值 $\bar{x}$。再计算每个点离中心有多远。

$$
\bar{x}=\frac{1}{n}\sum_{i=1}^{n}x_i
$$

$$
\sigma=\sqrt{\frac{\sum_{i=1}^{n}(x_i-\bar{x})^2}{n}}
$$

几何里，$\overline{AB}$ 表示线段，向量则写成 $\vec{v}$。`},
  {id:"diagram",label:"居中图注与窄矩形",mdx:`<Title level={2}>记录怎样变成结论</Title>

<Svg viewBox="0 0 310 128" alt="从样本记录到统计分析" elements={[
    {tag:"rect",x:6,y:12,width:120,height:100,rx:15,fill:"#E0F1EE"},
    {tag:"text",x:66,y:53,text:"收集样本",textAnchor:"middle",fontSize:16,fontWeight:"600",fill:"#104940"},
    {tag:"text",x:66,y:76,text:"Observations (n = 12)",textAnchor:"middle",fontSize:13,fill:"#27554E"},
    {tag:"path",d:"M 132 62 H 174 M 166 55 L 174 62 L 166 69",stroke:"#5D8881",strokeWidth:2,fill:"none"},
    {tag:"rect",x:185,y:12,width:120,height:100,rx:15,fill:"#F8EBCD"},
    {tag:"text",x:245,y:53,text:"分组比较",textAnchor:"middle",fontSize:16,fontWeight:"600",fill:"#5E3708"},
    {tag:"text",x:245,y:76,text:"Comparative analysis",textAnchor:"middle",fontSize:13,fill:"#7D5012"}
]} />`},
];
