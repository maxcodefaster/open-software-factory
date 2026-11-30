import { createSignal, For, Show } from "solid-js";
import type {
  SkillLibraryEntry,
  SkillLibraryView,
  SkillScope,
} from "#conversation-domain/skill-library";
import type { SkillRevision } from "#conversation-domain/skills";
import {
  SettingsAuthorityBadge,
  type SettingsScopeOption,
  SettingsScopeTabs,
} from "../ui/settings-controls";
import { SettingsDialog } from "../ui/settings-dialog";
import { skillCover, skillSummary } from "./cover";
import { type SkillFilters, skillAvailability } from "./gallery-state";
import { SkillRevisionDetails } from "./revision-details";

export function SkillManageContextBar(props: {
  managing: boolean;
  managementScope: "project" | "system";
  canManageProject: boolean;
  canManageSystem: boolean;
  projectId: string | undefined;
  projectName: string | undefined;
  onExitManage: () => void;
  onEnterManage: (target: "project" | "system") => void;
  onChangeTarget: (target: "project" | "system") => void;
}) {
  const activeValue = (): SkillScope => (props.managing ? props.managementScope : "personal");
  const options = (): SettingsScopeOption<SkillScope>[] => {
    const items: SettingsScopeOption<SkillScope>[] = [
      { id: "personal", label: "My skills", hint: "Your personal skill choices" },
    ];
    if (props.canManageProject && props.projectId) {
      items.push({
        id: "project",
        label: `Project · ${props.projectName ?? "This Project"}`,
        hint: "Shared defaults for this Project",
      });
    }
    if (props.canManageSystem) {
      items.push({
        id: "system",
        label: "Factory",
        hint: "Installation-wide defaults for everyone",
      });
    }
    return items;
  };
  const authority = () =>
    activeValue() === "system"
      ? {
          label: "Managing Factory defaults",
          tone: "system" as const,
          detail: "Changes apply to everyone in Factory unless overridden.",
        }
      : activeValue() === "project"
        ? {
            label: "Managing Project defaults",
            tone: "project" as const,
            detail: `Shared defaults for ${props.projectName ?? "this Project"}.`,
          }
        : {
            label: "Personal choices",
            tone: "personal" as const,
            detail: "Only affects your own sessions.",
          };

  return (
    <div class="skill-library-context">
      <SettingsScopeTabs
        label="Skill scope"
        options={options()}
        value={activeValue()}
        onChange={(next) => {
          if (next === "personal") props.onExitManage();
          else if (!props.managing) props.onEnterManage(next);
          else props.onChangeTarget(next);
        }}
      />
      <SettingsAuthorityBadge
        label={authority().label}
        tone={authority().tone}
        detail={authority().detail}
      />
    </div>
  );
}

export function SkillLibraryGallery(props: {
  hidden: boolean;
  managing: boolean;
  view: SkillLibraryView | undefined;
  entries: SkillLibraryEntry[];
  proposals: SkillLibraryView["proposals"];
  scope: SkillScope;
  roleFilter: SkillFilters["role"];
  selectedId: string | undefined;
  inspected: { proposalId: string; revision: SkillRevision } | undefined;
  busy: boolean;
  onGalleryRef: (element: HTMLDivElement) => void;
  onInspectProposal: (proposalId: string, revisionId: string) => void;
  onAcceptProposal: (proposalId: string) => void;
  onOpenSkill: (id: string) => void;
  onClearFilters: () => void;
}) {
  const [sharedHistoryOpen, setSharedHistoryOpen] = createSignal(false);
  return (
    <div class="skill-gallery-scroll" hidden={props.hidden} ref={props.onGalleryRef}>
      <Show when={props.managing}>
        <section class="skill-proposals" aria-label="Sharing review queue">
          <h3>Sharing review · {props.proposals.length}</h3>
          <Show when={!props.proposals.length}>
            <p>No sharing proposals awaiting your review.</p>
          </Show>
          <For each={props.proposals}>
            {(proposal) => (
              <section class="skill-proposal" aria-label={proposal.name}>
                <h4>{proposal.name}</h4>
                <p>Review the exact proposed version before adding a separate shared copy.</p>
                <button
                  type="button"
                  class="quiet-button"
                  disabled={props.busy}
                  onClick={() => props.onInspectProposal(proposal.id, proposal.revisionId)}
                >
                  Inspect proposed version
                </button>
                <Show when={props.inspected?.proposalId === proposal.id}>
                  <Show when={props.inspected?.revision}>
                    {(revision) => <SkillRevisionDetails revision={revision()} expanded />}
                  </Show>
                </Show>
                <button
                  type="button"
                  class="quiet-button"
                  disabled={props.busy || props.inspected?.proposalId !== proposal.id}
                  onClick={() => props.onAcceptProposal(proposal.id)}
                >
                  Add to shared library
                </button>
              </section>
            )}
          </For>
        </section>
      </Show>
      <section class="skill-gallery" aria-label="Skill gallery">
        <For each={props.entries}>
          {(entry) => {
            const states = () =>
              (["planning", "build"] as const)
                .filter((item) => props.roleFilter === "all" || item === props.roleFilter)
                .map((item) => ({
                  role: item,
                  ...skillAvailability(entry, props.view?.choices ?? [], props.scope, item),
                }))
                .filter((item) => item.compatible);
            const revision = () => states()[0]?.revision ?? entry.revisions[0];
            return (
              <article class="skill-gallery-card" aria-label={revision()?.content.name}>
                <button
                  id={`skill-open-${entry.id}`}
                  type="button"
                  class="skill-tile"
                  aria-pressed={props.selectedId === entry.id ? "true" : "false"}
                  onClick={() => props.onOpenSkill(entry.id)}
                >
                  <img
                    class="skill-cover"
                    src={skillCover(entry.id, entry.cover)}
                    width="384"
                    height="512"
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  <span class="skill-tile-caption">
                    <span class="skill-tile-title">{revision()?.content.name}</span>
                    <span class="skill-tile-description">
                      <Show when={revision()}>{(item) => <>{skillSummary(item().content)}</>}</Show>
                    </span>
                  </span>
                </button>
              </article>
            );
          }}
        </For>
      </section>
      <Show when={props.view && !props.entries.length}>
        <div class="skill-library-empty">
          <h3>No matching skills</h3>
          <p>Try another search or clear the filters. You can also create or import a skill.</p>
          <button type="button" class="quiet-button" onClick={props.onClearFilters}>
            Clear filters
          </button>
        </div>
      </Show>
      <Show when={props.view?.sharedVersions.length && !props.managing}>
        <section class="settings-section skill-shared-history">
          <div class="settings-rows">
            <div class="settings-row">
              <div class="settings-row-copy">
                <strong>Versions used in shared work</strong>
                <small>
                  Only these exact personal versions are visible. Other private versions stay
                  private.
                </small>
              </div>
              <div class="settings-row-control">
                <button
                  type="button"
                  class="quiet-button"
                  onClick={() => setSharedHistoryOpen(true)}
                >
                  View versions ({props.view?.sharedVersions.length})
                </button>
              </div>
            </div>
          </div>
          <SettingsDialog
            open={sharedHistoryOpen()}
            title="Versions used in shared work"
            subtitle="Only these exact personal versions are visible. Other private versions stay private."
            wide
            onClose={() => setSharedHistoryOpen(false)}
            footer={
              <button
                type="button"
                class="primary-button"
                onClick={() => setSharedHistoryOpen(false)}
              >
                Done
              </button>
            }
          >
            <For each={props.view?.sharedVersions}>
              {(revision) => (
                <section>
                  <h4>
                    {revision.content.name} · v{revision.revision}
                  </h4>
                  <SkillRevisionDetails revision={revision} />
                </section>
              )}
            </For>
          </SettingsDialog>
        </section>
      </Show>
    </div>
  );
}
