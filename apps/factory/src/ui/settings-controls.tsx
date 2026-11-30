import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import "./settings-dialog.css";

export type SettingsScopeOption<T extends string = string> = {
  id: T;
  label: string;
  hint?: string | undefined;
};

export type SettingsAuthorityTone = "personal" | "project" | "system" | "readonly";

/** Segmented scope switcher used consistently across multi-scope Settings pages. */
export function SettingsScopeTabs<T extends string>(props: {
  label: string;
  options: readonly SettingsScopeOption<T>[];
  value: T;
  disabled?: boolean | undefined;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset class="settings-segmented" aria-label={props.label}>
      <For each={props.options} keyed={(option) => option.id}>
        {(option) => (
          <button
            type="button"
            class="settings-segment"
            aria-pressed={props.value === option().id ? "true" : "false"}
            data-active={props.value === option().id ? "true" : "false"}
            disabled={props.disabled}
            title={option().hint}
            onClick={() => props.onChange(option().id)}
          >
            {option().label}
          </button>
        )}
      </For>
    </fieldset>
  );
}

/** Compact indicator showing what scope changes affect or whether the view is read-only. */
export function SettingsAuthorityBadge(props: {
  label: string;
  tone: SettingsAuthorityTone;
  detail?: string | undefined;
}) {
  return (
    <span class="settings-authority-badge" data-tone={props.tone} title={props.detail}>
      <span class="settings-authority-dot" aria-hidden="true" />
      <span>{props.label}</span>
    </span>
  );
}

/** Calm Vercel-style settings card with crisp header, clean body, and optional footer bar. */
export function SettingsCard(props: {
  title?: string | undefined;
  titleId?: string | undefined;
  description?: string | undefined;
  actions?: JSX.Element | undefined;
  footer?: JSX.Element | undefined;
  footerHint?: JSX.Element | undefined;
  class?: string | undefined;
  ariaLabel?: string | undefined;
  children: JSX.Element;
}) {
  return (
    <section
      class={props.class ? `settings-card ${props.class}` : "settings-card"}
      aria-labelledby={props.title && props.titleId ? props.titleId : undefined}
      aria-label={props.ariaLabel}
    >
      <Show when={props.title || props.description || props.actions}>
        <header class="settings-card-header">
          <div class="settings-card-heading">
            <Show when={props.title}>
              <h3 id={props.titleId}>{props.title}</h3>
            </Show>
            <Show when={props.description}>
              <p>{props.description}</p>
            </Show>
          </div>
          <Show when={props.actions}>
            <div class="settings-card-actions">{props.actions}</div>
          </Show>
        </header>
      </Show>
      <div class="settings-card-body">{props.children}</div>
      <Show when={props.footer || props.footerHint}>
        <footer class="settings-card-footer">
          <div class="settings-card-footer-hint">{props.footerHint}</div>
          <Show when={props.footer}>
            <div class="settings-card-footer-actions">{props.footer}</div>
          </Show>
        </footer>
      </Show>
    </section>
  );
}
