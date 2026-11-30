import { createEffect, createSignal, For, onCleanup, Show, untrack } from "solid-js";
import { bindDialogKeyboard } from "../dialog-keyboard";
import { Icon } from "../icon";
import type { KnowledgeSearchResult } from "./contracts";

export function WikiSearch(props: {
  query: string;
  results: KnowledgeSearchResult[];
  canDevelop: boolean;
  onSearch(query: string): Promise<"found" | "failed" | "superseded">;
  onSelect(result: KnowledgeSearchResult): void;
  onClose(): void;
}) {
  const [text, setText] = createSignal(untrack(() => props.query));
  const [status, setStatus] = createSignal<"idle" | "searching" | "failed">("idle");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  function search(query: string) {
    const current = ++sequence;
    const pending = props.onSearch(query);
    if (!query.trim()) {
      setStatus("idle");
      return;
    }
    setStatus("searching");
    void pending.then(
      (outcome) => {
        if (current === sequence && outcome !== "superseded")
          setStatus(outcome === "failed" ? "failed" : "idle");
      },
      () => {
        if (current === sequence) setStatus("failed");
      },
    );
  }
  let unbind: (() => void) | undefined;
  let lastDispatchedQuery = props.query;
  createEffect(
    () => props.query,
    (query) => {
      // Only sync external resets (not echoes of our own debounced search) so active typing isn't clobbered.
      if (query !== lastDispatchedQuery) {
        setText(query);
        lastDispatchedQuery = query;
      }
    },
  );
  onCleanup(() => {
    clearTimeout(timer);
    unbind?.();
  });
  const results = () =>
    props.results.filter((result) => props.canDevelop || result.kind === "page");
  const dispatchSearch = (query: string) => {
    lastDispatchedQuery = query;
    search(query);
  };
  return (
    <div
      class="wiki-search-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <section
        class="wiki-search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Search Wiki"
        ref={(element) => {
          unbind = bindDialogKeyboard(element, props.onClose);
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const items = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>(".wiki-search-result"),
          );
          if (!items.length) return;
          const active = document.activeElement;
          const currentIdx = items.indexOf(active as HTMLButtonElement);
          if (event.key === "ArrowDown") {
            event.preventDefault();
            items[currentIdx < 0 ? 0 : Math.min(currentIdx + 1, items.length - 1)]?.focus();
          } else if (event.key === "ArrowUp") {
            if (currentIdx <= 0) {
              event.preventDefault();
              event.currentTarget.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
            } else {
              event.preventDefault();
              items[currentIdx - 1]?.focus();
            }
          }
        }}
      >
        <form
          class="knowledge-search"
          onSubmit={(event) => {
            event.preventDefault();
            clearTimeout(timer);
            dispatchSearch(text());
          }}
        >
          <Icon name="search" />
          <input
            type="search"
            aria-label="Search Wiki"
            placeholder={props.canDevelop ? "Search Wiki and code docs" : "Search Wiki"}
            value={text()}
            onInput={(event) => {
              const query = event.currentTarget.value;
              setText(query);
              clearTimeout(timer);
              if (!query.trim()) dispatchSearch(query);
              else {
                setStatus("searching");
                timer = setTimeout(() => dispatchSearch(query), 180);
              }
            }}
          />
          <button
            type="button"
            class="icon-button"
            aria-label="Close search"
            title="Close search"
            onClick={props.onClose}
          >
            <Icon name="close" />
          </button>
        </form>
        <div class="wiki-search-results" aria-busy={status() === "searching" ? "true" : "false"}>
          <Show when={text().trim()} fallback={<p>Search titles and page content.</p>}>
            <Show when={status() === "failed"}>
              <p role="alert">
                Search failed. Your connection or the server may be unavailable.{" "}
                <button type="button" class="quiet-button" onClick={() => search(text())}>
                  Try again
                </button>
              </p>
            </Show>
            <Show when={status() === "searching"}>
              <p role="status">Searching…</p>
            </Show>
            <For
              each={status() === "failed" ? [] : results()}
              fallback={
                <Show when={status() === "idle"}>
                  <p>No matching pages.</p>
                </Show>
              }
            >
              {(result) => (
                <button
                  type="button"
                  class="wiki-search-result"
                  onClick={() => props.onSelect(result)}
                >
                  <Icon name={result.kind === "page" ? "knowledge" : "ticket"} />
                  <span>
                    <strong>{result.title}</strong>
                    <small>
                      {result.kind === "document" ? `Code docs · ${result.path}` : "Wiki"}
                    </small>
                    <p>{result.snippet}</p>
                  </span>
                </button>
              )}
            </For>
          </Show>
        </div>
      </section>
    </div>
  );
}
