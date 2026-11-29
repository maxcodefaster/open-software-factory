import { createEffect, createSignal, For, Show, untrack } from "solid-js";
import { emptyResponseSchema, protocolRequest } from "../api-client";
import { plainErrorMessage } from "../command-error";
import { Icon, type IconName } from "../icon";
import type { InboxItem } from "../inbox/contracts";
import { ticketReference } from "../projects/ticket-content";
import { getSignOutDestination } from "../server-functions/access";
import { serverCall } from "../server-functions/result";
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
  space: () => DesktopSpaceKind;
  activeSlots: () => readonly SplitPaneSlot[];
  orchestratorActive: () => boolean;
  needsYouCount: () => number;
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
  openCommandPalette: () => void;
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

export function TopDock(props: { model: TopDockModel }) {
  const model = untrack(() => props.model);
  const [signingOut, setSigningOut] = createSignal(false);
  const [avatarFailed, setAvatarFailed] = createSignal(false);
  const [needsYouOpen, setNeedsYouOpen] = createSignal(false);
  let needsYouControl: HTMLDivElement | undefined;
  const avatarSrc = () =>
    avatarFailed() ? undefined : userAvatarUrl(model.bootstrap.session.user);

  createEffect(needsYouOpen, (isOpen) => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && needsYouControl?.contains(event.target)) return;
      setNeedsYouOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNeedsYouOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  });

  createEffect(
    () => model.needsYouCount(),
    (count) => {
      if (count === 0) setNeedsYouOpen(false);
    },
  );

  function needsYouCta(item: InboxItem): string {
    if (item.target === "review") return "Review →";
    if (item.target === "coding") return "Check build →";
    return "Reply →";
  }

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
    icon: IconName;
    active: () => boolean;
    disabled: () => boolean;
    drag?: DockDragPayload;
    onClick: (beside: boolean) => void;
  }> = [
    {
      id: "home",
      label: "Home",
      icon: "home",
      active: () => model.space() === "board",
      disabled: () => false,
      onClick: () => model.openHome(),
    },
    {
      id: "wiki",
      label: "Wiki",
      icon: "knowledge",
      active: () => model.space() === "wiki",
      disabled: () => !model.selectedProject(),
      drag: { kind: "wiki" },
      onClick: (beside) => model.openWiki(beside),
    },
    {
      id: "ide",
      label: "IDE",
      icon: "ide",
      active: () => model.activeSlots().includes("ide"),
      disabled: () => !model.selectedProject() || !model.canDevelopProject(),
      drag: { kind: "ide" },
      onClick: (beside) => model.openIDE(beside),
    },
    {
      id: "preview",
      label: "Preview",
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
          class="dock-icon-pill dock-orchestrator-button"
          aria-label="Factory Assistant"
          aria-pressed={model.orchestratorActive() ? "true" : "false"}
          data-active={model.orchestratorActive() ? "true" : "false"}
          title="Factory Assistant (⌘J)"
          disabled={!model.selectedProject()}
          draggable="false"
          onClick={() => model.openOrchestrator(true)}
        >
          <Icon name={model.orchestratorActive() ? "agent-panel" : "agent"} />
        </button>

        <div class="top-dock-project" ref={model.projectControlElement}>
          <button
            type="button"
            class="dock-project-trigger"
            aria-label={`${model.selectedProject()?.name ?? "Choose project"}, open project menu`}
            aria-expanded={model.activeMenu() === "project-menu" ? "true" : "false"}
            aria-controls="project-popover"
            data-active={model.activeMenu() === "project-menu" ? "true" : "false"}
            title={model.selectedProject()?.name ?? "Choose project"}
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
              ref={model.projectPopover}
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
                aria-current={app.active() ? "page" : undefined}
                data-active={app.active() ? "true" : "false"}
                disabled={app.disabled()}
                title={
                  app.drag ? `${app.label} (drag to split, ⌥-click to open beside)` : app.label
                }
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
                      title={`${pill().ref} · ${pill().title} (drag to split)`}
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

      {/* Right: Compact Needs-You attention pill + 1-click Settings icon + Avatar menu */}
      <div class="top-dock-right">
        <Show when={model.needsYouCount() > 0}>
          <div class="dock-needs-you-control" ref={needsYouControl}>
            <button
              type="button"
              class="dock-needs-you-trigger"
              aria-label={`${model.needsYouCount()} ${model.needsYouCount() === 1 ? "item needs" : "items need"} your attention`}
              aria-expanded={needsYouOpen() ? "true" : "false"}
              aria-controls="needs-you-popover"
              data-active={needsYouOpen() ? "true" : "false"}
              title="Needs you"
              onClick={() => {
                model.closeMenus();
                setNeedsYouOpen((open) => !open);
              }}
            >
              <span class="dock-needs-you-dot" aria-hidden="true" />
              <span class="dock-needs-you-count">
                {model.needsYouCount() > 99 ? "99+" : model.needsYouCount()}
              </span>
            </button>

            <Show when={needsYouOpen()}>
              <section
                class="floating-menu dock-needs-you-menu"
                id="needs-you-popover"
                aria-label="Needs you"
              >
                <div class="menu-heading">
                  <strong>Needs you</strong>
                  <span class="dock-needs-you-total">{model.needsYouCount()}</span>
                </div>
                <ul class="dock-needs-you-list">
                  <For each={model.needsYouItems().slice(0, 8)} keyed={(item) => item.id}>
                    {(item) => {
                      const ref = () => {
                        const id = item().ticketId;
                        return id ? ticketReference(id) : undefined;
                      };
                      const label = () => item().ticketTitle || item().title;
                      return (
                        <li class="dock-needs-you-row">
                          <button
                            type="button"
                            class="dock-needs-you-open"
                            onClick={(event) => {
                              setNeedsYouOpen(false);
                              model.openNeedsYouItem(item(), event.altKey);
                            }}
                          >
                            <span class="dock-needs-you-row-top">
                              <Show when={ref()}>
                                {(code) => <span class="dock-needs-you-ref">{code()}</span>}
                              </Show>
                              <span class="dock-needs-you-cta">{needsYouCta(item())}</span>
                            </span>
                            <span class="dock-needs-you-title">{label()}</span>
                          </button>
                          <button
                            type="button"
                            class="dock-needs-you-archive"
                            aria-label={`Archive ${label()}`}
                            title="Archive"
                            onClick={(event) => {
                              event.stopPropagation();
                              model.archiveNeedsYouItem(item());
                            }}
                          >
                            <Icon name="archive" />
                          </button>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </section>
            </Show>
          </div>
        </Show>

        <div class="dock-profile-control" ref={model.profileControlElement}>
          <button
            type="button"
            class="dock-avatar-trigger"
            aria-label={
              model.settingsAlertCount() > 0
                ? `Account menu for ${model.bootstrap.session.user.name}, ${model.settingsAlertCount()} alerts`
                : `Account menu for ${model.bootstrap.session.user.name}`
            }
            aria-expanded={model.activeMenu() === "profile-menu" ? "true" : "false"}
            aria-controls="profile-popover"
            data-active={
              model.activeMenu() === "profile-menu" || model.space() === "settings"
                ? "true"
                : "false"
            }
            title={`${model.bootstrap.session.user.name} · Settings (⌘,)`}
            onClick={() => {
              setNeedsYouOpen(false);
              model.toggleMenu("profile-menu");
            }}
          >
            <span class="dock-avatar-circle" aria-hidden="true">
              <Show when={avatarSrc()} fallback={userInitials(model.bootstrap.session.user.name)}>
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
              ref={model.profilePopover}
            >
              <div class="settings-identity">
                <small>Signed in as</small>
                <strong>{model.bootstrap.session.user.name}</strong>
                <span>{model.bootstrap.session.user.email}</span>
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
              </div>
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
