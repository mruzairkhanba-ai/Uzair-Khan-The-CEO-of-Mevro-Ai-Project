import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ImagePlus,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  GEMINI_VOICE_OPTIONS,
  MEETING_AGENTS,
  SPEECH_LANGUAGE_OPTIONS,
} from '../agentRegistry';
import { processProfileImageFile } from '../profileStorage';
import type {
  AgentHistoriesMap,
  AgentProfileImageMap,
  AgentSettingsMap,
  GeminiVoiceName,
  IntegrationStatus,
  MeetingAgentId,
  TtsEngineMode,
  VoiceInputMode,
} from '../types';
import { AgentAvatar } from './AgentAvatar';

export type SettingsTabId = 'audio' | 'agents' | 'history';

interface MeetingSettingsModalProps {
  open: boolean;
  embedded?: boolean;
  initialTab?: SettingsTabId;
  focusAgentId?: MeetingAgentId | null;
  onClose: () => void;
  agentSettings: AgentSettingsMap;
  agentHistories: AgentHistoriesMap;
  profileImages: AgentProfileImageMap;
  integrationStatus: IntegrationStatus | null;
  volume: number;
  micGain: number;
  micLevel: number;
  micOn: boolean;
  language: string;
  ttsEngine: TtsEngineMode;
  voiceInputMode: VoiceInputMode;
  totalTranscriptCount: number;
  totalTaskCount: number;
  onToggleAgent: (agentId: MeetingAgentId, enabled: boolean) => void;
  onChangeAgentVoice: (agentId: MeetingAgentId, voiceName: GeminiVoiceName) => void;
  onUpdateAgentAliases: (agentId: MeetingAgentId, aliases: string[]) => void;
  onResetAgentAliases: (agentId: MeetingAgentId) => void;
  onSaveProfileImage: (agentId: MeetingAgentId, dataUrl: string) => Promise<void>;
  onRemoveProfileImage: (agentId: MeetingAgentId) => Promise<void>;
  onChangeVolume: (volume: number) => void;
  onChangeMicGain: (gain: number) => void;
  onChangeLanguage: (lang: string) => void;
  onChangeTtsEngine: (engine: TtsEngineMode) => void;
  onChangeVoiceInputMode: (mode: VoiceInputMode) => void;
  onPreviewVoice: (agentId: MeetingAgentId, voiceName: GeminiVoiceName) => void;
  onClearHistory: () => void;
}

export const MeetingSettingsModal: React.FC<MeetingSettingsModalProps> = ({
  open,
  embedded = false,
  initialTab = 'agents',
  focusAgentId,
  onClose,
  agentSettings,
  agentHistories,
  profileImages,
  integrationStatus,
  volume,
  micGain,
  micLevel,
  micOn,
  language,
  ttsEngine,
  voiceInputMode,
  totalTranscriptCount,
  totalTaskCount,
  onToggleAgent,
  onChangeAgentVoice,
  onUpdateAgentAliases,
  onResetAgentAliases,
  onSaveProfileImage,
  onRemoveProfileImage,
  onChangeVolume,
  onChangeMicGain,
  onChangeLanguage,
  onChangeTtsEngine,
  onChangeVoiceInputMode,
  onPreviewVoice,
  onClearHistory,
}) => {
  const [activeSection, setActiveSection] = useState<SettingsTabId>(initialTab);
  const [aliasDrafts, setAliasDrafts] = useState<Partial<Record<MeetingAgentId, string>>>({});
  const [stagedPhotos, setStagedPhotos] = useState<Partial<Record<MeetingAgentId, string>>>({});
  const [photoErrors, setPhotoErrors] = useState<Partial<Record<MeetingAgentId, string>>>({});
  const [photoSavedFlash, setPhotoSavedFlash] = useState<
    Partial<Record<MeetingAgentId, boolean>>
  >({});
  const [savingPhotoFor, setSavingPhotoFor] = useState<MeetingAgentId | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const fileInputRefs = useRef<Partial<Record<MeetingAgentId, HTMLInputElement | null>>>({});
  const rowRefs = useRef<Partial<Record<MeetingAgentId, HTMLDivElement | null>>>({});

  useEffect(() => {
    if (open || embedded) {
      if (focusAgentId) {
        setActiveSection('agents');
        window.setTimeout(() => {
          rowRefs.current[focusAgentId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 60);
      } else {
        setActiveSection(initialTab);
      }
    }
  }, [open, embedded, focusAgentId, initialTab]);

  if (!embedded && !open) return null;

  const commitAlias = (agentId: MeetingAgentId) => {
    const raw = (aliasDrafts[agentId] ?? '').trim().toLowerCase();
    if (!raw || raw.length < 2) return;
    const current = agentSettings[agentId]?.aliases ?? [];
    if (!current.includes(raw)) {
      onUpdateAgentAliases(agentId, [...current, raw].slice(0, 14));
    }
    setAliasDrafts((prev) => ({ ...prev, [agentId]: '' }));
  };

  const removeAlias = (agentId: MeetingAgentId, alias: string) => {
    const current = agentSettings[agentId]?.aliases ?? [];
    if (current.length <= 1) return;
    onUpdateAgentAliases(
      agentId,
      current.filter((a) => a !== alias),
    );
  };

  const handleFileChosen = async (agentId: MeetingAgentId, file: File | undefined) => {
    if (!file) return;
    setPhotoErrors((prev) => ({ ...prev, [agentId]: '' }));
    try {
      const processed = await processProfileImageFile(file);
      setStagedPhotos((prev) => ({ ...prev, [agentId]: processed }));
    } catch (err) {
      setPhotoErrors((prev) => ({
        ...prev,
        [agentId]: err instanceof Error ? err.message : 'Unable to load image.',
      }));
    } finally {
      const input = fileInputRefs.current[agentId];
      if (input) input.value = '';
    }
  };

  const handleCommitPhoto = async (agentId: MeetingAgentId) => {
    const staged = stagedPhotos[agentId];
    if (!staged) return;
    setSavingPhotoFor(agentId);
    setPhotoErrors((prev) => ({ ...prev, [agentId]: '' }));
    try {
      await onSaveProfileImage(agentId, staged);
      setStagedPhotos((prev) => {
        const next = { ...prev };
        delete next[agentId];
        return next;
      });
      setPhotoSavedFlash((prev) => ({ ...prev, [agentId]: true }));
      window.setTimeout(() => {
        setPhotoSavedFlash((prev) => ({ ...prev, [agentId]: false }));
      }, 2400);
    } catch (err) {
      setPhotoErrors((prev) => ({
        ...prev,
        [agentId]: err instanceof Error ? err.message : 'Failed to save photo.',
      }));
    } finally {
      setSavingPhotoFor(null);
    }
  };

  const handleDiscardStaged = (agentId: MeetingAgentId) => {
    setStagedPhotos((prev) => {
      const next = { ...prev };
      delete next[agentId];
      return next;
    });
    setPhotoErrors((prev) => ({ ...prev, [agentId]: '' }));
  };

  const handleDeleteSavedPhoto = async (agentId: MeetingAgentId) => {
    setSavingPhotoFor(agentId);
    try {
      await onRemoveProfileImage(agentId);
      handleDiscardStaged(agentId);
    } finally {
      setSavingPhotoFor(null);
    }
  };

  const enabledCount = MEETING_AGENTS.filter((a) => agentSettings[a.id]?.enabled).length;
  const customPhotoCount = MEETING_AGENTS.filter((a) => Boolean(profileImages[a.id])).length;

  const panelContent = (
    <div
      className={`bg-[#070E0B] border border-[#244436] rounded-xl flex flex-col overflow-hidden ${
        embedded ? 'w-full' : 'w-full max-w-4xl max-h-[88vh] shadow-[0_24px_80px_rgba(0,0,0,0.75)]'
      }`}
    >
      {/* Header */}
      <div className="px-5 sm:px-6 py-4 border-b border-[#1D352B] bg-[#050A08] flex items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-white">
            Meeting &amp; Agent Profile Settings
          </h3>
          <p className="text-xs text-[#C4D6CE] mt-1">
            <span className="font-mono tabular-nums text-[#86FFC8]">
              {enabledCount}/{MEETING_AGENTS.length}
            </span>{' '}
            agents enabled ·{' '}
            <span className="font-mono tabular-nums text-[#86FFC8]">{customPhotoCount}</span>{' '}
            custom {customPhotoCount === 1 ? 'override' : 'overrides'} saved · Output volume{' '}
            <span className="font-mono tabular-nums text-[#35E69A]">
              {Math.round(volume * 100)}%
            </span>
          </p>
        </div>
        {!embedded && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[#35E69A]/45 bg-[#0D231A] text-[#E8FFF4] hover:text-white hover:border-[#35E69A] hover:bg-[#143628] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Segmented tabs */}
      <div className="px-5 sm:px-6 pt-3 border-b border-[#1D352B] bg-[#050A08] flex items-center gap-2 overflow-x-auto">
        {(
          [
            { id: 'agents', label: 'Agent Profiles, Photos & Voices' },
            { id: 'audio', label: 'Audio, Language & Integrations' },
            { id: 'history', label: 'Conversation & Task History' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSection(tab.id)}
            className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 -mb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
              activeSection === tab.id
                ? 'border-[#35E69A] text-[#35E69A]'
                : 'border-transparent text-[#9CA8A3] hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className={`p-5 sm:p-6 space-y-6 ${embedded ? '' : 'flex-1 overflow-y-auto'}`}>
        {activeSection === 'audio' && (
          <div className="space-y-6 max-w-2xl">
            {/* Microphone Input Boost (100% - 350%) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-sm">
                <label htmlFor="meeting-mic-gain-slider" className="font-medium text-white">
                  Microphone Input Boost (Voice Sensitivity)
                </label>
                <span className="font-mono tabular-nums text-[#35E69A] text-xs font-semibold">
                  {Math.round(micGain * 100)}%
                </span>
              </div>
              <input
                id="meeting-mic-gain-slider"
                type="range"
                min={100}
                max={350}
                step={10}
                value={Math.round(micGain * 100)}
                onChange={(e) => onChangeMicGain(Number(e.target.value) / 100)}
                className="w-full accent-[#35E69A] cursor-pointer"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  {[
                    { label: '100% Normal', val: 1.0 },
                    { label: '200% Boost', val: 2.0 },
                    { label: '300% Max', val: 3.0 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => onChangeMicGain(preset.val)}
                      className={`px-2.5 h-7 rounded-md border text-xs font-semibold transition-colors ${
                        Math.abs(micGain - preset.val) < 0.08
                          ? 'bg-[#0E2B1E] border-[#35E69A] text-white'
                          : 'bg-[#091510] border-[#1F3A2E] text-[#D6F5E7] hover:border-[#35E69A]/60 hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-[#C4D6CE]">
                  <span>{micOn ? 'Live mic level:' : 'Start meeting to test mic'}</span>
                  <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((idx) => (
                      <span
                        key={idx}
                        className={`w-1.5 h-3 rounded-sm transition-colors duration-75 ${
                          micOn && idx <= Math.round(micLevel * 8)
                            ? idx >= 7
                              ? 'bg-amber-300'
                              : 'bg-[#35E69A]'
                            : 'bg-[#1D352B]'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <p className="text-xs text-[#C4D6CE]">
                Amplifies your microphone with a built-in noise filter and anti-clipping compressor
                so agents hear soft or distant voices clearly.
              </p>
            </div>

            {/* Agent Speaking Volume (0% - 200% boosted) */}
            <div className="space-y-2.5 pt-5 border-t border-[#1D352B]">
              <div className="flex items-center justify-between gap-2 text-sm">
                <label htmlFor="meeting-volume-slider" className="font-medium text-white">
                  Agent Voiceover Volume (Up to 200% Boost)
                </label>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono tabular-nums text-[#35E69A] text-xs font-semibold">
                    {Math.round(volume * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => onPreviewVoice('max', agentSettings.max.voiceName)}
                    className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md border border-[#35E69A]/60 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white transition-colors"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[#35E69A]" />
                    <span>Test Speaker</span>
                  </button>
                </div>
              </div>
              <input
                id="meeting-volume-slider"
                type="range"
                min={0}
                max={200}
                step={5}
                value={Math.round(volume * 100)}
                onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
                className="w-full accent-[#35E69A] cursor-pointer"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { label: '100%', val: 1.0 },
                  { label: '140% Default', val: 1.4 },
                  { label: '180% Loud', val: 1.8 },
                  { label: '200% Max', val: 2.0 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onChangeVolume(preset.val)}
                    className={`px-2.5 h-7 rounded-md border text-xs font-semibold transition-colors ${
                      Math.abs(volume - preset.val) < 0.04
                        ? 'bg-[#0E2B1E] border-[#35E69A] text-white'
                        : 'bg-[#091510] border-[#1F3A2E] text-[#D6F5E7] hover:border-[#35E69A]/60 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-[#C4D6CE]">
                Uses Web Audio amplification with a soft limiter so agent voiceovers sound loud and
                clear without distortion.
              </p>
            </div>

            {/* Hands-Free Voice Capture Mode */}
            <div className="space-y-3 pt-5 border-t border-[#1D352B]">
              <span className="block text-sm font-medium text-white">
                Hands-Free Voice Capture Mode
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(
                  [
                    {
                      id: 'auto',
                      title: 'Auto Dual (Recommended)',
                      desc: 'Instant browser captions backed automatically by boosted Cloud Voice whenever needed.',
                    },
                    {
                      id: 'cloud-vad',
                      title: 'Cloud Hands-Free',
                      desc: 'Auto-detects your speech pauses and sends boosted WAV audio straight to Gemini.',
                    },
                    {
                      id: 'browser-speech',
                      title: 'Browser Speech Only',
                      desc: 'Uses local browser Web Speech recognition only (plus manual Push-to-Talk).',
                    },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onChangeVoiceInputMode(mode.id)}
                    className={`text-left rounded-xl border p-3.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                      voiceInputMode === mode.id
                        ? 'bg-[#0C271C] border-[#35E69A] text-white shadow-[0_0_16px_rgba(53,230,154,0.18)]'
                        : 'bg-[#050A08] border-[#1F3A2E] text-[#C4D6CE] hover:border-[#35E69A]/60 hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-semibold text-white">{mode.title}</div>
                    <p className="text-xs text-[#C4D6CE] mt-1 leading-relaxed">{mode.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 pt-5 border-t border-[#1D352B]">
              <label
                htmlFor="meeting-speech-lang"
                className="block text-sm font-medium text-white"
              >
                Speech Recognition Language
              </label>
              <select
                id="meeting-speech-lang"
                value={language}
                onChange={(e) => onChangeLanguage(e.target.value)}
                className="w-full h-10 bg-[#050A08] border border-[#35E69A]/40 focus:border-[#35E69A] focus:outline-none rounded-lg px-3.5 text-sm text-white"
              >
                {SPEECH_LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label} ({opt.code})
                  </option>
                ))}
              </select>
              <p className="text-xs text-[#C4D6CE]">
                Applied immediately to continuous microphone recognition and Push-to-Talk
                transcription.
              </p>
            </div>

            <div className="space-y-3 pt-5 border-t border-[#1D352B]">
              <span className="block text-sm font-medium text-white">Voice Synthesis Engine</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onChangeTtsEngine('gemini-auto')}
                  className={`text-left rounded-xl border p-4 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                    ttsEngine === 'gemini-auto'
                      ? 'bg-[#0C271C] border-[#35E69A] text-white shadow-[0_0_16px_rgba(53,230,154,0.18)]'
                      : 'bg-[#050A08] border-[#1F3A2E] text-[#C4D6CE] hover:border-[#35E69A]/60 hover:text-white'
                  }`}
                >
                  <div className="text-sm font-semibold">Neural Server Voices (Recommended)</div>
                  <p className="text-xs text-[#C4D6CE] mt-1.5 leading-relaxed">
                    Individual voice personas via server-side TTS with automatic browser fallback.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTtsEngine('browser-only')}
                  className={`text-left rounded-xl border p-4 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                    ttsEngine === 'browser-only'
                      ? 'bg-[#0C271C] border-[#35E69A] text-white shadow-[0_0_16px_rgba(53,230,154,0.18)]'
                      : 'bg-[#050A08] border-[#1F3A2E] text-[#C4D6CE] hover:border-[#35E69A]/60 hover:text-white'
                  }`}
                >
                  <div className="text-sm font-semibold">Instant Browser Voices</div>
                  <p className="text-xs text-[#C4D6CE] mt-1.5 leading-relaxed">
                    Lowest latency using your operating system’s local speech synthesis voices.
                  </p>
                </button>
              </div>
            </div>

            {/* Read-only Connected Server Integrations Summary */}
            <div className="space-y-3 pt-5 border-t border-[#1D352B]">
              <div>
                <h4 className="text-sm font-semibold text-white">Connected Server Integrations</h4>
                <p className="text-xs text-[#C4D6CE] mt-0.5">
                  Read-only status managed securely in server environment configuration. Existing
                  integrations are preserved.
                </p>
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="rounded-lg border border-[#1F3A2E] bg-[#050A08] p-3.5 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-white">Live Web Search Grounding</div>
                    <p className="text-xs text-[#C4D6CE] mt-0.5 leading-relaxed">
                      Used by Researcher, Lead Gen, Content Team, and Sales Team for verified web
                      results.
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 font-medium text-xs shrink-0 ${
                      integrationStatus?.search.configured ? 'text-[#35E69A]' : 'text-[#9CA8A3]'
                    }`}
                  >
                    {integrationStatus?.search.configured && (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>{integrationStatus?.search.configured ? 'Ready' : 'Checking'}</span>
                  </span>
                </div>

                <div className="rounded-lg border border-[#1F3A2E] bg-[#050A08] p-3.5 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-white">
                      Email Marketing Integration (
                      {integrationStatus?.email.providerLabel ?? 'Checking...'})
                    </div>
                    <p className="text-xs text-[#C4D6CE] mt-0.5 leading-relaxed">
                      {integrationStatus?.email.note ??
                        'Checking existing server email provider configuration.'}
                    </p>
                    {integrationStatus?.email.configured && (
                      <p className="text-xs text-[#86FFC8] mt-1.5 font-mono">
                        Sender:{' '}
                        {integrationStatus.email.fromConfigured
                          ? `@${integrationStatus.email.fromDomain ?? 'verified'}`
                          : `default @${integrationStatus.email.fromDomain ?? 'resend.dev'}`}{' '}
                        · Admin: {integrationStatus.email.adminEmailMasked ?? 'configured'} ·
                        Shared server Secrets (hidden from browser)
                      </p>
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 font-medium text-xs shrink-0 ${
                      integrationStatus?.email.configured ? 'text-[#35E69A]' : 'text-amber-300'
                    }`}
                  >
                    {integrationStatus?.email.configured && (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>{integrationStatus?.email.configured ? 'Connected' : 'Not set'}</span>
                  </span>
                </div>

                <div className="rounded-lg border border-[#1F3A2E] bg-[#050A08] p-3.5 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-white">
                      Outbound Calling ({integrationStatus?.calling.providerLabel ?? 'Checking...'})
                    </div>
                    <p className="text-xs text-[#C4D6CE] mt-0.5 leading-relaxed">
                      {integrationStatus?.calling.note ??
                        'Checking calling provider configuration.'}
                    </p>
                  </div>
                  <span
                    className={`font-medium text-xs shrink-0 ${
                      integrationStatus?.calling.configured ? 'text-[#35E69A]' : 'text-amber-300'
                    }`}
                  >
                    {integrationStatus?.calling.configured ? 'Connected' : 'Not set'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeSection === 'agents' && (
          <div className="space-y-1">
            <p className="text-xs text-[#C4D6CE] pb-3.5 border-b border-[#1D352B] leading-relaxed">
              Each AI participant starts with its default Mevro AI portrait. You can upload a custom
              profile picture (JPG, JPEG, PNG, or WEBP, up to 5 MB), preview it, and select{' '}
              <strong className="text-white">Save Photo</strong> to keep it saved across sessions.
            </p>

            <div className="divide-y divide-[#1D352B]">
              {MEETING_AGENTS.map((agent) => {
                const cfg = agentSettings[agent.id];
                const draftVal = aliasDrafts[agent.id] ?? '';
                const savedPhoto = profileImages[agent.id];
                const stagedPhoto = stagedPhotos[agent.id];
                const activePreview = stagedPhoto || savedPhoto;
                const errMsg = photoErrors[agent.id];
                const justSaved = Boolean(photoSavedFlash[agent.id]);
                const isSavingThis = savingPhotoFor === agent.id;
                const isFocused = focusAgentId === agent.id;

                return (
                  <div
                    key={agent.id}
                    ref={(el) => {
                      rowRefs.current[agent.id] = el;
                    }}
                    className={`py-4 space-y-3 rounded-lg transition-colors ${
                      isFocused ? 'bg-[#0C251B] px-3.5 -mx-3.5' : ''
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5">
                      <div className="flex items-start gap-3.5 min-w-0">
                        <input
                          id={`enable-${agent.id}`}
                          type="checkbox"
                          checked={cfg.enabled}
                          onChange={(e) => onToggleAgent(agent.id, e.target.checked)}
                          className="mt-5 w-4 h-4 accent-[#35E69A] rounded cursor-pointer shrink-0"
                        />
                        <AgentAvatar
                          agentId={agent.id}
                          initials={agent.initials}
                          state={cfg.enabled ? 'online' : 'offline'}
                          size="md"
                          avatarUrl={activePreview}
                          agentName={agent.name}
                        />
                        <div className="min-w-0">
                          <label htmlFor={`enable-${agent.id}`} className="cursor-pointer block">
                            <div className="text-[15px] font-semibold text-white flex flex-wrap items-center gap-1.5">
                              <span>{agent.name}</span>
                              <span aria-hidden="true" className="text-[#2D4D3E]">
                                ·
                              </span>
                              <span className="text-xs font-normal text-[#C4D6CE]">
                                {agent.shortRole}
                              </span>
                            </div>
                            <p className="text-xs text-[#9CA8A3] mt-0.5">{agent.roleDescription}</p>
                          </label>

                          {/* Individual Profile Picture Controls */}
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <input
                              ref={(el) => {
                                fileInputRefs.current[agent.id] = el;
                              }}
                              type="file"
                              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                              aria-label={`Upload profile picture for ${agent.name}`}
                              onChange={(e) =>
                                void handleFileChosen(agent.id, e.target.files?.[0])
                              }
                              className="hidden"
                            />
                            <button
                              type="button"
                              disabled={isSavingThis}
                              onClick={() => fileInputRefs.current[agent.id]?.click()}
                              className="inline-flex items-center gap-1.5 px-3 h-9 text-xs font-semibold rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-[#E8FFF4] hover:border-[#35E69A] hover:bg-[#143628] hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                            >
                              {savedPhoto || stagedPhoto ? (
                                <Upload className="w-3.5 h-3.5 text-[#35E69A]" />
                              ) : (
                                <ImagePlus className="w-3.5 h-3.5 text-[#35E69A]" />
                              )}
                              <span>
                                {stagedPhoto
                                  ? 'Choose Different'
                                  : savedPhoto
                                    ? 'Change Photo'
                                    : 'Upload Custom Photo'}
                              </span>
                            </button>

                            {stagedPhoto && (
                              <>
                                <button
                                  type="button"
                                  disabled={isSavingThis}
                                  onClick={() => void handleCommitPhoto(agent.id)}
                                  className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-bold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 shadow-[0_0_14px_rgba(53,230,154,0.25)]"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>{isSavingThis ? 'Saving...' : 'Save Photo'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isSavingThis}
                                  onClick={() => handleDiscardStaged(agent.id)}
                                  className="px-2.5 h-9 text-xs text-[#C4D6CE] hover:text-white whitespace-nowrap shrink-0"
                                >
                                  Cancel
                                </button>
                                <span className="text-xs text-amber-300">
                                  Preview ready — save to apply
                                </span>
                              </>
                            )}

                            {savedPhoto && !stagedPhoto && (
                              <button
                                type="button"
                                disabled={isSavingThis}
                                onClick={() => void handleDeleteSavedPhoto(agent.id)}
                                className="inline-flex items-center gap-1 px-2.5 h-9 text-xs font-medium rounded-lg border border-red-500/35 text-red-200 hover:bg-red-600/15 transition-colors whitespace-nowrap shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Reset to Default</span>
                              </button>
                            )}

                            {justSaved && (
                              <span className="inline-flex items-center gap-1 text-xs text-[#35E69A] font-medium">
                                <Check className="w-3.5 h-3.5" />
                                Saved
                              </span>
                            )}
                          </div>

                          {errMsg && <p className="mt-1.5 text-xs text-red-300">{errMsg}</p>}
                        </div>
                      </div>

                      {/* Voice assignment */}
                      <div className="flex items-center gap-2 shrink-0 pl-7 md:pl-0 self-start md:self-center">
                        <select
                          aria-label={`Voice for ${agent.name}`}
                          value={cfg.voiceName}
                          onChange={(e) =>
                            onChangeAgentVoice(agent.id, e.target.value as GeminiVoiceName)
                          }
                          className="h-9 bg-[#050A08] border border-[#35E69A]/40 focus:border-[#35E69A] focus:outline-none rounded-lg px-2.5 text-xs text-white"
                        >
                          {GEMINI_VOICE_OPTIONS.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label} — {v.character}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => onPreviewVoice(agent.id, cfg.voiceName)}
                          aria-label={`Preview voice for ${agent.name}`}
                          className="inline-flex items-center gap-1.5 px-3 h-9 text-xs font-semibold rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-[#E8FFF4] hover:border-[#35E69A] hover:bg-[#143628] hover:text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-[#35E69A]" />
                          <span>Test</span>
                        </button>
                      </div>
                    </div>

                    {/* Editable activation aliases */}
                    <div className="pl-7 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#9CA8A3]">
                        <span>Voice activation names &amp; aliases</span>
                        <button
                          type="button"
                          onClick={() => onResetAgentAliases(agent.id)}
                          className="inline-flex items-center gap-1 text-[#C4D6CE] hover:text-[#35E69A] transition-colors whitespace-nowrap"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset defaults</span>
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {cfg.aliases.map((alias) => (
                          <span
                            key={alias}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0B1712] border border-[#1F3A2E] text-xs text-[#D6F5E7]"
                          >
                            <span>{alias}</span>
                            {cfg.aliases.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeAlias(agent.id, alias)}
                                aria-label={`Remove alias ${alias}`}
                                className="text-[#88A397] hover:text-white"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </span>
                        ))}
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="text"
                            value={draftVal}
                            onChange={(e) =>
                              setAliasDrafts((prev) => ({ ...prev, [agent.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitAlias(agent.id);
                              }
                            }}
                            placeholder="Add alias..."
                            maxLength={40}
                            className="w-32 h-8 bg-[#050A08] border border-[#2A4C3D] focus:border-[#35E69A] focus:outline-none rounded-md px-2.5 text-xs text-white placeholder:text-[#7E9289]"
                          />
                          <button
                            type="button"
                            onClick={() => commitAlias(agent.id)}
                            disabled={draftVal.trim().length < 2}
                            className="px-2.5 h-8 text-xs font-semibold rounded-md border border-[#35E69A]/50 bg-[#0D231A] text-white hover:border-[#35E69A] hover:bg-[#143628] disabled:opacity-35 whitespace-nowrap"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeSection === 'history' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1D352B]">
              <div>
                <h4 className="text-sm font-semibold text-white">Individual Agent Contexts</h4>
                <p className="text-xs text-[#C4D6CE] mt-1">
                  Separate memory buffer per participant (
                  <span className="font-mono tabular-nums text-[#86FFC8]">
                    {totalTranscriptCount}
                  </span>{' '}
                  transcript entries ·{' '}
                  <span className="font-mono tabular-nums text-[#86FFC8]">{totalTaskCount}</span>{' '}
                  task results). Saved profile pictures remain untouched when clearing history.
                </p>
              </div>

              {confirmClear ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-amber-200 font-medium">
                    Clear transcript &amp; tasks?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearHistory();
                      setConfirmClear(false);
                    }}
                    className="px-3.5 h-9 text-xs font-bold rounded-lg bg-red-600 text-white hover:bg-red-500 transition-colors whitespace-nowrap"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-3.5 h-9 text-xs font-semibold rounded-lg border border-white/25 text-[#E6F2EC] hover:text-white whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  disabled={totalTranscriptCount === 0 && totalTaskCount === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 h-10 text-xs font-semibold rounded-lg border border-red-500/55 bg-red-600/15 text-red-100 hover:bg-red-600/25 disabled:opacity-35 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Clear Meeting History</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {MEETING_AGENTS.map((agent) => {
                const turns = agentHistories[agent.id] ?? [];
                const lastTurn = turns[turns.length - 1];
                return (
                  <div
                    key={agent.id}
                    className="rounded-xl border border-[#1F3A2E] bg-[#050A08] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <AgentAvatar
                          agentId={agent.id}
                          initials={agent.initials}
                          state="online"
                          size="sm"
                          avatarUrl={profileImages[agent.id]}
                          agentName={agent.name}
                        />
                        <span className="text-sm font-semibold text-white truncate">
                          {agent.name}
                        </span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-[#86FFC8] shrink-0">
                        {turns.length} {turns.length === 1 ? 'turn' : 'turns'}
                      </span>
                    </div>
                    <p className="text-xs text-[#C4D6CE] line-clamp-2 leading-relaxed">
                      {lastTurn
                        ? `${lastTurn.role === 'user' ? 'You' : agent.name}: ${lastTurn.text}`
                        : 'No conversation history in this session yet.'}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer (modal mode only) */}
      {!embedded && (
        <div className="px-5 sm:px-6 py-3.5 border-t border-[#1D352B] bg-[#050A08] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-6 h-10 text-xs font-bold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] transition-all whitespace-nowrap shadow-[0_0_16px_rgba(53,230,154,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86FFC8]"
          >
            Done
          </button>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return panelContent;
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AI Team Meeting Settings"
    >
      {panelContent}
    </div>
  );
};
