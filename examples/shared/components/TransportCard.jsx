(props) => {
  const rawId = props.id !== undefined && props.id !== null ? String(props.id).trim() : "";
  const resolved = useComponentResult(rawId);
  const localeIsZh = Boolean(locale && locale.value && String(locale.value).toLowerCase().startsWith("zh"));
  if (resolved.status === "pending") {
    return (
      <Card variant="default">
        <Loading
          variant="skeleton"
          lines={6}
          label={localeIsZh ? "正在核对班次…" : "Checking itinerary…"}
        />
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
  const carrierName = ref.carrierName ? String(ref.carrierName).trim() : "";
  const operatingCarrier = ref.operatingCarrier ? String(ref.operatingCarrier).trim() : "";
  const bookingDetails = Array.isArray(ref.bookingDetails)
    ? ref.bookingDetails.map((d) => String(d ?? "").trim()).filter(Boolean).slice(0, 3)
    : [];
  const cardIsZh = segments.some((s) => {
    const fn = s.from && typeof s.from === "object" ? String(s.from.name || "") : String(s.from || "");
    const tn = s.to && typeof s.to === "object" ? String(s.to.name || "") : String(s.to || "");
    return /[\u4e00-\u9fff]/.test(fn + tn + String(s.details || "") + carrierName);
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
  const priceObj = typeof rawPriceInput === "number" || typeof rawPriceInput === "string"
    ? { amount: rawPriceInput }
    : (rawPriceInput && typeof rawPriceInput === "object" ? rawPriceInput : null);
  const hasPrice = Boolean(priceObj && priceObj.amount !== undefined && priceObj.amount !== null && String(priceObj.amount).trim() !== "");
  const fallbackBookingUrl = (ref.bookingUrl || ref.url) ? String(ref.bookingUrl || ref.url).trim() : "";
  const rawAction = ref.action && typeof ref.action === "object" ? ref.action : null;
  const actionUrl = (rawAction && rawAction.url ? String(rawAction.url).trim() : "") || fallbackBookingUrl;
  const actionLabel = (rawAction && rawAction.label ? String(rawAction.label).trim() : "")
    || (fallbackBookingUrl ? (cardIsZh ? "查看预订" : "Book") : "");
  const actionMsg = (rawAction && rawAction.message ? String(rawAction.message).trim() : "") || (!actionUrl ? actionLabel : "");
  const hasAction = Boolean(actionLabel && (actionUrl || actionMsg));
  const hasFooter = Boolean(hasPrice || hasAction);

  const rawCardTags = Array.isArray(ref.tags) ? ref.tags : [];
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
        const sameDate = from.date && from.date === to.date;
        const hasDate = Boolean(from.date || to.date);
        const isZh = /[\u4e00-\u9fff]/.test(String(from.name || "") + String(to.name || "") + String(seg.details || "") + String(from.date || ""));
        const routeTag = tagLabel(seg.tag, isZh);
        const hasSummary = Boolean(seg.duration || routeTag || (dayOffset > 0 && hasTime));
        const dayLabel = dayOffset > 0 ? (isZh ? (dayOffset === 1 ? "次日到达" : "+" + String(dayOffset) + " 天") : ("+" + String(dayOffset) + "d")) : "";
        const extended = hasTime && Boolean(dayLabel || String(from.name || "").length > 8 || String(to.name || "").length > 8);
        const routeNote = [routeTag, seg.duration ? String(seg.duration) : ""].filter(Boolean).join(" · ");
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
              {extended ? (
                <Col gap="xs">
                  {routeNote || dayLabel ? (
                    <Row justify="between" align="center" gap="sm">
                      {routeNote ? <Text variant="caption" color="secondary">{routeNote}</Text> : <Spacer />}
                      {dayLabel ? <Badge color="warning" variant="soft" pill={true}>{dayLabel}</Badge> : null}
                    </Row>
                  ) : null}
                  <Row gap="sm" align="center">
                    {from.time ? <Text variant="number-lg" tabularNums={true}>{String(from.time)}</Text> : <Spacer />}
                    {routeTrack}
                    {to.time ? <Text variant="number-lg" tabularNums={true} textAlign="end">{String(to.time)}</Text> : <Spacer />}
                  </Row>
                  <Row gap="md" align="start">
                    <Col grow={true} align="start">
                      <Text variant="caption" weight="medium">{String(from.name || "")}</Text>
                    </Col>
                    <Col grow={true} align="end">
                      <Text variant="caption" weight="medium" textAlign="end">{String(to.name || "")}</Text>
                    </Col>
                  </Row>
                </Col>
              ) : hasTime ? (
                <Row gap="sm" align="center">
                  <Col grow={true} align="start">
                    <Text variant="caption">{String(from.name || "")}</Text>
                  </Col>
                  {routeTrack}
                  <Col grow={true} align="end">
                    <Text variant="caption" textAlign="end">{String(to.name || "")}</Text>
                  </Col>
                </Row>
              ) : (
                <Row gap="sm" align="center">
                  <Col grow={true} align="start">
                    <Text variant="caption" weight="semibold">{String(from.name || "")}</Text>
                  </Col>
                  <Col grow={true} align="center" gap="xs">
                    {seg.duration ? <Text variant="caption" color="secondary" textAlign="center">{String(seg.duration)}</Text> : null}
                    {routeTrack}
                    {routeTag ? <Badge color="secondary" variant="soft" pill={true}>{routeTag}</Badge> : null}
                  </Col>
                  <Col grow={true} align="end">
                    <Text variant="caption" weight="semibold" textAlign="end">{String(to.name || "")}</Text>
                  </Col>
                </Row>
              )}
              {hasTime && !extended ? (
                <Row gap="sm" align="center">
                  <Col grow={true} align="start">
                    {from.time ? <Text variant="number-lg" tabularNums={true}>{String(from.time)}</Text> : null}
                  </Col>
                  {hasSummary ? (
                    <Col align="center" gap="xs">
                      {seg.duration ? <Text variant="caption" color="secondary" textAlign="center">{String(seg.duration)}</Text> : null}
                      {routeTag ? <Badge color="secondary" variant="soft" pill={true}>{routeTag}</Badge> : null}
                    </Col>
                  ) : null}
                  <Col grow={true} align="end" gap="none">
                    {to.time ? <Text variant="number-lg" tabularNums={true} textAlign="end">{String(to.time)}</Text> : null}
                  </Col>
                </Row>
              ) : null}
              {sameDate ? (
                <Text variant="caption" color="secondary">{String(from.date)}</Text>
              ) : hasDate ? (
                <Row justify="between" align="baseline">
                  {from.date ? <Text variant="caption" color="secondary">{String(from.date)}</Text> : <Spacer />}
                  {to.date ? <Text variant="caption" color="secondary" textAlign="end">{String(to.date)}</Text> : null}
                </Row>
              ) : null}
            </Col>
            {seg.details ? <Text variant="caption" color="secondary">{String(seg.details)}</Text> : null}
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
          {hasPrice ? <PriceDisplay price={priceObj} /> : <Spacer />}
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
}
