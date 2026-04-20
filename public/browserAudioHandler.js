export class BrowserAudioHandler {
    constructor({ onAudioChunk, onLog, onAudioPlaybackStart, onAudioPlaybackStop } = {}) {
        this.onAudioChunk = onAudioChunk;
        this.onLog = onLog || (() => {});
        this.onAudioPlaybackStart = onAudioPlaybackStart;
        this.onAudioPlaybackStop = onAudioPlaybackStop;

        this.audioContext = null;
        this.stream = null;
        this.source = null;
        this.processor = null;
        this.isRecording = false;

        this.ttsAudioCtx = null;
        this.ttsActiveSources = [];
        this.audioPlaybackActive = false;

        this.captureConfig = {
            sampleRate: 24000,
            format: 'pcm16',
            channels: 1,
        };

        this.playbackConfig = {
            sampleRate: 24000,
            format: 'pcm16',
            channels: 1,
        };
    }

    log(message) {
        this.onLog(message);
    }

    setAudioTransportConfig({ input, output } = {}) {
        if (input) {
            this.captureConfig = {
                ...this.captureConfig,
                ...input,
            };
        }

        if (output) {
            this.playbackConfig = {
                ...this.playbackConfig,
                ...output,
            };
        }
    }

    async startCapture() {
        this.log('Requesting microphone access...');

        this.stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                channelCount: 1,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
            },
        });

        this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const inputSampleRate = this.audioContext.sampleRate;
        const targetSampleRate = this.captureConfig.sampleRate;

        this.initPlaybackAudio();

        this.source = this.audioContext.createMediaStreamSource(this.stream);
        this.processor = this.audioContext.createScriptProcessor(4096, 1, 1);
        this.isRecording = true;

        this.processor.onaudioprocess = (event) => {
            if (!this.isRecording) {
                return;
            }

            const inputData = event.inputBuffer.getChannelData(0);
            const downsampled = this.downsampleBuffer(inputData, inputSampleRate, targetSampleRate);
            const encoded = this.encodeInputAudioChunk(downsampled, this.captureConfig.format);

            this.onAudioChunk?.({
                ...encoded,
                sampleRate: targetSampleRate,
                format: this.captureConfig.format,
                channels: this.captureConfig.channels,
            });
        };

        this.source.connect(this.processor);

        const silentGain = this.audioContext.createGain();
        silentGain.gain.value = 0;
        this.processor.connect(silentGain);
        silentGain.connect(this.audioContext.destination);

        this.log(`Microphone capture started at ${targetSampleRate}Hz ${this.captureConfig.format}.`);
    }

    async stopCapture() {
        this.isRecording = false;

        if (this.source) {
            this.source.disconnect();
            this.source = null;
        }

        if (this.processor) {
            this.processor.disconnect();
            this.processor = null;
        }

        if (this.stream) {
            this.stream.getTracks().forEach((track) => track.stop());
            this.stream = null;
        }

        if (this.audioContext) {
            await this.audioContext.close();
            this.audioContext = null;
        }

        this.stopPlayback();
        this.log('Microphone capture stopped.');
    }

    initPlaybackAudio() {
        const requestedRate = this.playbackConfig.sampleRate;

        if (!this.ttsAudioCtx || this.ttsAudioCtx.sampleRate !== requestedRate) {
            if (this.ttsAudioCtx) {
                this.ttsAudioCtx.close().catch(() => {});
            }

            this.ttsAudioCtx = new (window.AudioContext || window.webkitAudioContext)({
                sampleRate: requestedRate,
            });
        }

        if (this.ttsAudioCtx.state === 'suspended') {
            this.ttsAudioCtx.resume().catch(() => {});
        }
    }

    stopPlayback() {
        this.ttsActiveSources.forEach((source) => {
            try {
                source.stop();
            } catch {
                // Ignore stop errors for already finished sources.
            }
        });

        this.ttsActiveSources = [];
        this.setAudioPlaybackState(false);
    }

    handleAssistantAudioChunk(base64Audio, { format = this.playbackConfig.format, sampleRate = this.playbackConfig.sampleRate } = {}) {
        if (!this.ttsAudioCtx) {
            this.initPlaybackAudio();
        }

        if (!this.ttsAudioCtx) {
            return;
        }

        const float32Array = this.decodeOutputAudioToFloat32(base64Audio, format);
        const audioBuffer = this.ttsAudioCtx.createBuffer(1, float32Array.length, sampleRate);
        audioBuffer.getChannelData(0).set(float32Array);

        const source = this.ttsAudioCtx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(this.ttsAudioCtx.destination);

        const now = this.ttsAudioCtx.currentTime;
        let nextStartTime = now;

        if (this.ttsActiveSources.length > 0) {
            const lastSource = this.ttsActiveSources[this.ttsActiveSources.length - 1];
            nextStartTime = Math.max(now, lastSource.nextStartTime || 0);
        }

        source.start(nextStartTime);
        source.nextStartTime = nextStartTime + audioBuffer.duration;
        this.ttsActiveSources.push(source);
        this.setAudioPlaybackState(true);

        source.onended = () => {
            this.ttsActiveSources = this.ttsActiveSources.filter((activeSource) => activeSource !== source);
            if (this.ttsActiveSources.length === 0) {
                this.setAudioPlaybackState(false);
            }
        };
    }

    encodeInputAudioChunk(floatSamples, format) {
        if (format !== 'pcm16') {
            throw new Error(`Unsupported input audio format: ${format}`);
        }

        const pcmBuffer = new ArrayBuffer(floatSamples.length * 2);
        const view = new DataView(pcmBuffer);

        for (let index = 0; index < floatSamples.length; index += 1) {
            let sample = Math.max(-1, Math.min(1, floatSamples[index]));
            if (Number.isNaN(sample)) {
                sample = 0;
            }

            const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
            view.setInt16(index * 2, int16, true);
        }

        return {
            binary: pcmBuffer,
            base64: this.arrayBufferToBase64(pcmBuffer),
        };
    }

    decodeOutputAudioToFloat32(base64Audio, format) {
        if (format !== 'pcm16') {
            throw new Error(`Unsupported output audio format: ${format}`);
        }

        const bytes = this.base64ToUint8Array(base64Audio);
        const int16Array = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
        const float32Array = new Float32Array(int16Array.length);

        for (let index = 0; index < int16Array.length; index += 1) {
            float32Array[index] = int16Array[index] / 32768.0;
        }

        return float32Array;
    }

    base64ToUint8Array(base64) {
        const binaryString = atob(base64 || '');
        const length = binaryString.length;
        const bytes = new Uint8Array(length);

        for (let index = 0; index < length; index += 1) {
            bytes[index] = binaryString.charCodeAt(index);
        }

        return bytes;
    }

    arrayBufferToBase64(buffer) {
        const bytes = new Uint8Array(buffer);
        let binary = '';

        for (let index = 0; index < bytes.length; index += 1) {
            binary += String.fromCharCode(bytes[index]);
        }

        return btoa(binary);
    }

    setAudioPlaybackState(active) {
        if (this.audioPlaybackActive === active) {
            return;
        }

        this.audioPlaybackActive = active;

        if (active) {
            this.onAudioPlaybackStart?.();
        } else {
            this.onAudioPlaybackStop?.();
        }
    }

    downsampleBuffer(buffer, inputSampleRate, outputSampleRate) {
        if (outputSampleRate === inputSampleRate) {
            return buffer;
        }

        const sampleRateRatio = inputSampleRate / outputSampleRate;
        const newLength = Math.round(buffer.length / sampleRateRatio);
        const result = new Float32Array(newLength);
        let offsetResult = 0;
        let offsetBuffer = 0;

        while (offsetResult < newLength) {
            const nextOffsetBuffer = Math.round((offsetResult + 1) * sampleRateRatio);
            let accum = 0;
            let count = 0;

            for (let index = offsetBuffer; index < nextOffsetBuffer && index < buffer.length; index += 1) {
                if (!Number.isNaN(buffer[index])) {
                    accum += buffer[index];
                    count += 1;
                }
            }

            result[offsetResult] = count > 0 ? accum / count : 0;
            offsetResult += 1;
            offsetBuffer = nextOffsetBuffer;
        }

        return result;
    }
}