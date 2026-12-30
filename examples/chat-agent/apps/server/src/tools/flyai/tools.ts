import { withEntities } from "../ui-results";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { Type, type TSchema } from "@earendil-works/pi-ai";
import { createAgentTool } from "../define-tool";
import { flyaiResultAdapter } from "./result-adapter";
import { flyaiPoiCategories, type FlyaiClient, type FlyaiCommand } from "./client";

// Result fields are normalized by the adapter; keep only action boundaries here.
const usageBoundary = "用返回的短 id 展示匹配项。住宿和景点用 ProductCard，交通用 TransportCard。图片与链接由宿主绑定，查询不代表已下单。";

export function createFlyaiTools(client: FlyaiClient): AgentTool[] {
  function tool(command: FlyaiCommand, label: string, description: string, fields: Record<string, TSchema>) {
    return createAgentTool(`flyai_${command}`, label, `${description}\n${usageBoundary}`, Type.Object(fields, { additionalProperties: false }),
      (args, signal) => client(command, args, signal), withEntities(command, flyaiResultAdapter(command)));
  }
  return [
    tool("search_poi", "FlyAI 门票景点查询", "查询景点、门票、真实图片与详情；未返回票价不等于免费。", {
      keyword: Type.Optional(Type.String({"description": "景点名称关键词（如'故宫','长城'）"})),
      cityName: Type.String({description: "景点所在城市名称（必填）", minLength: 1}),
      poiLevel: Type.Optional(Type.Integer({"description": "景点等级：1-5；只按已知等级或用户指定筛选，未知时省略", "minimum": 1, "maximum": 5})),
      category: Type.Optional(Type.Union(flyaiPoiCategories.map(value => Type.Literal(value)), { description: "景点类型；分类不确定时省略，不额外限制关键词查询" })),
    }),
    tool("search_hotels", "FlyAI 酒店查询", "查询酒店核心资料、图片、详情及参考报价；具体住宿报价应使用用户确认的入住和离店日期，不保证库存或预订成功。", {
      keyWords: Type.Optional(Type.String({"description": "酒店关键词"})),
      destName: Type.String({"description": "目的地国家、省、市或区县（必填）"}),
      poiName: Type.Optional(Type.String({"description": "地标/商圈名称"})),
      checkInDate: Type.Optional(Type.String({"description": "入住日期", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      checkOutDate: Type.Optional(Type.String({"description": "离店日期", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      maxPrice: Type.Optional(Type.Integer({"description": "最高价格", "minimum": 0})),
      hotelStars: Type.Optional(Type.String({"description": "酒店星级"})),
      hotelTypes: Type.Optional(Type.String({"description": "酒店类型"})),
      sort: Type.Optional(Type.String({"description": "排序方式"})),
      hotelBedTypes: Type.Optional(Type.String({"description": "床型：king（大床房）、twin（双床房）、multi（多床房），多选用英文逗号分隔"})),
    }),
    tool("search_flight", "FlyAI 机票查询", "查询机票及直达/中转方案，支持确定日期或日期范围；省略日期前应确认用户接受灵活查询。返回时刻为当地时间，耗时为分钟，报价不保证余票或出票。", {
      origin: Type.String({"description": "出发地"}),
      destination: Type.String({"description": "目的地"}),
      depDate: Type.Optional(Type.String({"description": "出发日期", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      backDate: Type.Optional(Type.String({"description": "回程日期（不是到达日期）", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      depDateStart: Type.Optional(Type.String({"description": "开始出发日期", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      depDateEnd: Type.Optional(Type.String({"description": "结束出发日期", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      backDateStart: Type.Optional(Type.String({"description": "开始回程日期", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      backDateEnd: Type.Optional(Type.String({"description": "结束回程日期", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      journeyType: Type.Optional(Type.Integer({"description": "直达/中转筛选：1：直达 2：中转；不传表示不限制", "minimum": 1, "maximum": 2})),
      seatClassName: Type.Optional(Type.String({"description": "飞机舱位等级：头等舱、公务舱、经济舱、超级经济舱；支持多个值，使用英文逗号分隔，多个是或的逻辑"})),
      transportNo: Type.Optional(Type.String({"description": "飞机航班号；支持多个值，使用英文逗号分隔，多个是或的逻辑"})),
      transferCity: Type.Optional(Type.String({"description": "中转城市，逗号分隔"})),
      depHourStart: Type.Optional(Type.Integer({"description": "出发时间范围开始小时（24小时制）", "minimum": 0, "maximum": 23})),
      depHourEnd: Type.Optional(Type.Integer({"description": "出发时间范围结束小时（24小时制）", "minimum": 0, "maximum": 23})),
      arrHourStart: Type.Optional(Type.Integer({"description": "到达时间范围开始小时（24小时制）", "minimum": 0, "maximum": 23})),
      arrHourEnd: Type.Optional(Type.Integer({"description": "到达时间范围结束小时（24小时制）", "minimum": 0, "maximum": 23})),
      totalDurationHour: Type.Optional(Type.Number({ description: "最长总时长，小时", minimum: 0 })),
      maxPrice: Type.Optional(Type.Integer({"description": "最高价格限制", "minimum": 0})),
      sortType: Type.Optional(Type.Integer({"description": "排序方式：1：价格高-低、2：推荐排序、3：价格低-高、4：耗时短-长、5：耗时长-短、6：出发早-晚、7：出发晚-早、8：直达优先", "minimum": 1, "maximum": 8})),
    }),
    tool("search_domestic_train", "FlyAI 国内火车票查询", "查询国内火车、高铁及中转方案；保留用户指定的城市或车站范围。返回时刻为当地时间，耗时为分钟；缺失库存不能当成有票。", {
      origin: Type.String({"description": "出发地，支持传城市名、城市ID、场站编码、场站名称（必填）"}),
      destination: Type.String({"description": "目的地，支持传城市名、城市ID、场站编码、场站名称（必填）"}),
      depDate: Type.Optional(Type.String({"description": "出发日期，格式：YYYY-MM-DD", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      backDate: Type.Optional(Type.String({"description": "回程日期，格式：YYYY-MM-DD；需要查询回程火车票时必须指定", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      depDateStart: Type.Optional(Type.String({"description": "开始出发日期，格式：YYYY-MM-DD", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      depDateEnd: Type.Optional(Type.String({"description": "结束出发日期，格式：YYYY-MM-DD", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      backDateStart: Type.Optional(Type.String({"description": "开始回程日期，格式：YYYY-MM-DD", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      backDateEnd: Type.Optional(Type.String({"description": "结束回程日期，格式：YYYY-MM-DD", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"})),
      depHourStart: Type.Optional(Type.Integer({"description": "出发时间范围开始小时（24小时制）", "minimum": 0, "maximum": 23})),
      depHourEnd: Type.Optional(Type.Integer({"description": "出发时间范围结束小时（24小时制）", "minimum": 0, "maximum": 23})),
      arrHourStart: Type.Optional(Type.Integer({"description": "到达时间范围开始小时（24小时制）", "minimum": 0, "maximum": 23})),
      arrHourEnd: Type.Optional(Type.Integer({"description": "到达时间范围结束小时（24小时制）", "minimum": 0, "maximum": 23})),
      totalDurationHour: Type.Optional(Type.Number({"description": "总时长（单位：小时）", "minimum": 0})),
      seatClassName: Type.Optional(Type.String({"description": "座位等级，火车座位等级：无座,硬座,软座,硬卧,软卧,二等座,一等座,商务座；支持多个值，使用英文逗号分隔，多个是或的逻辑"})),
      transportNo: Type.Optional(Type.String({"description": "车次号，如G12,G89；支持多个值，使用英文逗号分隔，多个是或的逻辑"})),
      journeyType: Type.Optional(Type.Integer({"description": "直达/中转筛选：1：直达 2：中转；不传表示不限制", "minimum": 1, "maximum": 2})),
      transferCity: Type.Optional(Type.String({"description": "中转城市筛选，指定必须经过的中转城市；支持多个值，使用英文逗号分隔，多个是或的逻辑"})),
      sortType: Type.Optional(Type.Integer({"description": "排序方式：1：价格高-低、2：推荐排序、3：价格低-高、4：耗时短-长、5：耗时长-短、6：出发早-晚、7：出发晚-早、8：直达优先；不传默认为2", "minimum": 1, "maximum": 8})),
      maxPrice: Type.Optional(Type.Integer({"description": "最高价格限制", "minimum": 0})),
    }),
  ];
}
