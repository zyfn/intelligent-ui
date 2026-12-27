/**
 * Canonical Tier-2 Composite Extension Macros (`Price`, `ProductCard`, `TransportCard`,
 * `Timeline`, `WeatherCard`, `Progress`, `FollowUpBar`) for IUIGallery's `Macros (7)`
 * catalog and in-process `GalleryLiveCompiler` JavaScriptCore bundle.
 *
 * Intentionally contains ZERO Node.js built-in imports so esbuild bundles it cleanly
 * into `examples/gallery/Resources/compiler-bundle.js` for Apple JavaScriptCore.
 */
import { defineComposite } from "../../../packages/compiler/dist-ts/index.js";

export const CANONICAL_MACROS = {
  Price: defineComposite({
    version: "1.0.0",
    allowClientUpgrade: true,
    description:
      "Tabular price readout with currency normalization (USD/EUR/GBP/JPY/CNY), strikethrough original price, promotion note, and unit.",
    props: {
      amount: { type: "number | string", required: true },
      currency: { type: "string" },
      unit: { type: "string" },
      original: { type: "number | string" },
      promotion: { type: "string" },
      subtext: { type: "string" },
    },
    source: `(props) => {
      const normalizeCurrency = (raw) => {
        const trimmed = String(raw || "").trim();
        if (!trimmed) return "";
        const upper = trimmed.toUpperCase();
        if (upper === "USD" || trimmed === "$") return "$";
        if (upper === "EUR" || trimmed === "€") return "€";
        if (upper === "GBP" || trimmed === "£") return "£";
        if (upper === "CNY" || upper === "RMB" || trimmed === "¥" || trimmed === "￥") return "¥";
        if (upper === "HKD" || upper === "HK$") return "HK$";
        if (upper === "JPY") return "JPY\\u00A0";
        if (/^[A-Z]{2,4}$/.test(upper)) return upper + "\\u00A0";
        return trimmed;
      };

      const hasCurrency = props.currency !== undefined && props.currency !== null;
      const currency = hasCurrency ? normalizeCurrency(props.currency) : "$";
      const unit = props.unit ? String(props.unit).trim() : "";
      const promotion = props.promotion ? String(props.promotion).trim() : "";
      const subtext = props.subtext ? String(props.subtext).trim() : "";

      const rawAmount = typeof props.amount === "number" ? props.amount : Number(String(props.amount ?? "").replace(/,/g, ""));
      const isNumeric = Number.isFinite(rawAmount) && rawAmount >= 0;

      if (!isNumeric) {
        const amountStr = String(props.amount ?? "").trim();
        return (
          <Col align="start">
            <Row align="baseline" wrap="wrap">
              <Text tabularNums={true}>
                {currency && /^[0-9]/.test(amountStr) ? <Text variant="number-sm">{currency}</Text> : null}
                <Text variant="number-md">{amountStr}</Text>
                {unit ? <Text variant="micro" color="secondary">{unit}</Text> : null}
              </Text>
            </Row>
            {promotion ? <Text variant="micro" color="secondary" weight="medium">{promotion}</Text> : null}
            {subtext ? <Text variant="micro" color="tertiary">{subtext}</Text> : null}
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
            <Text tabularNums={true}>
              {currency ? <Text variant="number-sm">{currency}</Text> : null}
              <Text variant="number-md">{whole}</Text>
              {fraction ? <Text variant="number-sm">{fraction}</Text> : null}
              {unit ? <Text variant="micro" color="secondary">{unit}</Text> : null}
            </Text>
            {origText ? (
              <Text variant="micro" color="tertiary" strikethrough={true} tabularNums={true}>{origText}</Text>
            ) : null}
          </Row>
          {promotion ? <Text variant="micro" color="secondary" weight="medium">{promotion}</Text> : null}
          {subtext ? <Text variant="micro" color="tertiary">{subtext}</Text> : null}
        </Col>
      );
    }`,
  }),

  ProductCard: defineComposite({
    version: "1.0.0",
    allowClientUpgrade: true,
    description:
      "Entity product/hotel/venue card supporting top 16:9 artwork or leading 2:3 side thumbnail with 3-tag cap, tabular price, and primary pill CTA.",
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
    },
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
      const actionUrl = rawAction && rawAction.url ? String(rawAction.url).trim() : "";
      const actionMsg = rawAction && rawAction.message ? String(rawAction.message).trim() : "";
      const actionLabel = rawAction && rawAction.label
        ? String(rawAction.label).trim()
        : (actionUrl ? "Open" : (actionMsg ? "Details" : ""));
      const hasAction = Boolean(actionLabel && (actionUrl || actionMsg));
      const actionEnvelope = actionUrl
        ? { type: "open_url", payload: { url: actionUrl } }
        : { type: "continue_conversation", payload: { message: actionMsg || ("Tell me more about " + String(props.title || "")) } };

      const rawTags = Array.isArray(props.tags)
        ? props.tags
        : (Array.isArray(props.highlights) ? props.highlights : []);
      const tags = rawTags.filter(Boolean).slice(0, 3);
      const hasFooter = Boolean(hasPrice || hasAction);

      const infoBlock = (
        <Col>
          <Row justify="between" align="start">
            <Title level={3} maxLines={2} truncate={true}>{String(props.title || "")}</Title>
            {props.badge ? <Badge color="secondary" variant="soft" pill={true}>{String(props.badge)}</Badge> : null}
          </Row>
          {props.subtitle ? <Text variant="caption" color="secondary">{String(props.subtitle)}</Text> : null}
          {props.description ? (
            <Text variant="caption" color="secondary" maxLines={3} truncate={true}>{String(props.description)}</Text>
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
        <Row justify="between" align="end">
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
                aspectRatio={0.67}
                fit="cover"
                radius="md"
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
          <Col justify="between">
            <Col>
              {hasImg ? (
                <Image
                  src={imgSrc}
                  alt={String(imgObj.alt || props.title || "")}
                  aspectRatio={1.77}
                  fit="cover"
                  radius="lg"
                  hideOnFailure={true}
                />
              ) : null}
              {infoBlock}
            </Col>
            {footerRow}
          </Col>
        </Card>
      );
    }`,
  }),

  TransportCard: defineComposite({
    version: "1.0.0",
    allowClientUpgrade: true,
    description:
      "Multi-leg flight, rail, bus, taxi, or ferry itinerary card with dashed origin-to-destination tracks, +Nd arrival offsets, 3-tag highlight cap, and pricing footer.",
    props: {
      segments: { type: "array", required: true },
      tags: { type: "array" },
      highlights: { type: "array" },
      price: { type: "number | string | object" },
      action: { type: "object" },
    },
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
      const tagLabel = (rawTag) => {
        if (!rawTag) return "";
        const lower = String(rawTag).trim().toLowerCase();
        if (lower === "direct") return "Direct";
        if (lower === "outbound") return "Outbound";
        if (lower === "return") return "Return";
        if (lower === "transfer" || lower === "connecting") return "Transfer";
        if (lower === "stopover") return "Stopover";
        return String(rawTag).trim();
      };
      const priceObj = typeof props.price === "number" || typeof props.price === "string"
        ? { amount: props.price }
        : (props.price && typeof props.price === "object" ? props.price : null);
      const hasPrice = Boolean(priceObj && priceObj.amount !== undefined && priceObj.amount !== null);
      const rawAction = props.action && typeof props.action === "object" ? props.action : null;
      const actionUrl = rawAction && rawAction.url ? String(rawAction.url).trim() : "";
      const actionMsg = rawAction && rawAction.message ? String(rawAction.message).trim() : "";
      const actionLabel = rawAction && rawAction.label ? String(rawAction.label).trim() : "";
      const hasAction = Boolean(actionLabel && (actionUrl || actionMsg));
      const rawHighlights = Array.isArray(props.tags)
        ? props.tags
        : (Array.isArray(props.highlights) ? props.highlights : []);
      const cardHighlights = rawHighlights.filter(Boolean).slice(0, 3);
      const hasFooter = Boolean(hasPrice || hasAction);

      return (
        <Card variant="default">
          {segments.map((seg, idx) => {
            const from = seg.from && typeof seg.from === "object" ? seg.from : { name: String(seg.from || "") };
            const to = seg.to && typeof seg.to === "object" ? seg.to : { name: String(seg.to || "") };
            const dayOffset = typeof to.dayOffset === "number" && to.dayOffset > 0 ? Math.floor(to.dayOffset) : 0;
            const badge = tagLabel(seg.tag);
            const hasTime = Boolean(from.time || to.time);
            const hasDate = Boolean(from.date || to.date);
            return (
              <Col key={String(idx)}>
                {idx > 0 ? <Divider /> : null}
                <Row justify="between" align="center">
                  <Text variant="caption" maxLines={2}>{String(from.name || "")}</Text>
                  <Row grow={true} align="center">
                    <Icon name="circle" size="xs" color="secondary" />
                    <Divider variant="dashed" />
                    <Icon name={iconForMode(seg.mode)} size="sm" color="default" />
                    <Divider variant="dashed" />
                    <Icon name="circle" size="xs" color="secondary" />
                  </Row>
                  <Text variant="caption" textAlign="end" maxLines={2}>{String(to.name || "")}</Text>
                </Row>
                {hasTime ? (
                  <Row justify="between" align={dayOffset > 0 ? "end" : "center"}>
                    {from.time ? <Text variant="number-lg" tabularNums={true}>{String(from.time)}</Text> : <Spacer />}
                    <Col align="center">
                      {seg.duration ? <Text variant="caption" color="tertiary" textAlign="center">{String(seg.duration)}</Text> : null}
                      {badge ? <Badge color="secondary" variant="soft" pill={true}>{badge}</Badge> : null}
                    </Col>
                    <Col align="end">
                      {dayOffset > 0 ? (
                        <Text variant="micro" color="secondary" weight="semibold" textAlign="end">{"+" + String(dayOffset) + "d"}</Text>
                      ) : null}
                      {to.time ? <Text variant="number-lg" tabularNums={true} textAlign="end">{String(to.time)}</Text> : null}
                    </Col>
                  </Row>
                ) : null}
                {hasDate ? (
                  <Row justify="between" align="baseline">
                    <Text variant="caption" color="tertiary">{String(from.date || "")}</Text>
                    <Text variant="caption" color="tertiary" textAlign="end">{String(to.date || "")}</Text>
                  </Row>
                ) : null}
                {seg.details ? <Text variant="caption" color="tertiary">{String(seg.details)}</Text> : null}
              </Col>
            );
          })}
          {cardHighlights.length > 0 ? (
            <Row wrap="wrap">
              {cardHighlights.map((hl, hIdx) => (
                <Badge key={String(hIdx)} color="secondary" variant="soft" pill={true}>{String(hl)}</Badge>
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

  Timeline: defineComposite({
    version: "1.0.0",
    allowClientUpgrade: true,
    description:
      "Chronological itinerary or milestone steps with solid xs dot rails (for timed schedules) or numbered pill badges (for un-timed steps).",
    props: {
      title: { type: "string" },
      subtitle: { type: "string" },
      items: { type: "array", required: true },
    },
    source: `(props) => {
      const items = Array.isArray(props.items) ? props.items : [];
      return (
        <Card variant="default">
          {props.title ? <Title level={3}>{String(props.title)}</Title> : null}
          {props.subtitle ? <Text variant="caption" color="secondary">{String(props.subtitle)}</Text> : null}
          <Col>
            {items.map((item, idx) => {
              const tags = (Array.isArray(item.tags) ? item.tags : []).filter(Boolean).slice(0, 3);
              const timeLabel = item.time ? String(item.time).trim() : (item.step ? String(item.step).trim() : "");
              const isLast = idx === items.length - 1;
              return (
                <Row key={String(idx)} align="stretch">
                  <Col align="center">
                    {timeLabel ? (
                      <Icon name="circle" size="xs" color="default" />
                    ) : (
                      <Badge color="secondary" variant="soft" pill={true}>{String(idx + 1)}</Badge>
                    )}
                    {!isLast ? <Divider orientation="vertical" /> : null}
                  </Col>
                  <Col grow={true}>
                    <Row wrap="wrap" align="baseline">
                      <Text weight="semibold">{String(item.title || "")}</Text>
                      {timeLabel ? <Text variant="caption" color="secondary" tabularNums={true}>{timeLabel}</Text> : null}
                    </Row>
                    {item.subtitle ? <Text variant="micro" color="tertiary">{String(item.subtitle)}</Text> : null}
                    {item.description ? <Text variant="caption" color="secondary">{String(item.description)}</Text> : null}
                    {tags.length > 0 ? (
                      <Row wrap="wrap">
                        {tags.map((tag, tIdx) => (
                          <Badge key={String(tIdx)} color="secondary" variant="soft" pill={true}>{String(tag)}</Badge>
                        ))}
                      </Row>
                    ) : null}
                  </Col>
                </Row>
              );
            })}
          </Col>
        </Card>
      );
    }`,
  }),

  WeatherCard: defineComposite({
    version: "1.0.0",
    allowClientUpgrade: true,
    description:
      "Current weather conditions with single-degree formatting, condition metrics, multi-day outlook rows, and travel advisory.",
    props: {
      city: { type: "string", required: true },
      date: { type: "string" },
      condition: { type: "string", required: true },
      temp: { type: "number | string", required: true },
      tempRange: { type: "string" },
      humidity: { type: "string" },
      wind: { type: "string" },
      tip: { type: "string" },
      daily: { type: "array" },
    },
    source: `(props) => {
      const daily = Array.isArray(props.daily) ? props.daily : [];
      const tempStr = props.temp !== undefined && props.temp !== null ? String(props.temp).trim() : "";
      const shownTemp = tempStr ? (/[°℃℉]/.test(tempStr) ? tempStr : tempStr + "°") : "";
      const formatDailyTemp = (raw) => {
        if (raw === undefined || raw === null) return "";
        const s = String(raw).trim();
        if (!s) return "";
        return /[°℃℉]/.test(s) ? s : s + "°";
      };
      const metrics = [props.tempRange, props.humidity, props.wind].filter(Boolean);
      return (
        <Card variant="default">
          <Row justify="between" align="center">
            <Col align="start">
              <Row align="center">
                <Title level={3}>{String(props.city || "")}</Title>
                {props.date ? <Text variant="micro" color="tertiary">{String(props.date)}</Text> : null}
              </Row>
              {props.condition ? <Badge color="secondary" variant="soft" pill={true}>{String(props.condition)}</Badge> : null}
            </Col>
            {shownTemp ? <Text variant="number-lg" tabularNums={true}>{shownTemp}</Text> : null}
          </Row>
          {metrics.length > 0 ? (
            <Row wrap="wrap">
              {metrics.map((m, idx) => (
                <Badge key={String(idx)} color="secondary" variant="soft" pill={true}>{String(m)}</Badge>
              ))}
            </Row>
          ) : null}
          {daily.length > 0 ? <Divider /> : null}
          {daily.map((d, idx) => {
            const lo = formatDailyTemp(d.low);
            const hi = formatDailyTemp(d.high);
            const range = lo && hi ? (lo + " – " + hi) : (hi || lo);
            return (
              <Row key={String(idx)} justify="between" align="center">
                <Text variant="caption" weight="medium">{String(d.day || "")}</Text>
                <Text variant="micro" color="secondary">{String(d.condition || "") + (d.rainProb ? " · " + String(d.rainProb) : "")}</Text>
                <Text variant="number-sm" tabularNums={true}>{range}</Text>
              </Row>
            );
          })}
          {props.tip ? <Divider /> : null}
          {props.tip ? <Text variant="caption" color="secondary">{String(props.tip)}</Text> : null}
        </Card>
      );
    }`,
  }),

  Progress: defineComposite({
    version: "1.0.0",
    allowClientUpgrade: true,
    description:
      "Minimal progress and completion bar card with dark-safe translucent track and semantic fill tones.",
    props: {
      value: { type: "number", required: true },
      max: { type: "number" },
      label: { type: "string" },
      subtext: { type: "string" },
      color: { type: "string" },
    },
    source: `(props) => {
      const maxVal = typeof props.max === "number" && props.max > 0 ? props.max : 100;
      const rawVal = Number(props.value ?? 0);
      const clamped = Number.isFinite(rawVal) ? Math.min(Math.max(rawVal, 0), maxVal) : 0;
      const pct = Math.round((clamped / maxVal) * 100);
      const fillWidth = Math.max(0, Math.min(240, Math.round(2.4 * pct)));
      const tone = props.color === "success"
        ? "#16A34A"
        : (props.color === "warning"
            ? "#D97706"
            : (props.color === "danger" ? "#DC2626" : "currentColor"));
      return (
        <Card variant="default">
          <Row justify="between" align="center">
            {props.label ? <Text variant="caption" weight="medium">{String(props.label)}</Text> : <Spacer />}
            <Text variant="number-sm" tabularNums={true}>{String(pct) + "%"}</Text>
          </Row>
          <Svg viewBox="0 0 240 8" alt={String(props.label || ("Progress " + String(pct) + "%"))}>
            <rect x={0} y={0} width={240} height={8} rx={4} fill="rgba(142,142,147,0.22)" stroke="none" strokeWidth={0} />
            {fillWidth > 0 ? (
              <rect x={0} y={0} width={fillWidth} height={8} rx={4} fill={tone} stroke="none" strokeWidth={0} />
            ) : null}
          </Svg>
          {props.subtext ? <Text variant="micro" color="secondary">{String(props.subtext)}</Text> : null}
        </Card>
      );
    }`,
  }),

  FollowUpBar: defineComposite({
    version: "1.0.0",
    allowClientUpgrade: true,
    description:
      "Hairline-separated flat follow-up suggestion rows with trailing arrow cues and continue_conversation actions.",
    props: {
      items: { type: "array", required: true },
    },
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
