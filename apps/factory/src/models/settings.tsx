import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import { ProjectModelSettings } from "./project-settings";
import { SystemModelSettings } from "./system-settings";

type ModelScope = "system" | "project" | "personal";

export function ModelSettings(props: {
  active?: boolean;
  systemManager: boolean;
  projectManager: boolean;
  developer?: boolean;
  project: { id: string; name: string } | undefined;
  scope?: ModelScope | undefined;
  onModelsChanged?: (() => Promise<void>) | undefined;
}) {
  const scopes = createMemo(() => {
    const items: Array<{ id: ModelScope; label: string }> = [];
    if (props.systemManager) items.push({ id: "system", label: "Factory defaults" });
    if (props.project && props.projectManager)
      items.push({ id: "project", label: `Project · ${props.project.name}` });
    if (props.project && props.developer !== false)
      items.push({ id: "personal", label: `My overrides · ${props.project.name}` });
    return items;
  });

  const defaultScope = (): ModelScope => {
    if (props.scope && scopes().some((item) => item.id === props.scope)) return props.scope;
    return scopes()[0]?.id ?? "personal";
  };

  const [selectedScope, setSelectedScope] = createSignal<ModelScope>(untrack(defaultScope));

  createEffect(
    () => ({ available: scopes(), requested: props.scope }),
    ({ available, requested }) => {
      if (requested && available.some((item) => item.id === requested)) {
        setSelectedScope(requested);
        return;
      }
      if (!available.some((item) => item.id === untrack(selectedScope))) {
        setSelectedScope(available[0]?.id ?? "personal");
      }
    },
  );

  const activeScope = () => selectedScope();

  const description = () =>
    activeScope() === "system"
      ? "Defaults, API connections, and allowed choices for everyone in Factory."
      : activeScope() === "project"
        ? `Defaults for ${props.project?.name}. Developers can use permitted personal overrides.`
        : "Your model choices for this Project. Unset values follow inherited defaults.";

  return (
    <section class="settings-configuration" aria-label="Agent settings">
      <div class="model-settings-scope-wrap">
        <div class="settings-scope-bar">
          <p class="settings-scope-description">{description()}</p>
          <Show when={scopes().length > 1}>
            <label class="settings-scope-picker">
              Scope
              <select
                aria-label="Models scope"
                value={activeScope()}
                onChange={(event) => setSelectedScope(event.currentTarget.value as ModelScope)}
              >
                <For each={scopes()} keyed={(item) => item.id}>
                  {(item) => <option value={item().id}>{item().label}</option>}
                </For>
              </select>
            </label>
          </Show>
        </div>
      </div>
      <Show
        when={activeScope() === "system" && props.systemManager}
        fallback={
          <Show when={props.project}>
            {(project) => (
              <ProjectModelSettings
                active={props.active ?? true}
                projectID={project().id}
                management={activeScope() === "project"}
              />
            )}
          </Show>
        }
      >
        <SystemModelSettings
          active={props.active ?? true}
          onModelsChanged={props.onModelsChanged}
        />
      </Show>
    </section>
  );
}
