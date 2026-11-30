import { createEffect, createSignal, For, Show, untrack } from "solid-js";
import {
  type InheritedModelSettingsView,
  type ModelRole,
  modelRoles,
  type PersonalModelSettings,
  type ProjectModelSettings as ProjectSettings,
} from "#conversation-domain/model-inheritance";
import { plainErrorMessage } from "../command-error";
import {
  getProjectModels,
  savePersonalModels,
  saveProjectModels,
} from "../server-functions/models";
import { serverCall } from "../server-functions/result";
import { SettingsCard } from "../ui/settings-controls";
import { SettingsDialog } from "../ui/settings-dialog";

export function ProjectModelSettings(props: {
  projectID: string;
  management: boolean;
  active?: boolean;
}) {
  const [view, setView] = createSignal<InheritedModelSettingsView>();
  const [project, setProject] = createSignal<ProjectSettings>();
  const [personal, setPersonal] = createSignal<PersonalModelSettings>();
  const [permissionsRole, setPermissionsRole] = createSignal<ModelRole | undefined>();
  const management = () => props.management && view()?.canManageProject === true;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [saved, setSaved] = createSignal(false);
  let disposed = false;
  const dirty = (manage = management()) =>
    JSON.stringify(manage ? project() : personal()) !==
    JSON.stringify(manage ? view()?.project : view()?.personal);
  function publish(value: InheritedModelSettingsView) {
    setView(value);
    setProject(value.project);
    setPersonal(value.personal);
  }
  async function load(projectID = props.projectID) {
    setBusy(true);
    setError("");
    try {
      const value = await serverCall(getProjectModels({ data: [projectID] }));
      if (!disposed && projectID === props.projectID) publish(value);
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
    if (busy() || !view()) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const projectInput = project();
      const personalInput = personal();
      if (!projectInput || !personalInput) return;
      const value = await serverCall(
        management()
          ? saveProjectModels({ data: [props.projectID, projectInput] })
          : savePersonalModels({ data: [props.projectID, personalInput] }),
      );
      if (!disposed) {
        publish(value);
        setSaved(true);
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
  function select(role: ModelRole, id: string | null) {
    if (management())
      setProject((previous) =>
        previous ? { ...previous, [role]: { ...previous[role], modelId: id } } : previous,
      );
    else
      setPersonal((previous) =>
        previous
          ? { ...previous, [role === "planning" ? "planningModelId" : "buildModelId"]: id }
          : previous,
      );
    setSaved(false);
  }
  function selection(role: ModelRole) {
    return management()
      ? project()?.[role].modelId
      : role === "planning"
        ? personal()?.planningModelId
        : personal()?.buildModelId;
  }
  createEffect(
    () => ({ active: props.active, management: props.management, projectID: props.projectID }),
    ({ active, management, projectID }) => {
      // Reopening may refresh a clean form, not subscribe the read to its own result.
      const clean = untrack(
        () => view() && !busy() && !dirty(management && view()?.canManageProject === true),
      );
      if (active && clean) void load(projectID);
    },
  );
  createEffect(
    () => props.projectID,
    (projectID) => {
      disposed = false;
      setView(undefined);
      setPermissionsRole(undefined);
      void load(projectID);
      return () => {
        disposed = true;
      };
    },
  );
  const roleLabel = (role: ModelRole) => (role === "planning" ? "Investigate & Plan" : "Build");
  const allowedFor = (current: InheritedModelSettingsView, role: ModelRole) =>
    management()
      ? current.system.rules[role].models.filter((id) => current.system.models.includes(id))
      : current.effective[role].models;
  const lockedFor = (current: InheritedModelSettingsView, role: ModelRole) =>
    management()
      ? !current.system.rules[role].allowOverride
      : !current.effective[role].allowOverride;

  return (
    <div class="model-settings-body">
      <Show
        when={view()}
        fallback={
          <div class="settings-loading-skeleton" role="status">
            {busy() ? "Loading models…" : "Models could not be loaded."}
          </div>
        }
      >
        {(current) => (
          <>
            <form onSubmit={(event) => void save(event)}>
              <SettingsCard
                title={management() ? "Project model defaults" : "Personal model overrides"}
                description={
                  management()
                    ? "Default models for this Project. Unset values inherit from Factory."
                    : "Your preferred models for new work. Unset values follow inherited defaults."
                }
                footerHint={
                  <span role="status">
                    {saved()
                      ? "Model settings saved."
                      : "Applies to new work; running builds keep their original model."}
                  </span>
                }
                footer={
                  <button type="submit" class="primary-button" disabled={busy() || !dirty()}>
                    {busy() ? "Saving…" : "Save models"}
                  </button>
                }
              >
                <div class="settings-rows">
                  <For each={modelRoles}>
                    {(role) => {
                      const label = () => roleLabel(role);
                      const effective = () =>
                        management() ? current().projectEffective[role] : current().effective[role];
                      const allowed = () => allowedFor(current(), role);
                      const locked = () => lockedFor(current(), role);
                      return (
                        <section
                          class="settings-row model-role-row"
                          aria-label={`${label()} configuration`}
                        >
                          <div class="settings-row-copy">
                            <label for={`${role}-project-model`}>
                              <strong>{label()}</strong>
                            </label>
                            <div class="model-effective">
                              <span>{effective().modelId}</span>
                              <small>
                                ·{" "}
                                {effective().source === "personal"
                                  ? "My selection"
                                  : effective().source === "project"
                                    ? "Project default"
                                    : "Factory default"}
                                {!effective().available ? " · unavailable" : ""}
                              </small>
                            </div>
                            <Show when={locked()}>
                              <small>
                                {management()
                                  ? "Locked by Factory policy"
                                  : effective().lockedReason}
                              </small>
                            </Show>
                            <Show when={effective().ignoredReason}>
                              <small>{effective().ignoredReason}</small>
                            </Show>
                          </div>
                          <div class="settings-row-control model-selection">
                            <select
                              id={`${role}-project-model`}
                              value={selection(role) ?? ""}
                              disabled={busy() || locked()}
                              onChange={(event) => select(role, event.currentTarget.value || null)}
                            >
                              <option value="">Use inherited default</option>
                              <Show
                                when={selection(role) && !allowed().includes(selection(role) ?? "")}
                              >
                                <option value={selection(role) ?? ""}>
                                  {selection(role)} · no longer permitted
                                </option>
                              </Show>
                              <For each={allowed()}>{(id) => <option value={id}>{id}</option>}</For>
                            </select>
                            <button
                              type="button"
                              class="quiet-button"
                              disabled={busy() || selection(role) == null}
                              onClick={() => select(role, null)}
                              aria-label={`Reset ${label()}`}
                            >
                              Reset
                            </button>
                            <Show when={management()}>
                              <button
                                type="button"
                                class="quiet-button"
                                disabled={busy()}
                                onClick={() => setPermissionsRole(role)}
                              >
                                Permissions
                              </button>
                            </Show>
                          </div>
                        </section>
                      );
                    }}
                  </For>
                </div>
              </SettingsCard>
            </form>

            <SettingsDialog
              open={props.active !== false && Boolean(permissionsRole()) && management()}
              title={(() => {
                const role = permissionsRole();
                return role ? `${roleLabel(role)} permissions` : "Permissions";
              })()}
              subtitle="Choose which models developers in this project can select. Click Save models to save changes."
              onClose={() => setPermissionsRole(undefined)}
              footer={
                <button
                  type="button"
                  class="primary-button"
                  onClick={() => setPermissionsRole(undefined)}
                >
                  Apply to draft
                </button>
              }
            >
              <Show when={permissionsRole()}>
                {(role) => {
                  const allowed = () => allowedFor(current(), role());
                  const locked = () => lockedFor(current(), role());
                  return (
                    <div class="model-policy">
                      <label class="model-checkbox">
                        <input
                          type="checkbox"
                          checked={project()?.[role()].allowOverride !== false}
                          disabled={busy() || locked()}
                          onChange={(event) => {
                            const allowOverride = event.currentTarget.checked ? null : false;
                            setProject((previous) =>
                              previous
                                ? { ...previous, [role()]: { ...previous[role()], allowOverride } }
                                : previous,
                            );
                            setSaved(false);
                          }}
                        />
                        Allow personal overrides
                      </label>
                      <fieldset>
                        <legend>Permitted models</legend>
                        <For each={allowed()}>
                          {(id) => (
                            <label class="model-checkbox">
                              <input
                                type="checkbox"
                                disabled={busy()}
                                checked={project()?.[role()].models?.includes(id) ?? true}
                                onChange={(event) => {
                                  const checked = event.currentTarget.checked;
                                  setProject((previous) => {
                                    if (!previous) return previous;
                                    const ids = previous[role()].models ?? allowed();
                                    return {
                                      ...previous,
                                      [role()]: {
                                        ...previous[role()],
                                        models: checked
                                          ? [...new Set([...ids, id])]
                                          : ids.filter((model) => model !== id),
                                      },
                                    };
                                  });
                                  setSaved(false);
                                }}
                              />
                              {id}
                            </label>
                          )}
                        </For>
                      </fieldset>
                      <button
                        type="button"
                        class="quiet-button"
                        disabled={busy()}
                        onClick={() => {
                          setProject((previous) =>
                            previous
                              ? {
                                  ...previous,
                                  [role()]: { modelId: null, models: null, allowOverride: null },
                                }
                              : previous,
                          );
                          setSaved(false);
                        }}
                      >
                        Reset {roleLabel(role())} rules to Factory defaults
                      </button>
                    </div>
                  );
                }}
              </Show>
            </SettingsDialog>
          </>
        )}
      </Show>
      <Show when={error()}>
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
