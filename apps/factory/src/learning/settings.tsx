import { createEffect, createMemo, createSignal, Show, untrack } from "solid-js";
import type { LearningView } from "#conversation-domain/learning";
import { APIRequestError } from "../api-client";
import { plainErrorMessage } from "../command-error";
import {
  decideLearning,
  getLearning,
  reviewLearningNow,
  rollbackLearning,
  saveLearning,
} from "../server-functions/learning";
import { serverCall } from "../server-functions/result";
import {
  SettingsAuthorityBadge,
  type SettingsScopeOption,
  SettingsScopeTabs,
} from "../ui/settings-controls";
import { LearningDashboard } from "./dashboard";

type InsightsScope = "project" | "personal" | "system";

export function LearningSettings(props: {
  projectID?: string | undefined;
  project?: { id: string; name: string } | undefined;
  systemManager?: boolean | undefined;
  onOpenTicket?: ((id: string, projectId: string) => void) | undefined;
}) {
  const effectiveProjectID = () => props.project?.id ?? props.projectID;
  const scopes = createMemo((): SettingsScopeOption<InsightsScope>[] => {
    const items: SettingsScopeOption<InsightsScope>[] = [];
    if (effectiveProjectID()) {
      items.push({ id: "project", label: "Shared Project work" });
      items.push({ id: "personal", label: "My private work" });
    }
    if (props.systemManager || !effectiveProjectID()) {
      items.push({ id: "system", label: "Factory overview" });
    }
    return items;
  });

  const authorityBadge = () => {
    const current = view();
    if (selectedScope() === "system") {
      return {
        label: "Factory overview",
        tone: "system" as const,
        detail: "Installation-wide 28-day summary.",
      };
    }
    if (personal()) {
      return {
        label: "Private scope",
        tone: "personal" as const,
        detail: "Private learning from your work; nothing is shared without your decision.",
      };
    }
    if (!current) {
      return {
        label: "Loading…",
        tone: "readonly" as const,
        detail: "Loading learning scope permissions…",
      };
    }
    if (!current.canManage) {
      return {
        label: "View only",
        tone: "readonly" as const,
        detail: "Project Manager access required to change shared learning settings.",
      };
    }
    return {
      label: "Managing Project",
      tone: "project" as const,
      detail: "Changes apply to shared Project learning.",
    };
  };

  const [selectedScope, setSelectedScope] = createSignal<InsightsScope>(
    untrack(() => (effectiveProjectID() ? "project" : "system")),
  );
  createEffect(
    () => scopes(),
    (available) => {
      if (!available.some((item) => item.id === untrack(selectedScope))) {
        setSelectedScope(available[0]?.id ?? "system");
      }
    },
  );

  const personal = () => selectedScope() === "personal";
  const activeProjectID = () => (selectedScope() === "system" ? undefined : effectiveProjectID());

  const [revision, setRevision] = createSignal(0);
  const [view, setView] = createSignal<LearningView>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  let epoch = 0;
  let retry: { key: string; commandId: string } | undefined;
  let focusAfterRead: string | undefined;
  let waitingRead: { version: number; resolve: () => void } | undefined;
  const target = () => `${activeProjectID() ?? "factory"}:${personal()}`;
  const read = createMemo(() => {
    const version = revision();
    const scope = target();
    return serverCall(getLearning({ data: [activeProjectID() ?? null, personal()] })).then(
      (value) => ({ scope, version, value }),
      (cause: unknown) => ({
        scope,
        version,
        error:
          cause instanceof APIRequestError
            ? plainErrorMessage(cause.message)
            : "Self-learning status could not be loaded. Check your connection and refresh.",
      }),
    );
  });
  createEffect(target, () => {
    waitingRead?.resolve();
    waitingRead = undefined;
    epoch++;
    setView(undefined);
    setError("");
    setNotice("");
    setBusy(false);
    retry = undefined;
    focusAfterRead = undefined;
    return () => {
      epoch++;
      waitingRead?.resolve();
      waitingRead = undefined;
      focusAfterRead = undefined;
    };
  });
  createEffect(
    () => [read(), target()] as const,
    ([result, current]) => {
      if (result.scope !== current) return;
      if ("value" in result) {
        setView(result.value);
        setError("");
        const focus = focusAfterRead;
        focusAfterRead = undefined;
        if (focus) {
          const generation = epoch;
          requestAnimationFrame(() => {
            if (generation === epoch) {
              const element = document.getElementById(focus);
              element?.scrollIntoView({ block: "nearest", behavior: "instant" });
              element?.focus({ preventScroll: true });
            }
          });
        }
      } else setError(result.error);
      if (waitingRead?.version === result.version) {
        waitingRead.resolve();
        waitingRead = undefined;
      }
    },
  );
  async function command(
    key: string,
    run: (id: string) => Promise<unknown>,
    focus?: (result: unknown) => string | undefined,
    saved = "Saved",
  ) {
    if (busy()) return;
    if (retry?.key !== key) retry = { key, commandId: crypto.randomUUID() };
    const generation = epoch;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const value = await run(retry.commandId);
      if (generation === epoch) {
        retry = undefined;
        setNotice(saved);
        focusAfterRead = focus?.(value);
        const fresh = Promise.withResolvers<void>();
        const version = revision() + 1;
        waitingRead = { version, resolve: fresh.resolve };
        setRevision(version);
        await fresh.promise;
      }
    } catch (cause) {
      if (generation === epoch)
        setError(
          cause instanceof Error
            ? plainErrorMessage(cause.message)
            : "The command is unconfirmed. Retry the same action or refresh.",
        );
    } finally {
      if (generation === epoch) setBusy(false);
    }
  }
  return (
    <div class="work-settings">
      <div class="settings-scope-bar">
        <Show when={scopes().length > 1}>
          <SettingsScopeTabs
            label="Self-Learning scope"
            options={scopes()}
            value={selectedScope()}
            onChange={(next) => setSelectedScope(next)}
          />
        </Show>
        <div class="settings-scope-bar-controls">
          <SettingsAuthorityBadge
            label={authorityBadge().label}
            tone={authorityBadge().tone}
            detail={authorityBadge().detail}
          />
        </div>
      </div>
      <Show when={error()}>
        <p class="work-error" role="alert">
          {error()}{" "}
          <button
            type="button"
            class="text-button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Refresh observations
          </button>
        </p>
      </Show>
      <Show when={notice()}>
        <p class="work-note" role="status">
          {notice()}
        </p>
      </Show>
      <Show
        when={view()}
        fallback={
          <Show when={!error()}>
            <div
              class="settings-loading-skeleton"
              role="status"
              aria-label="Loading self-learning"
              aria-busy="true"
            >
              Loading self-learning…
            </div>
          </Show>
        }
      >
        {(current) => (
          <LearningDashboard
            view={current()}
            busy={busy() || Boolean(error())}
            refreshBusy={busy()}
            onRefresh={() => setRevision((value) => value + 1)}
            onOpenTicket={props.onOpenTicket}
            onToggle={() => {
              const projectId = activeProjectID();
              if (!projectId) return;
              const value = current();
              void command(`policy:${target()}:${value.version}:${!value.enabled}`, (id) =>
                serverCall(
                  saveLearning({
                    data: [
                      {
                        commandId: id,
                        projectId,
                        scope: personal() ? "personal" : "project",
                        expectedVersion: value.version,
                        enabled: !value.enabled,
                        automaticSkills: value.automaticSkills,
                      },
                    ],
                  }),
                ),
              );
            }}
            onAutomaticToggle={() => {
              const projectId = activeProjectID();
              if (!projectId) return;
              const value = current();
              void command(
                `automatic:${target()}:${value.version}:${!value.automaticSkills}`,
                (id) =>
                  serverCall(
                    saveLearning({
                      data: [
                        {
                          commandId: id,
                          projectId,
                          scope: personal() ? "personal" : "project",
                          expectedVersion: value.version,
                          enabled: value.enabled,
                          automaticSkills: !value.automaticSkills,
                        },
                      ],
                    }),
                  ),
              );
            }}
            onReviewNow={({ developerOnly, cases }) => {
              const projectId = activeProjectID();
              if (!projectId) return;
              const scope = personal() ? "personal" : "project";
              void command(
                `review-now:${target()}:${developerOnly}:${cases}`,
                (commandId) =>
                  serverCall(
                    reviewLearningNow({
                      data: [{ commandId, projectId, scope, developerOnly, cases }],
                    }),
                  ),
                undefined,
                "Review requested. It starts within a minute.",
              );
            }}
            onDecide={(id, decision, releasePrivate, editDigest) =>
              void command(
                `${id}:${decision}:${releasePrivate}:${editDigest ?? ""}`,
                (commandId) =>
                  serverCall(
                    decideLearning({
                      data: [
                        {
                          commandId,
                          proposalId: id,
                          decision,
                          releasePrivate,
                          editDigest: editDigest ?? null,
                        },
                      ],
                    }),
                  ),
                (result) =>
                  result &&
                  typeof result === "object" &&
                  "applicationId" in result &&
                  typeof result.applicationId === "string"
                    ? `work-application-${result.applicationId}`
                    : undefined,
              )
            }
            onRollback={(id, revisionId) =>
              void command(
                `undo:${id}:${revisionId}`,
                (commandId) =>
                  serverCall(
                    rollbackLearning({
                      data: [
                        {
                          commandId,
                          applicationId: id,
                          expectedRevisionId: revisionId,
                        },
                      ],
                    }),
                  ),
                () => `work-application-${id}`,
              )
            }
          />
        )}
      </Show>
    </div>
  );
}
