export class UserWSHandler {
    constructor({
        url,
        onOpen,
        onClose,
        onLog,
        onSessionStarted,
        onSessionStopped,
        onBusy,
        onInfo,
        onError,
        onUserTranscript,
        onAgentStart,
        onAgentEnd,
        onAgentHandoff,
        onAgentToolStart,
        onAgentToolEnd,
        onGuardrailTripped,
        onAudioStart,
        onAudioChunk,
        onAudioStopped,
        onAudioInterrupted,
        onTransportEvent,
    } = {}) {
        this.url = url || `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws/user`;
        this.onOpen = onOpen;
        this.onClose = onClose;
        this.onLog = onLog || (() => {});
        this.onSessionStarted = onSessionStarted;
        this.onSessionStopped = onSessionStopped;
        this.onBusy = onBusy;
        this.onInfo = onInfo;
        this.onError = onError;
        this.onUserTranscript = onUserTranscript;
        this.onAgentStart = onAgentStart;
        this.onAgentEnd = onAgentEnd;
        this.onAgentHandoff = onAgentHandoff;
        this.onAgentToolStart = onAgentToolStart;
        this.onAgentToolEnd = onAgentToolEnd;
        this.onGuardrailTripped = onGuardrailTripped;
        this.onAudioStart = onAudioStart;
        this.onAudioChunk = onAudioChunk;
        this.onAudioStopped = onAudioStopped;
        this.onAudioInterrupted = onAudioInterrupted;
        this.onTransportEvent = onTransportEvent;
        this.onRealtimeReady = null;

        this.ws = null;
        this.pendingStart = null;
        this.realtimeReady = false;
        this.pendingRealtimeReadyWaiters = [];
    }

    get isOpen() {
        return this.ws?.readyState === WebSocket.OPEN;
    }

    async connect() {
        if (this.isOpen) {
            return;
        }

        await new Promise((resolve, reject) => {
            const socket = new WebSocket(this.url);
            this.ws = socket;

            socket.onopen = () => {
                this.onLog('Browser websocket connected.');
                this.onOpen?.();
                resolve();
            };

            socket.onclose = () => {
                this.onLog('Browser websocket disconnected.');
                this.rejectPendingStart(new Error('Connection closed before the session could start.'));
                this.onClose?.();
            };

            socket.onerror = () => {
                const error = new Error('Failed to connect browser websocket.');
                this.rejectPendingStart(error);
                this.onError?.({ type: 'session.error', message: error.message });
                reject(error);
            };

            socket.onmessage = (event) => {
                this.handleMessage(event.data);
            };
        });
    }

    async startSession(payload) {
    try{
        await this.connect();
        this.resetRealtimeReadyState();

        return await new Promise((resolve, reject) => {
            this.pendingStart = { resolve, reject };
            try {
                this.sendJson({
                    type: 'session.start',
                    ...payload,
                });
            } catch (error) {
                this.rejectPendingStart(error);
                console.error('Failed to send session start message over websocket:', error);
                reject(error);
            }
        });
    }catch(error){
        console.error('Failed to start session:', error);
        throw error;
    }
    }

    sendAudioChunk(chunk, { commit = false } = {}) {
        if (!chunk?.base64) {
            return false;
        }

        return this.sendJson({
            type: 'input_audio_buffer.append',
            audio: chunk.base64,
            commit,
        });
    }

    stopSession(reason = 'Browser requested stop.') {
        return this.sendJson({
            type: 'session.stop',
            reason,
        });
    }

    close() {
        if (this.ws && this.ws.readyState < WebSocket.CLOSING) {
            this.ws.close();
        }
        this.ws = null;
        this.resetRealtimeReadyState();
    }

    waitForRealtimeReady({ timeoutMs = 7000 } = {}) {
        if (this.realtimeReady) {
            return Promise.resolve();
        }

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.pendingRealtimeReadyWaiters = this.pendingRealtimeReadyWaiters.filter((waiter) => waiter.resolve !== resolve);
                reject(new Error(`Timed out waiting for realtime readiness event (${timeoutMs}ms).`));
            }, timeoutMs);

            this.pendingRealtimeReadyWaiters.push({
                resolve: () => {
                    clearTimeout(timeout);
                    resolve();
                },
            });
        });
    }

    handleMessage(rawMessage) {
        let data;

        try {
            data = JSON.parse(rawMessage);
        } catch {
            this.onLog(`Received non-JSON websocket payload: ${rawMessage}`);
            return;
        }

        switch (data.type) {
            case 'session.started':
                this.onSessionStarted?.(data);
                this.resolvePendingStart(data);
                return;
            case 'session.stopped':
                this.onSessionStopped?.(data);
                return;
            case 'session.busy':
                this.onBusy?.(data);
                this.rejectPendingStart(new Error(data.message));
                return;
            case 'session.info':
                this.onInfo?.(data);
                return;
            case 'session.error':
                this.onError?.(data);
                this.rejectPendingStart(new Error(data.message));
                return;
            case 'user_transcript':
                this.onUserTranscript?.(data);
                return;
            case 'agent_start':
                this.onAgentStart?.(data);
                return;
            case 'agent_end':
                this.onAgentEnd?.(data);
                return;
            case 'agent_handoff':
                this.onAgentHandoff?.(data);
                return;
            case 'agent_tool_start':
                this.onAgentToolStart?.(data);
                return;
            case 'agent_tool_end':
                this.onAgentToolEnd?.(data);
                return;
            case 'guardrail_tripped':
                this.onGuardrailTripped?.(data);
                return;
            case 'audio_start':
                this.onAudioStart?.(data);
                return;
            case 'audio.chunk':
                this.onAudioChunk?.(data);
                return;
            case 'audio_stopped':
                this.onAudioStopped?.(data);
                return;
            case 'audio_interrupted':
                this.onAudioInterrupted?.(data);
                return;
            case 'transport_event':
                this.onTransportEvent?.(data);
                this.maybeMarkRealtimeReady(data);
                return;
            default:
                this.onLog(`Unhandled browser websocket event: ${JSON.stringify(data)}`);
        }
    }

    resetRealtimeReadyState() {
        this.realtimeReady = false;
        this.pendingRealtimeReadyWaiters = [];
    }

    maybeMarkRealtimeReady(message) {
        const eventType = message?.eventType;
        if (!eventType) {
            return;
        }

        if (
            eventType === 'session.updated' ||
            eventType === 'session.created' ||
            eventType === 'server.ready'
        ) {
            this.markRealtimeReady(eventType);
        }
    }

    markRealtimeReady(sourceEventType) {
        if (this.realtimeReady) {
            return;
        }

        this.realtimeReady = true;
        this.onRealtimeReady?.({ eventType: sourceEventType });

        const waiters = this.pendingRealtimeReadyWaiters;
        this.pendingRealtimeReadyWaiters = [];
        waiters.forEach((waiter) => waiter.resolve());
    }

    sendJson(payload) {
        if (!this.isOpen) {
            return false;
        }

        this.ws.send(JSON.stringify(payload));
        return true;
    }

    resolvePendingStart(value) {
        if (!this.pendingStart) {
            return;
        }

        this.pendingStart.resolve(value);
        this.pendingStart = null;
    }

    rejectPendingStart(error) {
        if (!this.pendingStart) {
            return;
        }

        this.pendingStart.reject(error);
        this.pendingStart = null;
    }
}