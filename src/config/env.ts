import dotenv from "dotenv";

dotenv.config();

const toNumber = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

// ── Provider type ─────────────────────────────────────────────────────────
export type RealtimeProvider = "openai" | "local" | "google" | "grok";

const VALID_PROVIDERS: ReadonlyArray<RealtimeProvider> = ["openai", "local", "google", "grok"];
const UNSUPPORTED_PROVIDERS: ReadonlyArray<RealtimeProvider> = ["google", "grok"];

function parseProvider(raw: string | undefined): RealtimeProvider | null {
  const lowered = (raw ?? "").toLowerCase().trim();
  if (!lowered) return null;
  if ((VALID_PROVIDERS as string[]).includes(lowered)) return lowered as RealtimeProvider;
  return null;
}

const requestedProvider = parseProvider(process.env.REALTIME_PROVIDER);
const rawRealtimeProvider = process.env.REALTIME_PROVIDER ?? "";

// google and grok are not yet supported — fall back to local silently here, warn in validateEnv
const effectiveProvider: RealtimeProvider = requestedProvider && UNSUPPORTED_PROVIDERS.includes(requestedProvider)
  ? "local"
  : (requestedProvider ?? "local");

// ── Per-provider settings ─────────────────────────────────────────────────

const openaiSettings = {
  wsUrl: process.env.OPENAI_REALTIME_WS_URL ?? "wss://api.openai.com/v1/realtime",
  model: process.env.OPENAI_REALTIME_MODEL ?? "gpt-4o-realtime-preview-2025-06-03",
  apiKey: process.env.OPENAI_API_KEY ?? "",
  transcriptionModel: process.env.OPENAI_TRANSCRIPTION_MODEL ?? "gpt-4o-mini-transcribe",
  transcriptionLanguage: process.env.OPENAI_TRANSCRIPTION_LANGUAGE ?? "en",
  voice: process.env.OPENAI_VOICE ?? "alloy",
} as const;

const localSettings = {
  wsUrl: process.env.LOCAL_REALTIME_WS_URL ?? "ws://localhost:3001/v1/realtime",
  /** Model ID served by the local thinker (e.g. Ollama / Llama) */
  model: process.env.LOCAL_REALTIME_MODEL ?? "llama3.2",
  thinkerModel: process.env.LOCAL_THINKER_MODEL ?? "llama3.2",
  /** OpenAI realtime SDK expects a non-empty API key even for local websocket mode */
  apiKey: process.env.LOCAL_API_KEY ?? "NOT REQUIRED",
  transcriptionModel: process.env.LOCAL_TRANSCRIPTION_MODEL ?? "gpt-4o-mini-transcribe",
  transcriptionLanguage: process.env.LOCAL_TRANSCRIPTION_LANGUAGE ?? "en",
  voice: process.env.LOCAL_VOICE ?? "alloy",
} as const;

const googleSettings = {
  wsUrl: process.env.GOOGLE_REALTIME_WS_URL ?? "",
  model: process.env.GOOGLE_REALTIME_MODEL ?? "gemini-2.0-flash-live",
  apiKey: process.env.GOOGLE_API_KEY ?? "",
  projectId: process.env.GOOGLE_PROJECT_ID ?? "",
  location: process.env.GOOGLE_LOCATION ?? "us-central1",
  transcriptionModel: process.env.GOOGLE_TRANSCRIPTION_MODEL ?? "gpt-4o-mini-transcribe",
  transcriptionLanguage: process.env.GOOGLE_TRANSCRIPTION_LANGUAGE ?? "en",
  voice: process.env.GOOGLE_VOICE ?? "alloy",
} as const;

const grokSettings = {
  wsUrl: process.env.GROK_REALTIME_WS_URL ?? "",
  model: process.env.GROK_REALTIME_MODEL ?? "grok-2-realtime",
  /** GROK_API_KEY and XAI_API_KEY are both accepted */
  apiKey: process.env.GROK_API_KEY ?? process.env.XAI_API_KEY ?? "",
  transcriptionModel: process.env.GROK_TRANSCRIPTION_MODEL ?? "gpt-4o-mini-transcribe",
  transcriptionLanguage: process.env.GROK_TRANSCRIPTION_LANGUAGE ?? "en",
  voice: process.env.GROK_VOICE ?? "alloy",
} as const;

// ── Resolve active connection settings ────────────────────────────────────

function resolveActive(provider: "openai" | "local"): {
  url: string;
  model: string;
  apiKey: string;
  voice: string;
  transcription: {
    model: string;
    language: string;
  };
} {
  switch (provider) {
    case "openai":
      return {
        url: openaiSettings.wsUrl,
        model: openaiSettings.model,
        apiKey: openaiSettings.apiKey,
        voice: openaiSettings.voice,
        transcription: {
          model: openaiSettings.transcriptionModel,
          language: openaiSettings.transcriptionLanguage,
        },
      };
    case "local":
      return {
        url: localSettings.wsUrl,
        model: localSettings.model,
        apiKey: localSettings.apiKey,
        voice: localSettings.voice,
        transcription: {
          model: localSettings.transcriptionModel,
          language: localSettings.transcriptionLanguage,
        },
      };
  }
}

const active = resolveActive(effectiveProvider as "openai" | "local");

// ── Exported config ───────────────────────────────────────────────────────

export const env = {
  appName: process.env.APP_NAME ?? "voiceagent-openaisdk",
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: toNumber(process.env.PORT, 3100),

  /** The provider requested via REALTIME_PROVIDER env var */
  requestedProvider: requestedProvider ?? "",
  rawRealtimeProvider,
  /** Effective active provider (google/grok fall back to "local") */
  activeProvider: effectiveProvider,
  /** Resolved WebSocket URL for the active provider */
  activeRealtimeUrl: active.url,
  /** Resolved model ID for the active provider */
  activeRealtimeModel: active.model,
  /** Resolved API key for the active provider (empty string for local) */
  activeApiKey: active.apiKey,
  /** Resolved voice for the active provider */
  activeVoice: active.voice,
  /** Resolved transcription settings for the active provider */
  activeTranscription: active.transcription,

  // Per-provider raw settings
  openai: openaiSettings,
  local: localSettings,
  google: googleSettings,
  grok: grokSettings,
} as const;

// ── Startup validation ────────────────────────────────────────────────────

export const validateEnv = (): void => {
  // REALTIME_PROVIDER is mandatory and must be valid
  if (!requestedProvider) {
    throw new Error(
      `REALTIME_PROVIDER is required and must be one of: ${VALID_PROVIDERS.join(" | ")}.`,
    );
  }

  // Friendly message for unsupported providers
  if (env.requestedProvider !== env.activeProvider) {
    console.warn(
      `\n⚠️  [config] REALTIME_PROVIDER="${env.requestedProvider}" is not yet supported.` +
        `\n   Defaulting to "local". Wait for a future release for Google and Grok support.\n`,
    );
  }

  // Active URL must be a valid WebSocket URL
  if (
    !env.activeRealtimeUrl.startsWith("ws://") &&
    !env.activeRealtimeUrl.startsWith("wss://")
  ) {
    throw new Error(
      `[${env.activeProvider}] Invalid WebSocket URL: "${env.activeRealtimeUrl}". ` +
        `Set LOCAL_REALTIME_WS_URL or OPENAI_REALTIME_WS_URL to a ws:// or wss:// address.`,
    );
  }

  // OpenAI requires an API key
  if (env.activeProvider === "openai" && !env.activeApiKey) {
    throw new Error(
      `REALTIME_PROVIDER="openai" requires OPENAI_API_KEY to be set in your .env file.`,
    );
  }

  console.log(
    `✅ [config] Active provider : ${env.activeProvider}` +
      `\n            URL            : ${env.activeRealtimeUrl}` +
      `\n            Model          : ${env.activeRealtimeModel}` +
      `\n            Voice          : ${env.activeVoice}` +
      `\n            Transcription  : ${env.activeTranscription.model} (${env.activeTranscription.language})` +
      (env.activeProvider === "local"
        ? `\n            Thinker model  : ${env.local.thinkerModel}`
        : ""),
  );
};
