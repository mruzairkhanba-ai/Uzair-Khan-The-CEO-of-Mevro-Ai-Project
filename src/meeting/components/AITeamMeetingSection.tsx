import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  CheckSquare,
  FileBarChart2,
  FolderDown,
  History,
  ImagePlus,
  ListTodo,
  Loader2,
  LogOut,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  PhoneCall,
  PhoneOff,
  Play,
  Radio,
  Settings,
  Sliders,
  Square,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  auth,
  signInWithGoogle,
  subscribeAdminFeedback,
  subscribeAdminLeads,
  type SavedFeedbackRecord,
  type SavedLeadRecord,
} from '../../lib/firebase';
import {
  MEETING_AGENTS,
  MEETING_AGENT_MAP,
  createDefaultAgentSettings,
  createEmptyAgentHistories,
} from '../agentRegistry';
import { AudioPlaybackController } from '../audioPlayback';
import { parseUploadedCsvFile, probeLocalVideoFile } from '../csvAnalytics';
import {
  approveAndPlaceCall,
  approveAndSendEmail,
  fetchIntegrationStatus,
  requestAgentReply,
  type WorkspaceContextPayload,
} from '../llmProvider';
import { CameraController, MicrophoneController } from '../mediaControllers';
import {
  loadAllAgentProfileImages,
  loadPersistedAgentSettings,
  persistAgentSettings,
  removeAgentProfileImage,
  saveAgentProfileImage,
} from '../profileStorage';
import {
  HandsFreeVoiceTranscriber,
  PushToTalkTranscriber,
  SpeechRecognitionService,
  isWebSpeechSupported,
} from '../speechService';
import type {
  AgentHistoriesMap,
  AgentProfileImageMap,
  AgentSettingsMap,
  AgentState,
  AttachedVideoAsset,
  GeminiVoiceName,
  IntegrationStatus,
  MeetingAgentId,
  MeetingStatus,
  MeetingTaskRecord,
  TaskStatus,
  TranscriptEntry,
  TtsEngineMode,
  UploadedCsvDataset,
  VoiceInputMode,
} from '../types';
import {
  DuplicateActivationGuard,
  isInterruptionCue,
  routeVoiceTranscript,
} from '../voiceRouter';
import { AgentActivityPanel } from './AgentActivityPanel';
import { AgentAvatar } from './AgentAvatar';
import { AgentCard } from './AgentCard';
import { LocalCameraTile } from './LocalCameraTile';
import { MeetingSettingsModal, type SettingsTabId } from './MeetingSettingsModal';
import { MeetingTaskResultsPanel } from './MeetingTaskResultsPanel';
import { MeetingTranscriptPanel } from './MeetingTranscriptPanel';

type MeetingNavSection =
  | 'live'
  | 'participants'
  | 'active-tasks'
  | 'completed-tasks'
  | 'results'
  | 'files'
  | 'history'
  | 'settings';

const MEVRO_LOGO_SRC = '/assets/aistudio/WhatsApp_Image_2026-11-29_at_04.57.32_6ed48ef4.jpeg';

interface BannerNotice {
  id: number;
  tone: 'info' | 'warning' | 'error';
  message: string;
}

function createInitialAgentStates(): Record<MeetingAgentId, AgentState> {
  return MEETING_AGENTS.reduce(
    (acc, agent) => {
      acc[agent.id] = 'offline';
      return acc;
    },
    {} as Record<MeetingAgentId, AgentState>,
  );
}

function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function formatClockTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const QUICK_TEST_COMMANDS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Researcher',
    prompt: 'Hey Researcher, search for the latest AI automation trends for small businesses.',
  },
  {
    label: 'Lead Gen',
    prompt: 'Hey Lead Gen, find real dental clinics in Austin Texas and prepare a lead list.',
  },
  {
    label: 'Email Report',
    prompt: 'Hey Email Expert, check my emails and give me today’s report.',
  },
  {
    label: 'Sales Agent',
    prompt: 'Hey Sales Agent, prepare a sales strategy and cold-call script for service businesses.',
  },
  {
    label: 'Handoff Test',
    prompt: 'Hey Sales Agent, now let Email Marketer answer.',
  },
];

export const AITeamMeetingSection: React.FC = () => {
  const [meetingStatus, setMeetingStatus] = useState<MeetingStatus>('idle');
  const [durationSec, setDurationSec] = useState(0);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micGain, setMicGain] = useState(2.0); // 200% default vocal boost
  const [isListening, setIsListening] = useState(false);
  const [isCloudVoiceActive, setIsCloudVoiceActive] = useState(false);
  const [isHearingSpeech, setIsHearingSpeech] = useState(false);
  const [isTranscribingVad, setIsTranscribingVad] = useState(false);
  const [isRecordingPtt, setIsRecordingPtt] = useState(false);
  const [isTranscribingPtt, setIsTranscribingPtt] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [volume, setVolume] = useState(1.4); // 140% boosted default (0 - 200%)
  const [language, setLanguage] = useState('en-US');
  const [ttsEngine, setTtsEngine] = useState<TtsEngineMode>('gemini-auto');
  const [voiceInputMode, setVoiceInputMode] = useState<VoiceInputMode>('auto');
  const [showTranscript, setShowTranscript] = useState(true);
  const [activeNav, setActiveNav] = useState<MeetingNavSection>('live');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('agents');
  const [settingsFocusAgent, setSettingsFocusAgent] = useState<MeetingAgentId | null>(null);
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [logoImgFailed, setLogoImgFailed] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<MeetingAgentId | null>(null);
  const [agentSettings, setAgentSettings] = useState<AgentSettingsMap>(() =>
    loadPersistedAgentSettings(createDefaultAgentSettings()),
  );
  const [profileImages, setProfileImages] = useState<AgentProfileImageMap>({});
  const [agentHistories, setAgentHistories] = useState<AgentHistoriesMap>(() =>
    createEmptyAgentHistories(),
  );
  const [agentStates, setAgentStates] = useState<Record<MeetingAgentId, AgentState>>(() =>
    createInitialAgentStates(),
  );
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [tasks, setTasks] = useState<MeetingTaskRecord[]>([]);
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus | null>(null);
  const [uploadedCsv, setUploadedCsv] = useState<UploadedCsvDataset | null>(null);
  const [attachedVideo, setAttachedVideo] = useState<AttachedVideoAsset | null>(null);
  const [adminSignedIn, setAdminSignedIn] = useState(false);
  const [crmLeads, setCrmLeads] = useState<SavedLeadRecord[]>([]);
  const [crmFeedback, setCrmFeedback] = useState<SavedFeedbackRecord[]>([]);
  const [activeSpeakerId, setActiveSpeakerId] = useState<MeetingAgentId | null>(null);
  const [activeProcessingId, setActiveProcessingId] = useState<MeetingAgentId | null>(null);
  const [bannerNotice, setBannerNotice] = useState<BannerNotice | null>(null);

  const webSpeechAvailable = useMemo(() => isWebSpeechSupported(), []);

  // Singleton hardware & service controllers
  const cameraCtrlRef = useRef<CameraController | null>(null);
  const micCtrlRef = useRef<MicrophoneController | null>(null);
  const speechSvcRef = useRef<SpeechRecognitionService | null>(null);
  const vadSvcRef = useRef<HandsFreeVoiceTranscriber | null>(null);
  const pttRef = useRef<PushToTalkTranscriber | null>(null);
  const audioCtrlRef = useRef<AudioPlaybackController | null>(null);
  const dupGuardRef = useRef<DuplicateActivationGuard>(new DuplicateActivationGuard());

  // Mutable refs for live async callbacks
  const meetingStatusRef = useRef<MeetingStatus>(meetingStatus);
  const micOnRef = useRef<boolean>(micOn);
  const micGainRef = useRef<number>(micGain);
  const speakerMutedRef = useRef<boolean>(speakerMuted);
  const volumeRef = useRef<number>(volume);
  const languageRef = useRef<string>(language);
  const ttsEngineRef = useRef<TtsEngineMode>(ttsEngine);
  const voiceInputModeRef = useRef<VoiceInputMode>(voiceInputMode);
  const manualTargetAgentRef = useRef<MeetingAgentId | null>(null);
  const lastWebSpeechResultMsRef = useRef<number>(0);
  const vadResumeTimerRef = useRef<number | null>(null);
  const agentSettingsRef = useRef<AgentSettingsMap>(agentSettings);
  const agentHistoriesRef = useRef<AgentHistoriesMap>(agentHistories);
  const transcriptRef = useRef<TranscriptEntry[]>(transcript);
  const tasksRef = useRef<MeetingTaskRecord[]>(tasks);
  const crmLeadsRef = useRef<SavedLeadRecord[]>(crmLeads);
  const crmFeedbackRef = useRef<SavedFeedbackRecord[]>(crmFeedback);
  const uploadedCsvRef = useRef<UploadedCsvDataset | null>(uploadedCsv);
  const attachedVideoRef = useRef<AttachedVideoAsset | null>(attachedVideo);
  const activeSpeakerIdRef = useRef<MeetingAgentId | null>(activeSpeakerId);
  const activeProcessingIdRef = useRef<MeetingAgentId | null>(activeProcessingId);
  const activeTaskIdRef = useRef<string | null>(null);
  const lastUserPromptRef = useRef<string>('');
  const llmAbortRef = useRef<AbortController | null>(null);
  const turnTokenRef = useRef<number>(0);
  const interruptResetTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const mountedRef = useRef<boolean>(true);

  if (!cameraCtrlRef.current) cameraCtrlRef.current = new CameraController();
  if (!micCtrlRef.current) micCtrlRef.current = new MicrophoneController();
  if (!speechSvcRef.current) speechSvcRef.current = new SpeechRecognitionService();
  if (!vadSvcRef.current) vadSvcRef.current = new HandsFreeVoiceTranscriber();
  if (!pttRef.current) pttRef.current = new PushToTalkTranscriber();
  if (!audioCtrlRef.current) audioCtrlRef.current = new AudioPlaybackController();

  // Load persisted per-agent profile pictures & live integration statuses on mount
  useEffect(() => {
    void loadAllAgentProfileImages().then((imgs) => {
      if (mountedRef.current) setProfileImages(imgs);
    });
    void fetchIntegrationStatus().then((status) => {
      if (mountedRef.current && status) setIntegrationStatus(status);
    });
  }, []);

  // Persist voice / alias / enabled agent settings across sessions
  useEffect(() => {
    agentSettingsRef.current = agentSettings;
    persistAgentSettings(agentSettings);
  }, [agentSettings]);

  // Read-only subscription to existing Firestore leads & feedback when verified admin is signed in
  useEffect(() => {
    let unsubLeads: (() => void) | null = null;
    let unsubFeedback: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      unsubLeads?.();
      unsubFeedback?.();
      unsubLeads = null;
      unsubFeedback = null;

      const isAdmin = Boolean(
        user && user.emailVerified && user.email === 'fireworks6198@gmail.com',
      );
      setAdminSignedIn(isAdmin);

      if (!isAdmin) {
        setCrmLeads([]);
        setCrmFeedback([]);
        return;
      }

      unsubLeads = subscribeAdminLeads(
        (rows) => {
          if (mountedRef.current) setCrmLeads(rows);
        },
        () => {
          if (mountedRef.current) setCrmLeads([]);
        },
      );
      unsubFeedback = subscribeAdminFeedback(
        (rows) => {
          if (mountedRef.current) setCrmFeedback(rows);
        },
        () => {
          if (mountedRef.current) setCrmFeedback([]);
        },
      );
    });

    return () => {
      unsubAuth();
      unsubLeads?.();
      unsubFeedback?.();
    };
  }, []);

  useEffect(() => {
    meetingStatusRef.current = meetingStatus;
  }, [meetingStatus]);
  useEffect(() => {
    micOnRef.current = micOn;
  }, [micOn]);
  useEffect(() => {
    micGainRef.current = micGain;
    micCtrlRef.current?.setMicGain(micGain);
  }, [micGain]);
  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
    audioCtrlRef.current?.setMuted(speakerMuted);
  }, [speakerMuted]);
  useEffect(() => {
    volumeRef.current = volume;
    audioCtrlRef.current?.setVolume(volume);
  }, [volume]);
  useEffect(() => {
    languageRef.current = language;
    speechSvcRef.current?.setLanguage(language);
    vadSvcRef.current?.setLanguage(language);
  }, [language]);
  useEffect(() => {
    ttsEngineRef.current = ttsEngine;
  }, [ttsEngine]);
  useEffect(() => {
    voiceInputModeRef.current = voiceInputMode;
  }, [voiceInputMode]);
  // Pause hands-free VAD while an AI agent is actively speaking to prevent echo feedback loops
  useEffect(() => {
    if (vadResumeTimerRef.current !== null) {
      window.clearTimeout(vadResumeTimerRef.current);
      vadResumeTimerRef.current = null;
    }
    if (activeSpeakerId || isRecordingPtt) {
      vadSvcRef.current?.setPaused(true);
      setIsHearingSpeech(false);
    } else {
      vadResumeTimerRef.current = window.setTimeout(() => {
        if (!activeSpeakerIdRef.current && micOnRef.current) {
          vadSvcRef.current?.setPaused(false);
        }
      }, 420);
    }
  }, [activeSpeakerId, isRecordingPtt]);
  useEffect(() => {
    agentHistoriesRef.current = agentHistories;
  }, [agentHistories]);
  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);
  useEffect(() => {
    crmLeadsRef.current = crmLeads;
  }, [crmLeads]);
  useEffect(() => {
    crmFeedbackRef.current = crmFeedback;
  }, [crmFeedback]);
  useEffect(() => {
    uploadedCsvRef.current = uploadedCsv;
  }, [uploadedCsv]);
  useEffect(() => {
    attachedVideoRef.current = attachedVideo;
  }, [attachedVideo]);
  useEffect(() => {
    activeSpeakerIdRef.current = activeSpeakerId;
  }, [activeSpeakerId]);
  useEffect(() => {
    activeProcessingIdRef.current = activeProcessingId;
  }, [activeProcessingId]);

  const showNotice = useCallback(
    (tone: 'info' | 'warning' | 'error', message: string, durationMs = 6500) => {
      if (!mountedRef.current) return;
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      setBannerNotice({ id: Date.now(), tone, message });
      if (durationMs > 0) {
        noticeTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) {
            setBannerNotice(null);
          }
        }, durationMs);
      }
    },
    [],
  );

  const appendSystemEntry = useCallback(
    (text: string, tone: 'info' | 'warning' | 'error' = 'info') => {
      if (!mountedRef.current) return;
      setTranscript((prev) => [
        ...prev,
        {
          id: makeId('sys'),
          kind: 'system',
          speakerName: 'Meeting Room',
          text,
          timestamp: formatClockTime(),
          tone,
        },
      ]);
    },
    [],
  );

  const getIdleStateForMeeting = useCallback((isEnabled: boolean): AgentState => {
    if (!isEnabled) return 'offline';
    if (meetingStatusRef.current !== 'live') return 'offline';
    return micOnRef.current ? 'listening' : 'online';
  }, []);

  const syncAllIdleAgentStates = useCallback(
    (
      nextStatus: MeetingStatus,
      nextMicOn: boolean,
      settings: AgentSettingsMap,
      busyAgentId?: MeetingAgentId | null,
      busyState?: AgentState,
    ) => {
      setAgentStates(() => {
        const out = {} as Record<MeetingAgentId, AgentState>;
        for (const a of MEETING_AGENTS) {
          if (!settings[a.id]?.enabled) {
            out[a.id] = 'offline';
          } else if (busyAgentId && a.id === busyAgentId && busyState) {
            out[a.id] = busyState;
          } else if (nextStatus === 'live') {
            out[a.id] = nextMicOn ? 'listening' : 'online';
          } else {
            out[a.id] = 'offline';
          }
        }
        return out;
      });
    },
    [],
  );

  // Meeting duration clock
  useEffect(() => {
    if (meetingStatus !== 'live') return;
    const timer = window.setInterval(() => {
      setDurationSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [meetingStatus]);

  // Escape key exits fullscreen mode (only when settings dialog is closed)
  useEffect(() => {
    if (!isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !settingsOpen) {
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded, settingsOpen]);

  // Interrupt / stop any active speaking or processing agent immediately
  const interruptActiveAgent = useCallback(
    (reason?: string, logToTranscript = true) => {
      const prevSpeaking = activeSpeakerIdRef.current;
      const prevProcessing = activeProcessingIdRef.current;
      const affectedId = prevSpeaking || prevProcessing;
      const pendingTaskId = prevProcessing ? activeTaskIdRef.current : null;

      turnTokenRef.current += 1;
      if (llmAbortRef.current) {
        llmAbortRef.current.abort();
        llmAbortRef.current = null;
      }
      audioCtrlRef.current?.stop();

      setActiveSpeakerId(null);
      setActiveProcessingId(null);
      activeSpeakerIdRef.current = null;
      activeProcessingIdRef.current = null;
      activeTaskIdRef.current = null;

      // Never leave an aborted task stuck in "In Progress" or fake "Completed"
      if (pendingTaskId) {
        const nowStr = formatClockTime();
        setTasks((prev) =>
          prev.map((t) =>
            t.id === pendingTaskId && (t.status === 'Queued' || t.status === 'In Progress')
              ? {
                  ...t,
                  status: 'Partially Completed',
                  updatedAt: nowStr,
                  limitationNote: 'Execution was interrupted by the host before finishing.',
                  executionSteps: [
                    ...t.executionSteps,
                    { time: nowStr, detail: 'Interrupted by host before completion' },
                  ],
                }
              : t,
          ),
        );
      }

      if (!affectedId) return;

      if (prevSpeaking) {
        setTranscript((prev) => {
          const next = [...prev];
          for (let i = next.length - 1; i >= 0; i -= 1) {
            if (next[i].kind === 'agent' && next[i].agentId === prevSpeaking) {
              next[i] = { ...next[i], interrupted: true };
              break;
            }
          }
          return next;
        });
      }

      const affectedName = MEETING_AGENT_MAP[affectedId].name;
      setAgentStates((prev) => ({
        ...prev,
        [affectedId]: agentSettingsRef.current[affectedId]?.enabled ? 'interrupted' : 'offline',
      }));

      if (interruptResetTimerRef.current !== null) {
        window.clearTimeout(interruptResetTimerRef.current);
      }
      interruptResetTimerRef.current = window.setTimeout(() => {
        if (!mountedRef.current) return;
        setAgentStates((prev) => {
          if (prev[affectedId] !== 'interrupted') return prev;
          return {
            ...prev,
            [affectedId]: getIdleStateForMeeting(
              Boolean(agentSettingsRef.current[affectedId]?.enabled),
            ),
          };
        });
      }, 2400);

      if (logToTranscript) {
        appendSystemEntry(reason || `Interrupted ${affectedName}.`, 'info');
      }
    },
    [appendSystemEntry, getIdleStateForMeeting],
  );

  // Build verified workspace context snapshot passed to the single active agent
  const buildWorkspaceContext = useCallback((agentId: MeetingAgentId): WorkspaceContextPayload => {
    const ctx: WorkspaceContextPayload = {};
    if (agentId === 'max' && tasksRef.current.length > 0) {
      ctx.recentTasks = tasksRef.current.slice(0, 12).map((t) => ({
        agentName: t.agentName,
        title: t.title,
        status: t.status,
        summary: t.summary.slice(0, 220),
      }));
    }
    if (
      (agentId === 'email-expert' || agentId === 'sales-team' || agentId === 'analytics') &&
      crmLeadsRef.current.length > 0
    ) {
      ctx.crmLeads = crmLeadsRef.current.slice(0, 35).map((l) => ({
        businessName: l.businessName || '',
        fullName: l.fullName || '',
        businessEmail: l.businessEmail || '',
        businessType: l.businessType || '',
        leadQualification: l.leadQualification || 'warm',
        reviewStatus: l.reviewStatus || 'new',
        emailNotificationStatus: l.emailNotificationStatus || 'pending_config',
        quotedTotalUsd: Number(l.quotedTotalUsd) || 0,
        operationalProblem: (l.operationalProblem || '').slice(0, 200),
        sourceMode: l.sourceMode || 'form',
      }));
    }
    if (
      (agentId === 'customer-support' || agentId === 'analytics') &&
      crmFeedbackRef.current.length > 0
    ) {
      ctx.crmFeedback = crmFeedbackRef.current.slice(0, 25).map((f) => ({
        businessType: f.businessType || '',
        preferredPlatform: f.preferredPlatform || '',
        requestedFeature: (f.requestedFeature || '').slice(0, 240),
        missingCapability: (f.missingCapability || '').slice(0, 200),
      }));
    }
    if (agentId === 'analytics' && uploadedCsvRef.current) {
      ctx.csvDatasetSummary = uploadedCsvRef.current.summaryText;
    }
    if (agentId === 'video-editor' && attachedVideoRef.current) {
      ctx.attachedVideoSummary = attachedVideoRef.current.summaryText;
    }
    return ctx;
  }, []);

  // Core centralized single-agent utterance router & real task executor
  const handleUtterance = useCallback(
    async (
      rawText: string,
      source: 'voice' | 'text',
      directOverride?: MeetingAgentId | null,
    ) => {
      if (source === 'voice' && (!micOnRef.current || meetingStatusRef.current !== 'live')) {
        return;
      }

      const trimmed = rawText.trim();
      if (!trimmed) return;

      if (source === 'voice' && dupGuardRef.current.shouldIgnore(trimmed)) {
        return;
      }

      if (source === 'text') {
        audioCtrlRef.current?.unlock();
      }

      const currentSettings = agentSettingsRef.current;
      const effectiveDirectTarget =
        directOverride !== undefined
          ? directOverride
          : source === 'voice'
            ? manualTargetAgentRef.current
            : null;
      const route = routeVoiceTranscript(trimmed, currentSettings, {
        directTargetAgentId: effectiveDirectTarget,
      });

      if (route.action === 'empty') {
        return;
      }

      if (route.action === 'interrupt') {
        if (activeSpeakerIdRef.current || activeProcessingIdRef.current) {
          interruptActiveAgent('Playback stopped on your command.');
          showNotice('info', 'Stopped active agent playback.', 3000);
        } else {
          showNotice('info', 'All agents are already silent.', 2600);
        }
        return;
      }

      if (route.action === 'disabled') {
        const disabledAgent = MEETING_AGENT_MAP[route.agentId];
        const msg = `${disabledAgent.name} is currently disabled. Re-enable them in Meeting Settings to invite them back.`;
        showNotice('warning', msg);
        appendSystemEntry(msg, 'warning');
        return;
      }

      if (route.action === 'unknown_agent') {
        const msg = `No participant named "${route.requestedName}" is in this meeting. Say "Hey Max" for general coordination or check aliases in Settings.`;
        showNotice('warning', msg);
        appendSystemEntry(msg, 'warning');
        return;
      }

      if (route.action === 'unaddressed') {
        const preview = `${trimmed.slice(0, 84)}${trimmed.length > 84 ? '…' : ''}`;
        showNotice(
          'info',
          `Heard: "${preview}" — Say "Hey [Agent Name]" (like "Hey Max" or "Hey Researcher") or select an agent from the bottom dropdown so they reply.`,
          6500,
        );
        appendSystemEntry(
          `Heard: "${preview}" (not addressed to a specific agent). Say "Hey Max" or pick a participant below.`,
          'info',
        );
        return;
      }

      // Strictly activate ONLY the single addressed agent
      const targetId = route.agentId;
      const targetAgent = MEETING_AGENT_MAP[targetId];
      const targetCfg = currentSettings[targetId];

      // Immediately stop any previous agent's audio or in-flight task
      if (activeSpeakerIdRef.current || activeProcessingIdRef.current) {
        const switching = (activeSpeakerIdRef.current || activeProcessingIdRef.current) !== targetId;
        interruptActiveAgent(
          switching ? `Switched turn to ${targetAgent.name}.` : undefined,
          switching,
        );
      }

      const myToken = turnTokenRef.current + 1;
      turnTokenRef.current = myToken;

      const userTimestamp = formatClockTime();
      const taskId = makeId('task');
      activeTaskIdRef.current = taskId;

      setTranscript((prev) => [
        ...prev,
        {
          id: makeId('usr'),
          kind: 'user',
          speakerName: 'You',
          agentId: targetId,
          text: route.rawText,
          timestamp: userTimestamp,
          matchedAlias: route.matchedAlias,
          isHandoff: route.isHandoff,
          taskId,
        },
      ]);

      // Create task in real "Queued" state, then transition to "In Progress"
      const initialTask: MeetingTaskRecord = {
        id: taskId,
        agentId: targetId,
        agentName: targetAgent.name,
        agentRole: targetAgent.shortRole,
        prompt: route.cleanedPrompt,
        title:
          route.cleanedPrompt.length > 68
            ? `${route.cleanedPrompt.slice(0, 65)}…`
            : route.cleanedPrompt,
        status: 'Queued',
        createdAt: userTimestamp,
        updatedAt: userTimestamp,
        summary: `Queued for ${targetAgent.name} (${targetAgent.shortRole})...`,
        reportMarkdown: '',
        findings: [],
        executionSteps: [
          {
            time: userTimestamp,
            detail: `Queued via ${source === 'voice' ? 'voice activation' : 'text command'} (matched "${route.matchedAlias}")`,
          },
        ],
        sources: [],
        searchQueries: [],
      };
      setTasks((prev) => [initialTask, ...prev].slice(0, 40));

      // Build prompt with seamless handoff continuity if switching agents
      let effectivePrompt = route.cleanedPrompt;
      if (route.isHandoff && lastUserPromptRef.current) {
        const fromLabel = route.fromAgentId
          ? MEETING_AGENT_MAP[route.fromAgentId].name
          : 'another teammate';
        effectivePrompt = `The host handed the floor to you from ${fromLabel}. Previous topic/request from the host: "${lastUserPromptRef.current}". Current instruction: ${route.cleanedPrompt}`;
      } else {
        lastUserPromptRef.current = route.cleanedPrompt;
      }

      // Highlight ONLY the addressed agent as processing; all others remain strictly calm/silent
      setSelectedAgentId(targetId);
      setActiveProcessingId(targetId);
      activeProcessingIdRef.current = targetId;
      syncAllIdleAgentStates(
        meetingStatusRef.current,
        micOnRef.current,
        currentSettings,
        targetId,
        'processing',
      );

      // Transition task record to "In Progress"
      const inProgressTime = formatClockTime();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: 'In Progress',
                updatedAt: inProgressTime,
                summary: `${targetAgent.name} is executing this task...`,
                executionSteps: [
                  ...t.executionSteps,
                  { time: inProgressTime, detail: `In Progress — executing server task for ${targetAgent.name}` },
                ],
              }
            : t,
        ),
      );

      const sharedContext = transcriptRef.current
        .filter((item) => item.kind !== 'system')
        .slice(-6)
        .map((item) => ({
          speaker: item.speakerName,
          text: item.text.slice(0, 420),
        }));

      const perAgentHistory = agentHistoriesRef.current[targetId] ?? [];
      const workspaceContext = buildWorkspaceContext(targetId);
      const controller = new AbortController();
      llmAbortRef.current = controller;

      try {
        const payload = await requestAgentReply({
          agentId: targetId,
          message: effectivePrompt,
          agentHistory: perAgentHistory,
          sharedContext,
          workspaceContext,
          isHandoff: route.isHandoff,
          signal: controller.signal,
        });

        if (!mountedRef.current || myToken !== turnTokenRef.current) {
          return;
        }

        llmAbortRef.current = null;
        activeTaskIdRef.current = null;
        const replyTime = formatClockTime();
        const taskOut = payload.task;
        const finalStatus: TaskStatus = taskOut?.status ?? 'Completed';

        // Populate verified task execution result
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  title: taskOut?.title || t.title,
                  status: finalStatus,
                  updatedAt: replyTime,
                  summary: taskOut?.summary || payload.reply,
                  reportMarkdown: taskOut?.reportMarkdown || payload.reply,
                  findings: taskOut?.findings ?? [],
                  executionSteps: [
                    t.executionSteps[0],
                    ...(taskOut?.executionSteps ?? [
                      { time: replyTime, detail: `Task finished with status: ${finalStatus}` },
                    ]),
                  ],
                  sources: taskOut?.sources ?? [],
                  searchQueries: taskOut?.searchQueries ?? [],
                  table: taskOut?.table,
                  chart: taskOut?.chart,
                  pendingApprovals: taskOut?.pendingApprovals,
                  delegations: taskOut?.delegations,
                  limitationNote: taskOut?.limitationNote,
                  usedLiveSearch: taskOut?.usedLiveSearch,
                  usedEmailIntegration: taskOut?.usedEmailIntegration,
                }
              : t,
          ),
        );

        // Store conversation turn inside ONLY this agent's isolated memory buffer
        setAgentHistories((prev) => ({
          ...prev,
          [targetId]: [
            ...(prev[targetId] ?? []),
            { role: 'user' as const, text: route.cleanedPrompt, timestamp: userTimestamp },
            { role: 'model' as const, text: payload.reply, timestamp: replyTime },
          ].slice(-28),
        }));

        setTranscript((prev) => [
          ...prev,
          {
            id: makeId('agt'),
            kind: 'agent',
            speakerName: targetAgent.name,
            agentId: targetId,
            roleLabel: targetAgent.shortRole,
            text: payload.reply,
            timestamp: replyTime,
            taskId,
            taskStatus: finalStatus,
          },
        ]);

        setActiveProcessingId(null);
        activeProcessingIdRef.current = null;

        if (speakerMutedRef.current) {
          syncAllIdleAgentStates(
            meetingStatusRef.current,
            micOnRef.current,
            agentSettingsRef.current,
          );
          return;
        }

        // Transition target agent to speaking (single speaker enforced by AudioPlaybackController)
        setActiveSpeakerId(targetId);
        activeSpeakerIdRef.current = targetId;
        syncAllIdleAgentStates(
          meetingStatusRef.current,
          micOnRef.current,
          agentSettingsRef.current,
          targetId,
          'speaking',
        );

        await audioCtrlRef.current?.speak({
          agentId: targetId,
          text: payload.spokenText,
          voiceName: targetCfg.voiceName,
          volume: volumeRef.current,
          muted: speakerMutedRef.current,
          language: languageRef.current,
          engine: ttsEngineRef.current,
          onFallbackNotice: (notice) => {
            if (mountedRef.current && myToken === turnTokenRef.current) {
              showNotice('info', notice, 3500);
            }
          },
          onPlaybackBlocked: () => {
            if (mountedRef.current && myToken === turnTokenRef.current) {
              showNotice(
                'warning',
                'Browser blocked automatic audio playback. Click Speaker or Audio Settings -> Test Speaker to enable sound.',
                7000,
              );
            }
          },
          onEnd: () => {
            if (!mountedRef.current || myToken !== turnTokenRef.current) return;
            setActiveSpeakerId(null);
            activeSpeakerIdRef.current = null;
            syncAllIdleAgentStates(
              meetingStatusRef.current,
              micOnRef.current,
              agentSettingsRef.current,
            );
          },
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (!mountedRef.current || myToken !== turnTokenRef.current) {
          return;
        }
        llmAbortRef.current = null;
        activeTaskIdRef.current = null;
        setActiveProcessingId(null);
        activeProcessingIdRef.current = null;
        syncAllIdleAgentStates(
          meetingStatusRef.current,
          micOnRef.current,
          agentSettingsRef.current,
        );
        const failTime = formatClockTime();
        const message =
          err instanceof Error
            ? err.message
            : `${targetAgent.name} could not complete this task right now.`;
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: 'Failed',
                  updatedAt: failTime,
                  summary: 'Task execution failed.',
                  errorMessage: message,
                  executionSteps: [
                    ...t.executionSteps,
                    { time: failTime, detail: `Failed: ${message}` },
                  ],
                }
              : t,
          ),
        );
        showNotice('error', message);
        appendSystemEntry(`${targetAgent.name}: ${message}`, 'error');
      }
    },
    [
      appendSystemEntry,
      buildWorkspaceContext,
      interruptActiveAgent,
      showNotice,
      syncAllIdleAgentStates,
    ],
  );

  // Explicit Approval Handlers (Email Draft Dispatch & Outbound Calling)
  const handleApproveEmail = useCallback(
    async (
      taskId: string,
      approvalId: string,
      draft: { to: string; subject: string; bodyText: string; useAdminEmail?: boolean },
    ) => {
      const outcome = await approveAndSendEmail(draft);
      const nowStr = formatClockTime();
      const recipientLabel = draft.useAdminEmail
        ? outcome.sentToMasked
          ? `Admin Email (${outcome.sentToMasked})`
          : 'Configured Admin Email'
        : draft.to;

      setTasks((prev) =>
        prev.map((task) => {
          if (task.id !== taskId) return task;
          const updatedApprovals = (task.pendingApprovals ?? []).map((apr) => {
            if (apr.id !== approvalId) return apr;
            if (outcome.ok) {
              return {
                ...apr,
                to: recipientLabel,
                subject: draft.subject,
                bodyText: draft.bodyText,
                status: 'approved' as const,
                resultNote: `Confirmed sent to ${recipientLabel} via ${outcome.provider} (Message ID: ${outcome.messageId}).`,
              };
            }
            return {
              ...apr,
              to: draft.to,
              subject: draft.subject,
              bodyText: draft.bodyText,
              status: 'failed' as const,
              resultNote: outcome.error || 'Email could not be sent.',
            };
          });

          const allDone = updatedApprovals.every((a) => a.status === 'approved');
          const nextStatus: TaskStatus = outcome.ok
            ? allDone
              ? 'Completed'
              : 'Awaiting Approval'
            : 'Failed';

          return {
            ...task,
            status: nextStatus,
            updatedAt: nowStr,
            pendingApprovals: updatedApprovals,
            executionSteps: [
              ...task.executionSteps,
              {
                time: nowStr,
                detail: outcome.ok
                  ? `Host approved & dispatched email to ${recipientLabel} via ${outcome.provider} (${outcome.messageId})`
                  : `Email send failed: ${outcome.error || 'Provider rejected request'}`,
              },
            ],
          };
        }),
      );

      if (outcome.ok) {
        showNotice('info', `Approved email sent to ${recipientLabel} via ${outcome.provider}.`, 5000);
        appendSystemEntry(
          `Email Expert sent approved email to ${recipientLabel} (${outcome.messageId}).`,
          'info',
        );
      } else {
        showNotice('error', outcome.error || 'Email was not sent.');
      }
    },
    [appendSystemEntry, showNotice],
  );

  const handleApproveCall = useCallback(
    async (
      taskId: string,
      approvalId: string,
      call: { toNumber: string; prospectName: string; scriptText: string },
    ) => {
      const outcome = await approveAndPlaceCall(call);
      const nowStr = formatClockTime();

      setTasks((prev) =>
        prev.map((task) => {
          if (task.id !== taskId) return task;
          const updatedApprovals = (task.pendingApprovals ?? []).map((apr) => {
            if (apr.id !== approvalId) return apr;
            if (outcome.ok && outcome.callSid) {
              return {
                ...apr,
                ...call,
                status: 'approved' as const,
                resultNote: `Call initiated via Twilio (SID: ${outcome.callSid}, provider status: ${outcome.callStatus || 'queued'}).`,
              };
            }
            return {
              ...apr,
              ...call,
              status: 'failed' as const,
              resultNote: outcome.error || 'Call was NOT placed.',
            };
          });

          const nextStatus: TaskStatus = outcome.ok && outcome.callSid
            ? 'Completed'
            : 'Partially Completed';

          return {
            ...task,
            status: nextStatus,
            updatedAt: nowStr,
            pendingApprovals: updatedApprovals,
            executionSteps: [
              ...task.executionSteps,
              {
                time: nowStr,
                detail:
                  outcome.ok && outcome.callSid
                    ? `Host approved & initiated Twilio call to ${call.toNumber} (SID: ${outcome.callSid})`
                    : `Call not placed: ${outcome.error || 'Calling provider unavailable'}`,
              },
            ],
          };
        }),
      );

      if (outcome.ok && outcome.callSid) {
        showNotice('info', `Call initiated via Twilio (SID: ${outcome.callSid}).`, 6000);
        appendSystemEntry(
          `Initiated authorized call to ${call.prospectName || call.toNumber} via Twilio (${outcome.callSid}).`,
          'info',
        );
      } else {
        showNotice('warning', outcome.error || 'Call was not placed.');
      }
    },
    [appendSystemEntry, showNotice],
  );

  const handleRejectApproval = useCallback((taskId: string, approvalId: string) => {
    const nowStr = formatClockTime();
    setTasks((prev) =>
      prev.map((task) => {
        if (task.id !== taskId) return task;
        const updatedApprovals = (task.pendingApprovals ?? []).map((apr) =>
          apr.id === approvalId
            ? {
                ...apr,
                status: 'rejected' as const,
                resultNote: 'Dismissed by host. No external email or call was executed.',
              }
            : apr,
        );
        const stillPending = updatedApprovals.some((a) => a.status === 'pending');
        return {
          ...task,
          status: stillPending ? 'Awaiting Approval' : 'Partially Completed',
          updatedAt: nowStr,
          pendingApprovals: updatedApprovals,
          executionSteps: [
            ...task.executionSteps,
            { time: nowStr, detail: 'Approval dismissed by host — no external action taken' },
          ],
        };
      }),
    );
  }, []);

  // CSV Dataset & Local Video Attachment Handlers
  const handleUploadCsv = useCallback(
    async (file: File) => {
      try {
        const parsed = await parseUploadedCsvFile(file);
        setUploadedCsv(parsed);
        showNotice(
          'info',
          `Attached CSV "${parsed.fileName}" (${parsed.rowCount} rows). Ask "Hey Analytics, analyze our uploaded dataset."`,
          6000,
        );
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : 'Could not read CSV file.');
      }
    },
    [showNotice],
  );

  const handleAttachVideo = useCallback(
    async (file: File) => {
      try {
        const probed = await probeLocalVideoFile(file);
        setAttachedVideo(probed);
        showNotice(
          'info',
          `Inspected local video "${probed.fileName}" (${probed.width}×${probed.height}, ${probed.durationSec}s). Ask "Hey Video Editor, prepare an edit plan for my video."`,
          6500,
        );
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : 'Could not inspect video file.');
      }
    },
    [showNotice],
  );

  const handleAdminSignIn = useCallback(async () => {
    try {
      await signInWithGoogle();
    } catch {
      showNotice('warning', 'Google sign-in was cancelled or blocked by the browser.');
    }
  }, [showNotice]);

  // Start boosted Cloud Hands-Free Voice Activity Transcriber (works inside iframes & all browsers)
  const startCloudVadListener = useCallback(() => {
    const rawStream = micCtrlRef.current?.getStream();
    if (!rawStream || !micOnRef.current || meetingStatusRef.current !== 'live') {
      return false;
    }
    const ok = vadSvcRef.current!.start({
      audioCtx: micCtrlRef.current?.getAudioContext() ?? null,
      processedNode: micCtrlRef.current?.getProcessedNode() ?? null,
      fallbackStream: rawStream,
      language: languageRef.current,
      callbacks: {
        onSpeechDetected: () => {
          if (!mountedRef.current || !micOnRef.current) return;
          setIsHearingSpeech(true);
        },
        onTranscribing: (active) => {
          if (!mountedRef.current) return;
          setIsHearingSpeech(false);
          setIsTranscribingVad(active);
        },
        onTranscript: (finalText) => {
          if (!mountedRef.current || !micOnRef.current) return;
          setIsHearingSpeech(false);
          setInterimTranscript('');
          void handleUtterance(finalText, 'voice');
        },
        onError: (msg) => {
          if (!mountedRef.current) return;
          setIsHearingSpeech(false);
          showNotice('warning', msg, 5500);
        },
        shouldSkipUpload: () => {
          // In 'auto' mode, if browser Web Speech already delivered words within the last 3.5s, avoid duplicate call
          if (voiceInputModeRef.current === 'cloud-vad') return false;
          return Date.now() - lastWebSpeechResultMsRef.current < 3500;
        },
      },
    });
    setIsCloudVoiceActive(ok);
    if (ok && activeSpeakerIdRef.current) {
      vadSvcRef.current?.setPaused(true);
    }
    return ok;
  }, [handleUtterance, showNotice]);

  // Start centralized voice listener (Browser Speech + automatic boosted Cloud VAD fallback)
  const startSpeechListener = useCallback(() => {
    const mode = voiceInputModeRef.current;
    speechSvcRef.current?.stop();
    vadSvcRef.current?.stop();
    setIsCloudVoiceActive(false);
    setIsHearingSpeech(false);
    setIsTranscribingVad(false);

    if (!micOnRef.current || meetingStatusRef.current !== 'live') return;

    if (mode === 'cloud-vad') {
      startCloudVadListener();
      return;
    }

    // In 'auto' mode, run Cloud Hands-Free VAD seamlessly alongside Web Speech so iframes & quiet mics never miss speech
    if (mode === 'auto') {
      startCloudVadListener();
    }

    if (!webSpeechAvailable) {
      if (mode === 'browser-speech') {
        showNotice(
          'warning',
          'Browser speech recognition is unavailable here. Switch to Auto Dual / Cloud Hands-Free in Audio Settings or use Push-to-Talk.',
          7000,
        );
      }
      return;
    }

    speechSvcRef.current?.start(languageRef.current, {
      onInterim: (text) => {
        if (!mountedRef.current || !micOnRef.current) return;
        lastWebSpeechResultMsRef.current = Date.now();
        setInterimTranscript(text);
        // Immediate barge-in when host says "stop" or switches to another agent during playback
        if (
          text &&
          (activeSpeakerIdRef.current || activeProcessingIdRef.current) &&
          isInterruptionCue(text, agentSettingsRef.current, activeSpeakerIdRef.current)
        ) {
          interruptActiveAgent(undefined, false);
        }
      },
      onFinal: (finalText) => {
        if (!mountedRef.current || !micOnRef.current) return;
        lastWebSpeechResultMsRef.current = Date.now();
        setInterimTranscript('');
        setIsHearingSpeech(false);
        void handleUtterance(finalText, 'voice');
      },
      onListeningChange: (listening) => {
        if (mountedRef.current) {
          setIsListening(listening);
        }
      },
      onError: (msg, fatal) => {
        if (!mountedRef.current) return;
        if (fatal && voiceInputModeRef.current === 'auto' && !vadSvcRef.current?.isRunning()) {
          startCloudVadListener();
        }
        if (voiceInputModeRef.current === 'browser-speech') {
          showNotice(fatal ? 'warning' : 'info', msg, fatal ? 8000 : 4500);
        } else if (fatal) {
          showNotice(
            'info',
            'Switched to boosted Cloud Hands-Free Voice automatically — speak naturally and pause when done.',
            5500,
          );
        }
      },
    });
  }, [
    handleUtterance,
    interruptActiveAgent,
    showNotice,
    startCloudVadListener,
    webSpeechAvailable,
  ]);

  // Re-initialize active voice capture smoothly if user switches mode mid-meeting
  const handleChangeVoiceInputMode = useCallback(
    (nextMode: VoiceInputMode) => {
      setVoiceInputMode(nextMode);
      voiceInputModeRef.current = nextMode;
      if (meetingStatusRef.current === 'live' && micOnRef.current && !isRecordingPtt) {
        startSpeechListener();
      }
    },
    [isRecordingPtt, startSpeechListener],
  );

  // Start Meeting: requests webcam & mic ONLY when the user clicks Start Meeting
  const handleStartMeeting = useCallback(async () => {
    if (meetingStatusRef.current === 'connecting' || meetingStatusRef.current === 'live') {
      return;
    }

    // Unlock Web Audio playback synchronously inside user click so delayed agent voiceovers always play
    audioCtrlRef.current?.unlock();

    setMeetingStatus('connecting');
    meetingStatusRef.current = 'connecting';
    setDurationSec(0);
    setCameraError(null);
    setBannerNotice(null);
    dupGuardRef.current.reset();
    lastWebSpeechResultMsRef.current = 0;

    const [micResult, camResult] = await Promise.allSettled([
      micCtrlRef.current!.start(
        (lvl) => {
          if (mountedRef.current) setMicLevel(lvl);
        },
        micGainRef.current,
      ),
      cameraCtrlRef.current!.start(),
    ]);

    if (!mountedRef.current) {
      micCtrlRef.current?.stop();
      cameraCtrlRef.current?.stop();
      return;
    }

    const nextMicOn = micResult.status === 'fulfilled';
    const nextCamOn = camResult.status === 'fulfilled';

    setMicOn(nextMicOn);
    micOnRef.current = nextMicOn;
    setCameraOn(nextCamOn);
    setCameraStream(nextCamOn ? camResult.value : null);

    const camErrMsg =
      camResult.status === 'rejected'
        ? camResult.reason instanceof Error
          ? camResult.reason.message
          : 'Camera unavailable.'
        : null;
    const micErrMsg =
      micResult.status === 'rejected'
        ? micResult.reason instanceof Error
          ? micResult.reason.message
          : 'Microphone unavailable.'
        : null;

    setCameraError(camErrMsg);
    setMeetingStatus('live');
    meetingStatusRef.current = 'live';
    syncAllIdleAgentStates('live', nextMicOn, agentSettingsRef.current);

    if (nextMicOn) {
      startSpeechListener();
    }

    if (micErrMsg && camErrMsg) {
      showNotice(
        'warning',
        'Camera and microphone permissions were unavailable. Meeting started in text mode—type "Hey [Agent]" in the transcript panel.',
        9000,
      );
      appendSystemEntry('Meeting started without camera or microphone (text routing active).', 'warning');
    } else if (micErrMsg) {
      showNotice('warning', `${micErrMsg} You can still address agents using the transcript box.`, 8000);
      appendSystemEntry('Meeting started with camera on and microphone unavailable.', 'warning');
    } else if (camErrMsg) {
      showNotice(
        'info',
        `Camera preview unavailable. Audio-only meeting active with ${Math.round(micGainRef.current * 100)}% mic boost.`,
        6000,
      );
      appendSystemEntry('Meeting started in audio-only mode (10 AI participants ready).', 'info');
    } else {
      appendSystemEntry(
        `Meeting started with ${Math.round(micGainRef.current * 100)}% mic boost & ${Math.round(volumeRef.current * 100)}% voiceover volume. Say "Hey [Agent Name]" (or "Hey Max") to speak with any teammate.`,
        'info',
      );
    }
  }, [appendSystemEntry, showNotice, startSpeechListener, syncAllIdleAgentStates]);

  // End Meeting: stops playback, aborts requests, releases camera & mic tracks completely
  const handleEndMeeting = useCallback(() => {
    const pendingTaskId = activeProcessingIdRef.current ? activeTaskIdRef.current : null;
    turnTokenRef.current += 1;
    if (llmAbortRef.current) {
      llmAbortRef.current.abort();
      llmAbortRef.current = null;
    }
    if (interruptResetTimerRef.current !== null) {
      window.clearTimeout(interruptResetTimerRef.current);
      interruptResetTimerRef.current = null;
    }

    if (pendingTaskId) {
      const nowStr = formatClockTime();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === pendingTaskId && (t.status === 'Queued' || t.status === 'In Progress')
            ? {
                ...t,
                status: 'Partially Completed',
                updatedAt: nowStr,
                limitationNote: 'Meeting ended before this task completed.',
              }
            : t,
        ),
      );
    }

    if (vadResumeTimerRef.current !== null) {
      window.clearTimeout(vadResumeTimerRef.current);
      vadResumeTimerRef.current = null;
    }

    audioCtrlRef.current?.stop();
    speechSvcRef.current?.stop();
    vadSvcRef.current?.stop();
    pttRef.current?.cancel();
    micCtrlRef.current?.stop();
    cameraCtrlRef.current?.stop();

    setCameraStream(null);
    setCameraOn(false);
    setMicOn(false);
    micOnRef.current = false;
    setMicLevel(0);
    setIsListening(false);
    setIsCloudVoiceActive(false);
    setIsHearingSpeech(false);
    setIsTranscribingVad(false);
    setIsRecordingPtt(false);
    setIsTranscribingPtt(false);
    setInterimTranscript('');
    setActiveSpeakerId(null);
    setActiveProcessingId(null);
    activeSpeakerIdRef.current = null;
    activeProcessingIdRef.current = null;
    activeTaskIdRef.current = null;
    setMeetingStatus('ended');
    meetingStatusRef.current = 'ended';
    setAgentStates(createInitialAgentStates());

    appendSystemEntry('Meeting ended. Camera and microphone tracks released.', 'info');
    showNotice('info', 'Meeting ended and local camera/microphone released.', 4000);
  }, [appendSystemEntry, showNotice]);

  // Release everything on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (interruptResetTimerRef.current !== null) {
        window.clearTimeout(interruptResetTimerRef.current);
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (vadResumeTimerRef.current !== null) {
        window.clearTimeout(vadResumeTimerRef.current);
      }
      llmAbortRef.current?.abort();
      audioCtrlRef.current?.stop();
      speechSvcRef.current?.stop();
      vadSvcRef.current?.stop();
      pttRef.current?.cancel();
      micCtrlRef.current?.stop();
      cameraCtrlRef.current?.stop();
    };
  }, []);

  // Independent Camera toggle
  const handleToggleCamera = useCallback(async () => {
    if (meetingStatusRef.current !== 'live') return;
    if (cameraOn) {
      cameraCtrlRef.current?.stop();
      setCameraStream(null);
      setCameraOn(false);
      setCameraError(null);
      return;
    }
    try {
      setCameraError(null);
      const stream = await cameraCtrlRef.current!.start();
      if (!mountedRef.current || meetingStatusRef.current !== 'live') {
        cameraCtrlRef.current?.stop();
        return;
      }
      setCameraStream(stream);
      setCameraOn(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start camera.';
      setCameraError(msg);
      showNotice('warning', msg);
    }
  }, [cameraOn, showNotice]);

  // Independent Microphone toggle
  const handleToggleMic = useCallback(async () => {
    if (meetingStatusRef.current !== 'live') return;
    audioCtrlRef.current?.unlock();
    if (micOn) {
      speechSvcRef.current?.stop();
      vadSvcRef.current?.stop();
      pttRef.current?.cancel();
      micCtrlRef.current?.stop();
      setIsRecordingPtt(false);
      setIsListening(false);
      setIsCloudVoiceActive(false);
      setIsHearingSpeech(false);
      setIsTranscribingVad(false);
      setInterimTranscript('');
      setMicLevel(0);
      setMicOn(false);
      micOnRef.current = false;
      syncAllIdleAgentStates(
        'live',
        false,
        agentSettingsRef.current,
        activeSpeakerIdRef.current || activeProcessingIdRef.current,
        activeSpeakerIdRef.current
          ? 'speaking'
          : activeProcessingIdRef.current
            ? 'processing'
            : undefined,
      );
      return;
    }

    try {
      await micCtrlRef.current!.start(
        (lvl) => {
          if (mountedRef.current) setMicLevel(lvl);
        },
        micGainRef.current,
      );
      if (!mountedRef.current || meetingStatusRef.current !== 'live') {
        micCtrlRef.current?.stop();
        return;
      }
      setMicOn(true);
      micOnRef.current = true;
      syncAllIdleAgentStates(
        'live',
        true,
        agentSettingsRef.current,
        activeSpeakerIdRef.current || activeProcessingIdRef.current,
        activeSpeakerIdRef.current
          ? 'speaking'
          : activeProcessingIdRef.current
            ? 'processing'
            : undefined,
      );
      startSpeechListener();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to enable microphone.';
      showNotice('warning', msg);
    }
  }, [micOn, showNotice, startSpeechListener, syncAllIdleAgentStates]);

  // Push-to-Talk recorder backed by server-side Gemini transcription (boosted normalized WAV)
  const handleTogglePushToTalk = useCallback(async () => {
    audioCtrlRef.current?.unlock();
    if (meetingStatusRef.current !== 'live') {
      showNotice('info', 'Start the meeting first to use Push-to-Talk.', 3500);
      return;
    }
    if (isTranscribingPtt) return;

    if (isRecordingPtt) {
      setIsRecordingPtt(false);
      setIsTranscribingPtt(true);
      try {
        const text = await pttRef.current!.stopAndTranscribe(languageRef.current);
        if (!mountedRef.current) return;
        if (text) {
          await handleUtterance(text, 'voice', manualTargetAgentRef.current ?? selectedAgentId);
        } else {
          showNotice(
            'info',
            'No clear speech detected in that clip. Try raising Microphone Input Boost in Audio Settings.',
            4500,
          );
        }
      } catch (err) {
        if (mountedRef.current) {
          showNotice(
            'error',
            err instanceof Error ? err.message : 'Could not transcribe audio clip.',
          );
        }
      } finally {
        if (mountedRef.current) {
          setIsTranscribingPtt(false);
          if (micOnRef.current && meetingStatusRef.current === 'live') {
            startSpeechListener();
          }
        }
      }
      return;
    }

    if (activeSpeakerIdRef.current || activeProcessingIdRef.current) {
      interruptActiveAgent(undefined, false);
    }

    let stream = micCtrlRef.current?.getBoostedStream() ?? micCtrlRef.current?.getStream() ?? null;
    if (!stream || !micOnRef.current) {
      try {
        await micCtrlRef.current!.start(
          (lvl) => {
            if (mountedRef.current) setMicLevel(lvl);
          },
          micGainRef.current,
        );
        stream = micCtrlRef.current?.getBoostedStream() ?? micCtrlRef.current?.getStream() ?? null;
        setMicOn(true);
        micOnRef.current = true;
      } catch (err) {
        showNotice(
          'warning',
          err instanceof Error ? err.message : 'Microphone access is needed for Push-to-Talk.',
        );
        return;
      }
    }

    if (!stream) return;

    speechSvcRef.current?.stop();
    vadSvcRef.current?.setPaused(true);
    setIsHearingSpeech(false);
    try {
      pttRef.current!.start(
        stream,
        micCtrlRef.current?.getAudioContext() ?? null,
        micCtrlRef.current?.getProcessedNode() ?? null,
      );
      setIsRecordingPtt(true);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Push-to-Talk recording could not start.',
      );
      if (micOnRef.current) {
        startSpeechListener();
      }
    }
  }, [
    handleUtterance,
    interruptActiveAgent,
    isRecordingPtt,
    isTranscribingPtt,
    selectedAgentId,
    showNotice,
    startSpeechListener,
  ]);

  // Individual profile picture persistence handlers
  const handleSaveProfileImage = useCallback(async (agentId: MeetingAgentId, dataUrl: string) => {
    await saveAgentProfileImage(agentId, dataUrl);
    if (mountedRef.current) {
      setProfileImages((prev) => ({ ...prev, [agentId]: dataUrl }));
    }
  }, []);

  const handleRemoveProfileImage = useCallback(async (agentId: MeetingAgentId) => {
    await removeAgentProfileImage(agentId);
    if (mountedRef.current) {
      setProfileImages((prev) => {
        const next = { ...prev };
        delete next[agentId];
        return next;
      });
    }
  }, []);

  // Settings handlers
  const handleToggleAgentEnabled = useCallback(
    (agentId: MeetingAgentId, enabled: boolean) => {
      if (
        !enabled &&
        (activeSpeakerIdRef.current === agentId || activeProcessingIdRef.current === agentId)
      ) {
        interruptActiveAgent(`${MEETING_AGENT_MAP[agentId].name} was disabled.`);
      }
      setAgentSettings((prev) => {
        const next: AgentSettingsMap = {
          ...prev,
          [agentId]: { ...prev[agentId], enabled },
        };
        agentSettingsRef.current = next;
        setAgentStates((states) => ({
          ...states,
          [agentId]: enabled
            ? meetingStatusRef.current === 'live'
              ? micOnRef.current
                ? 'listening'
                : 'online'
              : 'offline'
            : 'offline',
        }));
        return next;
      });
    },
    [interruptActiveAgent],
  );

  const handleChangeAgentVoice = useCallback(
    (agentId: MeetingAgentId, voiceName: GeminiVoiceName) => {
      setAgentSettings((prev) => ({
        ...prev,
        [agentId]: { ...prev[agentId], voiceName },
      }));
    },
    [],
  );

  const handleUpdateAgentAliases = useCallback(
    (agentId: MeetingAgentId, aliases: string[]) => {
      setAgentSettings((prev) => ({
        ...prev,
        [agentId]: { ...prev[agentId], aliases },
      }));
    },
    [],
  );

  const handleResetAgentAliases = useCallback((agentId: MeetingAgentId) => {
    const def = MEETING_AGENT_MAP[agentId];
    setAgentSettings((prev) => ({
      ...prev,
      [agentId]: { ...prev[agentId], aliases: [...def.defaultAliases] },
    }));
  }, []);

  const handlePreviewVoice = useCallback(
    (agentId: MeetingAgentId, voiceName: GeminiVoiceName) => {
      audioCtrlRef.current?.unlock();
      const def = MEETING_AGENT_MAP[agentId];
      if (activeSpeakerIdRef.current || activeProcessingIdRef.current) {
        interruptActiveAgent(undefined, false);
      }
      const previewToken = turnTokenRef.current + 1;
      turnTokenRef.current = previewToken;
      setActiveSpeakerId(agentId);
      activeSpeakerIdRef.current = agentId;
      setAgentStates((prev) => ({ ...prev, [agentId]: 'speaking' }));

      void audioCtrlRef.current?.speak({
        agentId,
        text: `Hi, I am ${def.name}, your ${def.shortRole.toLowerCase()} specialist. Say ${def.primaryActivation} whenever you need me.`,
        voiceName,
        volume: volumeRef.current,
        muted: false,
        language: languageRef.current,
        engine: ttsEngineRef.current,
        onEnd: () => {
          if (!mountedRef.current || previewToken !== turnTokenRef.current) return;
          setActiveSpeakerId(null);
          activeSpeakerIdRef.current = null;
          setAgentStates((prev) => ({
            ...prev,
            [agentId]: getIdleStateForMeeting(
              Boolean(agentSettingsRef.current[agentId]?.enabled),
            ),
          }));
        },
      });
    },
    [getIdleStateForMeeting, interruptActiveAgent],
  );

  const handleClearHistory = useCallback(() => {
    setTranscript([]);
    setTasks([]);
    setAgentHistories(createEmptyAgentHistories());
    lastUserPromptRef.current = '';
    showNotice('info', 'Meeting transcript, task results, and agent histories cleared.', 3500);
  }, [showNotice]);

  const openAgentProfileSettings = useCallback(
    (agentId?: MeetingAgentId | null, tab: SettingsTabId = 'agents') => {
      setSettingsInitialTab(agentId ? 'agents' : tab);
      setSettingsFocusAgent(agentId ?? null);
      setSettingsOpen(true);
    },
    [],
  );

  const handleJumpToTaskResult = useCallback((taskId: string) => {
    setFocusedTaskId(taskId);
    setActiveNav('results');
  }, []);

  const handleExitMeetingRoom = useCallback(() => {
    if (meetingStatusRef.current === 'live') {
      handleEndMeeting();
    }
    if (isExpanded) {
      setIsExpanded(false);
      return;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [handleEndMeeting, isExpanded]);

  // Latest task status per agent for card indicators
  const latestTaskStatusByAgent = useMemo(() => {
    const map: Partial<Record<MeetingAgentId, TaskStatus>> = {};
    for (const t of tasks) {
      if (!(t.agentId in map)) {
        map[t.agentId] = t.status;
      }
    }
    return map;
  }, [tasks]);

  const enabledCount = useMemo(
    () => MEETING_AGENTS.filter((a) => agentSettings[a.id]?.enabled).length,
    [agentSettings],
  );

  const navCounts = useMemo(() => {
    const active = tasks.filter(
      (t) =>
        t.status === 'In Progress' || t.status === 'Queued' || t.status === 'Awaiting Approval',
    ).length;
    const completed = tasks.filter(
      (t) => t.status === 'Completed' || t.status === 'Partially Completed',
    ).length;
    const files = tasks.reduce(
      (sum, t) => sum + (t.table && t.table.rows.length > 0 ? 2 : 0) + (t.reportMarkdown ? 2 : 0),
      0,
    );
    const messages = transcript.filter((e) => e.kind !== 'system').length;
    return { active, completed, files, messages };
  }, [tasks, transcript]);

  const navItems: Array<{
    id: MeetingNavSection;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }> = [
    { id: 'live', label: 'Live Meeting', icon: <Video className="w-4 h-4 shrink-0" /> },
    {
      id: 'participants',
      label: 'AI Participants',
      icon: <Users className="w-4 h-4 shrink-0" />,
      count: enabledCount,
    },
    {
      id: 'active-tasks',
      label: 'Active Tasks',
      icon: <ListTodo className="w-4 h-4 shrink-0" />,
      count: navCounts.active,
    },
    {
      id: 'completed-tasks',
      label: 'Completed Tasks',
      icon: <CheckSquare className="w-4 h-4 shrink-0" />,
      count: navCounts.completed,
    },
    {
      id: 'results',
      label: 'Results & Reports',
      icon: <FileBarChart2 className="w-4 h-4 shrink-0" />,
      count: tasks.length,
    },
    {
      id: 'files',
      label: 'Generated Files',
      icon: <FolderDown className="w-4 h-4 shrink-0" />,
      count: navCounts.files,
    },
    {
      id: 'history',
      label: 'Meeting History',
      icon: <History className="w-4 h-4 shrink-0" />,
      count: navCounts.messages,
    },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4 shrink-0" /> },
  ];

  const spotlightAgentId: MeetingAgentId =
    activeSpeakerId || activeProcessingId || selectedAgentId || 'max';
  const spotlightAgent = MEETING_AGENT_MAP[spotlightAgentId];
  const spotlightCfg = agentSettings[spotlightAgentId];
  const spotlightState: AgentState = spotlightCfg.enabled ? agentStates[spotlightAgentId] : 'offline';

  const statusLabel =
    meetingStatus === 'live'
      ? 'Live'
      : meetingStatus === 'connecting'
        ? 'Connecting'
        : meetingStatus === 'ended'
          ? 'Ended'
          : 'Ready';

  const connectionLabel =
    meetingStatus === 'connecting'
      ? 'Requesting camera & mic'
      : activeSpeakerId
        ? `${MEETING_AGENT_MAP[activeSpeakerId].name} speaking`
        : activeProcessingId
          ? `${MEETING_AGENT_MAP[activeProcessingId].name} running task`
          : isTranscribingPtt || isTranscribingVad
            ? 'Transcribing your voice'
            : isRecordingPtt
              ? 'Recording clip'
              : meetingStatus !== 'live'
                ? 'Standby'
                : !micOn
                  ? 'Microphone muted'
                  : isHearingSpeech
                    ? 'Hearing your voice'
                    : isListening || isCloudVoiceActive
                      ? `Listening · Mic ${Math.round(micGain * 100)}%`
                      : 'Connected';

  const isBusy = Boolean(activeSpeakerId || activeProcessingId);
  const isLive = meetingStatus === 'live';

  return (
    <section
      id="meeting"
      aria-label="AI Team Meeting Room"
      className={
        isExpanded
          ? 'fixed inset-0 z-50 bg-[#000000] overflow-y-auto flex flex-col'
          : 'relative border-t border-[#1D352B] bg-[#000000] py-16 sm:py-20'
      }
    >
      <div
        className={
          isExpanded
            ? 'w-full max-w-[1680px] mx-auto px-4 sm:px-6 py-4 flex-1 flex flex-col gap-4'
            : 'max-w-[1440px] mx-auto px-4 sm:px-6 space-y-6'
        }
      >
        {/* Intro copy (outside fullscreen presentation mode) */}
        {!isExpanded && (
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold text-[#35E69A] tracking-wide">
                Enterprise Multi-Agent Workspace
              </p>
              <h2 className="mt-1.5 text-2xl sm:text-3xl font-display font-bold tracking-tight text-white [text-wrap:balance]">
                AI Team Meeting
              </h2>
              <p className="mt-2 text-sm sm:text-[15px] text-[#C4D6CE] leading-relaxed">
                Meet live with ten specialized AI teammates. Address any participant by name—only
                the specialist you call executes the task and responds while the rest of your team
                listens.
              </p>
            </div>
            <div className="text-xs text-[#9CA8A3] flex flex-wrap items-center gap-x-2.5 gap-y-1 shrink-0">
              <span>{MEETING_AGENTS.length} AI specialists</span>
              <span aria-hidden="true" className="text-[#2A4C3D]">
                ·
              </span>
              <span>Live web search &amp; reports</span>
              <span aria-hidden="true" className="text-[#2A4C3D]">
                ·
              </span>
              <span>Local-only camera preview</span>
            </div>
          </div>
        )}

        {/* Executive Dark Enterprise Conference Shell */}
        <div className="rounded-2xl border border-[#1F3A2E] bg-[#050908] overflow-hidden flex flex-col flex-1 shadow-[0_24px_80px_rgba(0,0,0,0.75),0_0_60px_rgba(53,230,154,0.06)]">
          {/* A. Polished Meeting Header */}
          <header className="px-4 sm:px-6 py-3.5 border-b border-[#1D352B] bg-[#060B09] flex flex-wrap items-center justify-between gap-4">
            {/* Brand + Title + Real Live Status */}
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg border border-[#2A4C3D] bg-[#08120E] overflow-hidden flex items-center justify-center shrink-0">
                {!logoImgFailed ? (
                  <img
                    src={MEVRO_LOGO_SRC}
                    alt="Mevro AI"
                    referrerPolicy="no-referrer"
                    onError={() => setLogoImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xs font-display font-bold text-[#35E69A]">M</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                <h3 className="text-sm sm:text-base font-display font-semibold text-white whitespace-nowrap shrink-0">
                  AI Team Meeting
                </h3>
                <span aria-hidden="true" className="text-[#2A4C3D]">
                  ·
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                    isLive
                      ? 'text-[#35E69A]'
                      : meetingStatus === 'connecting'
                        ? 'text-amber-300'
                        : 'text-[#C4D6CE]'
                  }`}
                >
                  {isLive && (
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full bg-[#35E69A] animate-pulse shrink-0"
                    />
                  )}
                  <span>{statusLabel}</span>
                </span>
                <span aria-hidden="true" className="text-[#2A4C3D] hidden md:inline">
                  ·
                </span>
                <span className="text-xs text-[#9CA8A3] truncate hidden md:inline max-w-[260px]">
                  {connectionLabel}
                </span>
              </div>
            </div>

            {/* Duration Clock & Utility Actions */}
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <div className="hidden sm:flex items-center gap-2 pr-2 text-xs text-[#C4D6CE] font-mono tabular-nums">
                <span>{formatDuration(durationSec)}</span>
                <span aria-hidden="true" className="text-[#2A4C3D]">
                  ·
                </span>
                <span>
                  {isLive ? `${enabledCount} online` : `${enabledCount} ready`}
                </span>
              </div>

              <button
                type="button"
                onClick={() => openAgentProfileSettings(null, 'audio')}
                title="Open audio, language, and integration settings"
                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_12px_rgba(53,230,154,0.12)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
              >
                <Sliders className="w-3.5 h-3.5 text-[#35E69A]" />
                <span className="hidden sm:inline">Audio Settings</span>
              </button>

              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                title={isExpanded ? 'Exit fullscreen presentation' : 'Expand to fullscreen view'}
                aria-label={isExpanded ? 'Exit fullscreen presentation' : 'Expand to fullscreen view'}
                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_12px_rgba(53,230,154,0.12)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
              >
                {isExpanded ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5 text-[#35E69A]" />
                    <span className="hidden sm:inline">Exit Full</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5 text-[#35E69A]" />
                    <span className="hidden sm:inline">Present</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleExitMeetingRoom}
                title={isLive ? 'End and leave meeting' : 'Exit meeting room'}
                className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                  isLive
                    ? 'border-red-400/75 bg-red-600/25 text-red-100 hover:bg-red-600/35 hover:text-white shadow-[0_0_12px_rgba(220,38,38,0.2)]'
                    : 'border-[#35E69A]/50 bg-[#0D231A] text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_12px_rgba(53,230,154,0.12)]'
                }`}
              >
                <LogOut className={`w-3.5 h-3.5 ${isLive ? 'text-red-200' : 'text-[#35E69A]'}`} />
                <span>{isLive ? 'Leave' : 'Exit'}</span>
              </button>
            </div>
          </header>

          {/* Inline Notification Strip */}
          {bannerNotice && (
            <div
              role="status"
              className={`px-4 sm:px-6 py-2.5 border-b text-xs flex items-center justify-between gap-3 ${
                bannerNotice.tone === 'error'
                  ? 'bg-red-500/15 border-red-500/45 text-red-200'
                  : bannerNotice.tone === 'warning'
                    ? 'bg-amber-500/12 border-amber-400/40 text-amber-100'
                    : 'bg-[#0B2219] border-[#35E69A]/45 text-[#E8FFF4]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {bannerNotice.tone === 'info' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#35E69A] shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate sm:whitespace-normal">{bannerNotice.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setBannerNotice(null)}
                aria-label="Dismiss notification"
                className="p-1 rounded text-current/80 hover:text-current shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Mobile / Tablet Horizontal Scrollable Section Navigation */}
          <nav
            aria-label="Meeting sections"
            className="lg:hidden px-3 py-2.5 border-b border-[#1D352B] bg-[#060B09] flex items-center gap-1.5 overflow-x-auto"
          >
            {navItems.map((item) => {
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id !== 'results') setFocusedTaskId(null);
                    setActiveNav(item.id);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                    active
                      ? 'bg-[#0E2B1E] text-white border border-[#35E69A] shadow-[0_0_14px_rgba(53,230,154,0.2)]'
                      : 'text-[#D6F5E7] bg-[#091510] border border-[#1F3A2E] hover:text-white hover:bg-[#0D231A] hover:border-[#35E69A]/50'
                  }`}
                >
                  <span className={active ? 'text-[#35E69A]' : 'text-[#88A397]'}>{item.icon}</span>
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && item.count > 0 && (
                    <span
                      className={`font-mono tabular-nums text-xs ${
                        active ? 'text-[#86FFC8]' : 'text-[#9CA8A3]'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* B. Main Enterprise Split: 248px Desktop Sidebar + Workspace Viewport */}
          <div className="flex flex-1 min-h-0">
            {/* Desktop Sidebar Rail */}
            <aside
              aria-label="Meeting workspace navigation"
              className="hidden lg:flex lg:w-[248px] lg:shrink-0 flex-col justify-between border-r border-[#1D352B] bg-[#060B09] p-3.5"
            >
              <nav className="space-y-1.5">
                {navItems.map((item) => {
                  const active = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id !== 'results') setFocusedTaskId(null);
                        setActiveNav(item.id);
                      }}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full flex items-center justify-between gap-2 px-3 h-10 rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                        active
                          ? 'bg-[#0E2B1E] text-white border border-[#35E69A] shadow-[0_0_14px_rgba(53,230,154,0.18)]'
                          : 'text-[#D6F5E7] hover:text-white hover:bg-[#0B1B14] border border-[#193026]/80 hover:border-[#35E69A]/45'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <span className={active ? 'text-[#35E69A]' : 'text-[#88A397]'}>
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && (
                        <span
                          className={`text-xs font-mono tabular-nums shrink-0 ${
                            active
                              ? 'text-[#86FFC8]'
                              : item.count > 0
                                ? 'text-[#C4D6CE]'
                                : 'text-[#7E9289]'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Quiet Session Summary Footer */}
              <div className="pt-4 mt-4 border-t border-[#1D352B] px-2 space-y-2 text-xs text-[#C4D6CE]">
                <div className="flex items-center justify-between">
                  <span className="text-[#88A397]">Session</span>
                  <span className="font-mono tabular-nums text-white">
                    {formatDuration(durationSec)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#88A397]">Active team</span>
                  <span className="font-mono tabular-nums text-[#E6F2EC]">
                    {enabledCount}/{MEETING_AGENTS.length}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#88A397]">Speech engine</span>
                  <span className="text-[#E6F2EC] truncate max-w-[120px]">
                    {webSpeechAvailable ? 'Mic + PTT' : 'PTT ready'}
                  </span>
                </div>
              </div>
            </aside>

            {/* Primary Viewport Content */}
            <div className="flex-1 min-w-0 p-4 sm:p-6 space-y-6 bg-[#050908]">
              {/* VIEW 1: LIVE MEETING */}
              {activeNav === 'live' && (
                <>
                  <div
                    className={`grid gap-5 items-start ${
                      showTranscript ? 'grid-cols-1 xl:grid-cols-12' : 'grid-cols-1'
                    }`}
                  >
                    {/* Main Video Stage + 10-Card Grid */}
                    <div
                      className={`${
                        showTranscript ? 'xl:col-span-8' : 'col-span-1'
                      } space-y-5 min-w-0`}
                    >
                      {/* Host Camera + Active Speaker Spotlight */}
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                        <div className="lg:col-span-7 flex">
                          <LocalCameraTile
                            stream={cameraStream}
                            cameraOn={cameraOn}
                            micOn={micOn}
                            micLevel={micLevel}
                            interimTranscript={interimTranscript}
                            meetingStatus={meetingStatus}
                            isListening={isListening}
                            isRecordingPtt={isRecordingPtt}
                            isCloudVoiceActive={isCloudVoiceActive}
                            isHearingSpeech={isHearingSpeech}
                            isTranscribingVoice={isTranscribingPtt || isTranscribingVad}
                            micGain={micGain}
                            cameraError={cameraError}
                            onToggleCamera={() => void handleToggleCamera()}
                            onToggleMic={() => void handleToggleMic()}
                          />
                        </div>

                        {/* Focused Participant Spotlight */}
                        <div className="lg:col-span-5 rounded-xl border border-[#1F3A2E] bg-[#070E0B] p-5 flex flex-col justify-between gap-4 min-w-0">
                          <div className="space-y-3.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[#35E69A]">
                                {activeSpeakerId
                                  ? 'Active Speaker'
                                  : activeProcessingId
                                    ? 'Executing Task'
                                    : selectedAgentId
                                      ? 'Selected Participant'
                                      : 'Meeting Coordinator'}
                              </span>
                              <button
                                type="button"
                                onClick={() => openAgentProfileSettings(spotlightAgent.id, 'agents')}
                                className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_10px_rgba(53,230,154,0.12)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
                              >
                                <ImagePlus className="w-3.5 h-3.5 text-[#35E69A]" />
                                <span>
                                  {profileImages[spotlightAgent.id]
                                    ? 'Change Photo'
                                    : 'Upload Photo'}
                                </span>
                              </button>
                            </div>

                            <div className="flex items-center gap-4 min-w-0">
                              <AgentAvatar
                                agentId={spotlightAgent.id}
                                initials={spotlightAgent.initials}
                                state={spotlightState}
                                size="xl"
                                avatarUrl={profileImages[spotlightAgent.id]}
                                agentName={spotlightAgent.name}
                              />
                              <div className="min-w-0 space-y-0.5">
                                <h4 className="text-lg font-display font-semibold text-white truncate">
                                  {spotlightAgent.name}
                                </h4>
                                <p className="text-xs text-[#C4D6CE] truncate">
                                  {spotlightAgent.roleDescription}
                                </p>
                                <p className="text-xs text-[#86FFC8] pt-1 font-mono truncate">
                                  “{spotlightAgent.primaryActivation}” · {spotlightCfg.voiceName}
                                </p>
                              </div>
                            </div>

                            <p className="text-xs text-[#C4D6CE] leading-relaxed">
                              {spotlightAgent.specialties.join(' · ')}
                            </p>
                          </div>

                          {/* Quick Real Command Triggers */}
                          <div className="pt-3.5 border-t border-[#1D352B] space-y-2.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-[#9CA8A3] font-medium">Quick commands</span>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleUtterance(spotlightAgent.samplePrompt, 'text')
                                }
                                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-[#35E69A] text-black text-xs font-bold hover:bg-[#28CC86] shadow-[0_0_14px_rgba(53,230,154,0.28)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86FFC8]"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span>Ask {spotlightAgent.name}</span>
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {QUICK_TEST_COMMANDS.map((cmd) => (
                                <button
                                  key={cmd.label}
                                  type="button"
                                  onClick={() => void handleUtterance(cmd.prompt, 'text')}
                                  className="px-2.5 h-8 rounded-lg border border-[#35E69A]/45 bg-[#0D231A] text-xs font-medium text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_10px_rgba(53,230,154,0.1)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
                                >
                                  {cmd.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* 10 Enhanced AI Participant Cards */}
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm">
                            <h4 className="font-semibold text-white">AI Participants</h4>
                            <span aria-hidden="true" className="text-[#2A4C3D]">
                              ·
                            </span>
                            <span className="text-xs text-[#C4D6CE] font-mono tabular-nums">
                              {enabledCount}/{MEETING_AGENTS.length} active
                            </span>
                          </div>
                          <span className="text-xs text-[#88A397]">
                            Select any card to focus, or click its camera icon to upload a photo
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3.5">
                          {MEETING_AGENTS.map((agent) => {
                            const cfg = agentSettings[agent.id];
                            const msgCount = Math.floor(
                              (agentHistories[agent.id]?.length ?? 0) / 2,
                            );
                            return (
                              <AgentCard
                                key={agent.id}
                                agent={agent}
                                state={agentStates[agent.id]}
                                enabled={cfg.enabled}
                                selected={selectedAgentId === agent.id}
                                messageCount={msgCount}
                                voiceName={cfg.voiceName}
                                avatarUrl={profileImages[agent.id]}
                                latestTaskStatus={latestTaskStatusByAgent[agent.id]}
                                onSelect={(id) =>
                                  setSelectedAgentId((prev) => (prev === id ? null : id))
                                }
                                onEditPhoto={(id) => openAgentProfileSettings(id, 'agents')}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Right Column: Live Meeting Transcript */}
                    {showTranscript && (
                      <div className="xl:col-span-4 min-w-0">
                        <MeetingTranscriptPanel
                          entries={transcript}
                          interimTranscript={interimTranscript}
                          activeProcessingAgent={activeProcessingId}
                          selectedAgentId={selectedAgentId}
                          meetingLive={isLive}
                          profileImages={profileImages}
                          onSendManualMessage={(text) =>
                            void handleUtterance(text, 'text', selectedAgentId)
                          }
                          onClose={() => setShowTranscript(false)}
                        />
                      </div>
                    )}
                  </div>

                  {/* Live Agent Activity Feed */}
                  <AgentActivityPanel
                    tasks={tasks}
                    activeProcessingId={activeProcessingId}
                    profileImages={profileImages}
                    onViewTaskResult={handleJumpToTaskResult}
                    onViewAllResults={() => {
                      setFocusedTaskId(null);
                      setActiveNav('results');
                    }}
                    onRunStarterTask={(prompt) => void handleUtterance(prompt, 'text')}
                  />

                  {/* Inline Compact Task Results & Attachment Bar */}
                  {tasks.length > 0 && (
                    <MeetingTaskResultsPanel
                      tasks={tasks}
                      profileImages={profileImages}
                      integrationStatus={integrationStatus}
                      crmLeadCount={crmLeads.length}
                      crmFeedbackCount={crmFeedback.length}
                      adminSignedIn={adminSignedIn}
                      uploadedCsv={uploadedCsv}
                      attachedVideo={attachedVideo}
                      viewMode="compact"
                      onUploadCsv={(file) => void handleUploadCsv(file)}
                      onClearCsv={() => setUploadedCsv(null)}
                      onAttachVideo={(file) => void handleAttachVideo(file)}
                      onClearVideo={() => setAttachedVideo(null)}
                      onAdminSignIn={() => void handleAdminSignIn()}
                      onApproveEmail={handleApproveEmail}
                      onApproveCall={handleApproveCall}
                      onRejectApproval={handleRejectApproval}
                      onRunDelegation={(prompt) => void handleUtterance(prompt, 'text')}
                    />
                  )}
                </>
              )}

              {/* VIEW 2: AI PARTICIPANTS ROSTER */}
              {activeNav === 'participants' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-semibold text-white">AI Participants Roster</h3>
                      <p className="text-xs text-[#C4D6CE] mt-0.5">
                        {enabledCount} of {MEETING_AGENTS.length} specialists enabled · Manage
                        profile photos, voice previews, and direct prompts.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openAgentProfileSettings(null, 'agents')}
                      className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_12px_rgba(53,230,154,0.12)] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
                    >
                      <Settings className="w-3.5 h-3.5 text-[#35E69A]" />
                      <span>Edit All Profiles</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {MEETING_AGENTS.map((agent) => {
                      const cfg = agentSettings[agent.id];
                      const st: AgentState = cfg.enabled ? agentStates[agent.id] : 'offline';
                      const msgCount = Math.floor((agentHistories[agent.id]?.length ?? 0) / 2);
                      const agentTaskCount = tasks.filter((t) => t.agentId === agent.id).length;

                      return (
                        <div
                          key={agent.id}
                          className={`rounded-xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                            cfg.enabled
                              ? 'bg-[#070E0B] border-[#1F3A2E] hover:border-[#35E69A]/55'
                              : 'bg-[#050A08] border-[#162820] opacity-70'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-4 min-w-0">
                              <AgentAvatar
                                agentId={agent.id}
                                initials={agent.initials}
                                state={st}
                                size="lg"
                                avatarUrl={profileImages[agent.id]}
                                agentName={agent.name}
                              />
                              <div className="min-w-0">
                                <h4 className="text-base font-semibold text-white truncate">
                                  {agent.name}
                                </h4>
                                <p className="text-xs text-[#C4D6CE] truncate">{agent.shortRole}</p>
                                <p className="text-xs font-mono text-[#86FFC8] mt-1 truncate">
                                  “{agent.primaryActivation}” · {cfg.voiceName}
                                </p>
                              </div>
                            </div>

                            <label className="inline-flex items-center gap-2 text-xs text-[#E6F2EC] cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={cfg.enabled}
                                onChange={(e) =>
                                  handleToggleAgentEnabled(agent.id, e.target.checked)
                                }
                                className="w-4 h-4 accent-[#35E69A] rounded cursor-pointer"
                              />
                              <span>{cfg.enabled ? 'Enabled' : 'Off'}</span>
                            </label>
                          </div>

                          <div className="space-y-1.5">
                            <p className="text-sm text-[#E6F2EC] leading-relaxed">
                              {agent.roleDescription}
                            </p>
                            <p className="text-xs text-[#88A397]">
                              {agent.specialties.join(' · ')}
                            </p>
                          </div>

                          <div className="pt-3 border-t border-[#1D352B] flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-mono tabular-nums text-[#88A397]">
                              {msgCount} {msgCount === 1 ? 'reply' : 'replies'} · {agentTaskCount}{' '}
                              {agentTaskCount === 1 ? 'task' : 'tasks'}
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handlePreviewVoice(agent.id, cfg.voiceName)}
                                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_10px_rgba(53,230,154,0.12)] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
                              >
                                <Volume2 className="w-3.5 h-3.5 text-[#35E69A]" />
                                <span>Test Voice</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openAgentProfileSettings(agent.id, 'agents')}
                                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_10px_rgba(53,230,154,0.12)] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
                              >
                                <ImagePlus className="w-3.5 h-3.5 text-[#35E69A]" />
                                <span>{profileImages[agent.id] ? 'Change Photo' : 'Photo'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={!cfg.enabled}
                                onClick={() => {
                                  setSelectedAgentId(agent.id);
                                  setActiveNav('live');
                                  void handleUtterance(agent.samplePrompt, 'text');
                                }}
                                className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg bg-[#35E69A] text-black text-xs font-bold hover:bg-[#28CC86] shadow-[0_0_16px_rgba(53,230,154,0.28)] disabled:opacity-40 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86FFC8]"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                <span>Ask Now</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* VIEWS 3, 4, 5, 6: TASK RESULTS & GENERATED FILES DASHBOARD */}
              {(activeNav === 'active-tasks' ||
                activeNav === 'completed-tasks' ||
                activeNav === 'results' ||
                activeNav === 'files') && (
                <MeetingTaskResultsPanel
                  tasks={tasks}
                  profileImages={profileImages}
                  integrationStatus={integrationStatus}
                  crmLeadCount={crmLeads.length}
                  crmFeedbackCount={crmFeedback.length}
                  adminSignedIn={adminSignedIn}
                  uploadedCsv={uploadedCsv}
                  attachedVideo={attachedVideo}
                  viewMode={
                    activeNav === 'active-tasks'
                      ? 'active'
                      : activeNav === 'completed-tasks'
                        ? 'completed'
                        : activeNav === 'files'
                          ? 'files'
                          : 'all'
                  }
                  focusedTaskId={focusedTaskId}
                  onUploadCsv={(file) => void handleUploadCsv(file)}
                  onClearCsv={() => setUploadedCsv(null)}
                  onAttachVideo={(file) => void handleAttachVideo(file)}
                  onClearVideo={() => setAttachedVideo(null)}
                  onAdminSignIn={() => void handleAdminSignIn()}
                  onApproveEmail={handleApproveEmail}
                  onApproveCall={handleApproveCall}
                  onRejectApproval={handleRejectApproval}
                  onRunDelegation={(prompt) => void handleUtterance(prompt, 'text')}
                />
              )}

              {/* VIEW 7: MEETING HISTORY & FULL TRANSCRIPT */}
              {activeNav === 'history' && (
                <MeetingTranscriptPanel
                  entries={transcript}
                  interimTranscript={interimTranscript}
                  activeProcessingAgent={activeProcessingId}
                  selectedAgentId={selectedAgentId}
                  meetingLive={isLive}
                  profileImages={profileImages}
                  fullWidth
                  onSendManualMessage={(text) =>
                    void handleUtterance(text, 'text', selectedAgentId)
                  }
                />
              )}

              {/* VIEW 8: INLINE EMBEDDED SETTINGS */}
              {activeNav === 'settings' && (
                <MeetingSettingsModal
                  open
                  embedded
                  initialTab="agents"
                  focusAgentId={settingsFocusAgent}
                  onClose={() => setActiveNav('live')}
                  agentSettings={agentSettings}
                  agentHistories={agentHistories}
                  profileImages={profileImages}
                  integrationStatus={integrationStatus}
                  volume={volume}
                  micGain={micGain}
                  micLevel={micLevel}
                  micOn={micOn}
                  language={language}
                  ttsEngine={ttsEngine}
                  voiceInputMode={voiceInputMode}
                  totalTranscriptCount={transcript.length}
                  totalTaskCount={tasks.length}
                  onToggleAgent={handleToggleAgentEnabled}
                  onChangeAgentVoice={handleChangeAgentVoice}
                  onUpdateAgentAliases={handleUpdateAgentAliases}
                  onResetAgentAliases={handleResetAgentAliases}
                  onSaveProfileImage={handleSaveProfileImage}
                  onRemoveProfileImage={handleRemoveProfileImage}
                  onChangeVolume={setVolume}
                  onChangeMicGain={setMicGain}
                  onChangeLanguage={setLanguage}
                  onChangeTtsEngine={setTtsEngine}
                  onChangeVoiceInputMode={handleChangeVoiceInputMode}
                  onPreviewVoice={handlePreviewVoice}
                  onClearHistory={handleClearHistory}
                />
              )}
            </div>
          </div>

          {/* C. Dedicated High-Visibility Bottom Meeting Control Bar */}
          <div className="px-4 sm:px-6 py-4 border-t border-[#1D352B] bg-[#060B09] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            {/* Primary call & media controls */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              {!isLive ? (
                <button
                  type="button"
                  onClick={() => void handleStartMeeting()}
                  disabled={meetingStatus === 'connecting'}
                  title="Start live camera and voice meeting"
                  className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 px-5 h-11 rounded-lg bg-[#35E69A] text-black text-sm font-bold hover:bg-[#28CC86] shadow-[0_0_22px_rgba(53,230,154,0.35)] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86FFC8]"
                >
                  {meetingStatus === 'connecting' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <PhoneCall className="w-4 h-4" />
                  )}
                  <span>
                    {meetingStatus === 'connecting'
                      ? 'Starting...'
                      : meetingStatus === 'ended'
                        ? 'Restart Meeting'
                        : 'Start Meeting'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleEndMeeting}
                  title="End meeting and release camera & microphone"
                  className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 px-5 h-11 rounded-lg bg-red-600 text-white text-sm font-bold hover:bg-red-500 shadow-[0_0_20px_rgba(220,38,38,0.35)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Meeting</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleToggleMic()}
                disabled={!isLive}
                title={micOn ? 'Mute microphone' : 'Unmute microphone'}
                className={`inline-flex items-center justify-center gap-2 px-3.5 h-11 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                  micOn && isLive
                    ? 'bg-[#0F2F22] border-[#35E69A] text-white shadow-[0_0_16px_rgba(53,230,154,0.22)] hover:bg-[#143D2C]'
                    : isLive
                      ? 'bg-red-600/25 border-red-400/75 text-red-100 hover:bg-red-600/35 shadow-[0_0_12px_rgba(220,38,38,0.2)]'
                      : 'bg-[#0D231A] border-[#35E69A]/45 text-[#E8FFF4]'
                }`}
              >
                {micOn ? (
                  <Mic className="w-4 h-4 text-[#35E69A]" />
                ) : (
                  <MicOff className={`w-4 h-4 ${isLive ? 'text-red-200' : 'text-[#88A397]'}`} />
                )}
                <span>{micOn && isLive ? 'Microphone On' : 'Microphone'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleToggleCamera()}
                disabled={!isLive}
                title={cameraOn ? 'Turn camera off' : 'Turn camera on'}
                className={`inline-flex items-center justify-center gap-2 px-3.5 h-11 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                  cameraOn && isLive
                    ? 'bg-[#0F2F22] border-[#35E69A] text-white shadow-[0_0_16px_rgba(53,230,154,0.22)] hover:bg-[#143D2C]'
                    : 'bg-[#0D231A] border-[#35E69A]/45 text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white'
                }`}
              >
                {cameraOn ? (
                  <Camera className="w-4 h-4 text-[#35E69A]" />
                ) : (
                  <CameraOff className="w-4 h-4 text-[#88A397]" />
                )}
                <span>{cameraOn && isLive ? 'Camera On' : 'Camera'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  audioCtrlRef.current?.unlock();
                  setSpeakerMuted((m) => !m);
                }}
                title={speakerMuted ? 'Unmute AI agent voice output' : 'Mute AI agent voice output'}
                aria-label={speakerMuted ? 'Unmute agent audio' : 'Mute agent audio'}
                className={`inline-flex items-center justify-center gap-2 px-3.5 h-11 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                  speakerMuted
                    ? 'bg-amber-500/20 border-amber-300/70 text-amber-100 hover:bg-amber-500/30 shadow-[0_0_12px_rgba(245,158,11,0.18)]'
                    : 'bg-[#0D231A] border-[#35E69A]/50 text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_12px_rgba(53,230,154,0.12)]'
                }`}
              >
                {speakerMuted ? (
                  <VolumeX className="w-4 h-4 text-amber-300" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[#35E69A]" />
                )}
                <span>
                  {speakerMuted ? 'Speaker Muted' : `Speaker ${Math.round(volume * 100)}%`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleTogglePushToTalk()}
                disabled={!isLive || isTranscribingPtt}
                title="Record a voice clip and transcribe via server"
                className={`inline-flex items-center justify-center gap-2 px-3.5 h-11 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                  isRecordingPtt
                    ? 'bg-[#35E69A]/25 border-[#35E69A] text-white shadow-[0_0_18px_rgba(53,230,154,0.3)]'
                    : 'bg-[#0D231A] border-[#35E69A]/50 text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_12px_rgba(53,230,154,0.12)]'
                }`}
              >
                {isTranscribingPtt ? (
                  <Loader2 className="w-4 h-4 text-[#35E69A] animate-spin" />
                ) : (
                  <Radio className="w-4 h-4 text-[#35E69A]" />
                )}
                <span>
                  {isTranscribingPtt
                    ? 'Transcribing...'
                    : isRecordingPtt
                      ? 'Stop & Send'
                      : 'Push-to-Talk'}
                </span>
              </button>

              {isBusy && (
                <button
                  type="button"
                  onClick={() => interruptActiveAgent('Playback interrupted by host.')}
                  title="Stop the currently speaking or processing agent"
                  className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 px-3.5 h-11 rounded-lg border bg-amber-500/25 border-amber-300/80 text-amber-100 hover:bg-amber-500/35 text-xs font-bold shadow-[0_0_14px_rgba(245,158,11,0.25)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Agent</span>
                </button>
              )}
            </div>

            {/* Secondary routing, transcript & agent settings controls */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              <select
                aria-label="Select participant for voice or typed messages"
                value={selectedAgentId ?? ''}
                onChange={(e) => {
                  const val = e.target.value ? (e.target.value as MeetingAgentId) : null;
                  setSelectedAgentId(val);
                  manualTargetAgentRef.current = val;
                }}
                className="col-span-2 sm:col-span-1 h-11 bg-[#0B1B14] border border-[#35E69A]/45 focus:border-[#35E69A] focus:outline-none focus:ring-2 focus:ring-[#35E69A]/40 rounded-lg px-3 text-xs font-medium text-white"
              >
                <option value="">Route by name (auto)</option>
                {MEETING_AGENTS.map((a) => (
                  <option key={a.id} value={a.id} disabled={!agentSettings[a.id]?.enabled}>
                    {a.name}
                    {!agentSettings[a.id]?.enabled ? ' (disabled)' : ''}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => openAgentProfileSettings(selectedAgentId, 'agents')}
                title="Open AI agent profile, photo, and voice settings"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 h-11 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_12px_rgba(53,230,154,0.12)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
              >
                <Settings className="w-4 h-4 text-[#35E69A]" />
                <span>Agent Settings</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (activeNav !== 'live') {
                    setActiveNav('history');
                  } else {
                    setShowTranscript((v) => !v);
                  }
                }}
                aria-pressed={activeNav === 'live' ? showTranscript : activeNav === 'history'}
                title="Toggle live meeting transcript panel"
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 h-11 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] ${
                  (activeNav === 'live' && showTranscript) || activeNav === 'history'
                    ? 'bg-[#0F2F22] border-[#35E69A] text-white shadow-[0_0_16px_rgba(53,230,154,0.22)] hover:bg-[#143D2C]'
                    : 'bg-[#0D231A] border-[#35E69A]/50 text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white shadow-[0_0_12px_rgba(53,230,154,0.12)]'
                }`}
              >
                <MessageSquare className="w-4 h-4 text-[#35E69A]" />
                <span>Transcript</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Settings Dialog (quick access from header, cards, spotlight, dock) */}
      <MeetingSettingsModal
        open={settingsOpen}
        initialTab={settingsInitialTab}
        focusAgentId={settingsFocusAgent}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsFocusAgent(null);
        }}
        agentSettings={agentSettings}
        agentHistories={agentHistories}
        profileImages={profileImages}
        integrationStatus={integrationStatus}
        volume={volume}
        micGain={micGain}
        micLevel={micLevel}
        micOn={micOn}
        language={language}
        ttsEngine={ttsEngine}
        voiceInputMode={voiceInputMode}
        totalTranscriptCount={transcript.length}
        totalTaskCount={tasks.length}
        onToggleAgent={handleToggleAgentEnabled}
        onChangeAgentVoice={handleChangeAgentVoice}
        onUpdateAgentAliases={handleUpdateAgentAliases}
        onResetAgentAliases={handleResetAgentAliases}
        onSaveProfileImage={handleSaveProfileImage}
        onRemoveProfileImage={handleRemoveProfileImage}
        onChangeVolume={setVolume}
        onChangeMicGain={setMicGain}
        onChangeLanguage={setLanguage}
        onChangeTtsEngine={setTtsEngine}
        onChangeVoiceInputMode={handleChangeVoiceInputMode}
        onPreviewVoice={handlePreviewVoice}
        onClearHistory={handleClearHistory}
      />
    </section>
  );
};
