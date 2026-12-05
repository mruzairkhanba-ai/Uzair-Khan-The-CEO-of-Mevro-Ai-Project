import React from 'react';
import {
  BarChart3,
  Clapperboard,
  Compass,
  Headphones,
  LayoutGrid,
  Mail,
  PenTool,
  Search,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { AgentState, MeetingAgentId } from '../types';

interface AgentAvatarProps {
  agentId: MeetingAgentId;
  initials: string;
  state: AgentState;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  avatarUrl?: string;
  agentName?: string;
}

const AVATAR_STYLES: Record<
  MeetingAgentId,
  { ring: string; bg: string; text: string; iconColor: string }
> = {
  max: {
    ring: 'border-[#35E69A]/70',
    bg: 'bg-gradient-to-br from-[#0F3223] via-[#091D15] to-[#040806]',
    text: 'text-[#86FFC8]',
    iconColor: 'text-[#35E69A]',
  },
  researcher: {
    ring: 'border-[#35E69A]/55',
    bg: 'bg-gradient-to-br from-[#0D2E20] via-[#081B13] to-[#040806]',
    text: 'text-[#A7FFDA]',
    iconColor: 'text-[#35E69A]',
  },
  'lead-gen': {
    ring: 'border-emerald-400/55',
    bg: 'bg-gradient-to-br from-[#0C2F21] via-[#081C14] to-[#040806]',
    text: 'text-emerald-100',
    iconColor: 'text-[#35E69A]',
  },
  copywriter: {
    ring: 'border-[#35E69A]/55',
    bg: 'bg-gradient-to-br from-[#0E2C1F] via-[#081A12] to-[#040806]',
    text: 'text-[#D6F5E7]',
    iconColor: 'text-[#86FFC8]',
  },
  'content-team': {
    ring: 'border-teal-400/55',
    bg: 'bg-gradient-to-br from-[#0B2D26] via-[#071B17] to-[#040807]',
    text: 'text-teal-100',
    iconColor: 'text-teal-300',
  },
  'video-editor': {
    ring: 'border-[#35E69A]/55',
    bg: 'bg-gradient-to-br from-[#0F2C20] via-[#081912] to-[#040806]',
    text: 'text-emerald-100',
    iconColor: 'text-[#35E69A]',
  },
  'email-expert': {
    ring: 'border-emerald-400/55',
    bg: 'bg-gradient-to-br from-[#0C2E22] via-[#071A14] to-[#040806]',
    text: 'text-[#D6F5E7]',
    iconColor: 'text-[#86FFC8]',
  },
  'sales-team': {
    ring: 'border-[#35E69A]/65',
    bg: 'bg-gradient-to-br from-[#0D3222] via-[#081E15] to-[#040806]',
    text: 'text-[#86FFC8]',
    iconColor: 'text-[#35E69A]',
  },
  'customer-support': {
    ring: 'border-emerald-400/55',
    bg: 'bg-gradient-to-br from-[#0E2D20] via-[#081B13] to-[#040806]',
    text: 'text-emerald-100',
    iconColor: 'text-[#35E69A]',
  },
  analytics: {
    ring: 'border-teal-400/55',
    bg: 'bg-gradient-to-br from-[#0B2F25] via-[#071C16] to-[#040806]',
    text: 'text-[#A7FFDA]',
    iconColor: 'text-[#86FFC8]',
  },
};

function renderRoleGlyph(agentId: MeetingAgentId, className: string) {
  switch (agentId) {
    case 'max':
      return <Compass className={className} />;
    case 'researcher':
      return <Search className={className} />;
    case 'lead-gen':
      return <Target className={className} />;
    case 'copywriter':
      return <PenTool className={className} />;
    case 'content-team':
      return <LayoutGrid className={className} />;
    case 'video-editor':
      return <Clapperboard className={className} />;
    case 'email-expert':
      return <Mail className={className} />;
    case 'sales-team':
      return <TrendingUp className={className} />;
    case 'customer-support':
      return <Headphones className={className} />;
    case 'analytics':
      return <BarChart3 className={className} />;
  }
}

const DEFAULT_AGENT_AVATARS: Record<MeetingAgentId, string> = {
  max: '/assets/agents/max.jpg',
  researcher: '/assets/agents/researcher.jpg',
  'lead-gen': '/assets/agents/lead-gen.jpg',
  copywriter: '/assets/agents/copywriter.jpg',
  'content-team': '/assets/agents/content-team.jpg',
  'video-editor': '/assets/agents/video-editor.jpg',
  'email-expert': '/assets/agents/email-expert.jpg',
  'sales-team': '/assets/agents/sales-team.jpg',
  'customer-support': '/assets/agents/customer-support.jpg',
  analytics: '/assets/agents/analytics.jpg',
};

export const AgentAvatar: React.FC<AgentAvatarProps> = ({
  agentId,
  initials,
  state,
  size = 'md',
  avatarUrl,
  agentName,
}) => {
  const [customFailed, setCustomFailed] = React.useState(false);
  const [defaultFailed, setDefaultFailed] = React.useState(false);

  React.useEffect(() => {
    setCustomFailed(false);
  }, [avatarUrl]);

  React.useEffect(() => {
    setDefaultFailed(false);
  }, [agentId]);

  const palette = AVATAR_STYLES[agentId];
  const isSpeaking = state === 'speaking';
  const isProcessing = state === 'processing';
  const isOffline = state === 'offline';
  const usingCustom = Boolean(avatarUrl && !customFailed);
  const resolvedSrc = usingCustom
    ? avatarUrl
    : !defaultFailed
      ? DEFAULT_AGENT_AVATARS[agentId]
      : undefined;

  const dimensions =
    size === 'sm'
      ? 'w-10 h-10 text-xs'
      : size === 'xl'
        ? 'w-20 h-20 text-xl'
        : size === 'lg'
          ? 'w-16 h-16 text-lg'
          : 'w-14 h-14 text-base';

  const badgeSize =
    size === 'sm'
      ? 'w-4 h-4 -bottom-0.5 -right-0.5'
      : size === 'xl'
        ? 'w-7 h-7 -bottom-1 -right-1'
        : size === 'lg'
          ? 'w-6 h-6 -bottom-0.5 -right-0.5'
          : 'w-5 h-5 -bottom-0.5 -right-0.5';

  const iconSize =
    size === 'sm'
      ? 'w-2.5 h-2.5'
      : size === 'xl'
        ? 'w-3.5 h-3.5'
        : size === 'lg'
          ? 'w-3 h-3'
          : 'w-3 h-3';

  return (
    <div className="relative inline-flex items-center justify-center shrink-0">
      {isSpeaking && (
        <span
          aria-hidden="true"
          className="absolute -inset-2 rounded-full border border-[#35E69A]/75 animate-ping opacity-40"
        />
      )}
      {isProcessing && (
        <span
          aria-hidden="true"
          className="absolute -inset-1.5 rounded-full border border-[#86FFC8]/65"
        />
      )}
      <div
        className={`relative rounded-full border-2 overflow-hidden flex items-center justify-center font-display font-semibold tracking-tight transition-all duration-200 ${dimensions} ${palette.bg} ${
          isSpeaking
            ? 'border-[#35E69A] shadow-[0_0_26px_rgba(53,230,154,0.45)] scale-[1.03]'
            : isProcessing
              ? 'border-[#86FFC8] shadow-[0_0_20px_rgba(134,255,200,0.3)]'
              : palette.ring
        } ${isOffline ? 'opacity-70' : ''}`}
      >
        {resolvedSrc ? (
          <img
            src={resolvedSrc}
            alt={`${agentName || agentId} profile photo`}
            referrerPolicy="no-referrer"
            onError={() => {
              if (usingCustom) setCustomFailed(true);
              else setDefaultFailed(true);
            }}
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <>
            <svg
              aria-hidden="true"
              viewBox="0 0 64 64"
              className="absolute inset-0 w-full h-full rounded-full opacity-20 pointer-events-none"
            >
              <circle cx="32" cy="24" r="11" fill="currentColor" className={palette.text} />
              <path
                d="M12 58c3-11 11-17 20-17s17 6 20 17"
                fill="currentColor"
                className={palette.text}
              />
            </svg>
            <span className={`relative z-10 select-none ${palette.text}`}>{initials}</span>
          </>
        )}
      </div>
      <span
        aria-hidden="true"
        className={`absolute rounded-full bg-[#050908] border border-[#35E69A]/45 flex items-center justify-center ${badgeSize} ${
          isOffline ? 'opacity-70' : ''
        }`}
      >
        {renderRoleGlyph(agentId, `${iconSize} ${palette.iconColor}`)}
      </span>
    </div>
  );
};
