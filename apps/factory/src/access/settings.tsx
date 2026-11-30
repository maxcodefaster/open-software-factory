import { createEffect, createSignal, For, Show } from "solid-js";
import { plainErrorMessage } from "../command-error";
import {
  createAccount,
  endAccountSessions,
  getAccounts,
  getProjectMembers,
  getSecurityPolicy,
  removeProjectMember,
  saveProjectMember,
  setAccountAccess,
} from "../server-functions/access";
import { type ServerValue, serverCall } from "../server-functions/result";
import { SettingsDialog } from "../ui/settings-dialog";
import { AccountActions } from "./account-actions";
import { memberInput } from "./commands";
import { FreshAuthentication } from "./fresh-authentication";
import "./settings.css";

type Member = ServerValue<ReturnType<typeof getProjectMembers>>["members"][number];

export function AccessSettings(props: {
  userID?: string | undefined;
  systemManager: boolean;
  project?: { id: string; name: string } | undefined;
  beforeCompanySignIn?: () => void;
}) {
  const [members, setMembers] = createSignal<Member[]>([]);
  const [pendingManagement, setPendingManagement] = createSignal<Record<string, boolean>>({});
  const [users, setUsers] = createSignal<ServerValue<ReturnType<typeof getAccounts>>["users"]>([]);
  const [companySignIn, setCompanySignIn] = createSignal(false);
  const [loaded, setLoaded] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [removing, setRemoving] = createSignal<string>();
  const [addAccountOpen, setAddAccountOpen] = createSignal(false);
  const [addMemberOpen, setAddMemberOpen] = createSignal(false);
  const [accountAction, setAccountAction] = createSignal<{
    id: string;
    kind: "disable" | "sessions";
  }>();
  let disposed = false;
  let loadVersion = 0;
  const currentScope = () => ({
    projectID: props.project?.id,
    systemManager: props.systemManager,
  });
  async function load({ projectID, systemManager } = currentScope()) {
    const version = ++loadVersion;
    const [memberResult, userResult, policy] = await Promise.all([
      projectID
        ? serverCall(getProjectMembers({ data: [projectID] }))
        : Promise.resolve({ members: [] }),
      systemManager && !projectID
        ? serverCall(getAccounts({ data: [] }))
        : Promise.resolve({ users: [] }),
      serverCall(getSecurityPolicy({ data: [] })),
    ]);
    if (!disposed && version === loadVersion) {
      setMembers(memberResult.members);
      setUsers(userResult.users);
      setCompanySignIn(policy.companySignIn);
      setLoaded(true);
    }
  }
  async function act(operation: () => Promise<void>) {
    if (busy()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (cause) {
      if (!disposed)
        setError(
          cause instanceof Error ? plainErrorMessage(cause.message) : "Could not update access",
        );
    } finally {
      if (!disposed) setBusy(false);
    }
  }
  async function addAccount(form: HTMLFormElement) {
    const data = new FormData(form);
    await serverCall(
      createAccount({
        data: [
          {
            name: String(data.get("name") ?? ""),
            email: String(data.get("email") ?? ""),
            password: String(data.get("password") ?? ""),
          },
        ],
      }),
    );
    if (disposed) return;
    form.reset();
    setAddAccountOpen(false);
    await load();
    if (!disposed) setNotice("Account created. Add access in the project's Members settings.");
  }
  async function setMember(email: string, role: Member["role"], manageProject = false) {
    const projectID = props.project?.id;
    if (!projectID) return;
    await serverCall(saveProjectMember({ data: [projectID, { email, role, manageProject }] }));
    await load();
    if (!disposed) setNotice("Project access saved.");
  }
  async function removeMember(member: Member) {
    const projectID = props.project?.id;
    if (!projectID) return;
    await serverCall(removeProjectMember({ data: [projectID, member.userId] }));
    if (disposed) return;
    setRemoving(undefined);
    await load();
    if (!disposed)
      setNotice(`${member.name}'s project access was removed. Shared work is unchanged.`);
  }
  async function changeAccount(userID: string, kind: "access" | "sessions", disabled = true) {
    await serverCall(
      kind === "access"
        ? setAccountAccess({ data: [userID, disabled] })
        : endAccountSessions({ data: [userID] }),
    );
    setAccountAction(undefined);
    await load();
    setNotice(
      kind === "sessions"
        ? "Browser sessions ended. Agents continue."
        : disabled
          ? "Account disabled. Existing work is retained."
          : "Manual account restriction removed.",
    );
  }
  createEffect(
    () => [props.project?.id, props.systemManager] as const,
    ([projectID, systemManager]) => {
      disposed = false;
      setMembers([]);
      setUsers([]);
      setLoaded(false);
      setRemoving(undefined);
      setAccountAction(undefined);
      setAddAccountOpen(false);
      setAddMemberOpen(false);
      setNotice("");
      setError("");
      setBusy(true);
      const loading = load({ projectID, systemManager });
      const version = loadVersion;
      void loading
        .catch((cause) => {
          if (!disposed && version === loadVersion)
            setError(
              cause instanceof Error ? plainErrorMessage(cause.message) : "Could not load access",
            );
        })
        .finally(() => {
          if (!disposed && version === loadVersion) setBusy(false);
        });
      return () => {
        disposed = true;
        loadVersion++;
      };
    },
  );

  return (
    <section class="access-settings" aria-label={props.project ? "Members" : "Accounts"}>
      <div class="model-settings-body access-settings-body" aria-busy={busy() ? "true" : "false"}>
        <FreshAuthentication beforeCompanySignIn={props.beforeCompanySignIn} />
        <Show when={props.systemManager && !props.project}>
          <section class="settings-section" aria-label="Managed accounts">
            <div class="settings-section-header">
              <div>
                <h3>Managed accounts</h3>
                <p>Installation user accounts. Project membership is granted per Project.</p>
              </div>
              <Show
                when={!companySignIn()}
                fallback={
                  <p class="model-settings-note">
                    Accounts are managed through your company directory (SSO/SCIM).
                  </p>
                }
              >
                <div class="settings-section-actions">
                  <button
                    type="button"
                    class="primary-button"
                    disabled={busy()}
                    onClick={() => {
                      setError("");
                      setAddAccountOpen(true);
                    }}
                  >
                    Add account
                  </button>
                </div>
              </Show>
            </div>
            <ul class="access-list">
              <For each={users()}>
                {(user) => (
                  <li>
                    <div class="access-person">
                      <strong>{user.name}</strong>
                      <span>{user.email}</span>
                    </div>
                    <small>
                      {user.directoryDisabled
                        ? "Disabled by directory"
                        : user.disabled
                          ? "Disabled"
                          : user.systemManager
                            ? "System Manager"
                            : "Account"}
                    </small>
                    <Show
                      when={accountAction()?.id === user.id}
                      fallback={
                        <AccountActions
                          name={user.name}
                          disabled={user.disabled}
                          busy={busy()}
                          protectedReason={
                            user.id === props.userID
                              ? "Your own account must remain available."
                              : user.emergency
                                ? "The emergency administrator must remain available."
                                : undefined
                          }
                          onSessions={() => setAccountAction({ id: user.id, kind: "sessions" })}
                          onDisable={() => setAccountAction({ id: user.id, kind: "disable" })}
                          onEnable={() => void act(() => changeAccount(user.id, "access", false))}
                        />
                      }
                    >
                      <div class="access-confirm">
                        <span>
                          {accountAction()?.kind === "disable"
                            ? "Disable access and stop work under this account?"
                            : "End browser sessions? Agents continue."}
                        </span>
                        <button
                          type="button"
                          class="quiet-button"
                          disabled={busy()}
                          onClick={() => setAccountAction(undefined)}
                        >
                          Keep access
                        </button>
                        <button
                          type="button"
                          class="danger-button"
                          disabled={busy()}
                          onClick={() =>
                            void act(() =>
                              changeAccount(
                                user.id,
                                accountAction()?.kind === "disable" ? "access" : "sessions",
                              ),
                            )
                          }
                        >
                          Confirm
                        </button>
                      </div>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
            <SettingsDialog
              open={addAccountOpen() && !companySignIn()}
              title="Add account"
              subtitle="Create a managed Factory account. Share the initial password privately."
              closeDisabled={busy()}
              onClose={() => setAddAccountOpen(false)}
            >
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  void act(() => addAccount(form));
                }}
              >
                <label class="control-field">
                  Name
                  <input
                    name="name"
                    required
                    maxlength={200}
                    autocomplete="name"
                    disabled={busy()}
                  />
                </label>
                <label class="control-field">
                  Email
                  <input
                    name="email"
                    type="email"
                    required
                    maxlength={320}
                    autocomplete="email"
                    disabled={busy()}
                  />
                </label>
                <label class="control-field">
                  Initial password
                  <input
                    name="password"
                    type="password"
                    required
                    minlength={12}
                    maxlength={128}
                    autocomplete="new-password"
                    disabled={busy()}
                  />
                  <small>At least 12 characters. Share privately with the account owner.</small>
                </label>
                <Show when={error()}>
                  <p role="alert" class="access-error">
                    {error()}
                  </p>
                </Show>
                <div class="control-actions">
                  <button
                    type="button"
                    class="quiet-button"
                    disabled={busy()}
                    onClick={() => setAddAccountOpen(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" class="primary-button" disabled={busy()}>
                    Create account
                  </button>
                </div>
              </form>
            </SettingsDialog>
          </section>
        </Show>
        <Show when={props.project}>
          {(project) => (
            <section class="settings-section" aria-label="Project membership">
              <div class="settings-section-header">
                <div>
                  <h3>Project members</h3>
                  <p>
                    Everyone can view app previews. Only Developers access code; personal files and
                    terminals stay private. Project management is a separate permission.
                  </p>
                </div>
                <div class="settings-section-actions">
                  <button
                    type="button"
                    class="primary-button"
                    disabled={busy()}
                    onClick={() => {
                      setError("");
                      setAddMemberOpen(true);
                    }}
                  >
                    Add member
                  </button>
                </div>
              </div>
              <ul class="access-list">
                <For each={members()}>
                  {(member) => (
                    <li>
                      <div class="access-person">
                        <strong>{member.name}</strong>
                        <span>{member.email}</span>
                      </div>
                      <Show
                        when={removing() === member.userId}
                        fallback={
                          <>
                            <select
                              aria-label={`Role for ${member.name}`}
                              value={member.role}
                              disabled={busy()}
                              onChange={(event) => {
                                const role = memberInput.shape.role.parse(
                                  event.currentTarget.value,
                                );
                                void act(() => setMember(member.email, role, member.manageProject));
                              }}
                            >
                              <option value="developer">Developer</option>
                              <option value="product-contributor">Product Contributor</option>
                            </select>
                            <label class="control-check access-permission">
                              <input
                                type="checkbox"
                                aria-label={`Manage project for ${member.name}`}
                                checked={pendingManagement()[member.userId] ?? member.manageProject}
                                disabled={busy()}
                                onChange={(event) => {
                                  const checked = event.currentTarget.checked;
                                  setPendingManagement((current) => ({
                                    ...current,
                                    [member.userId]: checked,
                                  }));
                                  void act(() =>
                                    setMember(member.email, member.role, checked),
                                  ).finally(() => {
                                    setPendingManagement((current) => {
                                      const next = { ...current };
                                      delete next[member.userId];
                                      return next;
                                    });
                                  });
                                }}
                              />
                              Manage project
                            </label>
                            <button
                              type="button"
                              class="quiet-button"
                              aria-label={`Remove ${member.name}'s project access`}
                              disabled={busy()}
                              onClick={() => setRemoving(member.userId)}
                            >
                              Remove
                            </button>
                          </>
                        }
                      >
                        <div class="access-confirm">
                          <span>Remove access?</span>
                          <button
                            type="button"
                            class="quiet-button"
                            disabled={busy()}
                            onClick={() => setRemoving(undefined)}
                          >
                            Keep access
                          </button>
                          <button
                            type="button"
                            class="danger-button"
                            disabled={busy()}
                            onClick={() => void act(() => removeMember(member))}
                          >
                            Confirm removal
                          </button>
                        </div>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={loaded() && !busy() && members().length === 0}>
                <p class="model-settings-note">
                  No project members yet. System Managers retain access.
                </p>
              </Show>
              <SettingsDialog
                open={addMemberOpen()}
                title="Add member"
                subtitle={`Grant an existing managed account access to ${project().name}.`}
                closeDisabled={busy()}
                onClose={() => setAddMemberOpen(false)}
              >
                <form
                  class="access-add-member"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const data = new FormData(form);
                    void act(async () => {
                      await setMember(
                        memberInput.shape.email.parse(data.get("email")),
                        memberInput.shape.role.parse(data.get("role")),
                        data.get("manageProject") === "on",
                      );
                      if (!disposed) {
                        form.reset();
                        setAddMemberOpen(false);
                      }
                    });
                  }}
                >
                  <label class="control-field">
                    Member email
                    <input
                      name="email"
                      type="email"
                      required
                      autocomplete="email"
                      placeholder="Existing managed account"
                      disabled={busy()}
                    />
                  </label>
                  <label class="control-field">
                    Role
                    <select name="role" disabled={busy()}>
                      <option value="developer">Developer</option>
                      <option value="product-contributor">Product Contributor</option>
                    </select>
                  </label>
                  <label class="control-check access-permission">
                    <input name="manageProject" type="checkbox" disabled={busy()} />
                    Manage project
                  </label>
                  <Show when={error()}>
                    <p role="alert" class="access-error">
                      {error()}
                    </p>
                  </Show>
                  <div class="control-actions">
                    <button
                      type="button"
                      class="quiet-button"
                      disabled={busy()}
                      onClick={() => setAddMemberOpen(false)}
                    >
                      Cancel
                    </button>
                    <button type="submit" class="primary-button" disabled={busy()}>
                      Add member
                    </button>
                  </div>
                </form>
              </SettingsDialog>
            </section>
          )}
        </Show>
        <Show when={notice()}>
          <p role="status" class="model-settings-note">
            {notice()}
          </p>
        </Show>
        <Show when={error() && !addAccountOpen() && !addMemberOpen()}>
          <div class="model-settings-error">
            <p role="alert">{error()}</p>
            <button
              type="button"
              class="quiet-button"
              disabled={busy()}
              onClick={() => void act(load)}
            >
              Reload access
            </button>
          </div>
        </Show>
      </div>
    </section>
  );
}
