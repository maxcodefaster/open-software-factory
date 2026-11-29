import { Portal } from "@solidjs/web";
import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from "solid-js";
import { Icon } from "../icon";
import "./runtime-context-picker.css";

export type RuntimeContextGroup = "project" | "ticket" | "other";

export interface RuntimeContextOption {
  id: string;
  label: string;
  triggerLabel?: string | undefined;
  badge?: string | undefined;
  detail?: string | undefined;
  group: RuntimeContextGroup;
}

export interface RuntimeContextPickerProps {
  ariaLabel: string;
  options: readonly RuntimeContextOption[];
  selectedID: string;
  fallbackLabel?: string | undefined;
  projectGroupLabel?: string | undefined;
  ticketGroupLabel?: string | undefined;
  otherGroupLabel?: string | undefined;
  singleOptionNote?: string | undefined;
  onSelect: (id: string) => void;
}

interface GroupedSection {
  key: RuntimeContextGroup;
  label: string;
  items: RuntimeContextOption[];
}

export function RuntimeContextPicker(props: RuntimeContextPickerProps) {
  const menuID = `runtime-context-${createUniqueId()}`;
  const [open, setOpen] = createSignal(false);
  const [position, setPosition] = createSignal<{
    left: number;
    top: number;
    placement: "bottom" | "top";
  }>({ left: 0, top: 0, placement: "bottom" });

  let triggerRef: HTMLButtonElement | undefined;
  let popoverRef: HTMLDivElement | undefined;
  let pendingFocus: "selected" | "first" | "last" = "selected";

  const sections = createMemo<GroupedSection[]>(() => {
    const project: RuntimeContextOption[] = [];
    const ticket: RuntimeContextOption[] = [];
    const other: RuntimeContextOption[] = [];
    for (const option of props.options) {
      if (option.group === "project") project.push(option);
      else if (option.group === "ticket") ticket.push(option);
      else other.push(option);
    }
    const grouped: GroupedSection[] = [];
    if (project.length > 0) {
      grouped.push({
        key: "project",
        label: props.projectGroupLabel ?? "Project (main)",
        items: project,
      });
    }
    if (ticket.length > 0) {
      grouped.push({
        key: "ticket",
        label: props.ticketGroupLabel ?? "Ticket Branches",
        items: ticket,
      });
    }
    if (other.length > 0) {
      grouped.push({
        key: "other",
        label: props.otherGroupLabel ?? "Other Workspaces",
        items: other,
      });
    }
    return grouped;
  });

  const selectedOption = createMemo(() => {
    const exact = props.options.find((option) => option.id === props.selectedID);
    if (exact) return exact;
    return props.fallbackLabel ? undefined : props.options[0];
  });

  const isSingle = () => props.options.length <= 1;

  const triggerTitle = () => {
    const current = selectedOption();
    if (!current) return props.fallbackLabel ?? props.ariaLabel;
    const text = current.triggerLabel ?? current.label;
    return current.badge && !text.startsWith(current.badge) ? `${current.badge} · ${text}` : text;
  };

  const triggerDisplayText = () => {
    const current = selectedOption();
    if (!current) return props.fallbackLabel ?? "";
    return current.triggerLabel ?? current.label;
  };

  const triggerBadge = () => {
    const current = selectedOption();
    if (!current?.badge || current.group === "project") return undefined;
    return current.badge;
  };

  function updatePosition() {
    if (!triggerRef) return;
    const anchor = triggerRef.getBoundingClientRect();
    const pad = 8;
    const gap = 6;
    const width = popoverRef?.offsetWidth ?? 260;
    const height = popoverRef?.offsetHeight ?? 200;

    let left = Math.max(pad, Math.min(anchor.left, window.innerWidth - width - pad));
    let top = anchor.bottom + gap;
    let placement: "bottom" | "top" = "bottom";

    if (top + height > window.innerHeight - pad && anchor.top - gap - height >= pad) {
      top = anchor.top - gap - height;
      placement = "top";
    } else if (top + height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - height - pad);
    }

    if (Number.isNaN(left)) left = pad;
    if (Number.isNaN(top)) top = pad;
    setPosition({ left, top, placement });
  }

  function close(restoreFocus: boolean) {
    if (!open()) return;
    setOpen(false);
    if (restoreFocus) {
      queueMicrotask(() => triggerRef?.focus({ preventScroll: true }));
    }
  }

  function openMenu(focusTarget: "selected" | "first" | "last" = "selected") {
    if (props.options.length === 0) return;
    pendingFocus = focusTarget;
    setOpen(true);
  }

  function toggleMenu() {
    if (open()) close(true);
    else openMenu("selected");
  }

  function chooseOption(id: string) {
    close(true);
    if (id !== props.selectedID) {
      props.onSelect(id);
    }
  }

  function onTriggerKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openMenu("first");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openMenu("last");
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleMenu();
    } else if (event.key === "Escape" && open()) {
      event.preventDefault();
      close(true);
    }
  }

  createEffect(open, (isOpen) => {
    if (!isOpen) return;
    updatePosition();
    queueMicrotask(() => {
      updatePosition();
      if (!popoverRef) return;
      const items = [
        ...popoverRef.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)'),
      ];
      if (items.length === 0) return;
      if (pendingFocus === "first") {
        items[0]?.focus({ preventScroll: true });
      } else if (pendingFocus === "last") {
        items[items.length - 1]?.focus({ preventScroll: true });
      } else {
        const selectedEl = items.find((item) => item.getAttribute("aria-selected") === "true");
        (selectedEl ?? items[0])?.focus({ preventScroll: true });
      }
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close(true);
        return;
      }
      if (event.key === "Tab") {
        close(false);
        return;
      }
      if (!popoverRef) return;
      const items = [
        ...popoverRef.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)'),
      ];
      if (items.length === 0) return;
      const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        const next = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
        items[next]?.focus({ preventScroll: true });
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        const prev =
          currentIdx < 0 ? items.length - 1 : (currentIdx - 1 + items.length) % items.length;
        items[prev]?.focus({ preventScroll: true });
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0]?.focus({ preventScroll: true });
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1]?.focus({ preventScroll: true });
      }
    };

    const onResizeOrScroll = () => updatePosition();
    const onBlur = () => close(false);

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);
    window.addEventListener("blur", onBlur);

    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
      window.removeEventListener("blur", onBlur);
    };
  });

  return (
    <div class="runtime-context-picker">
      <button
        ref={triggerRef}
        type="button"
        class="runtime-context-trigger"
        draggable={false}
        aria-label={props.ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open() ? "true" : "false"}
        aria-controls={open() ? menuID : undefined}
        data-open={open() ? "true" : "false"}
        data-selected={props.selectedID}
        data-single={isSingle() ? "true" : undefined}
        title={triggerTitle()}
        onDragStart={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onClick={toggleMenu}
        onKeyDown={onTriggerKeyDown}
      >
        <Show when={triggerBadge()}>
          {(badge) => <span class="runtime-context-trigger-badge">{badge()}</span>}
        </Show>
        <span class="runtime-context-trigger-label">{triggerDisplayText()}</span>
        <span class="runtime-context-trigger-chevron" aria-hidden="true">
          <Icon name="chevron" />
        </span>
      </button>

      <Show when={open()}>
        <Portal>
          <div
            class="runtime-context-backdrop"
            aria-hidden="true"
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              close(true);
            }}
          />
          <div
            ref={popoverRef}
            id={menuID}
            class="runtime-context-popover"
            role="listbox"
            aria-label={props.ariaLabel}
            data-placement={position().placement}
            style={{
              left: `${position().left}px`,
              top: `${position().top}px`,
            }}
          >
            <For each={sections()} keyed={(section) => section.key}>
              {(section, index) => (
                <>
                  <Show when={index() > 0}>
                    <hr class="runtime-context-separator" />
                  </Show>
                  <fieldset class="runtime-context-group">
                    <legend class="runtime-context-group-label">{section().label}</legend>
                    <For each={section().items} keyed={(item) => item.id}>
                      {(item) => {
                        const isSelected = () => item().id === props.selectedID;
                        return (
                          <button
                            type="button"
                            role="option"
                            class="runtime-context-option"
                            aria-selected={isSelected() ? "true" : "false"}
                            title={
                              item().badge ? `${item().badge} · ${item().label}` : item().label
                            }
                            onClick={() => chooseOption(item().id)}
                          >
                            <span class="runtime-context-option-check" aria-hidden="true">
                              <Show when={isSelected()}>
                                <Icon name="check" />
                              </Show>
                            </span>
                            <span class="runtime-context-option-copy">
                              <span class="runtime-context-option-row">
                                <Show when={item().badge}>
                                  {(badge) => (
                                    <span class="runtime-context-option-badge">{badge()}</span>
                                  )}
                                </Show>
                                <span class="runtime-context-option-title">{item().label}</span>
                              </span>
                              <Show when={item().detail}>
                                {(detail) => (
                                  <span class="runtime-context-option-detail">{detail()}</span>
                                )}
                              </Show>
                            </span>
                          </button>
                        );
                      }}
                    </For>
                  </fieldset>
                </>
              )}
            </For>
            <Show when={isSingle() && props.singleOptionNote}>
              {(note) => <p class="runtime-context-empty-note">{note()}</p>}
            </Show>
          </div>
        </Portal>
      </Show>
    </div>
  );
}
