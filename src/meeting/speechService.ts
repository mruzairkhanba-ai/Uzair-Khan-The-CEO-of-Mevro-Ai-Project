interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: ((this: SpeechRecognitionLike, ev: Event) => unknown) | null;
  onend: ((this: SpeechRecognitionLike, ev: Event) => unknown) | null;
  onerror: ((this: SpeechRecognitionLike, ev: SpeechRecognitionErrorEventLike) => unknown) | null;
  onresult: ((this: SpeechRecognitionLike, ev: SpeechRecognitionEventLike) => unknown) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isWebSpeechSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export interface SpeechServiceCallbacks {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onListeningChange: (listening: boolean) => void;
  onError: (message: string, fatal: boolean, code?: string) => void;
}

/**
 * Centralized Speech Recognition Service.
 * Captures the user's microphone through Web Speech API (continuous mode)
 * with automatic restart and clean teardown.
 */
export class SpeechRecognitionService {
  private recognition: SpeechRecognitionLike | null = null;
  private shouldRun = false;
  private language = 'en-US';
  private restartTimer: number | null = null;
  private callbacks: SpeechServiceCallbacks | null = null;
  private consecutiveErrors = 0;

  start(language: string, callbacks: SpeechServiceCallbacks): boolean {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      callbacks.onError(
        'Browser speech recognition is unavailable here—switching to boosted Cloud Voice.',
        true,
        'unsupported',
      );
      return false;
    }

    this.stop();
    this.shouldRun = true;
    this.language = language;
    this.callbacks = callbacks;
    this.consecutiveErrors = 0;

    this.spawnInstance(Ctor);
    return true;
  }

  setLanguage(language: string): void {
    if (this.language === language) return;
    this.language = language;
    if (this.shouldRun && this.callbacks) {
      const cb = this.callbacks;
      this.start(language, cb);
    }
  }

  private spawnInstance(Ctor: SpeechRecognitionCtor): void {
    if (!this.shouldRun) return;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = this.language;
    rec.maxAlternatives = 3;

    rec.onstart = () => {
      this.consecutiveErrors = 0;
      this.callbacks?.onListeningChange(true);
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript ?? '';
        if (result.isFinal) {
          const cleaned = transcript.trim();
          if (cleaned) {
            this.callbacks?.onInterim('');
            this.callbacks?.onFinal(cleaned);
          }
        } else {
          interim += transcript;
        }
      }
      if (interim.trim()) {
        this.callbacks?.onInterim(interim.trim());
      }
    };

    rec.onerror = (event) => {
      const code = event.error;
      if (code === 'aborted' || code === 'no-speech') {
        return;
      }
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        this.shouldRun = false;
        this.callbacks?.onListeningChange(false);
        this.callbacks?.onError(
          'Browser speech service is blocked in this window—using boosted Cloud Voice automatically.',
          true,
          code,
        );
        return;
      }
      if (code === 'audio-capture') {
        this.shouldRun = false;
        this.callbacks?.onListeningChange(false);
        this.callbacks?.onError(
          'Browser speech could not access the microphone—using boosted Cloud Voice automatically.',
          true,
          code,
        );
        return;
      }
      if (code === 'network') {
        this.consecutiveErrors += 1;
        if (this.consecutiveErrors >= 2) {
          this.shouldRun = false;
          this.callbacks?.onListeningChange(false);
          this.callbacks?.onError(
            'Browser speech network error—switched to boosted Cloud Voice automatically.',
            true,
            code,
          );
        }
        return;
      }
      this.consecutiveErrors += 1;
      if (this.consecutiveErrors >= 3) {
        this.shouldRun = false;
        this.callbacks?.onListeningChange(false);
        this.callbacks?.onError(
          'Browser speech paused—switched to boosted Cloud Voice automatically.',
          true,
          code,
        );
      }
    };

    rec.onend = () => {
      this.callbacks?.onListeningChange(false);
      this.callbacks?.onInterim('');
      if (!this.shouldRun) return;
      this.restartTimer = window.setTimeout(() => {
        if (!this.shouldRun) return;
        const NextCtor = getSpeechRecognitionCtor();
        if (NextCtor) {
          this.spawnInstance(NextCtor);
        }
      }, 240);
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      this.restartTimer = window.setTimeout(() => {
        if (this.shouldRun) {
          const NextCtor = getSpeechRecognitionCtor();
          if (NextCtor) this.spawnInstance(NextCtor);
        }
      }, 450);
    }
  }

  stop(): void {
    this.shouldRun = false;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.recognition) {
      const ref = this.recognition;
      this.recognition = null;
      ref.onstart = null;
      ref.onresult = null;
      ref.onerror = null;
      ref.onend = null;
      try {
        ref.abort();
      } catch {
        try {
          ref.stop();
        } catch {
          // ignore
        }
      }
    }
    this.callbacks?.onInterim('');
    this.callbacks?.onListeningChange(false);
  }
}

export interface HandsFreeVadCallbacks {
  onSpeechDetected: () => void;
  onTranscribing: (active: boolean) => void;
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  /** Return true if browser Web Speech already handled speech recently, skipping duplicate cloud upload */
  shouldSkipUpload?: () => boolean;
}

/**
 * Hands-Free Boosted Cloud Voice Detector (16kHz mono PCM WAV with 0.6s pre-roll).
 * Captures directly from the Web Audio boosted vocal chain so:
 * - Works reliably inside iframes and ALL browsers (Chrome, Safari, Firefox, Edge).
 * - Never clips the opening "Hey..." thanks to the rolling pre-roll buffer.
 * - Normalizes quiet speech automatically before sending lossless WAV to `/api/meeting/transcribe`.
 */
export class HandsFreeVoiceTranscriber {
  private audioCtx: AudioContext | null = null;
  private sourceNode: AudioNode | null = null;
  private ownsSource = false;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private active = false;
  private paused = false;
  private language = 'en-US';
  private callbacks: HandsFreeVadCallbacks | null = null;

  private preRollChunks: Float32Array[] = [];
  private maxPreRollSamples = 0;
  private preRollSamples = 0;

  private speechChunks: Float32Array[] = [];
  private speechSamples = 0;
  private isSpeaking = false;
  private lastSpeechMs = 0;
  private speechStartMs = 0;
  private inFlight = false;
  private speechPeak = 0;
  private consecutiveActiveFrames = 0;
  private adaptiveNoiseFloor = 0.008;

  start(opts: {
    audioCtx: AudioContext | null;
    processedNode: AudioNode | null;
    fallbackStream: MediaStream;
    language: string;
    callbacks: HandsFreeVadCallbacks;
  }): boolean {
    this.stop();
    this.language = opts.language;
    this.callbacks = opts.callbacks;
    this.paused = false;

    try {
      let ctx = opts.audioCtx;
      let node = opts.processedNode;
      let ownsSource = false;

      if (!ctx || !node || ctx.state === 'closed') {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return false;
        ctx = new AudioCtx();
        node = ctx.createMediaStreamSource(opts.fallbackStream);
        ownsSource = true;
      }

      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      // 4096 samples ≈ 85ms at 48kHz — low CPU, responsive onset detection
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      // Connect via 0-gain sink so the user NEVER hears mic loopback feedback
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      this.audioCtx = ctx;
      this.sourceNode = node;
      this.ownsSource = ownsSource;
      this.processor = processor;
      this.silentGain = silentGain;
      this.maxPreRollSamples = Math.round(ctx.sampleRate * 0.65);
      this.resetBuffers();
      this.adaptiveNoiseFloor = 0.008;
      this.active = true;

      const sampleRate = ctx.sampleRate;
      const minSpeechMs = 340;
      const silenceStopMs = 1150;
      const maxClipMs = 16000;

      processor.onaudioprocess = (event) => {
        if (!this.active || this.paused) return;
        const input = event.inputBuffer.getChannelData(0);
        if (!input || input.length === 0) return;

        let sum = 0;
        let peak = 0;
        for (let i = 0; i < input.length; i += 1) {
          const s = input[i];
          const a = Math.abs(s);
          if (a > peak) peak = a;
          sum += s * s;
        }
        const rms = Math.sqrt(sum / input.length);
        const now = performance.now();

        // Sensitive dynamic threshold: catches soft/distant speakers while ignoring steady fan hum
        const onsetThreshold = Math.max(0.014, Math.min(0.065, this.adaptiveNoiseFloor * 2.7));
        const holdThreshold = onsetThreshold * 0.62;

        const copy = new Float32Array(input.length);
        copy.set(input);

        if (!this.isSpeaking) {
          // Track ambient room noise slowly while idle
          if (rms < onsetThreshold) {
            this.adaptiveNoiseFloor = this.adaptiveNoiseFloor * 0.94 + rms * 0.06;
          }

          // Maintain ~0.65s rolling pre-roll so the first syllable ("Hey") is always included
          this.preRollChunks.push(copy);
          this.preRollSamples += copy.length;
          while (this.preRollSamples > this.maxPreRollSamples && this.preRollChunks.length > 1) {
            const removed = this.preRollChunks.shift();
            if (removed) this.preRollSamples -= removed.length;
          }

          if (rms >= onsetThreshold) {
            this.consecutiveActiveFrames += 1;
            if (this.consecutiveActiveFrames >= 2) {
              this.isSpeaking = true;
              this.speechStartMs = now;
              this.lastSpeechMs = now;
              this.speechPeak = peak;
              this.speechChunks = [...this.preRollChunks];
              this.speechSamples = this.preRollSamples;
              this.preRollChunks = [];
              this.preRollSamples = 0;
              this.callbacks?.onSpeechDetected();
            }
          } else {
            this.consecutiveActiveFrames = 0;
          }
          return;
        }

        // Currently capturing an active utterance
        this.speechChunks.push(copy);
        this.speechSamples += copy.length;
        if (peak > this.speechPeak) this.speechPeak = peak;

        if (rms >= holdThreshold) {
          this.lastSpeechMs = now;
        }

        const elapsedMs = now - this.speechStartMs;
        const silentMs = now - this.lastSpeechMs;

        if (silentMs >= silenceStopMs || elapsedMs >= maxClipMs) {
          const captured = this.speechChunks;
          const totalLen = this.speechSamples;
          const clipPeak = this.speechPeak;
          const clipDurationMs = elapsedMs;
          this.resetBuffers();

          if (clipDurationMs >= minSpeechMs && clipPeak >= 0.018 && !this.inFlight) {
            void this.flushClip(captured, totalLen, sampleRate);
          }
        }
      };

      node.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  setLanguage(language: string): void {
    this.language = language;
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.resetBuffers();
    }
  }

  isRunning(): boolean {
    return this.active;
  }

  private resetBuffers(): void {
    this.isSpeaking = false;
    this.speechChunks = [];
    this.speechSamples = 0;
    this.speechPeak = 0;
    this.consecutiveActiveFrames = 0;
    this.preRollChunks = [];
    this.preRollSamples = 0;
  }

  private async flushClip(
    chunks: Float32Array[],
    totalSamples: number,
    inputSampleRate: number,
  ): Promise<void> {
    if (!this.active) return;
    if (this.callbacks?.shouldSkipUpload?.()) {
      return;
    }

    this.inFlight = true;
    this.callbacks?.onTranscribing(true);

    try {
      const merged = mergeFloat32(chunks, totalSamples);
      // Auto-normalize quiet speech up to crisp level (~0.75 peak) without clipping
      normalizeVocalBuffer(merged, 0.78, 5.0);
      const downsampled = downsampleBuffer(merged, inputSampleRate, 16000);
      const wavBlob = encodeMonoWav16(downsampled, 16000);
      if (wavBlob.size < 3200) {
        return;
      }

      const transcript = await uploadAudioForTranscription(wavBlob, 'audio/wav', this.language);
      if (!this.active) return;
      // Double-check browser Web Speech didn't emit the same turn while the HTTP request was in flight
      if (this.callbacks?.shouldSkipUpload?.()) {
        return;
      }
      if (transcript) {
        this.callbacks?.onTranscript(transcript);
      }
    } catch (err) {
      if (this.active) {
        this.callbacks?.onError(
          err instanceof Error ? err.message : 'Voice transcription failed. Try again.',
        );
      }
    } finally {
      this.inFlight = false;
      this.callbacks?.onTranscribing(false);
    }
  }

  stop(): void {
    this.active = false;
    this.paused = false;
    this.inFlight = false;
    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // ignore
      }
      this.silentGain = null;
    }
    if (this.ownsSource && this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.audioCtx?.close().catch(() => {});
    }
    this.sourceNode = null;
    this.audioCtx = null;
    this.ownsSource = false;
    this.resetBuffers();
  }
}

/**
 * Push-to-Talk Audio Recorder backed by server-side Gemini transcription
 * (`/api/meeting/transcribe` -> `gemini-3.5-transcribe`).
 * Captures lossless normalized 16kHz WAV when Web Audio node is provided (so soft speech is boosted cleanly),
 * falling back to MediaRecorder if needed.
 */
export class PushToTalkTranscriber {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private mimeType = 'audio/webm';

  // Web Audio WAV capture path for boosted, normalized, universal playback/transcription
  private wavProcessor: ScriptProcessorNode | null = null;
  private wavSilentGain: GainNode | null = null;
  private wavSource: AudioNode | null = null;
  private wavSampleRate = 16000;
  private wavChunks: Float32Array[] = [];
  private wavTotalSamples = 0;
  private recordingWav = false;

  isRecording(): boolean {
    return this.recordingWav || this.recorder?.state === 'recording';
  }

  start(stream: MediaStream, audioCtx?: AudioContext | null, processedNode?: AudioNode | null): void {
    this.cancel();

    // Prefer boosted 16kHz normalized WAV when Web Audio pipeline is running
    if (audioCtx && processedNode && audioCtx.state !== 'closed') {
      try {
        if (audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        const silentGain = audioCtx.createGain();
        silentGain.gain.value = 0;

        this.wavChunks = [];
        this.wavTotalSamples = 0;
        this.wavSampleRate = audioCtx.sampleRate;
        this.wavProcessor = processor;
        this.wavSilentGain = silentGain;
        this.wavSource = processedNode;
        this.recordingWav = true;

        const maxSamples = audioCtx.sampleRate * 45;
        processor.onaudioprocess = (event) => {
          if (!this.recordingWav || this.wavTotalSamples >= maxSamples) return;
          const input = event.inputBuffer.getChannelData(0);
          const copy = new Float32Array(input.length);
          copy.set(input);
          this.wavChunks.push(copy);
          this.wavTotalSamples += copy.length;
        };

        processedNode.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(audioCtx.destination);
        return;
      } catch {
        this.cleanupWav();
      }
    }

    if (typeof MediaRecorder === 'undefined') {
      throw new Error('Audio clip recording is not supported in this browser.');
    }
    const preferred = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    const supported = preferred.find((m) => MediaRecorder.isTypeSupported(m));
    this.mimeType = supported || 'audio/webm';
    this.chunks = [];

    const recorder = supported
      ? new MediaRecorder(stream, { mimeType: supported })
      : new MediaRecorder(stream);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };
    this.recorder = recorder;
    recorder.start(250);
  }

  async stopAndTranscribe(language: string): Promise<string> {
    if (this.recordingWav) {
      const captured = this.wavChunks;
      const total = this.wavTotalSamples;
      const rate = this.wavSampleRate;
      this.cleanupWav();

      if (total < rate * 0.2) {
        return '';
      }
      const merged = mergeFloat32(captured, total);
      normalizeVocalBuffer(merged, 0.82, 6.0);
      const downsampled = downsampleBuffer(merged, rate, 16000);
      const wavBlob = encodeMonoWav16(downsampled, 16000);
      if (wavBlob.size < 1600) {
        return '';
      }
      return uploadAudioForTranscription(wavBlob, 'audio/wav', language);
    }

    const rec = this.recorder;
    if (!rec || rec.state !== 'recording') {
      return '';
    }

    const blob = await new Promise<Blob>((resolve) => {
      rec.onstop = () => {
        resolve(new Blob(this.chunks, { type: this.mimeType }));
      };
      rec.stop();
    });

    this.recorder = null;
    this.chunks = [];

    if (blob.size < 400) {
      return '';
    }

    return uploadAudioForTranscription(blob, this.mimeType, language);
  }

  cancel(): void {
    this.cleanupWav();
    if (this.recorder && this.recorder.state === 'recording') {
      try {
        this.recorder.onstop = null;
        this.recorder.stop();
      } catch {
        // ignore
      }
    }
    this.recorder = null;
    this.chunks = [];
  }

  private cleanupWav(): void {
    this.recordingWav = false;
    if (this.wavProcessor) {
      this.wavProcessor.onaudioprocess = null;
      try {
        this.wavProcessor.disconnect();
      } catch {
        // ignore
      }
      this.wavProcessor = null;
    }
    if (this.wavSilentGain) {
      try {
        this.wavSilentGain.disconnect();
      } catch {
        // ignore
      }
      this.wavSilentGain = null;
    }
    this.wavSource = null;
    this.wavChunks = [];
    this.wavTotalSamples = 0;
  }
}

async function uploadAudioForTranscription(
  blob: Blob,
  mimeType: string,
  language: string,
): Promise<string> {
  const base64 = await blobToBase64(blob);
  const res = await fetch('/api/meeting/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64: base64,
      mimeType,
      language,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as { transcript?: string; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Transcription failed.');
  }
  return (data.transcript ?? '').trim();
}

function mergeFloat32(chunks: Float32Array[], totalLength: number): Float32Array {
  const out = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Boosts quiet speech safely toward targetPeak (e.g. 0.8) with capped maxGain so room hiss stays controlled. */
function normalizeVocalBuffer(samples: Float32Array, targetPeak: number, maxGain: number): void {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak < 0.004 || peak >= targetPeak) return;
  const gain = Math.min(maxGain, targetPeak / peak);
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i] * gain;
    samples[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }
}

function downsampleBuffer(
  buffer: Float32Array,
  inputRate: number,
  targetRate: number,
): Float32Array {
  if (inputRate <= targetRate) return buffer;
  const ratio = inputRate / targetRate;
  const newLength = Math.max(1, Math.round(buffer.length / ratio));
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.min(buffer.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      accum += buffer[i];
      count += 1;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function encodeMonoWav16(samples: Float32Array, sampleRate: number): Blob {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i += 1) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio recording.'));
    reader.readAsDataURL(blob);
  });
}
