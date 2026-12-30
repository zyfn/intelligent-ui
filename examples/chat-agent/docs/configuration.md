# 配置入口

`@open-ui-pi/config` 是 Node 端唯一配置入口，供服务端、Vite 配置和构建脚本使用，不进入浏览器代码。业务模块读取校验后的字段，不自行访问环境变量或提供另一份运行默认值。

优先级从高到低：进程环境 → 本地启动设置 `.env` → `.env.local` 或指定的配置文件。可以用 `.env` 或进程变量 `OPENUI_PI_ENV_FILE` 指定另一个环境文件。已有 `.env.local` 保留；新环境从 `.env.example` 建立本地配置。`.env.example` 只作为模板，运行时不读取；必需项缺失或为空时启动失败。凭据可留空，调用模型或相应工具时再报告缺失。

| 范围 | 配置项 |
| --- | --- |
| 模型连接 | `<PREFIX>_BASE_URL`、`<PREFIX>_API_KEY`；DeepSeek 使用 `LLM_BASE_URL` / `LLM_API_KEY`，OpenAI 使用 `OPENAI_BASE_URL` / `OPENAI_API_KEY` |
| 网页查询 | `WEB_SEARCH_BASE_URL`、`WEB_SEARCH_API_KEY`、`WEB_SEARCH_TIMEOUT_MS` |
| 图片查询 | `IMAGE_SEARCH_ENDPOINT`、`IMAGE_SEARCH_TIMEOUT_MS` |
| FlyAI | `FLYAI_API_KEY`、`FLYAI_TIMEOUT_MS` |
| 服务与 Web | `SERVER_HOST`、`SERVER_PORT`、`WEB_HOST`、`WEB_PORT`、`WEB_HOST_ALIASES`、`ALLOWED_ORIGINS` |
| iOS 公开地址 | `PUBLIC_API_BASE_URL`，未指定时从服务监听地址生成 |
| 文件资源 | `SESSIONS_DIRECTORY`、`OPENUI_CONTRACT_DIRECTORY`、`SKILLS_DIRECTORY`，相对工作区根目录解析 |

`config/models.json` 是模型策略的唯一入口：`defaultModel` 指向列表中某个稳定 `id`，每项定义 `provider`、实际 API 模型名 `model`、可选显示名称 `name` 和 `thinkingLevel`、`contextWindow`（总上下文窗口）、`maxTokens`（单次输出上限，含思考 token）。`envPrefix` 指定连接配置的环境变量前缀；未指定时由 provider 转为大写并将连字符替换为下划线。每个连接都明确配置地址，凭据通过 Pi 的 `getApiKey` 传入。

DeepSeek 使用 Pi 目录中的 `deepseek-flash`，通过 `LLM_BASE_URL` 和 `LLM_API_KEY` 连接官方接口。

优先从 Pi 官方目录读取协议、上下文和能力元数据。目录尚未收录的模型可在对应条目添加 `definition`，明确 `api`、输入能力、推理能力和价格；这里仅补元数据，协议实现仍由 Pi 提供。Terra 的现有补充数据来自 [官方模型文档](https://developers.openai.com/api/docs/models/gpt-6.1-terra)，Pi 收录后可删除该条目的 `definition`。业务代码不包含具体型号判断。未知模型且缺少 definition 时，创建 Agent 明确失败。

网页搜索单独配置 `WEB_SEARCH_BASE_URL` 和 `WEB_SEARCH_API_KEY`，不复用推理凭据。

服务端会校验端口、HTTP(S) 地址、超时和思考级别；错误只包含配置项名。URL 中不接受账号密码或查询凭据。错误输出统一对已配置的 API Key 脱敏。

## 客户端配置

浏览器通过相对 `/api` 请求，Vite 代理目标读取同一份服务配置。默认 CORS 来源按 Web 端口生成，额外来源用 ALLOWED_ORIGINS 的逗号分隔列表明确配置。

`npm run configure:ios` 只将 `config.public.apiBaseUrl` 写入忽略的 `.build/config/ios.xcconfig`。Xcode 将该公开地址写入 Info.plist，ChatAPIClient 从 Bundle 读取，不在 Swift 中固定端点。`npm run setup` 和 `npm run build:ios` 会自动生成。直接使用 Xcode 时先运行 configure:ios；修改地址后重新构建。没有配置时 App 显示明确的配置错误。远程设备使用 PUBLIC_API_BASE_URL 指定可达地址，凭据始终留在服务端。

改配置后重启服务和 Vite；模型/工具配置在启动时加载，不在每次工具调用中重新读取环境文件。

## 客户端模型选择

Web 的侧栏和 iOS 的标题菜单从 `GET /api/models` 获取模型标识与配置状态；`PATCH /api/sessions/:id` 的 `modelId` 按会话保存。生成期间拒绝切换，切换时保留 Agent 对话记录并用所选模型重建 Agent。旧会话未保存模型时使用模型清单的默认模型。

客户端只接收稳定 id、显示名称和凭据是否配置，不接触密钥、服务地址或完整 definition。修改清单或环境变量后重启服务。会话中的 id 与实际 API 模型名分离，例如 `deepseek` 指向`deepseek-flash`；以后更新实际型号可保留用户的会话选择。

## 上下文与思考

Terra 的模型补充定义通过 Pi 的 `compat.supportsStrictMode` 声明服务支持显式指定工具严格模式。当前 Pi 在普通函数上发送 `strict: false`，保留查询工具可选参数的语义。Pi 仍对实际调用执行本地参数校验。可用 `tests/config.test.ts` 离线检查最终请求。

每个模型的窗口和输出上限都在模型条目顶层显式设置，创建 Agent 时覆盖 Pi 目录里的对应值；`definition` 不再重复这些字段。正整数与输出不大于窗口在加载时校验。DeepSeek 配置为 `high`，Pi 原生 DeepSeek 适配器发送 `thinking: { type: "enabled" }`。

Pi 会根据上下文估算量及安全余量收紧输出上限。`contextWindow` 是模型参数，不会扩展服务商实际能力，也不等于已经实现历史自动摘要；本项目当前没有自动压缩或裁剪历史的策略。
