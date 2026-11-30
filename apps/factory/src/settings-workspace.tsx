import { createSignal, For, Loading, lazy, Show, untrack } from "solid-js";
import type { UserProfileSnapshot } from "./access/profile-settings";
import { rememberSettingsReturn } from "./access/settings-return";
import { createWorkspaceNavigation, WorkspaceNavigationToggle } from "./ui/workspace-navigation";
import "./ui/settings-dialog.css";
import "./settings-workspace.css";

const SecuritySettings = lazy(async () => ({
  default: (await import("./access/security-settings")).SecuritySettings,
}));
const AccessSettings = lazy(async () => ({
  default: (await import("./access/settings")).AccessSettings,
}));
const EnvironmentSettings = lazy(async () => ({
  default: (await import("./environments/settings")).EnvironmentSettings,
}));
const ProjectSetupSettings = lazy(async () => ({
  default: (await import("./setup/settings")).ProjectSetupSettings,
}));
const MCPLibrary = lazy(async () => ({ default: (await import("./mcp/library")).MCPLibrary }));
const ModelSettings = lazy(async () => ({
  default: (await import("./models/settings")).ModelSettings,
}));
const SkillLibrary = lazy(async () => ({
  default: (await import("./skills/library")).SkillLibrary,
}));
const MonitoringSettings = lazy(async () => ({
  default: (await import("./monitoring/settings")).MonitoringSettings,
}));
const ReleaseSettings = lazy(async () => ({
  default: (await import("./releases/settings")).ReleaseSettings,
}));
const UsageSettings = lazy(async () => ({
  default: (await import("./usage/settings")).UsageSettings,
}));
const LearningSettings = lazy(async () => ({
  default: (await import("./learning/settings")).LearningSettings,
}));
const RepositoryMirrorSettings = lazy(async () => ({
  default: (await import("./repository-mirrors/settings")).RepositoryMirrorSettings,
}));

type Scope = "personal" | "project" | "system";
type Category =
  | "environment"
  | "monitoring"
  | "releases"
  | "people"
  | "setup"
  | "models"
  | "skills"
  | "mcp"
  | "usage"
  | "limits"
  | "security"
  | "repositories";

export function SettingsWorkspace(props: {
  active?: boolean;
  userID: string;
  userProfile?: UserProfileSnapshot | undefined;
  onProfileSaved?: ((profile: UserProfileSnapshot) => void) | undefined;
  project: { id: string; name: string } | undefined;
  systemManager: boolean;
  projectManager: boolean;
  developer: boolean;
  onModelsChanged?: (() => Promise<void>) | undefined;
  onOpenTicket?: ((id: string, projectId: string) => void) | undefined;
  initialSelection?: { scope: Scope; category: "people" | "security" | "monitoring" } | undefined;
}) {
  let root: HTMLElement | undefined;
  let sidebar: HTMLElement | undefined;
  const navigation = createWorkspaceNavigation({
    root: () => root,
    panel: () => sidebar,
    breakpoint: 760,
    active: () => props.active !== false,
  });
  const initialSelection = untrack<{ scope: Scope; category: Category }>(() => {
    if (props.initialSelection) return props.initialSelection;
    const canSeeModels =
      props.systemManager || (Boolean(props.project) && (props.developer || props.projectManager));
    if (canSeeModels) {
      return {
        scope: props.systemManager ? "system" : "project",
        category: "models",
      };
    }
    if (props.project && props.projectManager) {
      return { scope: "project", category: "people" };
    }
    return { scope: "personal", category: "security" };
  });
  const [selection, select] = createSignal<{ scope: Scope; category: Category }>(initialSelection);
  const [visited, setVisited] = createSignal<ReadonlySet<Category>>(
    new Set([initialSelection.category]),
  );
  function setSelection(next: { scope: Scope; category: Category }) {
    setVisited((previous) =>
      previous.has(next.category) ? previous : new Set([...previous, next.category]),
    );
    select(next);
  }
  const category = () => selection().category;
  const [monitoringSetup, setMonitoringSetup] = createSignal<{
    id: string;
    projectId: string;
    projectName: string;
  }>();
  const [monitoringSource, setMonitoringSource] = createSignal<{
    id: string;
    projectId: string;
    connectionId: string;
  }>();
  const beforeCompanySignIn = () => {
    const current = selection();
    if (current.category !== "people" && current.category !== "security") return;
    rememberSettingsReturn({
      userID: props.userID,
      project: props.project,
      ...current,
      category: current.category,
    });
  };
  const canManage = () => props.projectManager || props.systemManager;
  const canSeeModels = () =>
    props.systemManager || (Boolean(props.project) && (props.developer || props.projectManager));
  const navigationSelection = () =>
    category() === "mcp" && monitoringSetup()
      ? { scope: "project" as const, category: "monitoring" as const }
      : selection();

  const groups = () => [
    {
      id: "ai-tools",
      scope: (props.project ? "project" : props.systemManager ? "system" : "personal") as Scope,
      label: "AI & Agents",
      categories: [
        "skills",
        "mcp",
        ...(canSeeModels() ? (["models"] as Category[]) : []),
        ...(props.project || props.systemManager ? (["usage", "limits"] as Category[]) : []),
      ] as Category[],
    },
    ...(props.project
      ? [
          {
            id: "project",
            scope: "project" as const,
            label: `Project · ${props.project.name}`,
            categories: [
              ...(props.developer || canManage() ? (["environment"] as Category[]) : []),
              "monitoring",
              "releases",
              ...(canManage() ? (["people"] as Category[]) : []),
              ...(props.developer || canManage() ? (["setup"] as Category[]) : []),
            ] as Category[],
          },
        ]
      : []),
    {
      id: "account",
      scope: "personal" as const,
      label: "Account",
      categories: ["security"] as Category[],
    },
    ...(props.systemManager
      ? [
          {
            id: "system",
            scope: "system" as const,
            label: "Administration",
            categories: ["people", "security", "repositories"] as Category[],
          },
        ]
      : []),
  ];

  const label = (value: Category, scope: Scope = selection().scope) =>
    ({
      environment: "Environments",
      monitoring: "Inputs & delivery",
      releases: "Releases",
      people: scope === "system" ? "Accounts" : "Members",
      setup: "Setup",
      models: "Models",
      skills: "Skills",
      mcp: "MCP connections",
      usage: "Self-Learning",
      limits: canManage() ? "Usage & limits" : "My usage",
      security: scope === "system" ? "Company sign-in" : "Profile & security",
      repositories: "Repository mirrors",
    })[value];

  const isCurrentItem = (groupScope: Scope, value: Category) => {
    const active = navigationSelection();
    if (active.category !== value) return false;
    if (value === "people" || value === "security") return active.scope === groupScope;
    return true;
  };

  const scopeCaption = () => {
    const current = selection();
    if (current.category === "skills" || current.category === "mcp") return "";
    if (
      current.category === "models" ||
      current.category === "usage" ||
      current.category === "limits"
    )
      return "";
    if (current.scope === "system") return "Administration";
    if (current.scope === "personal") return "Personal account";
    return props.project?.name ?? "";
  };

  const navigationTitle = () => (
    <h2
      class="settings-navigation-title"
      aria-label={label(navigationSelection().category, navigationSelection().scope)}
    >
      <WorkspaceNavigationToggle
        navigation={navigation}
        label="Choose settings page"
        title={label(navigationSelection().category, navigationSelection().scope)}
      />
    </h2>
  );

  return (
    <section
      ref={root}
      class="settings-workspace workspace-navigation-container"
      aria-label="Settings"
    >
      <div class="settings-layout">
        <nav
          ref={sidebar}
          class="settings-sidebar"
          id={navigation.id}
          data-navigation-open={navigation.open() ? "true" : "false"}
          aria-label="Settings navigation"
        >
          <h2 class="sr-only">Settings</h2>
          <div class="settings-navigation-groups">
            <For each={groups()} keyed={(group) => group.id}>
              {(group) => (
                <section
                  class={group().id === "system" ? "settings-admin-group" : undefined}
                  data-settings-scope={group().id}
                >
                  <h3>{group().label}</h3>
                  <For each={group().categories}>
                    {(value) => (
                      <button
                        type="button"
                        aria-current={isCurrentItem(group().scope, value) ? "page" : undefined}
                        onClick={() => {
                          if (value === "mcp") setMonitoringSetup(undefined);
                          setSelection({ scope: group().scope, category: value });
                          navigation.close(true);
                        }}
                      >
                        {label(value, group().scope)}
                      </button>
                    )}
                  </For>
                </section>
              )}
            </For>
          </div>
        </nav>
        <div
          class="settings-content"
          data-skills={category() === "skills" || category() === "mcp" ? "true" : "false"}
        >
          <Show when={category() !== "environment"}>
            <header
              class="settings-content-heading"
              data-library={category() === "skills" || category() === "mcp" ? "true" : undefined}
              data-inputs={category() === "monitoring" ? "true" : undefined}
            >
              <h2 class="settings-wide-title">{label(category())}</h2>
              {navigationTitle()}
              <Show when={scopeCaption()}>{(caption) => <small>{caption()}</small>}</Show>
            </header>
          </Show>
          <Loading on={category()} fallback={<p role="status">Opening settings…</p>}>
            <Show when={visited().has("repositories") && props.systemManager}>
              <div hidden={category() !== "repositories"}>
                <RepositoryMirrorSettings
                  active={props.active !== false && category() === "repositories"}
                  projectID={props.project?.id}
                />
              </div>
            </Show>
            <Show when={visited().has("models") && canSeeModels()}>
              <div class="settings-configuration-host" hidden={category() !== "models"}>
                <ModelSettings
                  active={props.active !== false && category() === "models"}
                  project={props.project}
                  systemManager={props.systemManager}
                  projectManager={canManage()}
                  developer={props.developer}
                  onModelsChanged={props.onModelsChanged}
                />
              </div>
            </Show>
            <Show when={visited().has("skills")}>
              <div class="settings-configuration-host" hidden={category() !== "skills"}>
                <SkillLibrary
                  navigation={navigationTitle()}
                  projectId={props.project?.id}
                  projectName={props.project?.name}
                  active={props.active !== false && category() === "skills"}
                />
              </div>
            </Show>
            <Show when={visited().has("releases") && props.project}>
              {(project) => (
                <div hidden={category() !== "releases"}>
                  <ReleaseSettings
                    projectID={project().id}
                    active={props.active !== false && category() === "releases"}
                  />
                </div>
              )}
            </Show>
            <Show when={visited().has("mcp")}>
              <div class="settings-configuration-host" hidden={category() !== "mcp"}>
                <MCPLibrary
                  navigation={navigationTitle()}
                  active={props.active !== false && category() === "mcp"}
                  projectId={props.project?.id}
                  projectName={props.project?.name}
                  monitoringSetup={monitoringSetup()}
                  onMonitoringReturn={(connectionId) => {
                    const setup = monitoringSetup();
                    if (setup && setup.projectId === props.project?.id && connectionId)
                      setMonitoringSource({
                        id: crypto.randomUUID(),
                        projectId: setup.projectId,
                        connectionId,
                      });
                    setMonitoringSetup(undefined);
                    setSelection({ scope: "project", category: "monitoring" });
                  }}
                />
              </div>
            </Show>
            <Show when={visited().has("monitoring")}>
              <div class="settings-configuration-host" hidden={category() !== "monitoring"}>
                <MonitoringSettings
                  navigation={navigationTitle()}
                  active={props.active !== false && category() === "monitoring"}
                  project={props.project}
                  sourceRequest={monitoringSource()}
                  onOpenMCP={() => {
                    if (!props.project) return;
                    setMonitoringSetup({
                      id: crypto.randomUUID(),
                      projectId: props.project.id,
                      projectName: props.project.name,
                    });
                    setSelection({ scope: "project", category: "mcp" });
                  }}
                  onOpenTicket={props.onOpenTicket}
                />
              </div>
            </Show>
            <Show when={visited().has("security")}>
              <div hidden={category() !== "security"}>
                <SecuritySettings
                  company={selection().scope === "system"}
                  beforeCompanySignIn={beforeCompanySignIn}
                  profile={props.userProfile}
                  onProfileSaved={props.onProfileSaved}
                />
              </div>
            </Show>
            <Show when={visited().has("usage") && (props.project || props.systemManager)}>
              <div hidden={category() !== "usage"}>
                <LearningSettings
                  project={props.project}
                  systemManager={props.systemManager}
                  onOpenTicket={props.onOpenTicket}
                />
              </div>
            </Show>
            <Show when={visited().has("limits") && (props.project || props.systemManager)}>
              <div hidden={category() !== "limits"}>
                <UsageSettings project={props.project} systemManager={props.systemManager} />
              </div>
            </Show>
            <Show
              when={
                visited().has("environment") && (props.developer || canManage()) && props.project
              }
            >
              {(project) => (
                <div hidden={category() !== "environment"}>
                  <EnvironmentSettings projectID={project().id} navigation={navigationTitle()} />
                </div>
              )}
            </Show>
            <Show
              when={visited().has("setup") && (props.developer || canManage()) && props.project}
            >
              {(project) => (
                <div hidden={category() !== "setup"}>
                  <ProjectSetupSettings
                    projectID={project().id}
                    userID={props.userID}
                    canManage={canManage()}
                  />
                </div>
              )}
            </Show>
            <Show when={visited().has("people") && canManage()}>
              <div hidden={category() !== "people"}>
                <AccessSettings
                  userID={props.userID}
                  project={selection().scope === "project" ? props.project : undefined}
                  systemManager={props.systemManager}
                  beforeCompanySignIn={beforeCompanySignIn}
                />
              </div>
            </Show>
          </Loading>
        </div>
      </div>
    </section>
  );
}
