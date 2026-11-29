import type { Accessor, SourceAccessor } from "solid-js";
import { For, Show } from "solid-js";
import type { DesktopBackgroundKey } from "#interface-domain/background";
import type { DesktopBackground } from "../artworks";
import { Icon } from "../icon";
import type { DesktopProject } from "./contracts";

export interface WallpaperPickerProps {
  selectedProject: Accessor<DesktopProject | undefined>;
  selectedProjectID: SourceAccessor<string | undefined>;
  canManageProject: () => boolean;
  backgroundSaves: SourceAccessor<Record<string, boolean>>;
  backgroundChoices: SourceAccessor<DesktopBackground[]>;
  backgroundPickerExpanded: Accessor<boolean>;
  desktopBackgroundKey: () => DesktopBackgroundKey;
  chooseDesktopBackground: (key: DesktopBackgroundKey) => Promise<void>;
  setBackgroundPickerExpanded: (value: boolean | ((previous: boolean) => boolean)) => boolean;
  popoverRef?: (element: HTMLElement) => void;
  id?: string;
}

export function WallpaperPickerPopover(props: WallpaperPickerProps) {
  return (
    <section
      class="floating-menu settings-menu wallpaper-menu"
      id={props.id ?? "wallpaper-popover"}
      aria-label="Project background"
      ref={props.popoverRef}
    >
      <Show
        when={props.selectedProject()}
        fallback={<p class="background-hint">Select a Project to change its background.</p>}
      >
        {(project) => (
          <fieldset
            class="background-picker"
            aria-busy={props.backgroundSaves()[props.selectedProjectID() ?? ""] ? "true" : "false"}
          >
            <legend>Project background</legend>
            <p class="background-hint">
              Shared with everyone in {project().name}.
              <Show when={!props.canManageProject()}> Only project managers can change it.</Show>
            </p>
            <div class="background-options" id="background-options">
              <For each={props.backgroundChoices()}>
                {(background, index) => (
                  <button
                    type="button"
                    class={`background-option background-${background.key}`}
                    hidden={!props.backgroundPickerExpanded() && index() >= 2}
                    aria-pressed={
                      props.desktopBackgroundKey() === background.key ? "true" : "false"
                    }
                    disabled={!props.canManageProject()}
                    aria-disabled={
                      props.backgroundSaves()[props.selectedProjectID() ?? ""] ? "true" : undefined
                    }
                    onClick={() => void props.chooseDesktopBackground(background.key)}
                  >
                    <span class="background-preview" aria-hidden="true" />
                    <span class="background-copy">
                      <strong>{background.title}</strong>
                      <small>
                        {background.artist}, {background.date}
                      </small>
                    </span>
                    <span class="background-selection" aria-hidden="true" />
                  </button>
                )}
              </For>
            </div>
            <button
              type="button"
              class="background-expand"
              aria-expanded={props.backgroundPickerExpanded() ? "true" : "false"}
              aria-controls="background-options"
              onClick={() => props.setBackgroundPickerExpanded((expanded) => !expanded)}
            >
              <Show when={!props.backgroundPickerExpanded()}>
                <span class="background-peek" aria-hidden="true">
                  <span class={`background-option background-${props.backgroundChoices()[2]?.key}`}>
                    <span class="background-preview" />
                    <span class="background-copy">
                      <strong>{props.backgroundChoices()[2]?.title}</strong>
                      <small>
                        {props.backgroundChoices()[2]?.artist}, {props.backgroundChoices()[2]?.date}
                      </small>
                    </span>
                  </span>
                </span>
              </Show>
              <span class="background-expand-label">
                {props.backgroundPickerExpanded()
                  ? "Show fewer backgrounds"
                  : `Show all ${props.backgroundChoices().length} backgrounds`}
                <Icon name="chevron" />
              </span>
            </button>
            <Show when={props.backgroundSaves()[props.selectedProjectID() ?? ""]}>
              <p class="background-hint" role="status">
                Saving project background…
              </p>
            </Show>
          </fieldset>
        )}
      </Show>
    </section>
  );
}
