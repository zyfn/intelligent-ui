/**
 * Host-registered Tier-2 components for the standalone chat-agent example,
 * imported directly from the shared real `.jsx` component library (`examples/shared/components/`).
 */
import { defineComponent } from "@intelligent-ui/compiler";
import {
  createHydratingPrimitiveWrappers,
  createStandardComponents,
} from "../../../../../shared/components/index.mjs";

export const AGENT_COMPONENTS = {
  ...createStandardComponents(defineComponent),
  ...createHydratingPrimitiveWrappers(defineComponent),
};

/** Public host component names exposed to the LLM (internal helpers omitted). */
export const AGENT_COMPONENT_NAMES = Object.entries(AGENT_COMPONENTS)
  .filter(([, def]) => !def.internal)
  .map(([name]) => name);
