import { createEffect, Show } from "solid-js";
import { attachmentText, readAttachmentContent } from "../attachments/composer";
import { TextareaAttachments } from "../attachments/ui";
import { Icon } from "../icon";

export function ReviewComposer(props: {
  attachmentScopeKey: string;
  body: string;
  kind: "comment" | "thread";
  busy: boolean;
  locked: boolean;
  active: boolean;
  reveal?: boolean;
  inlineBar?: boolean;
  placeholder?: string;
  source?: string | undefined;
  image?: string | undefined;
  reconstructed?: boolean;
  onBody(value: string): void;
  onKind(value: "comment" | "thread"): void;
  onSubmit(event: SubmitEvent): void;
  onCancel(): void;
  onDismiss(): void;
}) {
  let input: HTMLTextAreaElement | undefined;

  const autoResize = () => {
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(120, Math.max(32, input.scrollHeight))}px`;
  };

  createEffect(
    () => props.active && !props.locked,
    (ready) => {
      if (ready)
        queueMicrotask(() => {
          if (!input?.isConnected) return;
          if (props.reveal) input.form?.scrollIntoView({ block: "nearest" });
          input.focus({ preventScroll: true });
          autoResize();
        });
    },
  );

  createEffect(
    () => props.body,
    () => queueMicrotask(autoResize),
  );

  return (
    <form
      class={`review-composer${props.inlineBar ? " is-inline-bar" : " is-popover"}`}
      aria-label="Add review feedback"
      onSubmit={props.onSubmit}
      onKeyDown={(event) => {
        if (props.busy || props.locked) return;
        if (event.key === "Escape" && !props.inlineBar) {
          event.preventDefault();
          event.stopPropagation();
          props.onDismiss();
        } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
          if (props.body.trim()) {
            event.preventDefault();
            event.currentTarget.requestSubmit();
          }
        }
      }}
    >
      <Show when={props.source && !props.inlineBar}>
        <div class="review-composer-meta">
          <span class="review-composer-source">{props.source}</span>
          <button
            type="button"
            class="bare-icon review-composer-close"
            aria-label="Cancel feedback"
            title="Cancel"
            disabled={props.busy || props.locked}
            onClick={props.onCancel}
          >
            <Icon name="close" />
          </button>
        </div>
      </Show>
      <div class="review-composer-row">
        <TextareaAttachments
          disabled={props.busy || props.locked}
          scopeKey={props.attachmentScopeKey}
          privacy="feedback"
          content={props.body}
        >
          <label class="review-composer-field">
            <span class="sr-only">Review comment</span>
            <textarea
              ref={input}
              rows={1}
              aria-label="Review comment"
              value={attachmentText(props.body)}
              maxlength={2000}
              disabled={props.busy || props.locked}
              onInput={(event) => {
                props.onBody(readAttachmentContent(event.currentTarget));
                autoResize();
              }}
              placeholder={
                props.placeholder ?? (props.inlineBar ? "Add general feedback…" : "Add comment…")
              }
            />
          </label>
        </TextareaAttachments>
        <button
          type="submit"
          class="review-composer-send"
          aria-label={props.busy ? "Saving feedback" : "Post comment"}
          title="Post comment (Enter)"
          disabled={props.busy || props.locked || !props.body.trim()}
        >
          {props.busy ? "…" : "Post"}
        </button>
        <Show when={!props.inlineBar && !props.source}>
          <button
            type="button"
            class="bare-icon review-composer-close"
            aria-label="Cancel feedback"
            title="Cancel"
            disabled={props.busy || props.locked}
            onClick={props.onCancel}
          >
            <Icon name="close" />
          </button>
        </Show>
      </div>
      <Show when={props.image && !props.inlineBar}>
        <figure class="review-context-preview is-compact">
          <img
            src={props.image}
            alt={
              props.reconstructed
                ? "DOM reconstruction of the selected element"
                : "Captured QA frame"
            }
          />
        </figure>
      </Show>
    </form>
  );
}
