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
      description:
        "Standalone formatted currency readout with optional original price, unit, promotion, and subtext.",
      props: {
        amount: { type: "number | string", required: true },
        currency: { type: "string" },
        unit: { type: "string" },
        original: { type: "number | string" },
        promotion: { type: "string" },
        subtext: { type: "string" },
      },
      propsSummary:
        'amount: number | string, currency?: "$"|"USD"|"EUR"|"GBP"|"JPY"|"CNY"|"¥", unit?, original?: number | string, promotion?, subtext?',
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

        const parseSinglePrice = (raw) => {
          if (typeof raw === "number") {
            return Number.isFinite(raw) ? { num: raw, embeddedCurrency: "" } : null;
          }
          const s = String(raw ?? "").trim();
          if (!s) return null;
          const m = /^(?:([¥￥$€£₩₹]|(?:USD|EUR|GBP|CNY|RMB|JPY|HK\$|NT\$))\s*)?(-?\d[\d,]*(?:\.\d+)?)$/.exec(s);
          if (!m) return null;
          const n = Number(m[2].replace(/,/g, ""));
          return Number.isFinite(n) ? { num: n, embeddedCurrency: m[1] || "" } : null;
        };

        const explicitEmptyCurrency = props.currency === "";
        const hasExplicitCurrency = props.currency !== undefined && props.currency !== null && String(props.currency).trim() !== "";
        const parsedAmount = parseSinglePrice(props.amount);
        const currency = explicitEmptyCurrency
          ? ""
          : hasExplicitCurrency
            ? normalizeCurrency(props.currency)
            : (parsedAmount && parsedAmount.embeddedCurrency ? normalizeCurrency(parsedAmount.embeddedCurrency) : "");
        const unit = props.unit ? String(props.unit).trim() : "";
        const promotion = props.promotion ? String(props.promotion).trim() : "";
        const subtext = (props.subtext || props.priceNote) ? String(props.subtext || props.priceNote).trim() : "";

        const cleanedAmount = typeof props.amount === "number" ? String(props.amount) : String(props.amount ?? "").trim();
        const isNumeric = Boolean(parsedAmount && Number.isFinite(parsedAmount.num));

        if (!isNumeric) {
          const amountStr = cleanedAmount;
          const displayPrice = (!explicitEmptyCurrency && currency && /^[0-9-]/.test(amountStr)) ? (currency + amountStr) : amountStr;
          return (
            <Col align="start" gap="none">
              <Row align="baseline" gap="xs">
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

        const rawAmount = parsedAmount.num;
        const isNegative = rawAmount < 0;
        const absCents = Math.round(Math.abs(rawAmount) * 100);
        const whole = String(Math.floor(absCents / 100));
        const rem = absCents % 100;
        const fraction = rem === 0 ? "" : ("." + (rem < 10 ? "0" + String(rem) : String(rem)));

        const parsedOriginal = parseSinglePrice(props.original);
        const origCents = parsedOriginal && parsedOriginal.num >= 0 ? Math.round(parsedOriginal.num * 100) : 0;
        const showOriginal = !isNegative && origCents > absCents;
        const origWhole = String(Math.floor(origCents / 100));
        const origRem = origCents % 100;
        const origFrac = origRem === 0 ? "" : ("." + (origRem < 10 ? "0" + String(origRem) : String(origRem)));
        const origCurrency = currency || (parsedOriginal && parsedOriginal.embeddedCurrency ? normalizeCurrency(parsedOriginal.embeddedCurrency) : "");
        const origText = showOriginal ? (origCurrency + origWhole + origFrac) : "";

        return (
          <Col align="start" gap="none">
            <Row align="baseline" gap="xs">
              <Text variant="number-md" tabularNums={true}>
                {isNegative ? <Text variant="number-md" weight="bold">{"-"}</Text> : null}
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
      version: "1.2.0",
      priority: 1,
      description:
        "Entity card for hotels, venues, or products with photo, attributes, tags (max 3), price, and action. Supports short `id` lookup from bound tool metadata or direct props.",
      props: {
        id: { type: "string" },
        title: { type: "string" },
        subtitle: { type: "string" },
        description: { type: "string" },
        reason: { type: "string" },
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
        'id?: string, title?: string, subtitle?, description?, reason?, badge?, image?: string | { src, alt?, position?: "top"|"leading" }, tags?: string[], price?: number | string | { amount, currency?, unit?, original?, promotion?, subtext? }, action?: { label, url?, message? }',
      example:
        '<ProductCard title="Linen Desk Lamp" subtitle="Warm 2700K LED" badge="Editor\'s Pick" image={{ src: "https://...", position: "top" }} tags={["Dimmable", "USB-C"]} price={{ amount: 189, currency: "$" }} action={{ label: "Inspect", message: "Compare specs" }} />',
      source: `(props) => {
        const lookupById = (rawId) => {
          if (!rawId || typeof constants !== "object" || !constants) return null;
          const byId = constants.__byId && typeof constants.__byId === "object" ? constants.__byId : null;
          if (byId && Object.keys(byId).includes(rawId)) return byId[rawId];
          return null;
        };
        const ref = props.id !== undefined && props.id !== null ? lookupById(String(props.id).trim()) : null;
        const resolvedTitle = props.title !== undefined && props.title !== null && String(props.title).trim() !== ""
          ? String(props.title)
          : (ref && ref.title ? String(ref.title) : "");
        const resolvedSubtitle = props.subtitle !== undefined ? props.subtitle : (ref ? ref.subtitle : undefined);
        const resolvedDescription = props.reason !== undefined
          ? props.reason
          : (props.description !== undefined ? props.description : (ref ? ref.description : undefined));
        const resolvedBadge = props.badge !== undefined ? props.badge : (ref ? ref.badge : undefined);
        const rawImg = props.image !== undefined
          ? props.image
          : (props.imageUrl !== undefined
              ? props.imageUrl
              : (ref ? (ref.image !== undefined ? ref.image : ref.imageUrl) : null));
        const imgObj = typeof rawImg === "string"
          ? { src: rawImg, alt: resolvedTitle }
          : (rawImg && typeof rawImg === "object"
              ? { src: rawImg.src || rawImg.url || "", alt: rawImg.alt, position: rawImg.position }
              : null);
        const imgSrc = imgObj && typeof imgObj.src === "string" ? imgObj.src.trim() : "";
        const hasImg = imgSrc.startsWith("https://") || imgSrc.startsWith("http://") || (imgSrc.startsWith("/") && !imgSrc.startsWith("//") && !imgSrc.startsWith("/\\\\"));
        const isLeading = hasImg && (imgObj.position === "leading" || props.imagePosition === "leading");
        const isZh = /[\\u4e00-\\u9fff]/.test(String(resolvedTitle || "") + String(resolvedSubtitle || "") + String(resolvedDescription || ""));

        const rawPrice = props.price !== undefined ? props.price : (ref ? ref.price : undefined);
        const priceObj = typeof rawPrice === "number" || typeof rawPrice === "string"
          ? { amount: rawPrice }
          : (rawPrice && typeof rawPrice === "object" ? rawPrice : null);
        const hasPrice = Boolean(priceObj && priceObj.amount !== undefined && priceObj.amount !== null && String(priceObj.amount).trim() !== "");
        if (!resolvedTitle && !hasImg && !hasPrice) return null;

        const refActionUrl = ref && (ref.bookingUrl || ref.url) ? String(ref.bookingUrl || ref.url).trim() : "";
        const rawAction = props.action && typeof props.action === "object" ? props.action : null;
        const actionUrl = (rawAction && rawAction.url ? String(rawAction.url).trim() : "")
          || (props.ctaUrl ? String(props.ctaUrl).trim() : "")
          || refActionUrl;
        const actionLabel = (rawAction && rawAction.label ? String(rawAction.label).trim() : "")
          || (props.ctaLabel ? String(props.ctaLabel).trim() : "")
          || (actionUrl ? (isZh ? "查看详情" : "Open") : ((rawAction && rawAction.message) ? (isZh ? "详情" : "Details") : ""));
        const actionMsg = (rawAction && rawAction.message ? String(rawAction.message).trim() : "")
          || (!actionUrl && actionLabel ? (isZh ? ("了解更多关于 " + String(resolvedTitle || actionLabel)) : ("Tell me more about " + String(resolvedTitle || actionLabel))) : "");
        const hasAction = Boolean(actionLabel && (actionUrl || actionMsg));
        const actionEnvelope = actionUrl
          ? { type: "open_url", payload: { url: actionUrl } }
          : { type: "continue_conversation", payload: { message: actionMsg || (isZh ? ("了解更多关于 " + String(resolvedTitle || "")) : ("Tell me more about " + String(resolvedTitle || ""))) } };

        const badgeText = resolvedBadge ? String(resolvedBadge).trim() : "";
        const rawTags = Array.isArray(props.tags)
          ? props.tags
          : (Array.isArray(props.highlights) ? props.highlights : (ref && Array.isArray(ref.tags) ? ref.tags : []));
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
          <Row justify="between" align="start" gap="sm">
            <Col grow={true}>
              <Title level={3} maxLines={2} truncate={true}>{String(resolvedTitle || "")}</Title>
            </Col>
            <Badge color="secondary" variant="soft" pill={true}>{badgeText}</Badge>
          </Row>
        ) : (
          <Title level={3} maxLines={2} truncate={true}>{String(resolvedTitle || "")}</Title>
        );

        const infoBlock = (
          <Col gap="sm">
            <Col gap="xs">
              {titleBlock}
              {resolvedSubtitle ? <Text variant="caption" color="secondary" maxLines={2} truncate={true}>{String(resolvedSubtitle)}</Text> : null}
              {resolvedDescription ? (
                <Text variant="caption" color="secondary" maxLines={isLeading ? 2 : 3} truncate={true}>{String(resolvedDescription)}</Text>
              ) : null}
            </Col>
            {tags.length > 0 ? (
              <Row wrap="wrap" gap="xs">
                {tags.map((tag, idx) => (
                  <Badge key={String(idx)} color="secondary" variant="soft" pill={true}>{String(tag)}</Badge>
                ))}
              </Row>
            ) : null}
          </Col>
        );

        const footerRow = hasFooter ? (
          <Row justify="between" align="center" gap="sm">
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
                  alt={String(imgObj.alt || resolvedTitle || "")}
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
                alt={String(imgObj.alt || resolvedTitle || "")}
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
      version: "1.2.0",
      priority: 1,
      description:
        "Flight, rail, bus, taxi, or ferry itinerary card with route segments, times, structured fare, and booking action. Supports short `id` lookup from bound tool metadata or direct props.",
      props: {
        id: { type: "string" },
        segments: { type: "array" },
        tags: { type: "array" },
        highlights: { type: "array" },
        price: { type: "number | string | object" },
        bookingUrl: { type: "string" },
        action: { type: "object" },
        ctaLabel: { type: "string" },
      },
      propsSummary:
        'id?: string, segments?: [{ mode: "flight"|"train"|"bus"|"taxi"|"ferry", from: { name, time?, date? }, to: { name, time?, date?, dayOffset? }, duration?, tag?, details? }], price?: { amount, currency?, unit?, original?, subtext? }, bookingUrl?, action?: { label, url?, message? }',
      example:
        '<TransportCard segments={[{ mode: "train", from: { name: "上海虹桥", time: "08:00" }, to: { name: "北京南", time: "12:28" }, duration: "4小时28分", details: "G6 复兴号 · 二等座" }]} price={{ amount: 662, currency: "¥", subtext: "二等座" }} action={{ label: "查看详情", url: "https://..." }} />',
      source: `(props) => {
        const lookupById = (rawId) => {
          if (!rawId || typeof constants !== "object" || !constants) return null;
          const byId = constants.__byId && typeof constants.__byId === "object" ? constants.__byId : null;
          if (byId && Object.keys(byId).includes(rawId)) return byId[rawId];
          return null;
        };
        const ref = props.id !== undefined && props.id !== null ? lookupById(String(props.id).trim()) : null;
        const rawSegs = Array.isArray(props.segments)
          ? props.segments
          : (ref && Array.isArray(ref.segments) ? ref.segments : []);
        const segments = rawSegs.filter((s) => s && typeof s === "object");
        if (segments.length === 0) return null;
        const cardIsZh = segments.some((s) => {
          const fn = s.from && typeof s.from === "object" ? String(s.from.name || "") : String(s.from || "");
          const tn = s.to && typeof s.to === "object" ? String(s.to.name || "") : String(s.to || "");
          return /[\\u4e00-\\u9fff]/.test(fn + tn + String(s.details || ""));
        });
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
        const rawPriceInput = props.price !== undefined ? props.price : (ref ? ref.price : undefined);
        let priceObj = typeof rawPriceInput === "number" || typeof rawPriceInput === "string"
          ? { amount: rawPriceInput }
          : (rawPriceInput && typeof rawPriceInput === "object" ? rawPriceInput : null);
        if (!priceObj || priceObj.amount === undefined || priceObj.amount === null || String(priceObj.amount).trim() === "") {
          for (const seg of segments) {
            const det = seg && seg.details ? String(seg.details) : "";
            const m = /([¥$€£])\\s*(\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?)/.exec(det)
              || /(CNY|USD|EUR|GBP|JPY|HK\\$)\\s*(\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?)/i.exec(det);
            if (m) {
              const before = det.slice(Math.max(0, m.index - 12), m.index);
              if (!/(?:改签|退票|行李|wi-?fi|bag|fee|tax|tip|meal|餐)/i.test(before)) {
                priceObj = { amount: m[2].replace(/,/g, ""), currency: m[1] };
                break;
              }
            }
          }
        }
        const hasPrice = Boolean(priceObj && priceObj.amount !== undefined && priceObj.amount !== null && String(priceObj.amount).trim() !== "");
        const fallbackBookingUrl = (props.bookingUrl ? String(props.bookingUrl).trim() : "")
          || (ref && (ref.bookingUrl || ref.url) ? String(ref.bookingUrl || ref.url).trim() : "");
        const rawAction = props.action && typeof props.action === "object" ? props.action : null;
        const actionUrl = (rawAction && rawAction.url ? String(rawAction.url).trim() : "") || fallbackBookingUrl;
        const actionLabel = (rawAction && rawAction.label ? String(rawAction.label).trim() : "")
          || (props.ctaLabel ? String(props.ctaLabel).trim() : "")
          || (fallbackBookingUrl ? (cardIsZh ? "查看预订" : "Book") : "");
        const actionMsg = (rawAction && rawAction.message ? String(rawAction.message).trim() : "") || (!actionUrl ? actionLabel : "");
        const hasAction = Boolean(actionLabel && (actionUrl || actionMsg));
        const hasFooter = Boolean(hasPrice || hasAction);

        const rawCardTags = Array.isArray(props.tags)
          ? props.tags
          : (Array.isArray(props.highlights) ? props.highlights : (ref && Array.isArray(ref.tags) ? ref.tags : []));
        const cardTags = [];
        const seenCardTags = new Set();
        for (const t of rawCardTags) {
          const s = t ? String(t).trim() : "";
          if (s && !seenCardTags.has(s) && cardTags.length < 3) {
            seenCardTags.add(s);
            cardTags.push(s);
          }
        }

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
                <Row grow={true} gap="xs" align="center">
                  <Icon name="circle" size="xs" color="secondary" />
                  <Divider variant="dashed" />
                  <Icon name={iconForMode(seg.mode)} size="md" color={colorForMode(seg.mode)} />
                  <Divider variant="dashed" />
                  <Icon name="circle" size="xs" color="secondary" />
                </Row>
              );
              return (
                <Col key={String(idx)} gap="sm">
                  {idx > 0 ? <Divider /> : null}
                  <Col gap={hasTime ? "xs" : "sm"}>
                    {hasTime ? (
                      <Row gap="sm" align="center">
                        <Col grow={true} align="start">
                          <Text variant="caption" maxLines={2}>{String(from.name || "")}</Text>
                        </Col>
                        {routeTrack}
                        <Col grow={true} align="end">
                          <Text variant="caption" textAlign="end" maxLines={2}>{String(to.name || "")}</Text>
                        </Col>
                      </Row>
                    ) : (
                      <Row gap="sm" align="center">
                        <Col grow={true} align="start">
                          <Text variant="caption" weight="semibold" maxLines={2}>{String(from.name || "")}</Text>
                        </Col>
                        <Col grow={true} align="center" gap="xs">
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
                      <Row gap="sm" align={dayLabel ? "end" : "center"}>
                        <Col grow={true} align="start">
                          {from.time ? <Text variant="number-lg" tabularNums={true}>{String(from.time)}</Text> : null}
                        </Col>
                        {hasSummary ? (
                          <Col align="center" gap="xs">
                            {seg.duration ? <Text variant="caption" color="tertiary" textAlign="center">{String(seg.duration)}</Text> : null}
                            {routeTag ? <Badge color="secondary" variant="soft" pill={true}>{routeTag}</Badge> : null}
                          </Col>
                        ) : null}
                        <Col grow={true} align="end" gap="none">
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
                  </Col>
                  {seg.details ? <Text variant="caption" color="tertiary">{String(seg.details)}</Text> : null}
                </Col>
              );
            })}
            {cardTags.length > 0 ? (
              <Row wrap="wrap" gap="xs">
                {cardTags.map((tag, idx) => (
                  <Badge key={String(idx)} color="secondary" variant="soft" pill={true}>{String(tag)}</Badge>
                ))}
              </Row>
            ) : null}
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
      version: "2.2.0",
      priority: 1,
      description:
        "Current weather with optional hourly (>= 2 slots) or daily (>= 2 days) forecast strip; pass short sky labels in condition.",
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
        "city: string, date?, condition: string, temp: number | string, tempRange?, humidity?, wind?, hourly?: [{ time, condition, temp, rainProb? }], daily?: [{ day, condition, low, high, rainProb? }]",
      example:
        '<WeatherCard city="Tokyo" date="Today" condition="Clear" temp="10°C" tempRange="2°–12°" humidity="45%" wind="6 km/h" hourly={[{ time: "09:00", condition: "Clear", temp: 6, rainProb: "0%" }, { time: "12:00", condition: "Clear", temp: 10, rainProb: "0%" }, { time: "15:00", condition: "Partly Cloudy", temp: 12, rainProb: "10%" }, { time: "18:00", condition: "Light Rain", temp: 8, rainProb: "45%" }]} />',
      source: `(props) => {
        const hourly = Array.isArray(props.hourly) ? props.hourly : [];
        const daily = Array.isArray(props.daily) ? props.daily : [];
        const showHourly = hourly.length >= 2 && daily.length <= 1;
        const showDaily = !showHourly && daily.length >= 2;
        const isZh = /[\\u4e00-\\u9fff]/.test(String(props.city || "") + String(props.condition || "") + String(props.date || ""));

        const formatTempValue = (raw, keepUnit) => {
          if (raw === undefined || raw === null) return "";
          if (typeof raw === "number") {
            return Number.isFinite(raw) ? String(Math.round(raw)) + "°" : "";
          }
          const s = String(raw).trim();
          if (!s) return "";
          const rangeMatch = /^(-?\\d+(?:\\.\\d+)?)\\s*(?:°[CF]?|[℃℉])?\\s*[–—~～-]\\s*(-?\\d+(?:\\.\\d+)?)\\s*(°[CF]|[℃℉]|°)?$/i.exec(s);
          if (rangeMatch) {
            const a = Math.round(Number(rangeMatch[1]));
            const b = Math.round(Number(rangeMatch[2]));
            const rawUnit = rangeMatch[3] || "";
            const normUnit = rawUnit === "℃" ? "°C" : (rawUnit === "℉" ? "°F" : rawUnit);
            const suffix = keepUnit && normUnit && normUnit !== "°" ? normUnit : "°";
            return String(a) + "°–" + String(b) + suffix;
          }
          const singleMatch = /^(-?\\d+(?:\\.\\d+)?)\\s*(°[CF]|[℃℉]|°)?$/i.exec(s);
          if (singleMatch) {
            const n = Math.round(Number(singleMatch[1]));
            const rawUnit = singleMatch[2] || "";
            const normUnit = rawUnit === "℃" ? "°C" : (rawUnit === "℉" ? "°F" : rawUnit);
            const suffix = keepUnit && normUnit ? normUnit : "°";
            return String(n) + suffix;
          }
          return /[°℃℉]/.test(s) ? s : s + "°";
        };

        const isTempRangeText = (s) => /-?\\d+°?\\s*[–—~～-]\\s*-?\\d+/.test(String(s || ""));
        const singleDay = daily.length === 1 ? daily[0] : null;
        let shownTemp = formatTempValue(props.temp, true);
        if (!shownTemp && singleDay && singleDay.low !== undefined && singleDay.high !== undefined) {
          const lo = formatTempValue(singleDay.low, false);
          const hi = formatTempValue(singleDay.high, false);
          if (lo && hi) shownTemp = lo + "–" + hi;
        }
        const shownRange = formatTempValue(props.tempRange, false);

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

        const cleanCondition = (raw, fallback) => {
          let s = String(raw || "").trim();
          s = s
            .replace(/(?:气温|温度|最高|最低|temp(?:erature)?)\\s*[:：]?\\s*-?\\d+(?:\\.\\d+)?(?:\\s*(?:°[CF]?|[℃℉])?\\s*[–—~～-]\\s*-?\\d+(?:\\.\\d+)?)?\\s*(?:°[CF]?|[℃℉])?/gi, "")
            .replace(/(?:降水概率|降雨概率|rain\\s*prob(?:ability)?|precip(?:itation)?)\\s*[:：]?\\s*0\\s*%/gi, "")
            .replace(/(?:^|[，,、；;·\\s])-?\\d+(?:\\.\\d+)?\\s*(?:°[CF]?|[℃℉])?\\s*[–—~～-]\\s*-?\\d+(?:\\.\\d+)?\\s*(?:°[CF]?|[℃℉])?(?=$|[，,、；;·\\s])/gi, " ")
            .replace(/[，,、；;·]+/g, " · ")
            .replace(/^(?:\\s*·\\s*)+|(?:\\s*·\\s*)+$/g, "")
            .replace(/\\s{2,}/g, " ")
            .trim();
          if (!s && fallback) {
            return String(fallback).trim();
          }
          return s;
        };

        const fallbackCond = (singleDay && singleDay.condition)
          || (daily.length > 0 && daily[0] && daily[0].condition)
          || (hourly.length > 0 && hourly[0] && hourly[0].condition)
          || "";
        const displayCondition = cleanCondition(props.condition, fallbackCond);

        const formatHeaderDate = (raw) => {
          const s = String(raw || "").trim();
          const iso = /^\\d{4}-0?(\\d{1,2})-0?(\\d{1,2})$/.exec(s);
          if (iso) {
            return isZh ? (iso[1] + "月" + iso[2] + "日") : (iso[1] + "/" + iso[2]);
          }
          return s;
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

        const includeRange = Boolean(
          shownRange &&
          !isTempRangeText(shownTemp) &&
          !displayCondition.includes(shownRange.replace(/°/g, ""))
        );
        const summaryParts = [];
        if (displayCondition) summaryParts.push(displayCondition);
        if (includeRange) summaryParts.push(shownRange);
        if (props.humidity && String(props.humidity).trim()) summaryParts.push(String(props.humidity).trim());
        if (props.wind && String(props.wind).trim()) summaryParts.push(String(props.wind).trim());
        const summaryLine = summaryParts.join(" · ");
        const headerDate = formatHeaderDate(props.date);
        const heroIcon = weatherIcon(displayCondition || props.condition, fallbackCond);

        return (
          <Card variant="default">
            <Col gap="xs">
              <Row justify="between" align="center" gap="md">
                <Col grow={true} gap="xs">
                  <Row align="baseline" gap="xs">
                    <Text variant="caption" weight="semibold">{String(props.city || "")}</Text>
                    {headerDate ? <Text variant="micro" color="tertiary">{headerDate}</Text> : null}
                  </Row>
                  {shownTemp ? <Text variant="number-lg" tabularNums={true}>{shownTemp}</Text> : null}
                </Col>
                <Icon name={heroIcon} size="lg" color="default" />
              </Row>
              {summaryLine ? <Text variant="caption" color="secondary">{summaryLine}</Text> : null}
            </Col>
            {showHourly ? (
              <Row scrollable={true} align="stretch" gap="xs">
                {hourly.map((h, idx) => {
                  const tVal = formatTempValue(h.temp !== undefined ? h.temp : h.tempC, false);
                  const rain = formatRainProb(h.rainProb !== undefined ? h.rainProb : h.precip);
                  return (
                    <Col
                      key={String(idx)}
                      align="center"
                      gap="xs"
                      surface={idx === 0 ? "subtle" : "clear"}
                      radius="lg"
                    >
                      <Text variant="micro" weight="medium" maxLines={1}>{shortHour(h.time)}</Text>
                      <Icon name={weatherIcon(h.condition, heroIcon)} size="md" color="default" />
                      {tVal ? <Text variant="caption" weight="semibold" tabularNums={true}>{tVal}</Text> : null}
                      {rain ? <Text variant="micro" color="info" tabularNums={true}>{rain}</Text> : null}
                    </Col>
                  );
                })}
              </Row>
            ) : showDaily ? (
              <Row scrollable={true} align="stretch" gap="xs">
                {daily.map((d, idx) => {
                  const hi = formatTempValue(d.high, false);
                  const lo = formatTempValue(d.low, false);
                  const rain = formatRainProb(d.rainProb !== undefined ? d.rainProb : d.precip);
                  return (
                    <Col
                      key={String(idx)}
                      align="center"
                      gap="xs"
                      surface={idx === 0 ? "subtle" : "clear"}
                      radius="lg"
                    >
                      <Text variant="micro" weight="medium" maxLines={1}>{shortDay(d.day)}</Text>
                      <Icon name={weatherIcon(d.condition, heroIcon)} size="md" color="default" />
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
      description: "Optional follow-up prompt rows (omit on direct answers; use only in multi-step planning).",
      props: {
        items: { type: "array", required: true },
      },
      propsSummary: "items: (string | { label, message? })[]",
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
