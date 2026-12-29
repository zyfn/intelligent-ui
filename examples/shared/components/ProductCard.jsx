(props) => {
  const rawId = props.id !== undefined && props.id !== null ? String(props.id).trim() : "";
  const resolved = useComponentResult(rawId);
  const localeIsZh = Boolean(locale && locale.value && String(locale.value).toLowerCase().startsWith("zh"));
  if (resolved.status === "pending") {
    return (
      <Card variant="default">
        <Loading
          variant="skeleton"
          aspectRatio={16 / 9}
          lines={3}
          label={localeIsZh ? "正在加载商品信息..." : "Loading product..."}
        />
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
  const hasImg = imgSrc.startsWith("https://") || imgSrc.startsWith("http://") || (imgSrc.startsWith("/") && !imgSrc.startsWith("//") && !imgSrc.startsWith("/\\"));
  const renderAs = String(ref.renderAs || ref.render_as || ref.imagePosition || (imgObj && imgObj.position) || "").trim().toLowerCase();
  const isLeading = hasImg && renderAs === "leading";
  const isZh = /[\u4e00-\u9fff]/.test(String(resolvedTitle || "") + String(resolvedSubtitle || "") + String(resolvedDescription || ""));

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
      {hasPrice ? <PriceDisplay price={priceObj} /> : <Spacer />}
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
}
