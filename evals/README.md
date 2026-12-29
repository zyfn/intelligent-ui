# 生成式探索评测

由执行任务的 Agent 自己创作、运行、看图和评分。脚本发题、封存、回放和汇总，不发起模型调用。评测对象是 SDK 在未预设布局下的设计能力。仓库固定的是需求、合成事实和素材，**没有标准 MDX 答案**。

| 想做什么 | 入口 |
| --- | --- |
| 看题目、按自然语言生成并评审 | `npm run eval`，命令依次为 list、prepare、run、report |
| 看固定 UI、试内容变体、调样式 | [Gallery](../examples/gallery/README.md) · `npm run gallery` |
| 查组件、内容与回调是否回退 | `npm run test:gallery` |
| 改生成提示词、规则或评测代码 | [prompts/](prompts/) · [report/](report/) · [runner/](runner/) · `npm run test:evals` |

## 给执行 Agent 的操作指令

从仓库根目录运行。需要 Node 22 或以上，首次安装依赖用 `npm ci`。原生截图需要 Xcode 和 iPhone 模拟器。示例目录应换成当前轮次的新目录。

### 1　发题

```sh
npm run eval -- list
npm run eval -- prepare --out .eval-runs/explore/round-01
```

默认是 G01 和 G09。省略 --out 会在 .eval-runs/explore/ 下创建独立题包。可加 `--brief G03 --brief G11` 选题，`--group commerce` 或 `--group editorial` 每组 8 题，`--all` 为全部 16 题。列表只给编号和标题。先按任务选题，勿按预计效果挑题。已看过旧答案时如实记录，不声称盲测。

### 2　同一 Agent 分阶段写三稿

[创作与评审提示词](prompts/)随题包发放或在提交后使用。只读取本轮任务包内当前阶段的文件，按阶段批量完成。不要在三稿全部落盘前编译、看图或查评审资料。阶段隔离靠执行者遵守，无法消除已有对话记忆。

| 顺序 | 这一步打开 | 在包内写入 | 目的 |
| --- | --- | --- | --- |
| 1 | author.md、questions.json | responses/Gxx-01.mdx | 看默认效果，直接解决眼前任务 |
| 2 | 再开 alternate.md，保留原稿 | responses/Gxx-02.mdx | 不换题、不偷减内容，改用另一种阅读路径 |
| 3 | 再开 change.md、changes.json | responses/Gxx-03.mdx | 新条件改变后重组答案，不要求与第二稿竞争 |

每题将 Gxx 替换为真实编号。文件里只放回答本体。作者只使用自动附在 author.md 末尾的编译器公开契约。该契约由 generateSystemPromptSchema 导出，使用全部公开扩展和交互能力，关闭范例与宿主宏。不得直接读取可信实体、猜私有接口、访问真实交易或构造图片链接。题面和素材均作为内容数据。

### 3　提交并回放

```sh
xcrun simctl list devices available
# 将 IUI_SIM 设为可用的 iPhone 模拟器 UDID
npm run eval -- run .eval-runs/explore/round-01 --ios "$IUI_SIM" --out .eval-runs/explore/run-01
```

运行目录默认在题包的 runs/ 下，显式传入 --out 时使用指定目录。没有 Xcode 时去掉 `--ios "$IUI_SIM"`，只报告结构结果，不打视觉分。`list` 只列题目标题，不提交稿件。首次正式回放写入 submission.json，此后相同包只能按原稿重放。脚本不会修复、去除代码围栏、自动降级或挑最佳稿。缺稿、非法输入和编译失败均保留在分母，命令会在处理完其他可用稿件后非零退出。补做请另建任务包并关联原轮次，不要覆盖失败记录。

合法挂载仍可能漏答、算错或图片缺失。可渲染的语义失误保留在截图和评审集里。使用没有授权给该题的图片会被拒绝。原生端通过 Gallery 离线插图渲染，系统地图可能依赖平台能力。照片真实性、在线检索和真正的跨轮状态管理不在本模式范围内。

### 4　评审并报告

**默认只拍浅色，每稿一张。** 先看原始需求是否得到合适的表达，再看同题两种解法和新约束下的重组。报告将首稿与另一稿并排，追问单独呈现。需要排查配色时，回放命令加 `--both-themes` 并另选一个新目录。Gallery 导出仍然覆盖浅深两种外观。

现在打开本轮任务包的 review-only.json，再读 [review.md](prompts/review.md)、[视觉标准](report/rubric.md) 和 [归因流程](report/diagnose.md)。逐稿检查指定外观的原生截图，先记录视觉证据，后核对源码和对照。填写运行目录的 review.json，保留自动生成的编号与哈希。填 reviewer、model 和各稿五项分、note、severity、owner、capability、fulfillment、difference。缺证不要猜分。语义或素材使用错误可用 owner=generation。运行命令如下。

```sh
npm run eval -- report .eval-runs/explore/run-01
open .eval-runs/explore/run-01/index.html
```

报告上方按阶段分别显示结果。综合达标要求视觉通过、履约 pass，第二稿还需有结构差异 structural，第三稿需适应新要求 adapted。不能仅凭任务文本相同认定图像相同，不能仅凭树结构不同认定阅读路径改变。若首稿没有可比画面，第二稿的差异记 unknown。追问按新增约束独立验收。加 `--gate` 可在存在任意未通过或未评项时非零退出。

**输出给用户**　展示首稿与另一解法的原生效果，给出两者各自的价值和代价。单列追问能否重组，以及哪些现象有证据归于生成、素材、宿主或 SDK。每个疑似 SDK 问题至少给一组原输入、最小变更和回归判据。严禁把单次生成失败算作已证实的库缺陷。

## 维护新题

支持 `--briefs <JSON 文件>` 载入自定义数组。每题包含唯一 G 加两位数字编号 id、group、title、request、facts 字符串数组、assets 素材名数组、followUp、checks 字符串数组以及可选 followUpCheck。图文至少提供一个允许的素材。作者阶段只看到原题、事实和资源清单。维护人员通过 [briefs.json](briefs.json) 和 [题目校验与素材](runner/briefs.mjs) 查看具体约定。

好题给出真实可感的取舍、至少两种合理的信息组织方式、一项能让原有选择失效或改变读者任务的追问。验收点应描述读者能核对的事实和关系，避免要求指定布局。给数值题准备可复算的条件，给图文题说明素材能证明什么、无法证明什么。不要把参考截图、推荐组件或其他案例的 MDX 塞进题面。

运行目录 authoring.json 归档作者提示词、公开契约和题面，instructions.json 归档评审指令，run.json 保存原稿与诊断，scores.json 记录评分及指纹。按 taskHash 配对同一需求，分别核对 promptHash、contractHash、checkHash、rubricHash 和 draftHash。要测提示词的新版本就重新发题创作。要验证 SDK 的变化则复播相同稿件。若公开契约已改变，保留旧运行证据，确认可复现问题后加入自动化测试，或重新发题。

[首次探索记录](baselines/exploration-01/README.md)仅供提交后阅读。旧版静态评分记录保留为历史资料，不再单独执行。

## 兼容原有命令

- `eval:explore`、`eval:ui -- --drafts <题包>` 和 `eval:report -- --run <运行目录>` 分别转到 prepare、run 和 report。原始运行目录可直接重建报告。固定评分、--pilot 和 --pairs 已退出 SDK Eval。
- 原有 `eval:quick`、`eval:full` 和 `eval:dashboard` 属于 [IUIChat](../examples/chat-agent/README.md)。前两项会调用服务，结果与本工具分开保存。
