import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import {
  type DocumentEditor,
  type DocumentFormat,
  documentSlash,
  editorCommandHeight,
  editorPopoverPosition,
  filterDocumentBlocks,
  supportsDocumentMarkdown,
} from "../editor/client";
import { DocumentLinkEditor } from "../editor/document-link-editor";
import { RichDocumentSurface } from "../editor/rich-document-surface";
import { VoiceInputButton } from "../ui/voice-input";
import {
  type SelectionToolbar,
  type SlashBlock,
  type SlashMenu,
  slashBlocks,
  type TextSurfaceProps,
} from "./ticket-workspace-types";

export function RichTextSurface(props: TextSurfaceProps) {
  const [editor, setEditor] = createSignal<HTMLElement>();
  const sourceMode = () => !props.plain && !supportsDocumentMarkdown(props.value);

  function writeValue(element: HTMLElement, value: string) {
    element.textContent = value;
  }

  function readValue(element: HTMLElement) {
    return element.textContent ?? "";
  }

  createEffect(
    () => ({ element: editor(), value: props.value }),
    ({ element, value }) => {
      if (element && document.activeElement !== element) writeValue(element, value);
    },
  );
  createEffect(
    () => ({ element: editor(), onElement: props.onElement }),
    ({ element, onElement }) => {
      if (element) onElement?.(element);
    },
  );

  return (
    <Show
      when={sourceMode()}
      fallback={
        <Show
          when={props.plain}
          fallback={
            <RichDocumentSurface {...props} onFocus={(element) => props.onFocus?.(element)} />
          }
        >
          {/* biome-ignore lint/a11y: Inline title editing retains its document typography. Solid's lowercase tabindex makes this textbox keyboard focusable. */}
          <div
            ref={setEditor}
            class={`${props.class}${props.editable ? " inline-editor-surface" : ""}`}
            contenteditable={props.editable ? (props.plain ? "plaintext-only" : "true") : "false"}
            role="textbox"
            tabindex="0"
            aria-label={props.label}
            aria-readonly={props.editable ? "false" : "true"}
            aria-multiline={props.plain ? "false" : "true"}
            data-field={props.field}
            data-placeholder={props.placeholder}
            spellcheck="true"
            onFocus={(event) => props.onFocus?.(event.currentTarget)}
            onInput={(event) => props.onInput(readValue(event.currentTarget), event.currentTarget)}
            onKeyDown={(event) => props.onKeyDown(event, event.currentTarget)}
            onKeyUp={(event) => {
              if (!["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(event.key)) {
                props.onSelection(event.currentTarget);
              }
            }}
            onMouseUp={(event) => props.onSelection(event.currentTarget)}
          />
        </Show>
      }
    >
      <div class="inline-source-field">
        <p class="inline-source-notice">Advanced Markdown stays in source format.</p>
        <textarea
          class="inline-markdown-source"
          aria-label={props.label}
          data-field={props.field}
          rows={Math.min(12, Math.max(4, props.value.split("\n").length))}
          value={props.value}
          readonly={!props.editable}
          onFocus={(event) => props.editable && props.onFocus?.(event.currentTarget)}
          onInput={(event) => props.onInput(event.currentTarget.value, event.currentTarget)}
          onKeyDown={(event) => props.onKeyDown(event, event.currentTarget)}
        />
      </div>
    </Show>
  );
}

type TicketSlashMenuItem = {
  id: SlashBlock;
  label: string;
  command?: string;
  keywords?: readonly string[];
  section: "ticket" | "document";
};

const factorySlashBlocks: readonly TicketSlashMenuItem[] = [
  {
    id: "acceptance",
    label: "Acceptance criteria",
    command: "/acceptance",
    keywords: [
      "acceptance",
      "acceptance criteria",
      "acceptance criterion",
      "criteria",
      "criterion",
    ],
    section: "ticket",
  },
  {
    id: "non-goal",
    label: "Out of scope",
    command: "/out-of-scope",
    keywords: ["out-of-scope", "out of scope", "non-goal", "non goal", "exclusion", "scope"],
    section: "ticket",
  },
];

const voiceSlashItem: TicketSlashMenuItem = {
  id: "voice",
  label: "Dictate with voice",
  command: "/voice",
  keywords: ["voice", "dictate", "mic", "microphone", "speak", "speech"],
  section: "document",
};

const documentSlashItems: readonly TicketSlashMenuItem[] = [
  ...slashBlocks
    .filter((block) => block.id !== "acceptance" && block.id !== "non-goal" && block.id !== "voice")
    .map((block) => ({
      id: block.id,
      label: block.label,
      section: "document" as const,
    })),
  voiceSlashItem,
];

export type EditorPopoverState =
  | { kind: "closed" }
  | { kind: "toolbar"; toolbar: SelectionToolbar; linkEditing: boolean }
  | { kind: "slash"; menu: SlashMenu; index: number };

export function createTicketEditorPopovers(options: {
  documentElement: () => HTMLElement | undefined;
  specificationVisible: () => boolean;
  canEdit?: () => boolean;
  hasChanges: () => boolean;
  onSaveChanges: () => void;
  onCancelEditing: () => void;
  onAppendAcceptance: () => void;
  onAppendNonGoal: () => void;
}) {
  const [popover, setPopover] = createSignal<EditorPopoverState>({ kind: "closed" });
  const [formattingElement, setFormattingElement] = createSignal<HTMLDivElement>();
  const [commandElement, setCommandElement] = createSignal<HTMLDivElement>();
  const [toolbarVoiceActive, setToolbarVoiceActive] = createSignal(false);
  const [editorVoiceActive, setEditorVoiceActive] = createSignal(false);
  const editors = new WeakMap<HTMLElement, DocumentEditor>();
  let activeEditorElement: HTMLElement | undefined;
  let primaryEditorElement: HTMLElement | undefined;
  let pendingVoiceTarget: HTMLElement | undefined;
  let editorVoiceHost: HTMLDivElement | undefined;

  const voiceEditable = () => options.canEdit?.() ?? true;

  const selectionToolbar = () => {
    const current = popover();
    return current.kind === "toolbar" ? current.toolbar : undefined;
  };
  const slashMenu = () => {
    const current = popover();
    return current.kind === "slash" ? current.menu : undefined;
  };
  const slashIndex = () => {
    const current = popover();
    return current.kind === "slash" ? current.index : 0;
  };
  const linkEditing = () => {
    const current = popover();
    return current.kind === "toolbar" && current.linkEditing;
  };

  function resolveVoiceEditor(preferred?: HTMLElement): DocumentEditor | undefined {
    for (const candidate of [preferred, activeEditorElement, primaryEditorElement]) {
      if (candidate?.isConnected) {
        const handle = editors.get(candidate);
        if (handle) return handle;
      }
    }
    const documentRoot = options.documentElement();
    if (!documentRoot) return undefined;
    for (const surface of documentRoot.querySelectorAll<HTMLElement>('[contenteditable="true"]')) {
      const handle = editors.get(surface);
      if (handle) return handle;
    }
    return undefined;
  }

  function triggerEditorVoice() {
    editorVoiceHost?.querySelector<HTMLButtonElement>(".voice-trigger-button")?.click();
  }

  function setEditorVoiceElement(element: HTMLDivElement | undefined) {
    editorVoiceHost = element;
  }

  function trackFocusedElement(target: EventTarget | null) {
    if (!(target instanceof Element)) return;
    const surface = target.closest<HTMLElement>('[contenteditable="true"]');
    if (surface && editors.has(surface)) activeEditorElement = surface;
  }

  const filteredSlashBlocks = (): readonly TicketSlashMenuItem[] => {
    const query = (slashMenu()?.query ?? "").trim().toLocaleLowerCase();
    const candidates = options.specificationVisible()
      ? [...factorySlashBlocks, ...documentSlashItems]
      : documentSlashItems;
    if (!query) return candidates;
    const baseMatches = new Set(filterDocumentBlocks(candidates, query).map((item) => item.id));
    return candidates.filter(
      (item) =>
        baseMatches.has(item.id) ||
        item.keywords?.some((keyword) => keyword.includes(query)) ||
        item.command?.slice(1).includes(query),
    );
  };

  function placePopover(element: HTMLElement | undefined, anchor: Range, preferBelow: boolean) {
    const documentRoot = options.documentElement();
    const root = documentRoot?.closest(".ticket-editor-frame")?.getBoundingClientRect();
    const viewport = documentRoot?.closest(".ticket-workspace")?.getBoundingClientRect();
    if (!element?.isConnected || !documentRoot || !root || !viewport) return;
    const gap = Number.parseFloat(getComputedStyle(element).getPropertyValue("--space-2"));
    const anchorBounds = anchor.getBoundingClientRect();
    const bounds = {
      left: Math.max(viewport.left, 0) + gap,
      right: Math.min(viewport.right, innerWidth) - gap,
      top: Math.max(viewport.top, 0) + gap,
      bottom: Math.min(viewport.bottom, innerHeight) - gap,
    };
    if (preferBelow)
      element.style.maxHeight = `${editorCommandHeight(anchorBounds, bounds, gap, Number.parseFloat(getComputedStyle(element).getPropertyValue("--space-12")) * 2)}px`;
    const size = element.getBoundingClientRect();
    const position = editorPopoverPosition({
      anchor: anchorBounds,
      bounds,
      width: size.width,
      height: size.height,
      gap,
      preferBelow,
      align: preferBelow || element.classList.contains("is-link-editing") ? "start" : "center",
    });
    element.style.left = `${position.left - root.left}px`;
    element.style.top = `${position.top - root.top}px`;
    element.setAttribute("data-placement", "floating");
    element.setAttribute("data-positioned", "true");
  }

  createEffect(
    () => ({
      popover: popover(),
      formatting: formattingElement(),
      command: commandElement(),
      toolbarVoice: toolbarVoiceActive(),
    }),
    (state) => {
      if (state.popover.kind === "closed") return;
      const active = state.popover;
      let disposed = false;
      const position = () => {
        if (disposed) return;
        if (active.kind === "toolbar") placePopover(state.formatting, active.toolbar.range, false);
        else placePopover(state.command, active.menu.range, true);
      };
      const viewport = options.documentElement()?.closest(".ticket-workspace");
      const dismiss = (event: PointerEvent) => {
        if (toolbarVoiceActive()) return;
        if (
          active.kind === "toolbar" &&
          event.target instanceof Node &&
          !state.formatting?.contains(event.target)
        ) {
          setPopover({ kind: "closed" });
        }
      };
      const observer = new ResizeObserver(position);
      if (active.kind === "toolbar" && state.formatting) observer.observe(state.formatting);
      if (active.kind === "slash" && state.command) observer.observe(state.command);
      if (viewport) observer.observe(viewport);
      viewport?.addEventListener("scroll", position);
      window.addEventListener("resize", position);
      document.addEventListener("pointerdown", dismiss);
      onSettled(position);
      return () => {
        disposed = true;
        observer.disconnect();
        viewport?.removeEventListener("scroll", position);
        window.removeEventListener("resize", position);
        document.removeEventListener("pointerdown", dismiss);
      };
    },
  );

  function updateSelectionToolbar(element: HTMLElement) {
    if (editors.has(element)) activeEditorElement = element;
    if (toolbarVoiceActive()) return;
    if (element.getAttribute("contenteditable") !== "true") {
      setPopover((current) => (current.kind === "toolbar" ? { kind: "closed" } : current));
      return;
    }
    const selection = window.getSelection();
    if (
      !selection ||
      selection.rangeCount === 0 ||
      selection.isCollapsed ||
      !element.contains(selection.anchorNode)
    ) {
      setPopover((current) =>
        current.kind === "toolbar" && !current.linkEditing ? { kind: "closed" } : current,
      );
      return;
    }
    const range = selection.getRangeAt(0).cloneRange();
    setPopover({ kind: "toolbar", toolbar: { element, range }, linkEditing: false });
  }

  function restoreSelection(range: Range) {
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  function syncSurface(element: HTMLElement) {
    element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "formatBackColor" }));
  }

  function applyFormat(command: DocumentFormat) {
    const current = popover();
    if (current.kind !== "toolbar") return;
    setToolbarVoiceActive(false);
    editors.get(current.toolbar.element)?.format(command, current.toolbar.range);
    setPopover({ kind: "closed" });
  }

  function applyToolbarVoiceTranscript(transcript: string) {
    const current = popover();
    setToolbarVoiceActive(false);
    setPopover({ kind: "closed" });
    if (current.kind !== "toolbar") return;
    editors.get(current.toolbar.element)?.insertText(transcript, current.toolbar.range);
  }

  function handleEditorVoiceStateChange(active: boolean) {
    setEditorVoiceActive(active);
    if (!active) pendingVoiceTarget = undefined;
  }

  function applyEditorVoiceTranscript(transcript: string) {
    const target = pendingVoiceTarget ?? activeEditorElement;
    pendingVoiceTarget = undefined;
    resolveVoiceEditor(target)?.insertText(transcript);
  }

  function startLinkEditing() {
    setPopover((current) =>
      current.kind === "toolbar" ? { ...current, linkEditing: true } : current,
    );
  }

  function closeFormatting() {
    const current = popover();
    setToolbarVoiceActive(false);
    setPopover({ kind: "closed" });
    if (current.kind === "toolbar") {
      current.toolbar.element.focus({ preventScroll: true });
      restoreSelection(current.toolbar.range);
    }
  }

  function applyLink(href: string) {
    const current = popover();
    if (current.kind !== "toolbar") return;
    setToolbarVoiceActive(false);
    editors.get(current.toolbar.element)?.link(href, current.toolbar.range);
    setPopover({ kind: "closed" });
  }

  function slashRange(element: HTMLElement) {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const container = range.startContainer;
    if (
      container.nodeType !== Node.TEXT_NODE ||
      !element.contains(container) ||
      range.startOffset < 1
    ) {
      return;
    }
    const token = documentSlash((container.textContent ?? "").slice(0, range.startOffset));
    if (token) return { range: range.cloneRange(), ...token };
  }

  function updateSlashMenu(element: HTMLElement) {
    if (editors.has(element)) activeEditorElement = element;
    const command = slashRange(element);
    if (!command) {
      setPopover((current) => (current.kind === "slash" ? { kind: "closed" } : current));
      return;
    }
    setPopover({ kind: "slash", menu: { element, ...command }, index: 0 });
  }

  function removeSlash(menu: SlashMenu) {
    const handle = editors.get(menu.element);
    if (handle) {
      handle.removeSlash();
      return;
    }
    const container = menu.range.startContainer;
    if (container.nodeType !== Node.TEXT_NODE || menu.range.startOffset < 1) return;
    const text = container as Text;
    const nextOffset = menu.range.startOffset - menu.length;
    if (text.data.at(nextOffset) !== "/") return;
    text.deleteData(nextOffset, menu.length);
    menu.range.setStart(text, nextOffset);
    menu.range.collapse(true);
    restoreSelection(menu.range);
    syncSurface(menu.element);
  }

  function insertSpecificationBlock(block: SlashBlock) {
    const current = popover();
    if (current.kind !== "slash") return;
    removeSlash(current.menu);
    setPopover({ kind: "closed" });
    if (block === "voice") {
      activeEditorElement = current.menu.element;
      pendingVoiceTarget = current.menu.element;
      triggerEditorVoice();
      return;
    }
    if (block !== "acceptance" && block !== "non-goal") {
      editors.get(current.menu.element)?.format(block);
      return;
    }
    if (block === "acceptance") options.onAppendAcceptance();
    else options.onAppendNonGoal();
  }

  function editorKeyDown(event: KeyboardEvent, element: HTMLElement) {
    const current = popover();
    if (current.kind === "slash" && current.menu.element === element) {
      const optionsList = filteredSlashBlocks();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!optionsList.length) return;
        setPopover((prev) =>
          prev.kind === "slash"
            ? {
                ...prev,
                index:
                  event.key === "ArrowDown"
                    ? (prev.index + 1) % optionsList.length
                    : (prev.index - 1 + optionsList.length) % optionsList.length,
              }
            : prev,
        );
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        const block = optionsList[current.index] ?? optionsList[0];
        if (block) insertSpecificationBlock(block.id);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setPopover({ kind: "closed" });
        return;
      }
    }
    if (element.getAttribute("data-field") === "title" && event.key === "Enter") {
      event.preventDefault();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && options.hasChanges()) {
      event.preventDefault();
      options.onSaveChanges();
      return;
    }
    if (event.key === "Escape") {
      if (toolbarVoiceActive() || editorVoiceActive()) return;
      event.preventDefault();
      options.onCancelEditing();
    }
  }

  function clearPopovers() {
    setToolbarVoiceActive(false);
    setPopover({ kind: "closed" });
  }

  function resetTicketPopovers() {
    setToolbarVoiceActive(false);
    pendingVoiceTarget = undefined;
    activeEditorElement = undefined;
    setPopover({ kind: "closed" });
  }

  function registerEditor(element: HTMLElement, handle: DocumentEditor) {
    editors.set(element, handle);
    if (element.dataset["field"] === "summary" || !primaryEditorElement?.isConnected) {
      primaryEditorElement = element;
    }
  }

  return {
    popover,
    selectionToolbar,
    slashMenu,
    slashIndex,
    linkEditing,
    toolbarVoiceActive,
    setToolbarVoiceActive,
    editorVoiceActive,
    voiceEditable,
    filteredSlashBlocks,
    setFormattingElement,
    setCommandElement,
    setEditorVoiceElement,
    trackFocusedElement,
    applyFormat,
    applyToolbarVoiceTranscript,
    handleEditorVoiceStateChange,
    applyEditorVoiceTranscript,
    startLinkEditing,
    closeFormatting,
    applyLink,
    insertSpecificationBlock,
    updateSelectionToolbar,
    updateSlashMenu,
    editorKeyDown,
    clearPopovers,
    resetTicketPopovers,
    registerEditor,
  };
}

export type TicketEditorPopoversController = ReturnType<typeof createTicketEditorPopovers>;

export function TicketEditorPopovers(props: { controller: TicketEditorPopoversController }) {
  return (
    <>
      <Show when={props.controller.voiceEditable()}>
        <div
          ref={props.controller.setEditorVoiceElement}
          class={`ticket-editor-voice-anchor${props.controller.editorVoiceActive() ? " is-active" : ""}`}
          role="toolbar"
          aria-label="Voice dictation"
          onMouseDown={(event) => event.preventDefault()}
        >
          <VoiceInputButton
            compact
            onStateChange={props.controller.handleEditorVoiceStateChange}
            onTranscript={props.controller.applyEditorVoiceTranscript}
          />
        </div>
      </Show>

      <Show when={props.controller.selectionToolbar()}>
        {(_toolbar) => (
          <div
            ref={props.controller.setFormattingElement}
            class={`selection-toolbar${props.controller.linkEditing() ? " is-link-editing" : ""}${props.controller.toolbarVoiceActive() ? " is-voice-active" : ""}`}
            role="toolbar"
            aria-label="Text formatting"
            onMouseDown={(event) => {
              if (!props.controller.linkEditing()) event.preventDefault();
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || props.controller.toolbarVoiceActive()) return;
              event.preventDefault();
              event.stopPropagation();
              props.controller.closeFormatting();
            }}
          >
            <Show
              when={props.controller.linkEditing()}
              fallback={
                <>
                  <button
                    type="button"
                    aria-label="Heading"
                    title="Heading"
                    onClick={() => props.controller.applyFormat("heading")}
                  >
                    H
                  </button>
                  <button
                    type="button"
                    aria-label="Bullet list"
                    title="Bullet list"
                    onClick={() => props.controller.applyFormat("bullet-list")}
                  >
                    •
                  </button>
                  <button
                    type="button"
                    aria-label="Checklist"
                    title="Checklist"
                    onClick={() => props.controller.applyFormat("checklist")}
                  >
                    ☐
                  </button>
                  <span class="selection-toolbar-divider" aria-hidden="true" />
                  <button
                    type="button"
                    aria-label="Bold"
                    onClick={() => props.controller.applyFormat("bold")}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    class="italic"
                    aria-label="Italic"
                    onClick={() => props.controller.applyFormat("italic")}
                  >
                    I
                  </button>
                  <button
                    type="button"
                    aria-label="Code"
                    onClick={() => props.controller.applyFormat("code")}
                  >
                    Code
                  </button>
                  <button type="button" onClick={props.controller.startLinkEditing}>
                    Link
                  </button>
                  <span class="selection-toolbar-voice">
                    <VoiceInputButton
                      compact
                      onStateChange={props.controller.setToolbarVoiceActive}
                      onTranscript={props.controller.applyToolbarVoiceTranscript}
                    />
                  </span>
                </>
              }
            >
              <DocumentLinkEditor
                inputLabel="Link URL"
                onInsert={props.controller.applyLink}
                onCancel={props.controller.closeFormatting}
              />
            </Show>
          </div>
        )}
      </Show>

      <Show when={props.controller.slashMenu()}>
        {(_menu) => (
          <div
            ref={props.controller.setCommandElement}
            class="specification-command-menu caret-command-menu"
            role="menu"
            aria-label="Specification blocks"
          >
            <For each={props.controller.filteredSlashBlocks()}>
              {(block, index) => (
                <>
                  <Show
                    when={
                      index() > 0 &&
                      block.section === "document" &&
                      props.controller.filteredSlashBlocks()[index() - 1]?.section === "ticket"
                    }
                  >
                    <hr class="slash-menu-separator" />
                  </Show>
                  <button
                    type="button"
                    role="menuitem"
                    class={props.controller.slashIndex() === index() ? "active" : undefined}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => props.controller.insertSpecificationBlock(block.id)}
                  >
                    <span class="slash-menu-label">{block.label}</span>
                    <Show when={block.command}>
                      {(command) => (
                        <span class="slash-command-hint" aria-hidden="true">
                          {command()}
                        </span>
                      )}
                    </Show>
                  </button>
                </>
              )}
            </For>
            <Show when={!props.controller.filteredSlashBlocks().length}>
              <small>No matching blocks</small>
            </Show>
          </div>
        )}
      </Show>
    </>
  );
}
