type RGB = [number, number, number];

function rgb(hex: string): RGB | undefined {
  if (!/^#[\da-fA-F]{6}$/.test(hex)) return undefined;
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as RGB;
}

function luminance(c: RGB) {
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
}

function mix(start: RGB, end: RGB, t: number): RGB {
  return start.map((v, i) => v + (end[i]! - v) * t) as RGB;
}

// Mirror the native renderer. Preserve colors from custom CSS themes when
// their resolved surface cannot be known at render time.
export function readableInk(pigment: string, background: string): string {
  const source = rgb(pigment),
    surface = rgb(background);
  if (!source || !surface) return pigment;
  const dark = luminance(surface) < 0.18;
  const pole: RGB = dark ? [1, 1, 1] : [0, 0, 0];
  const passes = (fg: RGB) => {
    const a = luminance(fg),
      b = luminance(mix(surface, fg, dark ? 0.18 : 0.125));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.6;
  };
  if (passes(source)) return pigment;
  let low = 0,
    high = 1;
  for (let i = 0; i < 8; i++) {
    const mid = (low + high) / 2;
    if (passes(mix(source, pole, mid))) high = mid;
    else low = mid;
  }
  return (
    "#" +
    mix(source, pole, high)
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .toUpperCase()
          .padStart(2, "0"),
      )
      .join("")
  );
}

// The brighter of black and white against the actual solid series fill.
export function contrastingLabel(background: string, fallback: string) {
  const surface = rgb(background);
  if (!surface) return fallback;
  return luminance(surface) > Math.sqrt(0.0525) - 0.05 ? "#000000" : "#FFFFFF";
}

export function onFill(background: string, preferred: string) {
  const a = rgb(background), b = rgb(preferred);
  if (!a || !b) return preferred;
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) >= 4.5
    ? preferred : contrastingLabel(background, preferred);
}

export function tintSurface(ink: string, percentage: number) {
  return `color-mix(in srgb, ${ink} ${percentage}%, transparent)`;
}
