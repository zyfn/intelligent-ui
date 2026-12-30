import { readdirSync } from "node:fs";

const library = new URL("../shared/Media/Photography/", import.meta.url);
const photographs = new Set(readdirSync(library, { withFileTypes: true })
  .filter(entry => entry.isFile() && /^[a-z0-9-]+\.jpg$/.test(entry.name))
  .map(entry => entry.name.slice(0, -4)));

export function demoAssetPath(slug) {
  return "/media/" + slug + (photographs.has(slug) ? ".jpg" : ".svg");
}

export function demoPhotoURL(file) {
  if (!file.endsWith(".jpg") || !photographs.has(file.slice(0, -4))) return null;
  return new URL(file, library);
}
