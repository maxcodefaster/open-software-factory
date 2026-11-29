import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { TextareaAttachments } from "../attachments/ui";
import type { Ticket } from "../change/contracts";
import { Icon } from "../icon";
import { ticketReference } from "../projects/ticket-content";
import { insertDictatedText, VoiceInputButton } from "../ui/voice-input";
import "./home-overlay.css";

export interface HomeBrainDumpProps {
  projectID: string | undefined;
  projectName: string | undefined;
  busy: boolean;
  tickets: readonly Ticket[];
  onOpenTicket: (ticketID: string, beside?: boolean) => void;
  onAskOrchestrator: (message: string) => Promise<void>;
  onSaveDirectTicket: (title: string, description: string) => Promise<boolean>;
}

/**
 * The ONE universal entry bar on Home:
 * Morphing capture pill -> focused writing sheet with self-teaching starter chips,
 * live Spotlight ticket jump, cluster/browser voice dictation, file drops, and instant Save to Ideas.
 */
export function HomeBrainDump(props: HomeBrainDumpProps) {
  const [text, setText] = createSignal("");
  const [explicitTitle, setExplicitTitle] = createSignal("");
  const [expanded, setExpanded] = createSignal(false);
  const [submitting, setSubmitting] = createSignal<"ask" | "ticket" | null>(null);
  const [multiline, setMultiline] = createSignal(false);
  const [listening, setListening] = createSignal(false);
  const [interimTranscript, setInterimTranscript] = createSignal("");
  const [savedNotice, setSavedNotice] = createSignal(false);
  let textareaRef: HTMLTextAreaElement | undefined;
  let resizeObserver: ResizeObserver | undefined;
  let savedTimer: ReturnType<typeof setTimeout> | undefined;

  onCleanup(() => {
    if (savedTimer) clearTimeout(savedTimer);
    resizeObserver?.disconnect();
    resizeObserver = undefined;
  });

  function syncHeight(el?: HTMLTextAreaElement, forceExpanded?: boolean) {
    const target = el ?? textareaRef;
    if (!target) return;
    const isExpanded = forceExpanded ?? expanded();
    const minHeight = isExpanded ? 180 : 36;
    const maxHeight = isExpanded
      ? typeof window !== "undefined"
        ? Math.max(220, Math.round(window.innerHeight * 0.48))
        : 360
      : 300;
    if (!isExpanded && !target.value) {
      target.style.height = `${minHeight}px`;
      target.style.overflowY = "hidden";
      setMultiline(false);
      return;
    }
    target.style.overflowY = "hidden";
    target.style.height = "auto";
    const measured = target.scrollHeight;
    const nextHeight = Math.min(maxHeight, Math.max(minHeight, measured));
    target.style.height = `${nextHeight}px`;
    target.style.overflowY = measured > maxHeight ? "auto" : "hidden";
    setMultiline(isExpanded || nextHeight > 44 || target.value.includes("\n"));
  }

  function bindTextareaRef(element: HTMLTextAreaElement) {
    textareaRef = element;
    resizeObserver?.disconnect();
    if (typeof ResizeObserver !== "undefined") {
      let lastWidth = element.clientWidth;
      resizeObserver = new ResizeObserver(() => {
        if (!textareaRef || textareaRef.clientWidth === lastWidth) return;
        lastWidth = textareaRef.clientWidth;
        syncHeight(textareaRef);
      });
      resizeObserver.observe(element);
    }
    syncHeight(element);
  }

  function applyTextareaValue(nextValue: string, forceExpanded?: boolean) {
    setText(nextValue);
    if (textareaRef) {
      textareaRef.value = nextValue;
      textareaRef.dispatchEvent(new Event("input", { bubbles: true }));
      syncHeight(textareaRef, forceExpanded);
    }
  }

  function toggleExpanded() {
    if (!expanded()) {
      const current = textareaRef?.value ?? text();
      if (!explicitTitle().trim() && current.includes("\n")) {
        const lines = current.split(/\r?\n/);
        const firstLine = (lines[0] ?? "").trim();
        const rest = lines.slice(1).join("\n").replace(/^\n+/, "");
        if (firstLine) {
          setExplicitTitle(firstLine);
          setExpanded(true);
          queueMicrotask(() => {
            applyTextareaValue(rest, true);
            textareaRef?.focus({ preventScroll: true });
          });
          return;
        }
      }
      setExpanded(true);
      queueMicrotask(() => {
        syncHeight(textareaRef, true);
        textareaRef?.focus({ preventScroll: true });
      });
      return;
    }

    const titleDraft = explicitTitle().trim();
    const bodyDraft = textareaRef?.value ?? text();
    const merged = titleDraft
      ? bodyDraft
        ? `${titleDraft}\n${bodyDraft}`
        : titleDraft
      : bodyDraft;
    setExplicitTitle("");
    setExpanded(false);
    queueMicrotask(() => {
      applyTextareaValue(merged, false);
      textareaRef?.focus({ preventScroll: true });
    });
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

  function readBodyValue(): string {
    return (textareaRef?.value ?? text()).trim();
  }

  function resetInput() {
    setText("");
    setExplicitTitle("");
    setInterimTranscript("");
    setExpanded(false);
    setMultiline(false);
    if (textareaRef) {
      textareaRef.value = "";
      textareaRef.dispatchEvent(new Event("input", { bubbles: true }));
      textareaRef.form?.reset();
      textareaRef.style.height = "36px";
      textareaRef.style.overflowY = "hidden";
    }
  }

  function showSavedConfirmation() {
    setSavedNotice(true);
    if (savedTimer) clearTimeout(savedTimer);
    savedTimer = setTimeout(() => {
      setSavedNotice(false);
      savedTimer = undefined;
    }, 2500);
  }

  async function submitToOrchestrator(event?: SubmitEvent) {
    event?.preventDefault();
    const body = readBodyValue();
    const titleField = explicitTitle().trim();
    const message =
      expanded() && titleField ? (body ? `${titleField}\n\n${body}` : titleField) : body;
    if (!message || submitting() || props.busy || !props.projectID) return;
    setSubmitting("ask");
    try {
      resetInput();
      await props.onAskOrchestrator(message);
    } finally {
      setSubmitting(null);
    }
  }

  async function saveAsTicket() {
    const body = readBodyValue();
    const titleField = explicitTitle().trim();
    if ((!body && !titleField) || submitting() || props.busy || !props.projectID) return;

    let title: string;
    let description: string;
    if (expanded() && titleField) {
      title = titleField.slice(0, 140);
      description = body;
    } else {
      const raw = body || titleField;
      const lines = raw.split(/\r?\n/);
      const firstLine = (lines[0] ?? raw).trim();
      title = firstLine.slice(0, 140);
      const rest = lines.slice(1).join("\n").trim();
      description = rest || (firstLine.length > 140 ? raw : "");
    }

    setSubmitting("ticket");
    try {
      const ok = await props.onSaveDirectTicket(title, description);
      if (ok) {
        resetInput();
        showSavedConfirmation();
      }
    } finally {
      setSubmitting(null);
    }
  }

  const hasContent = () => Boolean(text().trim() || explicitTitle().trim());
  const isBusy = () => Boolean(submitting()) || props.busy || !props.projectID;
  const showExpandButton = () => expanded() || multiline() || text().length > 60;
  const showMicroFooter = () => expanded() || multiline() || Boolean(interimTranscript());

  // Re-measure after Solid commits layout shifts (e.g., Save/Expand buttons mounting or Voice pill resizing).
  createEffect(
    () => [text(), expanded(), hasContent(), showExpandButton(), listening()] as const,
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
    if (expanded()) return [];
    const raw = text();
    if (raw.includes("\n")) return [];
    const query = raw.trim();
    if (query.length < 2 || query.length > 80) return [];
    const needle = query.toLowerCase();
    const ranked: Array<{ ticket: Ticket; score: number }> = [];
    for (const ticket of props.tickets) {
      const ref = ticketReference(ticket.id).toLowerCase();
      const title = ticket.title.toLowerCase();
      if (ref === needle) {
        ranked.push({ ticket, score: 0 });
      } else if (ref.includes(needle)) {
        ranked.push({ ticket, score: 1 });
      } else if (title.startsWith(needle)) {
        ranked.push({ ticket, score: 2 });
      } else if (title.includes(needle)) {
        ranked.push({ ticket, score: 3 });
      }
    }
    ranked.sort((a, b) => a.score - b.score);
    return ranked.slice(0, 4).map((entry) => entry.ticket);
  });

  function handleShortcutKeyDown(event: KeyboardEvent, inTitleInput = false) {
    if (event.key !== "Enter" || event.isComposing) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.shiftKey) {
      event.preventDefault();
      void saveAsTicket();
      return;
    }
    if (mod) {
      event.preventDefault();
      void submitToOrchestrator();
      return;
    }
    if (inTitleInput) {
      event.preventDefault();
      textareaRef?.focus({ preventScroll: true });
      return;
    }
    if (!expanded() && !event.shiftKey) {
      event.preventDefault();
      void submitToOrchestrator();
    }
  }

  return (
    <div class="home-brain-dump-shell">
      <form
        class="home-brain-dump"
        data-listening={listening() ? "true" : "false"}
        data-multiline={multiline() ? "true" : "false"}
        data-expanded={expanded() ? "true" : "false"}
        aria-label="Ask Factory or create a ticket"
        onSubmit={(event) => void submitToOrchestrator(event)}
      >
        <Show when={expanded()}>
          <div class="home-dump-sheet-header">
            <input
              type="text"
              class="home-dump-title-input"
              name="brain-dump-title"
              aria-label="Optional ticket title"
              placeholder="Optional ticket title…"
              disabled={isBusy()}
              value={explicitTitle()}
              onInput={(event) => setExplicitTitle(event.currentTarget.value)}
              onKeyDown={(event) => handleShortcutKeyDown(event, true)}
            />
          </div>
        </Show>

        <div class="home-brain-dump-main">
          <TextareaAttachments
            disabled={isBusy()}
            scopeKey={`home-dump:${props.projectID ?? "none"}`}
          >
            <textarea
              ref={bindTextareaRef}
              rows={1}
              name="brain-dump"
              aria-label="Ask Factory, drop files, or describe a ticket"
              placeholder={
                expanded()
                  ? "Describe details, acceptance criteria, or context…"
                  : props.projectName
                    ? `Ask ${props.projectName}, drop files, or dump a ticket idea…`
                    : "Ask Factory, drop files, or dump a ticket idea…"
              }
              disabled={isBusy()}
              value={text()}
              onInput={(event) => {
                setText(event.currentTarget.value);
                syncHeight(event.currentTarget);
              }}
              onKeyDown={(event) => handleShortcutKeyDown(event, false)}
            />
          </TextareaAttachments>

          <div class="home-brain-dump-actions">
            <Show when={showExpandButton()}>
              <button
                type="button"
                class="home-dump-expand"
                aria-label={expanded() ? "Collapse editor" : "Expand editor"}
                aria-expanded={expanded() ? "true" : "false"}
                title={expanded() ? "Collapse editor" : "Expand editor"}
                disabled={isBusy()}
                onClick={toggleExpanded}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <Show
                    when={expanded()}
                    fallback={<path d="M15 4h5v5m0-5-6 6M9 20H4v-5m0 5 6-6" />}
                  >
                    <path d="M14 10h5V5m-5 5 6-6M10 14H5v5m5-5-6 6" />
                  </Show>
                </svg>
              </button>
            </Show>

            <VoiceInputButton
              disabled={isBusy()}
              contextHint={
                props.projectName
                  ? `${props.projectName} software engineering, tickets, code, UI, API, QA`
                  : "Software engineering, tickets, code, UI, API, QA"
              }
              onTranscript={handleVoiceTranscript}
              onInterim={(value) => {
                setInterimTranscript(value);
              }}
              onStateChange={(active) => {
                setListening(active);
              }}
            />

            <Show when={hasContent()}>
              <button
                type="button"
                class="home-dump-save-ticket"
                disabled={isBusy()}
                title="Save directly as a Ticket in Ideas without running AI (⇧⌘↵)"
                onClick={() => void saveAsTicket()}
              >
                {submitting() === "ticket" ? "Saving…" : "Save as ticket"}
              </button>
            </Show>

            <button
              type="submit"
              class="primary-button home-dump-submit"
              disabled={!hasContent() || isBusy()}
            >
              <Icon name="agent" />
              <span>{submitting() === "ask" ? "Asking…" : "Ask"}</span>
            </button>
          </div>
        </div>

        <Show when={showMicroFooter()}>
          <div class="home-dump-footer" aria-live="polite">
            {interimTranscript()
              ? `Heard: ${interimTranscript()}`
              : expanded()
                ? "↵ New line · ⌘↵ Ask · ⇧⌘↵ Save idea"
                : "Line 1 = title · ↵ Ask · ⇧⌘↵ Save idea"}
          </div>
        </Show>
      </form>

      {/* Live Spotlight Ticket Match Strip */}
      <Show when={spotlightMatches().length > 0}>
        <section class="home-spotlight-matches" aria-label="Matching tickets">
          <span class="home-spotlight-label">Jump to</span>
          <ul class="home-spotlight-list">
            <For each={spotlightMatches()} keyed={(ticket) => ticket.id}>
              {(ticket) => (
                <li class="home-spotlight-item">
                  <button
                    type="button"
                    class="home-spotlight-button"
                    title={`${ticketReference(ticket().id)} · ${ticket().title} (⌥-click to open side by side)`}
                    onClick={(event) => {
                      const id = ticket().id;
                      resetInput();
                      props.onOpenTicket(id, event.altKey);
                    }}
                  >
                    <span class="home-spotlight-ref">{ticketReference(ticket().id)}</span>
                    <span class="home-spotlight-title">{ticket().title}</span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>

      {/* Save-to-Ideas Confirmation Feedback */}
      <Show when={savedNotice()}>
        <div class="home-saved-toast" role="status" aria-live="polite">
          <Icon name="check" />
          <span>Saved to Ideas</span>
        </div>
      </Show>
    </div>
  );
}
