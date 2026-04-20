export interface JsonRealtimeMessage {
  type: string;
  [key: string]: unknown;
}

export interface BrowserSessionSettings {
  instructions: string;
  modalities: "audio" | "text" | "audio,text" | string;
  audioFormat: "pcm16" | "pcm8" | string;
  turnDetection: "server_vad" | "semantic_vad" | string;
  threshold: number;
  prefixPaddingMs: number;
  silenceDurationMs: number;
  createResponse: boolean;
  model?: string;
  voice?: string;
}

export interface SessionStartMessage extends JsonRealtimeMessage {
  type: "session.start";
  settings: BrowserSessionSettings;
}

export interface InputAudioAppendMessage extends JsonRealtimeMessage {
  type: "input_audio_buffer.append";
  audio: string;
  commit?: boolean;
}

export interface SessionStopMessage extends JsonRealtimeMessage {
  type: "session.stop";
  reason?: string;
}

export type BrowserToServerMessage =
  | SessionStartMessage
  | InputAudioAppendMessage
  | SessionStopMessage;

type ServerLogLevel = "info" | "success" | "warning" | "error";

export interface SessionStartedMessage extends JsonRealtimeMessage {
  type: "session.started";
  message: string;
  activeProvider: string;
  activeVoice?: string;
}

export interface SessionStoppedMessage extends JsonRealtimeMessage {
  type: "session.stopped";
  message: string;
}

export interface SessionBusyMessage extends JsonRealtimeMessage {
  type: "session.busy";
  message: string;
}

export interface SessionInfoMessage extends JsonRealtimeMessage {
  type: "session.info";
  message: string;
  level: ServerLogLevel;
  /** Sent on initial connection so the UI can display the active provider */
  activeProvider?: string;
  /** Sent when available so the UI can display the active voice */
  activeVoice?: string;
}

export interface SessionErrorMessage extends JsonRealtimeMessage {
  type: "session.error";
  message: string;
}

export interface UserTranscriptMessage extends JsonRealtimeMessage {
  type: "user_transcript";
  text: string;
}

export interface AgentStartMessage extends JsonRealtimeMessage {
  type: "agent_start";
  message: string;
}

export interface AgentEndMessage extends JsonRealtimeMessage {
  type: "agent_end";
  output: string;
}

export interface AgentHandoffMessage extends JsonRealtimeMessage {
  type: "agent_handoff";
  from: string;
  to: string;
}

export interface AgentToolStartMessage extends JsonRealtimeMessage {
  type: "agent_tool_start";
  toolName: string;
}

export interface AgentToolEndMessage extends JsonRealtimeMessage {
  type: "agent_tool_end";
  toolName: string;
}

export interface GuardrailTrippedMessage extends JsonRealtimeMessage {
  type: "guardrail_tripped";
  message: string;
}

export interface AudioStartMessage extends JsonRealtimeMessage {
  type: "audio_start";
}

export interface AudioChunkMessage extends JsonRealtimeMessage {
  type: "audio.chunk";
  audio: string;
  format: "pcm16";
  sampleRate: number;
}

export interface AudioStoppedMessage extends JsonRealtimeMessage {
  type: "audio_stopped";
}

export interface AudioInterruptedMessage extends JsonRealtimeMessage {
  type: "audio_interrupted";
}

export interface TransportEventMessage extends JsonRealtimeMessage {
  type: "transport_event";
  eventType: string;
}

export type ServerToBrowserMessage =
  | SessionStartedMessage
  | SessionStoppedMessage
  | SessionBusyMessage
  | SessionInfoMessage
  | SessionErrorMessage
  | UserTranscriptMessage
  | AgentStartMessage
  | AgentEndMessage
  | AgentHandoffMessage
  | AgentToolStartMessage
  | AgentToolEndMessage
  | GuardrailTrippedMessage
  | AudioStartMessage
  | AudioChunkMessage
  | AudioStoppedMessage
  | AudioInterruptedMessage
  | TransportEventMessage;
