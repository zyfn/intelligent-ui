import { badge, button, card, col, familyCases, image, row, table, text, title } from "./library.mjs";

const grid = (...children) => `<Grid columns="sm">${children.join("\n")}</Grid>`;
const carousel = (...children) => `<Carousel>${children.join("\n")}</Carousel>`;
const press = (label, child) =>
  `<Pressable ariaLabel="${label}" onClick={() => useAction()({type:"issue_new_turn",payload:{message:${JSON.stringify(label)}}})}>${child}</Pressable>`;
const overlay = (asset, alt, label, placement) =>
  `<Stack block={true}>${image(asset, alt, 'aspectRatio={1.5}')}<StackItem placement="${placement}">${badge(label)}</StackItem></Stack>`;
const entries = [
  ["行内图与纵向内容", ["row", "image", "col", "text"], [
    ["酒店短名单", "行内照片与右侧酒店名称和价位同组", "缩略图有稳定宽度，右侧价格有足够空间", row(image("studio-square", "南馆"), col(title("南馆套房", 3), text("¥799 / 晚"))), ["南馆套房", "¥799"]],
    ["图书一览", "左图右文的长标题保有折行空间", "长标题换行时图像与作者仍属于同一个条目", row(image("coastal-wide", "旅行图册"), col(title("沿海古道与潮间带植物观察手册", 3), text("编者 杨季"))), ["潮间带植物", "杨季"]],
    ["配件维修", "纵排保有配件型号和多行兼容信息", "检查图片和多行内容不因行宽互相挤出", row(image("lamp-top", "触控台灯"), col(title("L19 调光组件", 3), text("适用于 2026 年中之后出厂的台灯。"))), ["L19", "2026 年中"]],
  ]],
  ["网格中的复杂卡片", ["grid", "card", "title"], [
    ["景区票种", "三张票种卡片呈现相同的价格结构", "奇数末项位置及不同价格长度保持可读", grid(card(title("基本票", 3), text("¥80")), card(title("联票", 3), text("¥148")), card(title("家庭套票", 3), text("¥250"))), ["基本票", "家庭套票"]],
    ["杯具选购", "两张图片卡按品名和材料分组", "卡片内图文边界与格子间隔保持清楚", grid(card(image("espresso-top", "咖啡器具"), title("双层玻璃杯", 3), text("270 ml")), card(image("studio-square", "陶器展柜"), title("厚胎手作马克杯", 3), text("320 ml"))), ["双层玻璃杯", "厚胎手作"]],
    ["设施目录", "有图和无图的设施卡仍可对照", "缺图项目保持可定位，最后一张卡片完整", grid(card(image("studio-square", "阅读室"), title("开放阅览室", 3)), card(title("设备借用处", 3), text("二楼 205")), card(title("无障碍电梯", 3), text("从西门进入"))), ["开放阅览室", "无障碍电梯"]],
  ]],
  ["轮播中的异长卡片", ["carousel", "card", "title"], [
    ["房型图片", "房型依次滑动且图、名、价格同步", "查看第二张长房名以及末项是否能完整到达", carousel(card(image("studio-square", "单人房"), title("安静单人房", 3), text("¥385")), card(image("coastal-wide", "露台"), title("朝东面海露台双人房", 3), text("¥680"))), ["安静单人房", "露台双人房"]],
    ["讲座节目", "多场讲座在同一条横向滚动区内可读", "长摘要的高度不能遮挡其他卡片中的时间", carousel(card(title("第一场", 3), text("09:15")), card(title("第二场", 3), text("介绍沿海灯塔的建造、三次迁址与修复记录。"), text("11:30")), card(title("闭幕答疑", 3), text("16:30"))), ["第一场", "闭幕答疑"]],
    ["可选商品", "一组带独立操作的商品卡可连续浏览", "末项按钮可达，标签和操作归属各自商品", carousel(card(title("短柄台灯", 3), button("看短柄台灯")), card(title("可转向书桌灯含电源套装", 3), badge("现货"), button("看书桌灯套装"))), ["短柄台灯", "电源套装"]],
  ]],
  ["图片上的叠层标签", ["stack", "image", "stack-item", "badge"], [
    ["住宿状态角标", "剩余数量叠放在照片右上", "角标应靠近指定角落并保留图片主体", overlay("studio-square", "双床房", "余 2 间", "top-end"), ["余 2 间"]],
    ["图集编号", "图号叠放在宽图左下", "检查左下角图号可辨识且与外部图注无冲突", col(overlay("coastal-wide", "灯塔西岸", "01", "bottom-start"), text("沿着灯塔西岸拍摄")), ["沿着灯塔西岸"]],
    ["商品状态层", "状态在商品图居中时仍与下一行商品标题分离", "检查居中标签、小屏裁切和图下标题之间的归属", card(overlay("headphones-top", "降噪耳机", "展示样机", "center-center"), title("双芯片主动降噪耳机", 3)), ["展示样机", "主动降噪"]],
  ]],
  ["卡片中嵌套卡片", ["card", "title", "text"], [
    ["行程可选项", "主行程包含独立自费段落", "子卡层次应清楚且不会误认为平级项目", card(title("旧城半日游"), text("集合 09:30"), card(title("可选午餐", 3), text("加购 ¥75"))), ["旧城半日游", "可选午餐"]],
    ["费用与限制", "总价面板包含底部独立限制说明", "留白和灰阶让费用与退款条件有清楚边界", card(title("两晚合计"), text("¥1,390"), '<Card variant="soft"><Text>周五 18:00 起不可取消。</Text></Card>'), ["两晚合计", "不可取消"]],
    ["规格套餐", "外部套餐含两个独立配件卡", "内嵌卡截短或缺货时，其状态仍属于对应配件", card(title("入门照明套装"), card(title("主灯", 3), text("附桌夹")), card(title("延长电线", 3), text("暂缺货"))), ["照明套装", "暂缺货"]],
  ]],
  ["图像、标题与共享表格", ["col", "image", "title", "table"], [
    ["两房型比价", "两张公开房型图共享同一张价格表", "图像顺序与表列名称一致，价格列窄屏可读", col(row(image("studio-square", "榻榻米房"), image("coastal-wide", "露台套房")), title("两晚总价"), table([["item", "条件"], ["a", "榻榻米房"], ["b", "露台套房"]], [{item:"含税价",a:"¥720",b:"¥1,080"}])), ["两晚总价"]],
    ["档案时间表", "一张修复现场照片和对应年月数据同组", "照片不盖过时间表，长日期和事件列读得清", col(image("coastal-wide", "修复现场"), title("修复节点"), table([["date", "年月"], ["event", "事件"]], [{date:"1991 年 8 月",event:"封闭检修"},{date:"1996 年 12 月",event:"重新开放"}])), ["修复节点"]],
    ["器具与参数", "产品照片和不同宽度的参数列连续呈现", "左侧参数和右侧混合单位对齐清楚", col(image("espresso-top", "咖啡机"), title("参数速查"), table([["name","参数"],["v","数值","end"]],[{name:"水箱容积",v:"1.8 L"},{name:"额定功率",v:"1,500 W"}])), ["参数速查"]],
  ]],
  ["正文段落与消息断点", ["markdown", "message-break", "card"], [
    ["结论后附细目", "先给简洁结论，再以新消息段承载结构化细目", "检查断点创建相邻消息分段并使标题归属正确", `优先选下午出发。\n\n<MessageBreak />\n\n${card(title("候选车次"), text("14:32 开车"))}`, ["优先选下午", "14:32"]],
    ["主文和续读", "图册主文后独立呈现续读入口", "新段入口应可识别且应跟随完整主文", `沿海公路全长 28 公里，北段设有两处观景台。\n\n<MessageBreak />\n\n${card(title("下一章节"), button("查看北段图册"))}`, ["北段设有两处", "下一章节"]],
    ["价格与独立条款", "价格摘要和附带条款分开发出", "分段后可看清条款归属于该价格选项", `两位成人当天往返含税 ¥198。\n\n<MessageBreak />\n\n${card(title("改签条款"), text("出发前两小时可改一次。"))}`, ["¥198", "改签条款"]],
  ]],
  ["整行点击与文案", ["pressable", "card", "text"], [
    ["选取车次", "整张车次条目只对应一个详情入口", "图标、车次和时间共享点击区，读屏描述说明动作", press("查看 D2281 详情", card(row(text("D2281"), text("14:32 广州南")))), ["D2281", "广州南"]],
    ["打开场馆", "场馆整卡携带图片与短说明", "点击图片区或标题都应对应同一场馆", press("查看东侧观景台", card(image("coastal-wide", "观景台"), title("东侧观景台"), text("近海栈道入口"))), ["东侧观景台", "近海栈道"]],
    ["展开政策", "整行是长标题退款说明的详情入口", "大字号下仍只出现一个可理解的操作焦点", press("阅读退款政策详情", card(title("带接送服务的套餐退款政策", 3), text("适用于提前预订的行程。"))), ["套餐退款政策", "提前预订"]],
  ]],
  ["表单与结果摘要", ["col", "title", "select", "text"], [
    ["币种选择", "房价的计价币种与附近摘要一同读取", "选择控件在摘要前，长选项文字不会盖住价格", col(title("计价设置"), '<Select defaultValue="CNY" options={[{value:"CNY",label:"人民币 CNY"},{value:"HKD",label:"港币 HKD"}]} />', text("当前基础报价：¥699")), ["计价设置", "¥699"]],
    ["退改筛选", "狭窄视口中筛选和政策摘要关联清楚", "占位提示、条款正文和结果标号在分组范围内", col(title("筛选退改条件"), '<Select placeholder="选择取消条件" options={[{value:"free",label:"入住日前免费取消"},{value:"none",label:"不可取消"}]} />', text("当前显示全部两间房。")), ["筛选退改", "全部两间房"]],
    ["发票数量", "配置栏后依次呈现结果与补充说明", "长提示换行时，控件和结果视觉边界仍分明", col(title("发票类型"), '<Select defaultValue="detail" options={[{value:"detail",label:"含票种与行程明细"},{value:"sum",label:"合计"}]} />', text("已涵盖两位乘车人的行程。")), ["发票类型", "两位乘车人"]],
  ]],
  ["内嵌横排与多行操作", ["card", "row", "text", "button"], [
    ["商品尾部操作", "价格与操作同排，产品信息在上一行", "长商品名不会占据价格的跟随按钮", card(title("支持壁挂与落地安装的调光灯", 3), row(text("¥269"), button("选择规格"))), ["调光灯", "¥269"]],
    ["开放状态与入口", "说明大区在上方，状态和主操作在下方", "状态、按钮、上下区域在窄屏仍可区分", card(title("展馆参观"), text("预约号可在入口核验。"), row(text("开放中"), button("预约下午场"))), ["展馆参观", "开放中"]],
    ["船票权益", "说明与购买资格靠近，按钮与可用性同组", "长价格单位、状态与操作都可定位", card(title("往返双程船票"), text("包括二层观景席。"), row(text("¥180 / 人"), badge("余 4 张"), button("选双程票"))), ["往返双程船票", "¥180"]],
  ]],
];

const families = entries.map(([name, tags, contexts]) => [name,
  contexts.map(([variant, target, check, mdx, expected]) => [variant, target, check, mdx, tags, expected]),
]);
export const cases = familyCases("03", "composition", "L", families);
