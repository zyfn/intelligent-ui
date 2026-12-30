(props) => {
  const rawId = props.id !== undefined && props.id !== null ? String(props.id).trim() : "";
  const resolved = useComponentResult(rawId);
  const localeIsZh = Boolean(locale && locale.value && String(locale.value).toLowerCase().startsWith("zh"));
  if (resolved.status === "pending") {
    return (
      <Card variant="default">
        <Col gap="lg">
          <Loading variant="skeleton" lines={3} label={localeIsZh ? "正在更新天气预报…" : "Updating forecast…"} />
          <Row gap="sm" align="stretch">
            {[0,1,2,3,4].map(i => (
              <Col key={String(i)} grow={true}><Loading variant="skeleton" lines={3} /></Col>
            ))}
          </Row>
          <Loading variant="skeleton" lines={1} />
        </Col>
      </Card>
    );
  }
  if (resolved.status !== "resolved") return null;
  const baseState = resolved.state && typeof resolved.state === "object" && !Array.isArray(resolved.state) ? resolved.state : null;
  const baseMeta = resolved.meta && typeof resolved.meta === "object" && !Array.isArray(resolved.meta) ? resolved.meta : null;
  const ref = baseState && baseMeta ? { ...baseState, ...baseMeta } : (baseMeta || baseState);
  if (!ref || typeof ref !== "object") return null;

  const cur = ref.current && typeof ref.current === "object" ? ref.current : {};
  const city = ref.city !== undefined && ref.city !== null ? String(ref.city).trim() : "";
  const rawDate = ref.date !== undefined ? ref.date : "";
  const rawCondition = ref.condition !== undefined ? ref.condition : (cur.condition !== undefined ? cur.condition : "");
  const rawTemp = ref.temp !== undefined ? ref.temp : (cur.tempC !== undefined ? (String(cur.tempC) + "°C") : undefined);
  const rawTempRange = ref.tempRange;
  const rawHumidity = ref.humidity !== undefined ? ref.humidity : cur.humidity;
  const rawWind = ref.wind !== undefined ? ref.wind : cur.windKmh;
  const rawTip = ref.tip;

  const hourly = Array.isArray(ref.hourly) ? ref.hourly.filter(h => h && typeof h === "object") : [];
  const daily = Array.isArray(ref.daily) ? ref.daily.filter(d => d && typeof d === "object") : [];
  const showHourly = hourly.length >= 2 && daily.length <= 1;
  const showDaily = !showHourly && daily.length >= 2;
  const isZh = localeIsZh || /[\u4e00-\u9fff]/.test(city + String(rawCondition || "") + String(rawDate || ""));

  const formatTempValue = (raw, keepUnit) => {
    if (raw === undefined || raw === null) return "";
    if (typeof raw === "number") {
      return Number.isFinite(raw) ? String(Math.round(raw)) + "°" : "";
    }
    const s = String(raw).trim();
    if (!s) return "";
    const rangeMatch = /^(-?\d+(?:\.\d+)?)\s*(?:°[CF]?|[℃℉])?\s*[–—~～-]\s*(-?\d+(?:\.\d+)?)\s*(°[CF]|[℃℉]|°)?$/i.exec(s);
    if (rangeMatch) {
      const a = Math.round(Number(rangeMatch[1]));
      const b = Math.round(Number(rangeMatch[2]));
      const rawUnit = rangeMatch[3] || "";
      const normUnit = rawUnit === "℃" ? "°C" : (rawUnit === "℉" ? "°F" : rawUnit);
      const suffix = keepUnit && normUnit && normUnit !== "°" ? normUnit : "°";
      return String(a) + "°–" + String(b) + suffix;
    }
    const singleMatch = /^(-?\d+(?:\.\d+)?)\s*(°[CF]|[℃℉]|°)?$/i.exec(s);
    if (singleMatch) {
      const n = Math.round(Number(singleMatch[1]));
      const rawUnit = singleMatch[2] || "";
      const normUnit = rawUnit === "℃" ? "°C" : (rawUnit === "℉" ? "°F" : rawUnit);
      const suffix = keepUnit && normUnit ? normUnit : "°";
      return String(n) + suffix;
    }
    return /[°℃℉]/.test(s) ? s : s + "°";
  };

  const isTempRangeText = (s) => /-?\d+°?\s*[–—~～-]\s*-?\d+/.test(String(s || ""));
  const singleDay = daily.length === 1 ? daily[0] : null;
  let shownTemp = formatTempValue(rawTemp, true);
  if (!shownTemp && singleDay && singleDay.low !== undefined && singleDay.high !== undefined) {
    const lo = formatTempValue(singleDay.low, false);
    const hi = formatTempValue(singleDay.high, false);
    if (lo && hi) shownTemp = lo + "–" + hi;
  }
  if (!city && !shownTemp && !rawCondition) return null;
  const shownRange = formatTempValue(rawTempRange, false);

  const matchWeatherIcon = (raw) => {
    const s = String(raw || "").toLowerCase();
    if (/雷|storm|thunder/.test(s)) return "cloud-bolt";
    if (/雪|snow|sleet/.test(s)) return "cloud-snow";
    if (/雨|rain|shower|drizzle/.test(s)) return "cloud-rain";
    if (/晴到多云|晴间多云|局部多云|多云转晴|晴转多云|partly|mainly clear/.test(s)) return "cloud-sun";
    if (/晴|clear|sunny/.test(s)) return "sun";
    if (/风|wind/.test(s)) return "wind";
    if (/云|阴|雾|霾|cloud|overcast|fog|mist|haze/.test(s)) return "cloud";
    return "";
  };
  const weatherIcon = (primary, fallback) =>
    matchWeatherIcon(primary) || matchWeatherIcon(fallback) || "cloud";

  const fallbackCond = (singleDay && singleDay.condition)
    || (daily.length > 0 && daily[0] && daily[0].condition)
    || (hourly.length > 0 && hourly[0] && hourly[0].condition)
    || "";
  const displayCondition = String(rawCondition || fallbackCond || "").trim();

  const formatHeaderDate = (raw) => {
    const s = String(raw || "").trim();
    const iso = /^\d{4}-0?(\d{1,2})-0?(\d{1,2})$/.exec(s);
    if (iso) {
      return isZh ? (iso[1] + "月" + iso[2] + "日") : (iso[1] + "/" + iso[2]);
    }
    return s;
  };
  const shortDay = (raw) => {
    const s = String(raw || "").trim();
    const iso = /^\d{4}-0?(\d{1,2})-0?(\d{1,2})$/.exec(s);
    if (iso) return iso[1] + "/" + iso[2];
    const cnDate = /^0?(\d{1,2})月0?(\d{1,2})日/.exec(s);
    if (cnDate) return cnDate[1] + "/" + cnDate[2];
    return s.length > 8 ? s.slice(0, 8) : s;
  };
  const shortHour = (raw) => {
    const s = String(raw || "").trim();
    const iso = /T(\d{2}:\d{2})/.exec(s);
    if (iso) return iso[1];
    return s.length > 8 ? s.slice(0, 8) : s;
  };
  const parseNum = (raw) => {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
    const m = /-?\d+(?:\.\d+)?/.exec(String(raw ?? ""));
    return m ? Number(m[0]) : NaN;
  };
  const formatRainProb = (raw) => {
    const n = parseNum(raw);
    return Number.isFinite(n) && n >= 20 && n <= 100 ? String(Math.round(n)) + "%" : "";
  };

  const includeRange = Boolean(
    shownRange &&
    !isTempRangeText(shownTemp) &&
    !displayCondition.includes(shownRange.replace(/°/g, ""))
  );
  const summaryParts = [];
  if (displayCondition) summaryParts.push(displayCondition);
  if (includeRange) summaryParts.push(shownRange);
  if (rawHumidity != null && String(rawHumidity).trim()) {
    const humidity = String(rawHumidity).trim();
    const humidNumber = /^\d+(?:\.\d+)?%?$/.test(humidity);
    if (!humidNumber || parseNum(humidity) <= 100) {
      summaryParts.push(humidNumber ? (isZh ? "湿度 " : "Humidity ") + humidity.replace(/%$/, "") + "%" : humidity);
    }
  }
  if (rawWind != null && String(rawWind).trim()) {
    const wind = String(rawWind).trim();
    summaryParts.push(ref.wind === undefined && /^\d+(?:\.\d+)?$/.test(wind)
      ? (isZh ? "风速 " : "Wind ") + wind + " km/h" : wind);
  }
  const summaryLine = summaryParts.join(" · ");
  const headerDate = formatHeaderDate(rawDate);
  const heroIcon = weatherIcon(displayCondition || rawCondition, fallbackCond);
  const timeline = showHourly ? hourly : daily;
  const hasRain = timeline.some(t => formatRainProb(t.rainProb !== undefined ? t.rainProb : t.precip));
  const forecastTitle = showHourly
    ? (isZh ? "逐小时" : "Hourly")
    : (isZh ? String(daily.length) + " 日预报" : String(daily.length) + "-day forecast");
  const guide = [];
  if (showDaily) guide.push(isZh ? "最高 / 最低" : "High / low");
  if (hasRain) guide.push(isZh ? "降水 ≥20%" : "Rain ≥20%");

  const strip = showHourly || showDaily ? (
    <Row layout="strip" scrollable={true} align="stretch" gap="xs">
      {timeline.map((sample, idx) => {
        const title = showHourly ? shortHour(sample.time || sample.label) : shortDay(sample.day || sample.label);
        const current = sample.temp !== undefined ? sample.temp : sample.tempC;
        const high = formatTempValue(showHourly ? current : sample.high, false);
        const low = showDaily ? formatTempValue(sample.low, false) : "";
        const rain = formatRainProb(sample.rainProb !== undefined ? sample.rainProb : sample.precip);
        return (
          <Col key={String(idx)} align="center" gap="xs">
            <Text variant="micro" weight="medium" maxLines={1}>{title}</Text>
            <Icon name={weatherIcon(sample.condition, heroIcon)} size="md" color="default" />
            {high ? <Text variant="caption" weight="semibold" tabularNums={true}>{high}</Text> : null}
            {low ? <Text variant="caption" color="secondary" tabularNums={true}>{low}</Text> : null}
            {rain ? <Text variant="micro" color="info" tabularNums={true}>{rain}</Text> : null}
          </Col>
        );
      })}
    </Row>
  ) : null;

  return (
    <Card variant="default">
      <Col gap="xs">
        <Row justify="between" align="center" gap="md">
          <Col grow={true} gap="xs">
            <Row align="baseline" gap="xs" wrap="wrap">
              <Text variant="caption" weight="semibold">{city}</Text>
              {headerDate ? <Text variant="micro" color="secondary">{headerDate}</Text> : null}
            </Row>
            {shownTemp ? <Text variant="number-lg" tabularNums={true}>{shownTemp}</Text> : null}
          </Col>
          <Icon name={heroIcon} size="lg" color="default" />
        </Row>
        {summaryLine ? <Text variant="caption" color="secondary">{summaryLine}</Text> : null}
      </Col>
      {strip && (guide.length || timeline.length > 5) ? (
        <Col gap="sm">
          <Row align="baseline" gap="sm" wrap="wrap">
            <Text variant="caption" weight="medium">{forecastTitle}</Text>
            {guide.length ? <Text variant="micro" color="secondary">{guide.join(" · ")}</Text> : null}
          </Row>
          {strip}
        </Col>
      ) : strip}
      {rawTip ? <Text variant="caption" color="secondary">{String(rawTip)}</Text> : null}
    </Card>
  );
}
