import { useEffect, useState } from "react";
import { useThread, useThreadList } from "@openuidev/react-headless";
import type { ChatModelCatalog } from "@chat-agent/chat-contract";
import { chatApi } from "../api/chat-api";

export function ModelSelector() {
  const selected = useThreadList(state => state.selectedThreadId);
  const selectThread = useThreadList(state => state.selectThread);
  const loadThreads = useThreadList(state => state.loadThreads);
  const running = useThread(state => state.isRunning);
  const [catalog, setCatalog] = useState<ChatModelCatalog>();
  const [modelId, setModelId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setError("");
    setModelId("");
    Promise.all([chatApi.models(), selected ? chatApi.getSession(selected) : Promise.resolve(undefined)])
      .then(([models, session]) => {
        if (!cancelled) { setCatalog(models); setModelId(session?.modelId ?? models.defaultModelId); }
      }).catch(error => { if (!cancelled) setError(error.message); });
    return () => { cancelled = true; };
  }, [selected]);
  async function change(id: string) {
    setSaving(true); setError("");
    try {
      const session = selected ? { id: selected } : await chatApi.createSession();
      await chatApi.selectModel(session.id, id);
      setModelId(id);
      if (!selected) { loadThreads(); selectThread(session.id); }
    } catch (error) { setError(error instanceof Error ? error.message : "无法切换模型"); }
    finally { setSaving(false); }
  }
  return <div className="model-selector">
    <label htmlFor="chat-model">对话模型</label>
    <select id="chat-model" value={modelId} disabled={running || saving || !modelId}
      onChange={event => void change(event.target.value)}>
      {!modelId && <option value="">加载中…</option>}
      {catalog?.models.map(model => <option key={model.id} value={model.id} disabled={!model.configured}>
        {model.name}{model.configured ? "" : "（未配置）"}
      </option>)}
    </select>
    {saving && <span role="status">正在切换…</span>}
    {error && <span role="alert">{error}</span>}
  </div>;
}
