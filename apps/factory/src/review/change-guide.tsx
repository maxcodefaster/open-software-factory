import { createMemo, createSignal, For, Show } from "solid-js";
import type { CandidateReviewResult } from "#conversation-domain/candidate-review";
import type { RequirementContent } from "#requirement-domain/content";
import { Icon } from "../icon";
import { forgejoSsoURL } from "../source-review";
import {
  buildCriteriaMatrix,
  classifyReviewPath,
  type FindingFilter,
  filterReviewFindings,
  summarizeFindingsScope,
} from "./change-guide-model";
import "./change-guide.css";

export interface ChangeGuideDelivery {
  readonly reviewState?: string | undefined;
  readonly reviewSummary?: string | undefined;
  readonly reviewUi?: "checked" | "not-applicable" | "unverified" | undefined;
  readonly reviewCriteria?: CandidateReviewResult["criteria"] | undefined;
  readonly reviewFindings?: CandidateReviewResult["findings"] | undefined;
  readonly verificationState?: string | undefined;
  readonly verificationSummary?: string | undefined;
  readonly actionRunUrl?: string | undefined;
  readonly pullRequestUrl?: string | undefined;
  readonly pullRequestNumber?: number | undefined;
}

function reviewBadgeLabel(delivery: ChangeGuideDelivery): {
  label: string;
  tone: "passed" | "warning" | "running" | "neutral";
} {
  const blockingCount = (delivery.reviewFindings ?? []).filter(
    (finding) => finding.severity === "blocking",
  ).length;
  if (delivery.reviewState === "passed" && delivery.verificationState === "succeeded")
    return { label: "CI & review passed", tone: "passed" };
  if (delivery.reviewState === "failed") return { label: "Auto-review failed", tone: "warning" };
  if (delivery.reviewState === "stopped") return { label: "Auto-review stopped", tone: "warning" };
  if (delivery.reviewState === "changes-requested")
    return { label: "Changes requested", tone: "warning" };
  if (delivery.reviewState === "incomplete") {
    if (delivery.verificationState === "succeeded" && blockingCount === 0) {
      return { label: "CI passed · Manual check", tone: "neutral" };
    }
    return { label: "Auto-review incomplete", tone: "warning" };
  }
  if (delivery.reviewState === "running" || delivery.reviewState === "pending")
    return { label: "Running auto-review…", tone: "running" };
  if (delivery.verificationState === "succeeded") return { label: "CI passed", tone: "passed" };
  if (delivery.verificationState === "failed") return { label: "CI failed", tone: "warning" };
  if (delivery.verificationState === "running" || delivery.verificationState === "pending")
    return { label: "Running CI…", tone: "running" };
  if (delivery.reviewState === "passed") return { label: "Review passed", tone: "passed" };
  return { label: "In progress", tone: "neutral" };
}

/**
 * Linear-style single-line collapsible PR & Checks disclosure:
 * Rests calmly as one 36px status row above the visual review canvas (no tab switchers,
 * no text wall). Clicking expands the summary, acceptance criteria matrix, and findings.
 */
export function ChangeGuide(props: {
  delivery: ChangeGuideDelivery | undefined;
  requirement: RequirementContent | undefined;
}) {
  const [filter, setFilter] = createSignal<FindingFilter>("all");

  const hasGuideData = createMemo(() => {
    const d = props.delivery;
    if (!d) return false;
    return Boolean(
      d.reviewSummary ||
        d.verificationSummary ||
        d.reviewState ||
        d.verificationState ||
        (d.reviewFindings?.length ?? 0) > 0 ||
        (d.reviewCriteria?.length ?? 0) > 0,
    );
  });

  const badge = createMemo(() => (props.delivery ? reviewBadgeLabel(props.delivery) : undefined));
  const summaryText = createMemo(
    () => props.delivery?.reviewSummary || props.delivery?.verificationSummary || "",
  );

  const criteria = createMemo(() =>
    buildCriteriaMatrix(
      props.requirement?.acceptanceCriteria ?? [],
      props.delivery?.reviewCriteria,
    ),
  );

  const passedCriteriaCount = createMemo(
    () => criteria().filter((entry) => entry.status === "passed").length,
  );

  const scope = createMemo(() => summarizeFindingsScope(props.delivery?.reviewFindings));
  const filteredFindings = createMemo(() =>
    filterReviewFindings(props.delivery?.reviewFindings, filter()),
  );

  return (
    <Show when={hasGuideData() && props.delivery}>
      {(delivery) => (
        <details class="change-guide" aria-label="Change checks and criteria">
          <summary class="change-guide-row">
            <div class="change-guide-heading-group">
              <Show when={badge()}>
                {(info) => (
                  <span class={`change-guide-pill is-${info().tone}`}>
                    <span class="change-guide-dot" aria-hidden="true" />
                    <span>{info().label}</span>
                  </span>
                )}
              </Show>
              <Show when={criteria().length > 0}>
                <span class="change-guide-inline-stat">
                  {passedCriteriaCount()}/{criteria().length} criteria verified
                </span>
              </Show>
              <Show when={delivery().reviewUi === "checked"}>
                <span class="change-guide-inline-stat">UI checked</span>
              </Show>
              <Show when={scope().totalFiles > 0}>
                <span
                  class="change-guide-inline-stat"
                  data-tip="Core implementation files shown separately from test and generated files"
                  data-tip-speed="quick"
                >
                  {scope().coreFiles} core
                  <Show when={scope().testFiles + scope().generatedFiles > 0}>
                    {" "}
                    · {scope().testFiles + scope().generatedFiles} test &amp; generated
                  </Show>
                </span>
              </Show>
            </div>
            <div class="change-guide-row-end">
              <Show
                when={
                  delivery().verificationState === "failed" &&
                  forgejoSsoURL(delivery().actionRunUrl)
                }
              >
                {(url) => (
                  <a
                    class="change-guide-pr-link"
                    href={url()}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => event.stopPropagation()}
                    data-tip="Open CI logs"
                    data-tip-speed="quick"
                  >
                    <span>View CI logs</span>
                    <span aria-hidden="true">↗</span>
                  </a>
                )}
              </Show>
              <span class="change-guide-chevron" aria-hidden="true">
                <Icon name="chevron" />
              </span>
            </div>
          </summary>

          <div class="change-guide-body">
            <Show when={summaryText()}>
              <p class="change-guide-story">{summaryText()}</p>
            </Show>

            <Show when={criteria().length > 0}>
              <div class="change-guide-section">
                <span class="change-guide-section-title">Acceptance criteria</span>
                <ul class="change-guide-criteria">
                  <For each={criteria()} keyed={(item) => item.index}>
                    {(item) => (
                      <li class="change-guide-criterion" data-status={item().status}>
                        <span class="change-guide-criterion-mark" aria-hidden="true">
                          {item().status === "passed"
                            ? "✓"
                            : item().status === "failed"
                              ? "!"
                              : "○"}
                        </span>
                        <div class="change-guide-criterion-body">
                          <span class="change-guide-criterion-text">{item().text}</span>
                          <Show when={item().evidence}>
                            {(evidence) => (
                              <details class="change-guide-evidence-details">
                                <summary>Evidence</summary>
                                <p class="change-guide-criterion-evidence">{evidence()}</p>
                              </details>
                            )}
                          </Show>
                        </div>
                      </li>
                    )}
                  </For>
                </ul>
              </div>
            </Show>

            <Show when={(delivery().reviewFindings?.length ?? 0) > 0}>
              <div class="change-guide-section">
                <div class="change-guide-findings-bar">
                  <span class="change-guide-section-title">
                    Findings ({filteredFindings().length})
                  </span>
                  <fieldset class="change-guide-filters" aria-label="Filter findings">
                    <For
                      each={
                        [
                          { id: "all", label: "All" },
                          { id: "blocking", label: `Blocking (${scope().blockingCount})` },
                          { id: "advisory", label: `Advisory (${scope().advisoryCount})` },
                          { id: "core", label: "Core files" },
                        ] as const
                      }
                    >
                      {(option) => (
                        <button
                          type="button"
                          class="change-guide-filter"
                          aria-pressed={filter() === option.id ? "true" : "false"}
                          onClick={() => setFilter(option.id)}
                        >
                          {option.label}
                        </button>
                      )}
                    </For>
                  </fieldset>
                </div>
                <ul class="change-guide-findings">
                  <For each={filteredFindings()}>
                    {(finding) => {
                      const category = () => classifyReviewPath(finding.path);
                      return (
                        <li class="change-guide-finding" data-severity={finding.severity}>
                          <details open={finding.severity === "blocking"}>
                            <summary class="change-guide-finding-summary">
                              <span class="change-guide-finding-badge">{finding.severity}</span>
                              <strong class="change-guide-finding-title">{finding.title}</strong>
                              <Show when={finding.path}>
                                {(path) => (
                                  <span
                                    class="change-guide-finding-path"
                                    data-category={category()}
                                  >
                                    {path()}
                                    <Show when={finding.line}>:{finding.line}</Show>
                                  </span>
                                )}
                              </Show>
                            </summary>
                            <div class="change-guide-finding-body">
                              <p>{finding.explanation}</p>
                              <Show when={finding.reproduction}>
                                <p class="change-guide-finding-repro">
                                  <strong>Check:</strong> {finding.reproduction}
                                </p>
                              </Show>
                            </div>
                          </details>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </div>
            </Show>
          </div>
        </details>
      )}
    </Show>
  );
}
