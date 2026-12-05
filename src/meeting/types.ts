export type MeetingAgentId =
  | 'max'
  | 'researcher'
  | 'lead-gen'
  | 'copywriter'
  | 'content-team'
  | 'video-editor'
  | 'email-expert'
  | 'sales-team'
  | 'customer-support'
  | 'analytics';

export type AgentState =
  | 'offline'
  | 'online'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'interrupted';

export type MeetingStatus = 'idle' | 'connecting' | 'live' | 'ended';

export type GeminiVoiceName = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';

export type TtsEngineMode = 'gemini-auto' | 'browser-only';

export type VoiceInputMode = 'auto' | 'cloud-vad' | 'browser-speech';

export type TaskStatus =
  | 'Queued'
  | 'In Progress'
  | 'Awaiting Approval'
  | 'Completed'
  | 'Partially Completed'
  | 'Failed';

export interface MeetingAgentDefinition {
  id: MeetingAgentId;
  name: string;
  shortRole: string;
  roleDescription: string;
  primaryActivation: string;
  /** Safe multi-word / distinct aliases usable anywhere in an addressing phrase */
  defaultAliases: string[];
  /** Shorter contextual aliases only matched when explicitly addressed (e.g. "Hey research, ...") */
  strictAliases: string[];
  defaultVoice: GeminiVoiceName;
  voiceStyleLabel: string;
  browserVoicePitch: number;
  browserVoiceRate: number;
  accentHex: string;
  surfaceTint: string;
  initials: string;
  samplePrompt: string;
  specialties: string[];
}

export interface AgentCustomSettings {
  enabled: boolean;
  voiceName: GeminiVoiceName;
  aliases: string[];
}

export type AgentSettingsMap = Record<MeetingAgentId, AgentCustomSettings>;

export type AgentProfileImageMap = Partial<Record<MeetingAgentId, string>>;

export interface AgentHistoryTurn {
  role: 'user' | 'model';
  text: string;
  timestamp: string;
}

export type AgentHistoriesMap = Record<MeetingAgentId, AgentHistoryTurn[]>;

export interface TranscriptEntry {
  id: string;
  kind: 'user' | 'agent' | 'system';
  speakerName: string;
  agentId?: MeetingAgentId;
  roleLabel?: string;
  text: string;
  timestamp: string;
  interrupted?: boolean;
  matchedAlias?: string;
  isHandoff?: boolean;
  tone?: 'info' | 'warning' | 'error';
  taskId?: string;
  taskStatus?: TaskStatus;
}

export interface TaskSource {
  title: string;
  url: string;
  domain: string;
}

export interface TaskTable {
  title: string;
  filenameBase: string;
  columns: string[];
  rows: string[][];
}

export interface TaskChart {
  title: string;
  unit: string;
  items: Array<{ label: string; value: number }>;
}

export interface PendingApprovalAction {
  id: string;
  kind: 'send_email' | 'place_call';
  label: string;
  status: 'pending' | 'approved' | 'rejected' | 'failed';
  providerConfigured: boolean;
  providerLabel: string;
  to?: string;
  subject?: string;
  bodyText?: string;
  prospectName?: string;
  company?: string;
  toNumber?: string;
  scriptText?: string;
  resultNote?: string;
}

export interface TaskDelegation {
  targetAgentId: MeetingAgentId;
  targetAgentName: string;
  prompt: string;
  rationale: string;
}

export interface TaskExecutionStep {
  time: string;
  detail: string;
}

export interface MeetingTaskRecord {
  id: string;
  agentId: MeetingAgentId;
  agentName: string;
  agentRole: string;
  prompt: string;
  title: string;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
  summary: string;
  reportMarkdown: string;
  findings: string[];
  executionSteps: TaskExecutionStep[];
  sources: TaskSource[];
  searchQueries: string[];
  table?: TaskTable;
  chart?: TaskChart;
  pendingApprovals?: PendingApprovalAction[];
  delegations?: TaskDelegation[];
  limitationNote?: string;
  errorMessage?: string;
  usedLiveSearch?: boolean;
  usedEmailIntegration?: boolean;
}

export interface IntegrationStatus {
  search: {
    configured: boolean;
    provider: 'google-search-grounding';
  };
  email: {
    configured: boolean;
    provider: 'resend' | 'brevo' | 'sendgrid' | 'unconfigured';
    providerLabel: string;
    sharedWithVoiceBot?: boolean;
    fromConfigured?: boolean;
    fromDomain?: string | null;
    adminEmailConfigured?: boolean;
    adminEmailMasked?: string | null;
    canReadProviderActivity: boolean;
    canSendApprovedDraft: boolean;
    hasFullInboxRead: boolean;
    note: string;
  };
  calling: {
    configured: boolean;
    provider: 'twilio' | 'unconfigured';
    providerLabel: string;
    note: string;
  };
}

export interface UploadedCsvDataset {
  fileName: string;
  rowCount: number;
  columnCount: number;
  columns: string[];
  summaryText: string;
  uploadedAt: string;
}

export interface AttachedVideoAsset {
  fileName: string;
  fileSizeMb: number;
  mimeType: string;
  durationSec: number;
  width: number;
  height: number;
  aspectRatio: string;
  thumbnailDataUrl?: string;
  summaryText: string;
}

export type VoiceRouteResult =
  | {
      action: 'activate';
      agentId: MeetingAgentId;
      matchedAlias: string;
      cleanedPrompt: string;
      rawText: string;
      isHandoff: boolean;
      fromAgentId?: MeetingAgentId;
      isGeneralFallback?: boolean;
    }
  | {
      action: 'disabled';
      agentId: MeetingAgentId;
      matchedAlias: string;
      rawText: string;
    }
  | {
      action: 'unknown_agent';
      requestedName: string;
      rawText: string;
    }
  | {
      action: 'interrupt';
      rawText: string;
    }
  | {
      action: 'unaddressed';
      rawText: string;
    }
  | {
      action: 'empty';
      rawText: string;
    };

export interface SpeechLanguageOption {
  code: string;
  label: string;
}
