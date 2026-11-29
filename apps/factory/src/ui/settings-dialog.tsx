import type { JSX } from "@solidjs/web";
import { createEffect, onCleanup, Show } from "solid-js";
import { Icon } from "../icon";
import "./settings-dialog.css";

export function SettingsDialog(props: {
  open: boolean;
  title: string;
  subtitle?: string | undefined;
  wide?: boolean | undefined;
  closeDisabled?: boolean | undefined;
  onClose: () => void;
  children: JSX.Element;
  footer?: JSX.Element | undefined;
}) {
  let dialog: HTMLDialogElement | undefined;
  let opener: HTMLElement | undefined;
  const titleID = `settings-dialog-${crypto.randomUUID()}`;

  function restoreFocus() {
    const previous = opener;
    opener = undefined;
    if (!previous?.isConnected) return;
    queueMicrotask(() => {
      const active = document.activeElement;
      const focusLost =
        !active ||
        active === document.body ||
        active === document.documentElement ||
        dialog?.contains(active);
      if (focusLost && previous.isConnected) previous.focus({ preventScroll: true });
    });
  }

  createEffect(
    () => props.open,
    (open) => {
      const element = dialog;
      if (!element) return;
      if (open) {
        if (
          document.activeElement instanceof HTMLElement &&
          !element.contains(document.activeElement)
        ) {
          opener = document.activeElement;
        }
        if (!element.open) element.showModal();
      } else {
        if (element.open) element.close();
        restoreFocus();
      }
    },
  );

  onCleanup(() => {
    if (dialog?.open) dialog.close();
  });

  function requestClose() {
    if (props.closeDisabled) return;
    props.onClose();
  }

  return (
    <dialog
      ref={dialog}
      class="settings-dialog"
      data-wide={props.wide ? "true" : undefined}
      aria-labelledby={titleID}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onPointerDown={(event) => {
        if (event.target === dialog) requestClose();
      }}
    >
      <Show when={props.open}>
        <header class="settings-dialog-header">
          <div class="settings-dialog-title">
            <h2 id={titleID}>{props.title}</h2>
            <Show when={props.subtitle}>
              <p>{props.subtitle}</p>
            </Show>
          </div>
          <button
            type="button"
            class="bare-icon settings-dialog-close"
            aria-label={`Close ${props.title}`}
            title={`Close ${props.title}`}
            disabled={props.closeDisabled}
            onClick={requestClose}
          >
            <Icon name="close" />
          </button>
        </header>
        <div class="settings-dialog-body">{props.children}</div>
        <Show when={props.footer}>
          <footer class="settings-dialog-footer">{props.footer}</footer>
        </Show>
      </Show>
    </dialog>
  );
}
