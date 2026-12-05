import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Film,
  Globe,
  Loader2,
  LogIn,
  Mail,
  PhoneCall,
  Search,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { MEETING_AGENTS, MEETING_AGENT_MAP } from '../agentRegistry';
import {
  downloadTableAsCsv,
  downloadTableAsExcel,
  downloadTaskReportJson,
  downloadTaskReportMarkdown,
} from '../exportUtils';
import type {
  AgentProfileImageMap,
  AttachedVideoAsset,
  IntegrationStatus,
  MeetingAgentId,
  MeetingTaskRecord,
  PendingApprovalAction,
  TaskStatus,
  UploadedCsvDataset,
} from '../types';
import { AgentAvatar } from './AgentAvatar';

export type TaskResultsViewMode = 'all' | 'active' | 'completed' | 'files' | 'compact';

type CategorySlice =
  | 'all'
  | 'active'
  | 'approval'
  | 'completed'
  | 'failed'
  | 'reports'
  | 'sources'
  | 'files';

interface MeetingTaskResultsPanelProps {
  tasks: MeetingTaskRecord[];
  profileImages: AgentProfileImageMap;
  integrationStatus: IntegrationStatus | null;
  crmLeadCount: number;
  crmFeedbackCount: number;
  adminSignedIn: boolean;
  uploadedCsv: UploadedCsvDataset | null;
  attachedVideo: AttachedVideoAsset | null;
  viewMode?: TaskResultsViewMode;
  focusedTaskId?: string | null;
  onUploadCsv: (file: File) => void;
  onClearCsv: () => void;
  onAttachVideo: (file: File) => void;
  onClearVideo: () => void;
  onAdminSignIn: () => void;
  onApproveEmail: (
    taskId: string,
    approvalId: string,
    draft: { to: string; subject: string; bodyText: string; useAdminEmail?: boolean },
  ) => Promise<void>;
  onApproveCall: (
    taskId: string,
    approvalId: string,
    call: { toNumber: string; prospectName: string; scriptText: string },
  ) => Promise<void>;
  onRejectApproval: (taskId: string, approvalId: string) => void;
  onRunDelegation: (prompt: string) => void;
}

function getSafeHref(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function isNumericCell(val: string): boolean {
  const cleaned = val.trim().replace(/^[$€£¥+]/, '').replace(/[%,]$/g, '').replace(/,/g, '');
  return cleaned.length > 0 && /^-?\d+(\.\d+)?$/.test(cleaned);
}

function getStatusStyle(status: TaskStatus): {
  textClass: string;
  borderClass: string;
  icon: React.ReactNode;
} {
  switch (status) {
    case 'Queued':
      return {
        textClass: 'text-[#C4D6CE]',
        borderClass: 'border-[#1F3A2E]',
        icon: <Clock className="w-4 h-4 shrink-0 text-[#88A397]" />,
      };
    case 'In Progress':
      return {
        textClass: 'text-[#86FFC8]',
        borderClass: 'border-[#35E69A]/70',
        icon: <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#35E69A]" />,
      };
    case 'Awaiting Approval':
      return {
        textClass: 'text-amber-300',
        borderClass: 'border-amber-400/60',
        icon: <ShieldAlert className="w-4 h-4 shrink-0 text-amber-300" />,
      };
    case 'Completed':
      return {
        textClass: 'text-[#35E69A]',
        borderClass: 'border-[#1F3A2E]',
        icon: <CheckCircle2 className="w-4 h-4 shrink-0 text-[#35E69A]" />,
      };
    case 'Partially Completed':
      return {
        textClass: 'text-amber-200',
        borderClass: 'border-amber-400/45',
        icon: <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300" />,
      };
    case 'Failed':
      return {
        textClass: 'text-red-300',
        borderClass: 'border-red-500/55',
        icon: <XCircle className="w-4 h-4 shrink-0 text-red-400" />,
      };
  }
}

/**
 * Safely renders plain/markdown-style structured report text using React nodes only.
 * Raw HTML injection is never used.
 */
function renderSafeReportBlocks(markdown: string): React.ReactNode {
  const lines = markdown.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      nodes.push(<div key={`sp-${idx}`} className="h-2.5" />);
      return;
    }
    if (/^###\s+/.test(line)) {
      nodes.push(
        <h6 key={`h3-${idx}`} className="text-sm font-semibold text-[#86FFC8] mt-3">
          {line.replace(/^###\s+/, '').replace(/\*\*/g, '')}
        </h6>,
      );
      return;
    }
    if (/^#{1,2}\s+/.test(line)) {
      nodes.push(
        <h5 key={`h2-${idx}`} className="text-[15px] font-semibold text-white mt-3.5">
          {line.replace(/^#{1,2}\s+/, '').replace(/\*\*/g, '')}
        </h5>,
      );
      return;
    }
    if (/^[-*•]\s+/.test(line)) {
      nodes.push(
        <div
          key={`li-${idx}`}
          className="flex items-start gap-2.5 text-sm text-[#D6F5E7] leading-relaxed pl-1"
        >
          <span aria-hidden="true" className="text-[#35E69A] mt-0.5 font-semibold">
            ·
          </span>
          <span>{line.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '')}</span>
        </div>,
      );
      return;
    }
    nodes.push(
      <p key={`p-${idx}`} className="text-sm text-[#E6F2EC] leading-relaxed">
        {line.replace(/\*\*/g, '')}
      </p>,
    );
  });

  return nodes;
}

const ApprovalCard: React.FC<{
  taskId: string;
  action: PendingApprovalAction;
  adminEmailMasked?: string | null;
  onApproveEmail: MeetingTaskResultsPanelProps['onApproveEmail'];
  onApproveCall: MeetingTaskResultsPanelProps['onApproveCall'];
  onReject: (taskId: string, approvalId: string) => void;
}> = ({ taskId, action, adminEmailMasked, onApproveEmail, onApproveCall, onReject }) => {
  const initialIsAdmin = /^admin(_email)?$|^@admin$|^my\s*admin\s*email$/i.test(
    (action.to ?? '').trim(),
  );
  const [useAdminEmail, setUseAdminEmail] = useState(initialIsAdmin);
  const [to, setTo] = useState(initialIsAdmin ? '' : (action.to ?? ''));
  const [subject, setSubject] = useState(action.subject ?? '');
  const [bodyText, setBodyText] = useState(action.bodyText ?? '');
  const [toNumber, setToNumber] = useState(action.toNumber ?? '');
  const [prospectName, setProspectName] = useState(action.prospectName ?? '');
  const [scriptText, setScriptText] = useState(action.scriptText ?? '');
  const [submitting, setSubmitting] = useState(false);

  const isPending = action.status === 'pending' || action.status === 'failed';

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      if (action.kind === 'send_email') {
        await onApproveEmail(taskId, action.id, {
          to: useAdminEmail ? 'ADMIN_EMAIL' : to,
          subject,
          bodyText,
          useAdminEmail,
        });
      } else {
        await onApproveCall(taskId, action.id, { toNumber, prospectName, scriptText });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-400/55 bg-[#151208] p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-amber-100">
          {action.kind === 'send_email' ? (
            <Mail className="w-4 h-4 text-amber-300 shrink-0" />
          ) : (
            <PhoneCall className="w-4 h-4 text-amber-300 shrink-0" />
          )}
          <span>{action.label}</span>
        </div>
        <span className="text-xs font-mono text-[#D6F5E7]">
          {action.status === 'approved'
            ? 'Authorized & Sent'
            : action.status === 'rejected'
              ? 'Dismissed'
              : action.providerConfigured
                ? action.providerLabel
                : `${action.providerLabel} · Server config required`}
        </span>
      </div>

      {action.kind === 'send_email' ? (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#D6F5E7]">Recipient email</span>
                {isPending && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setUseAdminEmail((prev) => !prev)}
                    className={`px-2 py-0.5 rounded-md text-xs font-semibold border transition-colors ${
                      useAdminEmail
                        ? 'bg-[#0F2F22] border-[#35E69A] text-[#86FFC8]'
                        : 'bg-[#0D231A] border-[#35E69A]/45 text-[#D6F5E7] hover:border-[#35E69A]'
                    }`}
                  >
                    {useAdminEmail ? 'Admin Email ✓' : 'Use Admin Email'}
                  </button>
                )}
              </div>
              {useAdminEmail ? (
                <div className="w-full h-10 bg-[#0B1F17] border border-[#35E69A]/70 rounded-lg px-3 flex items-center text-sm text-[#86FFC8] font-medium">
                  Voice Bot Admin Email{adminEmailMasked ? ` (${adminEmailMasked})` : ''}
                </div>
              ) : (
                <input
                  type="email"
                  value={to}
                  disabled={!isPending || submitting}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder="recipient@company.com"
                  className="w-full h-10 bg-[#050A08] border border-[#35E69A]/40 focus:border-[#35E69A] focus:outline-none rounded-lg px-3 text-sm text-white disabled:opacity-60"
                />
              )}
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#D6F5E7]">Subject</span>
              <input
                type="text"
                value={subject}
                disabled={!isPending || submitting}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full h-10 bg-[#050A08] border border-[#35E69A]/40 focus:border-[#35E69A] focus:outline-none rounded-lg px-3 text-sm text-white disabled:opacity-60"
              />
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#D6F5E7]">
              Draft body (review and edit before sending)
            </span>
            <textarea
              rows={4}
              value={bodyText}
              disabled={!isPending || submitting}
              onChange={(e) => setBodyText(e.target.value)}
              className="w-full bg-[#050A08] border border-[#35E69A]/40 focus:border-[#35E69A] focus:outline-none rounded-lg px-3 py-2.5 text-sm text-white leading-relaxed disabled:opacity-60"
            />
          </label>
        </div>
      ) : (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#D6F5E7]">Prospect / company</span>
              <input
                type="text"
                value={prospectName}
                disabled={!isPending || submitting}
                onChange={(e) => setProspectName(e.target.value)}
                placeholder="Contact name"
                className="w-full h-10 bg-[#050A08] border border-[#35E69A]/40 focus:border-[#35E69A] focus:outline-none rounded-lg px-3 text-sm text-white disabled:opacity-60"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#D6F5E7]">
                Phone number (E.164 format)
              </span>
              <input
                type="tel"
                value={toNumber}
                disabled={!isPending || submitting}
                onChange={(e) => setToNumber(e.target.value)}
                placeholder="+14155550199"
                className="w-full h-10 bg-[#050A08] border border-[#35E69A]/40 focus:border-[#35E69A] focus:outline-none rounded-lg px-3 text-sm text-white font-mono disabled:opacity-60"
              />
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#D6F5E7]">
              Authorized call opening script
            </span>
            <textarea
              rows={3}
              value={scriptText}
              disabled={!isPending || submitting}
              onChange={(e) => setScriptText(e.target.value)}
              className="w-full bg-[#050A08] border border-[#35E69A]/40 focus:border-[#35E69A] focus:outline-none rounded-lg px-3 py-2.5 text-sm text-white leading-relaxed disabled:opacity-60"
            />
          </label>
        </div>
      )}

      {action.resultNote && (
        <p
          className={`text-xs leading-relaxed ${
            action.status === 'approved'
              ? 'text-[#35E69A]'
              : action.status === 'failed'
                ? 'text-red-300'
                : 'text-[#C4D6CE]'
          }`}
        >
          {action.resultNote}
        </p>
      )}

      {isPending && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-[#C4D6CE]">
            {action.kind === 'send_email'
              ? 'Nothing is sent until you explicitly approve.'
              : 'No external call is placed unless confirmed by the calling provider.'}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={submitting}
              onClick={() => onReject(taskId, action.id)}
              className="px-3.5 h-10 rounded-lg border border-white/25 bg-[#0A110E] text-xs font-semibold text-[#E6F2EC] hover:text-white hover:border-white/50 transition-colors whitespace-nowrap"
            >
              Dismiss
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-lg bg-[#35E69A] text-black text-xs font-bold hover:bg-[#28CC86] disabled:opacity-45 transition-all whitespace-nowrap shadow-[0_0_18px_rgba(53,230,154,0.3)]"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {action.kind === 'send_email' ? 'Approve & Send Email' : 'Approve & Place Call'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const MeetingTaskResultsPanel: React.FC<MeetingTaskResultsPanelProps> = ({
  tasks,
  profileImages,
  integrationStatus,
  crmLeadCount,
  crmFeedbackCount,
  adminSignedIn,
  uploadedCsv,
  attachedVideo,
  viewMode = 'all',
  focusedTaskId = null,
  onUploadCsv,
  onClearCsv,
  onAttachVideo,
  onClearVideo,
  onAdminSignIn,
  onApproveEmail,
  onApproveCall,
  onRejectApproval,
  onRunDelegation,
}) => {
  const [slice, setSlice] = useState<CategorySlice>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterAgent, setFilterAgent] = useState<'all' | MeetingAgentId>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | TaskStatus>('all');
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const taskRefs = useRef<Partial<Record<string, HTMLElement | null>>>({});

  // Sync default category slice when sidebar viewMode changes
  useEffect(() => {
    if (viewMode === 'active') setSlice('active');
    else if (viewMode === 'completed') setSlice('completed');
    else if (viewMode === 'files') setSlice('files');
    else setSlice('all');
    setFilterStatus('all');
  }, [viewMode]);

  // Auto-expand and scroll to a specific task when jumped from Live Activity
  useEffect(() => {
    if (!focusedTaskId) return;
    setSlice('all');
    setFilterAgent('all');
    setFilterStatus('all');
    setSearchQuery('');
    setExpandedTaskIds((prev) => ({ ...prev, [focusedTaskId]: true }));
    window.setTimeout(() => {
      taskRefs.current[focusedTaskId]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }, [focusedTaskId]);

  const counts = useMemo(() => {
    const active = tasks.filter(
      (t) => t.status === 'In Progress' || t.status === 'Queued',
    ).length;
    const approval = tasks.filter((t) => t.status === 'Awaiting Approval').length;
    const completed = tasks.filter(
      (t) => t.status === 'Completed' || t.status === 'Partially Completed',
    ).length;
    const failed = tasks.filter((t) => t.status === 'Failed').length;
    const reports = tasks.filter((t) => Boolean(t.reportMarkdown?.trim())).length;
    const sources = tasks.reduce((sum, t) => sum + t.sources.length, 0);
    const files = tasks.reduce(
      (sum, t) => sum + (t.table && t.table.rows.length > 0 ? 2 : 0) + (t.reportMarkdown ? 2 : 0),
      0,
    );
    return { active, approval, completed, failed, reports, sources, files };
  }, [tasks]);

  const allSources = useMemo(() => {
    const out: Array<{
      taskId: string;
      taskTitle: string;
      agentName: string;
      updatedAt: string;
      title: string;
      url: string;
      domain: string;
    }> = [];
    const q = searchQuery.trim().toLowerCase();
    for (const t of tasks) {
      if (filterAgent !== 'all' && t.agentId !== filterAgent) continue;
      for (const s of t.sources) {
        const safe = getSafeHref(s.url);
        if (!safe) continue;
        if (
          q &&
          !`${s.title} ${s.domain} ${t.agentName} ${t.title}`.toLowerCase().includes(q)
        ) {
          continue;
        }
        out.push({
          taskId: t.id,
          taskTitle: t.title,
          agentName: t.agentName,
          updatedAt: t.updatedAt,
          title: s.title,
          url: safe,
          domain: s.domain,
        });
      }
    }
    return out;
  }, [tasks, filterAgent, searchQuery]);

  const allDownloadableTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (filterAgent !== 'all' && t.agentId !== filterAgent) return false;
      const hasFile = Boolean((t.table && t.table.rows.length > 0) || t.reportMarkdown?.trim());
      if (!hasFile) return false;
      if (
        q &&
        !`${t.title} ${t.agentName} ${t.table?.title ?? ''}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, filterAgent, searchQuery]);

  const visibleTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (slice === 'active' && t.status !== 'In Progress' && t.status !== 'Queued') return false;
      if (slice === 'approval' && t.status !== 'Awaiting Approval') return false;
      if (
        slice === 'completed' &&
        t.status !== 'Completed' &&
        t.status !== 'Partially Completed'
      ) {
        return false;
      }
      if (slice === 'failed' && t.status !== 'Failed') return false;
      if (slice === 'reports' && !t.reportMarkdown?.trim()) return false;
      if (filterAgent !== 'all' && t.agentId !== filterAgent) return false;
      if (filterStatus !== 'all' && t.status !== filterStatus) return false;
      if (q) {
        const hay = `${t.title} ${t.agentName} ${t.prompt} ${t.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, slice, filterAgent, filterStatus, searchQuery]);

  const isExpanded = (task: MeetingTaskRecord, idx: number): boolean => {
    if (task.id in expandedTaskIds) return expandedTaskIds[task.id];
    return viewMode !== 'compact' && idx === 0;
  };

  const toggleExpand = (taskId: string, currentlyOpen: boolean) => {
    setExpandedTaskIds((prev) => ({ ...prev, [taskId]: !currentlyOpen }));
  };

  const handleCopyReport = async (task: MeetingTaskRecord) => {
    try {
      await navigator.clipboard.writeText(`${task.title}\n\n${task.reportMarkdown}`);
      setCopiedId(task.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === task.id ? null : prev)), 2000);
    } catch {
      // Clipboard may be restricted inside sandboxed iframes
    }
  };

  const headingTitle =
    viewMode === 'active'
      ? 'Active Tasks'
      : viewMode === 'completed'
        ? 'Completed Tasks'
        : viewMode === 'files'
          ? 'Generated Files & Downloads'
          : 'Results & Reports';

  const summaryTiles: Array<{
    id: CategorySlice;
    label: string;
    value: number;
    tone: string;
  }> = [
    { id: 'active', label: 'Active Tasks', value: counts.active, tone: 'text-[#86FFC8]' },
    { id: 'approval', label: 'Awaiting Approval', value: counts.approval, tone: 'text-amber-300' },
    { id: 'completed', label: 'Completed Tasks', value: counts.completed, tone: 'text-[#35E69A]' },
    { id: 'failed', label: 'Failed Tasks', value: counts.failed, tone: 'text-red-300' },
    { id: 'reports', label: 'Generated Reports', value: counts.reports, tone: 'text-[#35E69A]' },
    { id: 'sources', label: 'Research Sources', value: counts.sources, tone: 'text-[#86FFC8]' },
    { id: 'files', label: 'Downloadable Files', value: counts.files, tone: 'text-emerald-300' },
  ];

  const isCompact = viewMode === 'compact';

  return (
    <section
      aria-label={headingTitle}
      className={
        isCompact
          ? 'rounded-xl border border-[#1F3A2E] bg-[#070E0B] p-4 sm:p-5 space-y-4'
          : 'space-y-5'
      }
    >
      {/* Top Header + Highlighted Workspace Data Attachment Buttons */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3
              className={
                isCompact
                  ? 'text-base font-semibold text-white'
                  : 'text-lg font-semibold text-white'
              }
            >
              {headingTitle}
            </h3>
            <span aria-hidden="true" className="text-[#2D4D3E]">
              ·
            </span>
            <span className="text-xs font-mono tabular-nums text-[#86FFC8]">
              {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
            </span>
            <span aria-hidden="true" className="text-[#2D4D3E] hidden sm:inline">
              ·
            </span>
            <span className="text-xs text-[#9CA8A3] hidden sm:inline">
              Search {integrationStatus?.search.configured ? 'ready' : 'checking'} · Email{' '}
              {integrationStatus?.email.configured
                ? integrationStatus.email.providerLabel
                : 'unconfigured'}{' '}
              · Calling{' '}
              {integrationStatus?.calling.configured
                ? integrationStatus.calling.providerLabel
                : 'unconfigured'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            aria-label="Upload CSV dataset for Analytics"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadCsv(f);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white transition-all whitespace-nowrap shrink-0 shadow-[0_0_12px_rgba(53,230,154,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#35E69A]" />
            <span>{uploadedCsv ? 'Replace CSV' : 'Attach CSV'}</span>
          </button>

          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
            aria-label="Attach local video for Video Editor inspection"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onAttachVideo(f);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white transition-all whitespace-nowrap shrink-0 shadow-[0_0_12px_rgba(53,230,154,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
          >
            <Film className="w-4 h-4 text-[#86FFC8]" />
            <span>{attachedVideo ? 'Replace Video' : 'Inspect Video'}</span>
          </button>

          {!adminSignedIn ? (
            <button
              type="button"
              onClick={onAdminSignIn}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg border border-[#35E69A]/60 bg-[#0F2A1F] text-xs font-semibold text-white hover:bg-[#163D2D] hover:border-[#35E69A] transition-all whitespace-nowrap shrink-0 shadow-[0_0_14px_rgba(53,230,154,0.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
            >
              <LogIn className="w-4 h-4 text-[#35E69A]" />
              <span>Sync CRM Leads</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#35E69A] px-2 font-mono tabular-nums whitespace-nowrap">
              <Database className="w-4 h-4" />
              {crmLeadCount} leads · {crmFeedbackCount} reviews
            </span>
          )}
        </div>
      </div>

      {/* Active attached context files */}
      {(uploadedCsv || attachedVideo) && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {uploadedCsv && (
            <div className="inline-flex items-center gap-2 rounded-lg border border-[#35E69A]/45 bg-[#092117] px-3 py-2 text-[#D6F5E7]">
              <FileSpreadsheet className="w-4 h-4 text-[#35E69A] shrink-0" />
              <span className="truncate max-w-[280px]">
                CSV: <strong className="font-semibold">{uploadedCsv.fileName}</strong> (
                <span className="font-mono tabular-nums">
                  {uploadedCsv.rowCount} × {uploadedCsv.columnCount}
                </span>
                )
              </span>
              <button
                type="button"
                onClick={onClearCsv}
                aria-label="Remove attached CSV dataset"
                className="text-[#86FFC8] hover:text-white p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {attachedVideo && (
            <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-400/45 bg-[#092117] px-3 py-2 text-[#D6F5E7]">
              {attachedVideo.thumbnailDataUrl ? (
                <img
                  src={attachedVideo.thumbnailDataUrl}
                  alt="Video frame preview"
                  referrerPolicy="no-referrer"
                  className="w-9 h-6 rounded object-cover shrink-0"
                />
              ) : (
                <Film className="w-4 h-4 text-[#86FFC8] shrink-0" />
              )}
              <span className="truncate max-w-[320px]">
                Video (local): <strong className="font-semibold">{attachedVideo.fileName}</strong> ·{' '}
                <span className="font-mono tabular-nums">
                  {attachedVideo.width}×{attachedVideo.height} · {attachedVideo.durationSec}s
                </span>
              </span>
              <button
                type="button"
                onClick={onClearVideo}
                aria-label="Remove inspected video"
                className="text-[#86FFC8] hover:text-white p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Flat Hairline 7-Category Overview Strip (non-compact full dashboard views) */}
      {!isCompact && (
        <div className="rounded-xl border border-[#1F3A2E] bg-[#070E0B] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-[#1D352B] overflow-hidden">
          {summaryTiles.map((tile) => {
            const active = slice === tile.id;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => setSlice((prev) => (prev === tile.id ? 'all' : tile.id))}
                aria-pressed={active}
                className={`text-left px-4 py-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#35E69A] ${
                  active ? 'bg-[#0E2B1E] ring-1 ring-inset ring-[#35E69A]/70' : 'hover:bg-[#0B1712]'
                }`}
              >
                <div className="text-xs text-[#C4D6CE] truncate">{tile.label}</div>
                <div
                  className={`mt-1 text-xl font-semibold font-mono tabular-nums ${
                    tile.value > 0 ? tile.tone : 'text-[#7E9289]'
                  }`}
                >
                  {tile.value}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Search & Filter Toolbar */}
      {tasks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-[#35E69A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks, reports, sources..."
                aria-label="Search tasks and reports"
                className="w-full h-10 pl-9 pr-3 bg-[#050A08] border border-[#2A4C3D] focus:border-[#35E69A] focus:outline-none rounded-lg text-xs text-white placeholder:text-[#7E9289]"
              />
            </div>

            <select
              aria-label="Filter tasks by agent"
              value={filterAgent}
              onChange={(e) => setFilterAgent(e.target.value as 'all' | MeetingAgentId)}
              className="h-10 bg-[#0B1B14] border border-[#35E69A]/40 rounded-lg px-3 text-xs font-medium text-[#E8FFF4] focus:outline-none focus:border-[#35E69A]"
            >
              <option value="all">All agents</option>
              {MEETING_AGENTS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>

            {slice !== 'files' && slice !== 'sources' && (
              <select
                aria-label="Filter tasks by status"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as 'all' | TaskStatus)}
                className="h-10 bg-[#0B1B14] border border-[#35E69A]/40 rounded-lg px-3 text-xs font-medium text-[#E8FFF4] focus:outline-none focus:border-[#35E69A]"
              >
                <option value="all">All statuses</option>
                <option value="Queued">Queued</option>
                <option value="In Progress">In Progress</option>
                <option value="Awaiting Approval">Awaiting Approval</option>
                <option value="Completed">Completed</option>
                <option value="Partially Completed">Partially Completed</option>
                <option value="Failed">Failed</option>
              </select>
            )}
          </div>

          {(slice !== 'all' || filterAgent !== 'all' || filterStatus !== 'all' || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setSlice('all');
                setFilterAgent('all');
                setFilterStatus('all');
                setSearchQuery('');
              }}
              className="px-3.5 h-9 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white whitespace-nowrap"
            >
              Show all tasks
            </button>
          )}
        </div>
      )}

      {/* Dedicated View: Generated Files */}
      {slice === 'files' ? (
        allDownloadableTasks.length === 0 ? (
          <div className="rounded-xl border border-[#1F3A2E] bg-[#070E0B] px-6 py-10 text-center">
            <FileSpreadsheet className="w-7 h-7 text-[#35E69A] mx-auto mb-3" />
            <p className="text-sm font-semibold text-white">No downloadable files generated yet</p>
            <p className="text-xs text-[#C4D6CE] mt-1.5 max-w-md mx-auto leading-relaxed">
              Ask Lead Gen, Analytics, or Researcher to produce a table or report. Ready-to-export
              CSV, Excel (.xls), Markdown (.md), and JSON files appear here automatically.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-[#1F3A2E] bg-[#070E0B] overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#1D352B] bg-[#050A08] text-xs text-[#C4D6CE]">
                  <th className="px-4 py-3 font-semibold">Deliverable</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Agent</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">Rows</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Updated</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Download
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A3026]">
                {allDownloadableTasks.map((task) => (
                  <tr key={task.id} className="hover:bg-[#0B1712] transition-colors">
                    <td className="px-4 py-3.5 text-white font-medium max-w-md">
                      <div className="truncate">{task.table?.title || task.title}</div>
                      <div className="text-xs text-[#9CA8A3] truncate mt-0.5">{task.title}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#D6F5E7] whitespace-nowrap">
                      {task.agentName}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-mono tabular-nums text-[#D6F5E7] text-right whitespace-nowrap">
                      {task.table ? task.table.rows.length : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-mono tabular-nums text-[#88A397] whitespace-nowrap">
                      {task.updatedAt}
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {task.table && task.table.rows.length > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => downloadTableAsCsv(task.table!)}
                              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-white hover:bg-[#143628] hover:border-[#35E69A] transition-colors"
                            >
                              <Download className="w-3.5 h-3.5 text-[#35E69A]" />
                              <span>CSV</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadTableAsExcel(task.table!, task.agentName)}
                              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-[#35E69A] text-black text-xs font-bold hover:bg-[#28CC86] transition-colors"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              <span>Excel</span>
                            </button>
                          </>
                        )}
                        {task.reportMarkdown && (
                          <>
                            <button
                              type="button"
                              onClick={() => downloadTaskReportMarkdown(task)}
                              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-[#35E69A]/45 bg-[#0B1D15] text-xs font-medium text-[#E8FFF4] hover:border-[#35E69A] hover:text-white transition-colors"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#35E69A]" />
                              <span>.md</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadTaskReportJson(task)}
                              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-[#35E69A]/45 bg-[#0B1D15] text-xs font-medium text-[#E8FFF4] hover:border-[#35E69A] hover:text-white transition-colors"
                            >
                              <Download className="w-3.5 h-3.5 text-[#35E69A]" />
                              <span>.json</span>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : slice === 'sources' ? (
        /* Dedicated View: Verified Research Sources */
        allSources.length === 0 ? (
          <div className="rounded-xl border border-[#1F3A2E] bg-[#070E0B] px-6 py-10 text-center">
            <Globe className="w-7 h-7 text-[#35E69A] mx-auto mb-3" />
            <p className="text-sm font-semibold text-white">No verified research sources yet</p>
            <p className="text-xs text-[#C4D6CE] mt-1.5 max-w-md mx-auto leading-relaxed">
              Verified http/https links returned by live web search grounding appear here with their
              originating agent and task.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-[#1F3A2E] bg-[#070E0B] divide-y divide-[#1A3026] overflow-hidden">
            {allSources.map((src, idx) => (
              <a
                key={`${src.url}-${idx}`}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#0B1712] transition-colors min-w-0"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-medium text-white truncate">{src.title}</div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#9CA8A3]">
                    <span className="font-mono text-[#35E69A] truncate">{src.domain}</span>
                    <span aria-hidden="true" className="text-[#2D4D3E]">
                      ·
                    </span>
                    <span>{src.agentName}</span>
                    <span aria-hidden="true" className="text-[#2D4D3E]">
                      ·
                    </span>
                    <span className="truncate">{src.taskTitle}</span>
                    <span aria-hidden="true" className="text-[#2D4D3E]">
                      ·
                    </span>
                    <span className="font-mono tabular-nums">{src.updatedAt}</span>
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-[#35E69A] shrink-0" />
              </a>
            ))}
          </div>
        )
      ) : visibleTasks.length === 0 ? (
        <div className="rounded-xl border border-[#1F3A2E] bg-[#070E0B] px-6 py-10 text-center">
          <p className="text-sm font-semibold text-white">
            {tasks.length === 0 ? 'No tasks executed yet' : 'No tasks match your current filters'}
          </p>
          <p className="text-xs text-[#C4D6CE] mt-1.5 max-w-xl mx-auto leading-relaxed">
            Assign any task by voice or text—such as “Hey Researcher, find current AI automation
            trends”, “Hey Lead Gen, find real dental clinics in Austin”, or “Hey Email Expert, check
            my emails and give me today’s report.” Full reports, verified sources, charts, and
            CSV/Excel downloads appear here.
          </p>
        </div>
      ) : (
        /* Expandable Task Cards */
        <div className="space-y-3">
          {visibleTasks.map((task, idx) => {
            const def = MEETING_AGENT_MAP[task.agentId];
            const style = getStatusStyle(task.status);
            const open = isExpanded(task, idx);
            const maxChartVal =
              task.chart && task.chart.items.length > 0
                ? Math.max(...task.chart.items.map((i) => Math.abs(i.value)), 1)
                : 1;

            return (
              <article
                key={task.id}
                ref={(el) => {
                  taskRefs.current[task.id] = el;
                }}
                className={`rounded-xl border bg-[#070E0B] overflow-hidden transition-colors ${
                  focusedTaskId === task.id ? 'border-[#35E69A]' : style.borderClass
                }`}
              >
                {/* Task Summary Header */}
                <div className="px-4 sm:px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[#0B1712] transition-colors">
                  <button
                    type="button"
                    onClick={() => toggleExpand(task.id, open)}
                    aria-expanded={open}
                    className="flex items-start gap-3.5 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A] rounded-lg"
                  >
                    <AgentAvatar
                      agentId={task.agentId}
                      initials={def.initials}
                      state={task.status === 'In Progress' ? 'processing' : 'online'}
                      size="sm"
                      avatarUrl={profileImages[task.agentId]}
                      agentName={task.agentName}
                    />
                    <div className="min-w-0">
                      <h4 className="text-[15px] font-semibold text-white truncate">
                        {task.title}
                      </h4>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#9CA8A3] mt-0.5">
                        <span className="text-[#D6F5E7] font-medium">{task.agentName}</span>
                        <span aria-hidden="true" className="text-[#2D4D3E]">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">{task.updatedAt}</span>
                        {task.sources.length > 0 && (
                          <>
                            <span aria-hidden="true" className="text-[#2D4D3E]">
                              ·
                            </span>
                            <span className="font-mono tabular-nums text-[#86FFC8]">
                              {task.sources.length}{' '}
                              {task.sources.length === 1 ? 'source' : 'sources'}
                            </span>
                          </>
                        )}
                        {task.table && (
                          <>
                            <span aria-hidden="true" className="text-[#2D4D3E]">
                              ·
                            </span>
                            <span className="font-mono tabular-nums text-[#35E69A]">
                              {task.table.rows.length} rows
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-2.5 pl-12 md:pl-0 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${style.textClass}`}
                    >
                      {style.icon}
                      <span>{task.status}</span>
                    </span>

                    {task.table && task.table.rows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => downloadTableAsCsv(task.table!)}
                        title="Download table as CSV"
                        className="inline-flex items-center gap-1 px-3 h-8 rounded-lg border border-[#35E69A]/55 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:border-[#35E69A] hover:bg-[#143628] transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 text-[#35E69A]" />
                        <span>CSV</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleExpand(task.id, open)}
                      aria-expanded={open}
                      className="inline-flex items-center gap-1 px-3 h-8 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-white hover:border-[#35E69A] hover:bg-[#143628] transition-colors whitespace-nowrap"
                    >
                      <span>{open ? 'Hide' : 'View Result'}</span>
                      {open ? (
                        <ChevronUp className="w-3.5 h-3.5 text-[#35E69A]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[#35E69A]" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expanded Task Body */}
                {open && (
                  <div className="px-4 sm:px-5 pb-5 pt-4 border-t border-[#1D352B] space-y-5 bg-[#050A08]">
                    {/* Honest limitation or error notice */}
                    {(task.limitationNote || task.errorMessage) && (
                      <div
                        className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed flex items-start gap-2.5 ${
                          task.status === 'Failed'
                            ? 'bg-red-500/10 border-red-500/40 text-red-200'
                            : 'bg-amber-500/10 border-amber-400/40 text-amber-100'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{task.errorMessage || task.limitationNote}</span>
                      </div>
                    )}

                    {/* Instruction + Executive Summary */}
                    <div className="space-y-1.5">
                      <p className="text-xs text-[#9CA8A3]">
                        Instruction: <span className="text-[#D6F5E7]">“{task.prompt}”</span>
                      </p>
                      {task.summary && (
                        <p className="text-sm text-white leading-relaxed">{task.summary}</p>
                      )}
                    </div>

                    {/* Explicit Approval Cards */}
                    {task.pendingApprovals && task.pendingApprovals.length > 0 && (
                      <div className="space-y-3">
                        {task.pendingApprovals.map((apr) => (
                          <ApprovalCard
                            key={apr.id}
                            taskId={task.id}
                            action={apr}
                            adminEmailMasked={integrationStatus?.email.adminEmailMasked}
                            onApproveEmail={onApproveEmail}
                            onApproveCall={onApproveCall}
                            onReject={onRejectApproval}
                          />
                        ))}
                      </div>
                    )}

                    {/* Key Findings */}
                    {task.findings.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <h5 className="text-xs font-semibold text-[#86FFC8]">Key Findings</h5>
                        <ul className="space-y-1.5">
                          {task.findings.map((finding, fIdx) => (
                            <li
                              key={fIdx}
                              className="flex items-start gap-2.5 text-sm text-[#E6F2EC] leading-relaxed"
                            >
                              <span
                                aria-hidden="true"
                                className="text-[#35E69A] font-mono tabular-nums text-xs mt-1 shrink-0"
                              >
                                {fIdx + 1}.
                              </span>
                              <span>{finding}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Pure SVG Verified Bar Chart (zero inline styles, Mevro green tones) */}
                    {task.chart && task.chart.items.length >= 2 && (
                      <div className="rounded-xl border border-[#1F3A2E] bg-[#030705] p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white">
                            {task.chart.title}
                          </span>
                          {task.chart.unit && (
                            <span className="text-xs font-mono text-[#9CA8A3]">
                              Unit: {task.chart.unit}
                            </span>
                          )}
                        </div>
                        <div className="space-y-2.5">
                          {task.chart.items.map((item, cIdx) => {
                            const pct = Math.max(
                              4,
                              Math.min(100, Math.round((Math.abs(item.value) / maxChartVal) * 100)),
                            );
                            const barFill = cIdx % 2 === 0 ? '#35E69A' : '#10B981';
                            return (
                              <div key={`${item.label}-${cIdx}`} className="space-y-1">
                                <div className="flex items-center justify-between gap-3 text-xs">
                                  <span className="text-[#D6F5E7] truncate">{item.label}</span>
                                  <span className="font-mono tabular-nums text-[#35E69A] shrink-0">
                                    {item.value.toLocaleString()}
                                    {task.chart?.unit ? ` ${task.chart.unit}` : ''}
                                  </span>
                                </div>
                                <svg
                                  viewBox="0 0 100 6"
                                  preserveAspectRatio="none"
                                  aria-hidden="true"
                                  className="h-2.5 w-full rounded overflow-hidden block"
                                >
                                  <rect x="0" y="0" width="100" height="6" fill="#13251D" />
                                  <rect x="0" y="0" width={pct} height="6" rx="1.5" fill={barFill} />
                                </svg>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Structured Table + Highlighted CSV & Excel Exports */}
                    {task.table && task.table.rows.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5 className="text-sm font-semibold text-white">
                            {task.table.title}{' '}
                            <span className="font-mono tabular-nums text-xs font-normal text-[#9CA8A3]">
                              ({task.table.rows.length} rows)
                            </span>
                          </h5>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => downloadTableAsCsv(task.table!)}
                              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-[#35E69A]/55 bg-[#0D231A] text-xs font-semibold text-white hover:bg-[#143628] hover:border-[#35E69A] transition-colors whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5 text-[#35E69A]" />
                              <span>CSV</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadTableAsExcel(task.table!, task.agentName)}
                              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg bg-[#35E69A] text-black text-xs font-bold hover:bg-[#28CC86] transition-colors whitespace-nowrap shadow-[0_0_14px_rgba(53,230,154,0.22)]"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              <span>Excel (.xls)</span>
                            </button>
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-lg border border-[#1F3A2E] bg-[#030705]">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-[#1D352B] bg-[#0A1812] text-[#D6F5E7]">
                                {task.table.columns.map((col, colIdx) => {
                                  const allNumeric =
                                    task.table!.rows.length > 0 &&
                                    task.table!.rows.every((r) => isNumericCell(r[colIdx] ?? ''));
                                  return (
                                    <th
                                      key={colIdx}
                                      className={`px-3.5 py-2.5 font-semibold whitespace-nowrap ${
                                        allNumeric ? 'text-right' : 'text-left'
                                      }`}
                                    >
                                      {col}
                                    </th>
                                  );
                                })}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#162920]">
                              {task.table.rows.map((row, rIdx) => (
                                <tr key={rIdx} className="hover:bg-[#0B1712] transition-colors">
                                  {task.table!.columns.map((_, cIdx) => {
                                    const cell = row[cIdx] ?? '';
                                    const safeLink = /^https?:\/\//i.test(cell.trim())
                                      ? getSafeHref(cell.trim())
                                      : null;
                                    const numeric = isNumericCell(cell);
                                    return (
                                      <td
                                        key={cIdx}
                                        className={`px-3.5 py-2.5 text-[#E6F2EC] align-top max-w-[280px] break-words ${
                                          numeric ? 'text-right font-mono tabular-nums' : ''
                                        }`}
                                      >
                                        {safeLink ? (
                                          <a
                                            href={safeLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[#35E69A] hover:text-[#86FFC8] hover:underline inline-flex items-center gap-1 break-all"
                                          >
                                            <span>{cell}</span>
                                            <ExternalLink className="w-3 h-3 shrink-0" />
                                          </a>
                                        ) : (
                                          cell
                                        )}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Max Delegation Actions */}
                    {task.delegations && task.delegations.length > 0 && (
                      <div className="space-y-2.5">
                        <h5 className="text-xs font-semibold text-[#86FFC8]">
                          Recommended Task Assignments
                        </h5>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {task.delegations.map((del, dIdx) => (
                            <div
                              key={`${del.targetAgentId}-${dIdx}`}
                              className="rounded-lg border border-[#1F3A2E] bg-[#070E0B] p-3.5 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-white">
                                  {del.targetAgentName}
                                </div>
                                <p className="text-xs text-[#C4D6CE] truncate mt-0.5">
                                  {del.rationale || del.prompt}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => onRunDelegation(del.prompt)}
                                className="inline-flex items-center gap-1 px-3.5 h-9 rounded-lg bg-[#35E69A] text-black text-xs font-bold hover:bg-[#28CC86] transition-colors whitespace-nowrap shrink-0"
                              >
                                <span>Run</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Full Deliverable Report */}
                    {task.reportMarkdown && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5 className="text-xs font-semibold text-[#86FFC8]">
                            Full Report / Deliverable
                          </h5>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleCopyReport(task)}
                              className="inline-flex items-center gap-1 px-3 h-8 rounded-lg border border-[#35E69A]/45 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:border-[#35E69A] hover:text-white whitespace-nowrap"
                            >
                              {copiedId === task.id ? (
                                <Check className="w-3.5 h-3.5 text-[#35E69A]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5 text-[#35E69A]" />
                              )}
                              <span>{copiedId === task.id ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadTaskReportMarkdown(task)}
                              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-[#35E69A]/45 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:border-[#35E69A] hover:text-white whitespace-nowrap"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#35E69A]" />
                              <span>.md</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadTaskReportJson(task)}
                              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-[#35E69A]/45 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:border-[#35E69A] hover:text-white whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5 text-[#35E69A]" />
                              <span>.json</span>
                            </button>
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#1F3A2E] bg-[#030705] p-4 max-h-80 overflow-y-auto space-y-1">
                          {renderSafeReportBlocks(task.reportMarkdown)}
                        </div>
                      </div>
                    )}

                    {/* Verified Grounding Sources */}
                    {(task.sources.length > 0 || task.searchQueries.length > 0) && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#D6F5E7]">
                          <Search className="w-3.5 h-3.5 text-[#35E69A] shrink-0" />
                          <span className="font-semibold">
                            Verified Research Sources ({task.sources.length})
                          </span>
                          {task.searchQueries.length > 0 && (
                            <span className="text-[#9CA8A3] truncate">
                              · Queries: {task.searchQueries.join(', ')}
                            </span>
                          )}
                        </div>
                        {task.sources.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {task.sources.map((src, sIdx) => {
                              const safeHref = getSafeHref(src.url);
                              if (!safeHref) return null;
                              return (
                                <a
                                  key={`${safeHref}-${sIdx}`}
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-lg border border-[#1F3A2E] bg-[#030705] px-3.5 py-2.5 flex items-center justify-between gap-2 hover:border-[#35E69A]/70 transition-colors min-w-0"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-medium text-white truncate">
                                      {src.title}
                                    </div>
                                    <div className="text-xs font-mono text-[#88A397] truncate mt-0.5">
                                      {src.domain}
                                    </div>
                                  </div>
                                  <ExternalLink className="w-3.5 h-3.5 text-[#35E69A] shrink-0" />
                                </a>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Execution Log */}
                    {task.executionSteps.length > 0 && (
                      <div className="pt-3 border-t border-[#1A3026] space-y-1.5">
                        <span className="text-xs font-semibold text-[#9CA8A3] block">
                          Execution Log
                        </span>
                        <div className="space-y-1">
                          {task.executionSteps.map((step, stIdx) => (
                            <div
                              key={stIdx}
                              className="flex items-start gap-2.5 text-xs text-[#C4D6CE]"
                            >
                              <span className="font-mono tabular-nums text-[#88A397] shrink-0">
                                {step.time}
                              </span>
                              <span>{step.detail}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
