import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const sha = data => createHash("sha256").update(data).digest("hex");
export const hasText = value => typeof value === "string" && value.trim().length > 0;
export const idPattern = /^[DCELPXG]\d{2}-\d{2}$/;
