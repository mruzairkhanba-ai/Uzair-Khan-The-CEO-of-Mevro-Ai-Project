import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  ImagePlus,
  Loader2,
  Mic,
  PauseCircle,
  PowerOff,
  Volume2,
} from 'lucide-react';
import type { AgentState, MeetingAgentDefinition, TaskStatus } from '../types';
import { AgentAvatar } from './AgentAvatar';

interface AgentCardProps {
  agent: MeetingAgentDefinition;
  state: AgentState;
  enabled: boolean;
  selected: boolean;
  messageCount: number;
  voiceName: string;
  avatarUrl?: string;
  latestTaskStatus?: TaskStatus;
  onSelect: (agentId: MeetingAgentDefinition['id']) => void;
  onEditPhoto?: (agentId: MeetingAgentDefinition['id']) => void;
}

function getStateMeta(state: AgentState, enabled: boolean): {
  label: string;
  textClass: string;
  icon: React.ReactNode;
} {
  if (!enabled) {
    return {
      label: 'Disabled',
      textClass: 'text-[#7E9289]',
      icon: <PowerOff className="w-3.5 h-3.5 shrink-0 text-[#667870]" />,
    };
  }
  switch (state) {
    case 'speaking':
      return {
        label: 'Speaking',
        textClass: 'text-[#35E69A]',
        icon: <Volume2 className="w-3.5 h-3.5 shrink-0 text-[#35E69A]" />,
      };
    case 'processing':
      return {
        label: 'Processing',
        textClass: 'text-[#86FFC8]',
        icon: <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[#86FFC8]" />,
      };
    case 'listening':
      return {
        label: 'Listening',
        textClass: 'text-[#D6F5E7]',
        icon: <Mic className="w-3.5 h-3.5 shrink-0 text-[#35E69A]" />,
      };
    case 'interrupted':
      return {
        label: 'Paused',
        textClass: 'text-amber-300',
        icon: <PauseCircle className="w-3.5 h-3.5 shrink-0 text-amber-300" />,
      };
    case 'online':
      return {
        label: 'Online',
        textClass: 'text-[#35E69A]',
        icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#35E69A]" />,
      };
    case 'offline':
    default:
      return {
        label: 'Standby',
        textClass: 'text-[#B5C7BF]',
        icon: <Circle className="w-3 h-3 shrink-0 text-[#35E69A]/50" />,
      };
  }
}

export const AgentCard: React.FC<AgentCardProps> = ({
  agent,
  state,
  enabled,
  selected,
  messageCount,
  voiceName,
  avatarUrl,
  latestTaskStatus,
  onSelect,
  onEditPhoto,
}) => {
  const effectiveState: AgentState = enabled ? state : 'offline';
  const meta = getStateMeta(effectiveState, enabled);
  const isSpeaking = effectiveState === 'speaking';
  const isProcessing = effectiveState === 'processing';
  const needsApproval = latestTaskStatus === 'Awaiting Approval';

  return (
    <div
      className={`group relative rounded-xl border transition-all duration-200 flex flex-col justify-between min-h-[196px] ${
        isSpeaking
          ? 'bg-[#082016] border-[#35E69A] shadow-[0_0_28px_rgba(53,230,154,0.28)]'
          : isProcessing
            ? 'bg-[#081C14] border-[#86FFC8]/80 shadow-[0_0_22px_rgba(53,230,154,0.18)]'
            : needsApproval
              ? 'bg-[#171308] border-amber-400/70'
              : selected
                ? 'bg-[#0B2218] border-[#35E69A] shadow-[0_0_18px_rgba(53,230,154,0.2)]'
                : enabled
                  ? 'bg-[#080F0C] border-[#1F3A2E] hover:border-[#35E69A]/70 hover:bg-[#0C1813]'
                  : 'bg-[#050807] border-white/[0.08] opacity-65 hover:opacity-90'
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(agent.id)}
        aria-pressed={selected}
        aria-label={`${agent.name}, ${agent.shortRole}, status ${meta.label}`}
        className="w-full h-full text-left p-4 flex flex-col justify-between gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
      >
        {/* Top unboxed status line (icon + explicit label, never color alone) */}
        <div className="flex items-center justify-between gap-2 w-full pr-7">
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium truncate ${meta.textClass}`}
          >
            {meta.icon}
            <span>{meta.label}</span>
          </span>
          {needsApproval ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300 shrink-0">
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Approval</span>
            </span>
          ) : selected && !isSpeaking && !isProcessing ? (
            <span className="text-xs font-semibold text-[#35E69A] shrink-0">Selected</span>
          ) : null}
        </div>

        {/* Center circular portrait + active voice waveform */}
        <div className="flex flex-col items-center justify-center gap-2 my-1">
          <AgentAvatar
            agentId={agent.id}
            initials={agent.initials}
            state={effectiveState}
            size="lg"
            avatarUrl={avatarUrl}
            agentName={agent.name}
          />
          <div className="h-4 flex items-end justify-center gap-1" aria-hidden="true">
            {isSpeaking ? (
              <>
                <span className="w-1 bg-[#35E69A] rounded-full animate-[meetingBar_0.55s_ease-in-out_infinite] h-2" />
                <span className="w-1 bg-[#86FFC8] rounded-full animate-[meetingBar_0.42s_ease-in-out_infinite_0.1s] h-4" />
                <span className="w-1 bg-[#35E69A] rounded-full animate-[meetingBar_0.62s_ease-in-out_infinite_0.2s] h-2" />
                <span className="w-1 bg-emerald-400 rounded-full animate-[meetingBar_0.48s_ease-in-out_infinite_0.08s] h-3.5" />
                <span className="w-1 bg-[#86FFC8] rounded-full animate-[meetingBar_0.58s_ease-in-out_infinite_0.18s] h-2.5" />
              </>
            ) : isProcessing ? (
              <span className="text-xs text-[#86FFC8] truncate max-w-[160px]">
                Running task...
              </span>
            ) : (
              <span className="text-xs text-[#88A397] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity truncate max-w-[160px]">
                “{agent.primaryActivation}”
              </span>
            )}
          </div>
        </div>

        {/* Bottom identity, role, voice metadata */}
        <div className="w-full min-w-0 pt-2 border-t border-[#1D352B]">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[15px] font-semibold text-white truncate tracking-tight">
              {agent.name}
            </h4>
            {messageCount > 0 && (
              <span className="text-xs font-mono text-[#86FFC8] tabular-nums shrink-0">
                {messageCount}
              </span>
            )}
          </div>
          <p className="text-xs text-[#C4D6CE] truncate mt-0.5">{agent.shortRole}</p>
          <p className="text-xs text-[#88A397] font-mono truncate mt-0.5">{voiceName}</p>
        </div>
      </button>

      {/* High-visibility quick photo edit button */}
      {onEditPhoto && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEditPhoto(agent.id);
          }}
          title={avatarUrl ? `Change photo for ${agent.name}` : `Upload photo for ${agent.name}`}
          aria-label={
            avatarUrl ? `Change photo for ${agent.name}` : `Upload photo for ${agent.name}`
          }
          className="absolute top-3 right-3 w-7 h-7 rounded-lg bg-[#0D241B] border border-[#35E69A]/50 text-[#35E69A] hover:bg-[#35E69A] hover:text-black inline-flex items-center justify-center opacity-80 group-hover:opacity-100 focus-visible:opacity-100 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
        >
          <ImagePlus className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
