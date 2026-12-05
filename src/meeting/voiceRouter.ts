import { MEETING_AGENTS, MEETING_AGENT_MAP } from './agentRegistry';
import type { AgentSettingsMap, MeetingAgentId, VoiceRouteResult } from './types';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface AliasCandidate {
  agentId: MeetingAgentId;
  alias: string;
  strictOnly: boolean;
}

interface AliasMatch {
  agentId: MeetingAgentId;
  alias: string;
  start: number;
  end: number;
  isAddressed: boolean;
}

const STOP_ONLY_REGEX =
  /^(?:hey\s+|ok(?:ay)?\s+|please\s+)?(?:stop|stop talking|stop speaking|be quiet|quiet|shut up|hold on|pause|wait a second|cancel|interrupt|never ?mind|silence)(?:\s+please)?[.!?, ]*$/i;

const HANDOFF_CONNECTOR_REGEX =
  /\b(?:now\s+let|let|switch\s+to|hand(?:\s+it|\s+this)?\s+over\s+to|pass(?:\s+it|\s+this)?\s+to|over\s+to|turn\s+to|bring\s+in|have|ask|go\s+to|next(?:\s+up)?|instead)\b/i;

const HANDOFF_SUFFIX_REGEX =
  /\b(?:answer|respond|take\s+over|speak|jump\s+in|chime\s+in|weigh\s+in|go\s+ahead|continue|handle\s+(?:this|it)|instead|next)\b/i;

const ADDRESS_PREFIX_REGEX =
  /(?:^|[.!?,;:\n]\s*|\b)(?:hey|hi|hello|okay|ok|yo|please|excuse me|thank you|thanks|ask|let|have|call|switch to|talk to|speak to|speak with|chat with|pass(?: it)? to|hand(?: it)?(?: over)? to|over to|bring in|turn to|go to|now let|need help from|help from|want to hear from|hear from|from|to)\s+(?:the\s+|our\s+|my\s+)?$/i;

const GENERAL_COORDINATOR_REGEX =
  /\b(?:hey team|hello team|hi team|hello everyone|hi everyone|hey everyone|everyone|general assistance|general help|anyone help|anyone there|anybody there|who can help|who should handle|coordinate this|route this|delegate this|can you hear me|do you hear me|are you listening|mic check|mic test|testing(?: my)? mic(?:rophone)?|check check)\b/i;

const UNKNOWN_AGENT_CALL_REGEX =
  /^(?:hey|hi|hello|okay|ok)\s+([a-z][a-z\s-]{1,28}?\s+(?:agent|team|expert|manager|specialist|assistant|analyst|editor|writer|marketer|coordinator|department|lead|rep))\b/i;

function buildAliasCandidates(settings: AgentSettingsMap): AliasCandidate[] {
  const list: AliasCandidate[] = [];
  for (const agent of MEETING_AGENTS) {
    const custom = settings[agent.id]?.aliases ?? agent.defaultAliases;
    const seen = new Set<string>();
    for (const raw of [agent.name, ...custom]) {
      const normalized = raw.trim().toLowerCase();
      if (normalized.length >= 2 && !seen.has(normalized)) {
        seen.add(normalized);
        list.push({ agentId: agent.id, alias: normalized, strictOnly: false });
      }
    }
    for (const rawStrict of agent.strictAliases) {
      const normalized = rawStrict.trim().toLowerCase();
      if (normalized.length >= 2 && !seen.has(normalized)) {
        seen.add(normalized);
        list.push({ agentId: agent.id, alias: normalized, strictOnly: true });
      }
    }
  }
  // Match longest aliases first so "email marketer" beats "email" and "sales agent" beats "sales"
  list.sort((a, b) => b.alias.length - a.alias.length);
  return list;
}

function findAliasMatches(text: string, settings: AgentSettingsMap): AliasMatch[] {
  const lower = text.toLowerCase();
  const candidates = buildAliasCandidates(settings);
  const matches: AliasMatch[] = [];

  for (const cand of candidates) {
    const regex = new RegExp(`(?<![a-z0-9])${escapeRegex(cand.alias)}(?![a-z0-9])`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = regex.exec(lower)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      // Skip overlaps with already captured longer aliases
      if (matches.some((existing) => start < existing.end && end > existing.start)) {
        continue;
      }

      const before = text.slice(Math.max(0, start - 36), start);
      const after = text.slice(end, Math.min(text.length, end + 16));
      const atStartWithPause = start <= 2 && /^\s*[,:!?-]\s*/.test(after);
      const atStartStandalone = start === 0 && end === text.trim().length;
      const precededByCue = ADDRESS_PREFIX_REGEX.test(before);
      const isAddressed = precededByCue || atStartWithPause || atStartStandalone;

      if (cand.strictOnly && !isAddressed) {
        continue;
      }

      // Single-word role names like "analytics" or "researcher" can also be explicitly invoked
      // mid-sentence like "analytics please review..." — treat explicit greeting/cue or start of sentence as addressed.
      const startsSentence = start === 0 || /[.!?]\s+$/.test(before);
      const followedByAgentAction = /^\s+(?:please|can you|could you|help|tell|show|analyze|investigate|create|write|answer|respond|take over|speak)\b/i.test(
        after,
      );

      matches.push({
        agentId: cand.agentId,
        alias: cand.alias,
        start,
        end,
        isAddressed: isAddressed || (startsSentence && followedByAgentAction) || (!cand.strictOnly && cand.alias.includes(' ')),
      });
    }
  }

  matches.sort((a, b) => a.start - b.start);
  return matches;
}

function cleanPromptAfterMatch(rawText: string, match: AliasMatch, isHandoff: boolean): string {
  const trimmed = rawText.trim();
  if (isHandoff) {
    const afterMatch = trimmed
      .slice(match.end)
      .replace(/^\s*(?:answer|respond|speak|take\s+over|jump\s+in|weigh\s+in|go\s+ahead|instead|next|please)?\s*[,.:;!?-]*\s*/i, '')
      .trim();
    if (afterMatch.length >= 6) {
      return afterMatch;
    }
    return `Please respond to the ongoing discussion and share your ${MEETING_AGENT_MAP[match.agentId].shortRole.toLowerCase()} perspective.`;
  }

  // If the alias appears near the beginning (e.g. "Hey Sales Agent, help me..."), strip greeting + alias
  if (match.start <= 28) {
    const prefix = trimmed.slice(0, match.start).trim();
    const isSimpleGreeting =
      prefix === '' ||
      /^(?:hey|hi|hello|okay|ok|yo|please|excuse me|good morning|good afternoon|good evening|now|and|so|alright|let|ask|have|switch to|talk to|speak to|over to|bring in|the|our|my|,\s*)+$/i.test(
        prefix,
      );
    if (isSimpleGreeting) {
      const rest = trimmed
        .slice(match.end)
        .replace(/^\s*(?:[,.:;!?-]+|\bplease\b\s*[,.:;!?-]*)\s*/i, '')
        .trim();
      if (rest.length > 0) {
        return rest;
      }
      return `Hello ${MEETING_AGENT_MAP[match.agentId].name}, I just activated you. Briefly greet me and let me know you are ready to help.`;
    }
  }

  // Mid-sentence addressing (e.g. "Hey, I need help from the Email Marketer with open rates")
  return trimmed;
}

/**
 * Central Voice Routing Engine.
 * Evaluates a single speech transcript and routes it to AT MOST ONE agent.
 * Never activates an agent randomly on unaddressed speech.
 */
export function routeVoiceTranscript(
  rawInput: string,
  settings: AgentSettingsMap,
  options?: {
    directTargetAgentId?: MeetingAgentId | null;
  },
): VoiceRouteResult {
  const rawText = rawInput.replace(/\s+/g, ' ').trim();
  if (!rawText || rawText.replace(/[^a-zA-Z0-9]/g, '').length === 0) {
    return { action: 'empty', rawText };
  }

  // 1. Explicit stop / interrupt commands always halt playback without starting a new agent
  if (STOP_ONLY_REGEX.test(rawText)) {
    return { action: 'interrupt', rawText };
  }

  // 2. Find registered agent aliases mentioned in the utterance
  const matches = findAliasMatches(rawText, settings);
  const addressedMatches = matches.filter((m) => m.isAddressed);

  if (addressedMatches.length > 0) {
    // Check for explicit handoff between two distinct agents, e.g.:
    // "Hey Sales Agent, now let Email Marketer answer."
    if (addressedMatches.length >= 2) {
      const last = addressedMatches[addressedMatches.length - 1];
      const first = addressedMatches[0];
      if (last.agentId !== first.agentId) {
        const between = rawText.slice(first.end, last.start);
        const afterLast = rawText.slice(last.end);
        if (HANDOFF_CONNECTOR_REGEX.test(between) || HANDOFF_SUFFIX_REGEX.test(afterLast)) {
          if (!settings[last.agentId]?.enabled) {
            return {
              action: 'disabled',
              agentId: last.agentId,
              matchedAlias: last.alias,
              rawText,
            };
          }
          return {
            action: 'activate',
            agentId: last.agentId,
            fromAgentId: first.agentId,
            matchedAlias: last.alias,
            cleanedPrompt: cleanPromptAfterMatch(rawText, last, true),
            rawText,
            isHandoff: true,
          };
        }
      }
    }

    // Check single-agent handoff phrase ("now let Email Marketer answer", "switch to Analytics")
    const chosen = addressedMatches[0];
    const beforeChosen = rawText.slice(0, chosen.start);
    const afterChosen = rawText.slice(chosen.end);
    const singleHandoff =
      HANDOFF_CONNECTOR_REGEX.test(beforeChosen) &&
      (afterChosen.trim().length < 28 || HANDOFF_SUFFIX_REGEX.test(afterChosen));

    if (!settings[chosen.agentId]?.enabled) {
      return {
        action: 'disabled',
        agentId: chosen.agentId,
        matchedAlias: chosen.alias,
        rawText,
      };
    }

    return {
      action: 'activate',
      agentId: chosen.agentId,
      matchedAlias: chosen.alias,
      cleanedPrompt: cleanPromptAfterMatch(rawText, chosen, singleHandoff),
      rawText,
      isHandoff: singleHandoff,
    };
  }

  // 3. Explicit greeting addressing an unregistered role (e.g. "Hey Finance Agent, ...")
  const unknownMatch = rawText.match(UNKNOWN_AGENT_CALL_REGEX);
  if (unknownMatch?.[1]) {
    return {
      action: 'unknown_agent',
      requestedName: unknownMatch[1].trim(),
      rawText,
    };
  }

  // 4. Explicit request for general team assistance routes to Max (Coordinator)
  if (GENERAL_COORDINATOR_REGEX.test(rawText)) {
    if (!settings.max?.enabled) {
      return {
        action: 'disabled',
        agentId: 'max',
        matchedAlias: 'team coordinator',
        rawText,
      };
    }
    return {
      action: 'activate',
      agentId: 'max',
      matchedAlias: 'Max (general assistance)',
      cleanedPrompt: rawText,
      rawText,
      isHandoff: false,
      isGeneralFallback: true,
    };
  }

  // 5. Optional manual direct-target mode (used only when user sends text directly to a selected card)
  if (options?.directTargetAgentId) {
    const targetId = options.directTargetAgentId;
    if (!settings[targetId]?.enabled) {
      return {
        action: 'disabled',
        agentId: targetId,
        matchedAlias: MEETING_AGENT_MAP[targetId].name,
        rawText,
      };
    }
    return {
      action: 'activate',
      agentId: targetId,
      matchedAlias: MEETING_AGENT_MAP[targetId].name,
      cleanedPrompt: rawText,
      rawText,
      isHandoff: false,
    };
  }

  // 6. Do NOT randomly activate any agent when unaddressed
  return { action: 'unaddressed', rawText };
}

/**
 * Lightweight check used during interim speech recognition so the user can
 * interrupt a currently speaking agent immediately by saying "stop" or calling an agent.
 */
export function isInterruptionCue(
  interimText: string,
  settings: AgentSettingsMap,
  activeSpeakerId?: MeetingAgentId | null,
): boolean {
  const trimmed = interimText.trim();
  if (trimmed.length < 3) return false;
  if (STOP_ONLY_REGEX.test(trimmed)) return true;
  if (/^(?:hey|hi|hello|okay|ok|switch to|now let|let)\s+/i.test(trimmed)) {
    const matches = findAliasMatches(trimmed, settings).filter((m) => m.isAddressed);
    if (matches.length === 0) return false;
    if (activeSpeakerId) {
      // Allow interrupting immediately when calling a different agent, or explicitly asking the same agent to stop/wait
      const callsOther = matches.some((m) => m.agentId !== activeSpeakerId);
      const explicitHold = /\b(stop|wait|hold on|pause|cancel|quiet|new question)\b/i.test(trimmed);
      return callsOther || explicitHold;
    }
    return true;
  }
  return false;
}

export class DuplicateActivationGuard {
  private lastNormalized = '';
  private lastTimestamp = 0;

  shouldIgnore(text: string, windowMs = 2800): boolean {
    const norm = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!norm) return true;
    const now = Date.now();
    if (norm === this.lastNormalized && now - this.lastTimestamp < windowMs) {
      return true;
    }
    this.lastNormalized = norm;
    this.lastTimestamp = now;
    return false;
  }

  reset(): void {
    this.lastNormalized = '';
    this.lastTimestamp = 0;
  }
}
