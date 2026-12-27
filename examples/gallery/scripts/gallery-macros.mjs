/**
 * Shared neutral Tier-2 composite macro definitions for the IUIGallery workbench
 * and iOS Showcase export pipeline.
 *
 * Intentionally contains ZERO Node.js built-in imports so esbuild can bundle it
 * directly into `examples/gallery/Resources/compiler-bundle.js` for Apple JavaScriptCore.
 */
import { defineComposite } from "../../../packages/compiler/dist-ts/index.js";
import { CANONICAL_MACROS } from "./canonical-macros.mjs";

export { CANONICAL_MACROS };

export const MEDIA = {
  lamp: "https://gallery.intelligent-ui.local/media/lamp-top",
  espresso: "https://gallery.intelligent-ui.local/media/espresso-top",
  headphones: "https://gallery.intelligent-ui.local/media/headphones-top",
  chair: "https://gallery.intelligent-ui.local/media/chair-portrait",
  camera: "https://gallery.intelligent-ui.local/media/camera-portrait",
  studio: "https://gallery.intelligent-ui.local/media/studio-square",
  coastal: "https://gallery.intelligent-ui.local/media/coastal-wide",
  missing: "https://gallery.intelligent-ui.local/media/missing",
};

export const DEMO_COMPOSITES = {
  ...CANONICAL_MACROS,

  DemoPrice: defineComposite({
    version: "1.0.0",
    description: "Formatted price block matching production typography: currency/whole/fraction inline composition, strikethrough original, promotion line, and subtext.",
    props: {
      amount: { type: "string", required: true },
      currency: { type: "string" },
      unit: { type: "string" },
      original: { type: "string" },
      promotion: { type: "string" },
      subtext: { type: "string" },
    },
    source: `(props) => {
      const rawCur = String(props.currency ?? "$").trim();
      const cur = rawCur.length > 1 && !rawCur.endsWith("\\u00A0") ? rawCur + "\\u00A0" : rawCur;
      const rawAmt = String(props.amount ?? "").trim();
      const dotIdx = rawAmt.indexOf(".");
      const whole = dotIdx >= 0 ? rawAmt.slice(0, dotIdx) : rawAmt;
      const fraction = dotIdx >= 0 ? rawAmt.slice(dotIdx) : "";
      const unit = props.unit ? String(props.unit).trim() : "";
      const origRaw = props.original !== undefined && props.original !== null ? String(props.original).trim() : "";
      const origText = origRaw ? (cur + origRaw) : "";
      const promotion = props.promotion ? String(props.promotion).trim() : "";
      const subtext = props.subtext ? String(props.subtext).trim() : "";
      return (
        <Col align="start">
          <Row align="baseline" wrap="wrap">
            <Text tabularNums={true}>
              {cur ? <Text variant="number-sm">{cur}</Text> : null}
              <Text variant="number-md">{whole}</Text>
              {fraction ? <Text variant="number-sm">{fraction}</Text> : null}
              {unit ? <Text variant="micro" color="secondary">{unit}</Text> : null}
            </Text>
            {origText ? (
              <Text variant="micro" color="tertiary" strikethrough={true} tabularNums={true}>{origText}</Text>
            ) : null}
          </Row>
          {promotion ? (
            <Text variant="micro" color="secondary" weight="medium">{promotion}</Text>
          ) : null}
          {subtext ? (
            <Text variant="micro" color="tertiary">{subtext}</Text>
          ) : null}
        </Col>
      );
    }`,
  }),

  DemoProductCard: defineComposite({
    version: "1.0.0",
    description: "Entity product card supporting top 16:9 media or leading 2:3 thumbnail via orthogonal macro-only props.",
    props: {
      title: { type: "string", required: true },
      subtitle: { type: "string" },
      description: { type: "string" },
      badge: { type: "string" },
      image: { type: "object" },
      imagePosition: { type: "string" },
      tags: { type: "array" },
      price: { type: "object", required: true },
      action: { type: "object" },
      ctaLabel: { type: "string" },
      ctaUrl: { type: "string" },
    },
    source: `(props) => {
      const imgObj = typeof props.image === "string"
        ? { src: props.image, alt: props.title, position: props.imagePosition }
        : (props.image && typeof props.image === "object" ? props.image : null);
      const imgSrc = imgObj && imgObj.src ? String(imgObj.src).trim() : "";
      const hasImg = Boolean(imgSrc);
      const isLeading = hasImg && (imgObj.position === "leading" || props.imagePosition === "leading");
      const badgeText = props.badge || props.tag || "";
      const tags = Array.isArray(props.tags) ? props.tags : (Array.isArray(props.highlights) ? props.highlights : []);
      const p = props.price || null;
      const actionLabel = (props.action && props.action.label) || props.ctaLabel || "";
      const actionUrl = (props.action && props.action.url) || props.ctaUrl || "";
      const actionObj = actionUrl
        ? { type: "open_url", url: String(actionUrl) }
        : { type: "continue_conversation", text: "Show details for " + String(props.title) };

      const infoBlock = (
        <Col>
          <Row justify="between" align="start">
            <Title level={3} maxLines={2} truncate={true}>{String(props.title)}</Title>
            {badgeText ? <Badge color="secondary" variant="soft" pill={true}>{String(badgeText)}</Badge> : null}
          </Row>
          {props.subtitle ? (
            <Text variant="caption" color="secondary">{String(props.subtitle)}</Text>
          ) : null}
          {props.description ? (
            <Text variant="caption" color="secondary" maxLines={3} truncate={true}>{String(props.description)}</Text>
          ) : null}
          {tags.length > 0 ? (
            <Row wrap="wrap">
              {tags.map((item, idx) => (
                <Badge key={String(idx)} color="secondary" variant="soft" pill={true}>{String(item)}</Badge>
              ))}
            </Row>
          ) : null}
        </Col>
      );

      const footerRow = (
        <Row justify="between" align="end">
          {p ? (
            <DemoPrice
              amount={String(p.amount ?? "")}
              currency={p.currency}
              unit={p.unit}
              original={p.original}
              promotion={p.promotion}
              subtext={p.subtext}
            />
          ) : <Spacer />}
          {actionLabel ? (
            <Button variant="solid" color="primary" pill={true} label={String(actionLabel)} action={actionObj} />
          ) : null}
        </Row>
      );

      if (isLeading) {
        return (
          <Card variant="default">
            <Row align="stretch">
              <Image
                src={imgSrc}
                alt={String((imgObj && imgObj.alt) || props.title)}
                size="thumb"
                aspectRatio={0.67}
                fit="cover"
                radius="md"
                hideOnFailure={true}
              />
              <Col grow={true} justify="between">
                {infoBlock}
                {footerRow}
              </Col>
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
                  alt={String((imgObj && imgObj.alt) || props.title)}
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

  DemoTicketCard: defineComposite({
    version: "1.0.0",
    description: "Multi-leg transit itinerary card with origin/destination track, large tabular times, overnight +Nd, and dashed pricing footer.",
    props: {
      segments: { type: "array", required: true },
      price: { type: "object", required: true },
      action: { type: "object" },
      ctaLabel: { type: "string" },
    },
    source: `(props) => {
      const segs = Array.isArray(props.segments) ? props.segments : [];
      const p = props.price || null;
      const actionLabel = (props.action && props.action.label) || props.ctaLabel || "";
      const modeIcon = (rawMode) => {
        const m = String(rawMode || "plane").toLowerCase();
        if (m === "train" || m === "rail") return "train";
        if (m === "bus") return "bus";
        if (m === "car" || m === "taxi") return "car";
        if (m === "ferry" || m === "ship") return "ship";
        return "plane";
      };
      return (
        <Card variant="default">
          {segs.map((seg, idx) => {
            const from = seg.from || { name: seg.depStation || "", time: seg.depTime || "", date: seg.depDate || "" };
            const to = seg.to || { name: seg.arrStation || "", time: seg.arrTime || "", date: seg.arrDate || "", dayOffset: seg.nextDay };
            const dayOffset = Number(to.dayOffset || seg.nextDay || 0);
            const hasDate = Boolean(from.date || to.date);
            const iconName = modeIcon(seg.mode || props.modeIcon);
            return (
              <Col key={String(idx)}>
                {idx > 0 ? <Divider /> : null}
                <Row justify="between" align="center">
                  <Text variant="caption" maxLines={2}>{String(from.name || "")}</Text>
                  <Row grow={true} align="center">
                    <Icon name="circle" size="xs" color="secondary" />
                    <Divider variant="dashed" />
                    <Icon name={iconName} size="sm" color="default" />
                    <Divider variant="dashed" />
                    <Icon name="circle" size="xs" color="secondary" />
                  </Row>
                  <Text variant="caption" textAlign="end" maxLines={2}>{String(to.name || "")}</Text>
                </Row>
                <Row justify="between" align={dayOffset > 0 ? "end" : "center"}>
                  <Text variant="number-lg" tabularNums={true}>{String(from.time || "")}</Text>
                  <Col align="center">
                    {seg.duration ? <Text variant="caption" color="tertiary" textAlign="center">{String(seg.duration)}</Text> : null}
                    {seg.tag ? <Badge color="secondary" variant="soft" pill={true}>{String(seg.tag)}</Badge> : null}
                  </Col>
                  <Col align="end">
                    {dayOffset > 0 ? (
                      <Text variant="micro" color="secondary" weight="semibold" textAlign="end">{"+" + String(dayOffset) + "d"}</Text>
                    ) : null}
                    <Text variant="number-lg" tabularNums={true} textAlign="end">{String(to.time || "")}</Text>
                  </Col>
                </Row>
                {hasDate ? (
                  <Row justify="between" align="baseline">
                    <Text variant="caption" color="tertiary">{String(from.date || "")}</Text>
                    <Text variant="caption" color="tertiary" textAlign="end">{String(to.date || "")}</Text>
                  </Row>
                ) : null}
                {seg.details ? (
                  <Text variant="caption" color="tertiary">{String(seg.details)}</Text>
                ) : null}
              </Col>
            );
          })}
          <Divider variant="dashed" />
          <Row justify="between" align="center">
            {p ? (
              <DemoPrice
                amount={String(p.amount ?? "")}
                currency={p.currency}
                unit={p.unit}
                original={p.original}
                promotion={p.promotion}
                subtext={p.subtext}
              />
            ) : <Spacer />}
            {actionLabel ? (
              <Button
                variant="solid"
                color="primary"
                pill={true}
                label={String(actionLabel)}
                action={{ type: "continue_conversation", text: "Inspect selected transit itinerary" }}
              />
            ) : null}
          </Row>
        </Card>
      );
    }`,
  }),

  DemoTimeline: defineComposite({
    version: "1.0.0",
    description: "Vertical timeline composed from Row stretch, Icon sm indicators, vertical Divider, and Col grow.",
    props: {
      title: { type: "string", required: true },
      items: { type: "array", required: true },
    },
    source: `(props) => {
      const items = Array.isArray(props.items) ? props.items : [];
      return (
        <Card variant="default">
          <Title level={3}>{String(props.title)}</Title>
          <Col>
            {items.map((step, idx) => (
              <Row key={String(idx)} align="stretch">
                <Col align="center">
                  <Icon
                    name={idx === 0 ? "check-circle" : "circle"}
                    size="sm"
                    color={idx === 0 ? "default" : "tertiary"}
                  />
                  {idx < items.length - 1 ? <Divider orientation="vertical" /> : null}
                </Col>
                <Col grow={true}>
                  <Row justify="between" align="center">
                    <Text variant="caption" color="secondary" weight="semibold" tabularNums={true}>
                      {String(step.time)}
                    </Text>
                    {step.badge ? <Badge color="secondary" pill={true}>{String(step.badge)}</Badge> : null}
                  </Row>
                  <Text weight="semibold">{String(step.title)}</Text>
                  {step.detail ? (
                    <Text variant="caption" color="secondary">{String(step.detail)}</Text>
                  ) : null}
                </Col>
              </Row>
            ))}
          </Col>
        </Card>
      );
    }`,
  }),

  DemoWeatherCard: defineComposite({
    version: "1.0.0",
    description: "Compact weather summary card with metrics and multi-day outlook.",
    props: {
      location: { type: "string", required: true },
      temp: { type: "string", required: true },
      condition: { type: "string", required: true },
      range: { type: "string" },
      metrics: { type: "array" },
      forecast: { type: "array" },
      tip: { type: "string" },
    },
    source: `(props) => {
      const metrics = Array.isArray(props.metrics) ? props.metrics : [];
      const forecast = Array.isArray(props.forecast) ? props.forecast : [];
      return (
        <Card variant="default">
          <Row justify="between" align="center">
            <Col>
              <Row align="center">
                <Icon name="map-pin" size="sm" color="secondary" />
                <Title level={3}>{String(props.location)}</Title>
              </Row>
              <Text variant="caption" color="secondary">
                {String(props.condition)}{props.range ? " · " + String(props.range) : ""}
              </Text>
            </Col>
            <Text variant="number-lg" tabularNums={true}>{String(props.temp)}</Text>
          </Row>
          {metrics.length > 0 ? (
            <Grid columns="sm">
              {metrics.map((m, idx) => (
                <Card key={String(idx)} variant="soft">
                  <Text variant="micro" color="tertiary">{String(m.label)}</Text>
                  <Text variant="caption" weight="semibold" tabularNums={true}>{String(m.value)}</Text>
                </Card>
              ))}
            </Grid>
          ) : null}
          {forecast.length > 0 ? (
            <Col>
              <Divider />
              {forecast.map((d, idx) => (
                <Row key={String(idx)} align="center">
                  <Col grow={true} align="start">
                    <Text variant="caption" weight="medium">{String(d.day)}</Text>
                  </Col>
                  <Col grow={true} align="center">
                    <Text variant="caption" color="secondary" textAlign="center">{String(d.cond)}</Text>
                  </Col>
                  <Col grow={true} align="end">
                    <Text variant="caption" weight="semibold" tabularNums={true} textAlign="end">
                      {String(d.low)} / {String(d.high)}
                    </Text>
                  </Col>
                </Row>
              ))}
            </Col>
          ) : null}
          {props.tip ? (
            <Text variant="caption" color="secondary">{String(props.tip)}</Text>
          ) : null}
        </Card>
      );
    }`,
  }),

  DemoProgress: defineComposite({
    version: "1.0.0",
    description: "Progress meter card using native vector Svg bar.",
    props: {
      label: { type: "string", required: true },
      percent: { type: "number", required: true },
      status: { type: "string" },
      caption: { type: "string" },
    },
    source: `(props) => {
      const pct = Math.max(0, Math.min(100, Number(props.percent) || 0));
      const fillW = Math.max(6, Math.round((pct / 100) * 240));
      return (
        <Card variant="default">
          <Row justify="between" align="center">
            <Text weight="semibold">{String(props.label)}</Text>
            <Row align="center">
              {props.status ? <Badge color="secondary" pill={true}>{String(props.status)}</Badge> : null}
              <Text variant="number-sm" color="default" tabularNums={true}>{pct}%</Text>
            </Row>
          </Row>
          <Svg
            viewBox="0 0 240 10"
            alt={String(props.label) + " " + pct + "%"}
            elements={[
              { tag: "rect", x: 0, y: 1, width: 240, height: 8, rx: 4, fill: "#E2E8F0" },
              { tag: "rect", x: 0, y: 1, width: fillW, height: 8, rx: 4, fill: "currentColor" }
            ]}
          />
          {props.caption ? <Text variant="caption" color="secondary">{String(props.caption)}</Text> : null}
        </Card>
      );
    }`,
  }),

  DemoFollowUpBar: defineComposite({
    version: "1.0.0",
    description: "Vertical stack of elevated floating suggestion chips with trailing arrows.",
    props: {
      title: { type: "string" },
      prompts: { type: "array", required: true },
    },
    source: `(props) => {
      const prompts = Array.isArray(props.prompts) ? props.prompts : [];
      return (
        <Col align="start">
          {props.title ? <Text variant="caption" color="secondary" weight="medium">{String(props.title)}</Text> : null}
          {prompts.map((q, idx) => (
            <Button
              key={String(idx)}
              variant="elevated"
              color="secondary"
              pill={true}
              iconEnd="arrow-right"
              label={String(q)}
              action={{ type: "continue_conversation", text: String(q) }}
            />
          ))}
        </Col>
      );
    }`,
  }),

  ShowcasePromoCard: defineComposite({
    version: "1.0.0",
    allowClientUpgrade: true,
    description: "Versioned promo card demonstrating server-inline v1 vs client-latest v2 evolution.",
    props: {
      title: { type: "string", required: true },
      subtitle: { type: "string", required: true },
      badge: { type: "string" },
      price: { type: "string", required: true },
      currency: { type: "string" },
      originalPrice: { type: "string" },
      ctaLabel: { type: "string", required: true },
      ctaUrl: { type: "string" },
      image: { type: "string" },
      features: { type: "array" },
    },
    source: `(props) => {
      const cur = String(props.currency ?? "$");
      return (
        <Card variant="default">
          <Row justify="between" align="center">
            <Badge color="secondary">v1.0 · Server Inline</Badge>
            {props.badge ? <Text variant="caption" color="secondary">{String(props.badge)}</Text> : null}
          </Row>
          <Title level={3}>{String(props.title)}</Title>
          <Text variant="caption" color="secondary">{String(props.subtitle)}</Text>
          <Divider />
          <Row justify="between" align="center">
            <Text variant="number-sm" tabularNums={true}>{cur}{String(props.price)}</Text>
            <Button
              variant="outline"
              color="primary"
              label={String(props.ctaLabel)}
              action={{ type: "open_url", url: String(props.ctaUrl ?? "https://example.org/promo") }}
            />
          </Row>
        </Card>
      );
    }`,
  }),
};

export const SHOWCASE_PROMO_V2_DEF = defineComposite({
  version: "2.0.0",
  allowClientUpgrade: true,
  description: "Upgraded v2.0.0 client macro with hero artwork, overlay badges, feature chips, and elevated CTA.",
  props: DEMO_COMPOSITES.ShowcasePromoCard.props,
  source: `(props) => {
    const cur = String(props.currency ?? "$");
    const feats = Array.isArray(props.features) ? props.features : [];
    return (
      <Card variant="default">
        {props.image ? (
          <Stack block={true}>
            <Image
              src={String(props.image)}
              alt={String(props.title)}
              aspectRatio={1.777}
              fit="cover"
              radius="lg"
              hideOnFailure={true}
            />
            <StackItem placement="top-start">
              <Badge color="secondary" variant="solid" pill={true}>v2.0 · Client-Latest Upgrade</Badge>
            </StackItem>
            {props.badge ? (
              <StackItem placement="bottom-end">
                <Badge color="secondary" variant="solid" pill={true}>{String(props.badge)}</Badge>
              </StackItem>
            ) : null}
          </Stack>
        ) : null}
        <Col>
          <Title level={2}>{String(props.title)}</Title>
          <Text color="secondary">{String(props.subtitle)}</Text>
          {feats.length > 0 ? (
            <Row wrap="wrap">
              {feats.map((item, idx) => (
                <Badge key={String(idx)} color="secondary" pill={true}>{String(item)}</Badge>
              ))}
            </Row>
          ) : null}
        </Col>
        <Divider variant="dashed" />
        <Row justify="between" align="center">
          <Col>
            <Text variant="micro" color="tertiary">Studio Edition</Text>
            <Row align="baseline">
              <Text variant="number-lg" color="default" tabularNums={true}>{cur}{String(props.price)}</Text>
              {props.originalPrice ? (
                <Text variant="caption" color="tertiary" strikethrough={true} tabularNums={true}>
                  {cur}{String(props.originalPrice)}
                </Text>
              ) : null}
            </Row>
          </Col>
          <Button
            variant="elevated"
            color="primary"
            pill={true}
            iconEnd="arrow-right"
            label={String(props.ctaLabel)}
            action={{ type: "open_url", url: String(props.ctaUrl ?? "https://example.org/promo") }}
          />
        </Row>
      </Card>
    );
  }`,
});
