#!/usr/bin/env node
/**
 * Reproducibly generates the Swift Lucide vector catalog (`lucide-icons.json`)
 * and attribution notice (`Lucide-LICENSE.txt`) directly from the installed
 * official `lucide` npm package (ISC License).
 *
 * Output format:
 *   {
 *     "version": "1.96.0",
 *     "aliases": { "alarm-check": "alarm-clock-check", "close": "x", ... },
 *     "icons": {
 *       "arrow-right": ["M5 12L19 12M12 5L19 12L12 19"],
 *       "bike": ["M...stroke...", "M...fill..."]
 *     }
 *   }
 *
 * Every path string is normalized to absolute `M`, `L`, `C`, `Q`, `Z` commands
 * in Lucide's 24x24 viewBox so SwiftUI renders all 2,200+ icons natively via
 * `CGPath` with zero external SwiftPM dependencies.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const LUCIDE_DIR = join(REPO_ROOT, "node_modules/lucide");
const OUT_DIR = join(REPO_ROOT, "swift/Sources/IntelligentUIComponents/Resources");
const OUT_JSON = join(OUT_DIR, "lucide-icons.json");
const OUT_LICENSE = join(OUT_DIR, "Lucide-LICENSE.txt");

/** Legacy short aliases matching `packages/web/src/components/icons.ts`. */
const LEGACY_ALIASES = {
  close: "x",
  "cloud-bolt": "cloud-lightning",
  location: "navigation",
  more: "ellipsis",
  refresh: "refresh-cw",
  warning: "triangle-alert",
};

const KAPPA = 0.5522847498307936;

function fmt(n) {
  if (!Number.isFinite(n)) {
    throw new Error(`Non-finite coordinate generated: ${n}`);
  }
  const rounded = Math.round(n * 1000) / 1000;
  if (Object.is(rounded, -0) || rounded === 0) return "0";
  return String(rounded);
}

function pascalToKebab(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .replace(/([a-z])([0-9])/g, "$1-$2")
    .toLowerCase();
}

function vecAngle(ux, uy, vx, vy) {
  const dot = ux * vx + uy * vy;
  const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (len === 0) return 0;
  const cos = Math.max(-1, Math.min(1, dot / len));
  const sign = ux * vy - uy * vx < 0 ? -1 : 1;
  return sign * Math.acos(cos);
}

/** W3C SVG 1.1 F.6.5 / F.6.6 elliptical arc -> cubic Bezier segments. */
function arcToCubicCommands(x1, y1, rxIn, ryIn, phiDeg, largeArc, sweep, x2, y2, out) {
  if (Math.abs(x1 - x2) < 1e-9 && Math.abs(y1 - y2) < 1e-9) return;
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-9 || ry < 1e-9) {
    out.push(`L${fmt(x2)} ${fmt(y2)}`);
    return;
  }

  const phi = (phiDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;

  const rxSq0 = rx * rx;
  const rySq0 = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;
  const lambda = x1pSq / rxSq0 + y1pSq / rySq0;
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }

  const rxSq = rx * rx;
  const rySq = ry * ry;
  const denom = rxSq * y1pSq + rySq * x1pSq;
  const num = Math.max(0, rxSq * rySq - denom);
  const coef = (largeArc === sweep ? -1 : 1) * (denom > 0 ? Math.sqrt(num / denom) : 0);
  const cxp = coef * ((rx * y1p) / ry);
  const cyp = coef * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const theta1 = vecAngle(1, 0, ux, uy);
  let dTheta = vecAngle(ux, uy, vx, vy);
  if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweep && dTheta < 0) dTheta += Math.PI * 2;

  const segments = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segments;
  const t = (4 / 3) * Math.tan(delta / 4);

  const mapPoint = (px, py) => [
    cx + cosPhi * (rx * px) - sinPhi * (ry * py),
    cy + sinPhi * (rx * px) + cosPhi * (ry * py),
  ];

  for (let i = 0; i < segments; i++) {
    const a1 = theta1 + i * delta;
    const a2 = a1 + delta;
    const cos1 = Math.cos(a1);
    const sin1 = Math.sin(a1);
    const cos2 = Math.cos(a2);
    const sin2 = Math.sin(a2);

    const [c1x, c1y] = mapPoint(cos1 - t * sin1, sin1 + t * cos1);
    const [c2x, c2y] = mapPoint(cos2 + t * sin2, sin2 - t * cos2);
    const [ex, ey] = i === segments - 1 ? [x2, y2] : mapPoint(cos2, sin2);
    out.push(`C${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(ex)} ${fmt(ey)}`);
  }
}

/** Spec-compliant SVG path parser handling compact numbers and Arc flags. */
function normalizeSvgPathD(d) {
  const out = [];
  let i = 0;
  const len = d.length;

  const skipSep = () => {
    while (i < len && (d[i] === " " || d[i] === "\t" || d[i] === "\n" || d[i] === "\r" || d[i] === ",")) {
      i++;
    }
  };

  const peekIsNumber = () => {
    skipSep();
    if (i >= len) return false;
    const ch = d[i];
    return (ch >= "0" && ch <= "9") || ch === "+" || ch === "-" || ch === ".";
  };

  const readNumber = () => {
    skipSep();
    const start = i;
    if (i < len && (d[i] === "+" || d[i] === "-")) i++;
    let hasDigits = false;
    while (i < len && d[i] >= "0" && d[i] <= "9") {
      hasDigits = true;
      i++;
    }
    if (i < len && d[i] === ".") {
      i++;
      while (i < len && d[i] >= "0" && d[i] <= "9") {
        hasDigits = true;
        i++;
      }
    }
    if (!hasDigits) {
      throw new Error(`Expected number at index ${start} in path "${d}"`);
    }
    if (i < len && (d[i] === "e" || d[i] === "E")) {
      const expPos = i;
      i++;
      if (i < len && (d[i] === "+" || d[i] === "-")) i++;
      let expDigits = false;
      while (i < len && d[i] >= "0" && d[i] <= "9") {
        expDigits = true;
        i++;
      }
      if (!expDigits) i = expPos;
    }
    return Number(d.slice(start, i));
  };

  const readFlag = () => {
    skipSep();
    if (i >= len || (d[i] !== "0" && d[i] !== "1")) {
      throw new Error(`Expected arc flag (0|1) at index ${i} in path "${d}"`);
    }
    const v = d[i] === "1" ? 1 : 0;
    i++;
    return v;
  };

  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCmd = "";
  let lastCtrlX = 0;
  let lastCtrlY = 0;
  let cmd = "";

  while (true) {
    skipSep();
    if (i >= len) break;
    const ch = d[i];
    if ((ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z")) {
      cmd = ch;
      i++;
    } else if (!cmd) {
      throw new Error(`Path must start with a command: "${d}"`);
    }

    switch (cmd) {
      case "M":
      case "m": {
        let first = true;
        do {
          const x = readNumber();
          const y = readNumber();
          if (cmd === "m") {
            cx += x;
            cy += y;
          } else {
            cx = x;
            cy = y;
          }
          if (first) {
            sx = cx;
            sy = cy;
            out.push(`M${fmt(cx)} ${fmt(cy)}`);
            first = false;
          } else {
            out.push(`L${fmt(cx)} ${fmt(cy)}`);
          }
          lastCmd = first ? cmd : cmd === "m" ? "l" : "L";
        } while (peekIsNumber());
        break;
      }
      case "L":
      case "l": {
        do {
          const x = readNumber();
          const y = readNumber();
          if (cmd === "l") {
            cx += x;
            cy += y;
          } else {
            cx = x;
            cy = y;
          }
          out.push(`L${fmt(cx)} ${fmt(cy)}`);
          lastCmd = cmd;
        } while (peekIsNumber());
        break;
      }
      case "H":
      case "h": {
        do {
          const x = readNumber();
          cx = cmd === "h" ? cx + x : x;
          out.push(`L${fmt(cx)} ${fmt(cy)}`);
          lastCmd = cmd;
        } while (peekIsNumber());
        break;
      }
      case "V":
      case "v": {
        do {
          const y = readNumber();
          cy = cmd === "v" ? cy + y : y;
          out.push(`L${fmt(cx)} ${fmt(cy)}`);
          lastCmd = cmd;
        } while (peekIsNumber());
        break;
      }
      case "C":
      case "c": {
        do {
          let x1 = readNumber();
          let y1 = readNumber();
          let x2 = readNumber();
          let y2 = readNumber();
          let x = readNumber();
          let y = readNumber();
          if (cmd === "c") {
            x1 += cx;
            y1 += cy;
            x2 += cx;
            y2 += cy;
            x += cx;
            y += cy;
          }
          out.push(`C${fmt(x1)} ${fmt(y1)} ${fmt(x2)} ${fmt(y2)} ${fmt(x)} ${fmt(y)}`);
          lastCtrlX = x2;
          lastCtrlY = y2;
          cx = x;
          cy = y;
          lastCmd = cmd;
        } while (peekIsNumber());
        break;
      }
      case "S":
      case "s": {
        do {
          const x1 = /[CcSs]/.test(lastCmd) ? 2 * cx - lastCtrlX : cx;
          const y1 = /[CcSs]/.test(lastCmd) ? 2 * cy - lastCtrlY : cy;
          let x2 = readNumber();
          let y2 = readNumber();
          let x = readNumber();
          let y = readNumber();
          if (cmd === "s") {
            x2 += cx;
            y2 += cy;
            x += cx;
            y += cy;
          }
          out.push(`C${fmt(x1)} ${fmt(y1)} ${fmt(x2)} ${fmt(y2)} ${fmt(x)} ${fmt(y)}`);
          lastCtrlX = x2;
          lastCtrlY = y2;
          cx = x;
          cy = y;
          lastCmd = cmd;
        } while (peekIsNumber());
        break;
      }
      case "Q":
      case "q": {
        do {
          let x1 = readNumber();
          let y1 = readNumber();
          let x = readNumber();
          let y = readNumber();
          if (cmd === "q") {
            x1 += cx;
            y1 += cy;
            x += cx;
            y += cy;
          }
          out.push(`Q${fmt(x1)} ${fmt(y1)} ${fmt(x)} ${fmt(y)}`);
          lastCtrlX = x1;
          lastCtrlY = y1;
          cx = x;
          cy = y;
          lastCmd = cmd;
        } while (peekIsNumber());
        break;
      }
      case "T":
      case "t": {
        do {
          const x1 = /[QqTt]/.test(lastCmd) ? 2 * cx - lastCtrlX : cx;
          const y1 = /[QqTt]/.test(lastCmd) ? 2 * cy - lastCtrlY : cy;
          let x = readNumber();
          let y = readNumber();
          if (cmd === "t") {
            x += cx;
            y += cy;
          }
          out.push(`Q${fmt(x1)} ${fmt(y1)} ${fmt(x)} ${fmt(y)}`);
          lastCtrlX = x1;
          lastCtrlY = y1;
          cx = x;
          cy = y;
          lastCmd = cmd;
        } while (peekIsNumber());
        break;
      }
      case "A":
      case "a": {
        do {
          const rx = readNumber();
          const ry = readNumber();
          const rot = readNumber();
          const largeArc = readFlag();
          const sweep = readFlag();
          let x = readNumber();
          let y = readNumber();
          if (cmd === "a") {
            x += cx;
            y += cy;
          }
          arcToCubicCommands(cx, cy, rx, ry, rot, largeArc, sweep, x, y, out);
          cx = x;
          cy = y;
          lastCmd = cmd;
        } while (peekIsNumber());
        break;
      }
      case "Z":
      case "z": {
        out.push("Z");
        cx = sx;
        cy = sy;
        lastCmd = cmd;
        cmd = "";
        break;
      }
      default:
        throw new Error(`Unsupported SVG path command "${cmd}" in "${d}"`);
    }
  }

  return out.join("");
}

function ellipsePath(cx, cy, rx, ry) {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    `M${fmt(cx)} ${fmt(cy - ry)}`,
    `C${fmt(cx + kx)} ${fmt(cy - ry)} ${fmt(cx + rx)} ${fmt(cy - ky)} ${fmt(cx + rx)} ${fmt(cy)}`,
    `C${fmt(cx + rx)} ${fmt(cy + ky)} ${fmt(cx + kx)} ${fmt(cy + ry)} ${fmt(cx)} ${fmt(cy + ry)}`,
    `C${fmt(cx - kx)} ${fmt(cy + ry)} ${fmt(cx - rx)} ${fmt(cy + ky)} ${fmt(cx - rx)} ${fmt(cy)}`,
    `C${fmt(cx - rx)} ${fmt(cy - ky)} ${fmt(cx - kx)} ${fmt(cy - ry)} ${fmt(cx)} ${fmt(cy - ry)}`,
    "Z",
  ].join("");
}

function rectPath(x, y, w, h, rxIn, ryIn) {
  let rx = rxIn ?? ryIn ?? 0;
  let ry = ryIn ?? rxIn ?? 0;
  rx = Math.min(Math.max(0, rx), w / 2);
  ry = Math.min(Math.max(0, ry), h / 2);
  if (rx === 0 && ry === 0) {
    return `M${fmt(x)} ${fmt(y)}L${fmt(x + w)} ${fmt(y)}L${fmt(x + w)} ${fmt(y + h)}L${fmt(x)} ${fmt(y + h)}Z`;
  }
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    `M${fmt(x + rx)} ${fmt(y)}`,
    `L${fmt(x + w - rx)} ${fmt(y)}`,
    `C${fmt(x + w - rx + kx)} ${fmt(y)} ${fmt(x + w)} ${fmt(y + ry - ky)} ${fmt(x + w)} ${fmt(y + ry)}`,
    `L${fmt(x + w)} ${fmt(y + h - ry)}`,
    `C${fmt(x + w)} ${fmt(y + h - ry + ky)} ${fmt(x + w - rx + kx)} ${fmt(y + h)} ${fmt(x + w - rx)} ${fmt(y + h)}`,
    `L${fmt(x + rx)} ${fmt(y + h)}`,
    `C${fmt(x + rx - kx)} ${fmt(y + h)} ${fmt(x)} ${fmt(y + h - ry + ky)} ${fmt(x)} ${fmt(y + h - ry)}`,
    `L${fmt(x)} ${fmt(y + ry)}`,
    `C${fmt(x)} ${fmt(y + ry - ky)} ${fmt(x + rx - kx)} ${fmt(y)} ${fmt(x + rx)} ${fmt(y)}`,
    "Z",
  ].join("");
}

function parsePoints(pointsStr) {
  const nums = (pointsStr.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? []).map(Number);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push([nums[i], nums[i + 1]]);
  }
  return pts;
}

function compileIconNodes(nodes) {
  const strokeParts = [];
  const fillParts = [];

  for (const [tag, attrs] of nodes) {
    const isFilled = attrs.fill && attrs.fill !== "none";
    let seg = "";
    switch (tag) {
      case "path":
        seg = normalizeSvgPathD(String(attrs.d ?? ""));
        break;
      case "circle": {
        const cx = Number(attrs.cx ?? 0);
        const cy = Number(attrs.cy ?? 0);
        const r = Number(attrs.r ?? 0);
        seg = ellipsePath(cx, cy, r, r);
        break;
      }
      case "ellipse": {
        const cx = Number(attrs.cx ?? 0);
        const cy = Number(attrs.cy ?? 0);
        const rx = Number(attrs.rx ?? 0);
        const ry = Number(attrs.ry ?? 0);
        seg = ellipsePath(cx, cy, rx, ry);
        break;
      }
      case "rect": {
        const x = Number(attrs.x ?? 0);
        const y = Number(attrs.y ?? 0);
        const w = Number(attrs.width ?? 0);
        const h = Number(attrs.height ?? 0);
        const rx = attrs.rx !== undefined ? Number(attrs.rx) : undefined;
        const ry = attrs.ry !== undefined ? Number(attrs.ry) : undefined;
        seg = rectPath(x, y, w, h, rx, ry);
        break;
      }
      case "line": {
        const x1 = Number(attrs.x1 ?? 0);
        const y1 = Number(attrs.y1 ?? 0);
        const x2 = Number(attrs.x2 ?? 0);
        const y2 = Number(attrs.y2 ?? 0);
        seg = `M${fmt(x1)} ${fmt(y1)}L${fmt(x2)} ${fmt(y2)}`;
        break;
      }
      case "polyline":
      case "polygon": {
        const pts = parsePoints(String(attrs.points ?? ""));
        if (pts.length > 0) {
          seg = pts.map(([x, y], idx) => `${idx === 0 ? "M" : "L"}${fmt(x)} ${fmt(y)}`).join("");
          if (tag === "polygon") seg += "Z";
        }
        break;
      }
      default:
        throw new Error(`Unsupported Lucide SVG element <${tag}>`);
    }
    if (!seg) continue;
    strokeParts.push(seg);
    if (isFilled) fillParts.push(seg);
  }

  const strokePath = strokeParts.join("");
  const fillPath = fillParts.join("");
  return fillPath ? [strokePath, fillPath] : [strokePath];
}

function validateNormalizedPath(name, pathStr) {
  let i = 0;
  const len = pathStr.length;
  const readNum = () => {
    while (i < len && pathStr[i] === " ") i++;
    const start = i;
    if (i < len && pathStr[i] === "-") i++;
    while (i < len && ((pathStr[i] >= "0" && pathStr[i] <= "9") || pathStr[i] === ".")) i++;
    const v = Number(pathStr.slice(start, i));
    if (!Number.isFinite(v) || v < -12 || v > 36) {
      throw new Error(`Out-of-bounds coordinate ${v} in icon "${name}": ${pathStr}`);
    }
    return v;
  };
  while (i < len) {
    const cmd = pathStr[i++];
    if (cmd === "M" || cmd === "L") {
      readNum();
      readNum();
    } else if (cmd === "Q") {
      readNum(); readNum(); readNum(); readNum();
    } else if (cmd === "C") {
      readNum(); readNum(); readNum(); readNum(); readNum(); readNum();
    } else if (cmd === "Z") {
      // no args
    } else {
      throw new Error(`Unexpected command "${cmd}" in normalized path for "${name}"`);
    }
  }
}

async function main() {
  const pkg = JSON.parse(readFileSync(join(LUCIDE_DIR, "package.json"), "utf8"));
  const indexSrc = readFileSync(join(LUCIDE_DIR, "dist/esm/iconsAndAliases.mjs"), "utf8");
  const exportRe = /export\s*\{([^}]+)\}\s*from\s*'\.\/icons\/([a-z0-9-]+)\.mjs'/g;

  const canonicalNames = [];
  const aliases = {};
  let match;
  while ((match = exportRe.exec(indexSrc)) !== null) {
    const fileKey = match[2];
    canonicalNames.push(fileKey);
    const specs = match[1].split(",").map((s) => s.trim()).filter(Boolean);
    for (const sp of specs) {
      const asMatch = sp.match(/default\s+as\s+(\w+)/);
      if (!asMatch) continue;
      const kebab = pascalToKebab(asMatch[1]);
      if (kebab !== fileKey && !(kebab in aliases)) {
        aliases[kebab] = fileKey;
      }
    }
  }

  canonicalNames.sort();
  const canonicalSet = new Set(canonicalNames);

  for (const [alias, rawTarget] of Object.entries(LEGACY_ALIASES)) {
    const target = canonicalSet.has(rawTarget) ? rawTarget : aliases[rawTarget];
    if (!target || !canonicalSet.has(target)) {
      throw new Error(`Legacy alias "${alias}" targets missing icon "${rawTarget}"`);
    }
    if (!canonicalSet.has(alias)) {
      aliases[alias] = target;
    }
  }

  const icons = {};
  let filledCount = 0;
  for (const name of canonicalNames) {
    const modPath = join(LUCIDE_DIR, "dist/esm/icons", `${name}.mjs`);
    const mod = await import(pathToFileURL(modPath).href);
    const compiled = compileIconNodes(mod.default);
    for (const p of compiled) validateNormalizedPath(name, p);
    if (compiled.length > 1) filledCount++;
    icons[name] = compiled;
  }

  const sortedAliases = Object.fromEntries(
    Object.entries(aliases).sort(([a], [b]) => a.localeCompare(b))
  );

  mkdirSync(OUT_DIR, { recursive: true });
  const payload = {
    version: pkg.version,
    aliases: sortedAliases,
    icons,
  };
  writeFileSync(OUT_JSON, JSON.stringify(payload), "utf8");
  copyFileSync(join(LUCIDE_DIR, "LICENSE"), OUT_LICENSE);

  const bytes = Buffer.byteLength(JSON.stringify(payload), "utf8");
  console.log(
    `[sync-lucide-swift] Generated lucide-icons.json v${pkg.version}: ${canonicalNames.length} icons (${filledCount} with fill), ${Object.keys(sortedAliases).length} aliases, ${(bytes / 1024).toFixed(1)} KB`
  );
}

main().catch((err) => {
  console.error("[sync-lucide-swift] FAILED:", err);
  process.exit(1);
});
