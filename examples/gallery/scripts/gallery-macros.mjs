/**
 * Shared neutral Tier-2 composite macro definitions for the IUIGallery workbench
 * and iOS Showcase export pipeline.
 *
 * Intentionally contains ZERO Node.js built-in imports so esbuild can bundle it
 * directly into `examples/gallery/Resources/compiler-bundle.js` for Apple JavaScriptCore.
 */
import { defineComposite } from "../../../packages/compiler/dist-ts/index.js";
import { createCanonicalMacros } from "../../shared/canonical-macros.mjs";

export const CANONICAL_MACROS = createCanonicalMacros(defineComposite);

export const MEDIA = {
  lamp: "https://gallery.intelligent-ui.local/media/lamp-top",
  espresso: "https://gallery.intelligent-ui.local/media/espresso-top",
  headphones: "https://gallery.intelligent-ui.local/media/headphones-top",
  chair: "https://gallery.intelligent-ui.local/media/chair-portrait",
  camera: "https://gallery.intelligent-ui.local/media/camera-portrait",
  studio: "https://gallery.intelligent-ui.local/media/studio-square",
  coastal: "https://gallery.intelligent-ui.local/media/coastal-wide",
  missing: "https://gallery.intelligent-ui.local/media/missing",
};

export const DEMO_COMPOSITES = {
  ...CANONICAL_MACROS,
};
