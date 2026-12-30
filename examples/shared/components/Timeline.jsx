(props) => {
  const title = props && props.title !== undefined && props.title !== null ? String(props.title).trim() : "";
  const subtitle = props && props.subtitle !== undefined && props.subtitle !== null ? String(props.subtitle).trim() : "";
  const rawItems = props && Array.isArray(props.items) ? props.items : [];
  const items = rawItems
    .filter((entry) => entry && typeof entry === "object" && !Array.isArray(entry))
    .map((entry, idx) => {
      const time = entry.time !== undefined && entry.time !== null ? String(entry.time).trim() : "";
      const step = entry.step !== undefined && entry.step !== null ? String(entry.step).trim() : "";
      const timeLabel = time || step;
      const itemTitle = entry.title !== undefined && entry.title !== null ? String(entry.title).trim() : "";
      const itemSub = entry.subtitle !== undefined && entry.subtitle !== null ? String(entry.subtitle).trim() : "";
      const itemDesc = entry.description !== undefined && entry.description !== null ? String(entry.description).trim() : "";
      const tags = Array.isArray(entry.tags)
        ? entry.tags.map((t) => String(t ?? "").trim()).filter(Boolean).slice(0, 3)
        : [];
      return { idx, timeLabel, title: itemTitle, subtitle: itemSub, description: itemDesc, tags };
    })
    .filter((it) => it.title || it.timeLabel || it.description);

  if (!title && !subtitle && items.length === 0) return null;

  return (
    <Card variant="default">
      {(title || subtitle) ? (
        <Col gap="xs">
          {title ? <Title level={3}>{title}</Title> : null}
          {subtitle ? <Text variant="caption" color="secondary">{subtitle}</Text> : null}
        </Col>
      ) : null}
      {items.length > 0 ? (
        <Col gap="md">
          {items.map((item, idx) => (
            <Col key={String(idx)} gap="sm">
              {idx > 0 ? <Divider /> : null}
              <Row align="start" gap="sm">
                {item.timeLabel ? (
                  <Icon name="circle" size="xs" color="default" />
                ) : (
                  <Badge color="secondary" variant="soft" pill={true}>{String(idx + 1)}</Badge>
                )}
                <Col grow={true} gap="xs">
                  {item.timeLabel ? (
                    <Text variant="caption" weight="medium" color="secondary" tabularNums={true}>{item.timeLabel}</Text>
                  ) : null}
                  {item.title ? <Text weight="semibold">{item.title}</Text> : null}
                  {item.subtitle ? <Text variant="micro" color="tertiary">{item.subtitle}</Text> : null}
                  {item.description ? <Text variant="caption" color="secondary">{item.description}</Text> : null}
                  {item.tags.length > 0 ? (
                    <Row wrap="wrap" gap="xs">
                      {item.tags.map((tag, tIdx) => (
                        <Badge key={String(tIdx)} color="secondary" variant="soft" pill={true}>{tag}</Badge>
                      ))}
                    </Row>
                  ) : null}
                </Col>
              </Row>
            </Col>
          ))}
        </Col>
      ) : null}
    </Card>
  );
}
