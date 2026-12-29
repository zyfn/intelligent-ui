import { badge, button, card, col, familyCases, image, row, text, title } from "./library.mjs";

const families = [
  ["标题接正文", [
    ["海滨导览", "景点名和导览首句形成同一个阅读单元", "观察大标题后的第一行与标题之间的距离", col(title("海滨玻璃亭"), text("从东入口步行约八分钟抵达。")), ["title", "text"], ["海滨玻璃亭", "从东入口"]],
    ["配送说明", "二级标题为下方的短规则提供分组", "短正文单行时检查标题与正文的间距是否显得松散", col(title("配送时间"), text("工作日 16:00 前发货。")), ["title", "text"], ["配送时间", "16:00"]],
    ["维修手册", "长节标题折行时仍能引导下方说明", "标题末行到正文首行的距离应保持归属感", col(title("窗边加湿器在持续闪烁之后的检查步骤"), text("先拔下电源线，再取出水箱。")), ["title", "text"], ["持续闪烁", "取出水箱"]],
  ]],
  ["正文接次要文字", [
    ["开放时段", "正常开放和最后入场时间构成一组", "次要信息仍可读，默认间距应紧于下一段落", col(text("开放 09:00–17:00"), text("最后入场 16:30", 'variant="caption" color="secondary"')), ["text"], ["17:00", "16:30"]],
    ["咖啡规格", "产品名与规格行层次清楚", "Latin 品牌和混合单位应保持视觉主次", col(text("Linea Brewer", 'weight="semibold"'), text("1.8 L · 220 V · 不锈钢", 'variant="caption" color="secondary"')), ["text"], ["Linea Brewer", "1.8 L"]],
    ["档案出处", "折行的出处仍归属上方正文", "副文第二行与正文和后文都保有清楚的视觉分组", col(text("档案首次公开于 1984 年。"), text("来源为城市档案馆交通科纸本记录，馆藏编号 TR-1984-002。", 'variant="caption" color="secondary"')), ["text"], ["1984 年", "TR-1984-002"]],
  ]],
  ["图片接简短图注", [
    ["景观全景", "宽图与拍摄方向一对一相邻", "检查默认垂直留白是否让拍摄方向仍属于图片", col(image("coastal-wide", "沿岸远景"), text("图 1 · 向东北拍摄", 'variant="caption"')), ["image", "text"], ["向东北"]],
    ["产品近景", "方形照片旁保留短规格说明", "图注较短时仍应看出边角设计与描述的对应关系", col(image("lamp-top", "台灯按键", 'aspectRatio={1}'), text("旋钮同时控制亮度与开关。", 'variant="caption"')), ["image", "text"], ["旋钮同时控制"]],
    ["展厅照片", "较长的图注归属照片并绕排", "观察窄屏两行图注的首行起点和整体间距", col(image("studio-square", "展厅入口"), text("从展厅北侧入口看向中庭，图中右侧门通往二层资料室。", 'variant="caption"')), ["image", "text"], ["二层资料室"]],
  ]],
  ["图片接 Markdown 正文", [
    ["材料特写", "通过 Markdown 术语解释图中特征", "检查图片到带强调正文的距离和断行", `${image("espresso-top", "冲煮组")} \n\n**冲煮头**固定在独立的加热单元上。`, ["image", "markdown"], ["冲煮头"]],
    ["沿海路口", "图后链接式资料与图片留出合适距离", "观察正文中的强调和普通文字的节奏", `${image("coastal-wide", "岸线路标")}\n\n路标右侧是**观景步道**，向前 300 米可到平台。`, ["image", "markdown"], ["观景步道"]],
    ["展厅档案", "照片和块引文在同一个段落中易于对应", "检查引文左边缘与图片和主文区的对齐", `${image("studio-square", "修复后的展厅")}\n\n> 天窗于 1996 年修复。`, ["image", "markdown"], ["1996 年修复"]],
  ]],
  ["标签接标题", [
    ["限时展览", "小状态标签与展览名在同一信息组", "标题可换行时标签仍保持独立的可读轮廓", row(badge("剩余两天", "warning"), title("海岸灯塔百年特展", 3)), ["row", "badge", "title"], ["剩余两天", "灯塔百年"]],
    ["会员权益", "会员标签标注价格项目", "短标签与三级标题的垂直重心协调", row(badge("会员专享", "discovery"), title("周末双人票", 3)), ["row", "badge", "title"], ["会员专享", "周末双人票"]],
    ["离线资料", "明确提示档案只能离线使用", "检查语义颜色的对比度和横排对齐", row(badge("离线", "info"), title("2026 年公开版参考手册", 3)), ["row", "badge", "title"], ["离线", "公开版参考手册"]],
  ]],
  ["图标接说明", [
    ["路线时间", "时钟紧跟步行时间", "文字的视觉中心与小图标对齐", row('<Icon name="clock" />', text("步行 12 分钟")), ["icon", "text"], ["步行 12 分钟"]],
    ["状态确认", "成功图标和明文状态一起可辨认", "检查语义色对比、图文间距以及标签折行", row('<Icon name="check-circle" color="success" />', text("已确认周六下午场的两个席位")), ["icon", "text"], ["已确认周六"]],
    ["服务警告", "警告图标与较长的维护说明配对", "说明跨行时图标仍对应同一条目", row('<Icon name="warning" color="warning" />', text("设备检修期间请使用西侧大厅旁无障碍入口。")), ["icon", "text"], ["无障碍入口"]],
  ]],
  ["价格接计价单位", [
    ["夜价", "酒店夜价与每晚单位同时可读", "大数字和小单位同一行时保留清楚的基线关系", `<Row align="baseline">${text("¥699", 'variant="number-lg" tabularNums={true}')}${text("/ 晚", 'variant="caption" color="secondary"')}</Row>`, ["row", "text"], ["¥699", "/ 晚"]],
    ["重量单价", "小数单价和公制单位不发生歧义", "数字、斜线和 g 在窄屏的相邻关系仍清楚", `<Row align="baseline">${text("¥18.90", 'variant="number-md" tabularNums={true}')}${text("/ 100 g", 'variant="caption"')}</Row>`, ["row", "text"], ["¥18.90", "100 g"]],
    ["家庭票", "四位总价旁注明适用人数", "大字号下检查含空格金额和单位是否易扫读", `<Row align="baseline">${text("HK$ 1,280", 'variant="number-lg" tabularNums={true}')}${text("/ 2 位成人及 1 名儿童", 'variant="caption"')}</Row>`, ["row", "text"], ["1,280", "1 名儿童"]],
  ]],
  ["相邻按钮", [
    ["预订确认", "一对次要与主要操作形成清楚层级", "同时检查两按钮的默认触达区和顺序", row(button("暂不预订", "暂不预订", 'variant="ghost"'), button("选择房型")), ["row", "button"], []],
    ["安全退出", "返回和后果较大的退出动作均清楚可达", "两按钮视觉权重、文字对比及间距适合密集操作", row(button("返回", "返回表单", 'variant="outline"'), button("放弃修改", "放弃修改", 'color="danger"')), ["row", "button"], []],
    ["出行取票", "两个异长动作标签保有各自点击区", "大字号和窄屏下较长文字断行时仍保持分组", row(button("查看", "查看车票", 'variant="soft"'), button("发送到乘车人手机")), ["row", "button"], []],
  ]],
  ["分隔线前后", [
    ["旅程章节", "抵达之前和之后形成两个子段落", "观察分隔线上下距离是否平衡", col(text("抵达前请下载车站楼层图。"), "<Divider />", text("抵达后由东侧闸机出站。")), ["divider", "text"], ["抵达前", "抵达后"]],
    ["收据构成", "小计与最终含税金额之间有明确的边界", "分隔线不能抢占价格层级或挤压数字", col(text("商品小计 ¥360"), '<Divider variant="dashed" />', text("含税合计 ¥381.60", 'weight="semibold"')), ["divider", "text"], ["¥360", "¥381.60"]],
    ["交付核对", "两组指标同排并由纵线区分", "纵线和不同长度的指标应在同一视觉区域", row(col(text("已寄出"), text("28")), '<Divider orientation="vertical" />', col(text("等待自提"), text("3"))), ["row", "divider", "text"], ["已寄出", "等待自提"]],
  ]],
  ["相邻独立表面", [
    ["两处开放信息", "两张默认卡片的默认边界和间隔清楚", "核对各自名称和时段不会串组", col(card(title("东馆", 3), text("09:00–17:00")), card(title("西馆", 3), text("11:00–19:00"))), ["col", "card", "title"], ["东馆", "西馆"]],
    ["行程提醒", "安静的提示表面和主要时刻表可区分", "浅色和深色下背景层级保持，次要面不抢焦点", col('<Card variant="soft"><Text>请提前 30 分钟到港</Text></Card>', card(title("周六船班", 3), text("14:25 开船"))), ["col", "card", "title"], ["提前 30 分钟", "14:25"]],
    ["费用构成", "清晰的表面分组承载各自的说明和总额", "第二张卡内容少时也与第一张保持独立边界", col(card(title("保险", 3), text("境内医疗保障"), text("¥50")), card(title("税金", 3), text("¥12.30"))), ["col", "card", "title"], ["境内医疗", "¥12.30"]],
  ]],
];

export const cases = familyCases("01", "design", "D", families);
