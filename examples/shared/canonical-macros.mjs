/**
 * Single Source of Truth for the 5 canonical Tier-2 Composite Extension Macros
 * (`Price`, `ProductCard`, `TransportCard`, `WeatherCard`, `FollowUpBar`)
 * shared across `examples/gallery/` (esbuild -> Apple JavaScriptCore) and
 * `examples/chat-agent/` (Node ESM server).
 *
 * Intentionally contains ZERO Node.js built-in imports and takes `defineComposite`
 * as a parameter so both workspace package imports and standalone esbuild bundles
 * reuse the exact same macro definitions with zero drift.
 */

export function createCanonicalMacros(defineComposite) {
  return {
    Price: defineComposite({
      version: "1.1.0",
      priority: 2,
      whenToUse: "Standalone formatted currency readouts with optional discount original price, unit, or tax subtext.",
      whenNotToUse: "Inline prices inside prose sentences or numeric cells inside a <Table>.",
      fallbackGuidance: "Render prices directly inside <Text tabularNums={true}> or table cells.",
      description:
        "Tabular price readout: scaled bold currency/whole/fraction inline typography, compact unit suffix, strikethrough original price, warning-tinted promotion, and secondary subtext.",
      props: {
        amount: { type: "number | string", required: true },
        currency: { type: "string" },
        unit: { type: "string" },
        original: { type: "number | string" },
        promotion: { type: "string" },
        subtext: { type: "string" },
      },
      propsSummary:
        'amount: number | string, currency?: "$" | "USD" | "EUR" | "GBP" | "JPY" | "CNY" | "¥", unit?: string, original?: number | string, promotion?: string, subtext?: string',
      example: '<Price amount={189} currency="$" original={239} unit="/night" subtext="Taxes included" />',
      source: `(props) => {
        const normalizeCurrency = (raw) => {
          const trimmed = String(raw || "").trim();
          if (!trimmed) return "";
          const upper = trimmed.toUpperCase();
          if (upper === "USD" || trimmed === "$") return "$";
          if (upper === "EUR" || trimmed === "€") return "€";
          if (upper === "GBP" || trimmed === "£") return "£";
          if (upper === "CNY" || upper === "RMB" || upper === "JPY" || trimmed === "¥" || trimmed === "￥") return "¥";
          if (upper === "HKD" || upper === "HK$") return "HK$";
          if (upper === "TWD" || upper === "NT$") return "NT$";
          if (upper === "KRW" || trimmed === "₩") return "₩";
          if (upper === "INR" || trimmed === "₹") return "₹";
          if (/^[A-Z]{2,4}$/.test(upper)) return upper + "\\u00A0";
          return trimmed;
        };

        const explicitEmptyCurrency = props.currency === "";
        const hasCurrency = props.currency !== undefined && props.currency !== null && String(props.currency).trim() !== "";
        const currency = explicitEmptyCurrency ? "" : (hasCurrency ? normalizeCurrency(props.currency) : "¥");
        const unit = props.unit ? String(props.unit).trim() : "";
        const promotion = props.promotion ? String(props.promotion).trim() : "";
        const subtext = (props.subtext || props.priceNote) ? String(props.subtext || props.priceNote).trim() : "";

        const cleanedAmount = typeof props.amount === "number" ? String(props.amount) : String(props.amount ?? "").trim();
        const rawAmount = typeof props.amount === "number"
          ? props.amount
          : (/^\\d[\\d,]*(?:\\.\\d+)?$/.test(cleanedAmount) ? Number(cleanedAmount.replace(/,/g, "")) : NaN);
        const isNumeric = Number.isFinite(rawAmount) && rawAmount >= 0;

        if (!isNumeric) {
          const amountStr = cleanedAmount;
          const displayPrice = (!explicitEmptyCurrency && hasCurrency && /^[0-9]/.test(amountStr)) ? (currency + amountStr) : amountStr;
          return (
            <Col align="start">
              <Row align="baseline" wrap="wrap">
                <Text variant="number-md" tabularNums={true}>
                  <Text variant="number-md" weight="bold">{displayPrice}</Text>
                  {unit ? <Text variant="micro" weight="normal" color="secondary">{unit}</Text> : null}
                </Text>
              </Row>
              {promotion ? <Text variant="caption" color="warning">{promotion}</Text> : null}
              {subtext ? <Text variant="caption" color="secondary">{subtext}</Text> : null}
            </Col>
          );
        }

        const cents = Math.round(rawAmount * 100);
        const whole = String(Math.floor(cents / 100));
        const rem = cents % 100;
        const fraction = rem === 0 ? "" : ("." + (rem < 10 ? "0" + String(rem) : String(rem)));

        const origNum = typeof props.original === "number"
          ? props.original
          : Number(String(props.original ?? "").replace(/[^0-9.]/g, ""));
        const origCents = Number.isFinite(origNum) && origNum >= 0 ? Math.round(origNum * 100) : 0;
        const showOriginal = origCents > cents;
        const origWhole = String(Math.floor(origCents / 100));
        const origRem = origCents % 100;
        const origFrac = origRem === 0 ? "" : ("." + (origRem < 10 ? "0" + String(origRem) : String(origRem)));
        const origText = showOriginal ? (currency + origWhole + origFrac) : "";

        return (
          <Col align="start">
            <Row align="baseline" wrap="wrap">
              <Text variant="number-md" tabularNums={true}>
                {currency ? <Text variant="micro" weight="bold">{currency}</Text> : null}
                <Text variant="number-md" weight="bold">{whole}</Text>
                {fraction ? <Text variant="number-sm" weight="bold">{fraction}</Text> : null}
                {unit ? <Text variant="micro" weight="normal" color="secondary">{unit}</Text> : null}
              </Text>
              {origText ? (
                <Text variant="micro" color="tertiary" strikethrough={true} tabularNums={true}>{origText}</Text>
              ) : null}
            </Row>
            {promotion ? <Text variant="caption" color="warning">{promotion}</Text> : null}
            {subtext ? <Text variant="caption" color="secondary">{subtext}</Text> : null}
          </Col>
        );
      }`,
    }),

    ProductCard: defineComposite({
      version: "1.1.0",
      priority: 1,
      whenToUse: "Discrete commercial or entity options (hotels, stays, products, venues) with pricing, attributes, or photography.",
      whenNotToUse: "Abstract concepts, pure prose recommendations without concrete items, or dense multi-column comparisons.",
      requiredDecisionFields: ["title", "price or key attributes", "verified image when available"],
      fallbackGuidance: "Use a flat <Table> or concise Markdown list when items lack distinct card metadata.",
      description:
        "Entity product/hotel/venue card: 8pt-inset 16:9 top artwork or 8pt-inset 2:3 leading thumbnail, caption above neutral pill tags, and <Price> + pill CTA footer.",
      props: {
        title: { type: "string", required: true },
        subtitle: { type: "string" },
        description: { type: "string" },
        badge: { type: "string" },
        image: { type: "string | object" },
        imagePosition: { type: "string" },
        tags: { type: "array" },
        highlights: { type: "array" },
        price: { type: "number | string | object" },
        action: { type: "object" },
        ctaLabel: { type: "string" },
        ctaUrl: { type: "string" },
      },
      propsSummary:
        'title: string, subtitle?: string, description?: string, badge?: string, image?: string | { src: string, alt?: string, position?: "top" | "leading" }, tags?: string[] (max 3), price?: number | string | { amount, currency?, unit?, original?, promotion?, subtext? }, action?: { label: string, url?: string, message?: string }',
      example:
        '<ProductCard title="Linen Desk Lamp" subtitle="Warm 2700K LED" badge="Editor\'s Pick" image={{ src: "https://...", position: "top" }} tags={["Dimmable", "USB-C"]} price={{ amount: 189, currency: "$" }} action={{ label: "Inspect", message: "Compare specs" }} />',
      positiveExamples: [
        "Recommend 3 boutique stays in Kyoto with photos and nightly rates",
        "Compare 2 espresso machines with specs and pricing",
      ],
      negativeExamples: [
        "Explain general tips for picking a hotel neighborhood (use Markdown prose)",
      ],
      source: `(props) => {
        const rawImg = props.image !== undefined ? props.image : (props.imageUrl || null);
        const imgObj = typeof rawImg === "string"
          ? { src: rawImg, alt: props.title }
          : (rawImg && typeof rawImg === "object"
              ? { src: rawImg.src || rawImg.url || "", alt: rawImg.alt, position: rawImg.position }
              : null);
        const imgSrc = imgObj && typeof imgObj.src === "string" ? imgObj.src.trim() : "";
        const hasImg = imgSrc.startsWith("https://") || imgSrc.startsWith("http://") || imgSrc.startsWith("/");
        const isLeading = hasImg && (imgObj.position === "leading" || props.imagePosition === "leading");

        const rawPrice = props.price;
        const priceObj = typeof rawPrice === "number" || typeof rawPrice === "string"
          ? { amount: rawPrice }
          : (rawPrice && typeof rawPrice === "object" ? rawPrice : null);
        const hasPrice = Boolean(priceObj && priceObj.amount !== undefined && priceObj.amount !== null && String(priceObj.amount).trim() !== "");

        const rawAction = props.action && typeof props.action === "object" ? props.action : null;
        const actionUrl = (rawAction && rawAction.url ? String(rawAction.url).trim() : "") || (props.ctaUrl ? String(props.ctaUrl).trim() : "");
        const actionLabel = (rawAction && rawAction.label ? String(rawAction.label).trim() : "")
          || (props.ctaLabel ? String(props.ctaLabel).trim() : "")
          || (actionUrl ? "Open" : ((rawAction && rawAction.message) ? "Details" : ""));
        const actionMsg = (rawAction && rawAction.message ? String(rawAction.message).trim() : "")
          || (!actionUrl && actionLabel ? ("Tell me more about " + String(props.title || actionLabel)) : "");
        const hasAction = Boolean(actionLabel && (actionUrl || actionMsg));
        const actionEnvelope = actionUrl
          ? { type: "open_url", payload: { url: actionUrl } }
          : { type: "continue_conversation", payload: { message: actionMsg || ("Tell me more about " + String(props.title || "")) } };

        const badgeText = props.badge ? String(props.badge).trim() : "";
        const rawTags = Array.isArray(props.tags)
          ? props.tags
          : (Array.isArray(props.highlights) ? props.highlights : []);
        const tags = [];
        const seenTags = new Set();
        if (isLeading && badgeText) {
          seenTags.add(badgeText);
          tags.push(badgeText);
        }
        for (const t of rawTags) {
          const s = t ? String(t).trim() : "";
          if (s && !seenTags.has(s) && tags.length < 3) {
            seenTags.add(s);
            tags.push(s);
          }
        }
        const hasFooter = Boolean(hasPrice || hasAction);

        const titleBlock = (!isLeading && badgeText) ? (
          <Row justify="between" align="start">
            <Col grow={true}>
              <Title level={2} maxLines={2} truncate={true}>{String(props.title || "")}</Title>
            </Col>
            <Badge color="secondary" variant="soft" pill={true}>{badgeText}</Badge>
          </Row>
        ) : (
          <Title level={isLeading ? 3 : 2} maxLines={2} truncate={true}>{String(props.title || "")}</Title>
        );

        const infoBlock = (
          <Col>
            {titleBlock}
            {props.subtitle ? <Text variant="caption" color="secondary" maxLines={2} truncate={true}>{String(props.subtitle)}</Text> : null}
            {props.description ? (
              <Text variant="caption" color="secondary" maxLines={isLeading ? 2 : 3} truncate={true}>{String(props.description)}</Text>
            ) : null}
            {tags.length > 0 ? (
              <Row wrap="wrap">
                {tags.map((tag, idx) => (
                  <Badge key={String(idx)} color="secondary" variant="soft" pill={true}>{String(tag)}</Badge>
                ))}
              </Row>
            ) : null}
          </Col>
        );

        const footerRow = hasFooter ? (
          <Row justify="between" align="center">
            {hasPrice ? (
              <Price
                amount={priceObj.amount}
                currency={priceObj.currency}
                unit={priceObj.unit}
                original={priceObj.original}
                promotion={priceObj.promotion}
                subtext={priceObj.subtext}
              />
            ) : <Spacer />}
            {hasAction ? (
              <Button
                variant="solid"
                color="primary"
                pill={true}
                label={actionLabel}
                action={actionEnvelope}
              />
            ) : null}
          </Row>
        ) : null;

        if (isLeading) {
          return (
            <Card variant="default">
              <Row align="stretch">
                <Image
                  src={imgSrc}
                  alt={String(imgObj.alt || props.title || "")}
                  size="thumb"
                  aspectRatio={2 / 3}
                  fit="cover"
                  radius="lg"
                  hideOnFailure={true}
                />
                {hasFooter ? (
                  <Col grow={true} justify="between">
                    {infoBlock}
                    {footerRow}
                  </Col>
                ) : (
                  <Col grow={true}>{infoBlock}</Col>
                )}
              </Row>
            </Card>
          );
        }

        return (
          <Card variant="default">
            {hasImg ? (
              <Image
                src={imgSrc}
                alt={String(imgObj.alt || props.title || "")}
                aspectRatio={16 / 9}
                fit="cover"
                radius="lg"
                hideOnFailure={true}
              />
            ) : null}
            {infoBlock}
            {footerRow}
          </Card>
        );
      }`,
    }),

    TransportCard: defineComposite({
      version: "1.1.0",
      priority: 1,
      whenToUse: "Concrete flight, high-speed rail, bus, or ferry itineraries with origin, destination, and departure/arrival times.",
      whenNotToUse: "High-level travel routing advice without concrete leg times or fare details.",
      requiredDecisionFields: [
        "segments (origin, destination, times, duration)",
        "price (ALWAYS pass structured price={{ amount, currency, subtext }} whenever ticket fare is known — never put price only inside details)",
        'action (ALWAYS include action={{ label: "立即预订" / "预订车次", url: bookingUrl }} when tool returns bookingUrl, or action={{ label: "查看详情", message: "..." }} for follow-up)',
      ],
      fallbackGuidance: "Use a compact <Table> or Markdown summary when exact transit schedules are unavailable.",
      description:
        "Multi-leg flight, rail, bus, taxi, or ferry itinerary card: station names flanking a dashed colored-icon track, large tabular times, overnight +Nd warning label, dates, details, and perforated ticket-stub <Price> footer.",
      props: {
        segments: { type: "array", required: true },
        tags: { type: "array" },
        highlights: { type: "array" },
        price: { type: "number | string | object" },
        bookingUrl: { type: "string" },
        action: { type: "object" },
        ctaLabel: { type: "string" },
      },
      propsSummary:
        'segments: [{ mode: "flight"|"train"|"bus"|"taxi"|"ferry", from: { name, time?, date? }, to: { name, time?, date?, dayOffset? }, duration?, tag?, details? }], price?: { amount, currency?, unit?, original?, subtext? }, bookingUrl?: string, action?: { label: string, url?: string, message?: string }',
      example:
        '<TransportCard segments={[{ mode: "train", from: { name: "上海虹桥", time: "08:00" }, to: { name: "北京南", time: "12:28" }, duration: "4h 28m", tag: "Direct", details: "G6 复兴号 · 二等座" }]} price={{ amount: 662, currency: "¥", subtext: "二等座" }} action={{ label: "立即预订", url: "https://..." }} />',
      positiveExamples: [
        "Show morning flights from Shanghai to Chengdu with times and fares",
        "Compare direct high-speed trains from Tokyo to Kyoto",
      ],
      negativeExamples: [
        "Explain how airport transfers work in Tokyo (use Markdown prose)",
      ],
      source: `(props) => {
        const segments = Array.isArray(props.segments) && props.segments.length > 0 ? props.segments : [];
        const iconForMode = (rawMode) => {
          const mode = String(rawMode || "flight").trim().toLowerCase();
          if (mode === "train" || mode === "rail") return "train";
          if (mode === "bus" || mode === "shuttle") return "bus";
          if (mode === "taxi" || mode === "car") return "car";
          if (mode === "ferry" || mode === "ship") return "ship";
          return "plane";
        };
        const colorForMode = (rawMode) => {
          const mode = String(rawMode || "flight").trim().toLowerCase();
          if (mode === "train" || mode === "rail") return "success";
          if (mode === "bus" || mode === "shuttle") return "default";
          if (mode === "taxi" || mode === "car") return "danger";
          if (mode === "ferry" || mode === "ship") return "default";
          return "info";
        };
        const tagLabel = (rawTag, isZh) => {
          if (!rawTag) return "";
          const lower = String(rawTag).trim().toLowerCase();
          if (lower === "direct") return isZh ? "直达" : "Direct";
          if (lower === "outbound") return isZh ? "去程" : "Outbound";
          if (lower === "return") return isZh ? "返程" : "Return";
          if (lower === "stopover") return isZh ? "经停" : "Stopover";
          if (lower === "transfer" || lower === "connecting") return isZh ? "中转" : "Transfer";
          return String(rawTag).trim();
        };
        let priceObj = typeof props.price === "number" || typeof props.price === "string"
          ? { amount: props.price }
          : (props.price && typeof props.price === "object" ? props.price : null);
        if (!priceObj || priceObj.amount === undefined || priceObj.amount === null || String(priceObj.amount).trim() === "") {
          for (const seg of segments) {
            const det = seg && seg.details ? String(seg.details) : "";
            const m = /([¥$€£])\\s*(\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?)/.exec(det)
              || /(CNY|USD|EUR|GBP|JPY|HK\\$)\\s*(\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?)/i.exec(det);
            if (m) {
              priceObj = { amount: m[2].replace(/,/g, ""), currency: m[1] };
              break;
            }
          }
        }
        const hasPrice = Boolean(priceObj && priceObj.amount !== undefined && priceObj.amount !== null && String(priceObj.amount).trim() !== "");
        const fallbackBookingUrl = props.bookingUrl ? String(props.bookingUrl).trim() : "";
        const rawAction = props.action && typeof props.action === "object" ? props.action : null;
        const actionUrl = (rawAction && rawAction.url ? String(rawAction.url).trim() : "") || fallbackBookingUrl;
        const actionLabel = (rawAction && rawAction.label ? String(rawAction.label).trim() : "")
          || (props.ctaLabel ? String(props.ctaLabel).trim() : "")
          || (fallbackBookingUrl ? "查看预订" : "");
        const actionMsg = (rawAction && rawAction.message ? String(rawAction.message).trim() : "") || (!actionUrl ? actionLabel : "");
        const hasAction = Boolean(actionLabel && (actionUrl || actionMsg));
        const hasFooter = Boolean(hasPrice || hasAction);

        return (
          <Card variant="default">
            {segments.map((seg, idx) => {
              const from = seg.from && typeof seg.from === "object" ? seg.from : { name: String(seg.from || "") };
              const to = seg.to && typeof seg.to === "object" ? seg.to : { name: String(seg.to || "") };
              const dayOffset = typeof to.dayOffset === "number" && to.dayOffset > 0 ? Math.floor(to.dayOffset) : 0;
              const hasTime = Boolean(from.time || to.time);
              const hasDate = Boolean(from.date || to.date);
              const isZh = /[\\u4e00-\\u9fff]/.test(String(from.name || "") + String(to.name || "") + String(seg.details || "") + String(from.date || ""));
              const routeTag = tagLabel(seg.tag, isZh);
              const hasSummary = Boolean(seg.duration || routeTag);
              const dayLabel = dayOffset > 0 ? (isZh ? ("+" + String(dayOffset) + "天") : ("+" + String(dayOffset) + "d")) : "";
              const routeTrack = (
                <Row grow={true} align="center">
                  <Icon name="circle" size="xs" color="secondary" />
                  <Divider variant="dashed" />
                  <Icon name={iconForMode(seg.mode)} size="md" color={colorForMode(seg.mode)} />
                  <Divider variant="dashed" />
                  <Icon name="circle" size="xs" color="secondary" />
                </Row>
              );
              return (
                <Col key={String(idx)}>
                  {idx > 0 ? <Divider /> : null}
                  {hasTime ? (
                    <Row align="center">
                      <Col grow={true} align="start">
                        <Text variant="caption" maxLines={2}>{String(from.name || "")}</Text>
                      </Col>
                      {routeTrack}
                      <Col grow={true} align="end">
                        <Text variant="caption" textAlign="end" maxLines={2}>{String(to.name || "")}</Text>
                      </Col>
                    </Row>
                  ) : (
                    <Row align="center">
                      <Col grow={true} align="start">
                        <Text variant="caption" weight="semibold" maxLines={2}>{String(from.name || "")}</Text>
                      </Col>
                      <Col grow={true} align="center">
                        {seg.duration ? <Text variant="caption" color="tertiary" textAlign="center">{String(seg.duration)}</Text> : null}
                        {routeTrack}
                        {routeTag ? <Badge color="secondary" variant="soft" pill={true}>{routeTag}</Badge> : null}
                      </Col>
                      <Col grow={true} align="end">
                        <Text variant="caption" weight="semibold" textAlign="end" maxLines={2}>{String(to.name || "")}</Text>
                      </Col>
                    </Row>
                  )}
                  {hasTime ? (
                    <Row align={dayLabel ? "end" : "center"}>
                      <Col grow={true} align="start">
                        {from.time ? <Text variant="number-lg" tabularNums={true}>{String(from.time)}</Text> : null}
                      </Col>
                      {hasSummary ? (
                        <Col grow={true} align="center">
                          {seg.duration ? <Text variant="caption" color="tertiary" textAlign="center">{String(seg.duration)}</Text> : null}
                          {routeTag ? <Badge color="secondary" variant="soft" pill={true}>{routeTag}</Badge> : null}
                        </Col>
                      ) : null}
                      <Col grow={true} align="end">
                        {dayLabel ? (
                          <Text variant="micro" color="warning" weight="semibold" textAlign="end">{dayLabel}</Text>
                        ) : null}
                        {to.time ? <Text variant="number-lg" tabularNums={true} textAlign="end">{String(to.time)}</Text> : null}
                      </Col>
                    </Row>
                  ) : null}
                  {hasDate ? (
                    <Row justify="between" align="baseline">
                      {from.date ? <Text variant="caption" color="tertiary">{String(from.date)}</Text> : <Spacer />}
                      {to.date ? <Text variant="caption" color="tertiary" textAlign="end">{String(to.date)}</Text> : null}
                    </Row>
                  ) : null}
                  {seg.details ? <Text variant="caption" color="tertiary">{String(seg.details)}</Text> : null}
                </Col>
              );
            })}
            {hasFooter ? <Divider variant="dashed" /> : null}
            {hasFooter ? (
              <Row justify="between" align="center">
                {hasPrice ? (
                  <Price
                    amount={priceObj.amount}
                    currency={priceObj.currency}
                    unit={priceObj.unit}
                    original={priceObj.original}
                    promotion={priceObj.promotion}
                    subtext={priceObj.subtext}
                  />
                ) : <Spacer />}
                {hasAction ? (
                  <Button
                    variant="solid"
                    color="primary"
                    pill={true}
                    label={actionLabel}
                    action={
                      actionUrl
                        ? { type: "open_url", payload: { url: actionUrl } }
                        : { type: "continue_conversation", payload: { message: actionMsg } }
                    }
                  />
                ) : null}
              </Row>
            ) : null}
          </Card>
        );
      }`,
    }),

    WeatherCard: defineComposite({
      version: "2.1.0",
      priority: 1,
      whenToUse:
        "Live current weather, same-day hourly forecasts (pass `hourly` array), or multi-day forecasts (pass `daily` array) grounded in weather data.",
      whenNotToUse: "General seasonal climate summaries without concrete temperatures.",
      fallbackGuidance: "Use concise Markdown prose if live forecast metrics are unavailable.",
      description:
        "Flush borderless weather overview with left-aligned hero temp + custom icon and a scrollable hourly or multi-day forecast strip. Keep clothing/travel advice in surrounding Markdown prose.",
      props: {
        city: { type: "string", required: true },
        date: { type: "string" },
        condition: { type: "string", required: true },
        temp: { type: "number | string", required: true },
        tempRange: { type: "string" },
        humidity: { type: "string" },
        wind: { type: "string" },
        tip: { type: "string" },
        hourly: { type: "array" },
        daily: { type: "array" },
      },
      propsSummary:
        "city: string, date?: string, condition: string, temp: number | string, tempRange?: string, humidity?: string, wind?: string, hourly?: [{ time: string, condition: string, temp: number | string, rainProb?: string }], daily?: [{ day: string, condition: string, low: number | string, high: number | string, rainProb?: string }]",
      example:
        '<WeatherCard city="Tokyo" date="Today" condition="Clear" temp="10°C" tempRange="2° – 12°" humidity="45%" wind="6 km/h" hourly={[{ time: "09:00", condition: "Clear", temp: 6, rainProb: "0%" }, { time: "12:00", condition: "Clear", temp: 10, rainProb: "0%" }, { time: "15:00", condition: "Partly Cloudy", temp: 12, rainProb: "10%" }, { time: "18:00", condition: "Light Rain", temp: 8, rainProb: "45%" }]} />',
      source: `(props) => {
        const hourly = Array.isArray(props.hourly) ? props.hourly : [];
        const daily = Array.isArray(props.daily) ? props.daily : [];
        const useHourly = hourly.length > 0 && daily.length <= 1;
        const tempStr = props.temp !== undefined && props.temp !== null ? String(props.temp).trim() : "";
        const shownTemp = tempStr ? (/[°℃℉]/.test(tempStr) ? tempStr : tempStr + "°") : "";
        const weatherIcon = (raw) => {
          const s = String(raw || "").toLowerCase();
          if (/雷|storm|thunder/.test(s)) return "cloud-bolt";
          if (/雪|snow|sleet/.test(s)) return "cloud-snow";
          if (/雨|rain|shower|drizzle/.test(s)) return "cloud-rain";
          if (/晴到多云|晴间多云|局部多云|多云转晴|晴转多云|partly|mainly clear/.test(s)) return "cloud-sun";
          if (/晴|clear|sunny/.test(s)) return "sun";
          if (/风|wind/.test(s)) return "wind";
          return "cloud";
        };
        const formatTemp = (raw) => {
          if (raw === undefined || raw === null) return "";
          const s = String(raw).trim();
          if (!s) return "";
          return /[°℃℉]/.test(s) ? s : s + "°";
        };
        const shortDay = (raw) => {
          const s = String(raw || "").trim();
          const iso = /^\\d{4}-0?(\\d{1,2})-0?(\\d{1,2})$/.exec(s);
          if (iso) return iso[1] + "/" + iso[2];
          const cnDate = /^0?(\\d{1,2})月0?(\\d{1,2})日/.exec(s);
          if (cnDate) return cnDate[1] + "/" + cnDate[2];
          return s.length > 8 ? s.slice(0, 8) : s;
        };
        const shortHour = (raw) => {
          const s = String(raw || "").trim();
          const iso = /T(\\d{2}:\\d{2})/.exec(s);
          if (iso) return iso[1];
          return s.length > 8 ? s.slice(0, 8) : s;
        };
        const parseNum = (raw) => {
          if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
          const m = /-?\\d+(?:\\.\\d+)?/.exec(String(raw ?? ""));
          return m ? Number(m[0]) : NaN;
        };
        const formatRainProb = (raw) => {
          const n = parseNum(raw);
          return Number.isFinite(n) && n >= 20 ? String(Math.round(n)) + "%" : "";
        };
        const summaryLine = [props.condition, props.tempRange, props.humidity, props.wind]
          .map((x) => (x !== undefined && x !== null ? String(x).trim() : ""))
          .filter(Boolean)
          .join(" · ");

        return (
          <Card variant="clear">
            <Row align="baseline">
              <Text variant="caption" weight="semibold">{String(props.city || "")}</Text>
              {props.date ? <Text variant="micro" color="tertiary">{String(props.date)}</Text> : null}
            </Row>
            <Row align="center">
              {shownTemp ? <Text variant="number-lg" tabularNums={true}>{shownTemp}</Text> : null}
              <Icon name={weatherIcon(props.condition)} size="lg" color="default" />
            </Row>
            {summaryLine ? <Text variant="caption" color="secondary">{summaryLine}</Text> : null}
            {useHourly ? (
              <Row scrollable={true} align="stretch">
                {hourly.map((h, idx) => {
                  const tVal = formatTemp(h.temp !== undefined ? h.temp : h.tempC);
                  const rain = formatRainProb(h.rainProb !== undefined ? h.rainProb : h.precip);
                  return (
                    <Col
                      key={String(idx)}
                      align="center"
                      surface={idx === 0 ? "subtle" : "clear"}
                      radius="lg"
                    >
                      <Text variant="micro" weight="medium" maxLines={1}>{shortHour(h.time)}</Text>
                      <Icon name={weatherIcon(h.condition)} size="md" color="default" />
                      {tVal ? <Text variant="caption" weight="semibold" tabularNums={true}>{tVal}</Text> : null}
                      {rain ? <Text variant="micro" color="info" tabularNums={true}>{rain}</Text> : null}
                    </Col>
                  );
                })}
              </Row>
            ) : daily.length > 0 ? (
              <Row scrollable={true} align="stretch">
                {daily.map((d, idx) => {
                  const hi = formatTemp(d.high);
                  const lo = formatTemp(d.low);
                  const rain = formatRainProb(d.rainProb !== undefined ? d.rainProb : d.precip);
                  return (
                    <Col
                      key={String(idx)}
                      align="center"
                      surface={idx === 0 ? "subtle" : "clear"}
                      radius="lg"
                    >
                      <Text variant="micro" weight="medium" maxLines={1}>{shortDay(d.day)}</Text>
                      <Icon name={weatherIcon(d.condition)} size="md" color="default" />
                      {hi ? <Text variant="caption" weight="semibold" tabularNums={true}>{hi}</Text> : null}
                      {lo ? <Text variant="micro" color="tertiary" tabularNums={true}>{lo}</Text> : null}
                      {rain ? <Text variant="micro" color="info" tabularNums={true}>{rain}</Text> : null}
                    </Col>
                  );
                })}
              </Row>
            ) : null}
            {props.tip ? <Text variant="micro" color="tertiary">{String(props.tip)}</Text> : null}
          </Card>
        );
      }`,
    }),

    FollowUpBar: defineComposite({
      version: "1.0.0",
      priority: 3,
      whenToUse: "ONLY in open-ended multi-step planning flows where 2–3 concrete follow-up actions meaningfully continue the workflow.",
      whenNotToUse: "Simple lookups, weather checks, train/flight queries, direct answers, pure-prose explanations, or default replies.",
      fallbackGuidance: "Omit entirely by default whenever the question is directly answered.",
      description: "Hairline-separated flat follow-up suggestion rows appended at the end of a reply.",
      props: {
        items: { type: "array", required: true },
      },
      propsSummary: "items: (string | { label: string, message?: string })[]",
      example: '<FollowUpBar items={["Compare under $200", "Show map & walking times"]} />',
      source: `(props) => {
        const rawItems = Array.isArray(props.items) ? props.items : [];
        const rows = rawItems
          .map((item) => {
            const label = typeof item === "string"
              ? item
              : String(item && (item.label || item.text || item.title) ? (item.label || item.text || item.title) : "");
            const message = typeof item === "string"
              ? item
              : String(item && (item.message || item.prompt) ? (item.message || item.prompt) : label);
            return { label: label.trim(), message: message.trim() };
          })
          .filter((row) => row.label.length > 0);
        if (rows.length === 0) return null;
        return (
          <Col align="stretch">
            {rows.map((row, idx) => (
              <Col key={String(idx)} align="stretch">
                {idx > 0 ? <Divider /> : null}
                <Button
                  variant="ghost"
                  color="secondary"
                  block={true}
                  iconEnd="arrow-right"
                  label={row.label}
                  action={{ type: "continue_conversation", payload: { message: row.message } }}
                />
              </Col>
            ))}
          </Col>
        );
      }`,
    }),
  };
}
