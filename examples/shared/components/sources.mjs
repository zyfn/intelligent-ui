/**
 * Loads the real `.jsx` component source files on Node.js.
 * In browser/JSC bundles (e.g. `examples/gallery/scripts/build-compiler-bundle.mjs`),
 * esbuild replaces this module at build time with pre-inlined `.jsx` text constants.
 */
import { readFileSync } from "node:fs";

function loadJsx(relName) {
  return readFileSync(new URL(relName, import.meta.url), "utf8").trim();
}

export const COMPONENT_SOURCES = Object.freeze({
  PriceDisplay: loadJsx("./PriceDisplay.jsx"),
  ProductCard: loadJsx("./ProductCard.jsx"),
  TransportCard: loadJsx("./TransportCard.jsx"),
  WeatherCard: loadJsx("./WeatherCard.jsx"),
  Timeline: loadJsx("./Timeline.jsx"),
  FollowUp: loadJsx("./FollowUp.jsx"),
  Image: loadJsx("./Image.jsx"),
  Map: loadJsx("./Map.jsx"),
});
