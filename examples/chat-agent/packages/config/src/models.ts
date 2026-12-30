/** Versioned model policy; provider URLs and credentials are resolved separately. */
export const thinkingLevels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export interface ModelDefinition {
  api: string;
  compat?: { supportsStrictMode: boolean };
  reasoning: boolean;
  input: ("text" | "image")[];
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
}
export interface ModelEntry {
  id: string;
  provider: string;
  model: string;
  catalogModel?: string;
  envPrefix?: string;
  name: string;
  thinkingLevel: typeof thinkingLevels[number];
  contextWindow: number;
  maxTokens: number;
  definition?: ModelDefinition;
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid config/models.json object");
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Invalid config/models.json string");
  return value.trim();
}
function positive(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new Error("Invalid config/models.json token limit");
  return value;
}
function definition(value: unknown): ModelDefinition | undefined {
  if (value === undefined) return undefined;
  const source = object(value), cost = object(source.cost);
  if (Object.keys(source).some(key => !["api", "reasoning", "input", "cost", "compat"].includes(key))) {
    throw new Error("Unknown model definition field; token limits belong at the model entry level");
  }
  if (typeof source.reasoning !== "boolean" || !Array.isArray(source.input) || !source.input.length
    || source.input.some(input => input !== "text" && input !== "image")) throw new Error("Invalid model definition capabilities");
  for (const field of ["input", "output", "cacheRead", "cacheWrite"]) {
    if (typeof cost[field] !== "number" || !Number.isFinite(cost[field]) || cost[field] < 0) throw new Error("Invalid model definition cost");
  }
  const compat = source.compat === undefined ? undefined : object(source.compat);
  if (compat && (Object.keys(compat).length !== 1 || typeof compat.supportsStrictMode !== "boolean")) {
    throw new Error("Invalid model compatibility settings");
  }
  return { api: text(source.api), reasoning: source.reasoning, input: source.input,
    ...(compat && { compat: { supportsStrictMode: Boolean(compat.supportsStrictMode) } }),
    cost: { input: cost.input as number, output: cost.output as number, cacheRead: cost.cacheRead as number, cacheWrite: cost.cacheWrite as number } };
}
export function parseModelCatalog(value: unknown): { defaultModel: string; models: ModelEntry[] } {
  const source = object(value);
  if (!Array.isArray(source.models) || !source.models.length) throw new Error("config/models.json requires models");
  const ids = new Set<string>();
  const models = source.models.map(value => {
    const item = object(value);
    if (Object.keys(item).some(key => !["id", "provider", "model", "catalogModel", "envPrefix", "name", "thinkingLevel", "contextWindow", "maxTokens", "definition"].includes(key))) {
      throw new Error("Unknown model field in config/models.json; provider URLs and keys belong in environment variables");
    }
    const id = text(item.id), provider = text(item.provider);
    if (ids.has(id)) throw new Error("Duplicate model id in config/models.json");
    ids.add(id);
    if (!/^[a-z][a-z0-9-]*$/.test(provider)) throw new Error("Invalid model provider in config/models.json");
    const envPrefix = item.envPrefix === undefined ? undefined : text(item.envPrefix);
    if (envPrefix && !/^[A-Z][A-Z0-9_]*$/.test(envPrefix)) throw new Error("Invalid envPrefix in config/models.json");
    const catalogModel = item.catalogModel === undefined ? undefined : text(item.catalogModel);
    const thinkingLevel = thinkingLevels.find(level => level === item.thinkingLevel);
    if (!thinkingLevel) throw new Error("Invalid thinkingLevel in config/models.json");
    const contextWindow = positive(item.contextWindow), maxTokens = positive(item.maxTokens);
    if (maxTokens > contextWindow) throw new Error("maxTokens exceeds contextWindow in config/models.json");
    return { id, provider, contextWindow, maxTokens, model: text(item.model), catalogModel, envPrefix, name: item.name === undefined ? id : text(item.name),
      thinkingLevel, definition: definition(item.definition) };
  });
  const defaultModel = text(source.defaultModel);
  if (!ids.has(defaultModel)) throw new Error("Default model is not listed in config/models.json");
  return { defaultModel, models };
}
