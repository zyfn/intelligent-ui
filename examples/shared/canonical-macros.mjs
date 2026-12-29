/**
 * Single Source of Truth for the 4 canonical Tier-2 Composite Extension Macros
 * (`ProductCard`, `TransportCard`, `WeatherCard`, `FollowUp`)
 * shared across `examples/gallery/` (esbuild -> Apple JavaScriptCore) and
 * `examples/chat-agent/` (Node ESM server).
 *
 * Intentionally contains ZERO Node.js built-in imports and takes `defineComposite`
 * as a parameter so both workspace package imports and standalone esbuild bundles
 * reuse the exact same macro definitions with zero drift.
 */

const RENDER_PRICE_HELPER = `
        const renderPrice = (p) => {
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
            const m = /^(?:([¥￥$€£₩₹]|(?:USD|EUR|GBP|CNY|RMB|JPY|HK\\$|NT\\$))\\s*)?(-?\\d[\\d,]*(?:\\.\\d+)?)$/.exec(s);
            if (!m) return null;
            const n = Number(m[2].replace(/,/g, ""));
            return Number.isFinite(n) ? { num: n, embeddedCurrency: m[1] || "" } : null;
          };

          const explicitEmptyCurrency = p.currency === "";
          const hasExplicitCurrency = p.currency !== undefined && p.currency !== null && String(p.currency).trim() !== "";
          const parsedAmount = parseSinglePrice(p.amount);
          const currency = explicitEmptyCurrency
            ? ""
            : hasExplicitCurrency
              ? normalizeCurrency(p.currency)
              : (parsedAmount && parsedAmount.embeddedCurrency ? normalizeCurrency(parsedAmount.embeddedCurrency) : "");
          const unit = p.unit ? String(p.unit).trim() : "";
          const promotion = p.promotion ? String(p.promotion).trim() : "";
          const subtext = (p.subtext || p.priceNote) ? String(p.subtext || p.priceNote).trim() : "";

          const cleanedAmount = typeof p.amount === "number" ? String(p.amount) : String(p.amount ?? "").trim();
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

          const parsedOriginal = parseSinglePrice(p.original);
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
        };
`;

export function createCanonicalMacros(defineComposite) {
  return {
    ProductCard: defineComposite({
      version: "2.1.0",
      priority: 1,
      description:
        "Commerce card for hotels, attractions/tickets, and retail products. Pass only the tool-returned short `id`; media, pricing, tags, and booking link fill in automatically.",
      props: {
        id: { type: "string", required: true },
      },
      propsSummary: "id: string",
      source: `(props) => {${RENDER_PRICE_HELPER}
        const rawId = props.id !== undefined && props.id !== null ? String(props.id).trim() : "";
        const resolved = useComponentResult(rawId);
        const localeIsZh = Boolean(locale && locale.value && String(locale.value).toLowerCase().startsWith("zh"));
        if (resolved.status === "pending") {
          return (
            <Card variant="default">
              <Loading variant="skeleton" aspectRatio={16 / 9} lines={3} label={localeIsZh ? "正在加载商品信息..." : "Loading product..."} />
            </Card>
          );
        }
        if (resolved.status !== "resolved") return null;
        const baseState = resolved.state && typeof resolved.state === "object" && !Array.isArray(resolved.state) ? resolved.state : null;
        const baseMeta = resolved.meta && typeof resolved.meta === "object" && !Array.isArray(resolved.meta) ? resolved.meta : null;
        const ref = baseState && baseMeta ? { ...baseState, ...baseMeta } : (baseMeta || baseState);
        if (!ref || typeof ref !== "object") return null;

        const resolvedTitle = ref.title !== undefined && ref.title !== null
          ? String(ref.title).trim()
          : (ref.name !== undefined && ref.name !== null ? String(ref.name).trim() : "");
        const resolvedSubtitle = ref.subtitle !== undefined
          ? ref.subtitle
          : (ref.merchant !== undefined ? ref.merchant : (ref.brand !== undefined ? ref.brand : ref.address));
        const resolvedDescription = ref.commentary !== undefined ? ref.commentary : ref.description;
        const badgeText = ref.badge ? String(ref.badge).trim() : "";

        const rawImg = ref.image !== undefined ? ref.image : ref.imageUrl;
        const imgObj = typeof rawImg === "string"
          ? { src: rawImg, alt: resolvedTitle }
          : (rawImg && typeof rawImg === "object"
              ? { src: rawImg.src || rawImg.url || "", alt: rawImg.alt, position: rawImg.position }
              : null);
        const imgSrc = imgObj && typeof imgObj.src === "string" ? imgObj.src.trim() : "";
        const hasImg = imgSrc.startsWith("https://") || imgSrc.startsWith("http://") || (imgSrc.startsWith("/") && !imgSrc.startsWith("//") && !imgSrc.startsWith("/\\\\"));
        const renderAs = String(ref.renderAs || ref.render_as || ref.imagePosition || (imgObj && imgObj.position) || "").trim().toLowerCase();
        const isLeading = hasImg && renderAs === "leading";
        const isZh = /[\\u4e00-\\u9fff]/.test(String(resolvedTitle || "") + String(resolvedSubtitle || "") + String(resolvedDescription || ""));

        const rawPrice = ref.price;
        const priceObj = typeof rawPrice === "number" || typeof rawPrice === "string"
          ? { amount: rawPrice }
          : (rawPrice && typeof rawPrice === "object" ? rawPrice : null);
        const hasPrice = Boolean(priceObj && priceObj.amount !== undefined && priceObj.amount !== null && String(priceObj.amount).trim() !== "");
        if (!resolvedTitle && !hasImg && !hasPrice) return null;

        const refActionUrl = (ref.bookingUrl || ref.url) ? String(ref.bookingUrl || ref.url).trim() : "";
        const rawAction = ref.action && typeof ref.action === "object" ? ref.action : null;
        const actionUrl = (rawAction && rawAction.url ? String(rawAction.url).trim() : "") || refActionUrl;
        const actionLabel = (rawAction && rawAction.label ? String(rawAction.label).trim() : "")
          || (ref.ctaLabel ? String(ref.ctaLabel).trim() : "")
          || (actionUrl ? (isZh ? "查看详情" : "Open") : ((rawAction && rawAction.message) ? (isZh ? "详情" : "Details") : ""));
        const actionMsg = (rawAction && rawAction.message ? String(rawAction.message).trim() : "")
          || (!actionUrl && actionLabel ? (isZh ? ("了解更多关于 " + String(resolvedTitle || actionLabel)) : ("Tell me more about " + String(resolvedTitle || actionLabel))) : "");
        const hasAction = Boolean(actionLabel && (actionUrl || actionMsg));
        const actionEnvelope = actionUrl
          ? { type: "open_url", payload: { url: actionUrl } }
          : { type: "continue_conversation", payload: { message: actionMsg || (isZh ? ("了解更多关于 " + String(resolvedTitle || "")) : ("Tell me more about " + String(resolvedTitle || ""))) } };

        const rawTags = Array.isArray(ref.tags)
          ? ref.tags
          : (Array.isArray(ref.highlights) ? ref.highlights : []);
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
            {hasPrice ? renderPrice(priceObj) : <Spacer />}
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
      version: "2.1.0",
      priority: 1,
      description:
        "Flight, train, bus, or ferry itinerary card. Pass only the tool-returned short `id`; route segments, times, fare, and booking link fill in automatically.",
      props: {
        id: { type: "string", required: true },
      },
      propsSummary: "id: string",
      source: `(props) => {${RENDER_PRICE_HELPER}
        const rawId = props.id !== undefined && props.id !== null ? String(props.id).trim() : "";
        const resolved = useComponentResult(rawId);
        const localeIsZh = Boolean(locale && locale.value && String(locale.value).toLowerCase().startsWith("zh"));
        if (resolved.status === "pending") {
          return (
            <Card variant="default">
              <Loading variant="skeleton" lines={4} label={localeIsZh ? "正在加载班次信息..." : "Loading itinerary..."} />
            </Card>
          );
        }
        if (resolved.status !== "resolved") return null;
        const baseState = resolved.state && typeof resolved.state === "object" && !Array.isArray(resolved.state) ? resolved.state : null;
        const baseMeta = resolved.meta && typeof resolved.meta === "object" && !Array.isArray(resolved.meta) ? resolved.meta : null;
        const ref = baseState && baseMeta ? { ...baseState, ...baseMeta } : (baseMeta || baseState);
        if (!ref || typeof ref !== "object") return null;

        const rawSegs = Array.isArray(ref.segments) ? ref.segments : [];
        const segments = rawSegs.filter((s) => s && typeof s === "object");
        if (segments.length === 0) return null;
        const carrierName = (ref.carrierName || ref.airlineName) ? String(ref.carrierName || ref.airlineName).trim() : "";
        const operatingCarrier = ref.operatingCarrier ? String(ref.operatingCarrier).trim() : "";
        const bookingDetails = Array.isArray(ref.bookingDetails)
          ? ref.bookingDetails.map((d) => String(d ?? "").trim()).filter(Boolean).slice(0, 3)
          : [];
        const cardIsZh = segments.some((s) => {
          const fn = s.from && typeof s.from === "object" ? String(s.from.name || "") : String(s.from || "");
          const tn = s.to && typeof s.to === "object" ? String(s.to.name || "") : String(s.to || "");
          return /[\\u4e00-\\u9fff]/.test(fn + tn + String(s.details || "") + carrierName);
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
        const rawPriceInput = ref.price;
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
        const fallbackBookingUrl = (ref.bookingUrl || ref.url) ? String(ref.bookingUrl || ref.url).trim() : "";
        const rawAction = ref.action && typeof ref.action === "object" ? ref.action : null;
        const actionUrl = (rawAction && rawAction.url ? String(rawAction.url).trim() : "") || fallbackBookingUrl;
        const actionLabel = (rawAction && rawAction.label ? String(rawAction.label).trim() : "")
          || (ref.ctaLabel ? String(ref.ctaLabel).trim() : "")
          || (fallbackBookingUrl ? (cardIsZh ? "查看预订" : "Book") : "");
        const actionMsg = (rawAction && rawAction.message ? String(rawAction.message).trim() : "") || (!actionUrl ? actionLabel : "");
        const hasAction = Boolean(actionLabel && (actionUrl || actionMsg));
        const hasFooter = Boolean(hasPrice || hasAction);

        const rawCardTags = Array.isArray(ref.tags)
          ? ref.tags
          : (Array.isArray(ref.highlights) ? ref.highlights : []);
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
            {carrierName ? (
              <Col gap="none">
                <Text variant="caption" weight="semibold" maxLines={1} truncate={true}>{carrierName}</Text>
                {operatingCarrier ? <Text variant="micro" color="tertiary" maxLines={1} truncate={true}>{operatingCarrier}</Text> : null}
              </Col>
            ) : null}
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
            {bookingDetails.length > 0 ? (
              <Col gap="xs">
                {bookingDetails.map((detail, idx) => (
                  <Text key={String(idx)} variant="caption" color="secondary">{detail}</Text>
                ))}
              </Col>
            ) : null}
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
                {hasPrice ? renderPrice(priceObj) : <Spacer />}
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
      version: "3.0.0",
      priority: 1,
      description:
        "Weather forecast card with current conditions and hourly/daily strip. Pass only the tool-returned short `id`.",
      props: {
        id: { type: "string", required: true },
      },
      propsSummary: "id: string",
      source: `(props) => {
        const rawId = props.id !== undefined && props.id !== null ? String(props.id).trim() : "";
        const resolved = useComponentResult(rawId);
        const localeIsZh = Boolean(locale && locale.value && String(locale.value).toLowerCase().startsWith("zh"));
        if (resolved.status === "pending") {
          return (
            <Card variant="default">
              <Loading variant="skeleton" lines={4} label={localeIsZh ? "正在加载天气信息..." : "Loading weather..."} />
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

        const hourly = Array.isArray(ref.hourly) ? ref.hourly : [];
        const daily = Array.isArray(ref.daily) ? ref.daily : [];
        const showHourly = hourly.length >= 2 && daily.length <= 1;
        const showDaily = !showHourly && daily.length >= 2;
        const isZh = /[\\u4e00-\\u9fff]/.test(city + String(rawCondition || "") + String(rawDate || ""));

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
        const displayCondition = cleanCondition(rawCondition, fallbackCond);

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
        if (rawHumidity && String(rawHumidity).trim()) summaryParts.push(String(rawHumidity).trim());
        if (rawWind && String(rawWind).trim()) summaryParts.push(String(rawWind).trim());
        const summaryLine = summaryParts.join(" · ");
        const headerDate = formatHeaderDate(rawDate);
        const heroIcon = weatherIcon(displayCondition || rawCondition, fallbackCond);

        return (
          <Card variant="default">
            <Col gap="xs">
              <Row justify="between" align="center" gap="md">
                <Col grow={true} gap="xs">
                  <Row align="baseline" gap="xs">
                    <Text variant="caption" weight="semibold">{city}</Text>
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
            {rawTip ? <Text variant="micro" color="tertiary">{String(rawTip)}</Text> : null}
          </Card>
        );
      }`,
    }),

    FollowUp: defineComposite({
      version: "1.0.0",
      priority: 3,
      description:
        "Clickable follow-up suggestion row. Emit 1–3 sibling `<FollowUp />` tags only when logical next steps genuinely help.",
      props: {
        value: { type: "string", required: true },
        query: { type: "string" },
      },
      propsSummary: "value: string, query?: string",
      source: `(props) => {
        const label = props.value !== undefined && props.value !== null ? String(props.value).trim() : "";
        if (!label) return null;
        const rawQuery = props.query !== undefined && props.query !== null ? String(props.query).trim() : "";
        const message = rawQuery || label;
        return (
          <Button
            variant="ghost"
            color="secondary"
            block={true}
            iconEnd="arrow-right"
            label={label}
            action={{ type: "continue_conversation", payload: { message } }}
          />
        );
      }`,
    }),
  };
}
