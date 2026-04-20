import { Buffer } from "node:buffer";
import type { RealtimeSessionConfig } from "@openai/agents-realtime";
import WebSocket from "ws";
import { env } from "../config/env.js";
import type {
  BrowserSessionSettings,
  BrowserToServerMessage,
  InputAudioAppendMessage,
  ServerToBrowserMessage,
  SessionStartMessage,
} from "../types/messages.js";
import { OpenAiAgent } from "./openaiagent.js";

const BUSY_MESSAGE = "There is an active session ongoing / or at capacity, try later";
const INPUT_SAMPLE_RATE = 24_000;
const OUTPUT_SAMPLE_RATE = 24_000;

export class UserHandler {
  private static activeHandler: UserHandler | null = null;

  private readonly id = crypto.randomUUID();
  private agent: OpenAiAgent | null = null;
  private started = false;
  private cleaningUp = false;

  private readonly handleAgentStart = () => {
    this.send({
      type: "agent_start",
      message: "Agent started processing the current turn.",
    });
  };

  private readonly handleAgentEnd = (_ctx: unknown, _agent: unknown, output: string) => {
    this.send({
      type: "agent_end",
      output,
    });
  };

  private readonly handleAgentHandoff = (_ctx: unknown, fromAgent: unknown, toAgent: unknown) => {
    this.send({
      type: "agent_handoff",
      from: this.getAgentName(fromAgent),
      to: this.getAgentName(toAgent),
    });
  };

  private readonly handleAgentToolStart = (_ctx: unknown, _agent: unknown, tool: unknown) => {
    this.send({
      type: "agent_tool_start",
      toolName: this.getToolName(tool),
    });
  };

  private readonly handleAgentToolEnd = (_ctx: unknown, _agent: unknown, tool: unknown) => {
    this.send({
      type: "agent_tool_end",
      toolName: this.getToolName(tool),
    });
  };

  private readonly handleGuardrailTripped = (_ctx: unknown, _agent: unknown, error: unknown) => {
    this.send({
      type: "guardrail_tripped",
      message: this.formatError(error),
    });
  };

  private readonly handleAudioStart = () => {
    this.send({ type: "audio_start" });
  };

  private readonly handleAudio = (event: { data: ArrayBuffer }) => {
    this.send({
      type: "audio.chunk",
      audio: Buffer.from(event.data).toString("base64"),
      format: "pcm16",
      sampleRate: OUTPUT_SAMPLE_RATE,
    });
  };

  private readonly handleAudioStopped = () => {
    this.send({ type: "audio_stopped" });
  };

  private readonly handleAudioInterrupted = () => {
    this.send({ type: "audio_interrupted" });
  };

  private readonly handleTransportEvent = (event: { type?: string; transcript?: string }) => {
    const eventType = event?.type;
    if (eventType === "conversation.item.input_audio_transcription.completed" && event.transcript) {
      this.send({
        type: "user_transcript",
        text: event.transcript,
      });
    }

    if (typeof eventType === "string") {
      this.send({
        type: "transport_event",
        eventType,
      });
    }
  };

  private readonly handleError = (error: { error?: unknown }) => {
    const message = this.formatError(error?.error ?? error);
    this.send({ type: "session.error", message });
  };

  constructor(private readonly socket: WebSocket) {
    this.attachSocketHandlers();
    this.send({
      type: "session.info",
      level: "info",
      message: "Socket connected. Click Start to begin the voice session.",
      activeProvider: env.activeProvider,
      activeVoice: env.activeVoice,
    });
  }

  private attachSocketHandlers(): void {
    this.socket.on("message", (data, isBinary) => {
      if (isBinary) {
        return;
      }

      void this.handleMessage(data.toString());
    });

    this.socket.on("close", () => {
      this.cleanup("Browser connection closed.", false);
    });

    this.socket.on("error", (error) => {
      this.send({
        type: "session.error",
        message: this.formatError(error),
      });
      this.cleanup("Socket error.", false);
    });
  }

  private async handleMessage(rawMessage: string): Promise<void> {
    let message: BrowserToServerMessage;

    try {
      message = JSON.parse(rawMessage) as BrowserToServerMessage;
    } catch {
      this.send({
        type: "session.error",
        message: "Invalid JSON received from browser client.",
      });
      return;
    }

    switch (message.type) {
      case "session.start":
        await this.handleSessionStart(message);
        return;
      case "input_audio_buffer.append":
        this.handleAudioAppend(message);
        return;
      case "session.stop":
        this.cleanup(message.reason ?? "Voice session stopped by browser.", true);
        return;
      default:
        this.send({
          type: "session.error",
          message: `Unsupported browser event: ${String((message as { type?: string }).type ?? "unknown")}`,
        });
    }
  }

  private async handleSessionStart(message: SessionStartMessage): Promise<void> {
    if (UserHandler.activeHandler && UserHandler.activeHandler !== this) {
      this.send({
        type: "session.busy",
        message: BUSY_MESSAGE,
      });
      return;
    }

    if (this.started) {
      this.send({
        type: "session.info",
        level: "warning",
        message: "A session is already active for this browser.",
      });
      return;
    }

    if (message.settings.audioFormat !== "pcm16") {
      this.send({
        type: "session.info",
        level: "warning",
        message: "Browser audio streaming uses PCM16 for SDK compatibility. The selected audio format was normalized to PCM16.",
      });
    }

    try {
      UserHandler.activeHandler = this;
      this.started = true;

      const config = this.buildSessionConfig(message.settings);

      OpenAiAgent.resetInstance();
      this.agent = OpenAiAgent.getInstance(config);
      this.bindAgentEvents();

      await this.agent.connect();

      this.send({
        type: "session.started",
        message: `Connected to the ${env.activeProvider} realtime session. Start speaking.`,
        activeProvider: env.activeProvider,
        activeVoice: env.activeVoice,
      });
    } catch (error) {
      this.send({
        type: "session.error",
        message: this.formatError(error),
      });
      this.cleanup("Failed to start voice session.", false);
    }
  }

  private handleAudioAppend(message: InputAudioAppendMessage): void {
    if (!this.started || !this.agent) {
      this.send({
        type: "session.error",
        message: "No active voice session. Click Start before sending audio.",
      });
      return;
    }

    try {
      const audioBuffer = Buffer.from(message.audio, "base64");
      const arrayBuffer = audioBuffer.buffer.slice(
        audioBuffer.byteOffset,
        audioBuffer.byteOffset + audioBuffer.byteLength,
      );

      this.agent.sendAudio(arrayBuffer, {
        commit: true, // To use server-side VAD and turn detection, we need to commit each audio chunk

      });
    } catch (error) {
      this.send({
        type: "session.error",
        message: `Failed to forward audio to the realtime SDK: ${this.formatError(error)}`,
      });
    }
  }

  private bindAgentEvents(): void {
    if (!this.agent) {
      return;
    }

    this.agent.on("agent_start", this.handleAgentStart);
    this.agent.on("agent_end", this.handleAgentEnd);
    this.agent.on("agent_handoff", this.handleAgentHandoff);
    this.agent.on("agent_tool_start", this.handleAgentToolStart);
    this.agent.on("agent_tool_end", this.handleAgentToolEnd);
    this.agent.on("audio_start", this.handleAudioStart);
    this.agent.on("audio", this.handleAudio);
    this.agent.on("audio_stopped", this.handleAudioStopped);
    this.agent.on("audio_interrupted", this.handleAudioInterrupted);
    this.agent.on("transport_event", this.handleTransportEvent);
    this.agent.on("guardrail_tripped", this.handleGuardrailTripped);
    this.agent.on("error", this.handleError);
  }

  private unbindAgentEvents(): void {
    if (!this.agent) {
      return;
    }

    this.agent.off("agent_start", this.handleAgentStart);
    this.agent.off("agent_end", this.handleAgentEnd);
    this.agent.off("agent_handoff", this.handleAgentHandoff);
    this.agent.off("agent_tool_start", this.handleAgentToolStart);
    this.agent.off("agent_tool_end", this.handleAgentToolEnd);
    this.agent.off("audio_start", this.handleAudioStart);
    this.agent.off("audio", this.handleAudio);
    this.agent.off("audio_stopped", this.handleAudioStopped);
    this.agent.off("audio_interrupted", this.handleAudioInterrupted);
    this.agent.off("transport_event", this.handleTransportEvent);
    this.agent.off("guardrail_tripped", this.handleGuardrailTripped);
    this.agent.off("error", this.handleError);
  }

  private cleanup(message: string, notifyClient: boolean): void {
    if (this.cleaningUp) {
      return;
    }

    this.cleaningUp = true;

    if (notifyClient) {
      this.send({
        type: "session.stopped",
        message,
      });
    }

    this.unbindAgentEvents();

    if (UserHandler.activeHandler === this) {
      OpenAiAgent.resetInstance();
      UserHandler.activeHandler = null;
    }

    this.agent = null;
    this.started = false;
    this.cleaningUp = false;
  }

  private buildSessionConfig(settings: BrowserSessionSettings): Partial<RealtimeSessionConfig> {
    const outputModalities = settings.modalities
      .split(",")
      .map((value) => value.trim())
      .filter((value): value is "audio" | "text" => value === "audio" || value === "text");

    const config: Partial<RealtimeSessionConfig> = {
          model: env.activeRealtimeModel || 'tinyllama-1.1b-chat-v1.0.Q4_K_M.gguf',
          instructions: settings.instructions.trim() || "You are a helpful real-time voice assistant. Keep responses concise and natural.",
          toolChoice: 'auto',
          tools: [],
          tracing: 'auto',
          providerData: {},
          // prompt: {},
          outputModalities: outputModalities.length > 0 ? outputModalities : ["audio"],
          voice: settings.voice ?? env.activeVoice ,//'alloy',
          audio: {
              input: {
                  format: {
                      type: 'audio/pcm',
                      rate: 24000,
                  },
                  noiseReduction: null, //{type: 'near_field'},
                  transcription: {
                      language: 'en',
                      model: env.activeTranscription.model || 'gpt-4o-mini-transcribe',
                      prompt: `Transcribe the following spoken language accurately.`,
                  },
                  turnDetection: {
                      type: settings.turnDetection || "server_vad",
                      threshold: settings.threshold || 0.3,
                      create_response: true,
                      createResponse: true,
                      // eagerness: 'medium',
                      interrupt_response: true,
                      interruptResponse: true,
                      prefix_padding_ms: settings.prefixPaddingMs || 200,
                      prefixPaddingMs: settings.prefixPaddingMs || 200,
                      silence_duration_ms: settings.silenceDurationMs || 150,
                      silenceDurationMs: settings.silenceDurationMs || 150,
                      // idle_timeout_ms: 5000,
                      // idleTimeoutMs: 5000,
                      // model_version: '',
                      // modelVersion: '',
                  },
              },
              output: {
                  format: {
                      type: 'audio/pcm',
                      rate: 24000,
                  },
                  voice: settings.voice ?? env.activeVoice ,//'alloy',
                  speed: 1,
              },
          },
      };
      
    return { ...config };
  }

  private send(message: ServerToBrowserMessage): void {
    if (this.socket.readyState !== WebSocket.OPEN) {
      return;
    }

    this.socket.send(JSON.stringify(message));
  }

  private formatError(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }

    if (typeof error === "string") {
      return error;
    }

    return "An unexpected error occurred.";
  }

  private getAgentName(agent: unknown): string {
    if (typeof agent === "object" && agent !== null && "name" in agent) {
      const value = (agent as { name?: unknown }).name;
      if (typeof value === "string" && value.trim()) {
        return value;
      }
    }

    return "unknown-agent";
  }

  private getToolName(tool: unknown): string {
    if (typeof tool === "string" && tool.trim()) {
      return tool;
    }

    if (typeof tool === "object" && tool !== null) {
      const maybeNamed = tool as { name?: unknown; toolName?: unknown; type?: unknown };

      for (const candidate of [maybeNamed.name, maybeNamed.toolName, maybeNamed.type]) {
        if (typeof candidate === "string" && candidate.trim()) {
          return candidate;
        }
      }
    }

    return "unknown-tool";
  }
}