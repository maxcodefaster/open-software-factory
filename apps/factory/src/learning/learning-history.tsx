import { createSignal, For, Show } from "solid-js";
import type { LearningView } from "#conversation-domain/learning";
import { SettingsDialog } from "../ui/settings-dialog";

type Application = LearningView["applications"][number];
type Comparison = LearningView["comparisons"][number];
type Review = LearningView["reviews"][number];

function AppliedImprovements(props: {
  view: LearningView;
  busy?: boolean | undefined;
  onRollback?: ((id: string, revisionId: string) => void) | undefined;
}) {
  const [inspecting, setInspecting] = createSignal<Application | undefined>();

  return (
    <Show when={props.view.applications.length}>
      <section class="settings-section work-applied" aria-label="Applied improvements">
        <div class="settings-section-header">
          <div>
            <h4>Applied changes</h4>
            <p>
              Publication is recorded separately from impact. No measured improvement is claimed
              here.
            </p>
          </div>
        </div>
        <ol class="work-proposals">
          <For each={props.view.applications}>
            {(application) => (
              <li tabindex="-1" id={`work-application-${application.id}`} class="work-application">
                <div class="work-proposal-heading">
                  <h4>{application.title}</h4>
                  <span>{application.state === "reverted" ? "Reverted" : "Applied"}</span>
                </div>
                <p class="work-note">
                  {application.targetScope === "system"
                    ? "Factory"
                    : application.targetScope === "personal"
                      ? "Personal"
                      : application.targetScope === "project"
                        ? "Project"
                        : "Exact"}{" "}
                  {application.target.kind} · {application.targetLabel ?? "Resource"} · version{" "}
                  {application.appliedVersion} · {new Date(application.createdAt).toLocaleString()}
                </p>
                <p class="work-note">
                  {application.automatic
                    ? "Adopted under saved permission after a matched text replay."
                    : "Applied by an explicit human decision."}
                  {application.automaticRecovery
                    ? " Reverted after a matched recovery comparison."
                    : ""}{" "}
                  Later use: {application.subsequent.sampled} sampled ·{" "}
                  {application.subsequent.reviewed} reviewed · {application.subsequent.problems}{" "}
                  with problems.
                </p>
                <div class="work-proposal-actions">
                  <button
                    type="button"
                    class="quiet-button"
                    onClick={() => setInspecting(application)}
                  >
                    Inspect edit &amp; sampled uses
                  </button>
                  <Show when={application.state === "applied" && application.canRevert}>
                    <button
                      type="button"
                      class="quiet-button"
                      disabled={props.busy}
                      onClick={() =>
                        props.onRollback?.(application.id, application.appliedRevisionId)
                      }
                    >
                      Undo this edit
                    </button>
                  </Show>
                </div>
                <Show
                  when={
                    application.state === "applied" &&
                    application.canRevert &&
                    application.target.kind === "knowledge"
                  }
                >
                  <p class="work-note">
                    Check the previous text against current sources before restoring Knowledge. Do
                    not restore a disproven fact.
                  </p>
                </Show>
              </li>
            )}
          </For>
        </ol>

        <SettingsDialog
          open={Boolean(inspecting())}
          title={inspecting()?.title ?? "Applied edit"}
          subtitle="Accepted edit, revision, and later sampled uses"
          wide
          onClose={() => setInspecting(undefined)}
          footer={
            <button type="button" class="primary-button" onClick={() => setInspecting(undefined)}>
              Done
            </button>
          }
        >
          <Show when={inspecting()}>
            {(application) => (
              <>
                <p class="work-note">
                  Target <code>{application().target.id}</code> · Revision{" "}
                  <code>{application().appliedRevisionId}</code>
                </p>
                <div class="work-edit-passages">
                  <section aria-label="Previous passage">
                    <h5>Before</h5>
                    <pre>{application().edit.before}</pre>
                  </section>
                  <section aria-label="Accepted passage">
                    <h5>After</h5>
                    <pre>{application().edit.after}</pre>
                  </section>
                </div>
                <Show when={application().subsequent.cases.length}>
                  <section class="work-later-uses" aria-label="Latest sampled uses">
                    <h4>
                      Latest sampled uses · {application().subsequent.cases.length} of{" "}
                      {application().subsequent.sampled}
                    </h4>
                    <p class="work-note">
                      These cases record exact revision{" "}
                      <code>{application().appliedRevisionId}</code>.
                    </p>
                    <For each={application().subsequent.cases}>
                      {(use) => (
                        <article class="work-evidence-case">
                          <h5>
                            {use.source.activity} · {use.verdict?.fulfillment ?? "Not reviewed"} ·{" "}
                            <code>{use.source.id}</code>
                          </h5>
                          <p>{use.verdict?.explanation ?? "No settled review verdict yet."}</p>
                          <Show when={use.reviewId}>
                            <p class="work-note">
                              Review <code>{use.reviewId}</code>
                            </p>
                          </Show>
                          <For each={use.source.evidence}>
                            {(source) => (
                              <section>
                                <p class="work-note">
                                  {source.kind} · {source.id}
                                  {source.truncated ? " · excerpt" : ""}
                                </p>
                                <pre>{source.body}</pre>
                              </section>
                            )}
                          </For>
                        </article>
                      )}
                    </For>
                  </section>
                </Show>
              </>
            )}
          </Show>
        </SettingsDialog>
      </section>
    </Show>
  );
}

function CreatedTickets(props: {
  view: LearningView;
  onOpenTicket?: ((id: string, projectId: string) => void) | undefined;
}) {
  return (
    <Show when={props.view.proposals.some((proposal) => proposal.state === "ticket-created")}>
      <section class="settings-section" aria-label="Created improvement tickets">
        <h4>Improvement Tickets</h4>
        <ul class="work-created-tickets">
          <For each={props.view.proposals.filter((proposal) => proposal.ticketId)}>
            {(proposal) => (
              <li>
                <button
                  type="button"
                  class="text-button"
                  onClick={() => {
                    const projectID = props.view.projectId;
                    if (proposal.ticketId && projectID)
                      props.onOpenTicket?.(proposal.ticketId, projectID);
                  }}
                >
                  {proposal.content.title}
                </button>
                <span>Ticket created · approval still required</span>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

export function LearningEvidenceDetails(props: {
  view: LearningView;
  selectedReviewId?: string | undefined;
  selectedComparisonId?: string | undefined;
}) {
  const [activeComparison, setActiveComparison] = createSignal<Comparison | undefined>();
  const [activeReview, setActiveReview] = createSignal<Review | undefined>();

  const focusedComparison = () =>
    activeComparison() ??
    (props.selectedComparisonId
      ? props.view.comparisons.find((item) => item.id === props.selectedComparisonId)
      : undefined);

  const focusedReview = () =>
    activeReview() ??
    (props.selectedReviewId
      ? props.view.reviews.find((item) => item.id === props.selectedReviewId)
      : undefined);

  return (
    <div class="work-evidence-drawer">
      <Show when={props.view.comparisons.length}>
        <section class="work-comparisons" aria-label="Compared changes">
          <h4>Compared changes · {props.view.comparisons.length}</h4>
          <p class="work-note">
            Matched, tool-free text replays under one fixed model and rubric. This checks the
            observed instruction problem, not end-to-end Factory quality or live tool behavior.
          </p>
          <div class="settings-rows">
            <For each={props.view.comparisons}>
              {(comparison) => (
                <div class="settings-row" id={`work-comparison-${comparison.id}`}>
                  <div class="settings-row-copy">
                    <strong>
                      {comparison.title} ·{" "}
                      {comparison.phase === "recover" ? "Recovery" : "Adoption"}
                    </strong>
                    <small>
                      {comparison.result?.decision ?? comparison.state} · {comparison.modelId} ·{" "}
                      {new Date(comparison.createdAt).toLocaleString()}
                    </small>
                  </div>
                  <div class="settings-row-control">
                    <button
                      type="button"
                      class="quiet-button"
                      onClick={() =>
                        setActiveComparison(
                          focusedComparison()?.id === comparison.id ? undefined : comparison,
                        )
                      }
                    >
                      {focusedComparison()?.id === comparison.id ? "Hide details" : "Inspect"}
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>
          <Show when={focusedComparison()}>
            {(comparison) => (
              <article class="work-review">
                <p class="work-note">
                  {comparison().modelId} · {comparison().rubric} ·{" "}
                  {new Date(comparison().createdAt).toLocaleString()}
                </p>
                <Show when={comparison().reason}>
                  <p>{comparison().reason}</p>
                </Show>
                <p class="work-note">
                  {props.view.scope === "personal" ? "Personal" : "Project"} Skill{" "}
                  <code>{comparison().baselineTarget.id}</code> · baseline version{" "}
                  {comparison().baselineTarget.version} ·{" "}
                  <code>{comparison().baselineTarget.revisionId}</code>
                </p>
                <div class="work-edit-passages">
                  <section>
                    <h5>Baseline instruction</h5>
                    <pre>{comparison().before}</pre>
                  </section>
                  <section>
                    <h5>Candidate instruction</h5>
                    <pre>{comparison().after}</pre>
                  </section>
                </div>
                <For each={comparison().evidence}>
                  {(item, index) => (
                    <section class="work-evidence-case">
                      <h5>
                        Task {index() + 1} · <code>{item.id}</code>
                      </h5>
                      <For
                        each={item.evidence.filter(
                          (source) => source.kind === "task" || source.kind === "artifact",
                        )}
                      >
                        {(source) => (
                          <section>
                            <p class="work-note">
                              {source.kind} · {source.id}
                            </p>
                            <pre>{source.body}</pre>
                          </section>
                        )}
                      </For>
                      <For each={comparison().responses}>
                        {(arm, armIndex) => {
                          const verdict = () =>
                            comparison().result?.cases.find(
                              (grade) => grade.caseId === `replay:${armIndex()}:${index()}`,
                            );
                          return (
                            <section>
                              <h5>
                                {(armIndex() === 0) === comparison().candidateFirst
                                  ? "Candidate"
                                  : "Baseline"}{" "}
                                response
                              </h5>
                              <pre>
                                {arm.answers.find((answer) => answer.caseId === item.id)?.body}
                              </pre>
                              <p>
                                {verdict()?.fulfillment ?? "Not judged"} · {verdict()?.explanation}
                              </p>
                            </section>
                          );
                        }}
                      </For>
                    </section>
                  )}
                </For>
              </article>
            )}
          </Show>
        </section>
      </Show>

      <section class="work-review-history" aria-label="Review history and evidence">
        <h4>Review history &amp; evidence · {props.view.reviews.length}</h4>
        <Show
          when={props.view.reviews.length}
          fallback={
            <p class="work-note">
              No review yet. Selected work waits for six cases, 24 hours or Review now.
            </p>
          }
        >
          <div class="settings-rows">
            <For each={props.view.reviews}>
              {(review) => (
                <div class="settings-row" id={`work-review-${review.id}`}>
                  <div class="settings-row-copy">
                    <strong>
                      {review.kind === "calibration"
                        ? "Judge calibration"
                        : `${review.cases.length} work ${review.cases.length === 1 ? "case" : "cases"}`}
                    </strong>
                    <small>
                      {review.kind === "calibration" && review.state === "completed"
                        ? review.calibrated
                          ? "Passed"
                          : "Not calibrated"
                        : review.state}{" "}
                      · {review.modelId} · {new Date(review.createdAt).toLocaleString()}
                    </small>
                  </div>
                  <div class="settings-row-control">
                    <button
                      type="button"
                      class="quiet-button"
                      onClick={() =>
                        setActiveReview(focusedReview()?.id === review.id ? undefined : review)
                      }
                    >
                      {focusedReview()?.id === review.id ? "Hide evidence" : "Inspect"}
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>
          <Show when={focusedReview()}>
            {(review) => (
              <article class="work-review">
                <p class="work-note">
                  {review().modelId} · {review().rubric} ·{" "}
                  {new Date(review().createdAt).toLocaleString()}
                </p>
                <Show when={review().reason}>
                  <p role="status">{review().reason}</p>
                </Show>
                <For each={review().result?.cases ?? []}>
                  {(result) => (
                    <div class="work-case-result">
                      <p>
                        <strong>
                          {result.fulfillment === "supported"
                            ? "Supported"
                            : result.fulfillment === "problem"
                              ? "Problem"
                              : "Insufficient evidence"}
                        </strong>{" "}
                        · {result.explanation}
                      </p>
                      <p class="work-note">
                        {result.verification === "supported"
                          ? "Verification supported"
                          : result.verification === "problem"
                            ? "Verification problem"
                            : "Verification not established"}
                      </p>
                      <code>{result.caseId}</code>
                    </div>
                  )}
                </For>
                <For each={review().cases}>
                  {(item, caseIndex) => (
                    <section
                      class="work-evidence-case"
                      tabindex="-1"
                      id={`work-case-${review().id}-${caseIndex()}`}
                    >
                      <h5>
                        {item.activity} · {item.outcome}
                      </h5>
                      <code>{item.id}</code>
                      <For each={item.evidence}>
                        {(evidence, evidenceIndex) => (
                          <section
                            tabindex="-1"
                            id={`work-evidence-${review().id}-${caseIndex()}-${evidenceIndex()}`}
                          >
                            <p class="work-note">
                              {evidence.kind} · {evidence.id}
                              {evidence.truncated ? " · shortened" : ""}
                            </p>
                            <pre>{evidence.body}</pre>
                          </section>
                        )}
                      </For>
                    </section>
                  )}
                </For>
              </article>
            )}
          </Show>
        </Show>
      </section>
    </div>
  );
}

export function LearningHistory(props: {
  view: LearningView;
  busy?: boolean | undefined;
  onRollback?: ((id: string, revisionId: string) => void) | undefined;
  onOpenTicket?: ((id: string, projectId: string) => void) | undefined;
}) {
  return (
    <>
      <AppliedImprovements view={props.view} busy={props.busy} onRollback={props.onRollback} />
      <CreatedTickets view={props.view} onOpenTicket={props.onOpenTicket} />
    </>
  );
}
