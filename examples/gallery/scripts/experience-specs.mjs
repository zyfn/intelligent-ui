// These assets are served by GalleryDemoImageLoader. ProductCard images are
// supplied through fixture metadata, matching the reference chat-agent flow.
const standard = ["常规", "极短", "长文案", "中英数字混排", "可选项缺失", "异形素材"];
const numeric = ["常规", "少量数据", "高密度明细", "高精度", "信息缺失", "边界值"];
const art = {
  lamp: ["brass-lamp", "黄铜灯下摊开的书和一杯茶", 16 / 9],
  daylight: ["day-lamp", "窗格的影子斜过墙面，黄铜台灯没有开", 16 / 9],
  lake: ["lakeside", "湖畔客房的窗边，远处有一叶小舟", 16 / 9],
  courtyard: ["courtyard", "客房门外是雨后的竹林小院", 16 / 9],
  noodles: ["noodle", "清汤面上摆着青菜、香菇和几片竹笋", 16 / 9],
  cape: ["cape", "一道小径沿岬角弯向亮灯的灯塔", 2],
  coffee: ["espresso", "窗边的黑色意式机正在向米白瓷杯中萃取咖啡", 16 / 9],
  audio: ["headset", "深蓝桌垫上带金属网罩的开放式耳机", 16 / 9],
  chair: ["chair-portrait", "浅色拱墙前的陶土色扶手椅", 2 / 3],
  camera: ["camera-portrait", "黑底上银色顶盖与墨绿色镜片的相机", 2 / 3],
  room: ["studio-square", "日光照到画框、木桌与绿釉花器的工作室", 1],
  sea: ["coastal-wide", "暮色中的海面、岬角与灯塔剪影", 720 / 340],
};
const url = ([slug]) => `https://gallery.intelligent-ui.local/media/${slug}`;
const jsx = (value) => `{${JSON.stringify(value)}}`;
const block = (tag, props, nodes) => `<${tag}${props ? ` ${props}` : ""}>\n${nodes.filter(Boolean).join("\n")}\n</${tag}>`;
const col = (...nodes) => block("Col", "", nodes);
const card = (...nodes) => block("Card", "", nodes);
const grid = (...nodes) => block("Grid", 'columns="md"', nodes);
const row = (...nodes) => block("Row", 'align="baseline" wrap="wrap"', nodes);
const title = (value, level = 1) => `<Title level={${level}}>${jsx(value)}</Title>`;
const text = (value, props = "") => value ? `<Text${props ? ` ${props}` : ""}>${jsx(value)}</Text>` : "";
const caption = (value) => text(value, 'variant="caption" color="secondary"');
const bold = (value) => text(value, 'weight="semibold"');
const markdown = (value) => `<Markdown>${jsx(value)}</Markdown>`;
const price = (value) => text(value, 'variant="number-lg" tabularNums={true} weight="bold"');
const badge = (value, color = "secondary") => `<Badge color="${color}" pill={true}>${jsx(value)}</Badge>`;
const image = (asset, fit = "cover", radius = "lg") => `<Image src=${jsx(url(asset))} alt=${jsx(asset[1])} aspectRatio={${asset[2]}} fit="${fit}" radius="${radius}" />`;
const figure = (asset, legend = asset[1]) => col(image(asset), caption(legend));
const onAction = (message) => `{() => useAction()(${JSON.stringify({ type: "issue_new_turn", payload: { message } })})}`;
const button = (label, message) => `<Button label=${jsx(label)} variant="soft" onClick=${onAction(message)} />`;
const carousel = (nodes, active = 0) => block("Carousel", `activeIndex={${active}} snap="mandatory" snapAlign="start"`, nodes);
const table = (labels, values) => {
  const columns = labels.map((label, index) => ({ key: `c${index}`, label, align: index === 0 ? "start" : "end" }));
  const rows = values.map((cells) => Object.fromEntries(cells.map((cell, index) => [`c${index}`, cell])));
  return `<Table columns=${jsx(columns)} rows=${jsx(rows)} dividers={true} />`;
};
const timeline = (items) => `<Timeline items=${jsx(items.map(([time, title, description]) => ({ time, title, description })))} />`;
const scene = (mdx, tags, ...expectedText) => ({ mdx, expect: { tags, text: expectedText } });
const family = (label, target, check, build, variantNames = standard) => ({ label, target, check, build, variantNames });

const products = {
  lamp: { name: "Solis 黄铜台灯", en: "Solis Brass Desk Lamp · 2700 K", asset: art.lamp, price: 489, detail: "灯罩压低桌面反光，暖色光适合床头阅读。", tags: ["暖光", "旋钮调光"] },
  coffee: { name: "Linea 紧凑意式咖啡机", en: "Linea Compact Brewer · PID 93°C", asset: art.coffee, price: 1699, detail: "机身只占 24 厘米台面宽度，适合每天做一到两杯。", tags: ["双锅炉", "24 cm 机身"] },
  audio: { name: "Aether 开放式耳机", en: "Aether Reference Monitor · 32 Ω", asset: art.audio, price: 899, detail: "戴着听感自然，旁边的人也会听见一点声音。", tags: ["开放式", "可换耳垫"] },
  chair: { name: "陶土色弧背扶手椅", en: "Arc Lounge Chair · 72 × 74 cm", asset: art.chair, price: 1299, detail: "座面较低，弧形扶手可以托住翻书时的手肘。", tags: ["低座面", "布面坐垫"] },
  camera: { name: "银顶便携相机", en: "Silver Compact · 28 mm f/2.8", asset: art.camera, price: 3299, detail: "28 毫米定焦视角，可以拍进街角两侧的招牌。", tags: ["定焦", "银黑机身"] },
};
const productName = (item, i) => i === 3 ? item.en : item.name;

function envelope(item, i, renderAs) {
  return {
    status: "resolved",
    state: {
      title: productName(item, i),
      image: { src: url(item.asset), alt: item.asset[1] }, renderAs,
      ...(i === 4 ? {} : {
        subtitle: item === products.lamp ? "2700 K 暖光 · 旋钮调光" : "日光工作室选品",
        badge: "现货", tags: item === products.lamp ? [] : i === 1 ? item.tags.slice(0, 1) : item.tags,
        action: { label: item === products.lamp ? "查看尺寸" : "查看详情",
          message: item === products.lamp ? "这盏台灯的底座有多宽？床头柜还需要给书和杯子留位置。" : `请介绍${item.name}的规格和预计送达时间。` },
      }),
      ...(i === 1 ? {} : { commentary: i === 2 ? `${item.detail} 如果准备用它替换手头的旧物，建议先量好收纳空间，确认常用配件能否继续使用，再看退换期限。` : item.detail }),
      price: { amount: item.price, currency: "CNY" },
    },
  };
}

const commerce = [
  family("单品速览", "用实体商品卡回答一件物品值不值得买。", "检查横图主体、标题、到手价和操作的顺序。长文案和省略字段时，观察价格是否被挤压或出现突兀空位。", (i) => {
    const [key, heading, lead] = [
      ["lamp", "睡前读几页，选这盏暖光灯", "灯罩把光留在书页上。下单前，先量一下床头柜还剩多宽。"],
      ["coffee", "一台小咖啡机", ""],
      ["audio", "在家录音时能戴开放式耳机吗", "开放式耳机在独处时很舒服，录音前宜先考虑麦克风与耳机的距离。"],
      ["coffee", "30 cm 台面能放下这台机器吗", "主要做 Americano 和拿铁。"],
      ["lamp", "暖光台灯有货吗", ""],
      ["chair", "给阅读角留一个座位", "重点看椅背和扶手所占的空间。"],
    ][i];
    const item = products[key];
    const entry = envelope(item, i, "top");
    if (i === 0) delete entry.state.commentary;
    return { ...scene(col(title(heading), text(lead), '<ProductCard id="item" />'), ["image", "card", "title"], heading, productName(item, i)),
      tier: "macro", componentResults: { item: entry } };
  }),
  family("两件商品怎么选", "用两张带前置竖图的商品卡比较物品和使用场景。", "观察卡内竖图是否保留主体，价格、按钮与标题能否在窄屏同时辨认。", (i) => {
    const [a, b, lead] = [
      ["chair", "camera", "预算只够买一件：每晚都在家看书，先选椅子。已经习惯出门拍照，再考虑相机。"],
      ["chair", "lamp", "已有座椅，先选灯。"],
      ["lamp", "audio", "台灯会改善桌面光线。开放式耳机适合独处时听，共用房间先考虑漏音和长时间佩戴的感受。"],
      ["camera", "audio", "28 mm 和 32 Ω 各说明不同的事，先按你本周最常做什么选择。"],
      ["coffee", "lamp", ""],
      ["camera", "chair", "手机屏幕也应该看得清机身边缘和椅脚。"],
    ][i];
    return { ...scene(col(title("两件物品，怎么选"), text(lead), '<ProductCard id="first" />', '<ProductCard id="second" />'), ["image", "row", "card"], productName(products[a], i), productName(products[b], i)),
      tier: "macro", componentResults: { first: envelope(products[a], i, "leading"), second: envelope(products[b], i, "leading") } };
  }),
  family("三件商品对比", "用图片网格认出三件商品，再沿同一列复核价格。", "网格换列后，图片、标题和价格仍应归属于同一商品。核对表内价格与卡片一致。", (i) => {
    const items = [
      ["lamp", "coffee", "audio"], ["lamp", "chair", "camera"], ["chair", "coffee", "audio"],
      ["coffee", "audio", "camera"], ["audio", "lamp", "chair"], ["chair", "camera", "lamp"],
    ][i].map((key) => products[key]);
    const amount = (item) => `¥${item.price}`;
    if (i === 0) {
      const [lamp, brewer, audio] = items;
      const choice = (item, reason) => card(
        image(item.asset), title(item.name, 3), caption(reason), text(amount(item), 'variant="number-md" tabularNums={true}'));
      return scene(col(
        title("工作室添一件，先买台灯"),
        text("预算 ¥1,000，夜里看书比听音乐更频繁。选台灯后还能留出 ¥511。"),
        card(image(lamp.asset, "cover", "none"), block("Row",'justify="between" align="baseline"',[
          title(lamp.name,2), text(amount(lamp),'variant="number-md" tabularNums={true}')]),
          caption("暖光可调，适合睡前翻书。")),
        block("Grid",'columns="sm"',[choice(audio,"共用房间会漏音"),choice(brewer,"需要 24 cm 台面")]),
        title("按单件算预算", 2),
        table(["选择","单价","预算差额"],[[ "台灯", "¥489","余 ¥511" ],["耳机","¥899","余 ¥101"],["咖啡机","¥1,699","差 ¥699"]])
      ),["grid","card","image","table"],lamp.name,amount(lamp),"差 ¥699");
    }
    return scene(col(title("工作室三件物品，先买哪件"), grid(...items.map((item, index) => card(
      image(item.asset), title(productName(item, i), 3), i === 1 || (i === 4 && index === 1) ? "" : caption(i === 2 ? `${item.detail} 请预留额外收纳空间。` : item.tags[0]), price(amount(item)),
    ))), title("价格和关键规格", 2), table(["物品", "单价", "规格"], items.map((item, index) => [
      productName(item, i), amount(item), i === 4 && index === 1 ? "待补充" : item.tags[0],
    ]))), ["grid", "card", "image", "table"], productName(items[0], i), amount(items[0]));
  }),
  family("同款选规格", "切换同款灯的规格并同步显示名称与价格。", "切到第二项，核对价格、当前名称和选中态同步。长标签应仍可辨认。", (i) => {
    const names = [
      ["2700 K 暖光", "3500 K 中性光", "两色灯罩套装"], ["暖光", "白光"], ["暖光铜罩与加长电源线版", "宽口白罩与标准电源线版"],
      ["Solis 2700K · 6 W", "Solis 3500K · 8 W"], ["暖光版", "色温待补版"], ["标准版", "两件装", "三件装", "展示样品"],
    ][i];
    const prices = names.map((_, n) => `¥${(489 + n * (i === 3 ? 49.95 : 80)).toFixed(i === 3 ? 2 : 0)}`);
    const mdx = 'export const spec = signal("0");\n\n' + col(title("给床头选一款灯光"), image(art.lamp),
      `<SegmentedControl options=${jsx(names.map((label, n) => ({ label, value: String(n) })))} value={spec.value} onChange={(value) => spec.set(value)} />`,
      block("Row", 'justify="between" align="baseline"',[
        `<Text>{${JSON.stringify(names)}[Number(spec.value)]}</Text>`,
        `<Text variant="number-lg" tabularNums={true}>{${JSON.stringify(prices)}[Number(spec.value)]}</Text>`
      ]),
      i === 0 ? '<Text variant="caption" color="secondary">{["只在睡前翻书，选这一款就够了。","晚间也在桌边写字，可以选中性光。","想换灯罩颜色，套装比单款多 ¥160。"][Number(spec.value)]}</Text>' : caption("同一灯型的不同规格，图片仅示外观。"));
    return { ...scene(mdx, ["image", "segmented-control", "text"], "给床头选一款灯光", prices[0]), interaction: { event: "onChange", args: ["1"], text: [prices[1], names[1]] } };
  }),
  family("折扣和到手价", "把标价、优惠、运费和应付金额放在同一阅读顺序里。", "应付金额最醒目。核对优惠名称和条件，即使看不到颜色也应能区分几种金额。", (i) => {
    const [key, original, discount, shipping, total, rule] = [
      ["coffee", "¥1,699", "−¥200", "¥0", "¥1,499", "付款页领取满 ¥1,500 减 ¥200 的券。"],
      ["lamp", "¥89", "−¥10", "¥0", "¥79", ""],
      ["camera", "¥3,299", "−¥350", "¥28", "¥2,977", "券只用于单台相机，预计实付含配送。不计旧机回收，旧机需单独估价。"],
      ["chair", "¥1,269.99", "−¥149.50", "¥12.80", "¥1,133.29", "券与运费以付款页为准。"],
      ["audio", "¥899", "待确认", "¥0", "¥899", "券额尚未公布，此处列可确认金额。"],
      ["lamp", "¥99", "−¥99", "¥12", "¥12", "商品价正好抵完，配送费照收。"],
    ][i];
    const item = products[key];
    return scene(col(title(`${productName(item, i)}到手多少钱`), image(item.asset), card(
      row(price(total), badge(i === 4 ? "当前金额" : "预计实付", "success")),
      table(["明细", "金额"], [["商品标价", original], ["已计优惠", discount], ["配送", shipping]]), caption(rule),
    )), ["image", "table", "card", "badge"], total, productName(item, i));
  }, ["常规", "无补充条件", "长优惠说明", "精确到分", "券额缺失", "商品全额抵扣"]),
  family("单位价格", "将不同重量的同款咖啡豆换算成每 100 克进行比较。", "纵向逐行核对同一单位、表头和小数。净含量缺失时应能看出该行未参与计算。", (i) => {
    const packs = [
      [[500, 68], [1000, 118], [250, 39]], [[250, 29], [500, 54]], [[200, 35], [250, 41], [340, 52], [500, 79], [1000, 139], [2000, 259]],
      [[227, 35.9], [454, 68.75], [680, 89.68]], [[250, 41], [null, 59], [500, 75]], [[50, 15], [500, 150], [1000, 300]],
    ][i];
    const amounts = packs.map(([grams, amount]) => grams ? amount * 100 / grams : Infinity);
    const best = Math.min(...amounts);
    const names = packs.map(([grams]) => grams ? `${grams} g` : "未标净含量");
    const winner = amounts.filter((amount) => amount === best).length > 1 ? "三种包装的单位价相同。" : `${names[amounts.indexOf(best)]} 装更划算。`;
    return scene(col(title("买哪袋咖啡豆更划算"), bold(winner),
      table(["净含量", "每袋", "每 100 g"], packs.map(([, amount], index) => [names[index], `¥${amount}`, Number.isFinite(amounts[index]) ? `¥${amounts[index].toFixed(2)}` : "无法换算"])),
      caption(i === 4 ? "没有净含量的包装需补齐后再比。" : "按包装净含量换算，价格未含运费。")),
    ["title", "text", "table"], "买哪袋咖啡豆更划算", winner);
  }, numeric),
  family("分档套餐", "按使用需求解释同一设备的基础、常用和进阶档。", "卡片里的名称、价格和配件要能逐项扫描。价格后仍有补充内容时，不应失去明确主次。", (i) => {
    const options = [
      ["单机和两种粉碗", "增加磨豆机和奶缸", "再加电子秤与备件"],
      ["单机", "加磨豆机", "加秤"],
      ["含单份和双份粉碗，已有磨豆机可直接使用", "适合每天做奶咖，磨豆机和奶缸可以独立维护", "600 mL 奶缸加清洁套装，配套清洁片需定期更换"],
      ["单机 + 58 mm 粉碗", "Burr 40 mm + 350 mL 奶缸", "0.1 g 电子秤 + 600 mL 奶缸"],
      ["单机和粉碗", "磨豆机型号待确认", "配件清单待更新"],
      ["单机和粉碗", "磨豆机和奶缸", "磨豆机、奶缸、秤和备用滤杯"],
    ][i];
    const names = ["基础套装", "日用套装", "进阶套装"];
    return scene(col(title("第一套意式设备怎么配"), text("家里还没有磨豆机的话，日用套装更齐整。"),
      grid(...options.map((option, n) => card(n === 1 ? badge("适合日用", "discovery") : "", title(names[n], 3), price(`¥${1599 + 600 * n}${i === 3 ? ".90" : ""}`), text(option))))),
    ["grid", "card", "badge"], "第一套意式设备怎么配", options[1]);
  }, numeric),
  family("预算筛选", "拖动预算上限，实时筛出预算内的工作室用品。", "滑块变化应与结果同步。上限刚好等于价格时保留该商品，零条结果时检查说明和可操作性。", (i) => {
    const keys = [["lamp", "audio", "chair"], ["lamp"], ["lamp", "coffee", "audio", "chair", "camera"], ["lamp", "coffee", "camera"], ["chair", "camera"], ["lamp", "audio"]][i];
    const data = keys.map((key) => ({ name: productName(products[key], i), amount: products[key].price }));
    const initial = [1000, 500, 3000, 1700, 500, 489][i];
    data.sort((a,b)=>a.amount-b.amount);
    const mdx = `export const budget = signal(${initial});
const items = ${JSON.stringify(data)};
const matches = computed(() => items.filter((item) => item.amount <= budget.value));
const next = computed(() => items.find(item => item.amount > budget.value));

` + col(title("按预算挑工作室用品"),
      '<Row align="baseline" justify="between"><Text variant="number-md" tabularNums={true}>预算上限 ¥{budget.value}</Text><Text variant="caption" color="secondary">{matches.value.length} 件可选</Text></Row>',
      '<Slider min={0} max={4000} step={1} value={budget.value} marks={[{value:0,label:"¥0"},{value:2000,label:"¥2,000"},{value:4000,label:"¥4,000"}]} onChange={(value) => budget.set(value)} />',
      '<Divider />',
      '{matches.value.map((item) => <Row key={item.name} align="baseline" justify="between"><Text>{item.name}</Text><Text weight="semibold" tabularNums={true}>¥{item.amount}</Text></Row>)}',
      '{matches.value.length === 0 ? <Text>这个预算内暂无商品。</Text> : null}',
      '<Text variant="caption" color="secondary">{next.value ? "再加 ¥" + (next.value.amount - budget.value) + " 就能选" + next.value.name + "。" : "这几件的单价都在预算内。"}</Text>');
    return { ...scene(mdx, ["slider", "title", "text"], "按预算挑工作室用品", "预算上限"), interaction: { event: "onChange", args: [4000], text: [data.at(-1).name] } };
  }, numeric),
  family("酒店房型", "比较同一间虚构旅舍的床型、人数和价格。", "公共区素材及海岸示意需要清晰标注。核对每一组房费、入住人数都归到相应房型。", (i) => {
    const [first, second, a, b] = [
      ["庭院大床房", "转角双床房", "一张 1.8 米床", "两张 1.2 米床"],
      ["大床房", "双床房", "一张大床", "两张单床"],
      ["靠内院的安静大床房与独立书桌", "转角双床房与窗边小坐席", "最多两人，不可加床", "可另订婴儿床"],
      ["Courtyard King · 26 m²", "Corner Twin · 31 m²", "1 × 180 cm", "2 × 120 cm"],
      ["庭院大床房", "花园双床房", "窗向待确认", "两张 1.2 米床"],
      ["海岸景大床房", "背海双床房", "一张大床", "两张单床"],
    ][i];
    return scene(col(title("岬角旅舍，选哪间房"), figure(i === 5 ? art.sea : art.room, i === 5 ? "旅舍周边海岸示意。" : "旅舍公共休息室示意。"),
      grid(card(title(first, 3), text(a), price("¥479"), caption("每晚 · 2 位成人")),
        card(title(second, 3), text(b), price("¥529"), caption("每晚 · 2 位成人")))), ["image", "grid", "card"], first, second);
  }),
  family("取消条款", "对比两档房价的取消截止时间和扣费条件。", "时间线应与后面的表格互相印证，明确区分免费、扣费、不可退款和未知条款。", (i) => {
    const [deadline, fee, flexible, fixed] = [
      ["入住前一天 18:00", "扣首晚房费", "¥529", "¥469"], ["当天 12:00", "不可退", "¥419", "¥389"],
      ["入住前两日当地时间 18:00", "逾期扣首晚，未入住按全部晚数收费", "¥688", "¥598"],
      ["12 月 31 日 18:00（UTC+8）", "扣 ¥479.50", "¥479.50", "¥429.50"],
      ["入住前一天 18:00", "扣费金额待确认", "¥529", "¥469"], ["入住当天 00:00", "扣首晚房费", "¥529", "¥529"],
    ][i];
    return { ...scene(col(title("哪档房价能免费取消"), timeline([[`${deadline} 前`, "弹性价免费取消", "房费原路退回。"], ["截止之后", "弹性价逾期取消", fee]]),
      table(["费率", "每晚", "退款规则"], [["弹性价", flexible, `${deadline} 前免费`], ["限时价", fixed, "付款后不可退"]])),
    ["card", "table"], "哪档房价能免费取消"), tier: "macro" };
  }, numeric),
  family("住宿总价", "按晚展示不同房价，再给出住宿总价和到店押金。", "汇总金额与可退押金视觉分开。费用未确认时仍能理解合计包含什么。", (i) => {
    const [nightly, cleaning, deposit] = [
      [[479, 529], 48, 200], [[399], 0, 0], [[419, 419, 459, 539, 559], 150, 300],
      [[399.5, 512.35, 479.65], 22.8, 300], [[479, 529], 0, null], [[99, 99], 0, 0],
    ][i];
    const total = `¥${nightly.reduce((sum, amount) => sum + amount, cleaning).toFixed(2)}`;
    const rows = nightly.map((amount, n) => [`第 ${n + 1} 晚`, `¥${amount.toFixed(2)}`]);
    const due = (nightly.reduce((sum,amount) => sum + amount, cleaning) + (deposit ?? 0)).toFixed(2);
    const detail = deposit === null ? "押金金额尚未确认，暂未计入。" : deposit
      ? `其中 ¥${deposit} 是到店时付的可退押金。` : "不用交押金。";
    const room = i === 4 ? art.courtyard : art.lake;
    return scene(col(title(`住 ${nightly.length} 晚，要准备多少钱`),
      card(image(room,"cover","none"), caption(i === 4 ? "庭院客房 · 已确认费用" : "湖景客房 · 合计需备"), price("¥" + due),
        text(detail)),
      table(["住宿费用", "金额"], [...rows, ["清洁费", cleaning ? `¥${cleaning.toFixed(2)}` : "无"], ["住宿合计", total]])),
    ["card", "table", "text"], total);
  }, numeric),
  family("餐厅短名单", "在虚构的散步行程后提供可直接选择的小店短名单。", "店名、人均和推荐理由位于同一触摸区域。触碰列表项时，发出的追问带上对应店名。", (i) => {
    const shops = [
      [["竹里小面", "想吃热的，选笋片香菇汤面。", "36"], ["岬角咖啡室", "喝杯奶咖，再沿海岸走。", "48"], ["拱廊面包房", "外带方便。", "38"]],
      [["咖啡室", "早开门。", "38"], ["面包房", "可外带。", "22"]],
      [["岬角咖啡室", "周末上午座位紧张，楼下有面海长凳可以等位。", "66"], ["窗边长桌晚餐", "晚餐每天两轮，四人以上要确认同桌座位。", "168"], ["拱廊面包房", "想边走边吃就选这家，咸面包傍晚容易售完。", "48"]],
      [["岬角咖啡室 · Linea Bar", "08:30–16:00 · Flat White", "45.50"], ["拱廊面包房 · Arch Bakery", "11:00–18:00 · Rye", "39.80"]],
      [["岬角咖啡室", "双人小桌为主。", "48"], ["窗边小馆", "人均待确认。", ""], ["拱廊面包房", "只提供外带。", "38"]],
      [["岬角步道口咖啡摊", "外带意式咖啡。", "36"], ["岬角咖啡室", "可以坐一会儿。", "48"], ["拱墙下的面包房", "买完可以转入步道。", "38"]],
    ][i];
    return scene(col(title("散步结束，去哪家坐一会儿"), i === 0 ? image(art.noodles) : figure(i === 5 ? art.sea : art.coffee, i === 5 ? "从步道口继续往里走，会遇到几家小店。" : "咖啡器具陈列示意。"),
      ...shops.map(([name, why, amount]) => `<Pressable ariaLabel=${jsx(`了解${name}`)} onClick=${onAction(`想看${name}的营业时间和推荐餐品。`)}>${card(title(name, 3), text(why), amount ? caption(`人均 ¥${amount}`) : "")}</Pressable>`)),
    ["image", "pressable", "title"], shops[0][0], shops[0][1]);
  }),
  family("票种权益", "在一份权益表内比较普通、导览与夜场票。", "每列能连续读到价格、含展览和额外权益，长权益描述不应造成表头错位。", (i) => {
    const [guide, terrace, main] = [
      ["30 分钟中文导览", "可登灯塔露台", "¥39"], ["含导览", "含露台", "¥29"],
      ["志愿者带看常设展约 45 分钟，临展需另约", "闭馆前一小时开放，遇雨关闭", "¥49"],
      ["30 min · zh-CN", "18:30 后入场 · 2F", "¥39.90"], ["语言待定", "开放情况待定", "¥39"], ["今日导览已满", "登台另付 ¥20", "¥0"],
    ][i];
    return scene(col(title("灯塔工作室，选哪种票"), figure(art.sea, "夜场从岬角步道入口检票。"),
      table(["权益", "普通票", "导览票", "夜场票"], [["每位", main, "¥89", "¥109"], ["常设展", "含", "含", "含"], ["导览", "不含", guide, "不含"], ["登露台", "不含", "不含", terrace]])),
    ["table", "image", "title"], "灯塔工作室，选哪种票");
  }, numeric),
  family("商品图集", "横向滑动浏览同一组商品的图和用途。", "滑过至少一项，核对停靠时图片和标题仍归在一起。观察横竖素材切换是否影响阅读位置。", (i) => {
    const items = [
      ["lamp", "coffee", "audio"], ["camera", "chair"], ["chair", "audio", "coffee", "camera"],
      ["audio", "camera", "lamp"], ["lamp", "chair", "coffee"], ["chair", "camera", "coffee"],
    ][i].map((key) => products[key]);
    return scene(col(title("工作室选品图集"), carousel(items.map((item, n) => card(
      i === 4 && n === 1 ? caption("图片待更新") : image(item.asset), title(productName(item, i), 3), i === 1 ? "" : text(i === 2 ? `${item.detail} 选购时，也要留出后续清洁和养护的空间。` : item.detail),
    )), i === 5 ? 1 : 0)), ["carousel", "image", "card"], "工作室选品图集", productName(items[0], i));
  }),
  family("选择后重算", "按购买数量重算含运费合计并显示运费变化。", "切换到两件再切回一件，检查金额、运费说明和选中项同步。", (i) => {
    const [unit, postage, minimum, counts] = [
      [489, 18, 2, [1, 2, 3]], [89, 8, 2, [1, 2]], [389, 20, 4, [1, 2, 3, 4, 5]], [159.95, 8.25, 2, [1, 2, 3]],
      [499, 0, 2, [1, 2]], [99, 12, 2, [1, 2, 10]],
    ][i];
    const totals = Object.fromEntries(counts.map((count) => [count, `¥${(count * unit + (count < minimum ? postage : 0)).toFixed(2)}`]));
    const postageNotes = Object.fromEntries(counts.map((count) => [count, i === 4 ? "配送费待确认" : count < minimum ? `配送 ¥${postage.toFixed(2)}` : "免配送费"]));
    const mdx = 'export const quantity = signal("1");\n\n' + col(title("订几盏 Solis 台灯"), `<RadioGroup direction="row" options=${jsx(counts.map((count) => ({ label: `${count} 件`, value: String(count) })))} value={quantity.value} onChange={(value) => quantity.set(value)} />`,
      card(caption("预计合计"), `<Text variant="number-lg" tabularNums={true}>{${JSON.stringify(totals)}[quantity.value]}</Text>`,
        `<Text>{${JSON.stringify(postageNotes)}[quantity.value]}</Text>`));
    return { ...scene(mdx, ["radio-group", "card", "title"], "订几盏 Solis 台灯", totals[1]), interaction: { event: "onChange", args: ["2"], text: [totals[2], postageNotes[2]] } };
  }, numeric),
];

const passages = [
  { title: "天还没黑，灯塔已经亮了", intro: "先沿着右下角的小路走一遍。它在草坡上拐了两个弯，刚好把视线送到那一点灯光。", legend: "岬角的暮色，左边的天光还留在水面上。", asset: art.cape },
  { title: "一束午后的光", intro: "光沿墙移到花器上。", legend: "窗光与花器。", asset: art.room },
  { title: "把下午留在这一把椅子上", intro: "走进工作室，拱墙把上午的光切成一条窄窄的带子。下午三点，光从靠背移到扶手，又慢慢滑向地面。椅子的位置几乎没有变化，房间的重心却跟着那道光换了三次。等窗外的车声散去，再坐回原处，才发现最初只当作布景的椅子，已经成了房间里最适合停留的地方。", legend: "拱墙前的陶土色扶手椅。墙面、扶手和地板的暖色深浅不同，光线落下来时轮廓仍然分明。", asset: art.chair },
  { title: "带一台 28 mm 相机出门", intro: "28 mm 的视角能收进拐角两侧。把快门设在 1/250 s，维持行走速度，不必在每扇窗前停下。", legend: "28 mm · f/2.8。银色顶盖和镜片带一点冷色。", asset: art.camera },
  { title: "灯打开以后", intro: "圆罩把光往下压了一点，一张素纸就能看出桌面亮暗的边界。", legend: "", asset: art.lamp },
  { title: "先看到海，再看到灯塔", intro: "横向长画幅留得住海上的余光，也留得住右侧小小的灯塔。", legend: "720 ∶ 340 的全景画幅，两侧都延伸着海岸。", asset: art.sea },
];
const pairings = [
  [art.daylight, art.lamp, "同一张桌子，两种光", "上午，杯子的影子斜向右边。", "入夜，书脊旁的纸页最亮。"],
  [art.lamp, art.coffee, "两样桌上物件", "黄铜灯罩。", "白瓷杯。"],
  [art.chair, art.room, "同一间工作室里的两道弧线", "靠背和扶手的弧线集中在画面中间，弧顶后方还能看见墙面的几何边界。", "花器收口较窄，沿着画面右侧的阴影能分辨绿釉和木桌的交界。"],
  [art.camera, art.audio, "银与黑，在两种表面上", "28 mm 相机使用银色顶盖，镜圈保留了第二道亮边。", "32 Ω 耳机用到银灰耳罩和深蓝背景。"],
  [art.coffee, art.lamp, "咖啡机和台灯的边缘", "咖啡机和杯沿都留住了一圈亮线。", ""],
  [art.sea, art.camera, "一个地平线，一圈镜片", "岬角远远落在横幅的右端。", "竖幅里，相机的镜头落在中心偏下。"],
];

const editorial = [
  family("封面导读", "让读者从标题和封面进入一篇短图文。", "检查标题、导语与封面图注的阅读顺序。竖图、横图和缺图注时，观察是否仍能轻松进入正文。", (i) => {
    const p = passages[i];
    return scene(col(title(p.title), text(p.intro), figure(p.asset, p.legend)), ["title", "image", "text"], p.title, p.intro);
  }),
  family("连续图注", "连续阅读两到四张图，每段图注紧跟对应素材。", "沿图向下阅读，检查图注和下一张图的间距。没有图注时，下一图的描述不能被理解成上一张。", (i) => {
    const [a, b, heading, ca, cb] = pairings[i];
    return scene(col(title(heading), figure(a, ca), figure(b, cb),
      ...(i === 2 ? [figure(art.lamp, "夜读时光集中在一小块桌面。"), figure(art.coffee, "清早的木台收住了杯子的影子。")] : [])),
    ["image", "text", "title"], heading, ca);
  }),
  family("双图对照", "并排查看两张图，再比较它们各自的视觉观察。", "在不同宽度核对两张图的归属、图注和顺序。图注长度不一时观察可比性。", (i) => {
    const [a, b, heading, ca, cb] = pairings[i];
    return scene(col(title(heading), text(i === 1 ? "" : i === 0 ? "先找杯子投下的影子，再看书页。" : "对照两幅图里的亮面。"), grid(figure(a, ca), figure(b, cb))),
      ["grid", "image", "title"], heading, ca);
  }),
  family("图中细节", "用一张原图与按位置编排的说明定位视觉细节。", "低宽屏看图注中的方向词时，应该还能在画面里定位。依次读详细条目时，正文可顺畅返回图的上下文。", (i) => {
    const details = [
      [art.camera, "相机表面的三处细节", ["银色顶盖压住黑色机身", "取景窗右侧有一颗小红点", "镜头内圈左上有一抹绿色反光"]],
      [art.lamp, "看灯罩", ["圆罩边沿", "底座"]],
      [art.room, "日光进来以后，墙面经过三次变化", ["斜切亮区横跨画框右侧，最亮的上缘贴近画面顶端", "从蓝色圆块往下看，橙色矩形与木桌的颜色渐渐靠近", "右端的绿釉花器还有一圈窄窄的瓶口"]],
      [art.audio, "Aether 耳机的两种灰", ["外环冷灰色", "耳垫内沿是低亮度深灰", "中心附近留有蓝色反光"]],
      [art.chair, "沙发椅的弧面", ["靠背上缘形成较缓的弧线", "右扶手与座面接在同一高度"]],
      [art.sea, "灯塔在画面的哪一侧", ["右侧约四分之三处能看见灯塔", "左侧水面留着浅金色横纹"]],
    ][i];
    const [asset, heading, notes] = details;
    return scene(col(title(heading), image(asset, "contain"), ...notes.map((note, n) => row(badge(`细节 ${n + 1}`), text(note)))),
      ["image", "row", "badge"], heading, notes[0]);
  }),
  family("全景与局部", "先看完整场景，再从同一张图里裁出一个局部。", "比较两张图的画幅，核对居中裁切后图注描述的物件是否仍完整可辨。", (i) => {
    const [asset, ratio, heading, ca, cb, detail] = [
      [art.lake, 1.1, "一扇窗，两种取景", "窗框与桌沿围住湖面，远处有一叶小舟。", "两边的墙收走以后，看看柳枝与船之间还剩下多少空白。", "只看窗前这一小块"],
      [art.lamp, 1, "灯罩周围", "打开后的台灯。", "圆罩和灯柱。", "灯的中心"],
      [art.chair, 1.33, "拱墙前的椅子，近看扶手", "整幅同时留下了拱墙顶沿和木地板，可先用它们判断扶手高度。", "横幅留下靠背、扶手和座垫。坐垫前侧还有一段比扶手更亮的反光。", "留住扶手与座垫"],
      [art.camera, 1.5, "从 2:3 竖幅到 3:2 的镜头局部", "原图保留暗色背景和银色顶盖。", "收紧上方和下方空间后，注意 f/2.8 镜片附近的绿光。", "镜圈与顶盖"],
      [art.audio, 1, "耳罩上的银灰边缘", "整副耳机和四周的深蓝背景。", "", "取画面对称位置"],
      [art.sea, 0.9, "远处是海岸，近处是海面余光", "宽幅里能同时看见左侧日落和右侧灯塔。", "竖裁取中间，保留部分日落和海浪。", "海面中段"],
    ][i];
    const crop = [asset[0], `${detail}的裁切图`, ratio];
    return scene(col(title(heading), figure(asset, ca), title(detail, 2), figure(crop, cb)),
      ["image", "title", "col"], heading, ca);
  }),
  family("步骤教程", "边看图边完成一段有明确顺序的操作。", "滑动长页时步骤标题、动词和注意事项应始终定位清楚。每个步骤的图片应紧跟对应动作。", (i) => {
    const [heading, asset, steps] = [
      ["给床头灯找到一个舒服的位置", art.lamp, [["把灯挪到书的侧后方", "打开灯，把光照在书上。桌面能看到灯光的边界，抬眼时不应直视到光源。"], ["调低亮度再试读", "翻到带插图的一页，把光调到可以轻松辨字的程度。"], ["换回平时的坐姿", "让阴影落到书页边外，再固定电源线的位置。"]]],
      ["冲一杯短咖啡", art.coffee, [["热杯", "先预热。"], ["接咖啡", "把白瓷杯放在出口下。"]]],
      ["给旧书角重新布置座位", art.chair, [["确认椅脚周围的通道", "把椅子先挪到离墙稍远的位置，试着从左侧和右侧起身。必要时清走容易绊倒的电线。"], ["留出翻书时放手肘的位置", "把常看的书摆在一旁，试试放下手臂以后能不能轻松够到它。"], ["傍晚回来再坐一次", "窗光会在不知不觉间移走，补一盏暖灯，再确认扶手和帘边不会挡光。"]]],
      ["用 28 mm 拍第一张街角照片", art.camera, [["设成 1/250 s", "阴天可以适当提高 ISO。"], ["先看 3:2 画幅边缘", "拍之前找两条能引导视线的街线。"]]],
      ["把花器放进窗光里", art.room, [["让正面避开逆光", "先把花器放在木桌右端。"], ["给枝叶留一点空间", "看画框与枝叶之间有无足够留白。"]]],
      ["在岬角拍一张全景", art.sea, [["先找地平线", "让画面的两侧都保留足够的海面。"], ["留住右侧灯塔", "按下快门前再看最右侧有没有被取景范围切走。"]]],
    ][i];
    return scene(col(title(heading), ...steps.map(([label, detail], n) => col(
      title(`${n + 1}. ${label}`, 2), n === 0 ? image(asset) : "", text(detail),
    ))), ["image", "title", "text"], heading, steps[0][0]);
  }),
  family("横竖混排", "在一个叙事序列里穿插竖幅、方幅、横幅及全景。", "每张图片的主体都应完整。不同长宽比要能自然进入滚动流，配对分组仍可辨。", (i) => {
    const sets = [
      [art.sea, art.camera, art.room], [art.chair, art.lamp], [art.chair, art.coffee, art.camera, art.room],
      [art.camera, art.audio, art.sea], [art.room, art.chair, art.lamp], [art.sea, art.chair, art.camera],
    ][i];
    const legend = ["从外面经过海岸，再在工作室停下。", "一竖一横，两张图。", "从拱墙到操作台，画幅切换时保留物品轮廓。", "看 2:3、16:9 和 720:340 的取景范围。", "", "海面画幅最宽，两件室内物品用竖幅。"][i];
    return scene(col(title("从海岸到工作室"), text(legend), figure(sets[0]),
      grid(...sets.slice(1).map((asset, n) => figure(asset, i === 4 && n === 0 ? "" : asset[1])))),
    ["image", "grid", "col"], "从海岸到工作室", sets[0][1]);
  }),
  family("图文清单", "做成可逐项核对的图文准备清单。", "核对每张图对下一组清单的提示作用。点击状态变化后，项目名称和相邻条目仍要可读。", (i) => {
    const p = passages[i];
    const checks = [
      ["查好日落时刻", "带一层防风衣物", "准备好离开海边后的返程路线"],
      ["腾空桌沿", "擦干桌面"],
      ["量一下扶手最宽处", "确认从门口到拱墙前没有挡路的边几", "在白天和傍晚分别检查阅读时的光线", "为插座和电源线预留位置"],
      ["准备 28 mm 镜头", "放入备用 SD 卡", "将相机时钟设为 UTC+8"],
      ["留出灯脚位置", "确认旋钮可以触到"],
      ["确认水平构图两侧都有空间", "不要让灯塔贴到画面边缘", "留下人物走出画面的余量"],
    ][i];
    return scene(col(title("动手之前先核对"), figure(p.asset, p.legend), card(
      ...checks.map((label) => `<Checkbox label=${jsx(label)} defaultChecked={false} />`),
    )), ["image", "checkbox", "card"], "动手之前先核对", checks[0]);
  }),
  family("地图和照片", "用路线与实景示意帮助读者理解行进顺序。", "确认地图标记和下方文字同名。加载地图后检查首尾定位，再看图示能否帮读者认方向。", (i) => {
    const sets = [
      [["步道入口", "海边弯道", "灯塔观景台"], "路线与位置为演示。走到海边弯道后，留意右前方的灯塔。"],
      [["入口", "灯塔"], "从入口向右。"],
      [["北侧停车点与公共步道入口", "转弯前的临海休息平台", "灯塔背风面的最后一个观景点", "同一路线返回"], "海边平台上有停留空间。继续往前时，留心背风段和回程的标记位置。"],
      [["步道入口 P1", "灯塔台阶 B2", "观景台 18:30"], "图例时刻按 UTC+8 记录。"],
      [["入口", "观景平台"], ""],
      [["岬角步道入口", "灯塔全景点"], "点开大图确认全景两侧的海岸线。"],
    ][i];
    const [places, intro] = sets;
    // Map route tuples are [latitude, longitude]. Draw a schematic line without a directions request.
    const points = [[30.257, 120.167], [30.259, 120.170], [30.260, 120.172], [30.262, 120.171]].slice(0, places.length);
    const markers = places.map((title, n) => ({ title, id: `p${n}`, lat: points[n][0], lng: points[n][1] }));
    const map = `<Map markers=${jsx(markers)} routes=${jsx([{ points, mode: "line" }])} crs="wgs84" />`;
    return scene(col(title("从步道入口走到灯塔"), map, text(intro), figure(art.sea, "图为灯塔和海岸轮廓示意。"),
      ...places.map((place) => bold(place))), ["map", "image", "text"], "从步道入口走到灯塔", places.at(-1));
  }),
  family("时间线与实景", "沿时间线读一段行程，再将时间点和现场画面对照。", "滚动时检查时间、事件与插图的对应关系。较长的经过不应掩盖时间轴上的主节点。", (i) => {
    const [first, second, third] = [
      ["15:30 到工作室", "17:10 提前到岬角", "18:00 守到日落"], ["到店", "出门", "到海边"],
      ["工作室开放后的第一场参观", "缓慢走到海岸步道最外折角", "等天空由浅转深再返回"],
      ["15:30 · Studio", "17:10 · Coast", "18:00 · Lighthouse"], ["先在工作室", "走到海边", "返回时刻待定"],
      ["15:30 等室内光", "17:10 看海面全景", "18:00 记下最后一缕光"],
    ][i];
    return { ...scene(col(title("半天从工作室走到海边"), timeline([
      ["下午", first, i === 1 ? "" : "日光落到桌面。"], ["傍晚", second, "从入口向海岸转弯。"], ["入夜", third, "从灯塔向来路回望。"],
    ]), grid(figure(art.room, first), figure(art.sea, third))), ["card", "image", "grid"], first, third), tier: "macro" };
  }),
  family("图片与表格", "用一张场景图引出便于查询的拍摄条件表。", "在长图下滚动到表格，核对表头和参数能同行读到。未知值需显示为待确认。", (i) => {
    const p = passages[i];
    const rows = [
      [["海岸远景", "28 mm", "1/250 s"], ["灯塔剪影", "50 mm", "1/500 s"], ["海面反光", "35 mm", "1/125 s"]],
      [["静物", "28 mm", "1/60 s"]],
      [["扶手椅全身与拱墙", "28 mm", "1/125 s"], ["扶手椅表面的纹理", "50 mm", "1/200 s"], ["木地板靠墙的两道倒影", "35 mm", "1/160 s"], ["椅背阴影", "85 mm", "1/250 s"]],
      [["Street corner · 3:2", "28 mm", "1/250 s"], ["Low light", "35 mm", "1/60 s"]],
      [["台灯黑色背景", "待确认", "1/125 s"], ["桌面局部", "50 mm", "待确认"]],
      [["最宽海岸段", "18 mm", "1/500 s"], ["窄裁切灯塔", "85 mm", "1/800 s"]],
    ][i];
    return scene(col(title("拍摄手记和参数表"), figure(p.asset, p.legend), table(["场景", "焦距", "快门"], rows)),
      ["image", "table", "title"], "拍摄手记和参数表");
  }),
  family("出处和引用", "给正文引语清晰视觉层级，并在其后注明虚构来源。", "引语不能被理解为普通正文。在长引用、双语引语和出处缺失时检查视觉归属。", (i) => {
    const p = passages[i];
    const quote = [
      "到海边以后，把脚步放慢一些。天还亮着的时候，灯塔只是岸边一个小黑点。",
      "坐一会儿。","我把椅子放回拱墙下面。离开时想关灯，手碰到旋钮，却发现屋里剩下的并不是灯光，而是最后一束从窗边绕进来的日光。后来每天走到那里，就先坐五分钟，再决定要不要开灯。",
      "Try looking at the edges first. 看街角时，先看两侧的门窗，再找画面中间。",
      "台灯打开以后，桌面的颜色比墙面更早变暖。","全景不会告诉你从哪边看起，灯塔把视线慢慢收向右边。",
    ][i];
    const cite = ["《岬角采风手记》试写本 · 海边一页", "《午后短笺》", "《工作室搬迁记录》试写本，第 4 页", "《街角相机小册》双语手稿 · Field Notes", "出处待整理", "《岬角摄影笔记》练习稿"][i];
    return scene(col(title(p.title), figure(p.asset, p.legend), markdown(`> ${quote}`), caption(cite), text(p.intro)),
      ["image", "markdown", "text"], p.title, cite);
  }),
  family("章节长文", "用分章标题、段落、照片与图注组织一篇完整长文。", "检查两章之间和图注周边的留白，让读者可以在长页中定位章节并连续阅读。", (i) => {
    const p = passages[i];
    const chapters = [
      ["走到第二个弯", "从这里已经能看见塔顶。灯亮了一次，我才想起来，刚才一直在等太阳落下。\n\n海浪声隔几秒才到脚下。沿着那条白线往回看，来时的路只剩一个窄窄的弯。", "回到窗前", "茶已经凉了。出门前摊开的那本书还在原处，书脊旁边留着一道细长的影子。开灯时，手指碰到了上一页折起的角。"],
      ["窗边", "光落进来。", "日落", "灯塔亮了。"],
      ["光穿过房间的那一刻", `${p.intro}\n\n我在门口停了一会儿。拱墙里只有一张椅子，脚边看得见前一天清扫过的痕迹。皮鞣色靠背和窗外的灰绿叠在一起，直到同行的人推开窗，才知道空气其实很凉。`, "从窗边到海边的一小段路", "绕出院子时，听见海浪撞到台阶底下。岸线总在视野边缘向前延伸，稍一转弯又看不见了。那天只拍了两张照片，一张对着窗，另一张对着最后亮起来的灯塔。"],
      ["走出 28 mm 的门框", p.intro, "等到 18:30", "测光表回到 0 EV 后，少给三分之一档曝光，保住海面上最后几片高光。"],
      ["写在台灯打开之前", p.intro, "灯罩的影", "几条窄窄的弧线落到桌角。我把书向窗边挪了一小段。"],
      ["一条面向西边的岸线", p.intro, "站到构图之外", "镜头两侧都交给海面，人物走到边缘以前，左边波纹已经散开。"],
    ][i];
    const [a, first, b, second] = chapters;
    return scene(col(title(i === 0 ? "在光线消失之前" : p.title), text(i === 0 ? "傍晚出门前，我在书上折了一个角。" : p.intro), figure(p.asset, p.legend),
      title(a, 2), markdown(first), title(b, 2), markdown(second), ...(i === 0 ? [figure(art.lamp, "灯下的这一页，天黑前才读了一半。")] : [])),
    ["image", "title", "markdown"], a, b);
  }),
  family("展开读更多", "在不离开当前阅读位置的情况下显示补充说明。", "展开、收起后，检查按钮文案、正文位置以及较长补充段落的阅读体验。", (i) => {
    const p = passages[i];
    const hidden = [
      "走向灯塔前会经过一段背风弯道。如果想多看一会儿余光，在弯道靠海一侧停留即可。",
      "光移到桌面上。", "拱墙里的座面每到下午就有一块光，人在上面坐着时会看见光慢慢挪开。等太阳完全沉下去，椅脚旁露出一段比别处更深的灰。",
      "1/250 s 快门可以减少边走边拍时出现的晃动，继续看 ISO 与光圈的选择。", "台灯的生产批次暂时没有记录。", "全景的灯塔在画面偏右，海岸线长。先看海平面，再找日落的余光。",
    ][i];
    const mdx = 'export const expanded = signal(false);\n\n' + col(title(p.title), figure(p.asset, p.legend), text(p.intro),
      '<Button variant="soft" onClick={() => expanded.set(!expanded.value)}><Icon name={expanded.value ? "chevron-up" : "chevron-down"} />{expanded.value ? "收起补充说明" : "展开补充说明"}</Button>',
      `{expanded.value ? <Markdown>${jsx(hidden)}</Markdown> : null}`);
    return { ...scene(mdx, ["image", "button", "text"], p.title, "展开补充说明"), interaction: { event: "onClick", args: [], text: [hidden] } };
  }),
  family("预览后继续阅读", "用图片卡片预览下一篇，读者主动选择继续阅读。", "检查文章标题、导语和操作指向同一篇内容。激活后应发送明确的继续阅读请求。", (i) => {
    const p = passages[i];
    const buttonLabel = ["继续读海岸手记", "继续读", "继续读工作室的下午", "继续读街角拍摄手记", "继续阅读", "继续读全景拍摄笔记"][i];
    const message = `请接着展示《${p.title}》的完整正文。`;
    const next = i === 5 ? `<Pressable ariaLabel=${jsx(buttonLabel)} onClick=${onAction(message)}>${card(image(p.asset), title(p.title, 2), text(p.intro), bold(buttonLabel))}</Pressable>` :
      card(image(p.asset), title(p.title, 2), i === 4 ? "" : text(p.intro), button(buttonLabel, message));
    return scene(col(title("下一篇"), next), ["card", "image", i === 5 ? "pressable" : "button"], p.title, buttonLabel);
  }),
];

function familyCases(group, prefix, families) {
  return families.flatMap(({ label, target, check, build, variantNames }, familyIndex) => {
    const family = `${prefix}${String(familyIndex + 1).padStart(2, "0")}`;
    return variantNames.map((variant, index) => ({
      id: `${family}-${String(index + 1).padStart(2, "0")}`,
      suite: "04", group, title: `${label} · ${variant}`, target, check, tier: "public", family, variant,
      ...build(index),
    }));
  });
}

export const cases = [
  ...familyCases("commerce", "C", commerce),
  ...familyCases("editorial", "E", editorial),
];

// Paired diagnostics are excluded from the 180-case denominator. Preserve the
// exact same entities, wording and assets while varying a single layout decision.
export function controls() {
  const [a,b,heading,ca,cb] = pairings[0];
  const equalHeight = asset => [asset[0],asset[1],4/3];
  return [
    ["C03", "商品名预留两行", c => c.mdx.replaceAll(
      /<Title level=\{3\}>(.*?)<\/Title>/g,
      '<Text weight="semibold" minLines={2}>$1</Text>')],
    ["C07", "推荐标签移到说明区", c => {
      const label = badge("适合日用", "discovery");
      return c.mdx.replace(label, "").replace("<Grid", label + "\n<Grid");
    }],
    ["E02", "两组图片之间加分隔线", () =>
      col(title(heading),figure(a,ca),"<Divider />",figure(b,cb))],
    ["E03", "两张图使用相同画幅", () =>
      col(title(heading),text("先找杯子投下的影子，再看书页。"),
        grid(figure(equalHeight(a),ca),figure(equalHeight(b),cb)))],
  ].flatMap(([id,variant,change]) => {
    const base = cases.find(c => c.id === id + "-01");
    const mdx = change(base);
    if (mdx === base.mdx) throw new Error("Control no longer changes " + id);
    return [base,{...base,id:id+"-90",variant,title:base.title.replace("常规",variant),mdx,controlFor:base.id}];
  });
}
