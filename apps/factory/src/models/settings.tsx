import { createEffect, createMemo, createSignal, Show, untrack } from "solid-js";
import {
  SettingsAuthorityBadge,
  type SettingsScopeOption,
  SettingsScopeTabs,
} from "../ui/settings-controls";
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
  const scopes = createMemo((): SettingsScopeOption<ModelScope>[] => {
    const items: SettingsScopeOption<ModelScope>[] = [];
    if (props.systemManager)
      items.push({
        id: "system",
        label: "Factory defaults",
        hint: "Installation-wide defaults and API connections",
      });
    if (props.project && props.projectManager)
      items.push({
        id: "project",
        label: `Project · ${props.project.name}`,
        hint: "Shared defaults for this Project",
      });
    if (props.project && props.developer !== false)
      items.push({
        id: "personal",
        label: "My overrides",
        hint: `Your personal model overrides for ${props.project.name}`,
      });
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

  const authority = () =>
    activeScope() === "system"
      ? {
          label: "Factory admin",
          tone: "system" as const,
          detail: "Changes apply to all Projects unless overridden.",
        }
      : activeScope() === "project"
        ? {
            label: "Project defaults",
            tone: "project" as const,
            detail: `Shared defaults for ${props.project?.name ?? "this Project"}.`,
          }
        : {
            label: "Personal overrides",
            tone: "personal" as const,
            detail: "Only affects your own new work in this Project.",
          };

  return (
    <section class="settings-configuration" aria-label="Agent settings">
      <div class="model-settings-scope-wrap">
        <div class="settings-scope-bar">
          <Show when={scopes().length > 1}>
            <SettingsScopeTabs
              label="Models scope"
              options={scopes()}
              value={activeScope()}
              onChange={(next) => setSelectedScope(next)}
            />
          </Show>
          <div class="settings-scope-bar-controls">
            <SettingsAuthorityBadge
              label={authority().label}
              tone={authority().tone}
              detail={authority().detail}
            />
          </div>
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
