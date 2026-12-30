> 用户提供的参考字段表。当前接入以官方 CLI 1.0.16 的实际选项为准，未支持的字段不声明给模型。
> 忽略：所有 limit；景点 customTag/showTicket；交通 transferDurationHour；火车 trafficModel/limitHasStock。CLI 支持的日期范围、床型、小时筛选等保留。

### 1. search_poi · 搜索门票

#### 入参

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| keyword | string | 否 | 景点名称关键词（如'故宫','长城'） |
| cityName | string | 否 | 景点所在城市名称（用于缩小景点范围） |
| poiLevel | integer | 否 | 景点等级：1-5 |
| category | string | 否 | 景点类型，可选值：自然风光，山湖田园，森林丛林，峡谷瀑布，沙滩海岛，沙漠草原，人文古迹，古镇古村，历史遗迹，现代建筑，主题公园，博物馆，动物园，植物园，水族馆，滑雪场，温泉，度假村 |
| customTag | string | 否 | 个性化标签，如适合亲子、经典必去、历史古迹、好玩的、冷门小众 |
| showTicket | boolean | 否 | 是否返回门票信息，默认 true |
| limit | integer | 否 | 返回数量，默认 10，最大 20 |

#### 出参

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| status | integer | 状态码，0成功 1失败 |
| message | string | 消息提示 |
| systemMessage | string | 系统消息 |
| data.itemList[].id | string | 景点ID |
| data.itemList[].name | string | 景点名称 |
| data.itemList[].address | string | 景点地址 |
| data.itemList[].mainPic | string | 主图URL |
| data.itemList[].jumpUrl | string | 详情跳转链接 |
| data.itemList[].ticketInfo.ticketName | string | 门票名称 |
| data.itemList[].ticketInfo.price | string | 门票价格 |
| data.itemList[].ticketInfo.priceDate | string | 价格对应日期 |
| data.itemList[].ticketInfo.itemId | string | 门票商品ID（用于佣金查询） |
| data.itemList[].ticketInfo.commissionMoneyYuan | string | 佣金 |
| data.itemList[].ticketInfo.rate | string | 佣金率 |
| data.itemList[].ticketInfo.skuCommissionStruct.<任意键>.commissionMoneyYuan | string | 佣金 |
| data.itemList[].ticketInfo.skuCommissionStruct.<任意键>.rate | string | 佣金率 |
| data.itemList[].ticketInfo.skuCommissionStruct.<任意键>.price | string | 价格 |
| data.itemList[].description | string | 景点描述 |
| data.itemList[].latitude | string | 纬度 |
| data.itemList[].longitude | string | 经度 |
| data.itemList[].freePoiStatus | string | 是否免费景点标识 |
| data.itemList[].poiLevel | string | 景点等级 |
| data.itemList[].category | string | 景点类型 |
| data.itemList[].listRank | string | 列表排序位次 |

### 2. search_hotels · 查询酒店

#### 入参

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| keyWords | string | 否 | 酒店关键词 |
| destName | string | 是 | 目的地城市名称（必填） |
| poiName | string | 否 | 地标/商圈名称 |
| checkInDate | string | 否 | 入住日期 |
| checkOutDate | string | 否 | 离店日期 |
| maxPrice | integer | 否 | 最高价格 |
| hotelStars | string | 否 | 酒店星级 |
| hotelTypes | string | 否 | 酒店类型 |
| sort | string | 否 | 排序方式 |
| hotelBedTypes | string | 否 | 床型：大床房、双床房、多床房，多选用英文逗号分隔 |
| limit | integer | 否 | 返回数量，默认 10，最大 20 |

#### 出参

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| status | integer | 状态码，0成功 1失败 |
| message | string | 消息提示 |
| systemMessage | string | 系统消息 |
| data.itemList[].address | string | 地址，如"环城西路2号" |
| data.itemList[].brandName | string | 品牌名称，如"雷迪森" |
| data.itemList[].decorationTime | string | 装修年份，如"2014" |
| data.itemList[].interestsPoi | string | 周边兴趣点描述，如"近杭州西湖风景名胜区" |
| data.itemList[].latitude | string | 纬度，如"30.259204" |
| data.itemList[].longitude | string | 经度，如"120.159246" |
| data.itemList[].mainPic | string | 主图URL |
| data.itemList[].name | string | 酒店名称，如"杭州望湖宾馆" |
| data.itemList[].price | string | 价格展示，如"¥618" |
| data.itemList[].shId | string | 酒店ID，如"10021423" |
| data.itemList[].star | string | 星级/档次，如"豪华型" |
| data.itemList[].detailUrl | string | 详情页跳转链接 |
| data.itemList[].commissionMoneyYuan | string | 佣金 |
| data.itemList[].rate | string | 佣金率 |

### 3. search_flight · 查询机票

#### 入参

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| origin | string | 是 | 出发地 |
| destination | string | 是 | 目的地 |
| depDate | string | 否 | 出发日期 |
| backDate | string | 否 | 到达/回程日期 |
| depDateStart | string | 否 | 开始出发日期 |
| depDateEnd | string | 否 | 结束出发日期 |
| backDateStart | string | 否 | 开始回程日期 |
| backDateEnd | string | 否 | 结束回程日期 |
| journeyType | integer | 否 | 直达/中转筛选：1：直达 2：中转；不传表示不限制 |
| seatClassName | string | 否 | 飞机舱位等级：头等舱、公务舱、经济舱、超级经济舱；支持多个值，使用英文逗号分隔，多个是或的逻辑 |
| transportNo | string | 否 | 飞机航班号；支持多个值，使用英文逗号分隔，多个是或的逻辑 |
| transferCity | string | 否 | 中转城市，逗号分隔 |
| depHourStart | integer | 否 | 出发时间范围开始小时（24小时制） |
| depHourEnd | integer | 否 | 出发时间范围结束小时（24小时制） |
| arrHourStart | integer | 否 | 到达时间范围开始小时（24小时制） |
| arrHourEnd | integer | 否 | 到达时间范围结束小时（24小时制） |
| transferDurationHour | number | 否 | 换乘时长（单位：小时） |
| maxPrice | integer | 否 | 最高价格限制 |
| sortType | integer | 否 | 排序方式：1：价格高-低、2：推荐排序、3：价格低-高、4：耗时短-长、5：耗时长-短、6：出发早-晚、7：出发晚-早、8：直达优先 |
| limit | integer | 否 | 返回数量，默认 10，最大 20 |

#### 出参

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| status | integer | 状态码，0成功 1失败 |
| message | string | 消息提示 |
| systemMessage | string | 系统消息 |
| data.itemList[].totalDuration | string | 总耗时，单位：分钟 |
| data.itemList[].journeys[].totalDuration | string | 行程耗时，单位：分钟 |
| data.itemList[].journeys[].journeyType | string | 行程类型；1：直达，2：中转 |
| data.itemList[].journeys[].transferDuration | string | 中转耗时，单位：分钟 |
| data.itemList[].journeys[].segments[].depTerm | string | 出发航站楼 |
| data.itemList[].journeys[].segments[].depCityAbroad | boolean | 出发城市是否是国外 |
| data.itemList[].journeys[].segments[].depCityName | string | 出发城市名称 |
| data.itemList[].journeys[].segments[].depCityCode | string | 出发城市码 |
| data.itemList[].journeys[].segments[].depDateTime | string | 出发日期时间（当地时间），格式：yyyy-MM-dd HH:mm:ss |
| data.itemList[].journeys[].segments[].depStationCode | string | 出发机场码 |
| data.itemList[].journeys[].segments[].depStationName | string | 出发机场名称 |
| data.itemList[].journeys[].segments[].depStationShortName | string | 出发机场简称 |
| data.itemList[].journeys[].segments[].arrStationCode | string | 到达机场码 |
| data.itemList[].journeys[].segments[].arrCityAbroad | boolean | 到达城市是否是国外 |
| data.itemList[].journeys[].segments[].arrCityName | string | 到达城市名称 |
| data.itemList[].journeys[].segments[].arrCityCode | string | 到达城市码 |
| data.itemList[].journeys[].segments[].marketingTransportName | string | 市场方交通名称（航司名称） |
| data.itemList[].journeys[].segments[].marketingTransportNo | string | 市场方交通编码（航班号） |
| data.itemList[].journeys[].segments[].miles | string | 里程，单位：公里 |
| data.itemList[].journeys[].segments[].duration | string | 段耗时，单位：分钟 |
| data.itemList[].journeys[].segments[].arrTerm | string | 到达航站楼 |
| data.itemList[].journeys[].segments[].arrStationShortName | string | 到达机场简称 |
| data.itemList[].journeys[].segments[].arrStationName | string | 到达机场名称 |
| data.itemList[].journeys[].segments[].arrWeekAbbrName | string | 到达星期的缩写（当地） |
| data.itemList[].journeys[].segments[].depWeekAbbrName | string | 出发星期的缩写（当地） |
| data.itemList[].journeys[].segments[].arrDateTime | string | 到达日期时间（当地时间），格式：yyyy-MM-dd HH:mm:ss |
| data.itemList[].journeys[].segments[].transportType | string | 交通类型，0：飞机，1：火车 |
| data.itemList[].journeys[].segments[].seatClassName | string | 座位等级/舱等 |
| data.itemList[].journeys[].segments[].quantity | string | 库存 |
| data.itemList[].journeys[].segments[].stopInfos[].cityCode | string | 城市编码 |
| data.itemList[].journeys[].segments[].stopInfos[].cityName | string | 城市名称 |
| data.itemList[].journeys[].segments[].stopInfos[].stationCode | string | 机场编码 |
| data.itemList[].journeys[].segments[].stopInfos[].stationName | string | 机场名称 |
| data.itemList[].journeys[].segments[].stopInfos[].depTerm | string | 出发航站楼 |
| data.itemList[].journeys[].segments[].stopInfos[].arrTerm | string | 到达航站楼 |
| data.itemList[].journeys[].segments[].stopInfos[].depDateTime | string | 出发日期时间，格式：yyyy-MM-dd HH:mm:ss |
| data.itemList[].journeys[].segments[].stopInfos[].arrDateTime | string | 到达日期时间，格式：yyyy-MM-dd HH:mm:ss |
| data.itemList[].journeys[].segments[].stopInfos[].duration | string | 耗时，单位：分钟 |
| data.itemList[].ticketPrice | string | 机票价格 |
| data.itemList[].jumpUrl | string | 跳转链接（移动端） |
| data.itemList[].tags | string[] | 标签列表 |

### 4. search_domestic_train · 查询国内火车票

#### 入参

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| origin | string | 是 | 出发地，支持传城市名、城市ID、场站编码、场站名称（必填） |
| destination | string | 是 | 目的地，支持传城市名、城市ID、场站编码、场站名称（必填） |
| depDate | string | 否 | 出发日期，格式：YYYY-MM-DD |
| backDate | string | 否 | 回程日期，格式：YYYY-MM-DD；需要查询回程火车票时必须指定 |
| depDateStart | string | 否 | 开始出发日期，格式：YYYY-MM-DD |
| depDateEnd | string | 否 | 结束出发日期，格式：YYYY-MM-DD |
| backDateStart | string | 否 | 开始回程日期，格式：YYYY-MM-DD |
| backDateEnd | string | 否 | 结束回程日期，格式：YYYY-MM-DD |
| depHourStart | integer | 否 | 出发时间范围开始小时（24小时制） |
| depHourEnd | integer | 否 | 出发时间范围结束小时（24小时制） |
| arrHourStart | integer | 否 | 到达时间范围开始小时（24小时制） |
| arrHourEnd | integer | 否 | 到达时间范围结束小时（24小时制） |
| totalDurationHour | number | 否 | 总时长（单位：小时） |
| transferDurationHour | number | 否 | 换乘时长（单位：小时） |
| trafficModel | string | 否 | 交通工具类型，火车票：高铁,动车,火车；支持多个值，使用英文逗号分隔，多个是或的逻辑 |
| seatClassName | string | 否 | 座位等级，火车座位等级：无座,硬座,软座,硬卧,软卧,二等座,一等座,商务座；支持多个值，使用英文逗号分隔，多个是或的逻辑 |
| transportNo | string | 否 | 车次号，如G12,G89；支持多个值，使用英文逗号分隔，多个是或的逻辑 |
| journeyType | integer | 否 | 直达/中转筛选：1：直达 2：中转；不传表示不限制 |
| transferCity | string | 否 | 中转城市筛选，指定必须经过的中转城市；支持多个值，使用英文逗号分隔，多个是或的逻辑 |
| sortType | integer | 否 | 排序方式：1：价格高-低、2：推荐排序、3：价格低-高、4：耗时短-长、5：耗时长-短、6：出发早-晚、7：出发晚-早、8：直达优先；不传默认为2 |
| maxPrice | integer | 否 | 最高价格限制 |
| limit | integer | 否 | 结果数量 |
| limitHasStock | boolean | 否 | 是否只看有票；true：只返回有票，false或空：返回所有（包括有票和无票） |

#### 出参

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| status | integer | 状态码，0成功 1失败 |
| message | string | 消息提示 |
| systemMessage | string | 系统消息 |
| data.itemList[].totalDuration | string | 总耗时，单位：分钟 |
| data.itemList[].journeys[].journeyType | string | 行程类型；1：直达，2：中转 |
| data.itemList[].journeys[].totalDuration | string | 行程耗时，单位：分钟 |
| data.itemList[].journeys[].transferDuration | string | 中转耗时，单位：分钟 |
| data.itemList[].journeys[].segments[].depTerm | string | 出发航站楼 |
| data.itemList[].journeys[].segments[].depCityAbroad | boolean | 出发城市是否是国外 |
| data.itemList[].journeys[].segments[].depCityName | string | 出发城市名称 |
| data.itemList[].journeys[].segments[].depCityCode | string | 出发城市码 |
| data.itemList[].journeys[].segments[].depDateTime | string | 出发日期时间（当地时间），格式：yyyy-MM-dd HH:mm:ss |
| data.itemList[].journeys[].segments[].depStationCode | string | 出发站点编码 |
| data.itemList[].journeys[].segments[].depStationName | string | 出发站点名称 |
| data.itemList[].journeys[].segments[].depStationShortName | string | 出发站点简称 |
| data.itemList[].journeys[].segments[].arrStationCode | string | 到达站点编码 |
| data.itemList[].journeys[].segments[].arrCityAbroad | boolean | 到达城市是否是国外 |
| data.itemList[].journeys[].segments[].arrCityName | string | 到达城市名称 |
| data.itemList[].journeys[].segments[].arrCityCode | string | 到达城市码 |
| data.itemList[].journeys[].segments[].marketingTransportName | string | 市场方交通名称（车次类型） |
| data.itemList[].journeys[].segments[].marketingTransportNo | string | 市场方交通编码（车次号） |
| data.itemList[].journeys[].segments[].miles | string | 里程，单位：公里 |
| data.itemList[].journeys[].segments[].duration | string | 段耗时，单位：分钟 |
| data.itemList[].journeys[].segments[].arrTerm | string | 到达航站楼 |
| data.itemList[].journeys[].segments[].arrStationShortName | string | 到达站点简称 |
| data.itemList[].journeys[].segments[].arrStationName | string | 到达站点名称 |
| data.itemList[].journeys[].segments[].arrWeekAbbrName | string | 到达星期的缩写（当地） |
| data.itemList[].journeys[].segments[].depWeekAbbrName | string | 出发星期的缩写（当地） |
| data.itemList[].journeys[].segments[].arrDateTime | string | 到达日期时间（当地时间），格式：yyyy-MM-dd HH:mm:ss |
| data.itemList[].journeys[].segments[].transportType | string | 交通类型，0：飞机，1：火车 |
| data.itemList[].journeys[].segments[].seatClassName | string | 座位等级/舱等 |
| data.itemList[].journeys[].segments[].quantity | string | 库存 |
| data.itemList[].journeys[].segments[].stopInfos[].cityCode | string | 城市编码 |
| data.itemList[].journeys[].segments[].stopInfos[].cityName | string | 城市名称 |
| data.itemList[].journeys[].segments[].stopInfos[].stationCode | string | 站点/机场编码 |
| data.itemList[].journeys[].segments[].stopInfos[].stationName | string | 站点/机场名称 |
| data.itemList[].journeys[].segments[].stopInfos[].depTerm | string | 出发航站楼 |
| data.itemList[].journeys[].segments[].stopInfos[].arrTerm | string | 到达航站楼 |
| data.itemList[].journeys[].segments[].stopInfos[].depDateTime | string | 出发日期时间，格式：yyyy-MM-dd HH:mm:ss |
| data.itemList[].journeys[].segments[].stopInfos[].arrDateTime | string | 到达日期时间，格式：yyyy-MM-dd HH:mm:ss |
| data.itemList[].journeys[].segments[].stopInfos[].duration | string | 耗时，单位：分钟 |
| data.itemList[].price | string | 成人销售价 |
| data.itemList[].jumpUrl | string | 跳转链接（移动端） |
