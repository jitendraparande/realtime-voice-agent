import WebSocket from "ws";
import { env } from "../config/env.js";
import type { JsonRealtimeMessage } from "../types/messages.js";

export class RealtimeVoiceClientService {
  private static instance: RealtimeVoiceClientService;

  private socket: WebSocket | null = null;
  private readonly outboundQueue: string[] = [];
  private sdkLoaded = false;

  private constructor() {}

  public static getInstance(): RealtimeVoiceClientService {
    if (!RealtimeVoiceClientService.instance) {
      RealtimeVoiceClientService.instance = new RealtimeVoiceClientService();
    }
    return RealtimeVoiceClientService.instance;
  }

  public async initializeOpenAIAgentSdk(): Promise<void> {
    if (this.sdkLoaded) return;

    await import("@openai/agents");
    this.sdkLoaded = true;

    console.log("🤖 OpenAI Agent SDK loaded");
  }

  public connect(): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      console.log("ℹ️ Realtime voice server already connected");
      return;
    }

    this.socket = new WebSocket(env.activeRealtimeUrl);
    this.attachSocketHandlers(this.socket);
  }

  public disconnect(code = 1000, reason = "Client requested close"): void {
    if (!this.socket) return;
    this.socket.close(code, reason);
    this.socket = null;
  }

  public sendJson(payload: JsonRealtimeMessage): void {
    this.sendRaw(JSON.stringify(payload));
  }

  public sendRaw(payload: string): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      this.outboundQueue.push(payload);
      return;
    }

    this.socket.send(payload);
  }

  private attachSocketHandlers(socket: WebSocket): void {
    socket.on("open", () => this.onOpen());
    socket.on("message", (data, isBinary) => this.onMessage(data, isBinary));
    socket.on("close", (code, reason) => this.onClose(code, reason));
    socket.on("error", (error) => this.onError(error));
  }

  private onOpen(): void {
    console.log(`✅ Connected to real-time voice server: ${env.activeRealtimeUrl}`);
    this.flushQueue();
  }

  private onMessage(data: WebSocket.RawData, isBinary: boolean): void {
    if (isBinary) {
      console.log("📥 Binary message from server, bytes:", (data as Buffer).length ?? 0);
      return;
    }

    const text = data.toString();
    console.log("📥 Text message from server:", text);
  }

  private onClose(code: number, reason: Buffer): void {
    console.log(`🔌 Disconnected from voice server. code=${code}, reason=${reason.toString()}`);
  }

  private onError(error: Error): void {
    console.error("❌ Realtime voice socket error:", error.message);
  }

  private flushQueue(): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;

    while (this.outboundQueue.length > 0) {
      const nextPayload = this.outboundQueue.shift();
      if (nextPayload) {
        this.socket.send(nextPayload);
      }
    }
  }
}
