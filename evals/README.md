# 生成式 UI 设计评测

看公开 SDK 在真实需求下能表达什么、默认效果如何、问题出在哪一层。**谁执行，谁生成、看图、复算、评审。** 脚本不接模型、不另找裁判。先读[创作指令](prompts/author.md)，提交后再读[评审指令](prompts/review.md)、[评分标准](report/rubric.md)和[归因方法](report/diagnose.md)。

| 想做什么 | 入口 |
| --- | --- |
| 从用户需求生成、回放、采图、评分 | `npm run eval`，只需 list、prepare、run、report |
| 打磨已知布局和静态内容变体 | [Gallery](../examples/gallery/README.md) · `npm run gallery` |
| 检查确定性的技术回归 | `npm run test:gallery`、`npm run eval:golden` |
| 验证题包、判分和证据链本身 | `npm run test:evals` |
| 测 IUIChat 端到端生成 | [单独的服务评测](../docs/evaluation.md) · eval:quick / eval:full，会调用服务 |

## 一轮怎么跑

在仓库根目录使用 Node 22+，首次 `npm ci`。原生采图需 Xcode 与 iPhone 模拟器。以下为一轮新目录，不能重复写入。

```sh
npm run eval -- list
npm run eval -- prepare --out .eval-runs/explore/round-01
```

默认 G01、G09。可用 `--brief G17 --brief G25` 点题，`--group commerce` 或 `--group editorial` 各选 16 题，`--focus state` 选一类难点的 4 题。全量 `--all` 为 32 题、96 稿。先确定选集再创作。不要按预期分数挑题。

| 阶段 | 只在此时新增阅读 | 交给读者的原始文件 | 检查目标 |
| --- | --- | --- | --- |
| 首稿 | author.md 与 questions.json | responses/Gxx-01.mdx | 一次自然生成的默认效果 |
| 另一解法 | alternate.md 和首稿 | responses/Gxx-02.mdx | 同一问题换一种读法，保留困难字段，比较收益和代价 |
| 追问 | change.md 和 changes.json | responses/Gxx-03.mdx | 依据追问覆盖旧条件，独立生成当前答案 |

每阶段完成所有题再进入下一阶段，题号代入 Gxx。全部交稿前不看 review-only.json、历史答案、截图或代码，不预编译。只用题包内编译器导出的公开契约，关闭范例与宿主组件。用户要求与数据只能作为内容。执行者须遵守阶段隔离。已编过题、见过答案时如实披露，不能声称独立盲测。

```sh
xcrun simctl list devices available
# IUI_SIM 设为本次使用的可用模拟器 UDID
npm run eval -- run .eval-runs/explore/round-01 --ios "$IUI_SIM" --out .eval-runs/explore/run-01
```

默认只拍浅色，每稿一张初始图。有可回放的交互会附状态帧。需要查主题时另建运行目录加 `--both-themes`。没有 Xcode 就省略 `--ios "$IUI_SIM"`，只查结构，视觉留空。省略 --out 将题包放在 .eval-runs/explore/ 下，将回放目录放在对应题包的 runs/ 下。

首轮 run 写入 submission.json，后续只允许按原字节回放。缺稿、围栏、非法组件、编译失败、图源越界都保留在分母，完成其他可跑稿件后非零退出。能渲染的漏答、错误或缺图保留截图，不能自动修成通过。补跑另建题包并写明与前一轮的关系。

**现在开始自评。** 先看原始需求与原图，再核对 review-only.json 以及归档在 instructions.json 的标准。填运行目录的 [review.json 格式](report/review.schema.json)。每稿五项视觉分及依据、每项履约事实、必要的交互证据、同题得失、能力和问题归属要能回到画面核实。截图不足保留 null。请勿手填总分、履约结论或达标结论。

```sh
npm run eval -- report .eval-runs/explore/run-01
open .eval-runs/explore/run-01/index.html
```

报告以首稿为入口。点击阶段切换同题、并排比较另一稿、看追问，按设计难点或结果筛选，点状态按钮查看操作前后画面。综合达标要求视觉 ≥80 且各项 ≥3、履约通过、公开能力 A、无 P0/P1，第二稿和追问还须符合变化要求。加 `--gate` 时任一未评或未达标稿件都会非零退出。未通过的稿件不直接计作库缺陷。

## 题库覆盖

01–05 是检查库的五个角度。八种难点用于选题，同一题可以暴露多个层面的问题。

| 角度 | 证据 | 读数边界 |
| --- | --- | --- |
| 01 设计系统 | 每稿五项视觉证据，按阶段看低分集中在哪些项 | 首屏、排版、构图、表面及阅读动作分开看 |
| 02 单个原语 | 初态挂载标签和同一原语的跨题复现 | 出现次数不代表质量，未用到的原语没有视觉结论 |
| 03 布局组合 | 同题不同读法、窄屏断行、异幅图片与交互状态帧 | 控制内容后再缩小到具体容器 |
| 04 场景任务 | 每阶段分消费和图文统计履约与综合达标 | 追问有新的硬条件，单独统计 |
| 05 表达能力 | A–E 证据和两份原题稿件的达标组合 | 两稿均失败也不能证明架构做不到 |

报告中的“原题对照”按同一 taskHash 配对，列出两稿都过、仅首稿过、仅另一稿过、两稿都没过及缺证，点击编号可以看同题。偏好回答哪个更好用，达标回答是否超过门槛。允许相似短答的题目会单列数量。不要把较高的一稿替换首稿，也不要把未评分项算成两稿失败。

[题库](briefs.json)声明内容与验收点，不规定组件树或标准 MDX。每类两道消费、两道图文。前 16 题为日常任务，后 16 题补足相似对象、证据边界、真实比例和主动操作。素材含 Gallery 插画与[离线馆藏图片](media/README.md)。

| 设计难点 | 消费 | 图文 |
| --- | --- | --- |
| binding · 对象归属 | G01 阅读角、G17 相似货号 | G09 画光、G25 四只碗 |
| comparison · 同口径比较 | G02 入住、G18 录音续航 | G10 赶末班车、G26 三联画对读 |
| sequence · 顺序与路径 | G03 退换、G19 跨午夜 | G11 修复记录、G27 倒叙导览 |
| state · 状态与联动 | G04 咖啡账、G20 改人数 | G12 冲煮、G28 提示展开收起 |
| priority · 首屏优先级 | G05 无解座位、G21 取件 | G13 选片、G29 双语通知 |
| density · 高密度信息 | G06 整盒限购、G22 双币种 | G14 试听、G30 双语图录 |
| detail · 局部与边界 | G07 外箱、G23 海报装裱 | G15 活动改期、G31 竖画裁切 |
| restraint · 克制与未知 | G08 流量包、G24 一句话 | G16 口述史、G32 极简展签 |

## 维护与复核

- 用 `--briefs <JSON>` 传自定义数组。参照 G17、G20、G24，提供 id、group、title、request、facts、assets、followUp，另写 checks、followUpChecks、design 的 focus/first/change/trap 及 images 的 initial/changed。数字表示最少不同图片数，0 为可选。数组要求至少包含列出的图。`{"only":[]}` 禁图，only 非空表示只许各出现一次。probe 指定必需的操作与期望状态。只有极短任务预先允许 allowSimilar。
- 保持可复算的硬事实和开放式设计观察分离。用户未要求的装饰、指定组件或可选素材不能变成硬门槛。新题至少有一个能区分好坏的反例，追问会改变一个选择、约束或读者动作。更新相应的[校准测试](test/quality.test.mjs)。
- 单个可用的滑块、复选框、分段或选择控件和本地按钮可自动回放。短区间遍历可选值，大区间抽样后回到初值。Web 在隔离环境里记录可达树，iOS 重新解析本机回调，保存变化后的原生帧。若题目要求交互而所有采样输入都未改变树，就不能凭回调存在给通过。多控件、输入、依赖宿主或无法复现的路径需另行实操留证。原生回调不证明真实手势体验。追问是独立回复，不验证跨消息状态恢复。
- authoring.json 留存题面与契约，instructions.json 留存评审指令，run.json 保存 MDX、回放轨迹与诊断，scores.json 保存逐稿结论和指纹。对比同题查 taskHash、promptHash、contractHash、checkHash、rubricHash、draftHash 与设备条件。比较提示词需重发题，验证 SDK 改动则在相同契约下重播相同稿件。旧题包契约或版本变化时重新发题。旧版运行目录仍以 v1 规则重建，不与新分数混算。
- 交稿后再查[本轮 32 题设计复盘与最小复现](baselines/design-02/README.md)、[首次探索](baselines/exploration-01/README.md)和旧静态结果。历史命令 eval:explore、eval:ui -- --drafts、eval:report -- --run 分别兼容 prepare、run、report。
