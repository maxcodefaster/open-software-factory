import { createEffect, createSignal, Show } from "solid-js";
import { plainErrorMessage } from "../command-error";
import { updateOwnProfile } from "../server-functions/access";
import { serverCall } from "../server-functions/result";
import { SettingsCard } from "../ui/settings-controls";

export interface UserProfileSnapshot {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly image?: string | null | undefined;
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return (parts[0] ?? "?").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts.at(-1)?.[0] ?? ""}`.toUpperCase();
}

async function encodeAvatarDataURL(file: File): Promise<string> {
  if (!/^image\/(?:png|jpeg|webp)$/i.test(file.type)) {
    throw new Error("Choose a PNG, JPEG, or WebP image.");
  }
  const objectURL = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const candidate = new Image();
      candidate.onload = () => resolve(candidate);
      candidate.onerror = () => reject(new Error("Could not read that image."));
      candidate.src = objectURL;
    });
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image processing is unavailable in this browser.");
    const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = Math.max(0, Math.floor(((img.naturalWidth || img.width) - side) / 2));
    const sy = Math.max(0, Math.floor(((img.naturalHeight || img.height) - side) / 2));
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    const webp = canvas.toDataURL("image/webp", 0.86);
    if (webp.startsWith("data:image/webp;base64,") && webp.length <= 160_000) return webp;
    const png = canvas.toDataURL("image/png");
    if (png.length <= 160_000) return png;
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(objectURL);
  }
}

export function ProfileSettings(props: {
  profile: UserProfileSnapshot;
  onProfileSaved?: ((profile: UserProfileSnapshot) => void) | undefined;
}) {
  const [name, setName] = createSignal(props.profile.name);
  const [image, setImage] = createSignal<string | null>(props.profile.image ?? null);
  const [saving, setSaving] = createSignal(false);
  const [savedMessage, setSavedMessage] = createSignal("");
  const [error, setError] = createSignal("");
  let fileInput: HTMLInputElement | undefined;

  createEffect(
    () => [props.profile.name, props.profile.image ?? null] as const,
    ([nextName, nextImage]) => {
      setName(nextName);
      setImage(nextImage);
    },
  );

  const dirty = () =>
    name().trim() !== props.profile.name || (image() ?? null) !== (props.profile.image ?? null);

  async function handleFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setError("");
    setSavedMessage("");
    try {
      const encoded = await encodeAvatarDataURL(file);
      setImage(encoded);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not process that photo.");
    }
  }

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    const trimmed = name().trim();
    if (!trimmed) {
      setError("Display name is required.");
      return;
    }
    setSaving(true);
    setError("");
    setSavedMessage("");
    try {
      const updated = await serverCall(
        updateOwnProfile({
          data: [{ name: trimmed, image: image() }],
        }),
      );
      props.onProfileSaved?.(updated);
      setSavedMessage("Profile saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? plainErrorMessage(cause.message) : "Could not save profile.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      class="access-profile-section"
      aria-label="Account profile"
      onSubmit={(e) => void handleSubmit(e)}
    >
      <SettingsCard
        title="Profile"
        description="Your display name and avatar shown in the Top Dock and activity."
        footerHint={
          <Show
            when={savedMessage()}
            fallback={<span>PNG, JPEG, or WebP. Stored with your Factory account.</span>}
          >
            {(message) => (
              <span class="access-profile-saved" role="status">
                {message()}
              </span>
            )}
          </Show>
        }
        footer={
          <button
            type="submit"
            class="primary-button"
            disabled={saving() || !dirty() || !name().trim()}
          >
            {saving() ? "Saving…" : "Save profile"}
          </button>
        }
      >
        <div class="access-profile-avatar-row">
          <span class="access-profile-avatar" aria-hidden="true">
            <Show
              when={image()}
              fallback={<span>{initialsFor(name() || props.profile.name)}</span>}
            >
              {(src) => <img src={src()} alt="" />}
            </Show>
          </span>
          <div class="access-profile-avatar-actions">
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              class="sr-only"
              aria-label="Upload profile photo"
              onChange={(event) => void handleFileChange(event)}
            />
            <button
              type="button"
              class="quiet-button"
              disabled={saving()}
              onClick={() => fileInput?.click()}
            >
              {image() ? "Change photo" : "Upload photo"}
            </button>
            <Show when={image()}>
              <button
                type="button"
                class="quiet-button"
                disabled={saving()}
                onClick={() => {
                  setImage(null);
                  setSavedMessage("");
                }}
              >
                Remove photo
              </button>
            </Show>
          </div>
        </div>

        <label class="access-profile-field">
          <span>Display name</span>
          <input
            type="text"
            name="displayName"
            maxlength={120}
            required
            value={name()}
            disabled={saving()}
            onInput={(event) => {
              setName(event.currentTarget.value);
              setSavedMessage("");
            }}
          />
        </label>

        <Show when={error()}>
          {(message) => (
            <p class="inline-error" role="alert">
              {message()}
            </p>
          )}
        </Show>
      </SettingsCard>
    </form>
  );
}
