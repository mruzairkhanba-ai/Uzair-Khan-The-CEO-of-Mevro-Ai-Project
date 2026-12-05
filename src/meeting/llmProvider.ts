import type {
  AgentHistoryTurn,
  IntegrationStatus,
  MeetingAgentId,
  PendingApprovalAction,
  TaskChart,
  TaskDelegation,
  TaskExecutionStep,
  TaskSource,
  TaskStatus,
  TaskTable,
} from './types';

export interface WorkspaceContextPayload {
  crmLeads?: Array<{
    businessName: string;
    fullName: string;
    businessEmail: string;
    businessType: string;
    leadQualification: string;
    reviewStatus: string;
    emailNotificationStatus: string;
    quotedTotalUsd: number;
    operationalProblem: string;
    sourceMode: string;
  }>;
  crmFeedback?: Array<{
    businessType: string;
    preferredPlatform: string;
    requestedFeature: string;
    missingCapability: string;
  }>;
  csvDatasetSummary?: string;
  attachedVideoSummary?: string;
  recentTasks?: Array<{
    agentName: string;
    title: string;
    status: string;
    summary: string;
  }>;
}

export interface RequestAgentReplyParams {
  agentId: MeetingAgentId;
  message: string;
  agentHistory: AgentHistoryTurn[];
  sharedContext: Array<{ speaker: string; text: string }>;
  workspaceContext?: WorkspaceContextPayload;
  isHandoff: boolean;
  signal?: AbortSignal;
}

export interface AgentTaskPayload {
  title: string;
  status: TaskStatus;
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
  usedLiveSearch?: boolean;
  usedEmailIntegration?: boolean;
}

export interface AgentReplyPayload {
  agentId: MeetingAgentId;
  agentName: string;
  reply: string;
  spokenText: string;
  task?: AgentTaskPayload;
}

export async function fetchIntegrationStatus(): Promise<IntegrationStatus | null> {
  try {
    const res = await fetch('/api/meeting/integrations/status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as IntegrationStatus;
  } catch {
    return null;
  }
}

export async function requestAgentReply(
  params: RequestAgentReplyParams,
): Promise<AgentReplyPayload> {
  const response = await fetch('/api/meeting/respond', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      agentId: params.agentId,
      message: params.message,
      agentHistory: params.agentHistory.slice(-14).map((t) => ({
        role: t.role,
        text: t.text,
      })),
      sharedContext: params.sharedContext.slice(-6),
      workspaceContext: params.workspaceContext,
      isHandoff: params.isHandoff,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as Partial<AgentReplyPayload> & {
    error?: string;
  };

  if (!response.ok || !data.reply) {
    throw new Error(data.error || 'The selected agent could not respond right now.');
  }

  return {
    agentId: params.agentId,
    agentName: data.agentName || params.agentId,
    reply: data.reply,
    spokenText: data.spokenText || data.reply,
    task: data.task,
  };
}

export async function approveAndSendEmail(params: {
  to: string;
  subject: string;
  bodyText: string;
  useAdminEmail?: boolean;
}): Promise<{
  ok: boolean;
  provider?: string;
  messageId?: string;
  sentToMasked?: string;
  error?: string;
}> {
  const res = await fetch('/api/meeting/actions/send-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      approved: true,
      to: params.to,
      subject: params.subject,
      bodyText: params.bodyText,
      useAdminEmail: params.useAdminEmail === true,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    provider?: string;
    messageId?: string;
    sentToMasked?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    provider: data.provider,
    messageId: data.messageId,
    sentToMasked: data.sentToMasked,
    error: data.error || (!res.ok ? 'Email dispatch was rejected by the server.' : undefined),
  };
}

export async function approveAndPlaceCall(params: {
  toNumber: string;
  prospectName: string;
  scriptText: string;
}): Promise<{
  ok: boolean;
  provider?: string;
  callSid?: string;
  callStatus?: string;
  error?: string;
}> {
  const res = await fetch('/api/meeting/actions/place-call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      approved: true,
      toNumber: params.toNumber,
      prospectName: params.prospectName,
      scriptText: params.scriptText,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    provider?: string;
    callSid?: string;
    callStatus?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    provider: data.provider,
    callSid: data.callSid,
    callStatus: data.callStatus,
    error: data.error || (!res.ok ? 'Call initiation could not be completed.' : undefined),
  };
}
