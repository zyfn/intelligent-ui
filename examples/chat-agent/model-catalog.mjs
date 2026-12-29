/**
 * Provider-agnostic model catalog loader & runtime target resolver for IUIChat.
 * Never returns API keys in public catalog payloads.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MODELS_JSON_PATH = join(__dirname, "config/models.json");

const KNOWN_FAMILY_NAMES = {
  deepseek: "DeepSeek",
  gpt: "GPT",
  claude: "Claude",
  gemini: "Gemini",
  qwen: "Qwen",
  llama: "Llama",
  mistral: "Mistral",
};

/**
 * Derives a short human-friendly display name from a raw provider/model identifier,
 * e.g. "deepseek/deepseek-v3-2025" -> "DeepSeek V3", "gpt-4o-mini" -> "GPT-4o Mini".
 */
export function formatFriendlyModelLabel(rawModelName, fallback = "Live Model") {
  const leaf = String(rawModelName || "").trim().split("/").pop() || "";
  if (!leaf) return fallback;
  const withoutTag = leaf.split(":")[0] || leaf;
  const cleaned = withoutTag
    .replace(/[-_](?:20\d{2}|[01]\d[0-3]\d|\d{4,8})$/g, "")
    .replace(/[-_](?:preview|latest|instruct|flash|turbo|chat)$/i, "");
  const parts = cleaned.split(/[-_]+/).filter(Boolean);
  if (parts.length === 0) return fallback;

  const firstLower = parts[0].toLowerCase();
  if (firstLower === "gpt" && parts.length >= 2) {
    const rest = parts.slice(1).map((p, idx) => (idx === 0 ? p : p[0].toUpperCase() + p.slice(1)));
    return `GPT-${rest[0]}${rest.length > 1 ? " " + rest.slice(1).join(" ") : ""}`;
  }

  const formatted = parts.slice(0, 3).map((part) => {
    const lower = part.toLowerCase();
    if (KNOWN_FAMILY_NAMES[lower]) return KNOWN_FAMILY_NAMES[lower];
    if (/^v\d/i.test(part)) return "V" + part.slice(1);
    if (/^\d/.test(part)) return part;
    return part[0].toUpperCase() + part.slice(1);
  });
  return formatted.join(" ") || fallback;
}

export function loadModelCatalog(env = {}) {
  const doc = JSON.parse(readFileSync(MODELS_JSON_PATH, "utf8"));
  const rawModels = Array.isArray(doc?.models) ? doc.models : [];

  const entries = rawModels.map((entry) => {
    const mode = entry.mode === "demo" ? "demo" : "live";
    const resolvedBaseUrl = String(
      (entry.envBaseUrl && env[entry.envBaseUrl]) || entry.defaultBaseUrl || ""
    ).trim();
    const resolvedModelName = String(
      (entry.envModel && env[entry.envModel]) || entry.modelName || entry.id
    ).trim();
    const resolvedKey = String(
      (entry.envKey && env[entry.envKey]) ||
        (entry.fallbackEnvKey && env[entry.fallbackEnvKey]) ||
        ""
    ).trim();

    const configured =
      mode === "demo"
        ? true
        : entry.keylessLocal
          ? Boolean(env[entry.envModel] || env[entry.envBaseUrl])
          : Boolean(resolvedKey);

    const derivedLabel =
      entry.id === "llm-default" && configured && env[entry.envModel]
        ? formatFriendlyModelLabel(resolvedModelName, String(entry.label))
        : String(entry.label);

    const publicModel = {
      id: String(entry.id),
      label: derivedLabel,
      provider: String(entry.provider),
      mode,
      configured,
      ...(resolvedBaseUrl ? { defaultBaseUrl: resolvedBaseUrl } : {}),
      ...(resolvedModelName ? { modelName: resolvedModelName } : {}),
    };

    return {
      publicModel,
      keylessLocal: Boolean(entry.keylessLocal),
      apiKey: resolvedKey,
    };
  });

  const configuredLive =
    entries.find((e) => e.publicModel.id === "llm-default" && e.publicModel.configured) ??
    entries.find((e) => e.publicModel.mode === "live" && e.publicModel.configured && !e.keylessLocal);
  const defaultEntry = configuredLive ?? entries[0];

  return {
    defaultModelId: defaultEntry?.publicModel.id ?? "demo-stream",
    models: entries.map((e) => e.publicModel),
    entriesById: new Map(entries.map((e) => [e.publicModel.id, e])),
  };
}

/**
 * Resolves effective execution mode, endpoint, model name, and bearer token for a chat request.
 * Never leaks secrets into returned errors or public metadata.
 */
export function resolveModelExecution(catalog, requestOverrides = {}) {
  const requestedModelId = String(requestOverrides.modelId || "").trim();
  const entry =
    (requestedModelId && catalog.entriesById.get(requestedModelId)) ||
    catalog.entriesById.get(catalog.defaultModelId) ||
    catalog.entriesById.get("demo-stream");

  const overrideKey = String(requestOverrides.apiKey || "").trim();
  const overrideBaseUrl = String(requestOverrides.baseUrl || "").trim();
  const overrideModel = String(requestOverrides.model || "").trim();

  // Explicit per-request API key always runs in live mode.
  if (overrideKey) {
    const baseUrl = overrideBaseUrl || entry?.publicModel.defaultBaseUrl || "https://api.deepseek.com/v1";
    const model =
      overrideModel ||
      (entry?.publicModel.mode === "live" ? entry.publicModel.modelName : "deepseek-chat") ||
      "deepseek-chat";
    return {
      ok: true,
      mode: "live",
      modelId: entry?.publicModel.id ?? "llm-default",
      apiKey: overrideKey,
      baseUrl,
      model,
    };
  }

  if (!entry || entry.publicModel.mode === "demo") {
    return {
      ok: true,
      mode: "demo",
      modelId: "demo-stream",
      apiKey: "",
      baseUrl: "",
      model: "demo-stream",
    };
  }

  if (entry.keylessLocal) {
    if (overrideBaseUrl) {
      return {
        ok: false,
        error: "Per-request baseUrl override requires supplying your own apiKey.",
      };
    }
    return {
      ok: true,
      mode: "live",
      modelId: entry.publicModel.id,
      apiKey: "ollama",
      baseUrl: entry.publicModel.defaultBaseUrl || "http://127.0.0.1:11434/v1",
      model: overrideModel || entry.publicModel.modelName || "qwen2.5:7b",
    };
  }

  if (!entry.apiKey) {
    return {
      ok: false,
      error: `Model "${entry.publicModel.label}" requires an API key. Add LLM_API_KEY in Settings or switch to Zero-Key Demo.`,
    };
  }

  if (overrideBaseUrl) {
    return {
      ok: false,
      error: "Per-request baseUrl override is not allowed when using server-configured API keys.",
    };
  }

  return {
    ok: true,
    mode: "live",
    modelId: entry.publicModel.id,
    apiKey: entry.apiKey,
    baseUrl: entry.publicModel.defaultBaseUrl || "https://api.deepseek.com/v1",
    model: overrideModel || entry.publicModel.modelName || entry.publicModel.id,
  };
}
