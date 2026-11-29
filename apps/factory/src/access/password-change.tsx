import { createSignal, Show } from "solid-js";
import {
  checkPasswordChange,
  passwordChangeMessage,
  passwordPolicy,
} from "#identity-domain/password-policy";
import { plainErrorMessage } from "../command-error";
import { changeOwnPassword } from "../server-functions/access";
import { serverCall } from "../server-functions/result";
import { SettingsDialog } from "../ui/settings-dialog";
import "./settings.css";

export function PasswordChange(props: { fresh: boolean }) {
  const [open, setOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [done, setDone] = createSignal(false);
  const reasonID = "password-change-reason";
  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const input = {
      currentPassword: String(data.get("currentPassword") ?? ""),
      newPassword: String(data.get("newPassword") ?? ""),
      confirmPassword: String(data.get("confirmPassword") ?? ""),
    };
    setError("");
    setDone(false);
    const refusal = checkPasswordChange(input);
    if (refusal) {
      setError(passwordChangeMessage(refusal));
      return;
    }
    setBusy(true);
    try {
      await serverCall(changeOwnPassword({ data: [input] }));
      form.reset();
      setDone(true);
      setOpen(false);
    } catch (cause) {
      form.querySelector<HTMLInputElement>('input[name="currentPassword"]')?.select();
      setError(
        cause instanceof Error
          ? plainErrorMessage(cause.message)
          : "The password could not be changed.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section class="settings-section" aria-label="Change password">
      <div class="settings-rows">
        <div class="settings-row">
          <div class="settings-row-copy">
            <h3>Change password</h3>
            <small>
              {passwordPolicy.minLength}–{passwordPolicy.maxLength} characters. Other browser
              sessions sign out; Agents keep running.
            </small>
            <Show when={!props.fresh}>
              <small id={reasonID}>
                Confirm your identity above before changing your password.
              </small>
            </Show>
          </div>
          <div class="settings-row-control">
            <button
              type="button"
              class="quiet-button"
              disabled={busy() || !props.fresh}
              aria-describedby={props.fresh ? undefined : reasonID}
              onClick={() => {
                setError("");
                setDone(false);
                setOpen(true);
              }}
            >
              Change password
            </button>
          </div>
        </div>
      </div>
      <Show when={done()}>
        <p role="status" class="model-settings-note">
          Password changed. Other browser sessions were signed out. Use the new password next time
          you sign in.
        </p>
      </Show>
      <SettingsDialog
        open={open()}
        title="Change password"
        subtitle={`Choose a password of ${passwordPolicy.minLength} to ${passwordPolicy.maxLength} characters.`}
        closeDisabled={busy()}
        onClose={() => setOpen(false)}
      >
        <form
          class="access-password-form"
          novalidate
          onSubmit={(event) => {
            event.preventDefault();
            if (props.fresh && !busy()) void submit(event.currentTarget);
          }}
        >
          <label class="control-field">
            Current password
            <input
              name="currentPassword"
              type="password"
              autocomplete="current-password"
              required
              maxlength={1024}
              disabled={busy()}
            />
          </label>
          <label class="control-field">
            New password
            <input
              name="newPassword"
              type="password"
              autocomplete="new-password"
              required
              minlength={passwordPolicy.minLength}
              maxlength={passwordPolicy.maxLength}
              disabled={busy()}
            />
          </label>
          <label class="control-field">
            Confirm new password
            <input
              name="confirmPassword"
              type="password"
              autocomplete="new-password"
              required
              minlength={passwordPolicy.minLength}
              maxlength={passwordPolicy.maxLength}
              disabled={busy()}
            />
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
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" class="primary-button" disabled={busy() || !props.fresh}>
              {busy() ? "Changing password" : "Change password"}
            </button>
          </div>
        </form>
      </SettingsDialog>
    </section>
  );
}
