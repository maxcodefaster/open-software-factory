import { createSignal, For, Show } from "solid-js";
import type { SkillRevision } from "#conversation-domain/skills";
import { MarkdownReader } from "../editor/markdown-reader";
import { SettingsDialog } from "../ui/settings-dialog";

type RevisionDetailsProps = {
  revision: SkillRevision;
  onCheckUpdate?: (() => void) | undefined;
  busy?: boolean | undefined;
  expanded?: boolean | undefined;
  reading?: boolean | undefined;
};

export function SkillRevisionDetails(props: RevisionDetailsProps) {
  return (
    <Show
      when={props.reading}
      fallback={
        <section class="skill-details">
          <h4>Instructions &amp; source</h4>
          <MarkdownReader
            value={props.revision.content.instructions}
            label="Skill instructions"
            class="skill-instructions"
          />
          <SkillSource {...props} />
        </section>
      }
    >
      <section class="skill-reading">
        <h4>Instructions</h4>
        <MarkdownReader
          value={props.revision.content.instructions}
          label="Skill instructions"
          class="skill-instructions"
        />
      </section>
    </Show>
  );
}

export function SkillRevisionSource(props: RevisionDetailsProps) {
  const [open, setOpen] = createSignal(false);
  return (
    <section class="settings-section skill-details skill-revision-source">
      <div class="settings-rows">
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>Source, files &amp; version</strong>
            <small>
              Version {props.revision.revision} · <code>/{props.revision.content.key}</code>
            </small>
          </div>
          <div class="settings-row-control">
            <button type="button" class="quiet-button" onClick={() => setOpen(true)}>
              Inspect source &amp; files
            </button>
          </div>
        </div>
      </div>
      <SettingsDialog
        open={open()}
        title="Source, files & version"
        subtitle={`Version ${props.revision.revision} · /${props.revision.content.key}`}
        wide
        onClose={() => setOpen(false)}
        footer={
          <button type="button" class="primary-button" onClick={() => setOpen(false)}>
            Done
          </button>
        }
      >
        <SkillSource {...props} />
      </SettingsDialog>
    </section>
  );
}

function SkillSource(props: RevisionDetailsProps) {
  return (
    <div class="skill-source-flat">
      <For each={props.revision.content.references}>
        {(file) => (
          <section>
            <h4>{file.path}</h4>
            <pre>{file.body}</pre>
          </section>
        )}
      </For>
      <For each={props.revision.content.files}>
        {(file) => (
          <section>
            <h4>{file.path}</h4>
            <pre>
              {file.encoding === "utf8"
                ? file.body
                : `Binary asset, ${file.body.length} base64 characters`}
            </pre>
          </section>
        )}
      </For>
      <Show when={props.revision.content.origin}>
        {(origin) => (
          <section>
            <h4>Origin</h4>
            <a href={origin().repository} target="_blank" rel="noopener noreferrer">
              {origin().repository}
            </a>
            <p>
              Commit {origin().commit} · {origin().path} · {origin().licence}
            </p>
            <Show when={props.onCheckUpdate}>
              <button
                type="button"
                class="quiet-button"
                disabled={props.busy}
                onClick={() => props.onCheckUpdate?.()}
              >
                Check source updates
              </button>
            </Show>
            <h4>Licence</h4>
            <pre>{origin().licenceText}</pre>
          </section>
        )}
      </Show>
      <Show when={props.revision.content.review}>
        <p>{props.revision.content.review?.adaptations}</p>
      </Show>
      <Show when={props.revision.content.sourceSkill}>
        <section>
          <h4>Original SKILL.md</h4>
          <pre>{props.revision.content.sourceSkill}</pre>
        </section>
      </Show>
    </div>
  );
}
