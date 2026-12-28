/**
 * Host-registered Tier-2 composite macros for the reference chat-agent server,
 * sourced directly from `examples/shared/canonical-macros.mjs` (Single Source of Truth).
 */
import { defineComposite } from "@intelligent-ui/compiler";
import { createCanonicalMacros } from "../shared/canonical-macros.mjs";

export const AGENT_COMPOSITES = createCanonicalMacros(defineComposite);
export const AGENT_MACRO_NAMES = Object.keys(AGENT_COMPOSITES);
