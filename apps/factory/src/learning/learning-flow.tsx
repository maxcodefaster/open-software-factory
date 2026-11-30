import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  Show,
  untrack,
} from "solid-js";
import type { LearningView } from "#conversation-domain/learning";
import {
  type LearningFlowPipelineItem,
  learningFlowLayout,
  learningFlowPipelineItems,
  learningFlowRecords,
} from "./flow";
import { LearningFlowPreview } from "./flow-preview";
import "./learning-flow.css";

const PAGE_SIZE = 4;

const day = (value: string) =>
  new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const timestamp = (value: string) =>
  new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
const label = (value: string) => {
  if (value.length <= 38) return value;
  return `${value.slice(0, 35).replace(/\s+\S*$/, "")}…`;
};
const description = (value: string) =>
  value.length <= 360 ? value : `${value.slice(0, 356).trimEnd()}…`;

function itemId(item: LearningFlowPipelineItem) {
  return item.kind === "event" ? item.record.id : item.id;
}
function itemTone(item: LearningFlowPipelineItem) {
  return item.kind === "event" ? item.record.tone : item.tone;
}
function itemMark(item: LearningFlowPipelineItem) {
  return item.kind === "event" ? item.record.mark : item.mark;
}
function itemTitle(item: LearningFlowPipelineItem) {
  return item.kind === "event" ? item.record.title : item.title;
}
function itemStatus(item: LearningFlowPipelineItem) {
  return item.kind === "event" ? item.record.status : item.status;
}
function itemTarget(item: LearningFlowPipelineItem) {
  return item.kind === "event" ? item.record.target : item.target;
}
function itemDescription(item: LearningFlowPipelineItem) {
  return item.kind === "event" ? item.record.description : item.description;
}

export function LearningFlow(props: {
  view: LearningView;
  busy?: boolean | undefined;
  onInspect: (detailId: string) => void;
  onOpenHistory?: (() => void) | undefined;
  onResumeLearning?: (() => void) | undefined;
  onScrollToReviewNow?: (() => void) | undefined;
}) {
  let field: HTMLDivElement | undefined;
  const id = `learning-flow-${createUniqueId()}`;
  const previewId = `${id}-preview`;
  const anchors = new Map<string, HTMLButtonElement>();
  type Pick = { scope: string; id: string };
  type PreviewPick = { snapshot: symbol; id: string };
  const [width, setWidth] = createSignal(680);
  const [pageOffset, setPageOffset] = createSignal(0);
  const [selection, setSelection] = createSignal<Pick>();
  const [hovered, setHovered] = createSignal<PreviewPick>();
  const [focused, setFocused] = createSignal<PreviewPick>();
  const [pulse, setPulse] = createSignal<{ snapshot: symbol }>();
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const scope = () => `${props.view.projectId}:${props.view.scope}`;
  const snapshot = createMemo(() => {
    const view = props.view;
    return Symbol(`${view.projectId}:${view.scope}`);
  });

  createEffect(scope, () => {
    setPageOffset(0);
    setSelection(undefined);
  });

  const history = createMemo(() => learningFlowRecords(props.view));
  const maxOffset = createMemo(() => Math.max(0, history().length - PAGE_SIZE));
  const clampedOffset = createMemo(() => Math.min(pageOffset(), maxOffset()));
  const records = createMemo(() => {
    const all = history();
    if (all.length <= PAGE_SIZE) return all;
    const end = all.length - clampedOffset();
    const start = Math.max(0, end - PAGE_SIZE);
    return all.slice(start, end);
  });

  const pipeline = createMemo(() => learningFlowPipelineItems(props.view, records()));
  const layout = createMemo(() => learningFlowLayout(width(), pipeline().length));

  const defaultSelectedItem = () => {
    const lastEvent = records().at(-1);
    if (lastEvent) return pipeline().find((item) => itemId(item) === lastEvent.id);
    return pipeline().find((item) => itemId(item) === "anchor:live") ?? pipeline().at(-1);
  };

  const current = () =>
    pipeline().find((item) => selection()?.scope === scope() && itemId(item) === selection()?.id) ??
    defaultSelectedItem();

  const previewRecordObj = () => {
    const context = snapshot();
    const pick = [hovered(), focused()].find((item) => item?.snapshot === context);
    if (!pick) return undefined;
    const found = pipeline().find((item) => itemId(item) === pick.id);
    return found?.kind === "event" ? found.record : undefined;
  };

  const previewItem = () => {
    const context = snapshot();
    const pick = [hovered(), focused()].find((item) => item?.snapshot === context);
    return pick ? pipeline().find((item) => itemId(item) === pick.id) : undefined;
  };

  const trace = () => {
    const interaction = pulse();
    return interaction?.snapshot === snapshot() ? [interaction] : [];
  };

  const active = () => previewItem() ?? current();
  const activeIndex = () => {
    const target = active();
    if (!target) return -1;
    return pipeline().findIndex((item) => itemId(item) === itemId(target));
  };
  const activeSegment = () => {
    const idx = activeIndex();
    return idx >= 0 ? layout().selections[idx] : undefined;
  };
  const activePaths = () => activeSegment()?.paths ?? [];

  const holdPreview = () => clearTimeout(hideTimer);
  const dismissPreview = () => {
    holdPreview();
    setHovered(undefined);
    setFocused(undefined);
    setPulse(undefined);
  };
  const leavePreview = () => {
    holdPreview();
    hideTimer = setTimeout(() => {
      setHovered(undefined);
      setPulse(undefined);
    }, 120);
  };
  function previewNode(nodeId: string, keyboard = false) {
    holdPreview();
    const activeNode = active() ?? pipeline()[0];
    if (activeNode && itemId(activeNode) !== nodeId) setPulse({ snapshot: snapshot() });
    if (keyboard) setHovered(undefined);
    (keyboard ? setFocused : setHovered)({ snapshot: snapshot(), id: nodeId });
  }
  onCleanup(holdPreview);

  createEffect(
    () => true,
    () => {
      let disposed = false;
      let observer: ResizeObserver | undefined;
      let frame = 0;
      queueMicrotask(() => {
        if (disposed || !field) return;
        observer = new ResizeObserver(([entry]) => {
          if (!entry?.contentRect.width) return;
          const measured = Math.round(entry.contentRect.width);
          cancelAnimationFrame(frame);
          if (measured === width()) return;
          dismissPreview();
          frame = requestAnimationFrame(() => setWidth(measured));
        });
        observer.observe(field);
      });
      return () => {
        disposed = true;
        cancelAnimationFrame(frame);
        observer?.disconnect();
      };
    },
  );

  function handleNodeClick(item: LearningFlowPipelineItem) {
    const idValue = itemId(item);
    const selectedNode = current();
    const alreadySelected = selectedNode !== undefined && itemId(selectedNode) === idValue;
    dismissPreview();
    setSelection({ scope: scope(), id: idValue });
    setPulse({ snapshot: snapshot() });
    if (alreadySelected) {
      if (item.kind === "event") props.onInspect(item.record.detailId);
      else if (item.action === "history") props.onOpenHistory?.();
      else if (item.action === "review-now") props.onScrollToReviewNow?.();
    }
  }

  return (
    <section class="learning-flow" aria-label="Learning history overview">
      <header class="learning-flow-heading">
        <div>
          <h3>Learning pipeline</h3>
          <p>
            {history().length > 0
              ? `${history().length} ${history().length === 1 ? "decision" : "decisions"} · Click any node to inspect`
              : "Live observation flow · Click any stage for status"}
          </p>
        </div>
        <Show when={history().length > PAGE_SIZE}>
          <fieldset class="learning-flow-pager" aria-label="Browse earlier learning records">
            <button
              type="button"
              class="quiet-button"
              disabled={clampedOffset() >= maxOffset()}
              onClick={() => setPageOffset((value) => Math.min(maxOffset(), value + 1))}
            >
              ← Earlier
            </button>
            <button
              type="button"
              class="quiet-button"
              disabled={clampedOffset() <= 0}
              onClick={() => setPageOffset((value) => Math.max(0, value - 1))}
            >
              Newer →
            </button>
          </fieldset>
        </Show>
      </header>

      <div
        class="learning-flow-field"
        ref={field}
        data-mobile={layout().mobile ? "true" : "false"}
        data-tone={(() => {
          const item = active();
          return item ? itemTone(item) : "quiet";
        })()}
        data-active-record={(() => {
          const item = active();
          return item ? itemId(item) : undefined;
        })()}
        style={{ height: `${layout().height}px` }}
      >
        <svg
          class="learning-flow-drawing"
          viewBox={`0 0 ${layout().width} ${layout().height}`}
          role="img"
          aria-label="Self-learning pipeline from observed work through review decisions to the active batch. Use the labeled buttons to inspect each stage."
        >
          <defs>
            <linearGradient
              id={`${id}-threads`}
              x1="0%"
              y1="0%"
              x2={layout().mobile ? "0%" : "100%"}
              y2={layout().mobile ? "100%" : "0%"}
            >
              <stop offset="0%" stop-color="var(--color-ink)" stop-opacity="0.42" />
              <stop offset="50%" stop-color="var(--color-ink)" stop-opacity="0.24" />
              <stop offset="100%" stop-color="var(--color-ink)" stop-opacity="0.12" />
            </linearGradient>
            <linearGradient
              id={`${id}-highlight`}
              gradientUnits="userSpaceOnUse"
              x1={activeSegment()?.start.x ?? 0}
              y1={activeSegment()?.start.y ?? 0}
              x2={activeSegment()?.end.x ?? 0}
              y2={activeSegment()?.end.y ?? 0}
            >
              <stop offset="0%" stop-color="var(--flow-active)" stop-opacity="0" />
              <stop offset="18%" stop-color="var(--flow-active)" />
              <stop offset="82%" stop-color="var(--flow-active)" />
              <stop offset="100%" stop-color="var(--flow-active)" stop-opacity="0" />
            </linearGradient>
          </defs>
          <For each={layout().threads}>
            {(path) => (
              <path
                class="learning-flow-thread"
                d={path}
                style={{ stroke: `url(#${id}-threads)` }}
              />
            )}
          </For>
          <path
            class="learning-flow-ribbon"
            d={activeSegment()?.ribbon ?? ""}
            style={{ stroke: `url(#${id}-highlight)` }}
          />
          <For each={activePaths()}>
            {(path) => (
              <path
                class="learning-flow-thread learning-flow-highlight"
                d={path}
                style={{ stroke: `url(#${id}-highlight)` }}
              />
            )}
          </For>
          <For each={trace()}>
            {() => (
              <g class="learning-flow-trace">
                <For each={[2, 6, 10]}>
                  {(strand) => (
                    <path
                      d={activePaths()[strand] ?? ""}
                      pathLength="1"
                      stroke-dasharray={`0.001 ${0.13 + strand * 0.007}`}
                    />
                  )}
                </For>
              </g>
            )}
          </For>
        </svg>

        <For each={pipeline()} keyed={itemId}>
          {(item, index) => {
            const nodeId = untrack(() => itemId(item()));
            const node = () => {
              const value = layout().nodes[index()];
              if (!value) throw new Error("The learning record has no layout node");
              return value;
            };
            const isEvent = () => item().kind === "event";
            const isSelected = () => {
              const selectedNode = current();
              return selectedNode !== undefined && itemId(selectedNode) === nodeId;
            };
            const isPreviewed = () => {
              const previewNodeItem = previewItem();
              return previewNodeItem !== undefined && itemId(previewNodeItem) === nodeId;
            };
            const livePulse = () => {
              const currentItem = item();
              return currentItem.kind === "anchor" && Boolean(currentItem.livePulse);
            };
            onCleanup(() => anchors.delete(nodeId));
            return (
              <button
                ref={(element) => {
                  anchors.set(nodeId, element);
                }}
                type="button"
                class={isEvent() ? "learning-flow-node" : "learning-flow-anchor"}
                aria-pressed={isSelected() ? "true" : "false"}
                aria-label={(() => {
                  const currentItem = item();
                  return currentItem.kind === "event"
                    ? `${day(currentItem.record.at)} ${currentItem.record.title} ${currentItem.record.status}`
                    : `${currentItem.title} · ${currentItem.status}`;
                })()}
                aria-describedby={previewRecordObj()?.id === nodeId ? previewId : undefined}
                data-tone={itemTone(item())}
                data-mark={itemMark(item())}
                data-live={livePulse() ? "true" : undefined}
                data-preview={isPreviewed() ? "true" : "false"}
                style={{ left: `${node().x - 22}px`, top: `${node().y - 22}px` }}
                onPointerEnter={(event) => {
                  if (event.pointerType !== "touch") previewNode(nodeId);
                }}
                onPointerLeave={leavePreview}
                onFocus={() => previewNode(nodeId, true)}
                onBlur={() => {
                  setFocused(undefined);
                  setPulse(undefined);
                }}
                onClick={() => handleNodeClick(item())}
              >
                <span class="learning-flow-seed" aria-hidden="true" />
                <span
                  class="learning-flow-label"
                  style={{
                    left: `${node().label.x - node().x + 22}px`,
                    top: `${node().label.y - node().y + 22}px`,
                    width: `${node().label.width}px`,
                  }}
                >
                  <Show
                    when={item().kind === "event"}
                    fallback={<span class="learning-flow-date">{itemTarget(item())}</span>}
                  >
                    <span class="learning-flow-date">
                      {day(
                        (item() as Extract<LearningFlowPipelineItem, { kind: "event" }>).record.at,
                      )}
                    </span>
                  </Show>{" "}
                  <span class="learning-flow-name">{label(itemTitle(item()))}</span>{" "}
                  <span class="learning-flow-status">{itemStatus(item())}</span>
                </span>
              </button>
            );
          }}
        </For>
      </div>

      <Show when={current()}>
        {(selected) => (
          <div class="learning-flow-detail" data-tone={itemTone(selected())}>
            <div class="learning-flow-detail-copy" aria-live="polite" aria-atomic="true">
              <p class="learning-flow-meta">
                <span>{itemTarget(selected())}</span>
                <span class="learning-flow-outcome">{itemStatus(selected())}</span>
                <Show when={selected().kind === "event"}>
                  <span class="learning-flow-timestamp">
                    {timestamp(
                      (selected() as Extract<LearningFlowPipelineItem, { kind: "event" }>).record
                        .at,
                    )}{" "}
                    UTC
                  </span>
                </Show>
              </p>
              <h4>{itemTitle(selected())}</h4>
              <p class="learning-flow-description">{description(itemDescription(selected()))}</p>
            </div>
            <div class="learning-flow-detail-actions">
              <Show when={selected().kind === "event"}>
                <button
                  type="button"
                  class="quiet-button learning-flow-inspect"
                  onClick={() => {
                    dismissPreview();
                    const entry = selected();
                    if (entry.kind === "event") props.onInspect(entry.record.detailId);
                  }}
                >
                  Inspect decision &amp; evidence
                </button>
              </Show>
              <Show
                when={
                  selected().kind === "anchor" &&
                  (selected() as Extract<LearningFlowPipelineItem, { kind: "anchor" }>).action ===
                    "review-now" &&
                  props.onScrollToReviewNow
                }
              >
                <button
                  type="button"
                  class="primary-button"
                  disabled={props.busy}
                  onClick={() => props.onScrollToReviewNow?.()}
                >
                  Review waiting batch
                </button>
              </Show>
              <Show
                when={
                  selected().kind === "anchor" &&
                  (selected() as Extract<LearningFlowPipelineItem, { kind: "anchor" }>).action ===
                    "resume" &&
                  props.onResumeLearning
                }
              >
                <button
                  type="button"
                  class="primary-button"
                  disabled={props.busy}
                  onClick={() => props.onResumeLearning?.()}
                >
                  Resume learning
                </button>
              </Show>
              <Show
                when={
                  selected().kind === "anchor" &&
                  (selected() as Extract<LearningFlowPipelineItem, { kind: "anchor" }>).action ===
                    "history" &&
                  props.onOpenHistory
                }
              >
                <button type="button" class="quiet-button" onClick={() => props.onOpenHistory?.()}>
                  Browse review history
                </button>
              </Show>
            </div>
          </div>
        )}
      </Show>

      <LearningFlowPreview
        id={previewId}
        record={previewRecordObj()}
        anchor={anchors.get(previewRecordObj()?.id ?? "")}
        onHold={holdPreview}
        onLeave={leavePreview}
        onDismiss={dismissPreview}
      />
    </section>
  );
}
