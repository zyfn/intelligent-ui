import { isCallbackHandle, type PropValue, type VirtualElementNode } from "@intelligent-ui/protocol";
import type { WebRenderConfig } from "./index.js";
import type { WebThemeTokens } from "../core/index.js";
import type { VNodeCreateElement } from "./chart-table.js";
import { htmlCreateElement } from "./html-serializer.js";

type Value = PropValue | undefined;
type InputEvent = { target?: { value?: string; checked?: boolean } };
const text = (v: Value, fallback = "") => (typeof v === "string" || typeof v === "number" ? String(v) : fallback);
const number = (v: Value, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const record = (v: Value): v is Record<string, PropValue> => v !== null && typeof v === "object" && !Array.isArray(v);

export function renderFormControl<T>(
  el: VirtualElementNode,
  key: string,
  h: VNodeCreateElement<T>,
  t: WebThemeTokens,
  config: WebRenderConfig,
): T {
  const p = el.props;
  const disabled = p.disabled === true;
  const invalid = p.invalid === true;
  const cb = isCallbackHandle(p.onChange) ? p.onChange.$cb : undefined;
  const html = Object.is(h, htmlCreateElement);
  const data = (args?: PropValue[]) =>
    disabled || cb === undefined || !config.emitInteractiveAttributes
      ? {}
      : {
          "data-iui-cb": String(cb),
          ...(args ? { "data-iui-args": JSON.stringify(args) } : {}),
        };
  const eventStore = html ? undefined : config.controlEventStore;
  const send = (value: PropValue) => {
    if (disabled || cb === undefined) return;
    const rev = eventStore?.begin(key, value);
    let outcome: void | Promise<unknown>;
    try {
      outcome = config.onCallback?.(cb, [value]);
    } catch (err) {
      if (eventStore && rev !== undefined) eventStore.complete(key, rev);
      throw err;
    }
    if (eventStore && rev !== undefined) {
      if (outcome && typeof (outcome as PromiseLike<unknown>).then === "function") {
        Promise.resolve(outcome).then(
          () => eventStore.complete(key, rev),
          () => eventStore.complete(key, rev)
        );
      } else {
        eventStore.complete(key, rev);
      }
    }
  };
  const field = {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    boxSizing: "border-box",
    padding: "10px 12px",
    minHeight: "44px",
    font: "inherit",
    fontSize: t.bodySize + "px",
    color: t.textPrimary,
    background: t.cardSurface,
    border: "1px solid " + (invalid ? t.dangerColor : t.separatorColor),
    borderRadius: t.radiusMedium + "px",
    opacity: disabled ? 0.5 : 1,
  };
  const common = { key, "data-iui": el.type };
  const resolvedValueProp = eventStore ? eventStore.resolveValue(key, p.value) : p.value;
  const resolvedCheckedProp = eventStore ? eventStore.resolveValue(key, p.checked) : p.checked;
  const hasOptimistic = Boolean(eventStore?.hasPendingEvent(key));
  const value = text(resolvedValueProp, text(p.defaultValue));
  const inputValue = (v: string | number) =>
    resolvedValueProp !== undefined || hasOptimistic || html ? { value: v } : { defaultValue: v };
  const stringChange = (ev: InputEvent) => send(ev.target?.value ?? "");
  if (el.type === "slider") {
    const lower = number(p.min, 0);
    const upper = number(p.max, 100) > lower ? number(p.max, 100) : lower + 1;
    const step = number(p.step, 0);
    const between = (v: number) => Math.min(upper, Math.max(lower, v));
    const initial = between(number(resolvedValueProp, number(p.defaultValue, lower)));
    const given = Array.isArray(p.marks) ? p.marks : [];
    const marks = given.length ? given : p.min !== undefined && p.max !== undefined ? [lower, upper] : [];
    const range = upper - lower;
    const scale = Number.isFinite(range) ? 1 : Math.max(Math.abs(lower), Math.abs(upper));
    return h(
      "div",
      { ...common, style: { width: "100%", minWidth: 0 } },
      h("input", {
        ...data(),
        type: "range",
        min: lower,
        max: upper,
        step: step > 0 ? step : "any",
        ...inputValue(initial),
        disabled,
        "aria-label": lower + " – " + upper,
        style: {
          width: "100%",
          height: "44px",
          margin: 0,
          display: "block",
          accentColor: t.accentColor,
          touchAction: "pan-y",
        },
        onChange: (ev: InputEvent) => {
          if (!ev.target?.value) return;
          const next = Number(ev.target.value);
          if (Number.isFinite(next)) send(between(next));
        },
      }),
      marks.length
        ? h(
            "div",
            {
              style: {
                position: "relative",
                height: "1.55em",
                fontSize: t.microSize + "px",
                color: t.textSecondary,
                marginInline: "9px",
                fontVariantNumeric: "tabular-nums",
                overflow: "visible",
              },
            },
            ...marks.map((m, i) => {
              const v = record(m) ? m.value : m;
              const label = record(m) ? text(m.label, text(v)) : text(m);
              const ratio =
                typeof v === "number" && Number.isFinite(v) && upper > lower
                  ? (between(v) / scale - lower / scale) / (upper / scale - lower / scale)
                  : i / Math.max(1, marks.length - 1);
              const isNumber = /^[+−-]?\p{Sc}?[\d,.]+(?:%|°[CF]?)?$/u.test(label);
              return h(
                "span",
                {
                  key: "tick-" + i,
                  title: label,
                  style: {
                    position: "absolute",
                    whiteSpace: "nowrap",
                    left: ratio * 100 + "%",
                    transform: "translateX(" + -ratio * 100 + "%)",
                    maxWidth: isNumber ? undefined : Math.max(5, 100 / marks.length) + "%",
                    overflow: isNumber ? undefined : "hidden",
                    textOverflow: isNumber ? undefined : "ellipsis",
                  },
                },
                label,
              );
            }),
          )
        : null,
    );
  }
  if (el.type === "checkbox") {
    const checked = resolvedCheckedProp === true || (resolvedCheckedProp === undefined && p.defaultChecked === true);
    return h(
      "label",
      {
        ...common,
        style: {
          display: "inline-flex",
          minHeight: "44px",
          alignItems: "center",
          gap: "9px",
          color: t.textPrimary,
          opacity: disabled ? 0.5 : 1,
        },
      },
      h("input", {
        type: "checkbox",
        ...data(),
        ...(resolvedCheckedProp !== undefined || hasOptimistic || html ? { checked } : { defaultChecked: checked }),
        disabled,
        style: { margin: 0, width: "19px", height: "19px", flexShrink: 0, accentColor: t.accentColor },
        onChange: (ev?: InputEvent) => send(ev?.target?.checked ?? !checked),
      }),
      h("span", { style: { textDecoration: p.lineThrough && checked ? "line-through" : undefined } }, text(p.label)),
    );
  }
  if (["segmented-control", "radio-group", "select"].includes(el.type)) {
    const options = Array.isArray(p.options) ? p.options.filter(record) : [];
    const selected = text(
      resolvedValueProp,
      text(p.defaultValue, el.type === "segmented-control" ? text(options[0]?.value) : "")
    );
    if (el.type === "select") {
      return h(
        "select",
        {
          ...common,
          ...data(),
          ...inputValue(selected),
          disabled,
          style: field,
          onChange: (ev: InputEvent) => {
            const target = options.find((o) => text(o.value) === ev.target?.value);
            if ((target && !target.disabled) || (!ev.target?.value && p.clearable)) stringChange(ev);
          },
        },
        p.placeholder || p.clearable
          ? h(
              "option",
              { value: "", disabled: !p.clearable, selected: (html && !selected) || undefined },
              text(p.placeholder, "—"),
            )
          : null,
        ...options.map((o, i) =>
          h(
            "option",
            {
              key: "option-" + i,
              value: text(o.value),
              disabled: o.disabled === true,
              selected: (html && text(o.value) === selected) || undefined,
            },
            text(o.label, text(o.value)),
          ),
        ),
      );
    }
    const segmented = el.type === "segmented-control";
    if (segmented && options.length === 0) {
      return h("div", { ...common, "aria-hidden": "true", style: { display: "none" } });
    }
    const vertical = !segmented && p.direction !== "row";
    const group = {
      display: "flex",
      flexDirection: vertical ? "column" : "row",
      gap: segmented ? "2px" : "8px",
      alignItems: "stretch",
      flexWrap: segmented ? "nowrap" : "wrap",
      maxWidth: "100%",
      width: p.block === false ? "fit-content" : "100%",
      overflowX: segmented ? "auto" : undefined,
      boxSizing: "border-box",
      background: segmented ? t.cardSoftSurface : undefined,
      borderRadius: "12px",
      padding: segmented ? "3px" : 0,
    };
    return h(
      "div",
      { ...common, style: group },
      ...options.map((o, i) => {
        const option = text(o.value),
          active = option === selected,
          locked = disabled || o.disabled === true;
        return h(
          "button",
          {
            key: "choice-" + i,
            type: "button",
            disabled: locked,
            "aria-pressed": String(active),
            ...(!locked ? data([option]) : {}),
            onClick: (ev?: { stopPropagation?: () => void }) => {
              ev?.stopPropagation?.();
              if (!locked && !(segmented && active)) send(option);
            },
            style: {
              padding: "6px 12px",
              minWidth: "44px",
              minHeight: segmented ? "38px" : "44px",
              boxSizing: "border-box",
              font: "inherit",
              fontSize: t.captionSize + "px",
              fontWeight: active ? 600 : 500,
              opacity: locked ? 0.46 : 1,
              borderRadius: segmented ? "9px" : "16px",
              border: segmented ? "none" : "1px solid " + (active ? t.accentColor : t.cardBorder),
              whiteSpace: segmented ? "nowrap" : undefined,
              flex: segmented ? "1 0 auto" : undefined,
              boxShadow: segmented && active ? "0px 1px 3px rgba(0,0,0,.11)" : undefined,
              background: segmented
                ? active
                  ? t.cardSurface
                  : "transparent"
                : active
                  ? t.accentColor
                  : t.cardSoftSurface,
              color: segmented ? (active ? t.textPrimary : t.textSecondary) : active ? t.onAccentColor : t.textPrimary,
            },
          },
          text(o.label, option),
        );
      }),
    );
  }
  const textarea = el.type === "textarea";
  const date = el.type === "date-picker";
  const clearable = date && p.clearable === true;
  const type = date ? "date" : p.inputType === "email" || p.inputType === "number" ? p.inputType : "text";
  const inputNode = h(
    textarea ? "textarea" : "input",
    {
      ...(clearable ? { key: `${key}-input`, "data-iui": el.type } : common),
      ...data(),
      disabled,
      style: clearable ? { ...field, flex: "1 1 auto" } : field,
      "aria-invalid": invalid ? "true" : undefined,
      ...(textarea ? { rows: Math.max(1, Math.floor(number(p.rows, 3))) } : { type }),
      ...(date
        ? { min: text(p.min) || undefined, max: text(p.max) || undefined }
        : { placeholder: text(p.placeholder) }),
      ...(textarea && html ? {} : inputValue(value)),
      onChange: stringChange,
    },
    textarea && html ? value : null,
  );
  if (clearable) {
    return h(
      "div",
      { key, style: { display: "flex", alignItems: "center", gap: "6px", width: "100%" } },
      inputNode,
      value && !disabled
        ? h(
            "button",
            {
              key: `${key}-clear`,
              type: "button",
              "aria-label": "Clear",
              ...data([""]),
              onClick: () => send(""),
              style: {
                flex: "0 0 auto",
                minWidth: "36px",
                minHeight: "36px",
                borderRadius: "999px",
                border: `1px solid ${t.separatorColor}`,
                background: t.cardSurface,
                color: t.textSecondary,
                cursor: "pointer",
                font: "inherit",
              },
            },
            "×",
          )
        : null,
    );
  }
  return inputNode;
}
