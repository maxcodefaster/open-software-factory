import { createEffect, createSignal, For, Show, untrack } from "solid-js";
import type { DesktopBackgroundKey } from "#interface-domain/background";
import type { UserProfileSnapshot } from "../access/profile-settings";
import { emptyResponseSchema, protocolRequest } from "../api-client";
import { desktopBackgrounds } from "../artworks";
import { plainErrorMessage } from "../command-error";
import { Icon, type IconName } from "../icon";
import type { InboxItem } from "../inbox/contracts";
import { ticketReference } from "../projects/ticket-content";
import { getSignOutDestination } from "../server-functions/access";
import { serverCall } from "../server-functions/result";
import { setThemePreference, type ThemePreference, themePreference } from "../theme";
import type { DesktopProject, FactoryDesktopProps } from "./contracts";
import type { DesktopSpaceKind, SplitPaneSlot } from "./desktop-space-state";
import type { DesktopMenuOverlay } from "./window-state-machine";
import "./top-dock.css";

export type DockDragPayload =
  | { kind: "orchestrator" }
  | { kind: "wiki" }
  | { kind: "ide" }
  | { kind: "preview" }
  | { kind: "ticket"; ticketID: string }
  | { kind: "pane"; slot: SplitPaneSlot };

export const DOCK_DRAG_MIME = "application/x-factory-dock-item";

export function writeDockDragPayload(event: DragEvent, payload: DockDragPayload) {
  if (!event.dataTransfer) return;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData(DOCK_DRAG_MIME, JSON.stringify(payload));
  event.dataTransfer.setData("text/plain", payload.kind);
}

export function readDockDragPayload(event: DragEvent): DockDragPayload | undefined {
  const raw = event.dataTransfer?.getData(DOCK_DRAG_MIME);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as DockDragPayload;
  } catch {
    return undefined;
  }
}

export interface OpenTicketPill {
  id: string;
  ticketID: string;
  ref: string;
  title: string;
  active: boolean;
}

export interface TopDockModel {
  bootstrap: FactoryDesktopProps;
  userProfile?: (() => UserProfileSnapshot) | undefined;
  space: () => DesktopSpaceKind;
  activeSlots: () => readonly SplitPaneSlot[];
  orchestratorActive: () => boolean;
  needsYouCount: () => number;
  runningBuildCount?: () => number;
  needsYouItems: () => readonly InboxItem[];
  openNeedsYouItem: (item: InboxItem, beside?: boolean) => void;
  archiveNeedsYouItem: (item: InboxItem) => void;
  settingsAlertCount: () => number;
  selectedProject: () => DesktopProject | undefined;
  selectedProjectID: () => string | undefined;
  projects: () => readonly DesktopProject[];
  filteredProjects: () => readonly DesktopProject[];
  projectSearchQuery: () => string;
  setProjectSearchQuery: (value: string) => void;
  setPreloadProjectID: (id: string | undefined) => void;
  selectProject: (projectID: string) => void;
  openCreateProject: () => void;
  canCreateProject: () => boolean;
  canDevelopProject: () => boolean;
  hasLiveApp: () => boolean;
  activeMenu: () => DesktopMenuOverlay;
  toggleMenu: (menu: Exclude<DesktopMenuOverlay, "none">) => void;
  closeMenus: () => void;
  projectControlElement: HTMLDivElement | undefined;
  projectPopover: HTMLElement | undefined;
  profileControlElement: HTMLDivElement | undefined;
  profilePopover: HTMLElement | undefined;
  openTicketPills: () => readonly OpenTicketPill[];
  openHome: () => void;
  openOrchestrator: (beside?: boolean) => void;
  openWiki: (beside?: boolean) => void;
  openIDE: (beside?: boolean) => void;
  openPreview: (beside?: boolean) => void;
  openTicketPill: (ticketID: string, beside?: boolean) => void;
  closeTicketPill: (ticketID: string) => void;
  openSettings: (selection?: {
    scope: "personal" | "project" | "system";
    category: "people" | "security" | "monitoring";
  }) => void;
  openShortcuts?: () => void;
  canManageProject?: () => boolean;
  backgroundSaves?: () => Record<string, boolean>;
  desktopBackgroundKey?: () => DesktopBackgroundKey;
  chooseDesktopBackground?: (key: DesktopBackgroundKey) => Promise<void>;
  setError: (message: string) => void;
}

function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return (parts[0] ?? "?").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts.at(-1)?.[0] ?? ""}`.toUpperCase();
}

function userAvatarUrl(user: FactoryDesktopProps["session"]["user"]): string | undefined {
  const candidate = user as { image?: unknown; avatarUrl?: unknown };
  const raw =
    typeof candidate.image === "string"
      ? candidate.image
      : typeof candidate.avatarUrl === "string"
        ? candidate.avatarUrl
        : undefined;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

export function TopDock(props: {
  model: TopDockModel;
  onOpenShortcuts?: (() => void) | undefined;
}) {
  const model = untrack(() => props.model);
  const [signingOut, setSigningOut] = createSignal(false);
  const [avatarFailed, setAvatarFailed] = createSignal(false);
  const [hoveredBackground, setHoveredBackground] = createSignal<DesktopBackgroundKey>();
  const currentUser = () => model.userProfile?.() ?? model.bootstrap.session.user;
  const activeBackground = () => {
    const key = hoveredBackground() ?? model.desktopBackgroundKey?.() ?? desktopBackgrounds[0]?.key;
    return desktopBackgrounds.find((item) => item.key === key) ?? desktopBackgrounds[0];
  };
  const savingBackground = () =>
    Boolean(model.backgroundSaves?.()[model.selectedProjectID() ?? ""]);
  const rawAvatarSrc = () => userAvatarUrl(currentUser());
  createEffect(rawAvatarSrc, () => {
    setAvatarFailed(false);
  });
  const avatarSrc = () => (avatarFailed() ? undefined : rawAvatarSrc());

  async function signOut() {
    if (signingOut()) return;
    setSigningOut(true);
    try {
      const destination = await serverCall(getSignOutDestination({ data: [] }));
      await protocolRequest(emptyResponseSchema, "/api/auth/sign-out", { method: "POST" });
      if (destination.forgeLogoutURL) location.assign(destination.forgeLogoutURL);
      else location.reload();
    } catch (cause) {
      model.setError(
        cause instanceof Error ? plainErrorMessage(cause.message) : "Could not sign out.",
      );
      setSigningOut(false);
    }
  }

  const dockApps: ReadonlyArray<{
    id: "home" | "wiki" | "ide" | "preview";
    label: string;
    tooltip: string;
    kbd: string;
    icon: IconName;
    active: () => boolean;
    disabled: () => boolean;
    drag?: DockDragPayload;
    onClick: (beside: boolean) => void;
  }> = [
    {
      id: "home",
      label: "Home",
      tooltip: "Home board",
      kbd: "G,H",
      icon: "home",
      active: () => model.space() === "board",
      disabled: () => false,
      onClick: () => model.openHome(),
    },
    {
      id: "wiki",
      label: "Wiki",
      tooltip: "Wiki (⌥-click to split)",
      kbd: "G,W",
      icon: "knowledge",
      active: () => model.space() === "wiki",
      disabled: () => !model.selectedProject(),
      drag: { kind: "wiki" },
      onClick: (beside) => model.openWiki(beside),
    },
    {
      id: "ide",
      label: "IDE",
      tooltip: "IDE (⌥-click to split)",
      kbd: "G,I",
      icon: "ide",
      active: () => model.activeSlots().includes("ide"),
      disabled: () => !model.selectedProject() || !model.canDevelopProject(),
      drag: { kind: "ide" },
      onClick: (beside) => model.openIDE(beside),
    },
    {
      id: "preview",
      label: "Preview",
      tooltip: "Preview (⌥-click to split)",
      kbd: "G,P",
      icon: "preview",
      active: () => model.activeSlots().includes("preview"),
      disabled: () => !model.selectedProject() || !model.hasLiveApp(),
      drag: { kind: "preview" },
      onClick: (beside) => model.openPreview(beside),
    },
  ];

  return (
    <header class="top-dock-bar">
      {/* Left: Personal Orchestrator sparkle icon + Project Switcher */}
      <div class="top-dock-left">
        <button
          type="button"
          class={`dock-icon-pill dock-orchestrator-button${model.needsYouCount() > 0 ? " has-attention" : ""}`}
          aria-label={
            model.needsYouCount() > 0
              ? `Factory Assistant, ${model.needsYouCount()} ${model.needsYouCount() === 1 ? "item needs" : "items need"} your attention`
              : "Factory Assistant"
          }
          aria-pressed={model.orchestratorActive() ? "true" : "false"}
          data-active={model.orchestratorActive() ? "true" : "false"}
          data-tip={
            model.needsYouCount() > 0
              ? `Orchestrator · ${model.needsYouCount()} waiting`
              : model.orchestratorActive()
                ? "Hide Orchestrator"
                : "Open Orchestrator"
          }
          data-tip-kbd="⌘J"
          data-tip-speed={model.needsYouCount() > 0 ? "quick" : "normal"}
          disabled={!model.selectedProject()}
          draggable="false"
          onClick={() => model.openOrchestrator(true)}
        >
          <Icon name={model.orchestratorActive() ? "agent-panel" : "agent"} />
          <Show
            when={model.needsYouCount() > 0}
            fallback={
              <Show when={(model.runningBuildCount?.() ?? 0) > 0}>
                <span class="dock-orchestrator-live" aria-hidden="true" />
              </Show>
            }
          >
            <span class="dock-orchestrator-badge" aria-hidden="true">
              {model.needsYouCount() > 99 ? "99+" : model.needsYouCount()}
            </span>
          </Show>
        </button>

        <div
          class="top-dock-project"
          ref={(element) => {
            model.projectControlElement = element;
          }}
        >
          <button
            type="button"
            class="dock-project-trigger"
            aria-label={`${model.selectedProject()?.name ?? "Choose project"}, open project menu`}
            aria-expanded={model.activeMenu() === "project-menu" ? "true" : "false"}
            aria-controls="project-popover"
            data-active={model.activeMenu() === "project-menu" ? "true" : "false"}
            data-tip="Switch project"
            onClick={() => model.toggleMenu("project-menu")}
          >
            <span class="dock-project-name">
              {model.selectedProject()?.name ?? "Choose project"}
            </span>
            <Icon name="chevron" />
          </button>

          <Show when={model.activeMenu() === "project-menu"}>
            <section
              class="floating-menu dock-project-menu"
              id="project-popover"
              aria-label="Projects"
              ref={(element) => {
                model.projectPopover = element;
              }}
            >
              <div class="menu-heading">
                <strong>Projects</strong>
                <Show when={model.canCreateProject()}>
                  <button
                    type="button"
                    class="quiet-button"
                    onClick={() => {
                      model.closeMenus();
                      model.openCreateProject();
                    }}
                  >
                    Create project
                  </button>
                </Show>
              </div>
              <Show when={model.projects().length > 6}>
                <div class="project-search">
                  <input
                    type="search"
                    data-popover-search
                    aria-label="Search projects"
                    placeholder="Find a project"
                    value={model.projectSearchQuery()}
                    onInput={(event) => model.setProjectSearchQuery(event.currentTarget.value)}
                  />
                </div>
              </Show>
              <div class="project-list">
                <Show when={!model.filteredProjects().length}>
                  <p class="project-list-empty" role="status">
                    {model.projectSearchQuery().trim()
                      ? `No Project matches "${model.projectSearchQuery().trim()}".`
                      : "No Projects yet."}
                  </p>
                </Show>
                <For each={model.filteredProjects()} keyed={(project) => project.id}>
                  {(project) => (
                    <article
                      class={
                        model.selectedProjectID() === project().id
                          ? "project-row selected"
                          : "project-row"
                      }
                    >
                      <button
                        type="button"
                        class="project-choice"
                        data-popover-option
                        aria-current={
                          model.selectedProjectID() === project().id ? "true" : undefined
                        }
                        onPointerEnter={() => model.setPreloadProjectID(project().id)}
                        onFocus={() => model.setPreloadProjectID(project().id)}
                        onClick={() => {
                          model.closeMenus();
                          model.selectProject(project().id);
                        }}
                      >
                        <span>
                          <strong>{project().name}</strong>
                          <small>{project().slug}</small>
                        </span>
                        <Show when={model.selectedProjectID() === project().id}>
                          <span class="selection-dot" />
                        </Show>
                      </button>
                    </article>
                  )}
                </For>
              </div>
            </section>
          </Show>
        </div>
      </div>

      {/* Center: Floating Glass macOS-style App Dock + Active Ticket Pills */}
      <nav class="top-dock-center" aria-label="Workspace dock">
        <div class="top-dock-pill">
          <For each={dockApps}>
            {(app) => (
              <button
                type="button"
                class="dock-app-item"
                aria-label={app.label}
                aria-current={app.active() ? "page" : undefined}
                data-active={app.active() ? "true" : "false"}
                disabled={app.disabled()}
                data-tip={app.tooltip}
                data-tip-kbd={app.kbd}
                draggable={app.drag && !app.disabled() ? "true" : "false"}
                onDragStart={(event) => {
                  if (app.drag) writeDockDragPayload(event, app.drag);
                }}
                onClick={(event) => app.onClick(event.altKey)}
              >
                <Icon name={app.icon} />
                <span class="dock-app-label">{app.label}</span>
              </button>
            )}
          </For>

          <Show when={model.openTicketPills().length > 0}>
            <span class="dock-divider" aria-hidden="true" />
            <div class="dock-ticket-pills">
              <For each={model.openTicketPills()} keyed={(pill) => pill.id}>
                {(pill) => (
                  <div class="dock-ticket-pill" data-active={pill().active ? "true" : "false"}>
                    <button
                      type="button"
                      class="dock-ticket-pill-open"
                      draggable="true"
                      onDragStart={(event) =>
                        writeDockDragPayload(event, { kind: "ticket", ticketID: pill().ticketID })
                      }
                      data-tip={`${pill().ref} · ${pill().title}`}
                      aria-current={pill().active ? "page" : undefined}
                      onClick={(event) => model.openTicketPill(pill().ticketID, event.altKey)}
                    >
                      <Icon name="ticket" />
                      <span class="dock-ticket-ref">
                        {pill().ref || ticketReference(pill().ticketID)}
                      </span>
                    </button>
                    <button
                      type="button"
                      class="dock-ticket-pill-close"
                      aria-label={`Close ${pill().ref}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        model.closeTicketPill(pill().ticketID);
                      }}
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </div>
      </nav>

      {/* Right: Calm Avatar menu only — Needs You lives in the unified Orchestrator Chat */}
      <div class="top-dock-right">
        <div
          class="dock-profile-control"
          ref={(element) => {
            model.profileControlElement = element;
          }}
        >
          <button
            type="button"
            class="dock-avatar-trigger"
            aria-label={
              model.settingsAlertCount() > 0
                ? `Account menu for ${currentUser().name}, ${model.settingsAlertCount()} alerts`
                : `Account menu for ${currentUser().name}`
            }
            aria-expanded={model.activeMenu() === "profile-menu" ? "true" : "false"}
            aria-controls="profile-popover"
            data-active={
              model.activeMenu() === "profile-menu" || model.space() === "settings"
                ? "true"
                : "false"
            }
            data-tip={currentUser().name}
            data-tip-kbd="⌘,"
            onClick={() => {
              model.toggleMenu("profile-menu");
            }}
          >
            <span class="dock-avatar-circle" aria-hidden="true">
              <Show when={avatarSrc()} fallback={userInitials(currentUser().name)}>
                {(src) => (
                  <img
                    class="dock-avatar-image"
                    src={src()}
                    alt=""
                    referrerpolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                  />
                )}
              </Show>
            </span>
            <Show when={model.settingsAlertCount() > 0}>
              <span class="dock-alert-dot" aria-hidden="true" />
            </Show>
          </button>

          <Show when={model.activeMenu() === "profile-menu"}>
            <section
              class="floating-menu dock-account-menu"
              id="profile-popover"
              aria-label="Account"
              ref={(element) => {
                model.profilePopover = element;
              }}
            >
              <div class="settings-identity">
                <small>Signed in as</small>
                <strong>{currentUser().name}</strong>
                <span>{currentUser().email}</span>
              </div>
              <div class="dock-account-links">
                <button
                  type="button"
                  class="dock-account-item"
                  onClick={() => {
                    model.closeMenus();
                    model.openSettings(
                      model.settingsAlertCount() > 0
                        ? { scope: "project", category: "monitoring" }
                        : undefined,
                    );
                  }}
                >
                  <Icon name="settings" />
                  <span class="dock-account-label">Settings</span>
                  <Show
                    when={model.settingsAlertCount() > 0}
                    fallback={<kbd class="dock-account-kbd">⌘,</kbd>}
                  >
                    <span class="dock-attention-badge">{model.settingsAlertCount()}</span>
                  </Show>
                </button>
                <Show when={props.onOpenShortcuts ?? model.openShortcuts}>
                  {(openShortcuts) => (
                    <button
                      type="button"
                      class="dock-account-item"
                      onClick={() => {
                        model.closeMenus();
                        openShortcuts()();
                      }}
                    >
                      <Icon name="search" />
                      <span class="dock-account-label">Keyboard shortcuts</span>
                      <kbd class="dock-account-kbd">?</kbd>
                    </button>
                  )}
                </Show>
              </div>
              <fieldset class="dock-appearance-section" aria-label="Appearance">
                <legend>Appearance</legend>
                <div class="dock-appearance-segmented">
                  <For
                    each={
                      [
                        { id: "system", label: "System" },
                        { id: "light", label: "Light" },
                        { id: "dark", label: "Dark" },
                      ] as readonly { id: ThemePreference; label: string }[]
                    }
                  >
                    {(option) => (
                      <button
                        type="button"
                        class="dock-appearance-option"
                        aria-pressed={themePreference() === option.id ? "true" : "false"}
                        onClick={() => setThemePreference(option.id)}
                      >
                        {option.label}
                      </button>
                    )}
                  </For>
                </div>
              </fieldset>
              <Show
                when={
                  model.selectedProject() &&
                  model.desktopBackgroundKey &&
                  model.chooseDesktopBackground
                }
              >
                <fieldset
                  class="dock-wallpaper-section"
                  aria-label="Project background"
                  aria-busy={savingBackground() ? "true" : "false"}
                  onPointerLeave={() => setHoveredBackground(undefined)}
                >
                  <div class="dock-wallpaper-header">
                    <legend>Wallpaper</legend>
                    <Show
                      when={savingBackground()}
                      fallback={
                        <Show when={model.canManageProject && !model.canManageProject()}>
                          <small class="dock-wallpaper-lock">Managers only</small>
                        </Show>
                      }
                    >
                      <small class="dock-wallpaper-lock" role="status">
                        Saving…
                      </small>
                    </Show>
                  </div>
                  <div class="dock-wallpaper-grid">
                    <For each={desktopBackgrounds}>
                      {(background) => {
                        const selected = () => model.desktopBackgroundKey?.() === background.key;
                        const canManage = () => model.canManageProject?.() ?? true;
                        return (
                          <button
                            type="button"
                            class="dock-wallpaper-swatch"
                            aria-label={`${background.title} by ${background.artist}`}
                            aria-pressed={selected() ? "true" : "false"}
                            data-selected={selected() ? "true" : "false"}
                            title={`${background.title} — ${background.artist} (${background.date})`}
                            disabled={!canManage()}
                            aria-disabled={savingBackground() ? "true" : undefined}
                            onPointerEnter={() => setHoveredBackground(background.key)}
                            onFocus={() => setHoveredBackground(background.key)}
                            onBlur={() => setHoveredBackground(undefined)}
                            onClick={() => void model.chooseDesktopBackground?.(background.key)}
                          >
                            <img src={background.image} alt="" loading="lazy" />
                            <Show when={selected()}>
                              <span class="dock-wallpaper-check" aria-hidden="true">
                                ✓
                              </span>
                            </Show>
                          </button>
                        );
                      }}
                    </For>
                  </div>
                  <Show when={activeBackground()}>
                    {(bg) => (
                      <p class="dock-wallpaper-caption">
                        <strong>{bg().title}</strong> · {bg().artist}
                      </p>
                    )}
                  </Show>
                </fieldset>
              </Show>
              <button
                type="button"
                class="dock-signout-button"
                disabled={signingOut()}
                onClick={() => void signOut()}
              >
                {signingOut() ? "Signing out…" : "Sign out"}
              </button>
            </section>
          </Show>
        </div>
      </div>
    </header>
  );
}
