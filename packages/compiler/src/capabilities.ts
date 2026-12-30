import { PRIMITIVES, resolvePrimitiveTag } from "@intelligent-ui/protocol";
import { CompilerError } from "./ast-parser.js";
export { STATE_HOOK_IDENTIFIERS } from "./ast-guard-policy.js";

/** Canonical tags for interactive form input controls (excludes `button`, `pressable`, `segmented-control`). */
export const INTERACTIVE_FORM_PRIMITIVE_TAGS: readonly string[] = [
  "input",
  "textarea",
  "checkbox",
  "radio-group",
  "select",
  "slider",
  "date-picker",
];

/**
 * Shared generation & compilation capability policy consumed by `generateSystemPromptSchema`,
 * `compileMdx`, `compileWithRepair`, and `createUISession`.
 *
 * All restrictions apply strictly to LLM-authored MDX (`!allowInternalProps`); host components
 * registered via `defineComponent()` always retain full primitive, hook, and action capabilities.
 */
export interface CompilerCapabilities {
  /**
   * Primitives disabled for LLM-authored MDX (accepts canonical tags like `"radio-group"`,
   * JSX names like `"RadioGroup"`, or aliases like `"message_break"`).
   */
  readonly disabledPrimitives?: readonly string[];
  /**
   * Optional allowlist of primitives permitted for LLM-authored MDX. When set, all other primitives
   * are disabled (except implicit prose `"markdown"` unless also listed in `disabledPrimitives`).
   */
  readonly enabledPrimitives?: readonly string[];
  /**
   * Whether LLM-authored MDX may call React state/memoization hooks (`useState`, `useRef`, `useMemo`, `useCallback`).
   * Defaults to `true`.
   */
  readonly allowStateHooks?: boolean;
  /**
   * Whether LLM-authored MDX may call `useAction()`.
   * Defaults to `true`.
   */
  readonly allowActions?: boolean;
}

export interface LegacyCapabilityHints {
  readonly enabledExtendedPrimitives?: readonly string[];
  readonly includeInteractiveForms?: boolean;
}

export interface ResolvedCompilerCapabilities {
  readonly disabledPrimitives: ReadonlySet<string>;
  readonly allowStateHooks: boolean;
  readonly allowActions: boolean;
}

const PRIMITIVE_BY_LOWER_NAME: ReadonlyMap<string, string> = new Map(
  PRIMITIVES.flatMap((p) => [
    [p.tag.toLowerCase(), p.tag] as const,
    [p.jsxName.toLowerCase(), p.tag] as const,
    ...(p.aliases ?? []).map((alias) => [alias.toLowerCase(), p.tag] as const),
  ])
);

function normalizePrimitiveTag(raw: string, fieldName: string): string {
  const trimmed = String(raw).trim();
  const direct = resolvePrimitiveTag(trimmed);
  if (direct) return direct.tag;
  const byLower = PRIMITIVE_BY_LOWER_NAME.get(trimmed.toLowerCase());
  if (byLower) return byLower;
  throw new CompilerError(
    "INVALID_CAPABILITY",
    `Unknown primitive "${raw}" in ${fieldName}. Use canonical tags (e.g. "radio-group", "date-picker") or JSX names (e.g. "RadioGroup", "DatePicker").`
  );
}

/**
 * Resolves `CompilerCapabilities` (plus optional legacy prompt options) into a normalized,
 * fail-closed capability table shared across prompt generation and AST enforcement.
 */
export function resolveCompilerCapabilities(
  capabilities?: CompilerCapabilities,
  legacy?: LegacyCapabilityHints
): ResolvedCompilerCapabilities {
  const disabled = new Set<string>();

  if (capabilities?.enabledPrimitives !== undefined) {
    const allowed = new Set(
      capabilities.enabledPrimitives.map((name) =>
        normalizePrimitiveTag(name, "capabilities.enabledPrimitives")
      )
    );
    // Keep implicit prose container `"markdown"` available unless explicitly disabled below.
    allowed.add("markdown");
    for (const spec of PRIMITIVES) {
      if (!allowed.has(spec.tag)) {
        disabled.add(spec.tag);
      }
    }
  }

  if (legacy?.enabledExtendedPrimitives !== undefined) {
    const allowedExt = new Set(
      legacy.enabledExtendedPrimitives.map((name) =>
        normalizePrimitiveTag(name, "enabledExtendedPrimitives")
      )
    );
    for (const spec of PRIMITIVES) {
      if (spec.tier === "extended" && !allowedExt.has(spec.tag)) {
        disabled.add(spec.tag);
      }
    }
  }

  if (legacy?.includeInteractiveForms === false) {
    for (const tag of INTERACTIVE_FORM_PRIMITIVE_TAGS) {
      disabled.add(tag);
    }
  }

  if (capabilities?.disabledPrimitives !== undefined) {
    for (const name of capabilities.disabledPrimitives) {
      disabled.add(normalizePrimitiveTag(name, "capabilities.disabledPrimitives"));
    }
  }

  const allowStateHooks =
    capabilities?.allowStateHooks ??
    (legacy?.includeInteractiveForms === false ? false : true);
  const allowActions = capabilities?.allowActions ?? true;

  return {
    disabledPrimitives: disabled,
    allowStateHooks,
    allowActions,
  };
}
