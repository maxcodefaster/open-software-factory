import { createSignal, For, Show, untrack } from "solid-js";
import type { LibraryCoverKey } from "#conversation-domain/library-covers";
import type {
  SkillLibraryEntry,
  SkillLibraryView,
  SkillScope,
} from "#conversation-domain/skill-library";
import type { SkillRole } from "#conversation-domain/skills";
import { LibraryCoverPicker } from "../library-covers/picker";
import { SettingsDialog } from "../ui/settings-dialog";
import { WorkspaceActionBar } from "../ui/workspace-actions";
import { type ChooseSkill, SkillChoiceControls } from "./choice-controls";
import { skillCover } from "./cover";
import { skillAvailability, skillRoleLabel, skillScopeLabel } from "./gallery-state";
import { SkillRevisionDetails, SkillRevisionSource } from "./revision-details";

export function SkillGalleryDetail(props: {
  entry: SkillLibraryEntry;
  view: SkillLibraryView;
  scope: SkillScope;
  projectId?: string | undefined;
  projectName?: string | undefined;
  busy: boolean;
  hasDraft: boolean;
  preferredRole: "all" | SkillRole;
  onChoose: ChooseSkill;
  onClose: () => void;
  onEdit: (entry: SkillLibraryEntry) => void;
  onCheckSource: (entry: SkillLibraryEntry) => void;
  onShare: (entry: SkillLibraryEntry, target: "project" | "system") => void;
  onHeading: (element: HTMLHeadingElement) => void;
  onCover: (key: LibraryCoverKey, expectedVersion: number) => Promise<boolean>;
}) {
  const [reading, setReading] = createSignal<SkillRole>(
    untrack(() => (props.preferredRole === "build" ? "build" : "planning")),
  );
  const [target, setTarget] = createSignal<"project" | "system">(
    untrack(() => (props.projectId ? "project" : "system")),
  );
  const [shareOpen, setShareOpen] = createSignal(false);
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const roles = () =>
    (["planning", "build"] as const).filter(
      (role) => skillAvailability(props.entry, props.view.choices, props.scope, role).compatible,
    );
  const readingRole = () => (roles().includes(reading()) ? reading() : (roles()[0] ?? "build"));
  const state = () =>
    skillAvailability(props.entry, props.view.choices, props.scope, readingRole());
  const pending = () =>
    props.view.proposals.some(
      (proposal) => proposal.revisionId === state().latest?.id && proposal.target === target(),
    );
  const canEdit = () => props.entry.editable;
  return (
    <section
      class="skill-gallery-detail"
      aria-label="Skill details"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !(event.target instanceof HTMLSelectElement)) {
          event.preventDefault();
          event.stopPropagation();
          props.onClose();
        }
      }}
    >
      <header class="skill-detail-heading">
        <img
          class="skill-cover"
          src={skillCover(props.entry.id, props.entry.cover)}
          width="384"
          height="512"
          alt=""
          decoding="async"
        />
        <div class="skill-detail-introduction">
          <div class="workspace-heading">
            <h3 class="workspace-heading-title" tabindex="-1" ref={props.onHeading}>
              {state().revision?.content.name}
            </h3>
            <WorkspaceActionBar label="Skill actions">
              <button type="button" class="workspace-action" onClick={props.onClose}>
                Back to library
              </button>
              <Show when={canEdit()}>
                <button
                  type="button"
                  class="workspace-action"
                  data-primary="true"
                  disabled={props.busy || props.hasDraft}
                  title={
                    props.hasDraft ? "Resume or discard your existing draft first." : undefined
                  }
                  onClick={() => props.onEdit(props.entry)}
                >
                  Edit skill
                </button>
              </Show>
            </WorkspaceActionBar>
          </div>
          <p>{state().revision?.content.description}</p>
          <Show when={canEdit() && props.hasDraft}>
            <p class="skill-detail-origin" role="status">
              Resume or discard your existing draft before editing this skill.
            </p>
          </Show>
          <p class="skill-detail-origin">
            {props.entry.scope === "personal"
              ? "Personal library"
              : `${skillScopeLabel(props.entry.scope)} library`}
          </p>
          <For
            each={roles().filter(
              (role) =>
                skillAvailability(props.entry, props.view.choices, props.scope, role).required,
            )}
          >
            {(role) => (
              <p class="skill-state" data-state="required">
                {skillRoleLabel(role)} ·{" "}
                {skillAvailability(props.entry, props.view.choices, props.scope, role).label}
              </p>
            )}
          </For>
        </div>
      </header>
      <Show when={canEdit()}>
        <LibraryCoverPicker
          kind="skill"
          cover={props.entry.cover}
          busy={props.busy}
          onSave={props.onCover}
        />
      </Show>
      <Show
        when={
          new Set(
            roles().map(
              (role) =>
                skillAvailability(props.entry, props.view.choices, props.scope, role).revision?.id,
            ),
          ).size > 1
        }
      >
        <label class="skill-reading-role">
          Read version for
          <select
            value={readingRole()}
            onChange={(event) => setReading(event.currentTarget.value as SkillRole)}
          >
            <For each={roles()}>
              {(role) => <option value={role}>{skillRoleLabel(role)}</option>}
            </For>
          </select>
        </label>
      </Show>
      <Show when={state().revision}>
        {(revision) => (
          <SkillRevisionDetails
            revision={revision()}
            expanded
            reading
            busy={props.busy || props.hasDraft}
            onCheckUpdate={canEdit() ? () => props.onCheckSource(props.entry) : undefined}
          />
        )}
      </Show>
      <section class="skill-availability" aria-label="Skill availability">
        <h4>
          {props.scope === "personal"
            ? `For you${props.projectName ? ` in ${props.projectName}` : ""}`
            : props.scope === "project"
              ? `Defaults for ${props.projectName ?? "this Project"}`
              : "Defaults for everyone in Factory"}
        </h4>
        <Show when={props.scope !== "system" && !props.projectId}>
          <p>Select a Project to enable skills. Your personal library spans Projects.</p>
        </Show>
        <For each={roles()}>
          {(role) => (
            <SkillChoiceControls
              entry={props.entry}
              choices={props.view.choices}
              scope={props.scope}
              role={role}
              busy={props.busy}
              projectId={props.projectId}
              onChoose={props.onChoose}
            />
          )}
        </For>
        <p class="skill-help">
          {state().revision?.content.manualOnly
            ? `Manual only. Invoke /${state().revision?.content.key} explicitly to load it.`
            : "Enabled skills are available when relevant, not guaranteed to load."}{" "}
          Changes apply to new work only.
        </p>
      </section>
      <Show when={state().revision}>
        {(revision) => (
          <SkillRevisionSource
            revision={revision()}
            busy={props.busy || props.hasDraft}
            onCheckUpdate={canEdit() ? () => props.onCheckSource(props.entry) : undefined}
          />
        )}
      </Show>
      <Show when={canEdit() && props.hasDraft}>
        <p class="skill-help">
          Resume or discard your existing draft before editing another skill.
        </p>
      </Show>
      <Show when={props.entry.scope === "personal" && props.scope === "personal"}>
        <section class="settings-section skill-sharing">
          <div class="settings-rows">
            <div class="settings-row">
              <div class="settings-row-copy">
                <strong>Share this skill</strong>
                <small>
                  {pending()
                    ? "Awaiting manager review of this exact version."
                    : `Propose v${state().latest?.revision} for manager review as a separate shared copy.`}
                </small>
              </div>
              <div class="settings-row-control">
                <button
                  type="button"
                  class="quiet-button"
                  disabled={props.busy}
                  onClick={() => setShareOpen(true)}
                >
                  {pending() ? "Sharing proposed" : "Share skill"}
                </button>
              </div>
            </div>
          </div>
          <SettingsDialog
            open={shareOpen()}
            title="Share this skill"
            subtitle={`Propose v${state().latest?.revision} for manager review.`}
            onClose={() => setShareOpen(false)}
          >
            <p>
              Propose v{state().latest?.revision} for manager review. Acceptance creates a separate
              shared copy, without sharing your other private versions or enabling the copy.
            </p>
            <label class="control-field">
              Share with
              <select
                aria-label={`${state().latest?.content.name} sharing scope`}
                value={target()}
                disabled={props.busy}
                onChange={(event) => setTarget(event.currentTarget.value as "project" | "system")}
              >
                <Show when={props.projectId}>
                  <option value="project">{props.projectName ?? "This Project"}</option>
                </Show>
                <option value="system">Factory</option>
              </select>
            </label>
            <Show when={pending()}>
              <p>Awaiting manager review of this exact version.</p>
            </Show>
            <div class="control-actions">
              <button type="button" class="quiet-button" onClick={() => setShareOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                class="primary-button"
                disabled={props.busy || pending()}
                onClick={() => {
                  props.onShare(props.entry, target());
                  setShareOpen(false);
                }}
              >
                {pending() ? "Sharing proposed" : "Propose sharing"}
              </button>
            </div>
          </SettingsDialog>
        </section>
      </Show>
      <Show when={props.entry.revisions.length > 1}>
        <section class="settings-section skill-version-history">
          <div class="settings-rows">
            <div class="settings-row">
              <div class="settings-row-copy">
                <strong>Version history</strong>
                <small>
                  {props.entry.revisions.length} immutable versions. Viewing history never adopts a
                  version.
                </small>
              </div>
              <div class="settings-row-control">
                <button type="button" class="quiet-button" onClick={() => setHistoryOpen(true)}>
                  View history
                </button>
              </div>
            </div>
          </div>
          <SettingsDialog
            open={historyOpen()}
            title={`Version history · ${props.entry.revisions.length} versions`}
            subtitle="Published versions are immutable. Viewing history never adopts a version."
            wide
            onClose={() => setHistoryOpen(false)}
            footer={
              <button type="button" class="primary-button" onClick={() => setHistoryOpen(false)}>
                Done
              </button>
            }
          >
            <For each={props.entry.revisions}>
              {(revision) => (
                <section>
                  <h4>Version {revision.revision}</h4>
                  <SkillRevisionDetails revision={revision} />
                </section>
              )}
            </For>
          </SettingsDialog>
        </section>
      </Show>
    </section>
  );
}
