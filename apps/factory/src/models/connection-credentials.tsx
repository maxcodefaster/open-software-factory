import { For, Show } from "solid-js";
import {
  type ModelConnectionView,
  type ModelProvider,
  modelProvider,
} from "#conversation-domain/model-connection";
import { SettingsCard } from "../ui/settings-controls";
import { SettingsDialog } from "../ui/settings-dialog";
import {
  type Catalogue,
  type ConnectionFormState,
  connectionLabel,
  isConnectionFormLocked,
} from "./connection-state";

type ActiveFormState = Extract<ConnectionFormState, { kind: "editing" | "saving" }>;

export function ModelConnectionCredentials(props: {
  active?: boolean;
  data: Catalogue;
  form: ConnectionFormState;
  saveError?: string;
  disabled: boolean;
  onAdd(): void;
  onEdit(connection: ModelConnectionView): void;
  onCancel(): void;
  onProviderChange(provider: ModelProvider): void;
  onKeyChange(value: string): void;
  onEndpointChange(value: string): void;
  onSubmit(event: SubmitEvent): void;
}) {
  const locked = () => props.disabled || isConnectionFormLocked(props.form);
  const activeForm = (): ActiveFormState | undefined =>
    props.form.kind === "viewing" ? undefined : props.form;
  const savedNotice = () => props.form.kind === "viewing" && props.form.saved;
  const configuredConnections = () => props.data.connections.filter((entry) => entry.configured);

  return (
    <SettingsCard
      title="API connections"
      description="Keys encrypted in OpenBao. Saved keys are never shown here."
      class="model-credentials"
      ariaLabel="API connections"
      footerHint={
        <Show when={savedNotice()}>
          <span role="status">
            Connection encrypted in OpenBao. Choose it above and click Save &amp; check.
          </span>
        </Show>
      }
      footer={
        <button type="button" class="quiet-button" disabled={locked()} onClick={props.onAdd}>
          Add connection
        </button>
      }
    >
      <Show
        when={configuredConnections().length}
        fallback={<p class="model-settings-note">No saved API connections yet.</p>}
      >
        <div class="settings-rows">
          <For each={configuredConnections()}>
            {(entry) => (
              <div class="settings-row model-credential-row">
                <div class="settings-row-copy">
                  <strong>{connectionLabel(entry)}</strong>
                  <small>Encrypted in OpenBao · v{entry.version}</small>
                </div>
                <div class="settings-row-control">
                  <button
                    type="button"
                    class="quiet-button"
                    disabled={locked()}
                    aria-label={`Update key for ${connectionLabel(entry)}`}
                    onClick={() => props.onEdit(entry)}
                  >
                    Update key
                  </button>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>

      <SettingsDialog
        open={props.active !== false && Boolean(activeForm())}
        title={activeForm()?.target ? "Update connection key" : "Add connection"}
        subtitle="Keys are encrypted in OpenBao and never shown after saving."
        closeDisabled={props.form.kind === "saving"}
        onClose={props.onCancel}
      >
        <Show when={activeForm()}>
          {(form) => (
            <form class="model-credential-form" onSubmit={props.onSubmit}>
              <Show when={form().target}>
                {(entry) => (
                  <p class="model-settings-note">
                    Replacing the key for {connectionLabel(entry())}.
                  </p>
                )}
              </Show>
              <div class="model-role">
                <label for="connection-provider">Provider</label>
                <select
                  id="connection-provider"
                  value={form().provider}
                  disabled={locked() || Boolean(form().target)}
                  onChange={(event) =>
                    props.onProviderChange(modelProvider.parse(event.currentTarget.value))
                  }
                >
                  <For each={props.data.providers}>
                    {(entry) => <option value={entry.provider}>{entry.label}</option>}
                  </For>
                </select>
              </div>
              <div class="model-role">
                <label for="connection-key">API key</label>
                <input
                  id="connection-key"
                  type="password"
                  autocomplete="new-password"
                  spellcheck={false}
                  value={form().apiKey}
                  disabled={locked()}
                  placeholder={form().target ? "Enter a replacement key" : "Provider API key"}
                  onInput={(event) => props.onKeyChange(event.currentTarget.value)}
                />
              </div>
              <div class="model-role">
                <label for="connection-endpoint">Approved HTTPS endpoint (optional)</label>
                <input
                  id="connection-endpoint"
                  type="url"
                  value={form().endpoint}
                  disabled={locked()}
                  placeholder="Use the provider's default endpoint (or custom / Azure URL)"
                  onInput={(event) => props.onEndpointChange(event.currentTarget.value)}
                />
              </div>
              <Show when={props.saveError}>
                <p role="alert" class="model-settings-error">
                  {props.saveError}
                </p>
              </Show>
              <footer class="model-settings-actions">
                <div class="control-actions">
                  <button
                    type="button"
                    class="quiet-button"
                    disabled={props.form.kind === "saving"}
                    onClick={props.onCancel}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class="primary-button"
                    disabled={props.disabled || (!form().apiKey.trim() && !form().pendingSave)}
                  >
                    {form().kind === "saving"
                      ? "Saving…"
                      : form().pendingSave
                        ? "Retry same save"
                        : "Save connection"}
                  </button>
                </div>
              </footer>
            </form>
          )}
        </Show>
      </SettingsDialog>
    </SettingsCard>
  );
}
