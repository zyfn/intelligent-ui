import { readFileSync } from "node:fs";
import { badge, button, card, col, familyCases, image, row, table, text, title } from "./library.mjs";

const catalogPath = new URL("../../Resources/gallery-catalog.json", import.meta.url);
const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
const baselines = [
  ["col", "layered-surfaces", "纵向排列与语义间距", "同组说明保持相邻，子表面顺序清楚", "Compiler Guard"],
  ["row", "wrap-chips", "横排内容可有序换行", "窄宽度下末项仍可读", "VoiceOver"],
  ["grid", "media-md", "卡片填入统一网格", "图像和说明留在各自网格单元", "Solis Lamp"],
  ["card", "soft-panel", "次要面板整体分组", "同组标题、徽标和次文都处于面板内", "Recessed Summary"],
  ["carousel", "proximity-strip", "可横向浏览的两张卡片", "浏览至末项，核对吸附与图注", "Daylight Design Atelier"],
  ["stack", "spotlight-card", "以照片为基底叠放评分", "图片可见且评分在预期角落", "4.9"],
  ["stack-item", "center-decorative", "装饰性标签定位于中心", "检查中心定位和读屏装饰语义", "Studio Reference"],
  ["divider", "vertical-split", "竖线区分三组指标", "各指标与相邻指标边界清晰", "Extended"],
  ["message-break", "snake-alias-empty-guard", "分隔真实内容且保留顺序", "相邻和首尾断点不产生空消息", "主体卡片"],
  ["spacer", "footer-buttons", "在两个操作之间分配余量", "按钮各自保持足够触达尺寸", "Confirm"],
  ["title", "levels", "一级到三级标题层级明确", "不同等级能被扫读并保持断行一致", "Section Header"],
  ["text", "semantic-colors", "语义色与正文搭配", "保留文字权重、颜色及优先级", "Warning (Pending)"],
  ["badge", "soft-pills", "多种状态保留各自语义", "徽标背景和文字在浅深色均清楚", "Passed"],
  ["markdown", "code-and-table", "标题、表格和代码各有正确语义", "复制后保留表格语法和代码围栏", "Pipeline Stages"],
  ["table", "proportional-5col", "字段名与五列数值对应", "数值对齐；可以定位最后一列", "99.99%"],
  ["image", "ratios", "常见图片比例清晰呈现", "同一照片区域保留预期裁切和替代文本", null],
  ["icon", "status-list", "状态图标与文本配对", "三种图形清楚可辨，避免重复朗读状态", "Adaptive Light"],
  ["button", "interactive-counter", "按钮能改变计数和重置", "按减号、加号和重置分别核对计数", "Live Signal Counter"],
  ["pressable", "action-row", "整行作为单个点击区域", "核对语义标签与发出的继续对话动作", "Explore Two-Tier Architecture"],
  ["input", "number-disabled", "数字键盘与禁用态", "第一个字段可编辑，第二个字段保持只读", "390"],
  ["textarea", "invalid-disabled", "多行输入区的错误和只读状态", "错误提示和已归档内容均可理解", "archived and read-only"],
  ["checkbox", "feature-options", "独立复选项保留选中与禁用状态", "点击未选项并确认其他选项不被改变", "TLS 1.3 Encryption"],
  ["radio-group", "col-list", "竖排单选组标记当前选项", "改选测试互斥，并检查长选项可读", "Next-Day Express"],
  ["segmented-control", "scrollable-segments", "多选项保持当前选择", "滑到末项并核对下方所选区文字", "Selected region"],
  ["select", "standard-menu", "下拉选择以货币描述为标签", "当前项与菜单内容对应并可改选", "Japanese Yen"],
  ["slider", "decimal-step", "滑块按小数步长变更", "改变滑块时的展示数值与步长匹配", "Streaming Speed"],
  ["date-picker", "bounded", "日期选项按固定边界约束", "首尾日期可选，超范围日期不可选", "2026-11-15"],
  ["loading", "both-variants", "骨架和旋转指示器有清楚提示", "检查两种加载形态及无数据时的辅助说明", null],
  ["chart", "donut-pie", "环图保留类别和份额", "各分段及其标签能正确对应", "Share"],
  ["map", "single-focus", "地图标记和地理中心对应", "确认苏黎世标记说明及默认视图定位", "Zurich Design Atelier"],
  ["svg", "progress-rings", "矢量进度轨道拥有可读描述", "检查进度和替代文本均表达 85%", "Progress 85%"],
  ["math", "inline-math", "行内公式伴随正文排版", "保留公式可读性和行内基线", "E = mc^2"],
].map(([tag, presetId, target, check, expected]) => {
  const component = catalog.components.find((entry) => entry.tag === tag);
  const preset = component.presets.find((entry) => entry.id === presetId);
  return [component.titleZh, [["画廊基础预设", target, check, preset.mdx, [tag],
    expected ? [expected] : [], { primitive: tag, galleryPreset: presetId }]]];
});

const boundaries = [
  ["image", "图片", [
    ["超宽覆盖", "以宽比例占满画幅", "检查超宽裁切后主体依然可辨认", image("coastal-wide", "海岸全景", 'aspectRatio={2.4} fit="cover"'), ["海岸全景"]],
    ["长图完整", "竖图完整进入横向图框", "包含模式保留全图比例和边缘", image("chair-portrait", "竖幅椅子照片", 'aspectRatio={1.7} fit="contain"'), ["竖幅椅子照片"]],
    ["失败回退", "失败照片有可定位的替代提示", "加载失败时同组后续内容仍可读", col(image("missing", "缺失照片", 'fallback="图片暂缺"'), text("展厅仍可开放")), ["展厅仍可开放"]],
    ["失败折叠", "隐藏失败图片后下一行上移", "回退选项不应留下大面积空白", col(image("missing", "无图项目", 'hideOnFailure={true}'), text("保留资料条目")), ["保留资料条目"]],
  ]],
  ["markdown", "Markdown 正文", [
    ["嵌套列表", "保持任务层级和有序数字", "复制后子列表仍隶属原父项", "1. 准备器具\n   - 温水\n   - 计时器\n2. 确认开关", ["温水", "确认开关"]],
    ["混合数值", "负号、波浪线及删除线可共存", "核对 800~1500 仍是区间，旧价可辨认", "低温 -3~2℃，预算 800~1500 元，~~原价 ¥2000~~。", ["800~1500", "原价"]],
    ["窄屏代码", "代码行保有完整语法", "长行可到达末尾，并与后续段落分开", "```ts\nconst route = 'northbound-express-line-03';\n```\n\n代码后继续阅读。", ["northbound-express", "继续阅读"]],
    ["长列宽表格", "管道表格中英文数值对应", "双字宽字符和长型号不会遮挡价格", "以下为含税报价。\n\n| 型号 | 含税价 |\n| --- | ---: |\n| 海蓝版 Atlas Pro 2026 | ¥1,520.30 |", ["Atlas Pro 2026", "1,520.30"]],
  ]],
  ["text", "语义文字", [
    ["数值位宽", "高低金额共享等宽数字的节奏", "核对 1 和 8 的进位列可垂直比较", col(text("¥111.10", 'variant="number-lg" tabularNums={true}'), text("¥888.80", 'variant="number-lg" tabularNums={true}')), ["¥111.10", "¥888.80"]],
    ["双行上限", "长项目说明最多两行", "检查折行与截断提示，文字复制保持完整", text("折叠收纳后可放进两侧靠窗处的储物格，出发前请将卡扣压紧再装入行李。", 'maxLines={2} truncate={true}'), ["卡扣压紧"]],
    ["文字效果", "原价和优惠提示可通过视觉语义区分", "同时检查删除线、颜色和辅助字号的可辨性", row(text("原价 ¥699", 'lineThrough={true} color="tertiary"'), text("已减 ¥100", 'weight="bold" color="success"')), ["原价", "已减"]],
    ["末端对齐", "在窄行宽内保留中英文混排和逻辑对齐", "大字号下复制应保留组合小数与单位", text("合计 12.75 kWh · Peak B", 'textAlign="end" minLines={2}'), ["12.75 kWh"]],
  ]],
  ["title", "标题", [
    ["一级超长项", "一级标题在窄宽度自然折行", "多行仍保持清晰字级和阅读顺序", title("西岸观景平台无障碍通行路线和周末交通调整说明", 1), ["无障碍通行路线"]],
    ["单行截断", "三级标题只占一行", "长标题截断得当并保有完整复制文本", '<Title level={3} maxLines={1} truncate={true}>朝海家庭露台房含两份早餐及儿童加床</Title>', ["儿童加床"]],
    ["中英数字", "数字标题可作扫读索引", "同级数字使用等宽字形，混排符号可见", '<Title level={2} tabularNums={true}>第 011 号 · Studio 888</Title>', ["Studio 888"]],
    ["居中短标题", "两字符标题居中稳定", "大字号下仍保持充分对比和合理边界", '<Title level={2} textAlign="center">路线</Title>', ["路线"]],
  ]],
  ["row", "横向布局", [
    ["基线混排", "大数值和小单位共享基线", "比较字体高度变化时的数字基线", `<Row align="baseline">${text("¥168", 'variant="number-lg"')}${text("每份", 'variant="caption"')}</Row>`, ["¥168", "每份"]],
    ["标签折行", "五个不等宽标签自动流到第二行", "按内容顺序换行而且最后一项可见", '<Row wrap="wrap"><Badge>有窗</Badge><Badge>延迟退房至 14:00</Badge><Badge>双份早餐</Badge><Badge>需提前预约</Badge><Badge>近车站</Badge></Row>', ["近车站"]],
    ["首尾对齐", "名和计数分布于同一行两端", "两端独立可读并保留中间弹性空间", '<Row justify="between"><Text>已确认的海边晚餐</Text><Text>12 位</Text></Row>', ["海边晚餐", "12 位"]],
    ["异高拉伸", "短值和多行备注在同一个横排", "确认长项占据的行高和短项的交叉轴对齐", '<Row align="stretch"><Text>正常</Text><Col><Text>第二天取样</Text><Text>从北侧货运通道进入</Text></Col></Row>', ["取样", "货运通道"]],
  ]],
  ["col", "纵向布局", [
    ["居中混宽", "异宽文本沿中心对齐", "检查短结论与下一行长详情的一致中心轴", '<Col align="center"><Text>完成</Text><Text>明细已随 18:00 批次发出</Text></Col>', ["18:00"]],
    ["逻辑末端", "纵排读数与单位在逻辑末端对齐", "对比文字方向或字号改变时的末端对齐", '<Col align="end"><Text>片区 B</Text><Text>13.4 km²</Text></Col>', ["13.4 km²"]],
    ["混合语义邻居", "标题、备注和分隔线呈现不同默认间距", "分隔线前后与标题首句形成正确节奏", col(title("修复日志"), text("两处区域已验收"), "<Divider />", text("西侧仍在检测")), ["已验收", "仍在检测"]],
    ["圆角裁切", "表面内图文裁切在圆角区域", "图片边角与容器边角一致且标题完整", `<Col surface="elevated" radius="lg" clip={true}>${image("coastal-wide", "路线全景")}${text("防风堤入口")}</Col>`, ["防风堤入口"]],
  ]],
  ["card", "卡片", [
    ["无背景分组", "透明卡仍以默认节奏完成内容分组", "本卡副文与独立下一卡的标题不串组", col('<Card variant="clear"><Title>集合点</Title><Text>三号月台北口</Text></Card>', card(text("集合之后"))), ["三号月台", "集合之后"]],
    ["安静卡片", "次要面板承载补充信息", "柔和表面下次要正文仍满足可读对比度", '<Card variant="soft"><Text color="tertiary">三天内可导出临时文件</Text></Card>', ["临时文件"]],
    ["多层深度", "嵌套表面的边界按深度可辨", "查看三层卡片角和默认内距是否拥挤", card(title("报销"), card(title("交通", 3), card(text("地铁单程 ¥4")))), ["报销", "地铁单程"]],
    ["只有图片", "最小单子节点卡仍有合适的表面", "检查图片四周留白、裁切与边缘", card(image("studio-square", "展柜内景", 'aspectRatio={1}')), ["展柜内景"]],
  ]],
  ["grid", "响应网格", [
    ["小网格奇数", "五格数据保持读序", "第五格在末行仍有正常尺寸", '<Grid columns="sm"><Text>一</Text><Text>二</Text><Text>三</Text><Text>四</Text><Text>五</Text></Grid>', ["一", "五"]],
    ["大网格窄窗", "大尺寸列的图文内容在窄屏退化", "所有单元从首格到末格可达", `<Grid columns="lg">${card(image("lamp-top", "主灯"), text("桌面灯"))}${card(image("headphones-top", "耳机"), text("监听耳机"))}</Grid>`, ["桌面灯", "监听耳机"]],
    ["异高网格", "有无副文的单元共享稳定格宽", "长格文字回流时短格仍有明确归属", `<Grid columns="md">${card(text("北门"))}${card(text("西侧维修通道入口"), text("施工期间请绕行至下一路口。"))}</Grid>`, ["北门", "下一路口"]],
    ["单项网格", "一项内容保有可预测的首格位置", "只有一个格时避免出现异常居中或撑满", `<Grid columns="sm">${card(text("仅剩一项"))}</Grid>`, ["仅剩一项"]],
  ]],
  ["carousel", "轮播", [
    ["从次项起", "初始选择第二张卡", "首屏应定位到对应标题和项目", '<Carousel activeIndex={1} snap="mandatory"><Text>上午场</Text><Text>下午场</Text><Text>晚场</Text></Carousel>', ["上午场", "晚场"]],
    ["居中吸附", "大小不同卡片都可以居中", "滚到第二张卡时以该项中心吸附", `<Carousel snap="proximity" snapAlign="center">${card(text("A 区"))}${card(text("东侧靠窗第二排长座段"))}</Carousel>`, ["A 区", "第二排"]],
    ["末端吸附", "末项可完整显示并停靠右边界", "检查三张插图中的第三张在结尾可达", `<Carousel snap="mandatory" snapAlign="end">${text("图一")}${text("图二")}${text("图三")}</Carousel>`, ["图三"]],
    ["索引同步", "滑动即更新同一条目的索引提示", "从第二项滑到第三项，确认回调索引为 2", 'const current = signal(1);\n\n<Col><Carousel activeIndex={current.value} onChange={(v) => { current.set(v); }}><Text>甲</Text><Text>乙</Text><Text>丙</Text></Carousel><Text>索引 {current.value}</Text></Col>', ["索引 1"]],
  ]],
  ["table", "表格", [
    ["空行数据", "空表仍可理解字段和原因", "确认展示自定义空态说明，列定义保持可读", table([["item", "项目"]], [], 'emptyLabel="当天无余票"'), []],
    ["缺少单元格", "缺字段行仍与同表的完整行对应", "即使中间空单元格，价格还在价格列", table([["item","方案"],["policy","条款"],["price","价","end"]], [{item:"基本",price:"¥80"},{item:"进阶",policy:"可退",price:"¥100"}]), ["基本", "¥100"]],
    ["长表头", "固定表头带上短列与长列", "纵向滚动后表头仍可确定每个值的所属列", table([["a","房型"],["b","不包含延迟退房的累计税费","end"]], [{a:"普通房",b:"¥119.30"},{a:"家庭房",b:"¥239.25"},{a:"双卧套房",b:"¥361.40"},{a:"双人大床",b:"¥159.35"}], 'stickyHeader={true}'), ["累计税费", "¥361.40"]],
    ["小数混合", "负值、逗号与小数按数字列读取", "竖线分隔时字符仍可完整扫读", table([["type","类型"],["amount","余额","end"]], [{type:"抵扣",amount:"−3.75"},{type:"含税",amount:"12,800.25"}], 'dividers={true}'), ["−3.75", "12,800.25"]],
  ]],
  ["badge", "状态标签", [
    ["长文字胶囊", "状态是文案而非只依靠颜色", "窄宽度下中文混合英文标签仍完整", '<Badge pill={true} color="warning">等待 Network Lab 再次确认</Badge>', ["Network Lab"]],
    ["实色高警告", "严重状态清楚并保留短标签", "浅深色下实色背景与标签具有可读对比", '<Badge color="danger" variant="solid">已失效</Badge>', ["已失效"]],
    ["状态并列", "相邻色彩各自对应清楚的状态文字", "相邻软标签足够清楚且有分组", row(badge("已审核", "success"), badge("待审核", "info"), badge("预览", "discovery")), ["已审核", "待审核"]],
    ["符号和数字", "窄胶囊里的短计数可识别", "使用大字号时加号与数字都不贴边", '<Badge pill={true} variant="soft">+99</Badge>', ["+99"]],
  ]],
  ["button", "按钮", [
    ["长块按钮", "整宽主操作可读且触达区域合理", "确认换行后的文字、图标和点击区域", '<Button block={true} onClick={() => useAction()({type:"issue_new_turn",payload:{message:"确认使用优惠"}})}><Icon name="check" />确认使用剩余的全部优惠额度</Button>', ["确认使用剩余"]],
    ["显式禁用", "禁用态保留说明性标签", "尝试触发时事件应被禁用", button("库存不足", "加入购物车", 'disabled={true}'), ["库存不足"]],
    ["等待确认", "加载态提示操作在进行", "等待期间重复点击不会造成额外提交", button("确认票种", "购买确认", 'loading={true}'), ["确认票种"]],
    ["回调更新", "动作后附近立即展示结果", "点击一次得到一次状态变化且文案匹配", 'const done = signal(false);\n\n<Col><Button label="确认地址" onClick={() => { done.set(true); }} /><Text>{done.value ? "已确认" : "等待确认"}</Text></Col>', ["等待确认"]],
  ]],
  ["pressable", "可点击容器", [
    ["图片和替代语义", "图像与说明组成单个操作节点", "点击图和文字都跳向相同航线，读屏朗读自定义标签", `<Pressable ariaLabel="查看海岸线" onClick={() => useAction()({type:"issue_new_turn",payload:{message:"查看海岸线"}})}>${image("coastal-wide", "海岸照片")}${text("查看航线")}</Pressable>`, ["查看航线"]],
    ["临时禁用", "条目禁用时其说明仍可读", "触发动作应被禁用，保留原因", '<Pressable disabled={true} ariaLabel="停用入口" onClick={() => useAction()({type:"issue_new_turn",payload:{message:"打开入口"}})}><Text>维护中，周二开放</Text></Pressable>', ["周二开放"]],
    ["恢复回调选择", "整条的点击改变所选说明", "状态提示跟随所选项，同时只触发一次回调", 'const picked = signal(false);\n\n<Pressable ariaLabel="选择段落" onClick={() => { picked.set(true); }}><Text>{picked.value ? "已选择" : "可选择"}</Text></Pressable>', ["可选择"]],
    ["多同行邻居", "多条并列卡具有独立可定位动作", "点第一条和第二条，核对动作载荷与文字一致", '<Col><Pressable ariaLabel="开东门地图" onClick={() => useAction()({type:"issue_new_turn",payload:{message:"东门地图"}})}><Text>东门入口</Text></Pressable><Pressable ariaLabel="开西门地图" onClick={() => useAction()({type:"issue_new_turn",payload:{message:"西门地图"}})}><Text>西门入口</Text></Pressable></Col>', ["东门入口", "西门入口"]],
  ]],
].map(([primitive, name, variants]) => [name, variants.map(([variant, target, check, mdx, expected]) =>
  [variant, target, check, mdx, [primitive], expected, { primitive }])]);

export const cases = familyCases("02", "primitives", "P", [...baselines, ...boundaries]);
