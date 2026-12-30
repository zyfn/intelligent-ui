import { useRef, useState } from "react";

export function MessageActions({ content, source = "" }: { content: string; source?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copyStatus, setCopyStatus] = useState("");

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("已复制");
    } catch {
      setCopyStatus("复制失败，请选中文字复制");
    }
  }

  return <div className="message-actions">
    <button type="button" onClick={() => void copy(content)}>复制消息</button>
    {source && <details className="message-actions-menu">
      <summary aria-label="更多消息操作">···</summary>
      <div><button type="button" onClick={(event) => {
        event.currentTarget.closest("details")?.removeAttribute("open");
        dialog.current?.showModal();
      }}>查看 MDX 源码</button></div>
    </details>}
    <span role="status">{copyStatus}</span>
    {source && <dialog ref={dialog} className="message-source-dialog" aria-label="MDX 源码" onClick={(event) => {
      if (event.target === event.currentTarget) dialog.current?.close();
    }}>
      <header><strong>MDX 源码</strong><div>
        <button type="button" onClick={() => void copy(source)}>复制源码</button>
        <button type="button" onClick={() => dialog.current?.close()}>关闭</button>
      </div></header>
      <pre tabIndex={0}><code>{source}</code></pre>
    </dialog>}
  </div>;
}
