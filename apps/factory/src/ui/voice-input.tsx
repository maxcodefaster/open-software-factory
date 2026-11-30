import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { Icon } from "../icon";
import "./voice-input.css";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: SpeechRecognitionResultLike | undefined;
  };
}

interface SpeechRecognitionErrorEventLike {
  readonly error?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface VoiceServerStatus {
  readonly available: boolean;
  readonly mode: "cluster" | "external" | "none";
  readonly maxBytes: number;
  readonly maxSeconds: number;
}

const VOICE_CLAIM_EVENT = "factory:voice-claim";
const DEFAULT_MAX_SECONDS = 180;
let cachedStatusPromise: Promise<VoiceServerStatus> | undefined;

function fetchVoiceServerStatus(): Promise<VoiceServerStatus> {
  if (typeof window === "undefined") {
    return Promise.resolve({
      available: false,
      mode: "none",
      maxBytes: 10 * 1024 * 1024,
      maxSeconds: DEFAULT_MAX_SECONDS,
    });
  }
  if (!cachedStatusPromise) {
    cachedStatusPromise = fetch("/api/voice/status", {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Voice status unavailable");
        const data = (await response.json()) as Partial<VoiceServerStatus>;
        return {
          available: Boolean(data.available),
          mode: data.mode === "cluster" || data.mode === "external" ? data.mode : ("none" as const),
          maxBytes: typeof data.maxBytes === "number" ? data.maxBytes : 10 * 1024 * 1024,
          maxSeconds: typeof data.maxSeconds === "number" ? data.maxSeconds : DEFAULT_MAX_SECONDS,
        };
      })
      .catch(() => {
        cachedStatusPromise = undefined;
        return {
          available: false,
          mode: "none" as const,
          maxBytes: 10 * 1024 * 1024,
          maxSeconds: DEFAULT_MAX_SECONDS,
        };
      });
  }
  return cachedStatusPromise;
}

function resolveSpeechRecognition(): SpeechRecognitionCtor | undefined {
  if (typeof window === "undefined") return undefined;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition;
}

function canRecordAudio(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function selectAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function")
    return "audio/webm";
  const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  for (const candidate of preferred) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return "";
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function speechErrorMessage(code?: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission was denied.";
    case "audio-capture":
      return "No microphone was found.";
    case "no-speech":
      return "No speech was detected.";
    case "network":
      return "Voice dictation isn't available in this browser right now. Ask your administrator to enable server voice transcription.";
    default:
      return "Voice dictation stopped unexpectedly.";
  }
}

/**
 * Inserts dictated text cleanly at the textarea's caret (or appends with spacing)
 * and fires a standard input event so Solid/autosize handlers stay in sync.
 */
export function insertDictatedText(textarea: HTMLTextAreaElement, transcript: string): string {
  const clean = transcript.trim();
  if (!clean) return textarea.value;
  const current = textarea.value;
  const start = textarea.selectionStart ?? current.length;
  const end = textarea.selectionEnd ?? current.length;
  const before = current.slice(0, start);
  const after = current.slice(end);
  const needsLeadingSpace = before.length > 0 && !/[\s\n]$/.test(before);
  const needsTrailingSpace = after.length > 0 && !/^[\s\n.,!?;:]/.test(after);
  const insertion = `${needsLeadingSpace ? " " : ""}${clean}${needsTrailingSpace ? " " : ""}`;
  const next = `${before}${insertion}${after}`;
  const nextCaret = before.length + insertion.length;
  textarea.value = next;
  textarea.setSelectionRange(nextCaret, nextCaret);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  textarea.focus({ preventScroll: true });
  return next;
}

export interface VoiceInputButtonProps {
  disabled?: boolean | undefined;
  /** Called with finalized transcript text to insert into the host field. */
  onTranscript: (text: string) => void;
  /** Optional live interim update callback (only used in browser SpeechRecognition fallback). */
  onInterim?: ((text: string) => void) | undefined;
  /** Called whenever active recording/listening state changes. */
  onStateChange?: ((active: boolean) => void) | undefined;
  /** Optional compact variant for dense toolbars (Chat / Review). */
  compact?: boolean | undefined;
  /** Optional short vocabulary hint (e.g. project name) for sharper technical transcription. */
  contextHint?: string | undefined;
}

/**
 * Reusable cross-browser voice dictation control:
 * - Prefers cluster/external OpenAI-compatible STT (/api/voice/transcribe) via MediaRecorder + live waveform.
 * - Falls back gracefully to hardened Web Speech API with honest error feedback when cluster STT isn't configured.
 */
export function VoiceInputButton(props: VoiceInputButtonProps) {
  const [serverStatus, setServerStatus] = createSignal<VoiceServerStatus | undefined>(undefined);
  const [speechAvailable, setSpeechAvailable] = createSignal(false);
  const [recorderAvailable, setRecorderAvailable] = createSignal(false);
  const [phase, setPhase] = createSignal<"idle" | "recording" | "transcribing">("idle");
  const [elapsed, setElapsed] = createSignal(0);
  const [levels, setLevels] = createSignal<readonly [number, number, number, number]>([
    0.25, 0.45, 0.35, 0.25,
  ]);
  const [notice, setNotice] = createSignal("");

  const instanceID = crypto.randomUUID();
  let mediaRecorder: MediaRecorder | undefined;
  let mediaStream: MediaStream | undefined;
  let audioContext: AudioContext | undefined;
  let rafID: number | undefined;
  let timerID: ReturnType<typeof setInterval> | undefined;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let recognition: SpeechRecognitionLike | undefined;
  let chunks: Blob[] = [];
  let cancelled = false;
  let speechFinalBuffer = "";

  createEffect(
    () => true,
    () => {
      setSpeechAvailable(Boolean(resolveSpeechRecognition()));
      setRecorderAvailable(canRecordAudio());
      void fetchVoiceServerStatus().then((status) => setServerStatus(status));
    },
  );

  createEffect(
    () => phase() === "recording",
    (recording) => {
      if (!recording || typeof window === "undefined") return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        cancelRecording();
      };
      window.addEventListener("keydown", onKeyDown, true);
      const onClaim = (event: Event) => {
        if ((event as CustomEvent<string>).detail !== instanceID) cancelRecording();
      };
      window.addEventListener(VOICE_CLAIM_EVENT, onClaim);
      return () => {
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener(VOICE_CLAIM_EVENT, onClaim);
      };
    },
  );

  createEffect(
    () => phase() !== "idle",
    (active) => {
      props.onStateChange?.(active);
    },
  );

  function showError(message: string) {
    setNotice(message);
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      setNotice("");
      noticeTimer = undefined;
    }, 5_000);
  }

  function stopTimersAndAudio() {
    if (timerID) {
      clearInterval(timerID);
      timerID = undefined;
    }
    if (rafID !== undefined) {
      cancelAnimationFrame(rafID);
      rafID = undefined;
    }
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) track.stop();
      mediaStream = undefined;
    }
    if (audioContext) {
      void audioContext.close().catch(() => {});
      audioContext = undefined;
    }
  }

  function cleanupAll() {
    cancelled = true;
    if (noticeTimer) clearTimeout(noticeTimer);
    stopTimersAndAudio();
    try {
      if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
    } catch {}
    mediaRecorder = undefined;
    try {
      recognition?.abort?.();
      recognition?.stop();
    } catch {}
    recognition = undefined;
  }

  onCleanup(cleanupAll);

  const useServerSTT = () => Boolean(serverStatus()?.available && recorderAvailable());
  const supported = () => useServerSTT() || speechAvailable();

  async function startServerRecording() {
    cancelled = false;
    chunks = [];
    setNotice("");
    setElapsed(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaStream = stream;

      const mimeType = selectAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorder = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };

      recorder.onstop = () => {
        stopTimersAndAudio();
        const wasCancelled = cancelled;
        const recorded = chunks;
        chunks = [];
        mediaRecorder = undefined;
        if (wasCancelled || recorded.length === 0) {
          setPhase("idle");
          return;
        }
        const blobType = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(recorded, { type: blobType });
        void uploadForTranscription(blob);
      };

      // Live audio-level bars (skipped when reduced motion is requested)
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reducedMotion && typeof AudioContext !== "undefined") {
        try {
          const ctx = new AudioContext();
          audioContext = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const bins = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (phase() !== "recording") return;
            analyser.getByteFrequencyData(bins);
            const sample = (idx: number) => Math.max(0.2, Math.min(1, (bins[idx] ?? 0) / 180));
            setLevels([sample(2), sample(5), sample(9), sample(13)]);
            rafID = requestAnimationFrame(tick);
          };
          rafID = requestAnimationFrame(tick);
        } catch {
          // Audio metering is decorative; recording still succeeds without it.
        }
      }

      const maxSeconds = serverStatus()?.maxSeconds ?? DEFAULT_MAX_SECONDS;
      const startedAt = Date.now();
      timerID = setInterval(() => {
        const secs = Math.floor((Date.now() - startedAt) / 1000);
        setElapsed(secs);
        if (secs >= maxSeconds) finishRecording();
      }, 250);

      setPhase("recording");
      recorder.start(250);
    } catch (cause) {
      stopTimersAndAudio();
      setPhase("idle");
      const name = cause instanceof Error ? cause.name : "";
      showError(
        name === "NotAllowedError"
          ? "Microphone permission was denied."
          : name === "NotFoundError"
            ? "No microphone was found."
            : "Could not access microphone.",
      );
    }
  }

  async function uploadForTranscription(blob: Blob) {
    const maxBytes = serverStatus()?.maxBytes ?? 10 * 1024 * 1024;
    if (blob.size > maxBytes) {
      setPhase("idle");
      showError("Recording is too large. Keep clips under 3 minutes.");
      return;
    }
    setPhase("transcribing");
    try {
      const form = new FormData();
      const extension = blob.type.includes("mp4")
        ? "m4a"
        : blob.type.includes("ogg")
          ? "ogg"
          : "webm";
      form.append("file", blob, `dictation.${extension}`);
      if (props.contextHint) {
        form.append("prompt", props.contextHint);
      }
      const response = await fetch("/api/voice/transcribe", {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });
      const payload = (await response.json().catch(() => null)) as {
        text?: string;
        error?: string;
      } | null;
      if (!response.ok) {
        showError(payload?.error || "Could not transcribe audio.");
        return;
      }
      const text = payload?.text?.trim() ?? "";
      if (text) props.onTranscript(text);
      else showError("No speech was detected.");
    } catch {
      showError("Could not reach the voice transcription service.");
    } finally {
      setPhase("idle");
    }
  }

  function startBrowserSpeech() {
    const Ctor = resolveSpeechRecognition();
    if (!Ctor) return;
    cancelled = false;
    speechFinalBuffer = "";
    setNotice("");
    setElapsed(0);

    const instance = new Ctor();
    instance.continuous = true;
    instance.interimResults = true;
    instance.lang = (typeof navigator !== "undefined" && navigator.language) || "en-US";

    instance.onresult = (event) => {
      if (cancelled) return;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res?.[0]?.transcript ?? "";
        if (!piece) continue;
        if (res?.isFinal) {
          speechFinalBuffer = speechFinalBuffer
            ? `${speechFinalBuffer} ${piece.trim()}`
            : piece.trim();
        } else {
          interim += piece;
        }
      }
      const preview = [speechFinalBuffer, interim.trim()].filter(Boolean).join(" ");
      props.onInterim?.(preview);
    };

    instance.onerror = (event) => {
      stopTimersAndAudio();
      recognition = undefined;
      setPhase("idle");
      if (!cancelled) showError(speechErrorMessage(event?.error));
    };

    instance.onend = () => {
      stopTimersAndAudio();
      recognition = undefined;
      const committed = speechFinalBuffer.trim();
      speechFinalBuffer = "";
      props.onInterim?.("");
      setPhase("idle");
      if (!cancelled && committed) props.onTranscript(committed);
    };

    const startedAt = Date.now();
    timerID = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);

    recognition = instance;
    setPhase("recording");
    try {
      instance.start();
    } catch {
      stopTimersAndAudio();
      recognition = undefined;
      setPhase("idle");
      showError("Voice dictation could not start.");
    }
  }

  function start() {
    if (props.disabled || phase() !== "idle") return;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(VOICE_CLAIM_EVENT, { detail: instanceID }));
    }
    if (useServerSTT()) void startServerRecording();
    else startBrowserSpeech();
  }

  function finishRecording() {
    if (phase() !== "recording") return;
    cancelled = false;
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    } else if (recognition) {
      recognition.stop();
    }
  }

  function cancelRecording() {
    if (phase() !== "recording") return;
    cancelled = true;
    speechFinalBuffer = "";
    props.onInterim?.("");
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    } else if (recognition) {
      recognition.abort?.();
      recognition.stop();
      stopTimersAndAudio();
      recognition = undefined;
      setPhase("idle");
    }
  }

  return (
    <Show when={supported()}>
      <div class={`voice-input-control${props.compact ? " is-compact" : ""}`} data-phase={phase()}>
        <Show when={phase() === "idle"}>
          <button
            type="button"
            class="voice-trigger-button"
            aria-label="Voice input"
            title={
              useServerSTT()
                ? "Dictate with cluster voice transcription"
                : "Dictate with browser voice input"
            }
            disabled={props.disabled}
            onClick={start}
          >
            <Icon name="mic" />
          </button>
        </Show>

        <Show when={phase() === "recording"}>
          <fieldset class="voice-recording-pill" aria-label="Voice recording controls">
            <span class="voice-live-dot" aria-hidden="true" />
            <span class="voice-bars" aria-hidden="true">
              <span style={{ "--bar-level": String(levels()[0]) }} />
              <span style={{ "--bar-level": String(levels()[1]) }} />
              <span style={{ "--bar-level": String(levels()[2]) }} />
              <span style={{ "--bar-level": String(levels()[3]) }} />
            </span>
            <span class="voice-timer" aria-live="off">
              {formatDuration(elapsed())}
            </span>
            <button
              type="button"
              class="voice-pill-action voice-pill-cancel"
              aria-label="Cancel voice input"
              title="Cancel (Esc)"
              onClick={cancelRecording}
            >
              <Icon name="close" />
            </button>
            <button
              type="button"
              class="voice-pill-action voice-pill-done"
              aria-label="Stop and transcribe voice input"
              title="Done"
              onClick={finishRecording}
            >
              <Icon name="check" />
            </button>
          </fieldset>
        </Show>

        <Show when={phase() === "transcribing"}>
          <span class="voice-transcribing-pill" role="status" aria-live="polite">
            Transcribing…
          </span>
        </Show>

        <Show when={notice()}>
          {(message) => (
            <span class="voice-error-toast" role="status" aria-live="polite">
              {message()}
            </span>
          )}
        </Show>
      </div>
    </Show>
  );
}
