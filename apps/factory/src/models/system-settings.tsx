import { createEffect, createSignal, For, Show, untrack } from "solid-js";
import { type ModelRole, modelRoles } from "#conversation-domain/model-inheritance";
import type { ModelSettingsView } from "#conversation-domain/model-settings";
import { plainErrorMessage } from "../command-error";
import { getModelSettings, saveModelSettings } from "../server-functions/models";
import { serverCall } from "../server-functions/result";
import { SettingsCard } from "../ui/settings-controls";
import { SettingsDialog } from "../ui/settings-dialog";
import { ModelConnectionSettings } from "./connection-settings";

export function SystemModelSettings(props: {
  active?: boolean;
  onModelsChanged?: (() => Promise<void>) | undefined;
}) {
  const [settings, setSettings] = createSignal<ModelSettingsView>();
  const [planning, setPlanning] = createSignal("");
  const [build, setBuild] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [connectionBusy, setConnectionBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [saved, setSaved] = createSignal(false);
  const [rules, setRules] = createSignal<ModelSettingsView["rules"]>();
  const [permissionsOpen, setPermissionsOpen] = createSignal(false);
  let disposed = false;
  const dirty = () =>
    planning() !== settings()?.planningModelId ||
    build() !== settings()?.buildModelId ||
    JSON.stringify(rules()) !== JSON.stringify(settings()?.rules);

  function publish(value: ModelSettingsView) {
    setSettings(value);
    setPlanning(value.planningModelId);
    setBuild(value.buildModelId);
    setRules(value.rules);
  }
  async function load() {
    setBusy(true);
    setError("");
    try {
      const value = await serverCall(getModelSettings({ data: [] }));
      if (!disposed) publish(value);
    } catch (cause) {
      if (!disposed)
        setError(
          cause instanceof Error ? plainErrorMessage(cause.message) : "Could not load models",
        );
    } finally {
      if (!disposed) setBusy(false);
    }
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    const current = settings();
    if (!current || busy()) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const value = await serverCall(
        saveModelSettings({
          data: [
            {
              version: current.version,
              planningModelId: planning(),
              buildModelId: build(),
              rules: rules(),
            },
          ],
        }),
      );
      if (!disposed) {
        publish(value);
        setSaved(true);
        setPermissionsOpen(false);
      }
    } catch (cause) {
      if (!disposed)
        setError(
          cause instanceof Error ? plainErrorMessage(cause.message) : "Could not save models",
        );
    } finally {
      if (!disposed) setBusy(false);
    }
  }
  createEffect(
    () => props.active,
    (active) => {
      // Form edits and read results must not retrigger this reopen observation.
      if (active && untrack(() => settings() && !busy() && !dirty())) void load();
    },
  );
  createEffect(
    () => true,
    () => {
      void load();
      return () => {
        disposed = true;
      };
    },
  );

  const policySummary = (current: ModelSettingsView) => {
    const activeRules = rules() ?? current.rules;
    const planLabel = activeRules.planning.allowOverride
      ? "Planning: overrides on"
      : "Planning: locked";
    const buildLabel = activeRules.build.allowOverride ? "Build: overrides on" : "Build: locked";
    return `${planLabel} · ${buildLabel}`;
  };

  return (
    <div class="model-settings-body">
      <Show
        when={settings()}
        fallback={
          <div class="settings-loading-skeleton" role="status">
            {busy() ? "Loading models…" : "Models could not be loaded."}
          </div>
        }
      >
        {(current) => (
          <>
            <ModelConnectionSettings
              active={props.active !== false}
              settings={current()}
              disabled={busy() || dirty()}
              onBusy={setConnectionBusy}
              onChange={async () => {
                await load();
                if (!disposed) await props.onModelsChanged?.();
              }}
            />
            <Show when={current().connection.configured}>
              <SettingsCard
                title="Override policy"
                description="Control whether Projects and developers can select alternative models."
                class="model-policy-section"
                footerHint={
                  <Show when={saved()} fallback={policySummary(current())}>
                    <span role="status">Defaults saved</span>
                  </Show>
                }
                footer={
                  <button
                    type="button"
                    class="quiet-button"
                    disabled={busy() || connectionBusy()}
                    onClick={() => setPermissionsOpen(true)}
                  >
                    Edit permissions
                  </button>
                }
              >
                <div class="settings-rows">
                  <div class="settings-row">
                    <div class="settings-row-copy">
                      <strong>Model override permissions</strong>
                      <small>{policySummary(current())}</small>
                    </div>
                  </div>
                </div>
              </SettingsCard>
              <SettingsDialog
                open={props.active !== false && permissionsOpen()}
                title="Model override permissions"
                subtitle="Control whether Projects and developers can choose alternative models."
                closeDisabled={busy()}
                onClose={() => setPermissionsOpen(false)}
              >
                <form class="model-policy" onSubmit={(event) => void save(event)}>
                  <For each={modelRoles}>
                    {(role) => (
                      <SystemRoleRules
                        role={role}
                        models={current().models}
                        rule={rules()?.[role] ?? current().rules[role]}
                        busy={busy() || connectionBusy()}
                        onChange={(value) => {
                          setRules((previous) => ({
                            ...(previous ?? current().rules),
                            [role]: { ...(previous ?? current().rules)[role], ...value },
                          }));
                          setSaved(false);
                        }}
                      />
                    )}
                  </For>
                  <Show when={error()}>
                    <div class="model-settings-error">
                      <p role="alert">{error()}</p>
                      <button
                        type="button"
                        class="quiet-button"
                        disabled={busy()}
                        onClick={() => void load()}
                      >
                        Reload settings
                      </button>
                    </div>
                  </Show>
                  <footer class="model-settings-actions">
                    <span role="status">
                      {saved()
                        ? "Defaults saved"
                        : current().source === "environment"
                          ? "Using environment defaults"
                          : "Administrator defaults"}
                    </span>
                    <div class="control-actions">
                      <button
                        type="button"
                        class="quiet-button"
                        disabled={busy()}
                        onClick={() => setPermissionsOpen(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        class="primary-button"
                        disabled={
                          busy() ||
                          connectionBusy() ||
                          (!dirty() && current().source !== "environment") ||
                          !current().models.includes(planning()) ||
                          !current().models.includes(build())
                        }
                      >
                        {busy() ? "Saving…" : "Save permissions"}
                      </button>
                    </div>
                  </footer>
                </form>
              </SettingsDialog>
            </Show>
          </>
        )}
      </Show>
      <Show when={error() && !permissionsOpen()}>
        <div class="model-settings-error">
          <p role="alert">{error()}</p>
          <button type="button" class="quiet-button" disabled={busy()} onClick={() => void load()}>
            Reload settings
          </button>
        </div>
      </Show>
    </div>
  );
}

function SystemRoleRules(props: {
  role: ModelRole;
  models: string[];
  rule: ModelSettingsView["rules"][ModelRole];
  busy: boolean;
  onChange: (value: ModelSettingsView["rules"][ModelRole]) => void;
}) {
  const label = () => (props.role === "planning" ? "Planning" : "Build");
  return (
    <fieldset>
      <legend>{label()} permissions</legend>
      <label class="model-checkbox">
        <input
          type="checkbox"
          checked={props.rule.allowOverride}
          disabled={props.busy}
          onChange={(event) =>
            props.onChange({ ...props.rule, allowOverride: event.currentTarget.checked })
          }
        />
        Allow Project and personal overrides
      </label>
      <For each={props.models}>
        {(id) => (
          <label class="model-checkbox">
            <input
              type="checkbox"
              checked={props.rule.models.includes(id)}
              disabled={props.busy}
              onChange={(event) =>
                props.onChange({
                  ...props.rule,
                  models: event.currentTarget.checked
                    ? [...props.rule.models, id]
                    : props.rule.models.filter((model) => model !== id),
                })
              }
            />
            {id}
          </label>
        )}
      </For>
    </fieldset>
  );
}
