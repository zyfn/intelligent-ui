(props) => {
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
}
