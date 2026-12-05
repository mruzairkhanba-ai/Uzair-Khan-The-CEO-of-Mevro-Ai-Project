export function mapMediaError(err: unknown, device: 'camera' | 'microphone'): string {
  const label = device === 'camera' ? 'Camera' : 'Microphone';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return `${label} access is not supported in this browser. Use a modern Chromium, Edge, or Safari browser over HTTPS.`;
  }
  const name = err instanceof DOMException ? err.name : (err as { name?: string })?.name || '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return `${label} permission was denied. Allow ${device} access in your browser site settings and try again.`;
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return `No ${device} was detected on this device. Connect a ${device} or continue without it.`;
    case 'NotReadableError':
    case 'TrackStartError':
      return `Your ${device} is currently in use by another application. Close the other app and try again.`;
    case 'OverconstrainedError':
      return `The requested ${device} settings are not supported by your hardware.`;
    case 'SecurityError':
      return `${label} access requires a secure context (HTTPS or localhost).`;
    default:
      return `Unable to start ${device}. Check hardware connection and browser permissions.`;
  }
}

/**
 * Local-only Camera Controller.
 * Never records or transmits webcam frames; tracks are released completely on stop().
 */
export class CameraController {
  private stream: MediaStream | null = null;

  async start(): Promise<MediaStream> {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(mapMediaError(null, 'camera'));
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      this.stream = stream;
      return stream;
    } catch (err) {
      throw new Error(mapMediaError(err, 'camera'));
    }
  }

  getStream(): MediaStream | null {
    return this.stream;
  }

  isActive(): boolean {
    return Boolean(this.stream?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled));
  }

  stop(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.stream = null;
    }
  }
}

/**
 * Microphone Controller with Web Audio vocal boost, high-pass rumble filter,
 * dynamics compressor (anti-clipping), boosted MediaStream output, and live RMS meter.
 * Keeps audio tracks independent of the CameraController.
 */
export class MicrophoneController {
  private stream: MediaStream | null = null;
  private boostedStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private highPass: BiquadFilterNode | null = null;
  private gainNode: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private rafId: number | null = null;
  private dataArray: Float32Array<ArrayBuffer> | null = null;
  private micGain = 2.0; // Default 200% vocal input boost (range 1.0 - 3.5)
  private currentLevel = 0;

  async start(onLevel?: (level: number) => void, initialGain?: number): Promise<MediaStream> {
    this.stop();
    if (typeof initialGain === 'number' && Number.isFinite(initialGain)) {
      this.micGain = clampGain(initialGain);
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(mapMediaError(null, 'microphone'));
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: { ideal: 1 },
        },
        video: false,
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : (err as { name?: string })?.name || '';
      if (name === 'OverconstrainedError' || name === 'TypeError') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch (fallbackErr) {
          throw new Error(mapMediaError(fallbackErr, 'microphone'));
        }
      } else {
        throw new Error(mapMediaError(err, 'microphone'));
      }
    }

    this.stream = stream;
    this.setupAudioPipeline(stream, onLevel);
    return stream;
  }

  setMicGain(gain: number): void {
    this.micGain = clampGain(gain);
    if (this.gainNode && this.audioCtx) {
      try {
        this.gainNode.gain.setTargetAtTime(this.micGain, this.audioCtx.currentTime, 0.03);
      } catch {
        this.gainNode.gain.value = this.micGain;
      }
    }
  }

  getMicGain(): number {
    return this.micGain;
  }

  getCurrentLevel(): number {
    return this.currentLevel;
  }

  getAudioContext(): AudioContext | null {
    return this.audioCtx;
  }

  /** Returns the processed vocal node (after high-pass, gain boost, and limiter). */
  getProcessedNode(): AudioNode | null {
    return this.compressor || this.gainNode || this.source;
  }

  /** Returns the gain-boosted MediaStream if available, falling back to the raw mic stream. */
  getBoostedStream(): MediaStream | null {
    return this.boostedStream || this.stream;
  }

  private setupAudioPipeline(stream: MediaStream, onLevel?: (level: number) => void): void {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);

      // Gentle 80Hz high-pass filter to reduce AC hum, desk rumble, and breath pops
      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = 80;
      highPass.Q.value = 0.7;

      // Adjustable microphone boost (default 2.0x = +6dB so quiet voices are clearly heard)
      const gainNode = ctx.createGain();
      gainNode.gain.value = this.micGain;

      // Soft vocal compressor/limiter to lift soft speech and prevent clipping on loud peaks
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 24;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.14;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.65;

      source.connect(highPass);
      highPass.connect(gainNode);
      gainNode.connect(compressor);
      compressor.connect(analyser);

      let dest: MediaStreamAudioDestinationNode | null = null;
      if (typeof ctx.createMediaStreamDestination === 'function') {
        dest = ctx.createMediaStreamDestination();
        compressor.connect(dest);
        this.boostedStream = dest.stream;
      }

      const buffer = new ArrayBuffer(analyser.fftSize * Float32Array.BYTES_PER_ELEMENT);
      const data = new Float32Array(buffer);

      this.audioCtx = ctx;
      this.source = source;
      this.highPass = highPass;
      this.gainNode = gainNode;
      this.compressor = compressor;
      this.analyser = analyser;
      this.destination = dest;
      this.dataArray = data;

      const tick = () => {
        if (!this.analyser || !this.dataArray) return;
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
          void this.audioCtx.resume().catch(() => {});
        }
        this.analyser.getFloatTimeDomainData(this.dataArray);
        let sum = 0;
        for (let i = 0; i < this.dataArray.length; i += 1) {
          const sample = this.dataArray[i];
          sum += sample * sample;
        }
        const rms = Math.sqrt(sum / this.dataArray.length);
        const scaled = Math.min(1, rms * 5.2);
        this.currentLevel = scaled;
        onLevel?.(scaled);
        this.rafId = window.requestAnimationFrame(tick);
      };
      this.rafId = window.requestAnimationFrame(tick);
    } catch {
      // Do not fail raw mic capture if Web Audio pipeline cannot initialize
      this.boostedStream = null;
    }
  }

  getStream(): MediaStream | null {
    return this.stream;
  }

  isActive(): boolean {
    return Boolean(this.stream?.getAudioTracks().some((t) => t.readyState === 'live' && t.enabled));
  }

  stop(): void {
    this.currentLevel = 0;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    for (const node of [this.source, this.highPass, this.gainNode, this.compressor, this.analyser]) {
      try {
        node?.disconnect();
      } catch {
        // ignore
      }
    }
    this.source = null;
    this.highPass = null;
    this.gainNode = null;
    this.compressor = null;
    this.analyser = null;
    this.destination = null;
    this.boostedStream = null;
    this.dataArray = null;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.stream = null;
    }
  }
}

function clampGain(value: number): number {
  return Math.max(1.0, Math.min(3.5, Math.round(value * 20) / 20));
}
