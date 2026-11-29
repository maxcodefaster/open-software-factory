import { For } from "solid-js";
import { SettingsDialog } from "../ui/settings-dialog";
import "./keyboard-shortcuts.css";

interface ShortcutGroup {
  readonly title: string;
  readonly items: ReadonlyArray<{
    readonly label: string;
    readonly keys: readonly string[];
  }>;
}

const isMac = () =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform ?? "");

export function KeyboardShortcutsDialog(props: { open: () => boolean; onClose: () => void }) {
  const mod = () => (isMac() ? "⌘" : "Ctrl");

  const groups = (): readonly ShortcutGroup[] => [
    {
      title: "Navigation",
      items: [
        { label: "Quick jump & commands", keys: [mod(), "K"] },
        { label: "Toggle Orchestrator chat", keys: [mod(), "J"] },
        { label: "Go to Home board", keys: ["G", "H"] },
        { label: "Go to Wiki", keys: ["G", "W"] },
        { label: "Go to IDE", keys: ["G", "I"] },
        { label: "Go to Preview", keys: ["G", "P"] },
        { label: "Open Settings", keys: [mod(), ","] },
      ],
    },
    {
      title: "Tickets & Writing",
      items: [
        { label: "New manual ticket (on Home)", keys: ["N"] },
        { label: "Move across Board cards", keys: ["J", "K"] },
        { label: "Open focused Board card", keys: ["Enter"] },
        { label: "Open space beside current view", keys: ["⌥", "Click"] },
        { label: "Insert block or /voice dictation", keys: ["/"] },
        { label: "Send or queue message in composer", keys: ["Enter"] },
        { label: "New line in composer", keys: ["Shift", "Enter"] },
      ],
    },
    {
      title: "Panels & Controls",
      items: [
        { label: "Reset split width", keys: ["Double-click divider"] },
        { label: "Navigate menus & threads", keys: ["↑", "↓", "Enter"] },
        { label: "Dismiss popover or dialog", keys: ["Esc"] },
        { label: "Show keyboard shortcuts", keys: ["?"] },
      ],
    },
  ];

  return (
    <SettingsDialog
      open={props.open()}
      title="Keyboard shortcuts"
      subtitle="Move across Factory without lifting your hands from the keyboard."
      onClose={props.onClose}
    >
      <div class="shortcuts-grid">
        <For each={groups()}>
          {(group) => (
            <section class="shortcuts-group" aria-label={group.title}>
              <h3>{group.title}</h3>
              <ul class="shortcuts-list">
                <For each={group.items}>
                  {(item) => (
                    <li class="shortcuts-row">
                      <span>{item.label}</span>
                      <span class="shortcuts-keys">
                        <For each={item.keys}>{(key) => <kbd>{key}</kbd>}</For>
                      </span>
                    </li>
                  )}
                </For>
              </ul>
            </section>
          )}
        </For>
      </div>
    </SettingsDialog>
  );
}
