// Reference only the offline assets that are bundled in Gallery and IUIChat.
const photographs = new Set(["lakeside", "courtyard", "brass-lamp", "day-lamp", "espresso", "headset", "cape", "noodle"]);

export function demoAssetPath(slug) {
  return "/media/" + slug + (photographs.has(slug) ? ".jpg" : ".svg");
}

export function demoPhotoURL(file) {
  if (!file.endsWith(".jpg") || !photographs.has(file.slice(0, -4))) return null;
  return new URL("../gallery/Resources/Photography/" + file, import.meta.url);
}
