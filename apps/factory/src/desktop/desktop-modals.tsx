import { Show } from "solid-js";
import { type createProjectSetupInteraction, ProjectSetupPanel } from "../setup/panel";
import { SettingsDialog } from "../ui/settings-dialog";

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
              : "New project"
          }
          subtitle={
            setup().draft()?.state === "created"
              ? "Setting up your new project."
              : "Start from a ready-to-use app or import an existing Git repository."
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
