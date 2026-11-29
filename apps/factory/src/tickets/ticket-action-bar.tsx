import type { JSX } from "@solidjs/web";
import { children, For } from "solid-js";
import { useAttachmentPending } from "../attachments/ui";
import { WorkspaceActionBar } from "../ui/workspace-actions";

export type TicketHeaderAction = {
  id: string;
  label: string;
  disabled?: boolean;
  title?: string | undefined;
  describedBy?: string | undefined;
  primary?: boolean;
  persistent?: boolean;
  danger?: boolean;
  run(): void;
};

/** Frequent actions remain visible; secondary actions stay in the trailing menu. */
export function TicketActionBar(props: {
  actions: readonly TicketHeaderAction[];
  menu?: JSX.Element;
  people?: JSX.Element;
  collapsible?: boolean;
}) {
  const menu = children(() => props.menu);
  const uploading = useAttachmentPending();
  const primary = () => props.actions.find((action) => action.primary)?.id;
  const ordered = () => [
    ...props.actions.filter((action) => action.id === primary()),
    ...props.actions.filter((action) => action.id !== primary()),
  ];
  return (
    <WorkspaceActionBar
      class="ticket-header-actions"
      label="Ticket actions"
      hasPrimary={Boolean(primary())}
      collapsible={props.collapsible ?? Boolean(menu())}
    >
      <For each={ordered()} keyed={(action) => action.id}>
        {(action) => (
          <button
            type="button"
            class="workspace-action ticket-header-action"
            data-primary={action().id === primary() ? "true" : undefined}
            data-persistent={action().persistent ? "true" : undefined}
            data-danger={action().danger ? "true" : undefined}
            disabled={action().disabled || uploading()}
            title={uploading() ? "Wait for file preparation to finish." : action().title}
            aria-describedby={action().describedBy}
            onClick={() => action().run()}
          >
            {action().label}
          </button>
        )}
      </For>
      {props.people}
      {menu()}
    </WorkspaceActionBar>
  );
}
