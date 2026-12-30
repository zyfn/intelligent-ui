# 架构与模块约定

本项目采用三个应用、公开聊天契约与配置两个包和一组 SDK 生成产物。模块以真实职责命名，不替换 Pi 或 Intelligent UI SDK 的内部能力。

## 术语

| 名称 | 含义 |
| --- | --- |
| Chat session | 应用会话，包含可见消息和完整 Agent transcript；API 使用既有 `/api/sessions` 路径 |
| Pi Agent | 每个会话的执行实例，负责模型与工具循环 |
| ChatStreamEvent | 应用层的 start/delta/tool_start/tool_end/ui_program/done/error 事件，属于聊天传输，不是 OpenUI 语法 |
| Intelligent UI component contract | 从当前协议和实际注册的 JSX 组件生成的 SDK 提示词 |

## 依赖关系

```mermaid
flowchart TB
    Web[apps/web] --> Wire[packages/chat-contract]
    Server[apps/server] --> Wire
    Web --> React[React 聊天界面与 Intelligent UI Worker]
    IOS[apps/ios] --> Swift[Swift SDK]
    Registration[共享 JSX 组件] --> Export[SDK generateSystemPromptSchema]
    Export --> Contract[Restricted MDX 契约]
    Contract --> Server
    Web -->|AG-UI over SSE| Server
    IOS -->|native SSE| Server
    Server --> Pi[Pi Agent]
    Pi --> Model[Configured Provider]
    Pi --> Tools[查询工具]
    Pi --> Read[官方 read 工具]
    Read --> Skills[.agents/skills]
    Skills --> Contract
    Server --> Files[data/sessions]
```

`packages/chat-contract` 只包含公开 DTO 和应用事件类型，没有 Node、React、Pi 或渲染 SDK 依赖。iOS 的 Codable 模型遵循相同 HTTP 字段；Swift 不直接导入 TypeScript。后端私有的 Agent、运行状态和持久化字段不能进入公开 DTO。

## 服务端

| 模块 | 职责 |
| --- | --- |
| `src/main.ts` | 组装依赖并启动监听，保持为单一入口 |
| `config/models.json` | 可版本管理的模型策略：清单、默认模型、思考级别和缺失元数据 |
| `packages/config`（`@open-ui-pi/config`） | 统一加载模型策略与环境变量、解析服务商凭据并校验；服务端、Vite 与构建脚本直接导入，仅供 Node 使用 |
| `src/agent/create-agent.ts` | 根据传入的模型设置、system prompt 和工具列表创建 Pi Agent，不导入具体工具实现 |
| `src/chat/chat-service.ts` | 一轮对话的执行、取消、消息聚合、异常恢复和保存 |
| `src/agent/system-prompt.ts` | 助理定位、日期、Skill 元数据及完整 SDK 契约 |
| `src/agent/skills.ts` | Pi 官方项目 Skill 发现与目录格式化；不预读正文或 references |
| `src/openui/component-contract.ts` | 读取实时代码生成的组件契约并计算摘要 |
| `src/tools/registry.ts` | 显式组装工具与外部客户端，传入配置；检查工具名唯一 |
| `src/tools/<family>/tools.ts` | 工具名称、描述、参数 Schema 和 execute 绑定 |
| `src/tools/<family>/client.ts` | 对应外部服务的 HTTP / CLI 调用，不依赖 Agent |
| `src/tools/<family>/result-adapter.ts` | 对应服务的结果解释、字段映射和模型输出整理 |
| `src/tools/define-tool.ts` | 通用的 content/details 封装和错误处理，不包含供应商业务映射 |
| `src/tools/resources/read.ts` | Pi 标准资源读取工具与可读目录限制 |
| `src/sessions/` | 私有运行模型、公开快照与文件存储 |
| `src/http/` | HTTP 路由、JSON 读写、AG-UI/native SSE 的事件转换 |

对话执行层不读取或写入 HTTP response。两种传输共用同一个 ChatService；新增客户端格式只影响传输层。客户端断开通过 AbortSignal 传入执行层，停止 Pi，并按已有规则保留用户输入、丢弃未完成的助手回复。

## 客户端

Web 的 `api/chat-api.ts` 只处理 HTTP；`chat/chat-storage.ts` 适配官方 ChatStorage；`chat/SessionSync.tsx` 处理流结束后的历史同步；`chat/AssistantMessageView.tsx` 负责文字与 UI 的混排及动作回传，UI 渲染使用 Intelligent UI Web SDK，文字排版使用官方 TextContentWrapper。

iOS 的 `ChatView` 负责页面，`ChatSidebar` 负责左侧会话栏及助理展示设置，`ChatViewModel` 负责页面状态及会话动作，`ChatAPIClient` 负责 HTTP 和 SSE，`ChatMessageView` 负责消息外观，`Intelligent UI 消息视图` 将 UI 内容交给 SDK 渲染。用户消息固定为气泡；侧栏内的切换只影响助理回复展示，不影响会话内容和模型提示词。

Pi 返回的文字增量同时交给 ChatService 和每轮独立的 createUISession。编译器生成的 ui_program 由 HTTP 层映射为原生事件或 AG-UI CUSTOM。两个客户端分别通过 Swift SDK 和 Web Worker 渲染。完成时保存包含 definitions 和运行时实际读取的 componentResults 的自包含 uiProgram。用户追问通过 context 字段传回，客户端可见文本和 Pi 输入分开。

Pi 的 read 工具只读项目 Skill 和 SDK 参考文件。Skill 元数据及完整 SDK 组件契约常驻系统提示词，正文和组合指引按需加载。系统从 packages/compiler 和共享组件动态生成契约，npm run openui:export 更新只读参考副本。开发者无需为聊天应用手写第二份组件列表。

## 命名与修改入口

- npm 应用包使用 `@open-ui-pi/server` 和 `@open-ui-pi/web`；共用公开类型包使用 `@open-ui-pi/chat-contract`。
- TypeScript 业务模块使用职责明确的 kebab-case 文件名，React 组件与文件使用 PascalCase；Swift 类型与文件使用 PascalCase。
- 调整助理行为：修改 `agent/system-prompt.ts`。新增工具家族：在 `tools/<family>/` 实现工具、客户端及实际需要的结果适配，在 `tools/registry.ts` 注册并传入配置；不修改 Agent 创建或聊天流程。调整组件能力：修改 examples/shared/components 的组件注册，再执行 `npm run openui:export`。
- 保留官方组件名、参数顺序、动作和语法。应用层只负责输入准备、模型原文交付与 SDK 接入。
- HTTP 字段、既有会话文件结构和 bundle ID 保持稳定；命名整理不要求迁移用户历史。

## 配置与工具结果扩展点

配置由进程环境覆盖 `.env.local`，合并为校验后的对象；`.env.example` 仅作为模板，不参与运行时读取，不另存服务默认值。业务工具不自行访问 process.env；模型 provider、id、baseUrl 和 getApiKey 在 Agent 创建时明确装配。Web 开发代理读取同一配置，iOS 构建仅输出公开 API 地址。详见 [配置说明](configuration.md)。

供应商结果解释属于工具适配器，通用工具结果后处理使用 Pi afterToolCall；仅改变模型视图而保留原始历史时使用 transformContext。两者的存储和数据边界详见 [工具结果与模型输入](tool-results.md)，当前 FlyAI 通过工具适配器分别返回模型 content 与包含供应商原文的 details，不另建 Hook 框架。

## Agent 如何调用工具

工具目录不是运行时路由。main 调用 createTools(config, workspaceRoot)，将其返回的 AgentTool[] 传给 createAssistantAgentFactory；Agent 创建时通过 initialState.tools 安装。健康检查也从同一列表列出工具名称。

模型请求中包含工具名称、描述和参数 JSON Schema。模型返回 toolCall 的 name 和 arguments；Pi 在已注册列表中按名称查找，校验参数后调用 execute，并传入取消信号。以酒店为例：

```text
模型 toolCall: flyai_search_hotels({ destName: "杭州" })
  → Pi 查找工具并校验 Schema
  → flyai/tools.ts 的 execute
  → flyai/client.ts 执行官方 CLI 的 search-hotel 命令
  → flyai/result-adapter.ts 整理供应商结果
  → define-tool.ts 封装 content / details
  → Pi 追加 toolResult 并继续模型循环
  → ChatService 聚合助手文字并保存，HTTP 层转换为 SSE
```

未注册的名称不会执行。工具仅声明允许的参数与客户端调用，模型不能通过工具名选择文件或任意 shell 命令。Skill 的文件发现机制与工具的显式注册相互独立。

FlyAI 当前只注册 search_poi、search_hotels、search_flight、search_domestic_train，Agent 名称增加 flyai_ 前缀。执行层映射到官方 CLI 的 search-poi / search-hotel / search-flight / search-train；应用不直接连接 MCP。参数以 CLI 1.0.16 --help 为准，使用 camelCase 声明后显式转换为 CLI 选项；未支持的参考字段不进入 Schema，客户端也不会传递未知字段。原参考表见 docs/integrations/flyai-contract.md。

## 提示词与每轮上下文

启动时依次拼接个人助理定位、由本地编译器生成的完整 Restricted MDX 契约和 Pi Skill 目录。服务的 `systemPromptHash` 对应该静态部分，`contractRevision` 单独标记组件契约。两者都不包含用户偏好和会话内容。Skill 正文和参考资料按需读取，改动后须单独记录版本。

每次请求模型时，Pi 的 `transformContext` 使用最新用户消息的时间戳，把上海时间和 UTC 时间放入当轮系统消息。工具调用跨过午夜时，仍以发问时刻为准。下一轮自动更新。可选个人偏好与用户问题一同提供，不改变保存的原始消息。使用范围见[个人助理说明](agent/personal-agent.md)。

## Skill 与 Agent 的职责

主提示词说明如何延续任务、判断事实和处理授权。Skill 在比较、图文、复杂步骤或交互确实有帮助时指导排版和交付。简单问题可以直接回答。组件名、属性及可用动作由 SDK 定义，宿主不对其进行二次裁剪。工具按注册时声明的用途工作，实体展示按工具返回的短 ID 绑定。
