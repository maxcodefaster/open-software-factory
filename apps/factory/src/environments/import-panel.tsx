import { Show } from "solid-js";
import { SettingsDialog } from "../ui/settings-dialog";
import type { EnvImportState } from "./settings-state";

type OpenImportState = Extract<EnvImportState, { kind: "open" }>;

export function EnvironmentImportPanel(props: {
  id: string;
  open: boolean;
  state: OpenImportState | undefined;
  canEditDraft: boolean;
  onTextChange(text: string): void;
  onShownChange(shown: boolean): void;
  onPreview(): void;
  onApply(entries: Array<{ name: string; value: string }>): void;
  onClose(): void;
}) {
  const previewEntries = () =>
    props.state?.result.kind === "preview" ? props.state.result.entries : [];
  const errorMessage = () =>
    props.state?.result.kind === "error" ? props.state.result.message : "";
  return (
    <SettingsDialog
      open={props.open && Boolean(props.state)}
      title="Import .env"
      subtitle="Paste KEY=value lines. Values stay masked by default and are added to your draft."
      onClose={props.onClose}
    >
      <Show when={props.state}>
        {(current) => (
          <fieldset
            id={props.id}
            class="environment-import-dialog"
            aria-label="Import environment variables"
            disabled={!props.canEditDraft}
          >
            <label class="control-field">
              Paste .env contents
              <textarea
                ref={(element) =>
                  queueMicrotask(() => {
                    if (element.isConnected) element.focus();
                  })
                }
                aria-label="Paste environment variables"
                rows="5"
                class="environment-protected-value"
                data-masked={current().shown ? "false" : "true"}
                autocomplete="off"
                spellcheck={false}
                value={current().text}
                onInput={(event) => props.onTextChange(event.currentTarget.value)}
              />
            </label>
            <label class="control-check environment-check">
              <input
                type="checkbox"
                checked={current().shown}
                onChange={(event) => props.onShownChange(event.currentTarget.checked)}
              />
              Show pasted text
            </label>
            <Show when={previewEntries().length > 0}>
              <p class="model-settings-note">
                {previewEntries()
                  .map((item) => item.name)
                  .join(", ")}{" "}
                · values hidden
              </p>
            </Show>
            <Show when={errorMessage()}>
              <p role="alert" class="model-settings-error">
                {errorMessage()}
              </p>
            </Show>
            <div class="control-actions environment-inline-actions">
              <button type="button" class="quiet-button" onClick={props.onClose}>
                Cancel import
              </button>
              <button
                type="button"
                class="quiet-button"
                disabled={!current().text.trim()}
                onClick={props.onPreview}
              >
                Preview import
              </button>
              <Show when={previewEntries().length > 0}>
                <button
                  type="button"
                  class="primary-button"
                  onClick={() => props.onApply(previewEntries())}
                >
                  Apply to draft
                </button>
              </Show>
            </div>
          </fieldset>
        )}
      </Show>
    </SettingsDialog>
  );
}
