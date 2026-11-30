import { Show } from "solid-js";
import { Icon, type IconName } from "./icon";

type DockIcon = Extract<IconName, "home" | "knowledge" | "ticket" | "ide" | "preview" | "inbox">;

export function DockButton(props: {
  label: string;
  icon: DockIcon;
  active: boolean;
  open?: boolean;
  disabled?: boolean;
  notification?: boolean;
  count?: number | undefined;
  onClick(): void;
  onMinimize?(): void;
}) {
  const attention = () =>
    props.count === 1 ? "1 item needs your attention" : `${props.count} items need your attention`;
  return (
    <button
      type="button"
      aria-label={props.count ? `${props.label}, ${attention()}` : props.label}
      aria-pressed={props.active ? "true" : "false"}
      data-tooltip={
        props.disabled
          ? `${props.label} waits for a ready runtime`
          : props.count
            ? `${props.label}, ${attention()}`
            : props.label
      }
      disabled={props.disabled}
      onClick={() => (props.active && props.onMinimize ? props.onMinimize() : props.onClick())}
    >
      <Icon name={props.icon} />
      <Show when={props.open && !props.active}>
        <span class="open-dot" />
      </Show>
      <Show when={props.notification}>
        <span class="notification-dot" />
      </Show>
      <Show when={props.count && props.count > 0 ? props.count : undefined}>
        {(count) => (
          <span class="inbox-count" aria-hidden="true">
            {count() > 99 ? "99+" : count()}
          </span>
        )}
      </Show>
    </button>
  );
}
