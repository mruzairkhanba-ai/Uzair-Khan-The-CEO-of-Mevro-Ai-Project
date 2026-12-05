import { MEETING_AGENT_MAP } from './agentRegistry';
import type { GeminiVoiceName, MeetingAgentId, TtsEngineMode } from './types';

export interface SpeakOptions {
  agentId: MeetingAgentId;
  text: string;
  voiceName: GeminiVoiceName;
  /** Output volume multiplier from 0 to 2.0 (1.0 = 100%, 1.4 = 140% boosted, 2.0 = 200% max boost) */
  volume: number;
  muted: boolean;
  language: string;
  engine: TtsEngineMode;
  onStart?: () => void;
  onEnd?: (completedNormally: boolean) => void;
  onFallbackNotice?: (notice: string) => void;
  onPlaybackBlocked?: () => void;
}

/**
 * Single-speaker Audio Playback Controller with Web Audio volume boost (up to 200%),
 * soft limiter (anti-clipping), persistent AudioContext autoplay unlock, and
 * seamless fallback to HTMLAudioElement -> browser speechSynthesis.
 */
export class AudioPlaybackController {
  private token = 0;
  private audioCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private limiterNode: DynamicsCompressorNode | null = null;
  private currentBufferSource: AudioBufferSourceNode | null = null;
  private currentAudio: HTMLAudioElement | null = null;
  private currentBlobUrl: string | null = null;
  private fetchController: AbortController | null = null;
  private speechKeepAliveTimer: number | null = null;
  private volume = 1.4; // 140% clear boosted default
  private muted = false;

  /**
   * Call synchronously inside any user click/tap handler (Start Meeting, Send, Push-to-Talk,
   * Test Voice, etc.) so browsers keep audio unlocked even after long async AI fetches.
   */
  unlock(): void {
    try {
      const ctx = this.ensureAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer to satisfy strict Safari / iFrame autoplay policies
      if (ctx) {
        const silent = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      }
      // Pre-warm browser voices list for instant fallback
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.getVoices();
      }
    } catch {
      // ignore if AudioContext is unavailable
    }
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      return this.audioCtx;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const gain = ctx.createGain();
    gain.gain.value = this.muted ? 0 : this.volume;

    // Clean brickwall limiter prevents distortion when volume is boosted above 100%
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 10;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.1;

    gain.connect(limiter);
    limiter.connect(ctx.destination);

    this.audioCtx = ctx;
    this.gainNode = gain;
    this.limiterNode = limiter;
    return ctx;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(2.0, volume));
    if (this.gainNode && this.audioCtx) {
      try {
        this.gainNode.gain.setTargetAtTime(
          this.muted ? 0 : this.volume,
          this.audioCtx.currentTime,
          0.02,
        );
      } catch {
        this.gainNode.gain.value = this.muted ? 0 : this.volume;
      }
    }
    if (this.currentAudio) {
      this.currentAudio.volume = this.muted ? 0 : Math.min(1, this.volume);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.gainNode && this.audioCtx) {
      try {
        this.gainNode.gain.setTargetAtTime(
          muted ? 0 : this.volume,
          this.audioCtx.currentTime,
          0.02,
        );
      } catch {
        this.gainNode.gain.value = muted ? 0 : this.volume;
      }
    }
    if (this.currentAudio) {
      this.currentAudio.volume = muted ? 0 : Math.min(1, this.volume);
    }
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  stop(): void {
    this.token += 1;
    this.clearSpeechKeepAlive();
    if (this.fetchController) {
      this.fetchController.abort();
      this.fetchController = null;
    }
    if (this.currentBufferSource) {
      try {
        this.currentBufferSource.onended = null;
        this.currentBufferSource.stop();
        this.currentBufferSource.disconnect();
      } catch {
        // ignore
      }
      this.currentBufferSource = null;
    }
    if (this.currentAudio) {
      try {
        this.currentAudio.onended = null;
        this.currentAudio.onerror = null;
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
        this.currentAudio.src = '';
      } catch {
        // ignore
      }
      this.currentAudio = null;
    }
    if (this.currentBlobUrl) {
      URL.revokeObjectURL(this.currentBlobUrl);
      this.currentBlobUrl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  async speak(opts: SpeakOptions): Promise<boolean> {
    this.stop();
    const myToken = this.token;
    this.setVolume(opts.volume);
    this.muted = opts.muted;

    if (opts.muted || !opts.text.trim()) {
      opts.onEnd?.(true);
      return true;
    }

    if (opts.engine === 'gemini-auto') {
      try {
        const controller = new AbortController();
        this.fetchController = controller;

        const res = await fetch('/api/meeting/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            agentId: opts.agentId,
            text: opts.text.slice(0, 1500),
            voiceName: opts.voiceName,
          }),
        });

        if (myToken !== this.token) {
          return false;
        }

        const data = (await res.json().catch(() => ({}))) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
        };

        if (res.ok && data.audioBase64) {
          // 1st attempt: Boosted Web Audio API (supports up to 200% volume + anti-clipping + unlocked autoplay)
          const playedWebAudio = await this.playViaWebAudio(
            data.audioBase64,
            myToken,
            opts.onStart,
          );
          if (myToken !== this.token) return false;
          if (playedWebAudio) {
            opts.onEnd?.(true);
            return true;
          }

          // 2nd attempt: Direct HTMLAudioElement fallback
          const playedElement = await this.playViaAudioElement(
            data.audioBase64,
            data.mimeType || 'audio/wav',
            myToken,
            opts.onStart,
          );
          if (myToken !== this.token) return false;
          if (playedElement) {
            opts.onEnd?.(true);
            return true;
          }
          // Fall through to browser speechSynthesis instead of staying silent!
        }

        opts.onFallbackNotice?.('Using browser voice synthesis for this reply.');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return false;
        }
        if (myToken !== this.token) {
          return false;
        }
        opts.onFallbackNotice?.('Using browser voice synthesis for this reply.');
      } finally {
        if (myToken === this.token) {
          this.fetchController = null;
        }
      }
    }

    if (myToken !== this.token) {
      return false;
    }

    const spoke = await this.playBrowserSpeech(opts, myToken);
    if (myToken === this.token) {
      if (!spoke) {
        opts.onPlaybackBlocked?.();
      }
      opts.onEnd?.(spoke);
    }
    return spoke;
  }

  private async playViaWebAudio(
    base64: string,
    myToken: number,
    onStart?: () => void,
  ): Promise<boolean> {
    if (myToken !== this.token) return false;
    try {
      const ctx = this.ensureAudioContext();
      if (!ctx || !this.gainNode) return false;

      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume(),
          new Promise<void>((r) => window.setTimeout(r, 400)),
        ]);
      }
      if (ctx.state !== 'running' || myToken !== this.token) {
        return false;
      }

      const bytes = base64ToUint8Array(base64);
      const arrayBuffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const decoded = await ctx.decodeAudioData(arrayBuffer);
      if (myToken !== this.token) return false;

      this.gainNode.gain.setValueAtTime(this.muted ? 0 : this.volume, ctx.currentTime);

      return await new Promise<boolean>((resolve) => {
        if (myToken !== this.token || !this.gainNode) {
          resolve(false);
          return;
        }
        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.connect(this.gainNode);
        this.currentBufferSource = source;

        source.onended = () => {
          if (this.currentBufferSource === source) {
            this.currentBufferSource = null;
          }
          try {
            source.disconnect();
          } catch {
            // ignore
          }
          resolve(myToken === this.token);
        };

        onStart?.();
        source.start(0);
      });
    } catch {
      return false;
    }
  }

  private playViaAudioElement(
    base64: string,
    mimeType: string,
    myToken: number,
    onStart?: () => void,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      if (myToken !== this.token) {
        resolve(false);
        return;
      }

      try {
        const bytes = base64ToUint8Array(base64);
        const blob = new Blob([bytes], { type: mimeType });
        const url = URL.createObjectURL(blob);
        this.currentBlobUrl = url;

        const audio = new Audio(url);
        audio.volume = this.muted ? 0 : Math.min(1, this.volume);
        this.currentAudio = audio;

        const cleanup = () => {
          if (this.currentAudio === audio) {
            this.currentAudio = null;
          }
          if (this.currentBlobUrl === url) {
            URL.revokeObjectURL(url);
            this.currentBlobUrl = null;
          }
        };

        audio.onended = () => {
          cleanup();
          resolve(myToken === this.token);
        };

        audio.onerror = () => {
          cleanup();
          resolve(false);
        };

        onStart?.();
        audio.play().catch(() => {
          cleanup();
          resolve(false);
        });
      } catch {
        resolve(false);
      }
    });
  }

  private playBrowserSpeech(opts: SpeakOptions, myToken: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve(false);
        return;
      }
      if (myToken !== this.token) {
        resolve(false);
        return;
      }

      try {
        const synth = window.speechSynthesis;
        synth.cancel();
        synth.resume();

        const def = MEETING_AGENT_MAP[opts.agentId];
        const utter = new SpeechSynthesisUtterance(opts.text);
        utter.lang = opts.language || 'en-US';
        utter.volume = this.muted ? 0 : Math.min(1, Math.max(0.2, this.volume));
        utter.pitch = def.browserVoicePitch;
        utter.rate = def.browserVoiceRate;

        const voices = synth.getVoices();
        const langPrefix = (opts.language || 'en').split('-')[0].toLowerCase();
        const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
        if (matching.length > 0) {
          const agentIndex = Object.keys(MEETING_AGENT_MAP).indexOf(opts.agentId);
          utter.voice = matching[agentIndex % matching.length];
        }

        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          this.clearSpeechKeepAlive();
          resolve(ok);
        };

        utter.onstart = () => {
          if (myToken === this.token) {
            opts.onStart?.();
          }
        };
        utter.onend = () => finish(myToken === this.token);
        utter.onerror = () => finish(false);

        // Workaround for Chromium pausing long speechSynthesis utterances after ~14 seconds
        this.clearSpeechKeepAlive();
        this.speechKeepAliveTimer = window.setInterval(() => {
          if (myToken !== this.token || !synth.speaking) {
            this.clearSpeechKeepAlive();
            return;
          }
          try {
            synth.resume();
          } catch {
            // ignore
          }
        }, 8000);

        synth.speak(utter);
      } catch {
        this.clearSpeechKeepAlive();
        resolve(false);
      }
    });
  }

  private clearSpeechKeepAlive(): void {
    if (this.speechKeepAliveTimer !== null) {
      window.clearInterval(this.speechKeepAliveTimer);
      this.speechKeepAliveTimer = null;
    }
  }
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
