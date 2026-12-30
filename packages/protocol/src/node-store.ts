import { PRIMITIVE_BY_TAG } from "./primitives.js";
import type { PatchOp, PropValue } from "./types.js";
import { FORBIDDEN_STATE_KEYS } from "./validators.js";

export interface VirtualElementNode {
  readonly kind: "element";
  readonly id: number;
  readonly type: string;
  readonly props: Record<string, PropValue>;
  readonly children: number[];
  parentId: number | null;
}

export interface VirtualTextNode {
  readonly kind: "text";
  readonly id: number;
  text: string;
  parentId: number | null;
}

export type VirtualNode = VirtualElementNode | VirtualTextNode;

export interface MessageSegment {
  readonly index: number;
  readonly nodeIds: readonly number[];
}

const MAX_VIRTUAL_NODES = 10_000;

export class VirtualNodeStore {
  private nodes = new Map<number, VirtualNode>();
  private roots: number[] = [];
  private _generation = -1;

  get generation(): number {
    return this._generation;
  }

  get rootIds(): readonly number[] {
    return this.roots;
  }

  /**
   * Partitions top-level nodes into non-empty segments separated by `<MessageBreak />` (`message-break`).
   * Unwraps a transparent single root container (`col` or `card(variant="clear")`) when it directly
   * carries top-level `message-break` markers, and omits leading, trailing, consecutive, or whitespace-only
   * empty segments (including mid-stream trailing breaks).
   */
  getMessageSegments(): readonly MessageSegment[] {
    if (this.roots.length === 0) return [];
    let topLevel: readonly number[] = this.roots;
    if (topLevel.length === 1 && this.hasDirectTransparentMessageBreak(topLevel[0]!, 0)) {
      let depth = 0;
      while (topLevel.length === 1 && depth < 4) {
        const el = this.nodes.get(topLevel[0]!);
        if (!el || el.kind !== "element") break;
        if (!this.isTransparentContainer(el) || !this.hasDirectTransparentMessageBreak(el.id, 0)) break;
        topLevel = el.children;
        depth += 1;
      }
    }

    const segments: MessageSegment[] = [];
    const segmented = topLevel.some(id => {
      const n = this.nodes.get(id);
      return n?.kind === "element" && n.type === "message-break";
    });
    let current: number[] = [];
    const flush = () => {
      if (current.some((cid) => !this.isEmptySegmentNode(cid, 0, segmented))) {
        segments.push({ index: segments.length, nodeIds: current });
      }
      current = [];
    };
    for (const id of topLevel) {
      const node = this.nodes.get(id);
      if (node && node.kind === "element" && node.type === "message-break") {
        flush();
      } else {
        current.push(id);
      }
    }
    flush();
    return segments;
  }

  private isTransparentContainer(node: VirtualElementNode): boolean {
    if (node.type === "card") return node.props.variant === "clear";
    if (node.type !== "col") return false;
    return (
      (node.props.surface === undefined || node.props.surface === "clear") &&
      (node.props.border === undefined || node.props.border === "none") &&
      (node.props.padding === undefined || node.props.padding === "none") &&
      (node.props.radius === undefined || node.props.radius === "none")
    );
  }

  private hasDirectTransparentMessageBreak(id: number, depth: number): boolean {
    if (depth > 4) return false;
    const node = this.nodes.get(id);
    if (!node || node.kind !== "element" || !this.isTransparentContainer(node)) return false;
    if (
      node.children.some((cid) => {
        const child = this.nodes.get(cid);
        return child?.kind === "element" && child.type === "message-break";
      })
    ) {
      return true;
    }
    return node.children.length === 1 && this.hasDirectTransparentMessageBreak(node.children[0]!, depth + 1);
  }

  private isEmptySegmentNode(id: number, depth: number, segmented = true): boolean {
    if (depth > 64) return false;
    const node = this.nodes.get(id);
    if (!node) return true;
    if (node.kind === "text") return node.text.trim().length === 0;
    // A standalone empty control can reserve layout. Only suppress empty
    // container groups when the author requested separate message bubbles.
    if (!segmented && node.type !== "markdown") return false;
    if (node.type === "message-break" || node.type === "spacer") return true;
    if (node.type === "col" || node.type === "row" || node.type === "grid" ||
        (node.type === "card" && node.props.variant === "clear")) {
      return node.children.every(child => this.isEmptySegmentNode(child,depth+1));
    }
    if (["markdown","title","text","badge"].includes(node.type)) {
      const propText = typeof node.props.children === "string" ? node.props.children : "";
      return !propText.trim() && node.children.every(child => this.isEmptySegmentNode(child,depth+1));
    }
    return false;
  }

  getNode(id: number): VirtualNode | undefined {
    return this.nodes.get(id);
  }

  get nodeCount(): number {
    return this.nodes.size;
  }

  reset(): void {
    this.nodes.clear();
    this.roots = [];
    this._generation = -1;
  }

  /**
   * Applies incremental ops. Returns false if `generation` is stale (out-of-order drop).
   */
  apply(ops: readonly PatchOp[], generation: number): boolean {
    if (generation < this._generation) {
      return false;
    }
    this._generation = generation;

    for (const op of ops) {
      switch (op[0]) {
        case 1: {
          const [, id, type] = op;
          if (this.nodes.has(id)) {
            this.destroySubtree(id);
          } else if (this.nodes.size >= MAX_VIRTUAL_NODES) {
            break;
          }
          this.nodes.set(id, {
            kind: "element",
            id,
            type,
            props: {},
            children: [],
            parentId: null,
          });
          break;
        }
        case 2: {
          const [, id, text] = op;
          if (this.nodes.has(id)) {
            this.destroySubtree(id);
          } else if (this.nodes.size >= MAX_VIRTUAL_NODES) {
            break;
          }
          this.nodes.set(id, {
            kind: "text",
            id,
            text,
            parentId: null,
          });
          break;
        }
        case 3: {
          const [, id] = op;
          this.destroySubtree(id);
          break;
        }
        case 4: {
          const [, id, parentId, index] = op;
          const node = this.nodes.get(id);
          if (!node) break;
          if (parentId !== 0) {
            if (parentId === id || this.isAncestorOf(id, parentId)) break;
            const parent = this.nodes.get(parentId);
            if (!parent || parent.kind !== "element") break;
            this.detachFromParent(node);
            node.parentId = parentId;
            const clamped = Math.max(0, Math.min(index, parent.children.length));
            parent.children.splice(clamped, 0, id);
          } else {
            this.detachFromParent(node);
            node.parentId = 0;
            const clamped = Math.max(0, Math.min(index, this.roots.length));
            this.roots.splice(clamped, 0, id);
          }
          break;
        }
        case 5: {
          const [, id, propName, value] = op;
          if (FORBIDDEN_STATE_KEYS.has(propName)) break;
          const node = this.nodes.get(id);
          if (node && node.kind === "element") {
            if (value === null) {
              delete node.props[propName];
            } else {
              node.props[propName] = value;
            }
          }
          break;
        }
        case 6: {
          const [, id, text] = op;
          const node = this.nodes.get(id);
          if (node && node.kind === "text") {
            node.text = text;
          }
          break;
        }
      }
    }
    return true;
  }

  private detachFromParent(node: VirtualNode): void {
    if (node.parentId === null) return;
    if (node.parentId === 0) {
      const idx = this.roots.indexOf(node.id);
      if (idx !== -1) this.roots.splice(idx, 1);
    } else {
      const oldParent = this.nodes.get(node.parentId);
      if (oldParent && oldParent.kind === "element") {
        const idx = oldParent.children.indexOf(node.id);
        if (idx !== -1) oldParent.children.splice(idx, 1);
      }
    }
    node.parentId = null;
  }

  private isAncestorOf(candidateAncestorId: number, nodeId: number): boolean {
    const visited = new Set<number>();
    let cur: number | null = nodeId;
    while (cur !== null && cur !== 0) {
      if (cur === candidateAncestorId) return true;
      if (visited.has(cur)) return true;
      visited.add(cur);
      cur = this.nodes.get(cur)?.parentId ?? null;
    }
    return false;
  }

  private destroySubtree(id: number, visited: Set<number> = new Set()): void {
    if (visited.has(id)) return;
    visited.add(id);
    const node = this.nodes.get(id);
    if (!node) return;
    this.detachFromParent(node);
    if (node.kind === "element") {
      for (const childId of [...node.children]) {
        this.destroySubtree(childId, visited);
      }
      node.children.length = 0;
    }
    this.nodes.delete(id);
  }

  findElementsByType(type: string): VirtualElementNode[] {
    const results: VirtualElementNode[] = [];
    for (const node of this.nodes.values()) {
      if (node.kind === "element" && node.type === type) {
        results.push(node);
      }
    }
    return results;
  }

  collectPlainText(nodeId: number, visited: Set<number> = new Set()): string {
    if (visited.has(nodeId)) return "";
    visited.add(nodeId);
    const node = this.nodes.get(nodeId);
    if (!node) return "";
    if (node.kind === "text") return node.text;
    return node.children.map((c) => this.collectPlainText(c, visited)).join("");
  }

  exportMarkdown(): string {
    const visited = new Set<number>();
    const parts = this.roots
      .map((id) => this.renderMarkdownNode(id, visited))
      .filter((s) => s.trim().length > 0);
    return parts.join("\n\n").trim();
  }

  private renderMarkdownNode(id: number, visited: Set<number> = new Set()): string {
    if (visited.has(id)) return "";
    visited.add(id);
    const node = this.nodes.get(id);
    if (!node) return "";
    if (node.kind === "text") return node.text;

    const spec = PRIMITIVE_BY_TAG.get(node.type);
    const semantics = spec?.copySemantics ?? "block_join";
    const childParts = () =>
      node.children
        .map((c) => this.renderMarkdownNode(c, visited))
        .filter((s) => s.trim().length > 0);

    switch (semantics) {
      case "omit":
        return "";
      case "inline_join":
        return childParts().join(" ");
      case "block_join":
        return childParts().join("\n\n");
      case "transparent":
        return childParts().join(" ");
      case "heading": {
        const levelRaw = typeof node.props.level === "number" ? node.props.level : 2;
        const level = Math.max(1, Math.min(3, Math.round(levelRaw)));
        const text = childParts().join("").trim();
        return text ? `${"#".repeat(level)} ${text}` : "";
      }
      case "text": {
        const text = node.children
          .map((c) => this.renderMarkdownNode(c, visited))
          .join("")
          .trim();
        if (!text) return "";
        let out = text;
        if (node.props.lineThrough === true) out = `~~${out}~~`;
        if (node.props.italic === true) out = `*${out}*`;
        if (node.props.strong === true) out = `**${out}**`;
        return out;
      }
      case "badge": {
        const text = childParts().join("").trim();
        return text ? `[${text}]` : "";
      }
      case "markdown_raw": {
        const propText = typeof node.props.children === "string" ? node.props.children : "";
        return (propText || childParts().join("")).trim();
      }
      case "label_omit_decorative": {
        const rawLabel = typeof node.props.label === "string" ? node.props.label.trim() : "";
        return rawLabel || childParts().join(" ").trim();
      }
      case "input_value": {
        const val =
          typeof node.props.value === "string"
            ? node.props.value
            : typeof node.props.defaultValue === "string"
              ? node.props.defaultValue
              : "";
        return val.trim();
      }
      case "checkbox_task": {
        const checked =
          typeof node.props.checked === "boolean"
            ? node.props.checked
            : node.props.defaultChecked === true;
        const label = typeof node.props.label === "string" ? node.props.label : childParts().join("");
        return `- [${checked ? "x" : " "}] ${label.trim()}`;
      }
      case "selected_option": {
        const val =
          typeof node.props.value === "string"
            ? node.props.value
            : typeof node.props.defaultValue === "string"
              ? node.props.defaultValue
              : "";
        if (!val) return "";
        const opts = Array.isArray(node.props.options) ? node.props.options : [];
        for (const opt of opts) {
          if (typeof opt === "object" && opt !== null && !Array.isArray(opt)) {
            const rec = opt as Record<string, PropValue>;
            if (rec.value === val && typeof rec.label === "string") {
              return rec.label;
            }
          }
        }
        return val;
      }
      case "slider_value": {
        const val =
          typeof node.props.value === "number"
            ? node.props.value
            : typeof node.props.defaultValue === "number"
              ? node.props.defaultValue
              : null;
        return val === null ? "" : String(val);
      }
      case "markdown_table": {
        const cols = Array.isArray(node.props.columns) ? node.props.columns : [];
        const rows = Array.isArray(node.props.rows) ? node.props.rows : [];
        const parsedCols = cols
          .filter((c): c is Record<string, PropValue> => typeof c === "object" && c !== null && !Array.isArray(c))
          .map((c) => ({
            key: typeof c.key === "string" ? c.key : "",
            label: typeof c.label === "string" ? c.label : typeof c.key === "string" ? c.key : "",
          }))
          .filter((c) => c.key.length > 0);
        if (parsedCols.length === 0) return "";
        const escapeCell = (raw: string): string =>
          raw.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
        const header = `| ${parsedCols.map((c) => escapeCell(c.label)).join(" | ")} |`;
        const sep = `| ${parsedCols.map(() => "---").join(" | ")} |`;
        const lines = [header, sep];
        for (const row of rows) {
          if (typeof row === "object" && row !== null && !Array.isArray(row)) {
            const rec = row as Record<string, PropValue>;
            const cells = parsedCols.map((c) => {
              const v = rec[c.key];
              return v === null || v === undefined ? "" : escapeCell(String(v));
            });
            lines.push(`| ${cells.join(" | ")} |`);
          }
        }
        if (lines.length === 2 && typeof node.props.emptyLabel === "string" && node.props.emptyLabel.trim()) {
          return `${lines.join("\n")}\n\n${node.props.emptyLabel.trim()}`;
        }
        return lines.join("\n");
      }
      case "image_alt": {
        const alt = typeof node.props.alt === "string" ? node.props.alt.trim() : "";
        if (alt) return `![${alt}]`;
        if (node.type === "svg") {
          const svgText = this.collectPlainText(id, new Set()).trim();
          if (svgText) return svgText;
        }
        return "";
      }
      case "chart_summary": {
        const series = Array.isArray(node.props.series) ? node.props.series : [];
        const labels = series
          .filter((s): s is Record<string, PropValue> => typeof s === "object" && s !== null && !Array.isArray(s))
          .map((s) => (typeof s.label === "string" ? s.label : typeof s.dataKey === "string" ? s.dataKey : ""))
          .filter(Boolean);
        return labels.length > 0 ? `Chart: ${labels.join(", ")}` : "Chart";
      }
      case "map_markers": {
        const markers = Array.isArray(node.props.markers) ? node.props.markers : [];
        const titles = markers
          .filter((m): m is Record<string, PropValue> => typeof m === "object" && m !== null && !Array.isArray(m))
          .map((m) => (typeof m.title === "string" ? `- ${m.title}` : ""))
          .filter(Boolean);
        return titles.join("\n") || (Array.isArray(node.props.routes) && node.props.routes.length ? "Map" : "");
      }
      case "math_raw": {
        const val = typeof node.props.value === "string" ? node.props.value.trim() : "";
        if (!val) return "";
        return node.props.block === true ? `$$\n${val}\n$$` : `$${val}$`;
      }
    }
  }
}
