# Gallery · 固定案例

用 Gallery 打磨内容、版式和交互。这里保留可复现的输入，直接切换示例观察变化，无需给静态页面逐一打分。对自然语言需求做生成式评测，使用 [Eval](../../evals/README.md)。

## 打开

在仓库根目录安装依赖后运行 `npm run gallery`，启动 macOS 原生工作台。iOS 用 Xcode 打开 `examples/gallery/IUIGallery.xcodeproj`，选择 IUIGalleryiOS。两端共用同一份目录和预编译结果。试用中文界面可以在 macOS 运行以下命令。

```sh
IUI_GALLERY_INITIAL_LANG=zh npm run gallery
```

## 从一个场景开始

场景库先展示消费决策和图文阅读各 6 项。每个场景内有 3 个例子，使用画布上方的示例菜单或 iOS 详情页的分段选择器切换。18 个技术场景、33 个原语及 4 个宿主组件仍可单独查看。中英文切换针对工作台说明，示例正文保留原语言。

| 场景 | 值得试的变化 |
| --- | --- |
| C01 单品推荐、C05 优惠后付多少 | 比较不同内容密度、促销条件和缺失字段 |
| C03 工作室选品、C11 住宿账单 | 切换标题行数或住宿晚数，观察比较基线和费用归属 |
| C04 选择灯光规格、C08 预算内的好物 | 换规格或拖动预算，同时核对价格、结果数与空状态 |
| E01 封面导读、E13 在光线消失之前 | 从短导语切换到分节长文，检查图片与正文的节奏 |
| E02 白天与夜晚、E03 两张图看光线 | 在图组之间切换分隔线、统一画幅与原始比例 |
| E05 全景到局部、E14 展开阅读 | 改变取景范围，或展开、收起一段补充说明 |

macOS 可按场景编号或完整示例编号直接定位。比如 C03 进入默认的双行对齐，C03-01 进入自然换行。切换时源码、实体和预览使用同一个示例。可以在检查器里编辑 MDX 后按 ⌘↩ 预览，切换示例会重置临时编辑。

```sh
IUI_GALLERY_INITIAL_LANG=zh IUI_GALLERY_INITIAL_ID=C03-01 npm run gallery
```

## 如何维护

- [experience-specs.mjs](scripts/experience-specs.mjs) 定义消费与图文的可复现内容。[featured-scenes.mjs](scripts/featured-scenes.mjs) 选择面向用户的示例及顺序，首个选择作为默认展示。新示例用稳定编号，避免复制另一份 MDX。
- [component-specs.mjs](scripts/component-specs.mjs) 和 [host-component-specs.mjs](scripts/host-component-specs.mjs) 维护基础组件和共享宿主组件的预设。技术场景在 [build-catalog.mjs](scripts/build-catalog.mjs)。修改源文件后运行 `npm run gallery:build` 生成资源。
- [自动回归](Tests/Regression/) 检查 380 条固定输入及选中的对照，包括 24 个沙箱回调。它们随 `npm run verify` 执行，不计入生成式评测。也可以单独运行 `npm run test:gallery`。在 macOS 还可运行 `swift test --package-path examples/gallery` 核对本地编译。
- `npm run gallery:export` 使用 iPhone 模拟器导出首页和 30 个场景的默认画面，浅色和深色共 62 张。打开 `examples/gallery/.output/gallery.html` 查看，请保留旁边的 screenshots 目录。交互与其他内容变体在原生应用中操作。
