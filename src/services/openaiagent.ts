// This file will use the OpenAI SDK agent and agent-realtime to handle agent interactions. It will be responsible for managing the agent's state, processing user inputs, and generating responses using the OpenAI SDK.
import EventEmitter from "events";
import { RealtimeAgent, RealtimeSession } from "@openai/agents-realtime";
import type {
  RealtimeSessionConnectOptions,
  RealtimeSessionOptions,
  RealtimeSessionConfig,
} from "@openai/agents-realtime";
import { env } from "../config/env.js";



/**
 * Singleton wrapper around RealtimeSession / RealtimeAgent.
 * Accepts a RealtimeSessionConfigDefinition to configure the underlying agent and session.
 * Re-emits all RealtimeSession events via EventEmitter so callers can subscribe cleanly.
 */
export class OpenAiAgent extends EventEmitter {
  private static _instance: OpenAiAgent | null = null; 

  private _agent: RealtimeAgent | null = null;
  private _session: RealtimeSession | null = null;
  private _config: Partial<RealtimeSessionConfig>;
  private _connected = false;

  private constructor(config: Partial<RealtimeSessionConfig>) {
    super();
    this._config = config;
  }

  /** Return (or create) the singleton instance. */
  static getInstance(config: Partial<RealtimeSessionConfig>): OpenAiAgent {
    if (!OpenAiAgent._instance) {
      OpenAiAgent._instance = new OpenAiAgent(config);
    } else if (!OpenAiAgent._instance.isConnected) {
      OpenAiAgent._instance.updateConfig(config);
    }
    return OpenAiAgent._instance;
  }

  get isConnected(): boolean {
    return this._connected && this._session !== null;
  }

  updateConfig(config: Partial<RealtimeSessionConfig>): void {
    this._config = config;
  }

  /** Replace the singleton (useful for testing or re-initialisation). */
  static resetInstance(): void {
    if (OpenAiAgent._instance) {
      OpenAiAgent._instance.close();
      OpenAiAgent._instance = null;
    }
  }

  /**
   * Initialise the RealtimeAgent and RealtimeSession, then open the WebSocket.
   * The active provider, URL, model, and API key are resolved from env.activeProvider
   * (set via REALTIME_PROVIDER in .env).
   */
  async connect(): Promise<void> {
    if (this.isConnected) {
      return;
    }

    this._agent = new RealtimeAgent({
      name: "voice-agent",
      instructions:
        this._config.instructions ??
        "You are a helpful real-time voice assistant. Keep responses concise and natural.",
      tools: (this._config.tools ?? []) as any,
    });

    const sessionOptions: Partial<RealtimeSessionOptions> = {
      transport: "websocket",
      model: (this._config.model as string) ?? env.activeRealtimeModel,
      config: this._config,
    };

    this._session = new RealtimeSession(this._agent, sessionOptions);

    this._registerSessionEvents();

    const connectOptions: RealtimeSessionConnectOptions = {
      apiKey: env.activeApiKey,
      model: (this._config.model as string) ?? env.activeRealtimeModel,
      url: env.activeRealtimeUrl,
    };

    await this._session.connect(connectOptions);
    this._connected = true;

    console.log(`✅ OpenAI Agent connected to ${env.activeRealtimeUrl} with model ${env.activeRealtimeModel}`);
  }

  /**
   * Send raw PCM audio bytes to the realtime model.
   * Corresponds to the InputAudioBufferAppendEvent on the wire.
   */
  sendAudio(audio: ArrayBuffer, options?: { commit?: boolean }): void {
    if (!this._session) {
      throw new Error("OpenAiAgent: call connect() before sendAudio().");
    }
    this._session.sendAudio(audio, options);
    // console.log(`📤 Sent audio chunk, bytes: ${audio.byteLength}, commit: ${options?.commit ?? false}`);
  }

  /** Cleanly close the session. */
  close(): void {
    this._session?.close();
    this._session = null;
    this._agent = null;
    this._connected = false;
  }

  // ── Private ──────────────────────────────────────────────────────────────

  /** Subscribe to every RealtimeSession event and re-emit on this EventEmitter. */
  private _registerSessionEvents(): void {
    if (!this._session) return;

    this._session.on("agent_start", (ctx, agent, turnInput) => {
      this.emit("agent_start", ctx, agent, turnInput);
    });

    this._session.on("agent_end", (ctx, agent, output) => {
      this.emit("agent_end", ctx, agent, output);
    });

    this._session.on("agent_handoff", (ctx, fromAgent, toAgent) => {
      this.emit("agent_handoff", ctx, fromAgent, toAgent);
    });

    this._session.on("agent_tool_start", (ctx, agent, tool, details) => {
      this.emit("agent_tool_start", ctx, agent, tool, details);
    });

    this._session.on("agent_tool_end", (ctx, agent, tool, result, details) => {
      this.emit("agent_tool_end", ctx, agent, tool, result, details);
    });

    this._session.on("transport_event", (event) => {
      this.emit("transport_event", event);
    });

    this._session.on("audio_start", (ctx, agent) => {
      this.emit("audio_start", ctx, agent);
    });

    this._session.on("audio_stopped", (ctx, agent) => {
      this.emit("audio_stopped", ctx, agent);
    });

    this._session.on("audio", (event) => {
      this.emit("audio", event);
    });

    this._session.on("audio_interrupted", (ctx, agent) => {
      this.emit("audio_interrupted", ctx, agent);
    });

    this._session.on("history_updated", (history) => {
      this.emit("history_updated", history);
    });

    this._session.on("history_added", (item) => {
      this.emit("history_added", item);
    });

    this._session.on("error", (error) => {
      this.emit("error", error);
    });

    this._session.on("tool_approval_requested", (ctx, agent, approvalRequest) => {
      this.emit("tool_approval_requested", ctx, agent, approvalRequest);
    });

    this._session.on("mcp_tool_call_completed", (ctx, agent, toolCall) => {
      this.emit("mcp_tool_call_completed", ctx, agent, toolCall);
    });

    this._session.on("mcp_tools_changed", (tools) => {
      this.emit("mcp_tools_changed", tools);
    });

    this._session.on("guardrail_tripped", (ctx, agent, error, details) => {
      this.emit("guardrail_tripped", ctx, agent, error, details);
    });
  }
}
