import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { DeliverySettings } from "../delivery/settings";
import { SettingsAuthorityBadge } from "../ui/settings-controls";
import { SettingsDialog } from "../ui/settings-dialog";
import { WorkspaceActionBar } from "../ui/workspace-actions";
import { MonitoringHookEditor } from "./settings-hook-editor";
import { MonitoringHookList } from "./settings-hook-list";
import { MonitoringSecretView } from "./settings-secret-view";
import { createMonitoringSettingsState } from "./settings-state";
import "./settings.css";

export function MonitoringSettings(props: {
  active: boolean;
  project: { id: string; name: string } | undefined;
  onOpenMCP(): void;
  navigation?: JSX.Element;
  sourceRequest?: { id: string; projectId: string; connectionId: string } | undefined;
  onOpenTicket?: ((id: string, projectId: string) => void) | undefined;
}) {
  const state = createMonitoringSettingsState(props);
  const activeSecret = () => {
    const current = state.screen();
    return current.kind === "secret" && props.active && current.projectId === props.project?.id
      ? current
      : undefined;
  };
  const editorOpen = () => props.active && state.screen().kind === "edit";
  const editorTitle = () =>
    state.editState()?.draft.input.expectedVersion ? "Edit input" : "New input";

  return (
    <section
      class="input-settings model-settings-body"
      aria-label="Project inputs"
      aria-busy={state.loading() || state.running() ? "true" : "false"}
    >
      <Show when={state.readError()}>
        <div class="input-message input-error" role="alert">
          <p>{state.readError()}</p>
          <button
            type="button"
            class="workspace-action"
            disabled={state.blocked()}
            onClick={() => void state.load()}
          >
            Retry loading inputs
          </button>
        </div>
      </Show>
      <Show when={state.error() && !editorOpen()}>
        <p class="input-message input-error" role="alert">
          {state.error()}
        </p>
      </Show>
      <Show when={(state.running() || state.notice()) && !editorOpen()}>
        <p class="input-message input-help" role="status">
          {state.running() ? "Saving Input…" : state.notice()}
        </p>
      </Show>
      <Show when={!state.running() && !editorOpen() && state.retryable()}>
        {(operation) => (
          <div class="input-confirmation">
            <p>
              The result is unconfirmed. Retry the same command in {operation().projectName}; do not
              create a replacement.
            </p>
            <button
              type="button"
              class="workspace-action"
              disabled={operation().projectId !== props.project?.id}
              onClick={() => void state.execute(operation())}
            >
              Retry same command
            </button>
          </div>
        )}
      </Show>
      <Show when={state.loading() && !state.view()}>
        <p role="status">Loading inputs…</p>
      </Show>
      <Show when={Boolean(activeSecret())}>
        <MonitoringSecretView secret={activeSecret} state={state} />
      </Show>
      <Show when={!activeSecret()}>
        <Show when={state.view()}>
          {(current) => (
            <header class="input-overview-heading workspace-heading">
              <div class="workspace-heading-title">
                <h2 class="input-wide-title">Inputs &amp; delivery</h2>
                <div class="workspace-action-leading">{props.navigation}</div>
              </div>
              <WorkspaceActionBar label="Input actions">
                <Show when={current().canManage}>
                  <button
                    ref={(element) => {
                      state.refs.addButton = element;
                    }}
                    type="button"
                    class="workspace-action"
                    data-primary="true"
                    disabled={state.blocked()}
                    onClick={() => state.edit()}
                  >
                    Add input
                  </button>
                </Show>
              </WorkspaceActionBar>
              <div class="workspace-heading-meta input-heading-meta">
                <p>Turn external webhooks into grounded Tickets scoped to this Project.</p>
                <SettingsAuthorityBadge
                  label={current().canManage ? "Project manager" : "View only"}
                  tone={current().canManage ? "project" : "readonly"}
                  detail={
                    current().canManage
                      ? "Configure webhooks and review incoming requests."
                      : "Project Manager access required to configure inputs."
                  }
                />
              </div>
            </header>
          )}
        </Show>
        <Show when={state.view()}>
          {(current) => (
            <MonitoringHookList
              active={props.active}
              view={current}
              projectId={props.project?.id}
              state={state}
              onOpenTicket={props.onOpenTicket}
            />
          )}
        </Show>
        <Show when={props.project?.id}>
          {(projectID) => <DeliverySettings projectID={projectID()} active={props.active} />}
        </Show>
      </Show>

      <SettingsDialog
        open={editorOpen()}
        title={editorTitle()}
        subtitle="Give this webhook a task. Factory clarifies incoming requests and prepares requirements automatically."
        wide
        closeDisabled={state.blocked()}
        onClose={() => state.cancelEdit()}
      >
        <MonitoringHookEditor state={state} onOpenMCP={props.onOpenMCP} />
      </SettingsDialog>
    </section>
  );
}
