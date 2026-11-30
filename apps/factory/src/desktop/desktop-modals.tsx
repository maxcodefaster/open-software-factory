import type { Accessor, Setter, SourceAccessor } from "solid-js";
import { Show } from "solid-js";
import type { CodingReasoning } from "#conversation-domain/model-settings";
import type { PrerequisiteView } from "#ticket-domain/dependency";
import { BuildModelControls } from "../agent/build-model-controls";
import { plainFailureMessage } from "../command-error";
import { type createProjectSetupInteraction, ProjectSetupPanel } from "../setup/panel";
import { SettingsDialog } from "../ui/settings-dialog";
import type { TicketDetail } from "./contracts";
import type { ImplementationPreparation } from "./factory-agent-state";

export function ProjectSetupDialog(props: {
  setup: ReturnType<typeof createProjectSetupInteraction> | undefined;
  open: () => boolean;
  onClose: () => void;
  onSettings: () => void;
  onProject: (projectID: string) => void;
}) {
  return (
    <Show when={props.setup}>
      {(setup) => (
        <SettingsDialog
          open={props.open()}
          title={
            setup().draft()?.state === "created"
              ? (setup().draft()?.name ?? "Project setup")
              : "Project setup"
          }
          subtitle={
            setup().draft()?.state === "created"
              ? "Preparing your new project."
              : "Create a starter project or import an existing Git repository."
          }
          wide
          onClose={props.onClose}
        >
          <ProjectSetupPanel
            setup={setup()}
            onSettings={() => {
              props.onClose();
              props.onSettings();
            }}
            onProject={(projectID) => {
              props.onClose();
              props.onProject(projectID);
            }}
          />
        </SettingsDialog>
      )}
    </Show>
  );
}

export function CodingOptionsDialog(props: {
  preparation: () => ImplementationPreparation | undefined;
  setPreparation: Setter<ImplementationPreparation | undefined>;
  detail: Accessor<TicketDetail | undefined>;
  selectedProjectID: SourceAccessor<string | undefined>;
  pending: () => boolean;
  modelRelayConfigured: SourceAccessor<boolean>;
  blockersFor: (ticketID: string) => PrerequisiteView[];
  onImplement: (revisionID: string, reasoning?: CodingReasoning) => Promise<void>;
}) {
  const prepared = () => props.preparation();
  const blockers = () => {
    const ticketID = prepared()?.ticketID;
    return ticketID ? props.blockersFor(ticketID) : [];
  };

  return (
    <SettingsDialog
      open={Boolean(prepared())}
      title="Coding options"
      subtitle={props.detail()?.ticket.title}
      closeDisabled={props.pending()}
      onClose={() => props.setPreparation(undefined)}
      footer={
        <div class="control-actions">
          <button
            type="button"
            class="quiet-button"
            disabled={props.pending()}
            onClick={() => props.setPreparation(undefined)}
          >
            Cancel
          </button>
          <button
            type="button"
            class="primary-button"
            disabled={props.pending() || !props.modelRelayConfigured() || blockers().length > 0}
            onClick={() => {
              const current = prepared();
              if (current) void props.onImplement(current.revisionID, current.reasoning);
            }}
          >
            Start implementation
          </button>
        </div>
      }
    >
      <Show when={prepared()}>
        {(current) => (
          <div class="coding-options-dialog-body">
            <Show when={current().failure}>
              {(failure) => (
                <p class="form-error" role="alert">
                  {plainFailureMessage(failure())}
                </p>
              )}
            </Show>
            <p class="coding-options-note">
              Start approves this specification and begins implementation in this Ticket’s isolated
              branch workspace.
            </p>
            <div class="control-field">
              <span>Build model &amp; reasoning</span>
              <BuildModelControls
                projectID={props.selectedProjectID()}
                changeID={undefined}
                turn={undefined}
                sessionAvailable={false}
                disabled={props.pending()}
                reasoning={current().reasoning}
                onChange={(value) => {
                  props.setPreparation((previous) =>
                    previous ? { ...previous, reasoning: value } : previous,
                  );
                }}
              />
            </div>
            <Show when={!props.modelRelayConfigured()}>
              <p class="agent-configuration-note">
                Model connection required before implementation can start.
              </p>
            </Show>
            <Show when={blockers().length > 0}>
              <p class="agent-configuration-note" role="status">
                Waiting on {blockers().length}{" "}
                {blockers().length === 1 ? "prerequisite Ticket" : "prerequisite Tickets"} before
                implementation can start.
              </p>
            </Show>
          </div>
        )}
      </Show>
    </SettingsDialog>
  );
}
