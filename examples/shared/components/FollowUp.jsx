(props) => {
  const label = props.value !== undefined && props.value !== null ? String(props.value).trim() : "";
  if (!label) return null;
  const rawQuery = props.query !== undefined && props.query !== null ? String(props.query).trim() : "";
  const message = rawQuery || label;
  const dispatch = useAction();
  return (
    <Button
      variant="ghost"
      color="secondary"
      block={true}
      onClick={() => dispatch({ type: "issue_new_turn", payload: { message } })}
    >
      {label}
      <Spacer />
      <Icon name="arrow-right" size="sm" color="tertiary" />
    </Button>
  );
}
