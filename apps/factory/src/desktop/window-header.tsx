import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { Icon, type IconName } from "../icon";
import type { SplitPaneSlot } from "./desktop-space-state";
import { writeDockDragPayload } from "./top-dock";

export interface WindowHeaderProps {
  slot: SplitPaneSlot;
  icon?: IconName | undefined;
  title: string;
  subtitle?: string | undefined;
  leading?: JSX.Element;
  actions?: JSX.Element;
  split?: boolean | undefined;
  draggable?: boolean | undefined;
  onSwap?: (() => void) | undefined;
  onExpand?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  closeLabel?: string | undefined;
  onContextMenu?: ((event: MouseEvent) => void) | undefined;
}

/**
 * Universal draggable frosted-glass window titlebar shared across every OS window
 * (Orchestrator, Ticket, Ticket Chat, Wiki, IDE, Preview, Settings, Trash).
 */
export function WindowHeader(props: WindowHeaderProps) {
  const canDrag = () => Boolean(props.split) && props.draggable !== false;
  return (
    /* biome-ignore lint/a11y/noStaticElementInteractions: Window titlebar acts as a drag handle and context menu target; Swap and Close buttons provide keyboard parity. */
    <header
      class="desktop-pane-header"
      data-draggable-header={canDrag() ? "true" : "false"}
      draggable={canDrag() ? "true" : "false"}
      onDragStart={(event) => {
        if (!canDrag()) return;
        if (
          event.target instanceof HTMLElement &&
          event.target.closest("button, a, select, input, textarea")
        ) {
          event.preventDefault();
          return;
        }
        writeDockDragPayload(event, { kind: "pane", slot: props.slot });
      }}
      onContextMenu={(event) => props.onContextMenu?.(event)}
    >
      <div class="desktop-pane-header-start">
        <Show when={props.icon}>
          {(icon) => (
            <span class="desktop-pane-icon" aria-hidden="true">
              <Icon name={icon()} />
            </span>
          )}
        </Show>
        <Show when={props.leading}>{props.leading}</Show>
        <div class="desktop-pane-title-group">
          <strong class="desktop-pane-title" title={props.title}>
            {props.title}
          </strong>
          <Show when={props.subtitle}>
            {(subtitle) => (
              <span class="desktop-pane-subtitle" title={subtitle()}>
                {subtitle()}
              </span>
            )}
          </Show>
        </div>
      </div>

      <div class="desktop-pane-header-actions">
        {props.actions}
        <Show when={props.split && Boolean(props.onSwap)}>
          <button
            type="button"
            class="bare-icon window-utility-button"
            aria-label="Swap left and right panes"
            data-tip="Swap left & right panes"
            data-tip-speed="quick"
            onClick={() => props.onSwap?.()}
          >
            <span aria-hidden="true">⇄</span>
          </button>
        </Show>
        <Show when={Boolean(props.onClose)}>
          <button
            type="button"
            class="bare-icon window-close-button"
            aria-label={props.closeLabel ?? `Close ${props.title}`}
            data-tip={props.closeLabel ?? "Close"}
            onClick={() => props.onClose?.()}
          >
            <Icon name="close" />
          </button>
        </Show>
      </div>
    </header>
  );
}
