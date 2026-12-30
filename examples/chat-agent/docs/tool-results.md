# 工具结果与模型输入

Pi 已提供工具结果生命周期扩展点，不需要为本项目另建 Hook 框架。

```text
AgentTool.execute
  → 工具适配器的业务状态检查、字段与单位映射
  → Pi afterToolCall
  → 工具结果消息 / 会话历史
  → Pi transformContext（每次模型请求前）
  → Provider 请求
```

| 处理职责 | 放置位置 | 原因 |
| --- | --- | --- |
| 供应商字段映射、错误码和单位解释 | 对应工具的结果适配器 | 依赖业务含义，不应由通用 Hook 猜测 |
| 多个工具共用的脱敏、大小限制、来源标记 | Pi Agent 的 `afterToolCall` | 在工具执行后、工具消息发出前处理，处理结果进入历史 |
| 历史保留原始结果，只给模型更紧凑的视图 | Pi Agent 的 `transformContext` | 返回消息副本，不修改持久化的原始 transcript |
| 展示外观和交互排版 | Skill 与客户端 Renderer | 工具数据处理不负责强制生成图片或卡片 |

`afterToolCall` 接收 toolCall、args、result、isError 和 context，可返回 content、details、structuredContent、isError 等字段的覆盖值。未返回的字段保留，不做深度合并。替换 content 时应同步处理 structuredContent；Pi 在只替换 content 时会丢弃旧 structuredContent，避免两者不一致。错误结果不能因为摘要处理而被当成成功库存。

工具原生结果已区分 `content`（供模型读取）和 `details`（宿主可用的详细信息）；工具适配器也可以直接在这个边界提供摘要和原始资料，并不一定需要 Hook。

## 当前采用工具适配器

除系统内置 `read` 外，全部 9 个业务与外部工具（FlyAI 4 项、天气、地点、网页搜索、网页读取、图片搜索）均通过工具适配器统一返回标准 MCP `CallToolResult`（`content` + `structuredContent` + 可选 `_meta` / `isError`），由 `tools/define-tool.ts` 桥接到 Pi：

- **`content`**：模型可见的精简文本 JSON。对于绑定专用 UI 卡、地图或媒体水合的工具（酒店、景点、机票、火车、天气、地点、图片搜索），`content` 只含核心决策事实和短 ID，不含图片/预订外链或大数组。
- **`structuredContent`**：宿主与程序调用方消费的结构化 JSON，仅挂在 Pi `AgentToolResult.structuredContent` 顶层，不再镜像到 `details.structuredContent`。需要数据/UI 分离的工具将其放入 `structuredContent.componentResults`（由 `ProductCard`、`TransportCard`、`WeatherCard`、`<Map>`、`<Image>` 自动水合；其中 `search_places` 分配 `pl` 前缀短 ID 供 `<Map>` 坐标水合），纯文本查询工具（`web_search`、`web_fetch`）则提供对应结构化结果。
- **`details`**：仅保留 `{ tool, _meta?, rawResult }`；其中 `details.rawResult` 保留未修改的上游原始响应，用于审计和会话落盘，不发给模型。

### 会话级 `componentResults` 独立持久化与回放

由于 Pi 的 `createToolResultMessage()` 在构造 `ToolResultMessage` 时不会保留顶层 `structuredContent`，`componentResults` 与 Pi `agentMessages` 完全解耦，独立持久化在 `ChatSessionRecord.componentResults`（`src/sessions/chat-session.ts` / `src/sessions/session-store.ts`），既消除 `details` 重复存储，也为后续活状态卡热更新留出清晰边界：

- **工具完成即喂给 UI（`tool_execution_end`）**：`ChatService` 订阅 `tool_execution_end`（工具执行完成、结果交回模型前），直接读取顶层 `event.result.structuredContent.componentResults`，立刻调用 `ui.setComponentResults(...)` 供本轮流式编译水合，并暂存至本轮待提交缓存。
- **持久化边界**：
  - **本地单文件 JSON Demo（本示例）**：整轮成功结束后随 `store.save(session)` 原子写盘；若本轮失败或用户中止，回滚未提交缓存，不污染已保存会话。
  - **生产数据库架构（独立表/KV 存储）**：工具执行完成、结果交给模型前应直接落库（例如按 `session_id + entity_id` 写入独立 `tool_artifacts` 表），确保跨实例流式编译与活状态卡推送可随时独立读取与更新。
- **跨轮续聊与重启恢复**：`ChatService.run()` 每轮开始直接从 `session.componentResults` 回灌 `ui.setComponentResults(...)`，不再扫描 `agent.state.messages[].details`。

下表是 FlyAI 供应商格式归一化的中间字段（位于 `tools/flyai/result-adapter.ts` 的 `normalizeFlyaiResult`，随后直接经 `projectFlyaiCallToolResult` 投影为标准 MCP `CallToolResult`）；网页搜索/正文裁剪在 `tools/web/result-adapter.ts`，Commons 图片提取在 `tools/images/result-adapter.ts`，天气与地点投影在 `tools/local/tools.ts`。无需 afterToolCall 或 transformContext：

| 工具结果 | 中间字段 |
| --- | --- |
| 酒店 price / mainPic / detailUrl | price / imageUrl / bookingUrl |
| 景点 ticketInfo.price / mainPic / jumpUrl | price / imageUrl / bookingUrl；ticketName、priceDate 同时放到条目顶层 |
| 机票 ticketPrice / jumpUrl | price / bookingUrl |
| 火车票 price / jumpUrl | price / bookingUrl |

保留对象顺序，按每种工具明确的白名单提取核心字段：景点/酒店名称、图片、详情、位置、价格、门票日期；交通保留行程、航班/车次、站点、航站楼、当地时间、耗时、舱位、库存及经停。省略佣金、佣金率、内部城市编码、里程与重复星期字段；缺失值省略，0 和 false 保留。图片与 bookingUrl 保留来源的完整 URL 或 path 原文，不补域名、不改写地址。bookingUrl 只是供应商返回的详情/预订入口，不表示有库存或已完成预订。

成功结果使用 Pi 原生工具结果边界：content 是模型读取的整理后 JSON；details.rawResult 保留未修改的供应商原文，随 Agent transcript 保存。供应商顶层 systemMessage 只保留在原文中，不作为业务资料交给模型。

最多向模型提供 20 个条目，超出时标记 totalReturned / truncated；原始条目完整保留在 details。模型结果仍受原有长度上限约束，CLI 请求受配置的超时和内部输出缓冲上限约束。供应商失败仍返回错误，不转换成空库存或成功结果。

此适配器整理数据，不修复助手回复，也不强制生成图片或卡片。模型是否实际采用图片字段需要另外通过真实生成验收。

来源：已安装的 `@earendil-works/pi-agent-core@1.4.0` 的 AgentOptions、AfterToolCallContext/Result；Pi Coding Agent 的 Extension API 使用对应的 `tool_result` 事件。当前运行的是 core Agent，不能把 Coding Agent 的事件写法直接当成当前实例 API。

外部调用位于各家族的 client.ts，工具契约位于 tools.ts。tools/registry.ts 显式组装并注入依赖；Agent 创建模块只接收 AgentTool 列表，不导入供应商实现。

请求合同见 integrations/flyai-contract.md，模型注册名为 flyai_search_poi / flyai_search_hotels / flyai_search_flight / flyai_search_domestic_train。详情地址为 path 时，适配器只保留其值；当前客户端不支持相对路径跳转，不将其作为可点击入口。

FlyAI 的模型结果统一使用条目顶层 `price`、`bookingUrl`、`imageUrl`，字段缺失时省略。仅统一字段名称和层次，不解析或改写价格值、币种、单位及链接。票种和报价日期、行程与库存等领域信息继续保留。供应商原始字段只保留在 `details.rawResult`，不要求模型理解每家工具不同的价格字段路径。

工具 `description` 保留用途、输入条件和必要操作边界，不再列举出参字段说明。链接对应的可见入口要求保留；当前客户端只打开完整 HTTP(S) 地址，相对 path 原样保留，不补域名。
