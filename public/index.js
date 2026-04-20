import { BrowserAudioHandler } from './browserAudioHandler.js';
import { UserWSHandler } from './userWSHandler.js';

const STORAGE_KEY = 'voiceAssistantSettings';

const appState = {
    isConnected: false,
    isRecording: false,
    isStarting: false,
    providerReady: false,
    realtimeServerReady: false,
    activeProvider: '',
    activeVoice: 'alloy',
    sessionSettings: {
        instructions: 'You are a real-time voice assistant. Keep responses concise and helpful.',
        modalities: 'audio',
        audioFormat: 'pcm16',
        turnDetection: 'server_vad',
        threshold: 0.3,
        prefixPaddingMs: 200,
        silenceDurationMs: 150,
        createResponse: true,
    },
};

const startButton = document.getElementById('startBtn');
const conversationDisplay = document.getElementById('conversationDisplay');
const eventLogsDisplay = document.getElementById('eventLogsDisplay');
const instructionsInput = document.getElementById('instructions');
const modalitiesInput = document.getElementById('modalities');
const audioFormatInput = document.getElementById('audioFormat');
const turnDetectionInput = document.getElementById('turnDetection');
const thresholdInput = document.getElementById('threshold');
const prefixPaddingInput = document.getElementById('prefixPadding');
const silenceDurationInput = document.getElementById('silenceDuration');
const createResponseInput = document.getElementById('createResponse');
const activeProviderBadge = document.getElementById('activeProvider');
const activeVoiceInput = document.getElementById('activeVoice');
const realtimeReadyBadge = document.getElementById('realtimeReadyBadge');
const vadHeader = document.getElementById('vadHeader');
const vadSubgroup = document.getElementById('vadSubgroup');
const HIDDEN_EVENT_LOG_TYPES = new Set([
    'response.output_audio_transcript.delta',
    'response.output_text.delta',
    'response.output_audio.delta',
    'input_audio_buffer.committed'
]);

function formatEventTimestamp(date = new Date()) {
    const pad2 = (value) => String(value).padStart(2, '0');
    const pad3 = (value) => String(value).padStart(3, '0');

    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}.${pad3(date.getMilliseconds())}`;
}

function clearEventLogs() {
    if (!eventLogsDisplay) {
        return;
    }

    eventLogsDisplay.replaceChildren();
}

function normalizeModalitiesValue(value) {
    return value === 'audio' ? 'audio' : 'audio';
}

function updateWaitingCursor() {
    document.body.classList.toggle('app-waiting', appState.isStarting);
}

function syncActiveVoice(value) {
    const resolvedVoice = typeof value === 'string' && value.trim() ? value.trim() : 'alloy';
    appState.activeVoice = resolvedVoice;

    if (activeVoiceInput) {
        activeVoiceInput.value = resolvedVoice;
    }
}

const browserAudioHandler = new BrowserAudioHandler({
    onLog: (message) => addLog(message, 'info'),
    onAudioPlaybackStart: () => addLog('Assistant audio playback started.', 'success'),
    onAudioPlaybackStop: () => addLog('Assistant audio playback queue drained.', 'info'),
    onAudioChunk: (chunk) => {
        if (!socketHandler.sendAudioChunk(chunk)) {
            addLog('Audio chunk dropped because the browser websocket is not connected.', 'warning');
        }
    },
});

browserAudioHandler.setAudioTransportConfig({
    input: {
        format: 'pcm16',
        sampleRate: 24000,
        channels: 1,
    },
    output: {
        format: 'pcm16',
        sampleRate: 24000,
        channels: 1,
    },
});

const socketHandler = new UserWSHandler({
    onSessionStarted: (message) => {
        clearEventLogs();
        if (message.activeProvider && activeProviderBadge) {
            activeProviderBadge.textContent = message.activeProvider;
            appState.providerReady = true;
            appState.activeProvider = message.activeProvider;
        }
        syncActiveVoice(message.activeVoice);
        appState.realtimeServerReady = false;
        updateRealtimeReadyBadge();
        addLog(message.message, 'success');
        addMessageToConversation(`System: ${message.message}`, 'system');
        updateStartButton();
    },
    onSessionStopped: (message) => {
        addLog(message.message, 'warning');
        addMessageToConversation(`System: ${message.message}`, 'system');
        resetConnectionState();
    },
    onBusy: (message) => {
        addLog(message.message, 'warning');
        addMessageToConversation(`System: ${message.message}`, 'warning');
        resetConnectionState();
        socketHandler.close();
    },
    onInfo: (message) => {
        if (message.activeProvider && activeProviderBadge) {
            activeProviderBadge.textContent = message.activeProvider;
            appState.providerReady = true;
            appState.activeProvider = message.activeProvider;
        }
        syncActiveVoice(message.activeVoice);
        addLog(message.message, message.level || 'info');
        updateStartButton();
    },
    onError: (message) => {
        addLog(message.message, 'error');
        addMessageToConversation(`System: ${message.message}`, 'error');
    },
    onUserTranscript: (message) => {
        addMessageToConversation(`You: ${message.text}`, 'user');
    },
    onAgentStart: (message) => {
        addLog(message.message, 'info');
    },
    onAgentEnd: (message) => {
        addMessageToConversation(`Assistant: ${message.output}`, 'assistant');
    },
    onAgentHandoff: (message) => {
        addLog(`Agent handoff: ${message.from} → ${message.to}.`, 'info');
    },
    onAgentToolStart: (message) => {
        addLog(`Agent tool started: ${message.toolName}.`, 'info');
    },
    onAgentToolEnd: (message) => {
        addLog(`Agent tool completed: ${message.toolName}.`, 'success');
    },
    onGuardrailTripped: (message) => {
        addLog(`Guardrail triggered: ${message.message}`, 'warning');
    },
    onAudioStart: () => {
        addLog('Assistant started sending audio chunks.', 'success');
    },
    onAudioChunk: (message) => {
        browserAudioHandler.handleAssistantAudioChunk(message.audio, {
            format: message.format,
            sampleRate: message.sampleRate,
        });
    },
    onAudioStopped: () => {
        addLog('Assistant finished generating audio.', 'info');
    },
    onAudioInterrupted: () => {
        browserAudioHandler.stopPlayback();
        addLog('Assistant audio playback interrupted.', 'warning');
    },
    onTransportEvent: (message) => {
        if (HIDDEN_EVENT_LOG_TYPES.has(message.eventType)) {
            return;
        }

        addLog(`SDK event: ${message.eventType}`, 'info');
    },
    onRealtimeReady: (message) => {
        appState.realtimeServerReady = true;
        updateRealtimeReadyBadge();
        addLog(`Realtime server ready for audio input (${message.eventType}).`, 'success');
        addMessageToConversation('System: Realtime server ready. Start speaking.', 'system');
    },
    onClose: () => {
        resetConnectionState();
        updateRealtimeReadyBadge();
        updateStartButton();
    },
});

document.addEventListener('DOMContentLoaded', async () => {
    loadSettingsFromStorage();
    await initializeProviderFromServer();
    bindUiEvents();
    updateRealtimeReadyBadge();
    updateStartButton();
    addLog('System initialized.', 'info');
    addLog('Ready to connect to the voice agent bridge.', 'info');
});

async function initializeProviderFromServer() {
    try {
        const response = await fetch('/api/health', { method: 'GET' });
        if (!response.ok) {
            throw new Error(`Health check failed: HTTP ${response.status}`);
        }

        const health = await response.json();
        const provider = typeof health?.activeProvider === 'string'
            ? health.activeProvider.trim()
            : '';
        const voice = typeof health?.activeVoice === 'string'
            ? health.activeVoice.trim()
            : '';

        if (provider) {
            appState.providerReady = true;
            appState.activeProvider = provider;
            if (activeProviderBadge) {
                activeProviderBadge.textContent = provider;
            }
            syncActiveVoice(voice);
            addLog(`Active provider detected: ${provider}`, 'success');
            return;
        }

        addLog('Active provider was not returned by server. Start remains disabled.', 'error');
    } catch (error) {
        addLog(`Unable to fetch active provider from server: ${error?.message || error}`, 'error');
    }
}

function bindUiEvents() {
    startButton.addEventListener('click', () => {
        if (appState.isRecording) {
            void stopConversation();
        } else {
            void startConversation();
        }
    });

    vadHeader.addEventListener('click', toggleVadGroup);

    [   instructionsInput,
        modalitiesInput,
        audioFormatInput,
        turnDetectionInput,
        thresholdInput,
        prefixPaddingInput,
        silenceDurationInput,
        createResponseInput,
    ].forEach((element) => {
        element.addEventListener('change', handleSettingsChanged);
    });
}

function toggleVadGroup() {
    vadHeader.classList.toggle('collapsed');
    vadSubgroup.classList.toggle('collapsed');
}

function handleSettingsChanged() {
    updateSettingsFromUi();

    if (turnDetectionInput.value === 'server_vad') {
        addLog('Turn detection set to Server VAD.', 'info');
    }
}

async function startConversation() {
    if (appState.isStarting || appState.isRecording) {
        return;
    }

    appState.isStarting = true;
    appState.realtimeServerReady = false;
    updateRealtimeReadyBadge();
    updateSettingsFromUi();
    updateStartButton();

    const payload = buildSessionStartPayload();

    if (payload.settings.audioFormat !== 'pcm16') {
        payload.settings.audioFormat = 'pcm16';
        audioFormatInput.value = 'pcm16';
        addLog('PCM16 is enforced for SDK audio streaming. The selected format was normalized.', 'warning');
    }

    try {
        await socketHandler.startSession(payload);
        await socketHandler.waitForRealtimeReady({ timeoutMs: 7000 });
        await browserAudioHandler.startCapture();

        appState.isConnected = true;
        appState.isRecording = true;
        addLog('Voice capture and websocket streaming are active.', 'success');
    } catch (error) {
        addLog(`Unable to start voice session: ${error?.message || error}`, 'error');
        addLog('Readiness note: use session.updated/session.created as readiness signal. agent_start means turn processing already began.', 'warning');
        socketHandler.close();
        resetConnectionState();
    } finally {
        appState.isStarting = false;
        updateStartButton();
    }
}

async function stopConversation() {
    if (appState.isStarting) {
        return;
    }

    appState.isStarting = true;
    updateStartButton();

    try {
        await browserAudioHandler.stopCapture();
        socketHandler.stopSession('Voice session stopped by the browser.');
        socketHandler.close();
        addLog('Voice conversation stopped.', 'warning');
    } catch (error) {
        addLog(`Error while stopping the voice session: ${error?.message || error}`, 'error');
    } finally {
        resetConnectionState();
        appState.isStarting = false;
        updateStartButton();
    }
}

function buildSessionStartPayload() {
    return {
        settings: {
            instructions: appState.sessionSettings.instructions,
            modalities: appState.sessionSettings.modalities,
            audioFormat: appState.sessionSettings.audioFormat,
            turnDetection: appState.sessionSettings.turnDetection,
            threshold: appState.sessionSettings.threshold,
            prefixPaddingMs: appState.sessionSettings.prefixPaddingMs,
            silenceDurationMs: appState.sessionSettings.silenceDurationMs,
            createResponse: appState.sessionSettings.createResponse,
        },
    };
}

function updateSettingsFromUi() {
    appState.sessionSettings = {
        instructions: instructionsInput.value,
        modalities: normalizeModalitiesValue(modalitiesInput.value),
        audioFormat: audioFormatInput.value,
        turnDetection: turnDetectionInput.value,
        threshold: Number.parseFloat(thresholdInput.value),
        prefixPaddingMs: Number.parseInt(prefixPaddingInput.value, 10),
        silenceDurationMs: Number.parseInt(silenceDurationInput.value, 10),
        createResponse: createResponseInput.checked,
    };

    saveSettingsToStorage();
}

function saveSettingsToStorage() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState.sessionSettings));
}

function loadSettingsFromStorage() {
    const savedSettings = localStorage.getItem(STORAGE_KEY);
    if (savedSettings) {
        try {
            const parsedSettings = JSON.parse(savedSettings);
            appState.sessionSettings = {
                ...appState.sessionSettings,
                ...parsedSettings,
            };
        } catch {
            addLog('Ignoring invalid saved settings from local storage.', 'warning');
        }
    }

    instructionsInput.value = appState.sessionSettings.instructions;
    appState.sessionSettings.modalities = normalizeModalitiesValue(appState.sessionSettings.modalities);
    modalitiesInput.value = appState.sessionSettings.modalities;
    audioFormatInput.value = appState.sessionSettings.audioFormat;
    turnDetectionInput.value = appState.sessionSettings.turnDetection;
    thresholdInput.value = String(appState.sessionSettings.threshold);
    prefixPaddingInput.value = String(appState.sessionSettings.prefixPaddingMs);
    silenceDurationInput.value = String(appState.sessionSettings.silenceDurationMs);
    createResponseInput.checked = appState.sessionSettings.createResponse;
    syncActiveVoice(appState.activeVoice);
}

const USER_AVATAR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22" aria-label="User">
  <circle cx="12" cy="7" r="4" fill="#b8860b"/>
  <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" fill="#b8860b"/>
</svg>`;

const BOT_AVATAR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22" aria-label="Assistant">
  <rect x="5" y="8" width="14" height="11" rx="2" fill="#059669"/>
  <circle cx="12" cy="5" r="2" fill="#059669"/>
  <line x1="12" y1="7" x2="12" y2="8" stroke="#059669" stroke-width="1.5"/>
  <circle cx="9" cy="13.5" r="1.5" fill="white"/>
  <circle cx="15" cy="13.5" r="1.5" fill="white"/>
  <rect x="8.5" y="16" width="7" height="1.2" rx="0.6" fill="white"/>
  <line x1="7.5" y1="19" x2="7.5" y2="21" stroke="#059669" stroke-width="1.5"/>
  <line x1="16.5" y1="19" x2="16.5" y2="21" stroke="#059669" stroke-width="1.5"/>
</svg>`;

function createAvatarEl(svgString) {
    const wrapper = document.createElement('span');
    wrapper.className = 'message-avatar';
    wrapper.innerHTML = svgString;
    return wrapper;
}

function addMessageToConversation(message, kind = 'system') {
    const messageElement = document.createElement('div');
    messageElement.className = `message ${kind}`;

    if (kind === 'user') {
        const text = message.startsWith('You: ') ? message.slice(5) : message;
        const body = document.createElement('div');
        body.className = 'message-body';
        const textSpan = document.createElement('span');
        textSpan.className = 'message-text';
        textSpan.textContent = text;
        body.appendChild(textSpan);
        body.appendChild(createAvatarEl(USER_AVATAR_SVG));
        messageElement.appendChild(body);
    } else if (kind === 'assistant') {
        const text = message.startsWith('Assistant: ') ? message.slice(11) : message;
        const body = document.createElement('div');
        body.className = 'message-body';
        body.appendChild(createAvatarEl(BOT_AVATAR_SVG));
        const textSpan = document.createElement('span');
        textSpan.className = 'message-text';
        textSpan.textContent = text;
        body.appendChild(textSpan);
        messageElement.appendChild(body);
    } else {
        messageElement.textContent = message;
    }

    conversationDisplay.appendChild(messageElement);
    conversationDisplay.scrollTop = conversationDisplay.scrollHeight;
}

function addLog(message, type = 'info') {
    const entry = document.createElement('div');
    entry.className = `event-log-entry ${type}`;
    const timestamp = document.createElement('span');
    timestamp.className = 'event-log-timestamp';
    timestamp.textContent = `[${formatEventTimestamp()}]`;

    const text = document.createTextNode(` ${message}`);

    entry.appendChild(timestamp);
    entry.appendChild(text);
    eventLogsDisplay.appendChild(entry);

    eventLogsDisplay.scrollTop = eventLogsDisplay.scrollHeight;
}

function updateStartButton() {
    updateWaitingCursor();

    if (appState.isStarting) {
        startButton.disabled = true;
        startButton.textContent = appState.isRecording ? 'Stopping…' : 'Starting…';
        startButton.style.cursor = 'wait';
        return;
    }

    if (!appState.providerReady) {
        startButton.disabled = true;
        startButton.textContent = 'Waiting provider…';
        startButton.style.cursor = 'not-allowed';
        return;
    }

    startButton.disabled = false;
    startButton.textContent = appState.isRecording ? 'Stop' : 'Start';
    startButton.style.cursor = 'pointer';
}

function updateRealtimeReadyBadge() {
    updateWaitingCursor();

    if (!realtimeReadyBadge) {
        return;
    }
}

function resetConnectionState() {
    appState.isConnected = false;
    appState.isRecording = false;
    appState.realtimeServerReady = false;
    updateWaitingCursor();
}