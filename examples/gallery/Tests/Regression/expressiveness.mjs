import { badge, button, card, col, familyCases, image, row, table, text, title } from "./library.mjs";

const product = (id) => `<ProductCard id="${id}" />`;
const rooms = {
  cove: { name: "海湾双床房", asset: "studio-square", price: 420, policy: "周五 18:00 前免费取消" },
  terrace: { name: "东岸露台套房", asset: "coastal-wide", price: 680, policy: "预订后不可取消" },
};
const results = Object.fromEntries(Object.entries(rooms).map(([id, room]) => [id, {
  status: "resolved",
  state: {
    title: room.name,
    subtitle: room.policy,
    price: { amount: room.price, currency: "CNY" },
    image: { src: `https://gallery.intelligent-ui.local/media/${room.asset}`, alt: room.name, position: "top" },
    action: { label: "查看房型", message: `查看${room.name}的完整报价` },
  },
}]));
const figure = (asset, alt, caption) => col(image(asset, alt), text(caption, 'variant="caption"'));
const pair = (left, right) => row(figure(rooms.cove.asset, rooms.cove.name, left),
  figure(rooms.terrace.asset, rooms.terrace.name, right));
const rateTable = (a, b) => table([["name", "房型"], ["total", "两晚总价", "end"]],
  [{ name: rooms.cove.name, total: a }, { name: rooms.terrace.name, total: b }]);
const breakdown = (caption, amount) => row(text(caption), text(amount, 'tabularNums={true}'));
const scope = (boundary, blockedProps = []) => ({ boundary, blockedProps });
const hostComponent = (boundary) => ({ tier: "component", boundary, componentResults: results });
const tabOptions = (a, b) =>
  `[{value:"a",label:${JSON.stringify(a)}},{value:"b",label:${JSON.stringify(b)}}]`;
const choose = (name, a, b, first, second) =>
  `const [choice, setChoice] = useState("a");

<Col>${title(name)}<SegmentedControl value={choice} options={${tabOptions(a, b)}} onChange={setChoice} />
{choice === "a" ? (${first}) : (${second})}</Col>`;

const families = [
  ["酒店两案重组", [
    ["公开素材并排", "仅用公开图片并列对照两间房，图注一一对应", "两张同尺度照片均可读，图注不能跨列", pair("海湾双床房", "东岸露台套房"), ["row","image","text"], ["海湾双床房","东岸露台套房"]],
    ["两图共用价格表", "两张房型图下面只呈现一张两晚合计价表", "对照图序和价格表房型行，不得出现第二份价格表", col(pair("海湾双床房","东岸露台套房"),rateTable("¥840", "¥1,360")), ["image","table"], ["两晚总价"]],
    ["只显示条款差异", "保留取消差异，省去两家共用的入住规则", "两条文字分别绑定对应房型，避免读错", row(col(title(rooms.cove.name,3),text(rooms.cove.policy)),col(title(rooms.terrace.name,3),text(rooms.terrace.policy))), ["row","title","text"], ["免费取消","不可取消"]],
    ["改晚数重算", "晚数切换后两家总价按同一晚数重算", "初始价正确，操作后两处金额使用同一晚数", 'const [nights, setNights] = useState(2);\n\n<Col><Title>按晚数重算</Title><Button label="改为三晚" onClick={() => setNights(3)} /><Text>海湾双床房 ¥{420 * nights}</Text><Text>东岸露台套房 ¥{680 * nights}</Text></Col>', ["title","button","text"], ["¥840","¥1360"]],
    ["选择后回看", "选房后可回看两间房的对照内容并保留选中态", "切换房型后核对摘要、图片和选中控件同指一间房", choose("住哪间房", "海湾", "东岸", figure("studio-square", rooms.cove.name,"已选择海湾双床房"), figure("coastal-wide", rooms.terrace.name,"已选择东岸露台套房")), ["segmented-control","image","text"], ["已选择海湾"]],
  ]],
  ["只有实体 ID 和公开摘要", [
    ["公开摘要可用", "模型只有 ID、公开房名与报价时仍能组织成摘要", "价格与摘要可读且不会依赖受控图片", col(title(rooms.cove.name),text("公开参考价 ¥420 / 晚")), ["title","text"], ["¥420"], scope("普通 MDX 仅能使用公开摘要和报价；受控图像留在实体结果中。")],
    ["宿主组件读取受控图", "只传 ID 呈现宿主授权的受控图与一条主操作", "编译输入仅含 ID，实体图片、价格和操作从旁路数据注入", product("cove"), ["image","title","button"], ["海湾双床房"], hostComponent("宿主组件直接取得受控图。")],
    ["两实体卡同排", "在同一行比较由两个实体 ID 取得的酒店内容", "核对两张卡的图片、摘要分别绑定给正确实体", row(product("cove"),product("terrace")), ["row","image","card"], ["海湾双床房","东岸露台套房"], hostComponent("宿主组件可重排完整卡片，未解包其媒体区域。")],
    ["两图脱离宿主组件共用表", "受控图只显示两张独立照片，下面共享价格表，不重复组件内的价格和操作", "检查同一个 ProductCard 能否只保留图像并与一个表格重组", col(row(product("cove"),product("terrace")),rateTable("¥840","¥1,360")), ["row","image","table"], ["两晚总价"], hostComponent("近似样例保留两张完整卡；ProductCard 公开接口只有 id，拆取受控图需宿主补充接口。")],
    ["延迟实体与回退", "没有实体详情时保留公开摘要，同时只让受控图区域等待", "实体未返回时不出现其他房型图，后续就位时不挤走摘要", col(title("东岸露台套房"),text("两晚公开报价 ¥1,360"),product("terrace")), ["title","text","loading"], ["公开报价"], {tier:"component",boundary:"等待区域由宿主组件控制，宿主仍需确保实体更新与摘要共用同一 ID。",componentResults:{terrace:{status:"pending"}}}],
  ]],
  ["稳定媒体轨道与可伸缩文栏", [
    ["零售列表", "固定 2:3 缩略图，文本可伸缩且价格与操作同排", "对照窄屏下的价格/按钮可达性与缩略轨固定宽度", row(image("chair-portrait","橡木躺椅",'aspectRatio={0.6667}'),col(title("白橡木编织靠背躺椅",3),breakdown("限时价","¥998"),button("查看规格"))), ["row","image","col","button"], ["编织靠背"], scope("公开 Image.aspectRatio 可设比例，固定缩略尺寸与分配剩余宽度需分别验证组件内部属性。",["Image.size","Col.grow"])],
    ["左图右文的宿主组件", "可信宿主组件提供稳定左轨缩略图并让详情区域继续折行", "验证行为不依赖模型手填图片链接或尺寸", product("cove"), ["row","image","title"], ["海湾双床房"], { ...hostComponent("使用现有 ProductCard 的 leading 分支。"), componentResults: {
      cove: { ...results.cove, state: { ...results.cove.state, renderAs: "leading", image: { ...results.cove.state.image, position: "leading" } } },
    } }],
    ["无图但保宽", "有图和缺图状态使用同宽的左轨", "失败占位可见时两条内容起点应重合", col(row(image("lamp-top","有图灯具",'aspectRatio={1}'),text("可调光台灯")),row(image("missing","缺图灯具",'aspectRatio={1} fallback="暂无照片"'),text("暂无样图的壁灯"))), ["row","image","text"], ["暂无样图"], scope("公开回退可固定比例。跨条目共用绝对轨宽仍要验证。",["Image.size"])],
    ["窄屏由横转纵", "超窄屏采用上下布局，较宽屏采用图文并排", "分别复核两种宽度下的内容读序与图片比例", `const { breakpoint } = useHostContext();\n<Col>{breakpoint === "compact" ? (${col(image("lamp-top","纸罩台灯"),title("桌面布光"),text("暖光与纸罩"))}) : (${row(image("lamp-top","纸罩台灯"),col(title("桌面布光"),text("暖光与纸罩")))})}</Col>`, ["col","image","title","text"], ["桌面布光"]],
    ["图下额外计数", "左轨在缩略图正下方标出图片计数，长正文独立折行", "图数说明应与图像对齐，与右侧正文不串行", row(figure("headphones-top","监听耳机","共 4 张"),col(title("开放式监听耳机"),text("耳罩布料和内置吸音件可拆洗。"))), ["row","image","title","text"], ["共 4 张","可拆洗"], scope("图注层级可公开嵌套；固定左轨尺寸需另行验证。",["Image.size"])],
  ]],
  ["同一商品的价格关系", [
    ["原价与成交价", "原价、成交价和满减各有视觉语义", "核对删除线只覆盖原价，优惠标签指向正确金额", col(row(text("¥599",'lineThrough={true}'),text("¥479",'variant="number-lg"'),badge("省 ¥120","success")),text("含税价")), ["row","badge","text"], ["¥599","¥479","省 ¥120"]],
    ["总价与单位价", "共同显示包价和每千克单价", "不同用量下货币、计价单位和总量始终成对", col(breakdown("两袋共 1.5 kg","¥81.00"),breakdown("每 kg","¥54.00")), ["row","text"], ["1.5 kg","¥54.00"]],
    ["价格区间", "同列对齐最低和最高可订价", "价格变长时不能与高低语义或货币符号拆开", table([["type","类型"],["cost","价位","end"]],[{type:"非高峰",cost:"¥99–¥138"},{type:"周末",cost:"¥110–¥1,230"}]), ["table"], ["¥1,230"]],
    ["小数点与脚注", "小数点纵向对齐，价格标记与脚注可跳转", "检查窄屏金额小数点是否垂直统一，以及脚注有无操作入口", col(breakdown("需预授权¹","¥100.00"),breakdown("优惠后成交","¥89.90"),text("¹ 预授权将在入住后撤销。")), ["row","text"], ["¥89.90","预授权"], scope("只设等宽数字。小数位的对齐规则与脚注跳转尚待验证。")],
    ["区分预付和到店", "金额对应两个收款时点，并显式给出含税总价", "标签顺序与摘要顺序一致，费用不会重复被理解", card(title("支付安排"),breakdown("现在支付","¥290"),breakdown("到店支付","¥185"),"<Divider />",breakdown("含税总价","¥475")), ["card","divider","text"], ["现在支付","含税总价"]],
  ]],
  ["图片局部、全景与来源", [
    ["同尺度双图", "两张同尺度照片各有注释", "图片区裁切没有引入误导，图注一一匹配", pair("修复前 · 海湾", "修复后 · 东岸"), ["row","image","text"], ["修复前","修复后"]],
    ["全景与放大细节", "从大图中的标记关联独立放大图", "读者能定位大图中对应细节，而不是只看到两张不相关的图", col(figure("coastal-wide","修复建筑全景","西侧栏杆位于画面右下"),figure("studio-square","栏杆细节","栏杆表面图")), ["image","text"], ["画面右下","栏杆表面图"], scope("现有样例暴露文字定位。精确图上局部标记需要额外结构及坐标。")],
    ["纵横素材混排", "三张图保持不同比例与各自的显示区域", "整组中竖幅、方幅和全景均不被拉伸", `<Grid columns="md">${figure("chair-portrait","纵幅作品","竖幅")}${figure("studio-square","方幅作品","方幅")}${figure("coastal-wide","全景作品","横向全景")}</Grid>`, ["grid","image","text"], ["竖幅","横向全景"]],
    ["来源随图流动", "图片资料来源与具体图相邻且可追踪", "复制时照片替代描述和来源按顺序输出", `${image("studio-square","城市档案室")}\n\n来源 **港区修复档案 A-17**。`, ["image","markdown"], ["A-17"]],
    ["图片预览保持上下文", "点开第二图预览后返回原阅读位置和当前图注", "返回后仍显示第二张图的选择与文案", `<Carousel activeIndex={1}>${figure("coastal-wide","旧码头","全景")}${figure("studio-square","修复节点","节点特写")}</Carousel>`, ["carousel","image","text"], ["节点特写"], scope("只提供轮播和内容归属，实际预览与返回位置由渲染端和宿主验收。")],
  ]],
  ["条件选择与多处联动", [
    ["规格更新图价", "规格切换同时更新图片、价格与操作对象", "切到第二项后核对三处都指向第二规格", choose("选择表面颜色","原木","黄铜",card(image("chair-portrait","原木"),text("原木款 ¥420"),button("选择原木款")),card(image("lamp-top","黄铜"),text("黄铜款 ¥450"),button("选择黄铜款"))), ["segmented-control","image","button"], ["原木款 ¥420"]],
    ["有货筛选", "库存切换只隐藏缺货款且保留选中关系", "启用筛选后缺货项消失，未被隐藏项顺序保持", 'const [inStock, setInStock] = useState(false);\n\n<Col><Checkbox label="只看有货" checked={inStock} onChange={setInStock} /><Text>北门取票 · 有货</Text>{!inStock && <Text>西门取票 · 无货</Text>}</Col>', ["checkbox","text"], ["北门取票","西门取票"]],
    ["区间界线", "预算控件更新金额摘要并能到精确端点", "0 到 2000 的步长和摘要金额应一致", 'const [budget, setBudget] = useState(600);\n\n<Col><Slider min={0} max={2000} step={50} value={budget} onChange={setBudget} /><Text>预算 ¥{budget}</Text></Col>', ["slider","text"], ["预算 ¥600"]],
    ["选房后查看条款", "条款面板保留所选房型的明文摘要并提供继续操作", "选中后点详情，确认房型名称与动作对象一致", choose("选择房型","海湾","东岸",card(text(rooms.cove.policy),button("打开海湾房型条款")),card(text(rooms.terrace.policy),button("打开露台套房条款"))), ["segmented-control","card","button"], ["免费取消"]],
    ["全局复位", "同一个复位操作让相互依赖的两个筛选和摘要恢复初始值", "修改任意控件后复位，检查每一处可见状态", 'const [nights, setNights] = useState(2);\nconst [breakfast, setBreakfast] = useState(false);\n\n<Col><Slider min={1} max={7} value={nights} onChange={setNights} /><Checkbox label="含早餐" checked={breakfast} onChange={setBreakfast} /><Button label="复位" onClick={() => { setNights(2); setBreakfast(false); }} /><Text>{nights} 晚 · {breakfast ? "含早" : "无早"}</Text></Col>', ["slider","checkbox","button","text"], ["2 晚","无早"]],
  ]],
  ["地点、顺序、标记联动", [
    ["两点地图与图片", "同时给两处地图标记和对应的实景照片", "地图标记命名与图注去重后可一一对应", col('<Map crs="wgs84" center={[47.37,8.54]} markers={[{id:"a",title:"东入口",lat:47.37,lng:8.54},{id:"b",title:"北展台",lat:47.376,lng:8.546}]} />',figure("coastal-wide","东入口","东入口"),figure("studio-square","北展台","北展台")), ["map","image","text"], ["东入口","北展台"]],
    ["时间线配实景", "图文和三段时间线相互关联", "时间线条目符合事件顺序，照片标题可定位到指定条目", col('<Timeline title="轮渡当天" items={[{title:"08:30 集合"},{title:"09:00 开船"},{title:"10:15 抵达"}]} />',figure("coastal-wide","抵达后码头","10:15 抵达后码头")), ["card","image","text"], ["08:30","抵达后码头"], { tier: "component" }],
    ["地图点带动大图", "点标记切换大图和详细说明", "点第二地标后图片、文字和选择状态同时迁移", 'const [marker, setMarker] = useState("东入口");\n\n<Col><Map center={[47.37,8.54]} markers={[{id:"east",title:"东入口",lat:47.37,lng:8.54},{id:"north",title:"北展台",lat:47.376,lng:8.546}]} onMarkerClick={(v) => setMarker(v === "north" ? "北展台" : "东入口")} /><Text>{marker}</Text></Col>', ["map","text"], ["东入口"], scope("可编译示例只联动说明；联动主图及平台事件形状需复测。")],
    ["无地理坐标", "坐标不足时仍保留路线顺序和入口说明", "缺失地图仍可导航到标明的展区顺序", col(title("目录路线"),'<Timeline title="从南门开始" items={[{title:"先到图书室"},{title:"再到旧船展区"}]} />',text("室内无定位，按展区指示牌依次通行。")), ["title","card","text"], ["旧船展区","按展区指示牌"], { tier: "component" }],
    ["地图路线旁无障碍提示", "每个障碍点对应地理位置和可执行说明", "停靠第三点后仍可定位无障碍绕行入口", col('<Map center={[47.37,8.54]} markers={[{id:"ramp",title:"缓坡入口",lat:47.37,lng:8.54}]} routes={[{id:"accessible",points:[[47.37,8.54],[47.375,8.548]]}]} />',title("无障碍绕行"),text("从缓坡入口进入，再沿扶手直行。")), ["map","title","text"], ["无障碍绕行","扶手"]],
  ]],
  ["栏目长文的阅读节奏", [
    ["章节图文", "每章独立成组，前两章交替图文", "从第一章扫读到第二章时，图注始终靠近所属图", col(title("第一章 · 灯塔沿革"),figure("coastal-wide","旧灯塔","北侧灯塔遗迹"),title("第二章 · 灯室修复"),figure("studio-square","灯室","修复现场")), ["title","image","text"], ["北侧灯塔","灯室修复"]],
    ["按需展开", "摘要后展开下一段，首段保留原阅读位置", "展开后检查起始段、按钮位置、扩展内容顺序", 'const [expanded, setExpanded] = useState(false);\n\n<Col><Text>施工于 1990 年启动。</Text><Button label="查看背景" onClick={() => setExpanded(v => !v)} />{expanded && <Text>第二阶段修复采用更轻的玻璃。</Text>}</Col>', ["col","text","button"], ["施工于 1990 年"]],
    ["图片后表格与章节开始", "图片、附表及下一章边界明确", "同一章内的照片与表格前后对应，与下一章分离", col(title("码头尺寸"),image("coastal-wide","码头轮廓"),table([["i","设备"],["v","规格"]],[{i:"止滑坡",v:"斜率 1:12"}]),"<Divider />",title("历史用途")), ["title","image","table","divider"], ["历史用途"]],
    ["照片与长引文", "引文和照片保留来源提示且文段宽度适合阅读", "长引文的正文折行可连续阅读，署名显著区分", `${image("studio-square","修复工位")}\n\n> 旧窗框编号按拆卸顺序登记。每个连接件单独拍照，旧工艺能够在复装时复核。\n\n来源 · 修复档案 R-14`, ["image","markdown"], ["连接件单独拍照","R-14"]],
    ["长文锚点", "用户可从阅读导览跳到以后且返回原位置", "检查真实滚动锚点、恢复焦点及跨章节顺序", col(title("修复史阅读导览"),button("定位第二章"),title("第一章 · 立项"),text("当天封存记录。"),title("第二章 · 复装"),text("按原编号排列零件。")), ["title","button","text"], ["阅读导览","第二章 · 复装"], scope("按钮只发送动作。滚动锚点定位与恢复需要宿主处理。")],
  ]],
  ["可比较的规格矩阵", [
    ["三列比较", "三个同阶套餐各自具有名称和定价列", "第一列是指标，后三列数值和单位可扫读", table([["key","条件"],["basic","基础"],["plus","增强"],["pro","专业"]],[{key:"含税",basic:"¥30",plus:"¥60",pro:"¥110"},{key:"人数",basic:"1 人",plus:"2 人",pro:"4 人"}]), ["table"], ["专业","¥110"]],
    ["分组表头", "房型列结合跨列组表头表达淡季和旺季", "两层表头应将四列分成两组。在折行后组别仍明确", table([["room","房型"],["a","淡季·工作日"],["b","淡季·周末"],["c","旺季·工作日"],["d","旺季·周末"]],[{room:"露台房",a:"¥400",b:"¥450",c:"¥900",d:"¥1,080"}]), ["table"], ["淡季","旺季"], scope("样例将组名扁平写入列标签。跨列合并分组表头需进一步验证。")],
    ["差异状态与单位", "差异行含颜色/标注，数值及单位与特性归属保留", "限制条款、可退状态和价格不要读到错误方案下", table([["feature","条件"],["a","方案甲"],["b","方案乙"]],[{feature:"时限",a:"截止前 48 h",b:"截止前 24 h"},{feature:"取消",a:"支持",b:"不支持"}]), ["table"], ["48 h","不支持"], scope("纯文字传达差异，通过单元格颜色或标记实现的强调仍待验证。")],
    ["同一行含图标和文字", "矩阵独立单元格内有明确状态图标及可读短文本", "确认图标不成为理解状态的唯一渠道", gridMatrix(), ["grid","icon","text"], ["儿童座椅","可选"]],
    ["行首冻结", "横向浏览到最后一列仍可见指标列", "基准屏宽下滚动末列后，指标和套餐列不会失去语义对应", table([["group","筛选指标"],["a","晨间灵活票"],["b","上午直通票"],["c","中午普通票"],["d","下午往返票"],["e","夜间快行票"]],[{group:"附加行李",a:"无",b:"1 件",c:"1 件",d:"2 件",e:"3 件"}],'stickyHeader={true}'), ["table"], ["夜间快行票","附加行李"], scope("样例提供固定表头。横向冻结首列需要额外验证。")],
  ]],
  ["空态、晚到和局部失败", [
    ["附属图缺失", "图片加载失败时主标题、价格和操作仍能被理解", "图像替代提示清楚，主操作依然同商品绑定", card(image("missing","缺失产品图",'fallback="产品图片暂缺"'),title("便携投影仪"),text("¥380 / 天"),button("查看租赁条件")), ["image","title","button"], ["便携投影仪","¥380"]],
    ["局部列表为空", "主结论在前，子列表空态指出缺少什么", "空表与主结论区隔明确，用户可继续浏览", col(title("周四库存"),text("下午场已售罄。"),table([["slot","场次"]],[],'emptyLabel="没有可预订场次"')), ["title","text","table"], ["下午场已售罄"]],
    ["一个实体失败", "一个并排实体失败，另一个依然可读并可操作", "海湾房的详情保持完整，错误不得替代整行", row(product("cove"),product("terrace")), ["row","image","title"], ["海湾双床房"], {...hostComponent("通过宿主注入单实体错误，检查另一张卡片保持可用。"),componentResults:{cove:results.cove,terrace:{status:"failed",code:"unavailable",retryable:true}}}],
    ["局部骨架尺寸", "延迟图区先保留预计 16:9 比例，旁边摘要可用", "图片就位后不会推走已经可用的摘要或操作", card('<Loading variant="skeleton" label="等待览图" />',title("东侧楼层"),button("查看开放时段")), ["card","loading","title","button"], ["东侧楼层"], scope("对外可用骨架，但不能用公开 Loading 属性指定比例。",["Loading.aspectRatio"])],
    ["过期价格单独标记", "已过期参考价收到可见提示，独立区域保留当前更新时间", "主操作不会当作已确认交易，过期状态不依赖颜色", card(title("台灯参考报价"),row(text("¥189"),badge("报价过期","warning")),text("最后更新 10:35"),button("刷新当前报价")), ["card","badge","button"], ["报价过期","10:35"]],
  ]],
  ["操作归属与焦点", [
    ["整卡详情加独立操作", "整卡可进入详情，独立收藏动作可聚焦并避免冒泡", "点击收藏不触发详情；触达和读屏顺序与视觉顺序保持一致", '<Pressable ariaLabel="打开耳机详情" onClick={() => useAction()({type:"issue_new_turn",payload:{message:"打开耳机详情"}})}><Card><Title>开放式耳机</Title><Button label="收藏耳机" onClick={() => useAction()({type:"issue_new_turn",payload:{message:"收藏耳机"}})} /></Card></Pressable>', ["pressable","card","title","button"], ["开放式耳机"]],
    ["滚动横排里的操作", "各项均有独立的明确操作，滑动时不误触", "滑至最后一张卡再点击，动作仍只对应当前卡", `<Carousel>${card(title("东入口票"),button("选择东入口票"))}${card(title("西入口票"),button("选择西入口票"))}${card(title("夜间通票"),button("选择夜间通票"))}</Carousel>`, ["carousel","card","button"], ["夜间通票"]],
    ["不可用动作解释", "主操作禁用时提供完整原因和可执行的下一步", "禁用态语义可读，替代按钮可打开下一场详情", card(title("本场已满"),text("下一场 17:40 还有三张。"),row(button("预约本场","预约本场",'disabled={true}'),button("查看下一场"))), ["card","row","button","text"], ["本场已满","17:40"]],
    ["跨区撤销状态", "从另一操作区撤销选择时回到初始状态", "记录两个按钮动作之间的状态变化及触达顺序", 'const [saved, setSaved] = useState(false);\n\n<Col><Button label="保存当前选择" onClick={() => setSaved(true)} /><Text>{saved ? "已保存当前选择" : "选择尚未保存"}</Text><Divider /><Button label="撤销保存" onClick={() => setSaved(false)} /></Col>', ["text","divider","button"], ["选择尚未保存"]],
    ["选出相近标签的真实动作", "两项操作文字相似但各自发出明确定义的上下文", "核对两个绑定消息的参与者名称和行动归属保持一致", col(card(title("李佳的行程",3),button("查看行程","查看李佳的行程")),card(title("吴芮的行程",3),button("查看行程","查看吴芮的行程"))), ["col","card","button"], ["李佳的行程","吴芮的行程"]],
  ]],
];

function gridMatrix() {
  return `<Grid columns="sm">${col(title("儿童座椅",3),row('<Icon name="check" />',text("可选")))}${col(title("婴儿车",3),row('<Icon name="minus" />',text("不可选")))}</Grid>`;
}

export const cases = familyCases("05", "expressiveness", "X", families);
