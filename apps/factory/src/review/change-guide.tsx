import { createMemo, createSignal, For, Show } from "solid-js";
import type { CandidateReviewResult } from "#conversation-domain/candidate-review";
import type { RequirementContent } from "#requirement-domain/content";
import { Icon } from "../icon";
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
  readonly pullRequestUrl?: string | undefined;
  readonly pullRequestNumber?: number | undefined;
}

function reviewBadgeLabel(delivery: ChangeGuideDelivery): {
  label: string;
  tone: "passed" | "warning" | "running" | "neutral";
} {
  if (delivery.reviewState === "passed") return { label: "Intent verified", tone: "passed" };
  if (delivery.reviewState === "changes-requested")
    return { label: "Changes requested", tone: "warning" };
  if (delivery.reviewState === "running" || delivery.reviewState === "pending")
    return { label: "Reviewing intent…", tone: "running" };
  if (delivery.verificationState === "succeeded") return { label: "Checks passed", tone: "passed" };
  if (delivery.verificationState === "failed") return { label: "Checks failed", tone: "warning" };
  if (delivery.verificationState === "running" || delivery.verificationState === "pending")
    return { label: "Verifying…", tone: "running" };
  return { label: "In progress", tone: "neutral" };
}

/**
 * Linear-inspired Intent-First Change Guide:
 * Leads with the story of the change and maps acceptance criteria to verified evidence,
 * surfacing meaningful core scope separately from tests/generated files.
 */
export function ChangeGuide(props: {
  delivery: ChangeGuideDelivery | undefined;
  requirement: RequirementContent | undefined;
}) {
  const [filter, setFilter] = createSignal<FindingFilter>("all");
  const [expandedCriteria, setExpandedCriteria] = createSignal(false);

  const hasGuideData = createMemo(() => {
    const d = props.delivery;
    if (!d) return false;
    return Boolean(
      d.reviewSummary ||
        d.verificationSummary ||
        d.reviewState ||
        (d.reviewFindings?.length ?? 0) > 0 ||
        (d.reviewCriteria?.length ?? 0) > 0,
    );
  });

  const badge = createMemo(() => (props.delivery ? reviewBadgeLabel(props.delivery) : undefined));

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
        <section class="change-guide" aria-label="Change guide">
          <header class="change-guide-header">
            <div class="change-guide-heading-group">
              <span class="change-guide-eyebrow">Change guide</span>
              <Show when={badge()}>
                {(info) => (
                  <span class={`change-guide-pill is-${info().tone}`}>{info().label}</span>
                )}
              </Show>
              <Show when={delivery().reviewUi === "checked"}>
                <span class="change-guide-meta-tag">UI verified</span>
              </Show>
              <Show when={scope().totalFiles > 0}>
                <span
                  class="change-guide-scope"
                  data-tip="Core implementation files shown separately from test and generated files"
                  data-tip-speed="quick"
                >
                  {scope().coreFiles} core
                  <Show when={scope().testFiles + scope().generatedFiles > 0}>
                    {" "}
                    · {scope().testFiles + scope().generatedFiles} test/gen
                  </Show>
                </span>
              </Show>
            </div>
            <Show when={delivery().pullRequestUrl}>
              {(url) => (
                <a
                  class="change-guide-pr-link"
                  href={url()}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-tip="Inspect full branch diff in Forgejo"
                  data-tip-speed="quick"
                >
                  <span>PR #{delivery().pullRequestNumber ?? ""}</span>
                  <span aria-hidden="true">↗</span>
                </a>
              )}
            </Show>
          </header>

          <Show when={delivery().reviewSummary || delivery().verificationSummary}>
            <p class="change-guide-story">
              {delivery().reviewSummary || delivery().verificationSummary}
            </p>
          </Show>

          <Show when={criteria().length > 0}>
            <div class="change-guide-section">
              <button
                type="button"
                class="change-guide-section-toggle"
                aria-expanded={expandedCriteria() ? "true" : "false"}
                onClick={() => setExpandedCriteria((open) => !open)}
              >
                <span class="change-guide-section-title">
                  Intent &amp; acceptance criteria ({passedCriteriaCount()}/{criteria().length})
                </span>
                <Icon name="chevron" />
              </button>
              <ul class="change-guide-criteria">
                <For
                  each={expandedCriteria() ? criteria() : criteria().slice(0, 4)}
                  keyed={(item) => item.index}
                >
                  {(item) => (
                    <li class="change-guide-criterion" data-status={item().status}>
                      <span class="change-guide-criterion-mark" aria-hidden="true">
                        {item().status === "passed" ? "✓" : item().status === "failed" ? "!" : "○"}
                      </span>
                      <div class="change-guide-criterion-body">
                        <span class="change-guide-criterion-text">{item().text}</span>
                        <Show when={item().evidence}>
                          {(evidence) => (
                            <p class="change-guide-criterion-evidence">{evidence()}</p>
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
                  Review findings ({filteredFindings().length})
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
                                <span class="change-guide-finding-path" data-category={category()}>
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
        </section>
      )}
    </Show>
  );
}
