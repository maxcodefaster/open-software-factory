import { createEffect, createMemo, createSignal, lazy, Show, untrack } from "solid-js";
import { plainErrorMessage } from "../command-error";
import { Icon } from "../icon";
import { ticketReference } from "../projects/ticket-content";
import { WorkspaceSharingBar } from "../workspace/workspace-sharing";
import type { AvailableWorkspace } from "../workspace/workspace-sharing-state";
import {
  loadDeveloperIDEWorkspace,
  loadRuntimeWorkspace,
  prefetchDeveloperWorkspaceChunks,
} from "../workspace-chunks";
import { workspaceTabRuntimeURL } from "../workspace-tabs";
import { browserWarmupEnvironment, scheduleWarmup } from "../workspace-warmup";
import type { SplitPaneSlot } from "./desktop-space-state";
import type { DocumentWindowModel } from "./document-window-model";
import { type RuntimeContextOption, RuntimeContextPicker } from "./runtime-context-picker";
import { WindowHeader } from "./window-header";

const RuntimeWorkspaceTabs = lazy(async () => ({
  default: (await loadRuntimeWorkspace()).RuntimeWorkspaceTabs,
}));
const DeveloperIDEWorkspace = lazy(async () => ({
  default: (await loadDeveloperIDEWorkspace()).DeveloperIDEWorkspace,
}));

function splitChannelLabel(label: string): { channel?: string; title: string } {
  const separator = label.indexOf(" · ");
  if (separator <= 0) return { title: label };
  const channel = label.slice(0, separator).trim();
  const title = label.slice(separator + 3).trim();
  return title ? { channel, title } : { title: label };
}

export function DesktopRuntimePanes(props: {
  model: DocumentWindowModel;
  slotFor: (pane: SplitPaneSlot) => "primary" | "secondary" | undefined;
  paneVisible: (pane: SplitPaneSlot) => boolean;
  isSplit: () => boolean;
  ticketRef: () => string;
  projectName: () => string;
  hasTicketPreview: () => boolean;
  hasTicketIDE: () => boolean;
  onClosePane: (slot: SplitPaneSlot) => void;
  onHeaderContextMenu: (event: MouseEvent, slot: SplitPaneSlot) => void;
}) {
  const doc = untrack(() => props.model);
  const space = () => doc.desktopSpace();

  const [pinnedIDETargetID, setPinnedIDETargetID] = createSignal<string | undefined>();
  const [pinnedPreviewTargetID, setPinnedPreviewTargetID] = createSignal<string | undefined>();
  const [sharedWorkspaces, setSharedWorkspaces] = createSignal<readonly AvailableWorkspace[]>([]);

  // Reset per-pane context pins when switching project or active ticket change.
  createEffect(
    () => [doc.selectedProjectID(), doc.selectedChange()?.id] as const,
    () => {
      setPinnedIDETargetID(undefined);
      setPinnedPreviewTargetID(undefined);
    },
  );

  // Sync per-pane pins when an external action activates an IDE or Preview tab directly.
  createEffect(
    () => [doc.activeWorkspaceTab()?.id, doc.activeWorkspaceTab()?.view] as const,
    ([, view]) => {
      if (view === "ide") setPinnedIDETargetID(undefined);
      if (view === "preview") setPinnedPreviewTargetID(undefined);
    },
  );

  // Follow explicit Ticket-level IDE/Preview actions.
  createEffect(
    () => [space(), doc.ticketArtifactMode()] as const,
    ([currentSpace, artifactMode]) => {
      if (currentSpace !== "ticket") return;
      if (artifactMode === "ide" || artifactMode === "split-ide-preview") {
        setPinnedIDETargetID(undefined);
      }
      if (artifactMode === "preview" || artifactMode === "split-ide-preview") {
        setPinnedPreviewTargetID(undefined);
      }
    },
  );

  const [idleWarm, setIdleWarm] = createSignal(false);
  createEffect(
    () => ({ developer: doc.canDevelopProject(), warm: idleWarm() }),
    ({ developer, warm }) => {
      if (!developer || warm) return;
      return scheduleWarmup({
        prefetch: prefetchDeveloperWorkspaceChunks,
        warm: () => setIdleWarm(true),
        environment: browserWarmupEnvironment(),
      });
    },
  );

  const [ideMounted, setIDEMounted] = createSignal(false);
  createEffect(
    () =>
      props.paneVisible("ide") ||
      doc.workspaceTabs().some((tab) => tab.view === "ide") ||
      (idleWarm() && doc.canDevelopProject()),
    (wanted) => {
      if (wanted) setIDEMounted(true);
    },
  );

  // Unified IDE tab resolution: respects explicit pane context pick, active IDE tab, or Ticket context.
  const resolvedIDETab = createMemo(() => {
    const projectID = doc.selectedProjectID();
    const tabs = doc.workspaceTabs();
    const pinned = pinnedIDETargetID();
    if (pinned) {
      const pinnedTab = tabs.find((tab) => tab.view === "ide" && tab.id === `ide:${pinned}`);
      if (pinnedTab) return pinnedTab;
    }
    const active = doc.activeWorkspaceTab();
    if (active?.view === "ide") return active;
    if (space() === "ticket") {
      const changeID = doc.selectedChange()?.id;
      if (changeID) {
        const ticketTab = tabs.find((tab) => tab.view === "ide" && tab.changeID === changeID);
        if (ticketTab) return ticketTab;
      }
    }
    if (!projectID) return undefined;
    return (
      tabs.find((tab) => tab.id === `ide:personal:${projectID}`) ??
      tabs.find((tab) => tab.view === "ide")
    );
  });

  // Unified Preview tab resolution: respects explicit pane context pick, active Preview tab, or Ticket context.
  const resolvedPreviewTab = createMemo(() => {
    const projectID = doc.selectedProjectID();
    const tabs = doc.workspaceTabs();
    const pinned = pinnedPreviewTargetID();
    if (pinned) {
      const target = doc.previewTargets().find((candidate) => candidate.id === pinned);
      const pinnedTab = tabs.find(
        (tab) =>
          tab.view === "preview" &&
          (tab.id === pinned ||
            tab.id === `preview:${pinned}` ||
            Boolean(
              target?.attemptId &&
                tab.attemptID === target.attemptId &&
                tab.appChannel === target.appChannel,
            )),
      );
      if (pinnedTab) return pinnedTab;
    }
    const active = doc.activeWorkspaceTab();
    if (active?.view === "preview") return active;
    if (space() === "ticket") {
      const target = doc.ticketPreviewTarget(doc.selectedChange()?.id);
      if (target) {
        const ticketPreview = tabs.find(
          (tab) =>
            tab.view === "preview" &&
            (tab.id === `preview:${target.id}` ||
              Boolean(
                target.attemptId &&
                  tab.attemptID === target.attemptId &&
                  tab.appChannel === target.appChannel,
              )),
        );
        if (ticketPreview) return ticketPreview;
      }
    }
    if (!projectID) return undefined;
    return (
      tabs.find(
        (tab) => tab.view === "preview" && tab.id.startsWith(`preview:staging:${projectID}`),
      ) ?? tabs.find((tab) => tab.view === "preview")
    );
  });

  const ideExternalURL = () => {
    const tab = resolvedIDETab();
    return tab ? workspaceTabRuntimeURL(tab) : undefined;
  };
  const previewExternalURL = () => {
    const tab = resolvedPreviewTab();
    return tab ? workspaceTabRuntimeURL(tab) : undefined;
  };

  const selectedIDETargetID = createMemo(() => {
    const tab = resolvedIDETab();
    const targets = doc.ideTargets();
    if (!tab) return targets[0]?.id ?? "";
    const stripped = tab.id.startsWith("ide:") ? tab.id.slice(4) : tab.id;
    const matched =
      targets.find((target) => target.id === stripped) ??
      (tab.changeID ? targets.find((target) => target.changeId === tab.changeID) : undefined) ??
      (tab.workspaceID
        ? targets.find((target) => target.workspaceId === tab.workspaceID)
        : undefined);
    return matched?.id ?? stripped;
  });

  const selectedPreviewTargetID = createMemo(() => {
    const tab = resolvedPreviewTab();
    const targets = doc.previewTargets();
    if (!tab) return targets[0]?.id ?? "";
    const stripped = tab.id.startsWith("preview:") ? tab.id.slice(8) : tab.id;
    const matched =
      targets.find((target) => target.id === stripped) ??
      targets.find(
        (target) =>
          target.attemptId &&
          tab.attemptID === target.attemptId &&
          tab.appChannel === target.appChannel,
      ) ??
      (stripped.startsWith("staging:")
        ? targets.find((target) => target.id.startsWith("staging:"))
        : undefined);
    return matched?.id ?? stripped;
  });

  const ideContextOptions = createMemo<RuntimeContextOption[]>(() => {
    const changes = doc.changes();
    const baseOptions: RuntimeContextOption[] = doc.ideTargets().map((target) => {
      if (!target.changeId) {
        return {
          id: target.id,
          label: "My Workspace",
          triggerLabel: "My Workspace (main)",
          badge: "main",
          detail: target.detail,
          group: "project",
        };
      }
      const change = changes.find((candidate) => candidate.id === target.changeId);
      const ref = change ? ticketReference(change.ticketId) : undefined;
      return {
        id: target.id,
        label: target.label,
        triggerLabel: target.label,
        badge: ref,
        detail: target.detail,
        group: "ticket",
      };
    });
    const knownWorkspaceIDs = new Set(
      doc
        .ideTargets()
        .map((target) => target.workspaceId)
        .filter((id): id is string => Boolean(id)),
    );
    const userID = doc.bootstrap.session.user.id;
    const sharedOptions: RuntimeContextOption[] = sharedWorkspaces()
      .filter((row) => row.ownerID !== userID && !knownWorkspaceIDs.has(row.workspaceID))
      .map((row) => ({
        id: `shared:${row.workspaceID}`,
        label: row.kind === "ticket" ? row.name : `${row.name}'s workspace`,
        triggerLabel: row.kind === "ticket" ? row.name : `${row.name}'s workspace`,
        badge: "shared",
        detail: "Shared source",
        group: "ticket",
      }));
    return [...baseOptions, ...sharedOptions];
  });

  const previewContextOptions = createMemo<RuntimeContextOption[]>(() => {
    const targets = doc.previewTargets();
    const attempts = doc.attempts();
    const changes = doc.changes();
    const stagingCount = targets.filter((target) => target.id.startsWith("staging:")).length;

    return targets.map((target) => {
      if (target.id.startsWith("staging:")) {
        return {
          id: target.id,
          label: stagingCount > 1 ? `Live App · ${target.label}` : "Live App",
          triggerLabel: stagingCount > 1 ? `Live App (main) · ${target.label}` : "Live App (main)",
          badge: "main",
          detail: target.detail,
          group: "project",
        };
      }
      const attempt = target.attemptId
        ? attempts.find((candidate) => candidate.id === target.attemptId)
        : undefined;
      const { channel, title } = splitChannelLabel(target.label);
      const detail = channel ? `${channel} · ${target.detail}` : target.detail;
      if (attempt?.changeId) {
        const change = changes.find((candidate) => candidate.id === attempt.changeId);
        const ref = change ? ticketReference(change.ticketId) : undefined;
        return {
          id: target.id,
          label: title,
          triggerLabel: title,
          badge: ref,
          detail,
          group: "ticket",
        };
      }
      if (attempt?.workspaceKind === "personal") {
        return {
          id: target.id,
          label: "My Workspace",
          triggerLabel: channel ? `My Workspace · ${channel}` : "My Workspace (dev)",
          badge: "dev",
          detail,
          group: "project",
        };
      }
      return {
        id: target.id,
        label: title,
        triggerLabel: target.label,
        detail,
        group: "other",
      };
    });
  });

  const ideFallbackLabel = () => {
    const label = resolvedIDETab()?.label;
    if (!label) return undefined;
    return label.startsWith("IDE · ") ? label.slice(6) : label;
  };

  const previewFallbackLabel = () => {
    const label = resolvedPreviewTab()?.label;
    if (!label) return undefined;
    return label.startsWith("Preview · ") ? label.slice(10) : label;
  };

  function selectIDETarget(targetID: string) {
    if (targetID.startsWith("shared:")) {
      const workspaceID = targetID.slice("shared:".length);
      const shared = sharedWorkspaces().find((row) => row.workspaceID === workspaceID);
      if (!shared) return;
      setPinnedIDETargetID(targetID);
      void doc.openIDETarget(
        {
          id: targetID,
          label: shared.kind === "ticket" ? shared.name : `${shared.name}'s workspace`,
          detail: "Shared source",
          workspaceId: shared.workspaceID,
        },
        { activate: doc.activeWorkspaceTab()?.view === "ide" },
      );
      return;
    }
    const target = doc.ideTargets().find((candidate) => candidate.id === targetID);
    if (!target) return;
    setPinnedIDETargetID(target.id);
    const shouldActivate = doc.activeWorkspaceTab()?.view === "ide";
    void doc.openIDETarget(target, { activate: shouldActivate });
  }

  function selectPreviewTarget(targetID: string) {
    const target = doc.previewTargets().find((candidate) => candidate.id === targetID);
    if (!target) return;
    setPinnedPreviewTargetID(target.id);
    const shouldActivate = doc.activeWorkspaceTab()?.view === "preview";
    void doc.openPreviewTarget(target, { activate: shouldActivate });
  }

  return (
    <>
      {/* Unified IDE Window (Project main + Ticket branches via frosted glass context pill) */}
      <section
        class="tiled-split-pane workspace-window workspace-window-ide"
        data-slot={props.slotFor("ide")}
        aria-label="IDE"
        hidden={!props.paneVisible("ide")}
        inert={!props.paneVisible("ide")}
      >
        <WindowHeader
          slot="ide"
          icon="ide"
          title="IDE"
          leading={
            <Show when={ideContextOptions().length > 0}>
              <RuntimeContextPicker
                ariaLabel="IDE workspace context"
                options={ideContextOptions()}
                selectedID={selectedIDETargetID()}
                fallbackLabel={ideFallbackLabel()}
                singleOptionNote="Active ticket branches appear here automatically."
                onSelect={selectIDETarget}
              />
            </Show>
          }
          actions={
            <>
              <Show when={ideMounted() && props.paneVisible("ide") && doc.canDevelopProject()}>
                <WorkspaceSharingBar
                  compact
                  projectID={doc.selectedProjectID()}
                  workspaceID={resolvedIDETab()?.workspaceID}
                  userID={doc.bootstrap.session.user.id}
                  onAvailableWorkspaces={setSharedWorkspaces}
                  onOpen={(workspace) => {
                    const sharedID = `shared:${workspace.workspaceID}`;
                    setPinnedIDETargetID(sharedID);
                    return doc.openIDETarget(
                      {
                        id: sharedID,
                        label:
                          workspace.kind === "ticket"
                            ? workspace.name
                            : `${workspace.name}'s workspace`,
                        detail: "Shared source",
                        workspaceId: workspace.workspaceID,
                      },
                      { activate: doc.activeWorkspaceTab()?.view === "ide" },
                    );
                  }}
                />
              </Show>
              <Show when={ideExternalURL()}>
                {(url) => (
                  <a
                    class="workspace-action"
                    data-icon-only="true"
                    aria-label="Open IDE in new tab"
                    title="Open in new tab"
                    href={url()}
                    target="_blank"
                    rel="noopener"
                  >
                    <Icon name="external" />
                  </a>
                )}
              </Show>
            </>
          }
          split={props.isSplit()}
          onSwap={doc.swapPanes}
          onClose={() => props.onClosePane("ide")}
          closeLabel="Close IDE"
          onContextMenu={(event) => props.onHeaderContextMenu(event, "ide")}
        />
        <div class="workspace-view-body runtime-pane-body">
          <Show when={ideMounted()}>
            <DeveloperIDEWorkspace
              userID={doc.bootstrap.session.user.id}
              projectID={doc.selectedProjectID()}
              allowed={doc.canDevelopProject()}
              preparingSelection={doc.projectMenuOpen()}
              workspaceID={resolvedIDETab()?.workspaceID}
              preparationFailure={resolvedIDETab()?.preparationFailure}
              onRetrySelection={() => {
                const tab = resolvedIDETab();
                const target = doc.ideTargets().find((item) => `ide:${item.id}` === tab?.id);
                if (target) {
                  setPinnedIDETargetID(target.id);
                  void doc.openIDETarget(target, {
                    activate: doc.activeWorkspaceTab()?.view === "ide",
                  });
                }
              }}
              onStartSelection={async () => {
                const target = doc.ideTargets().find((item) => !item.changeId);
                if (target) {
                  setPinnedIDETargetID(target.id);
                  await doc.openIDETarget(target, {
                    activate: doc.activeWorkspaceTab()?.view === "ide",
                  });
                }
              }}
              active={props.paneVisible("ide")}
              onDevelopmentPreview={(message) => {
                const tabID = doc.openDevelopmentPreview(
                  message.attemptID,
                  message.process,
                  message.label,
                  { activate: false },
                );
                if (!tabID) return;
                setPinnedPreviewTargetID(tabID);
                doc.setSecondaryPane(null);
                doc.setPanesSwapped(false);
                if (space() === "ticket") {
                  doc.setTicketChatOpen(false);
                  doc.setTicketArtifactMode("split-ide-preview");
                } else {
                  doc.setRuntimeSplit("ide-preview");
                }
              }}
              navigation={doc.ideNavigation()}
              onNavigationOutcome={(id, error) => {
                doc.setIDENavigation((current) => (current?.id === id ? undefined : current));
                if (error) doc.setError(plainErrorMessage(error));
              }}
            />
          </Show>
        </div>
      </section>

      {/* Unified Preview Window (Live App main + Ticket branch previews via frosted glass context pill) */}
      <section
        class="tiled-split-pane workspace-window workspace-window-preview"
        data-slot={props.slotFor("preview")}
        aria-label="Preview"
        hidden={!props.paneVisible("preview")}
        inert={!props.paneVisible("preview")}
      >
        <WindowHeader
          slot="preview"
          icon="preview"
          title="Preview"
          leading={
            <Show when={previewContextOptions().length > 0}>
              <RuntimeContextPicker
                ariaLabel="Preview environment context"
                options={previewContextOptions()}
                selectedID={selectedPreviewTargetID()}
                fallbackLabel={previewFallbackLabel()}
                singleOptionNote="Running ticket branch previews appear here automatically."
                onSelect={selectPreviewTarget}
              />
            </Show>
          }
          actions={
            <Show when={previewExternalURL()}>
              {(url) => (
                <a
                  class="workspace-action"
                  data-icon-only="true"
                  aria-label="Open Preview in new tab"
                  title="Open in new tab"
                  href={url()}
                  target="_blank"
                  rel="noopener"
                >
                  <Icon name="external" />
                </a>
              )}
            </Show>
          }
          split={props.isSplit()}
          onSwap={doc.swapPanes}
          onClose={() => props.onClosePane("preview")}
          closeLabel="Close Preview"
          onContextMenu={(event) => props.onHeaderContextMenu(event, "preview")}
        />
        <div class="workspace-view-body runtime-pane-body">
          <RuntimeWorkspaceTabs
            projectID={doc.selectedProjectID() ?? ""}
            tabs={doc.workspaceTabs()}
            activeTabID={props.paneVisible("preview") ? resolvedPreviewTab()?.id : undefined}
            attempts={doc.attempts()}
            previews={doc.appPreviews()}
            pending={doc.pending()}
            userID={doc.bootstrap.session.user.id}
            canDevelop={doc.canDevelopProject()}
            onRetryMainPreview={doc.retryMainPreview}
            onOpenTicket={(changeID) => {
              const change = doc
                .changes()
                .find(
                  (candidate) =>
                    candidate.id === changeID && candidate.projectId === doc.selectedProjectID(),
                );
              if (change) doc.selectTicket(change.ticketId);
            }}
          />
        </div>
      </section>
    </>
  );
}
