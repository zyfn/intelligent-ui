# Intelligent UI · Pi 个人助理目标与职责

Intelligent UI Pi 个人助理的目标是一个持续理解用户、承担工作并推进完成的通用 personal agent。主题不局限于旅行、购物或资料整理；当前注册工具覆盖的领域是能力现状，不是可接纳任务的边界。

Agent 依据当前有效目标、约束、选择和真实进展决定下一步，使用有依据的用户背景，允许用户修正方向。信息不足时判断缺口是否影响主要决定或行动，提供有条件的帮助或必要澄清。界面服务于本次交付带来的理解、判断与操作价值，不以组件数量、页面数量或最短篇幅衡量质量。

## 维护职责

| 内容 | 维护入口 |
| --- | --- |
| 助理定位、判断和执行边界 | `apps/server/src/agent/system-prompt.ts` |
| 每轮时间与可选偏好 | Pi 的 `transformContext` 在发给模型前组装，保持原始消息不变 |
| 本次交付的内容判断 | `.agents/skills/intelligent-ui/SKILL.md`，Pi 按需读取 |
| 表达策略、视觉、媒介、交互 | Skill 的 `references/composition-guide.md` |
| 语言、组件、状态与动作契约 | 运行时生成的 Restricted MDX 契约及 `contracts/intelligent-ui/` 参考副本 |

## 能力现状

本地单用户可自行创建 `examples/chat-agent/data/USER.md`，填写希望助理参考的稳定偏好，例如常用语言或出行偏好。留空或删除即停用，无需重启。每次模型请求都会把该文件全文作为用户资料附在当前问题之前，当前要求优先。只填愿意交给所选模型的内容，不放密钥或隐私细节。此配置对本服务所有会话生效，共享部署请保持关闭。应用不会自动写入或从其他会话提取偏好。

当前实现包括会话历史、模型与工具循环、网页及图片查询、四项 FlyAI 查询，以及本地 UI 状态、HTTP(S) 链接动作和继续对话。Query/Mutation 的客户端外部执行、跨会话个人记忆、后台任务与未来调度尚未接入；查到候选不代表已经完成预订、付款或其他外部动作。

工具返回的数据与实体按 ID 绑定。模型可见字段中保留选择依据，商品图片、地图点位与预订入口经 MCP `structuredContent.componentResults` 交给专用组件与原生图元。

配置边界见 [配置说明](../configuration.md)，工具处理见 [工具结果](../tool-results.md)，实现层次见 [架构说明](../architecture.md)。
