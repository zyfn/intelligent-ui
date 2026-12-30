const media = "https://gallery.intelligent-ui.local/media/";

export const image = (asset, alt, attrs = "") =>
  `<Image src="${media}${asset}" alt="${alt}"${attrs ? " " + attrs : ""} />`;
export const text = (value, attrs = "") =>
  `<Text${attrs ? " " + attrs : ""}>${value}</Text>`;
export const title = (value, level = 2) => `<Title level={${level}}>${value}</Title>`;
export const badge = (value, color = "secondary") => `<Badge color="${color}">${value}</Badge>`;
export const col = (...children) => `<Col>${children.join("\n")}</Col>`;
export const row = (...children) => `<Row>${children.join("\n")}</Row>`;
export const card = (...children) => `<Card>${children.join("\n")}</Card>`;
export const button = (label, message = label, attrs = "") =>
  `<Button label={${JSON.stringify(label)}} onClick={() => sendAction(${JSON.stringify({
    type: "issue_new_turn", payload: { message },
  })})}${attrs ? " " + attrs : ""} />`;
export const table = (columns, rows, attrs = "") =>
  `<Table columns={${JSON.stringify(columns.map(([key, label, align]) =>
    ({ key, label, ...(align ? { align } : {}) })))}} rows={${JSON.stringify(rows)}}${attrs ? " " + attrs : ""} />`;

export function familyCases(suite, group, letter, families) {
  return families.flatMap(([name, variants], familyIndex) => {
    const family = `${letter}${String(familyIndex + 1).padStart(2, "0")}`;
    return variants.map(([variant, target, check, mdx, tags, text, extra], index) => ({
      id: `${family}-${String(index + 1).padStart(2, "0")}`,
      suite, group, family, title: `${name} · ${variant}`, variant, target, check,
      mdx: mdx.includes("sendAction(") && !/\bconst\s+sendAction\b/.test(mdx)
        ? `const sendAction = useAction();\n\n${mdx}`
        : mdx,
      tier: "public", expect: { tags, text }, ...extra,
    }));
  });
}
