import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { TextareaAttachments } from "../attachments/ui";
import type { Change, Ticket } from "../change/contracts";
import { ticketReference } from "../projects/ticket-content";
import { insertDictatedText, VoiceInputButton } from "../ui/voice-input";
import { RunningTasksFooter } from "./orchestrator-chrome";
import "./home-overlay.css";

export interface HomeBrainDumpProps {
  projectID: string | undefined;
  projectName: string | undefined;
  busy: boolean;
  tickets: readonly Ticket[];
  changes?: readonly Change[] | undefined;
  needsYouCount?: number | undefined;
  onOpenOrchestrator?: (() => void) | undefined;
  onOpenTicket: (ticketID: string, beside?: boolean) => void;
  onOpenThread?: ((ticketID: string) => void) | undefined;
  onAskOrchestrator: (message: string) => Promise<void>;
}

/**
 * Spatial-continuity Home Composer (bottom-center):
 * Rests calmly at the bottom of the Home Board when Chat is closed and hands off
 * directly into the Left Chat Side Panel's bottom composer on submit — zero double inputs.
 */
export function HomeBrainDump(props: HomeBrainDumpProps) {
  const [text, setText] = createSignal("");
  const [submitting, setSubmitting] = createSignal(false);
  const [multiline, setMultiline] = createSignal(false);
  const [listening, setListening] = createSignal(false);
  const [interimTranscript, setInterimTranscript] = createSignal("");
  let textareaRef: HTMLTextAreaElement | undefined;
  let textareaResizeObserver: ResizeObserver | undefined;

  function bindTextareaRef(element: HTMLTextAreaElement) {
    textareaRef = element;
    textareaResizeObserver?.disconnect();
    if (typeof ResizeObserver !== "undefined") {
      textareaResizeObserver = new ResizeObserver(() => {
        syncHeight(element);
      });
      textareaResizeObserver.observe(element);
    }
  }

  onCleanup(() => {
    textareaResizeObserver?.disconnect();
  });

  function syncHeight(el?: HTMLTextAreaElement) {
    const target = el ?? textareaRef;
    if (!target) return;
    if (!target.value) {
      target.style.height = "36px";
      target.style.overflowY = "hidden";
      setMultiline(false);
      return;
    }
    const maxHeight = 200;
    target.style.height = "auto";
    const measured = target.scrollHeight;
    const nextHeight = Math.min(maxHeight, Math.max(36, measured));
    target.style.height = `${nextHeight}px`;
    target.style.overflowY = measured > maxHeight ? "auto" : "hidden";
    setMultiline(nextHeight > 44 || target.value.includes("\n"));
  }

  function handleVoiceTranscript(transcript: string) {
    setInterimTranscript("");
    if (textareaRef) {
      const next = insertDictatedText(textareaRef, transcript);
      setText(next);
      syncHeight(textareaRef);
    } else {
      const base = text().trim();
      setText(base ? `${base} ${transcript}` : transcript);
    }
  }

  function resetInput() {
    setText("");
    setInterimTranscript("");
    setMultiline(false);
    if (textareaRef) {
      textareaRef.value = "";
      textareaRef.dispatchEvent(new Event("input", { bubbles: true }));
      textareaRef.form?.reset();
      textareaRef.style.height = "36px";
      textareaRef.style.overflowY = "hidden";
    }
  }

  async function submitToOrchestrator(event?: SubmitEvent) {
    event?.preventDefault();
    const message = (textareaRef?.value ?? text()).trim();
    if (!message || submitting() || props.busy || !props.projectID) return;
    setSubmitting(true);
    try {
      resetInput();
      await props.onAskOrchestrator(message);
    } finally {
      setSubmitting(false);
    }
  }

  const hasContent = () => Boolean(text().trim());
  const isBusy = () => submitting() || props.busy || !props.projectID;

  createEffect(
    () => [text(), hasContent(), listening()] as const,
    () => {
      if (typeof requestAnimationFrame === "undefined") {
        syncHeight();
        return;
      }
      const frame = requestAnimationFrame(() => syncHeight());
      return () => cancelAnimationFrame(frame);
    },
  );

  const spotlightMatches = createMemo(() => {
    const raw = text();
    if (raw.includes("\n")) return [];
    const query = raw.trim();
    if (query.length < 2 || query.length > 80) return [];
    const needle = query.toLowerCase();
    const ranked: Array<{ ticket: Ticket; score: number }> = [];
    for (const ticket of props.tickets) {
      const ref = ticketReference(ticket.id).toLowerCase();
      const title = ticket.title.toLowerCase();
      if (ref === needle) ranked.push({ ticket, score: 0 });
      else if (ref.includes(needle)) ranked.push({ ticket, score: 1 });
      else if (title.startsWith(needle)) ranked.push({ ticket, score: 2 });
      else if (title.includes(needle)) ranked.push({ ticket, score: 3 });
    }
    ranked.sort((a, b) => a.score - b.score);
    return ranked.slice(0, 4).map((entry) => entry.ticket);
  });

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.isComposing) return;
    if (event.metaKey || event.ctrlKey || !event.shiftKey) {
      event.preventDefault();
      void submitToOrchestrator();
    }
  }

  return (
    <div class="home-brain-dump-shell">
      {/* Upward-floating Spotlight Ticket match bar */}
      <Show when={spotlightMatches().length > 0}>
        <section class="home-dump-spotlight" aria-label="Matching tickets">
          <span class="home-dump-spotlight-label">Jump to</span>
          <div class="home-dump-spotlight-list">
            <For each={spotlightMatches()} keyed={(ticket) => ticket.id}>
              {(ticket) => (
                <button
                  type="button"
                  class="home-dump-spotlight-chip"
                  title={`Open ${ticketReference(ticket().id)} · ${ticket().title}`}
                  onClick={(event) => {
                    resetInput();
                    props.onOpenTicket(ticket().id, event.altKey);
                  }}
                >
                  <span class="home-dump-spotlight-ref">{ticketReference(ticket().id)}</span>
                  <span class="home-dump-spotlight-title">{ticket().title}</span>
                </button>
              )}
            </For>
          </div>
        </section>
      </Show>

      <Show when={interimTranscript()}>
        {(live) => (
          <div class="home-dump-interim-pill" aria-live="polite">
            <span class="home-dump-interim">{live()}</span>
          </div>
        )}
      </Show>

      <form
        class="home-brain-dump"
        data-listening={listening() ? "true" : "false"}
        data-multiline={multiline() ? "true" : "false"}
        aria-label="Ask Factory Orchestrator"
        onSubmit={(event) => void submitToOrchestrator(event)}
      >
        <div class="home-brain-dump-main">
          <TextareaAttachments
            disabled={isBusy()}
            scopeKey={`home-dump:${props.projectID ?? "none"}`}
          >
            <textarea
              ref={bindTextareaRef}
              rows={1}
              name="brain-dump"
              aria-label="Ask Factory Orchestrator"
              placeholder={
                props.projectName ? `Ask ${props.projectName}…` : "Ask Factory Orchestrator…"
              }
              disabled={isBusy()}
              value={text()}
              onInput={(event) => {
                setText(event.currentTarget.value);
                syncHeight(event.currentTarget);
              }}
              onKeyDown={handleKeyDown}
            />
          </TextareaAttachments>

          <div class="home-brain-dump-actions">
            <VoiceInputButton
              compact
              disabled={isBusy()}
              contextHint={
                props.projectName
                  ? `${props.projectName} software engineering, tickets, code, UI, API, QA`
                  : "Software engineering, tickets, code, UI, API, QA"
              }
              onTranscript={handleVoiceTranscript}
              onInterim={(preview) => {
                setInterimTranscript(preview);
              }}
              onStateChange={(active) => {
                setListening(active);
              }}
            />

            <button
              type="submit"
              class="home-dump-send"
              aria-label="Send to Orchestrator"
              title="Send (Enter)"
              disabled={isBusy() || !hasContent()}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 19V5m0 0-6 6m6-6 6 6" />
              </svg>
            </button>
          </div>
        </div>
      </form>
      <Show when={props.changes && props.changes.length > 0}>
        <RunningTasksFooter
          projectID={props.projectID}
          changes={props.changes ?? []}
          tickets={props.tickets}
          variant="home"
          onOpenThread={(ticketID) => {
            if (props.onOpenThread) props.onOpenThread(ticketID);
            else props.onOpenTicket(ticketID);
          }}
        />
      </Show>
    </div>
  );
}
