# Intelligent UI 能力评测 · 01–05

**生成式评测**　如果本轮需要从自然语言探索新的 UI 结构，先进入[生成式流程](generative/README.md)。生成前不读固定用例、历史评审或参考答案。下文是固定输入回归，两种模式的分母和评分各自独立。

用固定 MDX、实体和离线图片检验 SDK。运行这套评测的 Agent 亲自看图、打分、说明不足并写报告。仓库不调用模型、也不要求 API Key。已有的 `eval:quick`、`eval:full` 评 IUIChat 的生成行为，单独运行。

**给 Agent 的入口**　[执行流程](prompts/evaluate.md) · [评测标准](rubric.md) · [问题定位](prompts/diagnose.md) · [评审文件格式](review.schema.json)

[首轮实测基线与排版对照](baselines/ios-26.5/README.md) 包含分组成绩、原生截图、复现条件和已知限制。

[生成式探索记录](baselines/exploration-01/README.md) 保留自由生成的三稿和任务变化。只在本轮提交后阅读。

## 第一次运行

在仓库根目录执行。需要 Node 22 或更高版本。结构检查可离线执行，首次安装依赖可能需要网络。

```sh
npm ci
npm run test:evals
npm run eval:ui
npm run eval:ui -- --suite 04 --list
```

默认以当前检出的代码和用例为准，保存 Git 提交、工作区是否有改动、选集和提示词指纹。每次创建单独目录，终端会打印路径。结构检查失败时保留其他样例并返回非零。可用 `--suite 01` 到 `--suite 05`、`--group commerce` 或 `--group editorial`、重复的 `--case C01-01` 精确选择。不同过滤条件取交集。用 `--list` 检查编号，无需采图。

### 真实 iOS 画面

需要 macOS、Xcode 和可用的 iPhone 模拟器。设置 IUI_SIM 为本机可用的 UDID。以下命令以全新运行目录为例，已有目录会被拒绝。

```sh
xcrun simctl list devices available
# export IUI_SIM=...   # 本机的 iPhone Simulator UDID
npm run eval:ui -- --pilot --ios "$IUI_SIM" --out .eval-runs/ui/pilot-01
```

`--pilot` 选 04 每种结构的第 1 例，共 30 例，消费和图文各 15。改成 `--suite 04` 可拍全部 180 条。每次只运行专用 XCTest，不经过 Gallery 场景筛选、模型或服务端。所有命令从项目根目录执行，串行使用同一 Derived Data 路径。Xcode 需要能写入所选目录。

采集的是实际编译产物在 iOS 模拟器的 IntelligentUISurfaceView 中的静态布局。宽 393 pt、水平边距 16 pt、中文区域、标准主题、浅深两色、2× PNG。为避免顶端遮挡，以完整内容高度截图，短页至少 280 pt。按原比例观察首屏和滚动后的内容。画面不包含对话宿主或键盘。图片由 [Gallery 离线加载器](../examples/gallery/Sources/GalleryShared/GalleryDemoImageLoader.swift) 按固定名称绘制，少数缺图为故意设置。地图底图由系统提供，可受设备网络与缓存影响。无实际照片检索、价格库存和购买动作。截图不代表交互、真机手势或流式性能验证。

### 固定内容对照

用 `npm run eval:ui -- --pairs --ios "$IUI_SIM"` 另跑四对案例。每对的 -01 为原样，-90 为诊断变体。分别比较商品标题预留行数、推荐标签所在层、连续图注分组和双图画幅。二次排版同样可能变差，要检查删掉了哪些视觉线索。对照组单独保存，不能加入正式分母。

### 评分与报告

1. 阅读本轮目录里的 `instructions.json`，按专项提示词查看 `screenshots/<id>-light.png`、`screenshots/<id>-dark.png`。未采图时只作结构检查。结构检查覆盖编译、协议、沙箱、可达节点、预期内容、异常与 Web VNode 创建。带 interaction 的用例还会通过沙箱回调核对更新后的内容。
2. 填写本轮 `review.json` 的 reviewer、model 和每条评审，勿改编号、运行标识或哈希。每例给五项 0–5 整数、证据评语、严重度、待查层和可选能力等级。单项顺序为视觉层级、排版细节、空间构图、色彩表面、任务呈现。未看图保持 scores 为 null，模型版本不明时用 unknown。示例片段如下，实际编辑需保留生成的其他字段。

```json
{ "scores": [5,4,4,5,4], "note": "两种主题下现价突出，第二项标签多占一行。", "severity": "P3", "owner": "composition", "capability": null }
```

3. 重新生成分数和独立 HTML，整个过程无需联网。加 `--gate` 时只要有一例缺视觉评审、低于视觉门槛或结构失败就会返回非零。该选项只对本次选集生效。

```sh
npm run eval:report -- --run .eval-runs/ui/pilot-01
open .eval-runs/ui/pilot-01/index.html
```

报告可筛选、排序、切换案例、放大截图和检查源 MDX。画面和脱敏测试数据均内嵌在单个文件内。该目录还含 `run.json`（逐项输入、断言、挂载结果、回调后文案与捕获摘要）、`input.json`（供原生端加载的编译载荷）、`capture.json`（仅有原生采集时）、`scores.json`（机器可读的结果和评语）。一张证据图片发生变化就需重新评审。不要用新截图覆盖旧目录。共享报告前检查其中的源数据。

## 维护范围

| 专项 | 数量 | 关注点 | 评审指令 |
| --- | ---: | --- | --- |
| [01 设计系统](suites/01.mjs) | 30 | 十类相邻视觉关系，各三种内容 | [01](prompts/01-design.md) |
| [02 基础组件](suites/02.mjs) | 85 | 33 项 Gallery 基础预设、13 个重点原语各 4 项边界 | [02](prompts/02-primitives.md) |
| [03 布局组合](suites/03.mjs) | 30 | 十类布局组合，各三种上下文 | [03](prompts/03-composition.md) |
| [04 消费与图文](suites/04.mjs) | 180 | 两组各 15 类任务，每类 6 个固定内容变体 | [04](prompts/04-experience.md) |
| [05 表达能力](suites/05.mjs) | 55 | 11 组各 5 项需求变化，含受控数据和部分可达的对照 | [05](prompts/05-expressiveness.md) |

共 380 条，平台、外观和重复截图不另计用例数。按结构和内容变体分开解释。06–08 的独立交互、运行时与开发效率专项不属于本版。

新增用例请维护稳定 ID、family、variant、title、target、check、tier、固定 mdx 和 expect。公共样例不注册宏。受控数据只走 componentResults，复合样例注册仓库示例宏。需要验证动作时提供唯一的 interaction.event、args、text，必要时指定 tag。同步更新覆盖测试。不要把现有样例重排到别的编号，不要使用动态日期、远端图片、模型生成或凭证作为输入。

通用代码见 [回放与断言](core.mjs)、[运行器](run.mjs)、[评分校验](report.mjs) 和 [原生采集](../examples/gallery/Tests/IUIGallerySnapshotTests/IUIGallerySnapshotTests.swift)。用例、标准、提示词与选定的基准随 Git 保存。运行产物位于已被忽略的 `.eval-runs/`。比较版本时只配对 caseHash、rubricHash 和环境一致的记录，并重新核对画面，尤其是素材加载器或宿主发生变化时。
