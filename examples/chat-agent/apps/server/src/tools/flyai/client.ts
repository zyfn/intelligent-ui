import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import type { AppConfig } from "@open-ui-pi/config";

// Accepted by the pinned CLI 1.0.16 validator; its --help category text is stale.
export const flyaiPoiCategories = [
  "自然风光",
  "山湖田园",
  "森林丛林",
  "峡谷瀑布",
  "沙滩海岛",
  "沙漠草原",
  "人文古迹",
  "古镇古村",
  "历史古迹",
  "园林花园",
  "宗教场所",
  "公园乐园",
  "主题乐园",
  "水上乐园",
  "影视基地",
  "动物园",
  "植物园",
  "海洋馆",
  "体育场馆",
  "演出赛事",
  "剧院剧场",
  "博物馆",
  "纪念馆",
  "展览馆",
  "地标建筑",
  "市集",
  "文创街区",
  "城市观光",
  "户外活动",
  "滑雪",
  "漂流",
  "冲浪",
  "潜水",
  "露营",
  "温泉"
] as const;

export const flyaiOperations = {
  search_poi: { command: "search-poi", fields: ["keyword", "cityName", "poiLevel", "category"] },
  search_hotels: { command: "search-hotel", fields: ["keyWords", "destName", "poiName", "checkInDate", "checkOutDate", "maxPrice", "hotelStars", "hotelTypes", "sort", "hotelBedTypes"] },
  search_flight: { command: "search-flight", fields: ["origin", "destination", "depDate", "backDate", "depDateStart", "depDateEnd", "backDateStart", "backDateEnd", "journeyType", "seatClassName", "transportNo", "transferCity", "depHourStart", "depHourEnd", "arrHourStart", "arrHourEnd", "totalDurationHour", "maxPrice", "sortType"] },
  search_domestic_train: { command: "search-train", fields: ["origin", "destination", "depDate", "backDate", "depDateStart", "depDateEnd", "backDateStart", "backDateEnd", "depHourStart", "depHourEnd", "arrHourStart", "arrHourEnd", "totalDurationHour", "seatClassName", "transportNo", "journeyType", "transferCity", "sortType", "maxPrice"] },
} as const;
export type FlyaiCommand = keyof typeof flyaiOperations;

/** Explicit operation and field allowlist for the installed CLI 1.0.16. */
export function flyaiCommandArguments(command: FlyaiCommand, args: Record<string, unknown>): string[] {
  const operation = flyaiOperations[command];
  if (!operation) throw new Error("未注册的 FlyAI 工具。");
  const result: string[] = [operation.command];
  for (const field of operation.fields) {
    if (args[field] !== undefined) {
      result.push(`--${field.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`, String(args[field]));
    }
  }
  return result;
}

export function createFlyaiClient(settings: AppConfig["tools"]["flyai"], environment: Record<string, string>) {
  const run = promisify(execFile);
  const require = createRequire(import.meta.url);
  return async (command: FlyaiCommand, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> => {
    if (!settings.apiKey) throw new Error("FlyAI 凭据未配置。");
    const entry = join(dirname(require.resolve("@fly-ai/flyai-cli/package.json")), "dist/flyai-bundle.cjs");
    let stdout: string;
    try {
      ({ stdout } = await run(process.execPath, [entry, ...flyaiCommandArguments(command, args)], {
        encoding: "utf8", timeout: settings.timeoutMs, maxBuffer: 1_000_000, signal,
        env: { ...environment, FLYAI_API_KEY: settings.apiKey, FLYAI_JSON: "1" },
      }));
    } catch (error) {
      signal?.throwIfAborted();
      const failure = error as { stderr?: string; killed?: boolean; code?: string | number };
      // CLI argument diagnostics are useful to the Agent; never forward raw process output.
      const argumentError = failure.stderr?.match(/^Error: (--[a-z-]+ [^\r\n]+)/m)?.[1]
        ?? failure.stderr?.match(/^error: (required option '--[a-z-]+(?: <[^>]+>)?' not specified)/m)?.[1];
      if (argumentError) {
        const detail = argumentError.split(settings.apiKey).join("[redacted]").slice(0, 550);
        throw new Error(`FlyAI 参数错误：${detail}`);
      }
      if (failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") throw new Error("FlyAI CLI 返回结果过大，请缩小查询范围。");
      if (failure.killed) throw new Error("FlyAI CLI 查询超时，未取得有效结果。");
      throw new Error("FlyAI CLI 执行失败，未取得有效结果。");
    }
    return JSON.parse(stdout.trim()) as unknown;
  };
}
export type FlyaiClient = ReturnType<typeof createFlyaiClient>;
