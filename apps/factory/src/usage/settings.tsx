import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import { type ExecutionPolicy, executionPolicy } from "#conversation-domain/execution-policy";
import type { currentComputeView, UsageSettingsView } from "#conversation-domain/usage-view";
import { plainErrorMessage } from "../command-error";
import { serverCall } from "../server-functions/result";
import { getCurrentCompute, getUsage, saveUsage } from "../server-functions/usage";
import {
  SettingsAuthorityBadge,
  SettingsCard,
  type SettingsScopeOption,
  SettingsScopeTabs,
} from "../ui/settings-controls";
import { SettingsDialog } from "../ui/settings-dialog";
import "./settings.css";
import { ContractPrices } from "./contract-prices";

const fields = [
  { key: "codingUSD", label: "Monthly Coding allowance", unit: "USD", step: "0.01" },
  { key: "sandboxes", label: "Execution Sandboxes", unit: "simultaneous", step: "1" },
  { key: "cpuMilli", label: "Reserved CPU", unit: "millicores", step: "1" },
  { key: "memoryMiB", label: "Reserved memory", unit: "MiB", step: "1" },
] as const;
const usd = (nano: string) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 4,
  }).format(Number(nano) / 1_000_000_000);
const tokens = (count: string) => new Intl.NumberFormat("en-US").format(Number(count));

export function UsageSettings(props: {
  projectID?: string | undefined;
  project?: { id: string; name: string } | undefined;
  systemManager?: boolean | undefined;
}) {
  const effectiveProjectID = () => props.project?.id ?? props.projectID;
  const canSwitchScope = () => Boolean(effectiveProjectID() && props.systemManager);
  const [selectedScope, setSelectedScope] = createSignal<"project" | "system">(
    untrack(() => (effectiveProjectID() ? "project" : "system")),
  );
  createEffect(
    () => [effectiveProjectID(), props.systemManager] as const,
    ([projectID, systemManager]) => {
      if (!projectID && systemManager) setSelectedScope("system");
      else if (projectID && !systemManager) setSelectedScope("project");
    },
  );
  const activeProjectID = () => (selectedScope() === "project" ? effectiveProjectID() : undefined);

  const [view, setView] = createSignal<UsageSettingsView>();
  const [compute, setCompute] = createSignal<ReturnType<typeof currentComputeView.parse>>();
  const [policy, setPolicy] = createSignal<ExecutionPolicy>(executionPolicy.parse({}));
  const [timezone, setTimezone] = createSignal("UTC");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [attempt, setAttempt] = createSignal(0);
  const [limitsOpen, setLimitsOpen] = createSignal(false);
  const [pricesOpen, setPricesOpen] = createSignal(false);
  let epoch = 0;
  const [hasRetry, setHasRetry] = createSignal(false);
  let retry:
    | { commandID: string; version: number; policy: ExecutionPolicy; timezone?: string }
    | undefined;
  const scope = () => activeProjectID() ?? null;
  const usageRead = createMemo(() => {
    const target = scope();
    attempt();
    return serverCall(getUsage({ data: [target] })).then(
      (value) => ({ target, ok: true as const, value }),
      (cause: unknown) => ({
        target,
        ok: false as const,
        message: cause instanceof Error ? plainErrorMessage(cause.message) : "Usage is unavailable",
      }),
    );
  });
  function publish(value: UsageSettingsView) {
    setView(value);
    setPolicy(
      activeProjectID()
        ? (value.project ?? executionPolicy.parse({ finishPercent: value.factory.finishPercent }))
        : value.factory,
    );
    setTimezone(value.timezone);
  }
  createEffect(scope, (target) => {
    const current = ++epoch;
    let disposed = false;
    setView(undefined);
    setCompute(undefined);
    setError("");
    setNotice("");
    setLimitsOpen(false);
    setPricesOpen(false);
    retry = undefined;
    setHasRetry(false);
    setBusy(false);
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const value = await serverCall(getCurrentCompute({ data: [target] }));
        if (!disposed && current === epoch) setCompute(value);
      } catch {
        if (!disposed && current === epoch) setCompute(undefined);
      } finally {
        refreshing = false;
      }
    };
    void refresh();
    const refreshTimer = setInterval(() => void refresh(), 15000);
    return () => {
      disposed = true;
      clearInterval(refreshTimer);
    };
  });
  createEffect(
    () => [usageRead(), scope()] as const,
    ([result, current]) => {
      if (result.target !== current) return;
      if (result.ok) publish(result.value);
      else setError(result.message);
    },
  );
  async function save(event: SubmitEvent) {
    event.preventDefault();
    const current = view();
    if (!current?.canEdit || busy()) return;
    const generation = epoch;
    if (!retry) {
      retry = {
        commandID: crypto.randomUUID(),
        version: current.version,
        policy: policy(),
        ...(!activeProjectID() ? { timezone: timezone() } : {}),
      };
      setHasRetry(true);
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await serverCall(saveUsage({ data: [scope(), retry] }));
      const value = await serverCall(getUsage({ data: [scope()] }));
      if (generation !== epoch) return;
      retry = undefined;
      setHasRetry(false);
      publish(value);
      setLimitsOpen(false);
      setNotice("Saved. Existing work is retained.");
    } catch (cause) {
      if (generation === epoch) {
        const status =
          typeof cause === "object" && cause !== null && "status" in cause
            ? Number((cause as { status?: unknown }).status)
            : 0;
        if (status >= 400 && status < 500) {
          retry = undefined;
          setHasRetry(false);
        }
        setError(
          cause instanceof Error
            ? plainErrorMessage(cause.message)
            : "Could not save Usage & limits",
        );
      }
    } finally {
      if (generation === epoch) setBusy(false);
    }
  }
  const coding = () => view()?.scopes.find((s) => s.scope === (activeProjectID() ?? null));

  const limitsSummary = (value: UsageSettingsView) => {
    const parts: string[] = [];
    if (value.effective.codingUSD !== null)
      parts.push(`Coding allowance ${usd(String(Math.round(value.effective.codingUSD * 1e9)))}`);
    if (value.effective.sandboxes !== null) parts.push(`${value.effective.sandboxes} Sandboxes`);
    if (value.effective.cpuMilli !== null) parts.push(`${value.effective.cpuMilli} mCPU`);
    if (value.effective.memoryMiB !== null) parts.push(`${value.effective.memoryMiB} MiB`);
    parts.push(`${value.effective.finishPercent}% finish reserve`);
    return parts.join(" · ");
  };

  const scopeOptions = createMemo((): SettingsScopeOption<"project" | "system">[] => {
    const items: SettingsScopeOption<"project" | "system">[] = [];
    if (effectiveProjectID()) {
      items.push({ id: "project", label: `Project · ${props.project?.name ?? "Active project"}` });
    }
    if (props.systemManager || !effectiveProjectID()) {
      items.push({ id: "system", label: "Factory" });
    }
    return items;
  });

  const authority = () => {
    const current = view();
    if (!activeProjectID()) {
      return {
        label: "Factory admin",
        tone: "system" as const,
        detail: "Installation-wide usage, allowances, and contract prices.",
      };
    }
    if (!current) {
      return {
        label: "Loading…",
        tone: "readonly" as const,
        detail: "Loading usage scope…",
      };
    }
    if (!current.canEdit) {
      return {
        label: "Your usage · View only",
        tone: "readonly" as const,
        detail: "Project Manager access required to edit limits.",
      };
    }
    return {
      label: "Project limits",
      tone: "project" as const,
      detail: "View team usage and edit optional Project limits.",
    };
  };

  return (
    <section class="usage-settings" aria-label="Usage & limits">
      <div class="settings-scope-bar">
        <Show when={canSwitchScope()}>
          <SettingsScopeTabs
            label="Usage scope"
            options={scopeOptions()}
            value={selectedScope()}
            onChange={(next) => setSelectedScope(next)}
          />
        </Show>
        <div class="settings-scope-bar-controls">
          <SettingsAuthorityBadge
            label={authority().label}
            tone={authority().tone}
            detail={authority().detail}
          />
        </div>
      </div>

      <Show when={error() && !view()}>
        <div class="usage-load-error">
          <p role="alert">{error()}</p>
          <button
            type="button"
            class="quiet-button"
            onClick={() => {
              setError("");
              setAttempt((count) => count + 1);
            }}
          >
            Reload usage
          </button>
        </div>
      </Show>
      <Show when={error() && view() && !limitsOpen()}>
        <p role="alert">{error()}</p>
      </Show>
      <Show when={notice()}>
        <p role="status" class="usage-note">
          {notice()}
        </p>
      </Show>

      <Show
        when={view()}
        fallback={
          <Show when={!error()}>
            <div class="settings-loading-skeleton" role="status">
              Loading usage…
            </div>
          </Show>
        }
      >
        {(value) => (
          <>
            <SettingsCard
              title="Monthly consumption"
              description={`This calendar month · ${value().timezone}. Estimated from observed tokens and saved rates.`}
              footerHint="Start thresholds are estimates, not invoice caps. Limits never stop IDE access or ongoing calls."
              footer={
                <>
                  <Show when={value().canEdit}>
                    <button
                      type="button"
                      class="quiet-button"
                      onClick={() => {
                        setError("");
                        setLimitsOpen(true);
                      }}
                    >
                      Edit limits
                    </button>
                  </Show>
                  <Show when={!activeProjectID() && value().canEdit}>
                    <button type="button" class="quiet-button" onClick={() => setPricesOpen(true)}>
                      Contract prices
                    </button>
                  </Show>
                </>
              }
            >
              <div class="usage-totals">
                <section>
                  <span>Coding</span>
                  <strong>{usd(coding()?.knownNanoUSD ?? "0")}</strong>
                  <small>
                    {coding()?.warning ? "Allowance needs attention" : "Implementation runs"}
                  </small>
                </section>
                <section>
                  <span>Project agent</span>
                  <strong>{usd(value().projectAgentTotal.knownNanoUSD)}</strong>
                  <small>Research, Requirements &amp; Wiki</small>
                </section>
              </div>
              <Show
                when={
                  value().summary.some((row) => row.incomplete) ||
                  coding()?.incomplete ||
                  value().projectAgentTotal.incomplete
                }
              >
                <p class="usage-note" role="status">
                  Partial estimate. Missing counters or prices are unknown, not free.
                </p>
              </Show>
              <Show when={!value().allowed}>
                <p role="status" class="usage-note">
                  {value().reason === "accounting-incomplete"
                    ? "New Coding work waits for complete accounting."
                    : "Coding start allowance reached; existing work uses its finish reserve."}
                </p>
              </Show>
              <div class="settings-rows usage-limits-summary">
                <div class="settings-row">
                  <div class="settings-row-copy">
                    <strong>Active limits</strong>
                    <small>{limitsSummary(value())}</small>
                    <Show when={value().effective.codingUSD !== null}>
                      <small>
                        Resets{" "}
                        {coding()?.reset
                          ? new Date(coding()?.reset ?? "").toLocaleDateString()
                          : "next calendar month"}
                        .
                      </small>
                    </Show>
                  </div>
                </div>
              </div>
            </SettingsCard>

            <Show when={value().summary.length}>
              <SettingsCard
                title={value().detailScope === "own" ? "Your model usage" : "Model usage"}
                description="Observed token usage and estimated spend by model."
                class="usage-breakdown"
              >
                <section class="usage-table" aria-label="Model usage table" tabindex="0">
                  <table>
                    <thead>
                      <tr>
                        <th>Model</th>
                        <th>Work</th>
                        <th>Input / output</th>
                        <th>Estimate</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={value().summary}>
                        {(row) => (
                          <tr>
                            <td>
                              {row.model}
                              <small>{row.provider}</small>
                            </td>
                            <td class="usage-label">{row.purpose}</td>
                            <td>
                              {tokens(row.input)} / {tokens(row.output)}
                              <small>
                                Cache {tokens(row.cacheRead)} read · {tokens(row.cacheWrite)} write
                              </small>
                            </td>
                            <td>
                              {usd(row.knownNanoUSD)}
                              {row.incomplete ? " + unknown" : ""}
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </section>
              </SettingsCard>
            </Show>

            <SettingsCard
              title="Compute allocation"
              description={`${value().allocation.sandboxes} execution ${value().allocation.sandboxes === 1 ? "Sandbox" : "Sandboxes"} · ${value().allocation.cpuMilli} millicores · ${value().allocation.memoryMiB} MiB reserved.`}
            >
              <Show
                when={compute()}
                fallback={<p class="usage-note">Current CPU and memory are unavailable.</p>}
              >
                {(current) => (
                  <>
                    <Show
                      when={current().observations.length}
                      fallback={<p class="usage-note">No execution Sandboxes are running.</p>}
                    >
                      <ul class="usage-observations">
                        <For each={current().observations}>
                          {(observation) => (
                            <li>
                              <span class="usage-label">{observation.kind}</span>
                              <span>
                                {observation.status === "available" ||
                                observation.status === "stale"
                                  ? `${Math.round(observation.cpuMilli ?? 0)} mCPU · ${Math.round(observation.memoryMiB ?? 0)} MiB`
                                  : "Current usage unavailable"}
                              </span>
                              <small>
                                {observation.timestamp
                                  ? `${observation.status === "stale" ? "Stale · " : ""}${new Date(observation.timestamp).toLocaleTimeString()}`
                                  : observation.status === "forbidden"
                                    ? "Cluster access denied"
                                    : "No current observation"}{" "}
                                · Since{" "}
                                {new Date(observation.startedAt).toLocaleString(undefined, {
                                  month: "short",
                                  day: "numeric",
                                  hour: "numeric",
                                  minute: "2-digit",
                                })}
                              </small>
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                    <Show when={current().hasMore}>
                      <p class="usage-note">Showing the first sixteen current Sandboxes.</p>
                    </Show>
                  </>
                )}
              </Show>
            </SettingsCard>

            <SettingsDialog
              open={limitsOpen()}
              title="Optional limits"
              subtitle={`Empty values leave limits disabled${activeProjectID() ? " or inherited from Factory" : ""}. Lowering limits never removes allocated work.`}
              closeDisabled={busy()}
              onClose={() => {
                if (hasRetry()) return;
                setLimitsOpen(false);
              }}
            >
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void save(event);
                }}
              >
                <fieldset disabled={!value().canEdit || busy() || hasRetry()}>
                  <legend class="sr-only">Optional limits</legend>
                  <div class="usage-fields">
                    <For each={fields}>
                      {(field) => (
                        <label>
                          {field.label}
                          <div>
                            <input
                              type="number"
                              min="0"
                              step={field.step}
                              value={policy()[field.key] ?? ""}
                              placeholder={activeProjectID() ? "Inherit" : "Disabled"}
                              onInput={(event) =>
                                setPolicy((previous) => ({
                                  ...previous,
                                  [field.key]:
                                    event.currentTarget.value === ""
                                      ? null
                                      : Number(event.currentTarget.value),
                                }))
                              }
                            />
                            <small>{field.unit}</small>
                          </div>
                          <Show when={activeProjectID() && value().effective[field.key] !== null}>
                            <small>
                              Effective: {value().effective[field.key]} {field.unit}
                            </small>
                          </Show>
                        </label>
                      )}
                    </For>
                    <label>
                      Finish reserve
                      <div>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          value={policy().finishPercent}
                          onInput={(event) =>
                            setPolicy((previous) => ({
                              ...previous,
                              finishPercent: Number(event.currentTarget.value),
                            }))
                          }
                        />
                        <small>%</small>
                      </div>
                    </label>
                    <Show when={!activeProjectID()}>
                      <label>
                        Installation timezone
                        <input
                          value={timezone()}
                          onInput={(event) => setTimezone(event.currentTarget.value)}
                        />
                      </label>
                    </Show>
                  </div>
                </fieldset>
                <Show when={error()}>
                  <p role="alert" class="model-settings-error">
                    {error()}
                  </p>
                </Show>
                <div class="control-actions">
                  <button
                    type="button"
                    class="quiet-button"
                    disabled={busy() || hasRetry()}
                    onClick={() => setLimitsOpen(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" class="primary-button" disabled={busy()}>
                    {busy() ? "Saving…" : hasRetry() ? "Retry exact save" : "Save limits"}
                  </button>
                </div>
              </form>
            </SettingsDialog>

            <SettingsDialog
              open={pricesOpen() && !activeProjectID()}
              title="Contract prices"
              subtitle="Override negotiated provider model rates in USD per million tokens."
              wide
              onClose={() => setPricesOpen(false)}
            >
              <ContractPrices />
            </SettingsDialog>
          </>
        )}
      </Show>
    </section>
  );
}
