import React, { useEffect, useRef } from 'react';
import { Camera, CameraOff, Lock, Mic, MicOff, User } from 'lucide-react';
import type { MeetingStatus } from '../types';

interface LocalCameraTileProps {
  stream: MediaStream | null;
  cameraOn: boolean;
  micOn: boolean;
  micLevel: number;
  interimTranscript: string;
  meetingStatus: MeetingStatus;
  isListening: boolean;
  isRecordingPtt: boolean;
  isCloudVoiceActive?: boolean;
  isHearingSpeech?: boolean;
  isTranscribingVoice?: boolean;
  micGain?: number;
  cameraError: string | null;
  onToggleCamera: () => void;
  onToggleMic: () => void;
}

export const LocalCameraTile: React.FC<LocalCameraTileProps> = ({
  stream,
  cameraOn,
  micOn,
  micLevel,
  interimTranscript,
  meetingStatus,
  isListening,
  isRecordingPtt,
  isCloudVoiceActive = false,
  isHearingSpeech = false,
  isTranscribingVoice = false,
  micGain = 2.0,
  cameraError,
  onToggleCamera,
  onToggleMic,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (cameraOn && stream) {
      el.srcObject = stream;
      el.play().catch(() => {
        // Autoplay promise may fail transiently before ready; playsInline + muted handles playback
      });
    } else {
      el.srcObject = null;
    }
  }, [cameraOn, stream]);

  const isLive = meetingStatus === 'live';
  const activeBars = micOn && isLive ? Math.round(micLevel * 7) : 0;

  return (
    <div className="relative rounded-xl border border-[#244436] bg-[#050A08] overflow-hidden min-h-[260px] sm:min-h-[320px] aspect-video w-full flex flex-col justify-between">
      {/* Live mirrored webcam video (local preview only, never recorded or transmitted) */}
      {cameraOn && stream ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover -scale-x-100"
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-[#0A1E16] via-[#06110C] to-[#020504] px-6 text-center">
          <div className="w-20 h-20 rounded-full bg-[#0D251B] border-2 border-[#35E69A]/45 flex items-center justify-center mb-4 shadow-[0_0_24px_rgba(53,230,154,0.14)]">
            {cameraError ? (
              <CameraOff className="w-8 h-8 text-amber-300" />
            ) : (
              <User className="w-8 h-8 text-[#35E69A]" />
            )}
          </div>
          <p className="text-base font-semibold text-white">
            {!isLive ? 'Host Camera Preview' : 'Camera is Off'}
          </p>
          <p className="text-sm text-[#C4D6CE] mt-1.5 max-w-sm leading-relaxed">
            {cameraError
              ? cameraError
              : !isLive
                ? 'Select Start Meeting below to enable your local webcam preview and voice microphone.'
                : 'You can turn your camera back on at any time without interrupting live audio.'}
          </p>
        </div>
      )}

      {/* Measured contrast scrims so overlay controls always maintain >= 4.5:1 contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/85 via-black/45 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/90 via-black/55 to-transparent"
      />

      {/* Top row: identity, camera/mic state & privacy notice */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 text-xs">
        <div className="flex items-center gap-2 text-white font-semibold min-w-0">
          <span className="truncate">You (Host)</span>
          <span aria-hidden="true" className="text-[#35E69A]/50">
            ·
          </span>
          <span className="text-[#D6F5E7] font-normal truncate">
            {cameraOn && stream ? 'Camera On' : 'Camera Off'}
          </span>
          <span aria-hidden="true" className="text-[#35E69A]/50 hidden sm:inline">
            ·
          </span>
          <span className="text-[#D6F5E7] font-normal truncate hidden sm:inline">
            {micOn && isLive ? 'Mic Active' : isLive ? 'Mic Muted' : 'Mic Standby'}
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-[#D6F5E7] whitespace-nowrap shrink-0">
          <Lock className="w-3.5 h-3.5 text-[#35E69A] shrink-0" />
          <span>Local only · Not recorded</span>
        </span>
      </div>

      {/* Bottom row: live interim caption + audio level meter + highlighted labeled controls */}
      <div className="relative z-10 px-4 sm:px-5 py-3.5 flex flex-col gap-3">
        {(interimTranscript || isRecordingPtt || isTranscribingVoice || isHearingSpeech) && (
          <div className="rounded-lg bg-black/90 border border-[#35E69A]/70 px-3.5 py-2.5 text-sm text-white leading-snug shadow-[0_0_16px_rgba(53,230,154,0.16)]">
            <span className="text-[#35E69A] font-semibold mr-2">
              {isRecordingPtt
                ? 'Recording clip:'
                : isTranscribingVoice
                  ? 'Processing voice:'
                  : interimTranscript
                    ? 'Live caption:'
                    : 'Hearing you:'}
            </span>
            <span>
              {interimTranscript ||
                (isRecordingPtt
                  ? 'Speak clearly, then click Stop & Send...'
                  : isTranscribingVoice
                    ? 'Converting your speech to text...'
                    : 'Keep speaking — pause briefly when finished...')}
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Live 7-bar audio level readout */}
          <div className="flex items-center gap-2.5 text-xs text-[#E6F2EC] min-w-0">
            <div className="flex items-end gap-0.5 h-4" aria-hidden="true">
              {[1, 2, 3, 4, 5, 6, 7].map((idx) => (
                <span
                  key={idx}
                  className={`w-1 rounded-full transition-colors duration-75 ${
                    idx <= activeBars ? 'bg-[#35E69A]' : 'bg-white/25'
                  } ${
                    idx === 1
                      ? 'h-1.5'
                      : idx === 2
                        ? 'h-2'
                        : idx === 3
                          ? 'h-3'
                          : idx === 4
                            ? 'h-4'
                            : idx === 5
                              ? 'h-3'
                              : idx === 6
                                ? 'h-2.5'
                                : 'h-1.5'
                  }`}
                />
              ))}
            </div>
            <span className="font-medium truncate">
              {!isLive
                ? 'Ready to connect'
                : isRecordingPtt
                  ? 'Push-to-Talk active'
                  : isTranscribingVoice
                    ? 'Transcribing your voice...'
                    : !micOn
                      ? 'Microphone muted'
                      : isHearingSpeech
                        ? 'Hearing your voice...'
                        : isListening && isCloudVoiceActive
                          ? `Listening · Boost ${Math.round(micGain * 100)}%`
                          : isCloudVoiceActive
                            ? `Cloud Voice active · Boost ${Math.round(micGain * 100)}%`
                            : isListening
                              ? `Listening · Boost ${Math.round(micGain * 100)}%`
                              : 'Microphone connected'}
            </span>
          </div>

          {/* Highlighted labeled 40px camera & mic quick toggles */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleMic}
              disabled={!isLive}
              title={micOn ? 'Mute your microphone' : 'Unmute your microphone'}
              aria-label={micOn ? 'Turn microphone off' : 'Turn microphone on'}
              className={`inline-flex items-center gap-1.5 px-3.5 h-10 rounded-lg border text-xs font-semibold transition-all whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                micOn && isLive
                  ? 'bg-[#0F2C20] border-[#35E69A] text-white hover:bg-[#153B2B] shadow-[0_0_14px_rgba(53,230,154,0.22)]'
                  : isLive
                    ? 'bg-red-600/30 border-red-400/80 text-red-100 hover:bg-red-600/40'
                    : 'bg-[#0C1E17] border-[#35E69A]/40 text-[#D6F5E7]'
              }`}
            >
              {micOn ? (
                <Mic className="w-4 h-4 text-[#35E69A]" />
              ) : (
                <MicOff className="w-4 h-4" />
              )}
              <span>{micOn ? 'Mic On' : 'Mic Off'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleCamera}
              disabled={!isLive}
              title={cameraOn ? 'Turn off your local camera' : 'Turn on your local camera'}
              aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
              className={`inline-flex items-center gap-1.5 px-3.5 h-10 rounded-lg border text-xs font-semibold transition-all whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                cameraOn && isLive
                  ? 'bg-[#0F2C20] border-[#35E69A] text-white hover:bg-[#153B2B] shadow-[0_0_14px_rgba(53,230,154,0.22)]'
                  : 'bg-[#0C1E17] border-[#35E69A]/45 text-[#E8FFF4] hover:border-[#35E69A] hover:bg-[#133024]'
              }`}
            >
              {cameraOn ? (
                <Camera className="w-4 h-4 text-[#35E69A]" />
              ) : (
                <CameraOff className="w-4 h-4 text-[#86FFC8]" />
              )}
              <span>{cameraOn ? 'Camera On' : 'Camera Off'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
