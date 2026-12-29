/**
 * Shared neutral Tier-2 host component definitions for the IUIGallery workbench
 * and iOS Showcase export pipeline.
 *
 * Uses the real `.jsx` sources under `examples/shared/components/`; esbuild inlines
 * those `.jsx` files at bundle time for Apple JavaScriptCore (`compiler-bundle.js`).
 */
import { defineComponent } from "../../../packages/compiler/dist-ts/index.js";
import { createStandardComponents } from "../../shared/components/index.mjs";

export const STANDARD_COMPONENTS = createStandardComponents(defineComponent);

export const PUBLIC_COMPONENT_NAMES = Object.entries(STANDARD_COMPONENTS)
  .filter(([, def]) => !def.internal)
  .map(([name]) => name);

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
