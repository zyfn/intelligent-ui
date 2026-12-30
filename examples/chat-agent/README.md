# Intelligent UI · Pi 个人助理

示例包含 Pi Agent、Skills、工具注册、会话文件、Web 与 iOS。使用本仓库的 Restricted MDX 编译器和原生渲染器。SDK 源码由上层仓库维护。

## 启动

在 intelligent-ui 仓库根目录执行以下命令。应用为独立 npm 工作区，使用 npm 公共源。

```sh
npm ci
npm ci --prefix examples/chat-agent
cp -n examples/chat-agent/.env.example examples/chat-agent/.env.local
# 配置 .env.local 中模型与工具的凭据
npm run agent
```

Web 默认使用 http://127.0.0.1:5173 ，服务端默认使用 http://127.0.0.1:8787 。在另一个终端执行 `npm run agent:ios` 构建 iOS 应用，或使用 Xcode 打开 `apps/ios/IUIChat.xcodeproj`。切换模型通过配置和客户端模型菜单完成。默认 GPT-6.1 Terra 使用 Pi 的 Responses Provider。没有凭据的模型不执行请求。

启动脚本可通过本机忽略的 `.env` 设置 `CHAT_AGENT_ENV_FILE` 指向已有私有配置，环境变量覆盖该配置。不要提交凭据。两端共享单用户服务，默认本地运行，不能暴露到公网。会话文件含私有工具结果，存放在 `data/sessions`。

## 聊天气泡

iOS 和 Web 默认在右侧显示用户消息，在左侧显示助理回复。短答保持一个气泡。模型可以在两个完整段落之间单独写一行 `<MessageBreak />`。客户端按 SDK 返回的非空片段分别绘制气泡，整条回复共用一次挂载、同一份状态和一条聊天记录。普通换行不会产生额外气泡。

iOS 侧栏可切换「气泡」与「无气泡」，切换时保留当前交互状态。长按消息可以复制整条回复或查看助理生成的源码。

## 验证

在仓库根目录运行 `npm run build`、`npm run test:agent` 和 `npm run verify`。在本目录运行 `npm run build` 做类型检查及 Web 打包。修改 SDK 组件后，在本目录运行 `npm run contract:export` 同步 Skill 可读的参考文件。测试会比对它与运行时契约。

启动服务后可从仓库根目录运行 `npm run test:agent:ios -- --simulator <UDID>`，通过真实输入框发送天气请求。这个测试使用默认 Terra 模型，会创建会话并产生模型调用费用。

[架构](docs/architecture.md) · [模型与工具配置](docs/configuration.md) · [个人助理](docs/agent/personal-agent.md) · [工具结果](docs/tool-results.md)
