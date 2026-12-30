import {
  isCallbackHandle,
  validateActionEnvelope,
  type ActionEnvelope,
  type PropValue,
  type VirtualElementNode,
} from "@intelligent-ui/protocol";
import { resolveSemanticColor, type WebThemeTokens } from "../core/index.js";
import type { VNodeCreateElement } from "./chart-table.js";
import { resolveUrl } from "./html-serializer.js";

function str(v: PropValue | undefined, fallback = ""): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return fallback;
}

function num(v: PropValue | undefined, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function bool(v: PropValue | undefined, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

// ---------------------------------------------------------------------------
// 1. Native Web LaTeX Math Parser & Typesetter (1:1 parity with Swift MathParser)
// ---------------------------------------------------------------------------

type Accent = "bar" | "vector" | "hat" | "underline" | "dot" | "ddot";

const accents: Record<string, Accent> = {
  bar: "bar", overline: "bar", vec: "vector", overrightarrow: "vector", widehat: "hat",
  hat: "hat", underline: "underline", dot: "dot", ddot: "ddot",
};

type WebMathNode =
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "seq"; readonly children: readonly WebMathNode[]; readonly accent?: Accent }
  | { readonly kind: "frac"; readonly num: WebMathNode; readonly den: WebMathNode }
  | { readonly kind: "sqrt"; readonly inner: WebMathNode; readonly index?: WebMathNode }
  | { readonly kind: "script"; readonly base: WebMathNode; readonly sup?: WebMathNode; readonly sub?: WebMathNode };

const LATEX_SYMBOLS: Readonly<Record<string, string>> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
  zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ",
  mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ",
  upsilon: "υ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
  Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  pm: "±", mp: "∓", times: "×", div: "÷", cdot: "·",
  le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡",
  infty: "∞", sum: "∑", prod: "∏", int: "∫", partial: "∂", nabla: "∇",
  to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐", iff: "⇔",
  in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", cup: "∪", cap: "∩",
  forall: "∀", exists: "∃", neg: "¬", land: "∧", lor: "∨",
  dots: "…", ldots: "…", cdots: "⋯", deg: "°", percent: "%",
  quad: "\u2001", qquad: "\u2001\u2001", ",": "\u2009", ";": "\u2005", " ": " ",
};

export function parseMathLatex(raw: string): WebMathNode {
  const input = raw.trim();
  let pos = 0;

  const skipSpaces = () => {
    while (pos < input.length && /\s/.test(input[pos]!)) pos++;
  };

  let depth = 0;
  const parseGroup = (): WebMathNode => {
    if (depth >= 48) { pos = input.length; return { kind: "text", value: "…" }; }
    depth++;
    try { return readArgument(); } finally { depth--; }
  };

  const readArgument = (): WebMathNode => {
    skipSpaces();
    if (pos >= input.length) return { kind: "text", value: "" };
    if (input[pos] === "{") {
      pos++;
      const node = parseSequence("}");
      if (pos < input.length && input[pos] === "}") pos++;
      return node;
    }
    return parseAtom();
  };

  const parseCommand = (): WebMathNode => {
    pos++; // skip '\'
    if (pos >= input.length) return { kind: "text", value: "" };
    if (!/[A-Za-z]/.test(input[pos]!)) {
      const ch = input[pos++]!;
      return { kind: "text", value: LATEX_SYMBOLS[ch] ?? ch };
    }
    const start = pos;
    while (pos < input.length && /[A-Za-z]/.test(input[pos]!)) pos++;
    const cmd = input.slice(start, pos);

    if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
      const numerator = parseGroup();
      const denominator = parseGroup();
      return { kind: "frac", num: numerator, den: denominator };
    }
    if (Object.hasOwn(accents, cmd)) {
      return { kind: "seq", accent: accents[cmd]!, children: [parseGroup()] };
    }
    if (cmd === "sqrt") {
      skipSpaces();
      let index: WebMathNode | undefined;
      if (input[pos] === "[") {
        const close = input.indexOf("]",pos+1);
        if (close >= 0) {
          index = {kind:"text", value: input.slice(pos+1,close)};
          pos=close+1;
        }
      }
      return { kind: "sqrt", inner: parseGroup(), ...(index ? { index } : {}) };
    }
    if (cmd === "text" || cmd === "operatorname" || cmd === "textbf" || cmd === "textit") {
      skipSpaces();
      const literal = /^\{([^{}\\]*)\}/.exec(input.slice(pos));
      if (literal) {
        pos += literal[0].length;
        return { kind: "text", value: literal[1]! };
      }
      return parseGroup();
    }
    if (cmd === "mathrm" || cmd === "mathbf") {
      return parseGroup();
    }
    if (cmd === "left" || cmd === "right") {
      skipSpaces();
      const delim = input[pos];
      if (!delim) return { kind: "text", value: "" };
      if (delim === "\\") {
        pos++;
        if (pos >= input.length) return { kind: "text", value: "" };
        if (!/[A-Za-z]/.test(input[pos]!)) {
          const esc = input[pos++]!;
          return { kind: "text", value: esc === "|" ? "‖" : esc };
        }
        const dStart = pos;
        while (pos < input.length && /[A-Za-z]/.test(input[pos]!)) pos++;
        const dCmd = input.slice(dStart, pos);
        const namedDelims: Record<string, string> = {
          langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋",
          lceil: "⌈", rceil: "⌉", lbrace: "{", rbrace: "}", vert: "|", Vert: "‖",
        };
        return { kind: "text", value: namedDelims[dCmd] ?? LATEX_SYMBOLS[dCmd] ?? "" };
      }
      pos++;
      return { kind: "text", value: delim === "." ? "" : delim };
    }
    if (Object.prototype.hasOwnProperty.call(LATEX_SYMBOLS, cmd)) {
      return { kind: "text", value: LATEX_SYMBOLS[cmd]! };
    }
    return { kind: "text", value: cmd };
  };

  const parseAtom = (): WebMathNode => {
    skipSpaces();
    if (pos >= input.length) return { kind: "text", value: "" };
    const ch = input[pos]!;
    if (ch === "{") return parseGroup();
    if (ch === "\\") return parseCommand();
    pos++;
    return { kind: "text", value: ch === "-" ? "−" : ch };
  };

  const parseSequence = (stopChar?: string): WebMathNode => {
    const items: WebMathNode[] = [];
    let guard = 0;
    while (pos < input.length && guard++ < 2048) {
      if (stopChar && input[pos] === stopChar) break;
      if (/\s/.test(input[pos]!)) {
        pos++;
        continue;
      }
      let base = parseAtom();
      let sup: WebMathNode | undefined;
      let sub: WebMathNode | undefined;
      while (pos < input.length) {
        skipSpaces();
        if (input[pos] === "^" && !sup) {
          pos++;
          sup = parseGroup();
        } else if (input[pos] === "_" && !sub) {
          pos++;
          sub = parseGroup();
        } else {
          break;
        }
      }
      if (sup || sub) {
        base = { kind: "script", base, ...(sup ? { sup } : {}), ...(sub ? { sub } : {}) };
      }
      items.push(base);
    }
    if (items.length === 0) return { kind: "text", value: "" };
    if (items.length === 1) return items[0]!;
    return { kind: "seq", children: items };
  };

  return parseSequence();
}

function spacedToken(nodes: readonly WebMathNode[], index: number): string | undefined {
  const item = nodes[index];
  if (item?.kind !== "text" || item.value.length !== 1 || !"=≈≠≤≥<>±∓×÷→⇔+−".includes(item.value)) return;
  if (item.value === "−" || item.value === "+") {
    const prev = nodes[index - 1];
    const prior = nodes[index - 2];
    if (!prev || (prev.kind === "text" && "=≈≠≤≥<>±∓×÷→⇔+−([{,;:·/".includes(prev.value))) return;
    if (prev.kind === "text" && /^[Ee]$/.test(prev.value) && prior?.kind === "text" && /\d$/.test(prior.value)) return;
  }
  return "\u2009" + item.value + "\u2009";
}

function renderMathAst<TNode>(
  node: WebMathNode,
  isBlock: boolean,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens,
  path: string
): TNode | string {
  switch (node.kind) {
    case "text":
      return node.value;
    case "seq":
      if (node.accent && node.children[0]) {
        const upper = node.accent !== "underline";
        const mark = { bar:"", underline:"", vector:"→", hat:"ˆ", dot:"˙", ddot:"¨" }[node.accent];
        const rule = "1px solid currentColor";
        return h("span", {
            key:path,"data-math-node":node.accent,
            style:{display:"inline-flex",alignItems:"center",position:"relative",lineHeight:1.1,
              borderTop:upper&&!mark?rule:undefined,borderBottom:!upper?rule:undefined,
              paddingTop:mark?"0.22em":undefined},
          },
          mark ? h("span",{"aria-hidden":true,style:{
              position:"absolute",top:"-0.39em",left:"50%",transform:"translateX(-50%)",fontSize:"0.84em",
            }},mark):null,
          renderMathAst(node.children[0], isBlock, h, tokens, path+"-a"));
      }
      return h(
        "span",
        { key: path, style: { display: "inline-flex", alignItems: "center", whiteSpace: "nowrap", verticalAlign: "middle", gap: "1px" } },
        ...node.children.map((c, i) => spacedToken(node.children, i) ?? renderMathAst(c, isBlock, h, tokens, `${path}-${i}`))
      );
    case "frac":
      return h(
        "span",
        {
          key: path,
          "data-math-node": "frac",
          style: {
            display: "inline-flex",
            flexDirection: "column",
            alignItems: "stretch", textAlign:"center",
            verticalAlign: "middle",
            margin: "0 3px",
            lineHeight: 1.15,
            fontSize: isBlock ? "0.92em" : "0.85em",
          },
        },
        h("span", { style: { padding: "0 4px 2px", borderBottom: `1px solid ${tokens.textPrimary}` } }, renderMathAst(node.num, false, h, tokens, `${path}-n`)),
        h("span", { style: { padding: "2px 4px 0" } }, renderMathAst(node.den, false, h, tokens, `${path}-d`))
      );
    case "sqrt":
      return h(
        "span",
        {
          key: path,
          "data-math-node": "sqrt",
          style: { display: "inline-flex", alignItems: "stretch", verticalAlign: "middle" },
        },
        node.index ? h("sup",{style:{fontSize:"0.6em"}},renderMathAst(node.index,false,h,tokens,path+"-idx")) : null,
        h("span", { style: { marginRight: "1px",alignSelf:"center" } }, "√"),
        h("span", { style: { borderTop: `1px solid ${tokens.textPrimary}`, padding: "0 2px" } }, renderMathAst(node.inner, false, h, tokens, `${path}-r`))
      );
    case "script":
      if(node.sub && node.sup) {
        return h("span",{key:path,style:{display:"inline-flex",alignItems:"center"}},
            renderMathAst(node.base,isBlock,h,tokens,path+"-b"),
            h("span",{style:{display:"inline-flex",flexDirection:"column",alignItems:"start",fontSize:"0.72em",lineHeight:"1.1"}},
              h("sup", {style:{fontSize:"inherit"}},renderMathAst(node.sup,false,h,tokens,path+"-sup")),
              h("sub", {style:{fontSize:"inherit"}},renderMathAst(node.sub,false,h,tokens,path+"-sub"))));
      }
      return h(
        "span",
        { key: path, style: { display: "inline-flex", alignItems: "baseline" } },
        renderMathAst(node.base, isBlock, h, tokens, `${path}-b`),
        node.sub
          ? h("sub", { style: { fontSize: "0.72em", lineHeight: 0 } }, renderMathAst(node.sub, false, h, tokens, `${path}-sub`))
          : null,
        node.sup
          ? h("sup", { style: { fontSize: "0.72em", lineHeight: 0 } }, renderMathAst(node.sup, false, h, tokens, `${path}-sup`))
          : null
      );
  }
}

export function renderMathElement<TNode>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens
): TNode {
  const raw = str(el.props.value).trim();
  const isBlock = bool(el.props.block, false);
  const ast = parseMathLatex(raw);
  const rendered = renderMathAst(ast, isBlock, h, tokens, `${key}-m`);
  const mathFont = '"KaTeX_Main", "STIX Two Math", "Cambria Math", Georgia, serif';

  if (isBlock) {
    return h(
      "div",
      {
        key,
        "data-iui": "math",
        "data-block": "true",
        role: "math",
        "aria-label": raw,
        style: {
          width: "100%",
          boxSizing: "border-box",
          overflowX: "auto",
          padding: `${tokens.spacing.md}px 4px`,
          whiteSpace: "nowrap",
          textAlign: "center",
          fontFamily: mathFont,
          fontSize: `${Math.round(tokens.bodySize * 1.15)}px`,
          color: tokens.textPrimary,
        },
      },
      rendered
    );
  }

  return h(
    "span",
    {
      key,
      "data-iui": "math",
      "data-block": "false",
      role: "math",
      "aria-label": raw,
      style: {
        fontFamily: mathFont,
        fontSize: `${tokens.bodySize}px`,
        color: tokens.textPrimary,
      },
    },
    rendered
  );
}

// ---------------------------------------------------------------------------
// 2. Production-Grade Vector Map Canvas & POI Strip (Zero External Tile Keys)
// ---------------------------------------------------------------------------

interface MapMarkerSpec {
  readonly id: string;
  readonly lat: number;
  readonly lng: number;
  readonly title: string;
  readonly subtitle: string;
  readonly group: string;
  readonly imageUrl: string;
  readonly url: string;
}

interface MapRouteSpec {
  readonly mode: string;
  readonly color: string;
  readonly points: readonly (readonly [number, number])[];
}

export function renderMapElement<TNode>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<TNode>,
  tokens: WebThemeTokens,
  onCallback?: (callbackId: number, args: readonly PropValue[]) => void,
  emitInteractiveAttributes = false,
  onAction?: (action: ActionEnvelope) => void,
  baseUrl?: string,
): TNode {
  const crs = str(el.props.crs, "gcj02");
  const markerClickCb = isCallbackHandle(el.props.onMarkerClick) ? el.props.onMarkerClick.$cb : undefined;
  const rawMarkers = Array.isArray(el.props.markers) ? (el.props.markers as Record<string, PropValue>[]) : [];
  const validPoint = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const markers: MapMarkerSpec[] = rawMarkers
    .filter((m) => m && typeof m === "object")
    .map((m, idx) => ({
      id: str(m.id, `pin-${idx + 1}`),
      lat: num(m.lat ?? m.latitude, NaN),
      lng: num(m.lng ?? m.lon ?? m.longitude, NaN),
      title: str(m.title, str(m.id, `Pin ${idx + 1}`)),
      subtitle: str(m.subtitle),
      group: str(m.group),
      imageUrl: resolveUrl(str(m.imageUrl, str(m.image)), baseUrl) ?? "",
      url: resolveUrl(str(m.url), baseUrl) ?? "",
    }))
    .filter((m) => validPoint(m.lat, m.lng));

  const SEMANTIC_ROUTE_COLORS = new Set(["primary", "danger", "warning", "success", "info", "discovery", "highlight", "secondary", "tertiary"]);
  const resolveRouteColor = (raw: string): string => {
    if (!raw) return tokens.textPrimary;
    const lower = raw.toLowerCase();
    if (SEMANTIC_ROUTE_COLORS.has(lower)) {
      return lower === "primary" ? tokens.accentColor : resolveSemanticColor(lower, tokens);
    }
    if (/^(?:#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})|rgba?\(\s*[\d.%\s,/]+\))$/i.test(raw)) {
      return raw;
    }
    return tokens.textPrimary;
  };

  const rawRoutes = Array.isArray(el.props.routes) ? (el.props.routes as Record<string, PropValue>[]) : [];
  const routes: MapRouteSpec[] = rawRoutes
    .filter((r) => r && typeof r === "object")
    .map((r) => {
      const rawPts = Array.isArray(r.points)
        ? r.points
        : markers.filter((m) => !r.group || m.group === r.group).map((m) => [m.lat, m.lng]);
      const pts: Array<[number, number]> = [];
      for (const p of rawPts) {
        if (Array.isArray(p) && p.length >= 2) {
          const la = num(p[0], NaN);
          const ln = num(p[1], NaN);
          if (validPoint(la, ln)) pts.push([la, ln]);
        } else if (p && typeof p === "object" && !Array.isArray(p)) {
          const po = p as Record<string, PropValue>;
          const la = num(po.lat ?? po.latitude, NaN);
          const ln = num(po.lng ?? po.lon ?? po.longitude, NaN);
          if (validPoint(la, ln)) pts.push([la, ln]);
        }
      }
      const mode = str(r.mode, "line");
      const color = resolveRouteColor(str(r.color).trim());
      return { mode, color, points: pts.length === rawPts.length ? pts : [] };
    })
    .filter((r) => r.points.length >= 2);

  const explicitCenter = Array.isArray(el.props.center) && el.props.center.length >= 2
    ? [num(el.props.center[0], NaN), num(el.props.center[1], NaN)] as [number, number]
    : null;
  const hasCenter = Boolean(explicitCenter && validPoint(explicitCenter[0], explicitCenter[1]));

  const allPts: Array<[number, number]> = [
    ...markers.map((m): [number, number] => [m.lat, m.lng]),
    ...routes.flatMap((r) => r.points.map((p): [number, number] => [p[0], p[1]])),
    ...(markers.length === 0 && routes.length === 0 && hasCenter && explicitCenter ? [explicitCenter] : []),
  ];

  const W = 360;
  const H = 200;
  const PAD = 34;

  let project = (_lat: number, _lng: number): [number, number] => [W / 2, H / 2];
  if (allPts.length > 0) {
    const lats = allPts.map((p) => p[0]);
    const lngs = allPts.map((p) => p[1]).sort((a, b) => a - b);
    const minLat = lats.reduce((a, b) => Math.min(a, b));
    const maxLat = lats.reduce((a, b) => Math.max(a, b));
    // Exclude the largest empty longitude arc, including one across ±180°.
    let minLng = lngs[0]!,
      maxLng = lngs[lngs.length - 1]!;
    let gap = 360 - (maxLng - minLng);
    for (let i = 1; i < lngs.length; i++) {
      const delta = lngs[i]! - lngs[i - 1]!;
      if (delta > gap) {
        gap = delta;
        minLng = lngs[i]!;
        maxLng = lngs[i - 1]! + 360;
      }
    }
    const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const cosLat = Math.max(0.25, Math.cos(midLatRad));
    const spanLng = Math.max(0.004, (maxLng - minLng) * cosLat);
    const spanLat = Math.max(0.004, maxLat - minLat);
    const scale = Math.min((W - PAD * 2) / spanLng, (H - PAD * 2) / spanLat);
    const cx = ((minLng + maxLng) / 2) * cosLat;
    const cy = (minLat + maxLat) / 2;
    project = (lat: number, lng: number) => [
      W / 2 + ((lng < minLng ? lng + 360 : lng) * cosLat - cx) * scale,
      H / 2 - (lat - cy) * scale,
    ];
  }

  const gridLines: TNode[] = [];
  for (let gx = 45; gx < W; gx += 45) {
    gridLines.push(
      h("line", {
        key: `gx-${gx}`,
        x1: gx,
        y1: 0,
        x2: gx,
        y2: H,
        stroke: tokens.separatorColor,
        strokeWidth: 0.75,
        opacity: 0.55,
      }),
    );
  }
  for (let gy = 40; gy < H; gy += 40) {
    gridLines.push(
      h("line", {
        key: `gy-${gy}`,
        x1: 0,
        y1: gy,
        x2: W,
        y2: gy,
        stroke: tokens.separatorColor,
        strokeWidth: 0.75,
        opacity: 0.55,
      }),
    );
  }

  const routeNodes = routes.map((r, rIdx) => {
    const ptsAttr = r.points
      .map(([la, ln]) => {
        const [x, y] = project(la, ln);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
    return h("polyline", {
      key: `rt-${rIdx}`,
      points: ptsAttr,
      fill: "none",
      stroke: r.color,
      strokeWidth: 2.6,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      strokeDasharray: r.mode === "walking" || !markers.length ? "5 5" : undefined,
      opacity: 0.9,
    });
  });

  // Group only the drawing. Keep every original marker in the ordered
  // keyboard-accessible list, even if multiple rooms share one coordinate.
  const pins: { x: number; y: number; indices: number[] }[] = [];
  const standalone = !markers.length;
  const marks = standalone
    ? routes.flatMap(({ points }) =>
        [points[0]!, points[points.length - 1]!].map(([lat, lng], index) => ({
          lat,
          lng,
          title: index === 0 ? "Start" : "End",
        })),
      )
    : markers;
  marks.forEach((m, i) => {
    const [x, y] = project(m.lat, m.lng);
    const nearby = pins.find((other) => Math.hypot(other.x - x, other.y - y) < 36);
    if (nearby) nearby.indices.push(i);
    else pins.push({ x, y, indices: [i] });
  });
  const pinNodes = pins.map(({ x, y, indices }) => {
    const order = indices.map((i) => i + 1);
    const names = indices.map((i) => marks[i]!.title);
    const title = (standalone ? [...new Set(names)] : names).join(" · ");
    const active = standalone ? indices.some((i) => i % 2 === 0) : indices[0] === 0;
    const terminal = [...new Set(indices.map((i) => (i % 2 ? "B" : "A")))].sort().join("·");
    const number = standalone ? terminal : order.length > 3 ? order[0] + " +" + (order.length - 1) : order.join(" · ");
    const name = marks[indices[0]!]!.title;
    const fill = active ? tokens.accentColor : tokens.cardSurface;
    const firstMarkerId = !standalone ? markers[indices[0]!]!.id : undefined;
    const pinClickable = Boolean(firstMarkerId && markerClickCb !== undefined);
    return h(
      "g",
      {
        key: "pin-" + indices[0],
        ...(standalone
          ? { "data-endpoint": terminal }
          : {
              "data-stops": order.join(","),
              "data-marker-id": firstMarkerId,
            }),
        ...(pinClickable
          ? {
              role: "button",
              tabIndex: 0,
              style: { cursor: "pointer" },
              onClick: (ev?: { stopPropagation?: () => void }) => {
                ev?.stopPropagation?.();
                onCallback?.(markerClickCb!, [firstMarkerId!]);
              },
            }
          : {}),
        "aria-label": title,
      },
      h("title", {}, title),
      h("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: Math.max(11, number.length * 3), fill, stroke: tokens.accentColor, strokeWidth: 2 }),
      h("text", {
        x: x.toFixed(1), y: (y + 3.5).toFixed(1), textAnchor: "middle",
        fill: active ? tokens.onAccentColor : tokens.textPrimary, fontSize: 10, fontWeight: 700,
      }, number),
      standalone ? null : h("text", {
        x: x.toFixed(1), y: (y + 23).toFixed(1), textAnchor: "middle",
        fill: tokens.textPrimary, fontSize: 9.5, fontWeight: 600,
      }, name.length > 16 ? name.slice(0, 15) + "…" : name),
    );
  });

  const mapSvg = h(
    "svg",
    {
      viewBox: `0 0 ${W} ${H}`,
      role: "img",
      "aria-label": markers.length > 0 ? `Schematic map showing ${markers.map((m) => m.title).join(", ")}` : "Schematic only",
      style: { width: "100%", height: "200px", display: "block", background: tokens.cardSoftSurface },
    },
    ...gridLines,
    ...routeNodes,
    ...pinNodes,
  );

  const poiStrip =
    markers.length > 0
      ? h(
          "div",
          {
            style: {
              display: "flex",
              flexDirection: "row",
              overflowX: "auto",
              gap: `${tokens.spacing.sm}px`,
              padding: `${tokens.spacing.sm}px ${tokens.spacing.md}px`,
              borderTop: `0.5px solid ${tokens.cardBorder}`,
              background: tokens.cardSurface,
            },
          },
          ...markers.map((m, idx) => {
            const openAction: ActionEnvelope | null = m.url
              ? (() => {
                  const candidate: ActionEnvelope = { type: "open_url", payload: { url: m.url } };
                  return validateActionEnvelope(candidate).ok ? candidate : null;
                })()
              : null;
            const mainButton = h(
              "button",
              {
                key: `poi-btn-${m.id}-${idx}`,
                type: "button",
                "data-iui": "map-poi",
                "data-marker-id": m.id,
                ...(m.group ? { "data-group": m.group } : {}),
                ...(emitInteractiveAttributes && markerClickCb !== undefined
                  ? { "data-iui-cb": String(markerClickCb), "data-iui-args": JSON.stringify([m.id]) }
                  : {}),
                onClick: (ev?: { stopPropagation?: () => void }) => {
                  ev?.stopPropagation?.();
                  if (markerClickCb !== undefined) onCallback?.(markerClickCb, [m.id]);
                },
                style: {
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: m.imageUrl ? "6px 10px 6px 6px" : "6px 10px",
                  border: "none",
                  background: "transparent",
                  color: tokens.textPrimary,
                  cursor: markerClickCb !== undefined ? "pointer" : "default",
                  textAlign: "left",
                },
              },
              m.imageUrl
                ? h("img", {
                    src: m.imageUrl,
                    alt: m.title,
                    "data-iui": "map-poi-image",
                    loading: "lazy",
                    style: {
                      width: "40px",
                      height: "40px",
                      objectFit: "cover",
                      borderRadius: `${tokens.radiusSmall}px`,
                      flexShrink: 0,
                      background: tokens.cardSurface,
                      display: "block",
                    },
                  })
                : h(
                    "span",
                    {
                      style: {
                        width: "18px",
                        height: "18px",
                        borderRadius: "999px",
                        background: tokens.accentColor,
                        color: tokens.onAccentColor,
                        fontSize: "10px",
                        fontWeight: 700,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      },
                    },
                    String(idx + 1)
                  ),
              h(
                "span",
                { style: { display: "flex", flexDirection: "column", lineHeight: 1.25 } },
                h("span", { style: { fontSize: `${tokens.microSize + 1}px`, fontWeight: 600 } }, m.title),
                m.subtitle
                  ? h("span", { style: { fontSize: `${tokens.microSize}px`, color: tokens.textSecondary } }, m.subtitle)
                  : null
              )
            );
            const linkButton = openAction
              ? h(
                  "button",
                  {
                    key: `poi-link-${m.id}-${idx}`,
                    type: "button",
                    "data-iui": "map-poi-link",
                    "aria-label": `Open ${m.title}`,
                    ...(emitInteractiveAttributes ? { "data-iui-action": JSON.stringify(openAction) } : {}),
                    onClick: (ev?: { stopPropagation?: () => void }) => {
                      ev?.stopPropagation?.();
                      onAction?.(openAction);
                    },
                    style: {
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: "28px",
                      alignSelf: "stretch",
                      border: "none",
                      borderLeft: `0.5px solid ${tokens.cardBorder}`,
                      background: "transparent",
                      color: tokens.textSecondary,
                      cursor: "pointer",
                      fontSize: "13px",
                      flexShrink: 0,
                    },
                  },
                  "›"
                )
              : null;
            return h(
              "div",
              {
                key: `poi-${m.id}-${idx}`,
                style: {
                  flex: "0 0 auto",
                  display: "inline-flex",
                  alignItems: "center",
                  borderRadius: `${tokens.radiusMedium}px`,
                  border: `0.5px solid ${tokens.cardBorder}`,
                  background: tokens.cardSoftSurface,
                  overflow: "hidden",
                },
              },
              mainButton,
              linkButton
            );
          })
        )
      : null;

  const groupCounts = new Map<string, number>();
  for (const m of markers) {
    if (m.group) groupCounts.set(m.group, (groupCounts.get(m.group) ?? 0) + 1);
  }
  const groupStrip =
    groupCounts.size > 1
      ? h(
          "div",
          {
            "data-iui": "map-groups",
            style: {
              display: "flex",
              flexWrap: "wrap",
              gap: "6px",
              padding: `${tokens.spacing.xs}px ${tokens.spacing.md}px`,
              borderTop: `0.5px solid ${tokens.cardBorder}`,
              background: tokens.cardSurface,
            },
          },
          ...[...groupCounts.entries()].map(([grp, count]) =>
            h(
              "span",
              {
                key: `grp-${grp}`,
                "data-group": grp,
                style: {
                  fontSize: `${tokens.microSize}px`,
                  fontWeight: 500,
                  padding: "2px 8px",
                  borderRadius: "999px",
                  background: tokens.cardSoftSurface,
                  color: tokens.textSecondary,
                },
              },
              `${grp} (${count})`,
            ),
          ),
        )
      : null;

  return h(
    "div",
    {
      key,
      "data-iui": "map",
      "data-crs": crs,
      "data-markers": String(markers.length),
      "data-routes": String(routes.length),
      style: {
        width: "100%",
        boxSizing: "border-box",
        borderRadius: `${tokens.radiusCard}px`,
        border: `0.5px solid ${tokens.cardBorder}`,
        overflow: "hidden",
        background: tokens.cardSurface,
      },
    },
    mapSvg,
    groupStrip,
    poiStrip
  );
}
