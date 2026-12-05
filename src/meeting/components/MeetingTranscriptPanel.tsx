import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, MessageSquare, Search, Send, X } from 'lucide-react';
import { MEETING_AGENTS, MEETING_AGENT_MAP } from '../agentRegistry';
import type { AgentProfileImageMap, MeetingAgentId, TranscriptEntry } from '../types';
import { AgentAvatar } from './AgentAvatar';

interface MeetingTranscriptPanelProps {
  entries: TranscriptEntry[];
  interimTranscript: string;
  activeProcessingAgent: MeetingAgentId | null;
  selectedAgentId: MeetingAgentId | null;
  meetingLive: boolean;
  profileImages?: AgentProfileImageMap;
  fullWidth?: boolean;
  onSendManualMessage: (text: string) => void;
  onClose?: () => void;
}

export const MeetingTranscriptPanel: React.FC<MeetingTranscriptPanelProps> = ({
  entries,
  interimTranscript,
  activeProcessingAgent,
  selectedAgentId,
  meetingLive,
  profileImages,
  fullWidth = false,
  onSendManualMessage,
  onClose,
}) => {
  const [filterAgent, setFilterAgent] = useState<'all' | MeetingAgentId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((item) => {
      if (filterAgent !== 'all' && item.agentId !== filterAgent && item.kind !== 'user') {
        return false;
      }
      if (q) {
        const hay = `${item.speakerName} ${item.roleLabel ?? ''} ${item.text}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, filterAgent, searchQuery]);

  useEffect(() => {
    const el = listRef.current;
    if (el && !searchQuery.trim()) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries.length, interimTranscript, activeProcessingAgent, searchQuery]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    setDraft('');
    onSendManualMessage(trimmed);
  };

  const messageCount = entries.filter((e) => e.kind !== 'system').length;
  const selectedAgent = selectedAgentId ? MEETING_AGENT_MAP[selectedAgentId] : null;
  const placeholder = selectedAgent
    ? `Ask ${selectedAgent.name} directly or say “Hey ${selectedAgent.name}, ...”`
    : 'Type “Hey Researcher, ...” or address any agent';

  return (
    <aside
      aria-label={fullWidth ? 'Meeting History & Transcript' : 'Live Meeting Transcript'}
      className={`flex flex-col bg-[#070E0B] border border-[#1F3A2E] rounded-xl overflow-hidden ${
        fullWidth
          ? 'min-h-[540px] max-h-[760px] w-full'
          : 'h-full min-h-[500px] max-h-[760px] xl:max-h-[840px]'
      }`}
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#1D352B] bg-[#060B09] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <MessageSquare className="w-4 h-4 text-[#35E69A] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white truncate">
              {fullWidth ? 'Meeting History & Transcript' : 'Live Transcript'}
            </h3>
            <p className="text-xs text-[#9CA8A3] font-mono tabular-nums">
              {messageCount} {messageCount === 1 ? 'message' : 'messages'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {fullWidth && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#35E69A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transcript..."
                aria-label="Search meeting transcript"
                className="h-9 w-48 sm:w-56 pl-8 pr-3 bg-[#040806] border border-[#2A4C3D] focus:border-[#35E69A] focus:outline-none rounded-lg text-xs text-white placeholder:text-[#7E9289]"
              />
            </div>
          )}

          <select
            aria-label="Filter transcript by participant"
            value={filterAgent}
            onChange={(e) => setFilterAgent(e.target.value as 'all' | MeetingAgentId)}
            className="h-9 bg-[#0B1B14] border border-[#35E69A]/40 rounded-lg px-2.5 text-xs font-medium text-[#E8FFF4] focus:outline-none focus:border-[#35E69A]"
          >
            <option value="all">All participants</option>
            {MEETING_AGENTS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Hide transcript panel"
              aria-label="Hide transcript panel"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[#35E69A]/40 bg-[#0D2118] text-[#D6F5E7] hover:text-white hover:border-[#35E69A] hover:bg-[#133024] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35E69A]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable conversation feed */}
      <div ref={listRef} className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
        {visibleEntries.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
            <div className="w-12 h-12 rounded-full bg-[#0C1D16] border border-[#35E69A]/35 flex items-center justify-center mb-3">
              <MessageSquare className="w-5 h-5 text-[#35E69A]" />
            </div>
            <p className="text-sm font-semibold text-white">
              {entries.length === 0 ? 'No meeting messages yet' : 'No matching messages'}
            </p>
            <p className="text-xs text-[#C4D6CE] mt-1.5 leading-relaxed max-w-xs">
              {entries.length === 0
                ? 'Start the meeting and address any teammate by name, such as “Hey Researcher, summarize current AI automation trends.”'
                : 'Adjust your participant filter or search term to view earlier transcript entries.'}
            </p>
          </div>
        ) : (
          visibleEntries.map((entry) => {
            if (entry.kind === 'system') {
              return (
                <div
                  key={entry.id}
                  className={`text-xs py-2 px-3 rounded-lg border leading-relaxed flex flex-wrap items-baseline justify-between gap-2 ${
                    entry.tone === 'error'
                      ? 'bg-red-500/10 border-red-500/40 text-red-200'
                      : entry.tone === 'warning'
                        ? 'bg-amber-500/10 border-amber-400/40 text-amber-100'
                        : 'bg-[#060C09] border-[#1D352B] text-[#B5C7BF]'
                  }`}
                >
                  <span>{entry.text}</span>
                  <span className="font-mono tabular-nums text-xs text-[#88A397] shrink-0">
                    {entry.timestamp}
                  </span>
                </div>
              );
            }

            const isUser = entry.kind === 'user';
            const agentDef = entry.agentId ? MEETING_AGENT_MAP[entry.agentId] : null;

            return (
              <div
                key={entry.id}
                className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start items-start'}`}
              >
                {!isUser && agentDef && (
                  <div className="pt-5 shrink-0">
                    <AgentAvatar
                      agentId={agentDef.id}
                      initials={agentDef.initials}
                      state="online"
                      size="sm"
                      avatarUrl={profileImages?.[agentDef.id]}
                      agentName={agentDef.name}
                    />
                  </div>
                )}

                <div
                  className={`flex flex-col min-w-0 ${
                    isUser ? 'items-end max-w-[88%]' : 'items-start max-w-[88%]'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mb-1 px-0.5">
                    <span
                      className={
                        isUser ? 'font-semibold text-[#E6F2EC]' : 'font-semibold text-[#35E69A]'
                      }
                    >
                      {entry.speakerName}
                    </span>
                    {entry.roleLabel && (
                      <>
                        <span aria-hidden="true" className="text-[#2D4D3E]">
                          ·
                        </span>
                        <span className="text-[#9CA8A3]">{entry.roleLabel}</span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-[#2D4D3E]">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-[#88A397]">
                      {entry.timestamp}
                    </span>
                  </div>

                  <div
                    className={`rounded-xl px-4 py-3 text-sm leading-relaxed border ${
                      isUser
                        ? 'bg-[#0C271C] border-[#35E69A]/45 text-white'
                        : 'bg-[#0A1410] border-[#1F3A2E] text-[#E6F2EC]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{entry.text}</p>
                    {entry.interrupted && (
                      <p className="mt-2 text-xs text-amber-300 font-medium">
                        Audio interrupted by host
                      </p>
                    )}
                    {isUser && entry.matchedAlias && (
                      <p className="mt-1.5 text-xs text-[#86FFC8]">
                        {entry.isHandoff ? 'Handed off to ' : 'Routed to '}
                        {entry.agentId ? MEETING_AGENT_MAP[entry.agentId].name : entry.matchedAlias}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {interimTranscript && (
          <div className="flex flex-col items-end">
            <span className="text-xs text-[#C4D6CE] mb-1">You · Speaking...</span>
            <div className="max-w-[88%] rounded-xl px-4 py-2.5 text-sm bg-[#0B2218] border border-dashed border-[#35E69A]/70 text-[#E6F2EC]">
              {interimTranscript}
            </div>
          </div>
        )}

        {activeProcessingAgent && (
          <div className="flex items-center gap-2.5 text-xs text-[#86FFC8] pt-1">
            <Loader2 className="w-4 h-4 animate-spin text-[#35E69A] shrink-0" />
            <span>
              {MEETING_AGENT_MAP[activeProcessingAgent].name} is executing your request...
            </span>
          </div>
        )}
      </div>

      {/* Text input composer with highlighted Send CTA */}
      <form
        onSubmit={handleSubmit}
        className="p-3.5 sm:p-4 border-t border-[#1D352B] bg-[#050A08] space-y-2"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            aria-label="Send message to AI Team Meeting"
            maxLength={1500}
            className="flex-1 min-w-0 h-11 bg-[#081510] border border-[#35E69A]/40 focus:border-[#35E69A] focus:outline-none rounded-lg px-3.5 text-sm text-white placeholder:text-[#7E9289]"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="Send message"
            className="inline-flex items-center justify-center gap-1.5 px-4 h-11 rounded-lg bg-[#35E69A] text-black text-xs font-bold hover:bg-[#28CC86] disabled:opacity-45 disabled:cursor-not-allowed transition-all whitespace-nowrap shrink-0 shadow-[0_0_16px_rgba(53,230,154,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86FFC8]"
          >
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </div>
        <p className="text-xs text-[#88A397] truncate">
          {meetingLive
            ? 'Speak into your microphone or type a command starting with “Hey [Agent]”.'
            : 'Type “Hey [Agent], ...” anytime to route a task directly.'}
        </p>
      </form>
    </aside>
  );
};
