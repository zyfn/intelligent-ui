/** Node-only configuration boundary. Never import this package into browser UI. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseModelCatalog } from "./models.ts";
import { parseEnv } from "node:util";

export const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
type Environment = Record<string, string | undefined>;

function required(env: Environment, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing configuration: ${name}; see .env.example`);
  return value;
}
function integer(env: Environment, name: string, maximum = 2_147_483_647): number {
  const parsed = Number(required(env, name));
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) throw new Error(`Invalid configuration: ${name}`);
  return parsed;
}
function httpURL(value: string, name: string): string {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
    return url.href;
  } catch { throw new Error(`Invalid HTTP(S) URL configuration: ${name}`); }
}
function origin(host: string, port: number): string {
  try {
    if (/[\/\\?#@\s]/.test(host)) throw new Error();
    return new URL(`http://${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}`).origin;
  } catch { throw new Error("Invalid configuration: SERVER_HOST or WEB_HOST"); }
}

export function loadConfig(env: Environment, modelDocument: unknown = JSON.parse(readFileSync(resolve(workspaceRoot, "config/models.json"), "utf8"))) {
  const serverHost = required(env, "SERVER_HOST");
  const serverPort = integer(env, "SERVER_PORT", 65535);
  const webHost = required(env, "WEB_HOST");
  const webPort = integer(env, "WEB_PORT", 65535);
  const serverURL = origin(serverHost, serverPort);
  const catalog = parseModelCatalog(modelDocument);
  const models = catalog.models.map(entry => {
    const prefix = entry.envPrefix ?? entry.provider.toUpperCase().replaceAll("-", "_");
    return { ...entry, baseUrl: httpURL(required(env, `${prefix}_BASE_URL`), `${prefix}_BASE_URL`),
      apiKey: env[`${prefix}_API_KEY`] };
  });
  const model = models.find(model => model.id === catalog.defaultModel)!;
  const webKey = env.WEB_SEARCH_API_KEY;
  const flyaiKey = env.FLYAI_API_KEY;
  const allowedOrigins = env.ALLOWED_ORIGINS
    ? env.ALLOWED_ORIGINS.split(",").map(value => new URL(httpURL(value.trim(), "ALLOWED_ORIGINS")).origin)
    : [origin(webHost, webPort), ...(env.WEB_HOST_ALIASES || "").split(",").filter(Boolean).map(host => origin(host.trim(), webPort))];
  return {
    server: { host: serverHost, port: serverPort, url: serverURL, allowedOrigins },
    web: { host: webHost, port: webPort },
    public: { apiBaseUrl: httpURL(env.PUBLIC_API_BASE_URL || serverURL, "PUBLIC_API_BASE_URL") },
    model, models,
    paths: {
      sessions: resolve(workspaceRoot, required(env, "SESSIONS_DIRECTORY")),
      uiContract: resolve(workspaceRoot, env.UI_CONTRACT_DIRECTORY?.trim() || "contracts/intelligent-ui"),
      skills: resolve(workspaceRoot, required(env, "SKILLS_DIRECTORY")),
    },
    tools: {
      web: {
        baseUrl: httpURL(required(env, "WEB_SEARCH_BASE_URL"), "WEB_SEARCH_BASE_URL").replace(/\/?$/, "/"),
        apiKey: webKey, timeoutMs: integer(env, "WEB_SEARCH_TIMEOUT_MS"),
      },
      images: {
        endpoint: httpURL(required(env, "IMAGE_SEARCH_ENDPOINT"), "IMAGE_SEARCH_ENDPOINT"),
        timeoutMs: integer(env, "IMAGE_SEARCH_TIMEOUT_MS"),
      },
      flyai: {
        apiKey: flyaiKey, timeoutMs: integer(env, "FLYAI_TIMEOUT_MS"),
      },
    },
    subprocessEnvironment: Object.fromEntries(["PATH", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"]
      .flatMap(name => env[name] === undefined ? [] : [[name, env[name]!]])),
    secretValues: [...models.map(model => model.apiKey), webKey, flyaiKey].filter((value): value is string => Boolean(value)),
  };
}

export type AppConfig = ReturnType<typeof loadConfig>;
function environment(): Environment {
  const read = (path: string) => existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
  const explicitFile = process.env.CHAT_AGENT_ENV_FILE?.trim();
  if (explicitFile) {
    return { ...read(resolve(workspaceRoot, explicitFile)), ...process.env };
  }
  const local = read(resolve(workspaceRoot, ".env"));
  const file = resolve(workspaceRoot, local.CHAT_AGENT_ENV_FILE || ".env.local");
  return { ...read(file), ...local, ...process.env };
}
export const config = loadConfig(environment());
