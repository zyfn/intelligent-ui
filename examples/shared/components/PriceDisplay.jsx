(props) => {
  const p = props && props.price && typeof props.price === "object" ? props.price : null;
  if (!p) return null;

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
    if (/^[A-Z]{2,4}$/.test(upper)) return upper + "\u00A0";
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

  const explicitEmptyCurrency = p.currency === "";
  const hasExplicitCurrency = p.currency !== undefined && p.currency !== null && String(p.currency).trim() !== "";
  const parsedAmount = parseSinglePrice(p.amount);
  const currency = explicitEmptyCurrency
    ? ""
    : hasExplicitCurrency
      ? normalizeCurrency(p.currency)
      : (parsedAmount && parsedAmount.embeddedCurrency ? normalizeCurrency(parsedAmount.embeddedCurrency) : "");
  const unit = p.unit ? String(p.unit).trim() : "";
  const isNote = unit.includes(" ") || unit.length > 10;
  const promotion = p.promotion ? String(p.promotion).trim() : "";
  const subtext = p.subtext ? String(p.subtext).trim() : "";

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
            {unit && !isNote ? <Text variant="caption" weight="normal" color="secondary">{unit}</Text> : null}
          </Text>
        </Row>
        {isNote ? <Text variant="caption" color="secondary">{unit}</Text> : null}
        {promotion ? <Text variant="caption" color="success">{promotion}</Text> : null}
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
      <Row align="baseline" gap="sm" wrap="wrap">
        <Text variant="number-md" tabularNums={true}>
          {isNegative ? <Text variant="number-md" weight="bold">{"-"}</Text> : null}
          {currency ? <Text variant="number-sm" weight="semibold">{currency}</Text> : null}
          <Text variant="number-md" weight="bold">{whole}</Text>
          {fraction ? <Text variant="number-sm" weight="bold">{fraction}</Text> : null}
          {unit && !isNote ? <Text variant="caption" weight="normal" color="secondary">{unit}</Text> : null}
        </Text>
        {origText ? (
          <Text variant="caption" color="secondary" strikethrough={true} tabularNums={true}>{origText}</Text>
        ) : null}
      </Row>
      {isNote ? <Text variant="caption" color="secondary">{unit}</Text> : null}
      {promotion ? <Text variant="caption" color="success">{promotion}</Text> : null}
      {subtext ? <Text variant="caption" color="secondary">{subtext}</Text> : null}
    </Col>
  );
}
