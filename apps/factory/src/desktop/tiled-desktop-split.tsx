import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, Show } from "solid-js";
import { clampSplitRatio, MIN_SPLIT_PANE_PX, SPLIT_DIVIDER_PX } from "./desktop-space-state";
import "./tiled-desktop-split.css";

export interface TiledDesktopSplitProps {
  split: boolean;
  narrow: boolean;
  defaultRatio: number;
  primaryLabel: string;
  secondaryLabel: string;
  activeNarrowPane: "primary" | "secondary";
  onNarrowPaneChange: (pane: "primary" | "secondary") => void;
  ratioKey?: string | undefined;
  hidden?: boolean | undefined;
  children: JSX.Element;
}

export function TiledDesktopSplit(props: TiledDesktopSplitProps) {
  let container: HTMLDivElement | undefined;
  const [ratios, setRatios] = createSignal<Record<string, number>>({});
  const [dragging, setDragging] = createSignal(false);

  const key = () => props.ratioKey ?? "default";
  const currentRatio = () => ratios()[key()] ?? props.defaultRatio;

  function setRatio(next: number) {
    const width = container?.clientWidth ?? 1200;
    const clamped = clampSplitRatio(next, width, MIN_SPLIT_PANE_PX, SPLIT_DIVIDER_PX);
    setRatios((previous) => ({ ...previous, [key()]: clamped }));
  }

  createEffect(
    () => [props.split, props.narrow] as const,
    ([split, narrow]) => {
      if (!split || narrow) setDragging(false);
    },
  );

  function updateFromClientX(clientX: number) {
    if (!container) return;
    const bounds = container.getBoundingClientRect();
    const usable = Math.max(1, bounds.width - SPLIT_DIVIDER_PX);
    const offset = clientX - bounds.left - SPLIT_DIVIDER_PX / 2;
    setRatio((offset / usable) * 100);
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || !props.split || props.narrow) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    setDragging(true);
    updateFromClientX(event.clientX);
  }

  function onPointerMove(event: PointerEvent) {
    if (!dragging()) return;
    updateFromClientX(event.clientX);
  }

  function onPointerUp(event: PointerEvent) {
    if (!dragging()) return;
    setDragging(false);
    const element = event.currentTarget as HTMLElement;
    if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = event.shiftKey ? 10 : 5;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setRatio(currentRatio() - step);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setRatio(currentRatio() + step);
    } else if (event.key === "Home") {
      event.preventDefault();
      setRatio(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setRatio(100);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setRatio(props.defaultRatio);
    }
  }

  const desktopSplit = () => props.split && !props.narrow;

  return (
    <div
      ref={container}
      class="tiled-desktop-split"
      hidden={props.hidden}
      data-split={desktopSplit() ? "true" : "false"}
      data-narrow={props.narrow ? "true" : "false"}
      data-narrow-pane={props.activeNarrowPane}
      data-dragging={dragging() ? "true" : "false"}
      style={{
        "--split-primary": `${currentRatio()}%`,
      }}
    >
      <Show when={props.split && props.narrow}>
        <nav class="tiled-split-narrow-tabs" aria-label="Split panes">
          <button
            type="button"
            class="tiled-split-narrow-tab"
            aria-pressed={props.activeNarrowPane === "primary" ? "true" : "false"}
            onClick={() => props.onNarrowPaneChange("primary")}
          >
            {props.primaryLabel}
          </button>
          <button
            type="button"
            class="tiled-split-narrow-tab"
            aria-pressed={props.activeNarrowPane === "secondary" ? "true" : "false"}
            onClick={() => props.onNarrowPaneChange("secondary")}
          >
            {props.secondaryLabel}
          </button>
        </nav>
      </Show>
      <div class="tiled-split-panes">
        {props.children}
        <Show when={desktopSplit()}>
          <hr
            class="tiled-split-divider"
            aria-orientation="vertical"
            aria-label={`Resize ${props.primaryLabel} and ${props.secondaryLabel}`}
            data-tip="Drag to resize · Double-click to reset"
            data-tip-speed="quick"
            aria-valuenow={Math.round(currentRatio())}
            aria-valuemin={20}
            aria-valuemax={80}
            tabindex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDblClick={() => setRatio(props.defaultRatio)}
            onKeyDown={onKeyDown}
          />
        </Show>
      </div>
    </div>
  );
}
