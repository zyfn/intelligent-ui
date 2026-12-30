export interface Presentation { contentWidth: number; bodyFontSize: number; secondaryFontSize: number }
const prefix = "Rendering context (layout only): ";
export function presentationContext(value: unknown): string | undefined {
  const input = value as Partial<Presentation> | undefined;
  if (!input || typeof input.contentWidth !== "number" || !Number.isFinite(input.contentWidth)) return;
  const number = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  return prefix + JSON.stringify({
    contentWidth: Math.round(number(input.contentWidth, 330, 240, 1600)),
    bodyFontSize: number(input.bodyFontSize, 16, 12, 40),
    secondaryFontSize: number(input.secondaryFontSize, 14, 12, 40),
  });
}
export function readPresentation(text: string): Presentation | undefined {
  if (!text.startsWith(prefix)) return;
  try {
    const normalized = presentationContext(JSON.parse(text.slice(prefix.length)));
    return normalized ? JSON.parse(normalized.slice(prefix.length)) : undefined;
  } catch { return; }
}
