import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { MEETING_AGENT_MAP } from '../agentRegistry';
import type {
  AgentProfileImageMap,
  MeetingAgentId,
  MeetingTaskRecord,
  TaskStatus,
} from '../types';
import { AgentAvatar } from './AgentAvatar';

interface AgentActivityPanelProps {
  tasks: MeetingTaskRecord[];
  activeProcessingId: MeetingAgentId | null;
  profileImages: AgentProfileImageMap;
  onViewTaskResult: (taskId: string) => void;
  onViewAllResults: () => void;
  onRunStarterTask: (prompt: string) => void;
}

const STARTER_TASKS: Array<{ label: string; agent: string; prompt: string }> = [
  {
    label: 'AI automation trends',
    agent: 'Researcher',
    prompt: 'Hey Researcher, search for the latest AI automation trends for small businesses.',
  },
  {
    label: 'Austin dental clinics list',
    agent: 'Lead Gen',
    prompt: 'Hey Lead Gen, find real dental clinics in Austin Texas and prepare a lead list.',
  },
  {
    label: 'Today’s email report',
    agent: 'Email Expert',
    prompt: 'Hey Email Expert, check my emails and give me today’s report.',
  },
  {
    label: 'Sales cold-call script',
    agent: 'Sales Team',
    prompt: 'Hey Sales Agent, prepare a sales strategy and cold-call script for service businesses.',
  },
];

function getActivityStatusMeta(status: TaskStatus): {
  textClass: string;
  icon: React.ReactNode;
} {
  switch (status) {
    case 'In Progress':
      return {
        textClass: 'text-[#86FFC8]',
        icon: <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#35E69A]" />,
      };
    case 'Queued':
      return {
        textClass: 'text-[#B5C7BF]',
        icon: <Clock className="w-3.5 h-3.5 shrink-0 text-[#88A397]" />,
      };
    case 'Awaiting Approval':
      return {
        textClass: 'text-amber-300',
        icon: <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-300" />,
      };
    case 'Completed':
      return {
        textClass: 'text-[#35E69A]',
        icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#35E69A]" />,
      };
    case 'Partially Completed':
      return {
        textClass: 'text-amber-200',
        icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-300" />,
      };
    case 'Failed':
      return {
        textClass: 'text-red-300',
        icon: <XCircle className="w-3.5 h-3.5 shrink-0 text-red-400" />,
      };
  }
}

export const AgentActivityPanel: React.FC<AgentActivityPanelProps> = ({
  tasks,
  activeProcessingId,
  profileImages,
  onViewTaskResult,
  onViewAllResults,
  onRunStarterTask,
}) => {
  const recentTasks = tasks.slice(0, 6);
  const runningCount = tasks.filter(
    (t) => t.status === 'In Progress' || t.status === 'Queued',
  ).length;
  const approvalCount = tasks.filter((t) => t.status === 'Awaiting Approval').length;
  const completedCount = tasks.filter(
    (t) => t.status === 'Completed' || t.status === 'Partially Completed',
  ).length;

  return (
    <section
      aria-label="Live Agent Activity"
      className="rounded-xl border border-[#1F3A2E] bg-[#070E0B] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#1D352B] bg-[#060B09] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <Activity className="w-4 h-4 text-[#35E69A] shrink-0" />
          <h4 className="text-sm font-semibold text-white">Live Agent Activity</h4>
          <span aria-hidden="true" className="text-[#2D4D3E]">
            ·
          </span>
          <span className="text-xs text-[#C4D6CE] font-mono tabular-nums">
            {runningCount > 0
              ? `${runningCount} active`
              : activeProcessingId
                ? `${MEETING_AGENT_MAP[activeProcessingId].name} working`
                : 'Idle'}
          </span>
          {approvalCount > 0 && (
            <>
              <span aria-hidden="true" className="text-[#2D4D3E]">
                ·
              </span>
              <span className="text-xs text-amber-300 font-mono tabular-nums">
                {approvalCount} awaiting approval
              </span>
            </>
          )}
          {completedCount > 0 && (
            <>
              <span aria-hidden="true" className="text-[#2D4D3E]">
                ·
              </span>
              <span className="text-xs text-[#9CA8A3] font-mono tabular-nums">
                {completedCount} finished
              </span>
            </>
          )}
        </div>

        {tasks.length > 0 && (
          <button
            type="button"
            onClick={onViewAllResults}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg border border-[#35E69A]/60 bg-[#0D241B] text-xs font-semibold text-[#E8FFF4] hover:bg-[#133628] hover:border-[#35E69A] hover:text-white transition-all whitespace-nowrap shrink-0 shadow-[0_0_12px_rgba(53,230,154,0.14)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
          >
            <span>Open Results Dashboard</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#35E69A]" />
          </button>
        )}
      </div>

      {/* Genuine live feed or highlighted idle starter prompt buttons */}
      {recentTasks.length === 0 ? (
        <div className="px-4 sm:px-5 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <p className="text-sm font-semibold text-white">No agent tasks running yet</p>
            <p className="text-xs text-[#C4D6CE] leading-relaxed">
              Speak a command like “Hey Researcher, …” or select a quick starter task. Real
              execution status, verified sources, spreadsheets, and reports appear here as agents
              work.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {STARTER_TASKS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => onRunStarterTask(item.prompt)}
                className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-lg border border-[#35E69A]/50 bg-[#0D231A] text-xs font-semibold text-[#E8FFF4] hover:bg-[#143628] hover:border-[#35E69A] hover:text-white transition-all whitespace-nowrap shrink-0 shadow-[0_0_12px_rgba(53,230,154,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
              >
                <span className="text-[#35E69A]">{item.agent}</span>
                <span aria-hidden="true" className="text-[#35E69A]/45">
                  ·
                </span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="divide-y divide-[#1A3026]">
          {recentTasks.map((task) => {
            const def = MEETING_AGENT_MAP[task.agentId];
            const meta = getActivityStatusMeta(task.status);
            const latestStep =
              task.executionSteps.length > 0
                ? task.executionSteps[task.executionSteps.length - 1]
                : null;
            return (
              <div
                key={task.id}
                className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#0B1712] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <AgentAvatar
                    agentId={task.agentId}
                    initials={def.initials}
                    state={task.status === 'In Progress' ? 'processing' : 'online'}
                    size="sm"
                    avatarUrl={profileImages[task.agentId]}
                    agentName={task.agentName}
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm text-white truncate">
                      <span className="font-semibold">{task.agentName}</span>
                      <span className="text-[#35E69A]/50 mx-1.5">—</span>
                      <span className="text-[#E6F2EC]">{task.title}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#9CA8A3]">
                      <span className="font-mono tabular-nums text-[#C4D6CE]">
                        {task.updatedAt}
                      </span>
                      {latestStep && (
                        <>
                          <span aria-hidden="true" className="text-[#2D4D3E]">
                            ·
                          </span>
                          <span className="truncate max-w-md text-[#C4D6CE]">
                            {latestStep.detail}
                          </span>
                        </>
                      )}
                      {task.sources.length > 0 && (
                        <>
                          <span aria-hidden="true" className="text-[#2D4D3E]">
                            ·
                          </span>
                          <span className="font-mono tabular-nums text-[#86FFC8]">
                            {task.sources.length} {task.sources.length === 1 ? 'source' : 'sources'}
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
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 pl-12 sm:pl-0 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.textClass}`}
                  >
                    {meta.icon}
                    <span>{task.status}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onViewTaskResult(task.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg border border-[#35E69A]/55 bg-[#0D241B] text-xs font-semibold text-[#E8FFF4] hover:bg-[#14382A] hover:border-[#35E69A] hover:text-white transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
                  >
                    <span>View Results</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#35E69A]" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
