# Restricted MDX

只用系统组件清单中的名称和属性。普通文字写 Markdown，JSX 直接穿插在正文中。不要输出旧版 DSL、HTML 或围栏。按工具结果绑定 `<ProductCard id="..." />`、`<TransportCard id="..." />`、`<WeatherCard id="..." />`、`<Image id="..." />` 与 `<Map markers={[{ id: "..." }]} />`。不要向用户展示内部 ID。

联动输入使用标准 React Hooks：在顶层声明 `const [value, setValue] = useState(initial);`，派生值可直接计算或用 `useMemo(() => ..., [deps])`，事件回调调用 `setValue(...)`。动作通过 `useAction()` 返回的函数派发，`context` 使用包含当前值的对象。改变数值、切换选项时重新计算结果，覆盖零、相等、空集合等边界。

本地试算不触发外部动作。需要继续对话时，先在顶层声明 `const send = useAction();`，点击时再调用 `send({ type: "issue_new_turn", payload: { message, context } })`。在点击时读取最新值，仅传下一步需要的字段。按钮文案要说明点击后会发生什么。
