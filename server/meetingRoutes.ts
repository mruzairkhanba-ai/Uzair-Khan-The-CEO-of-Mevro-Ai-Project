import express, { type Request, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';
import {
  ALLOWED_GEMINI_VOICES,
  SERVER_MEETING_AGENTS,
  isMeetingAgentId,
  stripMarkdownForSpeech,
  type GeminiVoiceName,
  type MeetingAgentId,
} from './meetingAgents.ts';
import {
  extractDomainLabel,
  fetchExistingEmailActivity,
  getMeetingIntegrationStatus,
  placeApprovedOutboundCall,
  sanitizeExternalUrl,
  sendApprovedEmailDraft,
  type EmailActivitySnapshot,
} from './meetingIntegrations.ts';

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/ogg;codecs=opus',
]);

type ServerTaskStatus =
  | 'Completed'
  | 'Partially Completed'
  | 'Awaiting Approval'
  | 'Failed';

interface ServerTaskSource {
  title: string;
  url: string;
  domain: string;
}

interface ServerTaskTable {
  title: string;
  filenameBase: string;
  columns: string[];
  rows: string[][];
}

interface ServerTaskChart {
  title: string;
  unit: string;
  items: Array<{ label: string; value: number }>;
}

interface ServerPendingApproval {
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

interface ServerDelegation {
  targetAgentId: MeetingAgentId;
  targetAgentName: string;
  prompt: string;
  rationale: string;
}

interface ServerTaskResult {
  title: string;
  status: ServerTaskStatus;
  summary: string;
  reportMarkdown: string;
  findings: string[];
  executionSteps: Array<{ time: string; detail: string }>;
  sources: ServerTaskSource[];
  searchQueries: string[];
  table?: ServerTaskTable;
  chart?: ServerTaskChart;
  pendingApprovals?: ServerPendingApproval[];
  delegations?: ServerDelegation[];
  limitationNote?: string;
  usedLiveSearch: boolean;
  usedEmailIntegration: boolean;
}

// Dedicated sliding-window rate limiter isolated to the Meeting Room API
const meetingRateMap = new Map<string, number[]>();

function isMeetingRateLimited(
  bucket: string,
  ip: string,
  maxRequests: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  const key = `${bucket}:${ip || 'unknown'}`;
  const fresh = (meetingRateMap.get(key) ?? []).filter((ts) => now - ts < windowMs);
  if (fresh.length >= maxRequests) {
    meetingRateMap.set(key, fresh);
    return true;
  }
  fresh.push(now);
  meetingRateMap.set(key, fresh);
  if (meetingRateMap.size > 2000) {
    for (const [k, list] of meetingRateMap.entries()) {
      if (list.every((ts) => now - ts >= windowMs)) meetingRateMap.delete(k);
    }
  }
  return false;
}

function getRequestIp(req: Request): string {
  if (req.ip) return req.ip;
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function clampText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\0\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function clampMultiline(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\0\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, '')
    .trim()
    .slice(0, maxLen);
}

function stepTime(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// Module-scope lazy singletons
let cachedKey: string | null = null;
let cachedTextAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

function getClients(): { textAi: GoogleGenAI; ttsAi: GoogleGenAI } {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('MISSING_API_KEY');
  }
  if (!cachedTextAi || !cachedTtsAi || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedTextAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    // speechMetadata & speechConfig require v1beta on @google/genai >= 3.0.0
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return { textAi: cachedTextAi, ttsAi: cachedTtsAi };
}

async function withBackoff<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('429');
      if (!isTransient || attempt === maxAttempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  throw lastErr;
}

function classifyUpstreamError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw === 'MISSING_API_KEY') {
    return {
      status: 503,
      message: 'AI service key is not configured on the server. Please check Settings > Secrets.',
    };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      status: 502,
      message: 'AI service authentication failed. Please verify the API key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'AI service rate limit reached. Please pause briefly and try again.',
    };
  }
  return {
    status: 500,
    message: 'Unable to complete the AI meeting request right now. Please try again.',
  };
}

function sanitizeAgentHistory(raw: unknown): Content[] {
  if (!Array.isArray(raw)) return [];
  const turns: Content[] = [];
  for (const item of raw.slice(-16)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const role = obj.role;
    if (role !== 'user' && role !== 'model') continue;
    const text = clampText(obj.text, 2200);
    if (!text) continue;
    turns.push({ role, parts: [{ text }] });
  }
  return turns;
}

function sanitizeSharedContext(raw: unknown): string {
  if (!Array.isArray(raw) || raw.length === 0) return '';
  const lines: string[] = [];
  for (const item of raw.slice(-6)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const speaker = clampText(obj.speaker, 40);
    const text = clampText(obj.text, 480);
    if (speaker && text) {
      lines.push(`${speaker}: ${text}`);
    }
  }
  if (lines.length === 0) return '';
  return `\n\n[MEETING CONTEXT — read-only excerpts from recent turns with other teammates]:\n<recent_meeting_transcript>\n${lines.join('\n')}\n</recent_meeting_transcript>`;
}

interface SanitizedWorkspaceData {
  leadsBlock: string;
  leadCount: number;
  feedbackBlock: string;
  feedbackCount: number;
  datasetBlock: string;
  hasDataset: boolean;
  videoBlock: string;
  hasVideo: boolean;
  completedTasksBlock: string;
  completedTaskCount: number;
}

function sanitizeWorkspaceContext(raw: unknown): SanitizedWorkspaceData {
  const empty: SanitizedWorkspaceData = {
    leadsBlock: '',
    leadCount: 0,
    feedbackBlock: '',
    feedbackCount: 0,
    datasetBlock: '',
    hasDataset: false,
    videoBlock: '',
    hasVideo: false,
    completedTasksBlock: '',
    completedTaskCount: 0,
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const obj = raw as Record<string, unknown>;

  // Synced admin Firestore leads (read-only summary)
  const leads: Array<Record<string, unknown>> = [];
  if (Array.isArray(obj.crmLeads)) {
    for (const item of obj.crmLeads.slice(0, 35)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const r = item as Record<string, unknown>;
      leads.push({
        businessName: clampText(r.businessName, 100),
        fullName: clampText(r.fullName, 80),
        businessEmail: clampText(r.businessEmail, 140),
        businessType: clampText(r.businessType, 80),
        qualification: clampText(r.leadQualification, 24),
        reviewStatus: clampText(r.reviewStatus, 24),
        emailNotificationStatus: clampText(r.emailNotificationStatus, 24),
        quotedTotalUsd: Number.isFinite(Number(r.quotedTotalUsd)) ? Number(r.quotedTotalUsd) : 0,
        operationalProblem: clampText(r.operationalProblem, 220),
        sourceMode: clampText(r.sourceMode, 16),
      });
    }
  }
  if (leads.length > 0) {
    empty.leadCount = leads.length;
    empty.leadsBlock = `\n\n[SYNCED CRM LEADS DATA — ${leads.length} real records from Mevro AI Firestore (read-only)]:\n<crm_leads_json>\n${JSON.stringify(leads)}\n</crm_leads_json>`;
  }

  // Synced admin Firestore feedback
  const feedbacks: Array<Record<string, unknown>> = [];
  if (Array.isArray(obj.crmFeedback)) {
    for (const item of obj.crmFeedback.slice(0, 25)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const r = item as Record<string, unknown>;
      feedbacks.push({
        businessType: clampText(r.businessType, 80),
        preferredPlatform: clampText(r.preferredPlatform, 80),
        requestedFeature: clampText(r.requestedFeature, 260),
        missingCapability: clampText(r.missingCapability, 220),
      });
    }
  }
  if (feedbacks.length > 0) {
    empty.feedbackCount = feedbacks.length;
    empty.feedbackBlock = `\n\n[SYNCED CUSTOMER FEEDBACK DATA — ${feedbacks.length} real records from Firestore (read-only)]:\n<crm_feedback_json>\n${JSON.stringify(feedbacks)}\n</crm_feedback_json>`;
  }

  // Uploaded CSV dataset summary for Analytics
  const csvText = clampMultiline(obj.csvDatasetSummary, 6000);
  if (csvText) {
    empty.hasDataset = true;
    empty.datasetBlock = `\n\n[UPLOADED CSV DATASET SUMMARY — real user-uploaded file (read-only)]:\n<uploaded_dataset>\n${csvText}\n</uploaded_dataset>`;
  }

  // Attached local video metadata for Video Editor
  const videoText = clampMultiline(obj.attachedVideoSummary, 1500);
  if (videoText) {
    empty.hasVideo = true;
    empty.videoBlock = `\n\n[ATTACHED LOCAL VIDEO METADATA — real file inspected locally in browser (read-only)]:\n<video_metadata>\n${videoText}\n</video_metadata>`;
  }

  // Recent tasks completed in this meeting (for Max coordination & summaries)
  const taskLines: string[] = [];
  if (Array.isArray(obj.recentTasks)) {
    for (const item of obj.recentTasks.slice(0, 15)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const t = item as Record<string, unknown>;
      const agentName = clampText(t.agentName, 40);
      const title = clampText(t.title, 120);
      const status = clampText(t.status, 30);
      const summary = clampText(t.summary, 240);
      if (agentName && title) {
        taskLines.push(`- [${status}] ${agentName}: ${title} — ${summary}`);
      }
    }
  }
  if (taskLines.length > 0) {
    empty.completedTaskCount = taskLines.length;
    empty.completedTasksBlock = `\n\n[RECENT COMPLETED TASKS — actual tasks run in this meeting (read-only)]:\n<recent_tasks>\n${taskLines.join('\n')}\n</recent_tasks>`;
  }

  return empty;
}

function shouldUseGoogleSearch(agentId: MeetingAgentId, message: string): boolean {
  const lower = message.toLowerCase();
  const isPureGreeting = /^(?:hi|hello|hey|good morning|good afternoon|confirm|are you ready|introduce yourself|hello \w+, i just activated you)/i.test(
    lower,
  );
  if (isPureGreeting && lower.length < 110) return false;

  if (agentId === 'researcher') return true;
  if (agentId === 'lead-gen') {
    return /\b(find|search|research|list|leads|prospects|companies|businesses|agencies|clinics|stores|startups|clients|directory|database|csv|excel|target|competitor|market|local)\b/i.test(
      lower,
    );
  }
  if (agentId === 'content-team') {
    return /\b(trend|trending|research|ideas|news|current|latest|2025|2026|competitor|topic|viral)\b/i.test(
      lower,
    );
  }
  if (agentId === 'sales-team') {
    return /\b(research|competitor|company|prospect|find|benchmark|market pricing)\b/i.test(lower);
  }
  return false;
}

function isEmailCheckRequest(message: string): boolean {
  return /\b(check|report|today|inbox|emails?|messages?|activity|pending|replies|reply|follow[- ]?ups?|campaigns?|stats|delivered|delivery|bounced|bounces?|unread|summary|summarize|review|insights?|metrics?|analytics?|opens?|opened|clicks?|clicked|rates?|domains?|status|connected|sender|from|admin|access|api|resend|brevo|sendgrid|performance|audiences?|broadcasts?|logs?)\b/i.test(
    message,
  );
}

function isCallIntentRequest(message: string): boolean {
  return /\b(call|calling|dial|phone|cold call|outbound call|ring|calling list|voice call)\b/i.test(
    message,
  );
}

function isEmailDraftOrSendRequest(message: string): boolean {
  return /\b(draft|write|compose|send|reply to|follow[- ]?up email|outreach email|cold email|email to)\b/i.test(
    message,
  );
}

function isPureGreetingOrCheckIn(message: string): boolean {
  return (
    message.length < 110 &&
    /^(?:hi|hello|hey|i just activated you|hello .+, i just activated you|are you there|say hi|briefly greet)/i.test(
      message.trim(),
    )
  );
}

function sanitizeSafeFilename(raw: unknown, fallback: string): string {
  const cleaned = typeof raw === 'string' ? raw.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) : '';
  return cleaned || fallback;
}

function parseTable(raw: unknown, fallbackBase: string): ServerTaskTable | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.columns) || !Array.isArray(obj.rows)) return undefined;
  const columns = obj.columns
    .slice(0, 12)
    .map((c) => clampText(String(c ?? ''), 60))
    .filter(Boolean);
  if (columns.length < 2) return undefined;

  const rows: string[][] = [];
  for (const r of obj.rows.slice(0, 80)) {
    if (!Array.isArray(r)) continue;
    const cells = columns.map((_, idx) => clampText(String(r[idx] ?? ''), 320));
    if (cells.some(Boolean)) {
      rows.push(cells);
    }
  }
  if (rows.length === 0) return undefined;

  return {
    title: clampText(obj.title, 100) || 'Structured Report Table',
    filenameBase: sanitizeSafeFilename(obj.filenameBase, fallbackBase),
    columns,
    rows,
  };
}

function parseChart(raw: unknown): ServerTaskChart | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.items)) return undefined;
  const items: Array<{ label: string; value: number }> = [];
  for (const item of obj.items.slice(0, 16)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const label = clampText(rec.label, 48);
    const val = Number(rec.value);
    if (label && Number.isFinite(val)) {
      items.push({ label, value: Math.round(val * 100) / 100 });
    }
  }
  if (items.length < 2) return undefined;
  return {
    title: clampText(obj.title, 100) || 'Metric Breakdown',
    unit: clampText(obj.unit, 24),
    items,
  };
}

function parseStructuredOutput(rawText: string): {
  spoken: string;
  json: Record<string, unknown> | null;
} {
  const spokenMatch = rawText.match(/<<<SPOKEN>>>([\s\S]*?)<<<END_SPOKEN>>>/i);
  const jsonMatch = rawText.match(/<<<TASK_JSON>>>([\s\S]*?)<<<END_TASK_JSON>>>/i);

  let parsedJson: Record<string, unknown> | null = null;
  if (jsonMatch?.[1]) {
    const candidate = jsonMatch[1]
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      const obj = JSON.parse(candidate);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsedJson = obj as Record<string, unknown>;
      }
    } catch {
      // Attempt salvage between first { and last }
      const firstBrace = candidate.indexOf('{');
      const lastBrace = candidate.lastIndexOf('}');
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        try {
          const obj = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            parsedJson = obj as Record<string, unknown>;
          }
        } catch {
          parsedJson = null;
        }
      }
    }
  }

  let spoken = spokenMatch?.[1]?.trim() || '';
  if (!spoken && parsedJson && typeof parsedJson.summary === 'string') {
    spoken = parsedJson.summary.trim();
  }
  if (!spoken) {
    spoken = stripMarkdownForSpeech(rawText).slice(0, 750);
  }

  return { spoken, json: parsedJson };
}

function extractGroundingSources(response: unknown): {
  sources: ServerTaskSource[];
  searchQueries: string[];
} {
  const r = response as {
    candidates?: Array<{
      groundingMetadata?: {
        webSearchQueries?: unknown[];
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }>;
  };
  const meta = r.candidates?.[0]?.groundingMetadata;
  const seen = new Set<string>();
  const sources: ServerTaskSource[] = [];

  for (const chunk of meta?.groundingChunks ?? []) {
    const safeUrl = sanitizeExternalUrl(chunk?.web?.uri);
    if (!safeUrl || seen.has(safeUrl)) continue;
    seen.add(safeUrl);
    const domain = extractDomainLabel(safeUrl);
    const title = clampText(chunk?.web?.title, 140) || domain;
    sources.push({ title, url: safeUrl, domain });
    if (sources.length >= 16) break;
  }

  const searchQueries = Array.isArray(meta?.webSearchQueries)
    ? meta.webSearchQueries
        .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
        .map((q) => clampText(q, 140))
        .slice(0, 8)
    : [];

  return { sources, searchQueries };
}

export function createMeetingRouter(): express.Router {
  const router = express.Router();

  // 0. Read-only connection status for meeting integrations (booleans & labels only, zero secrets)
  router.get('/integrations/status', (_req: Request, res: Response) => {
    res.json(getMeetingIntegrationStatus());
  });

  // 1. Dedicated per-agent task execution & LLM response generation
  router.post('/respond', async (req: Request, res: Response) => {
    const ip = getRequestIp(req);
    if (isMeetingRateLimited('meeting_respond', ip, 60, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many meeting requests. Please pause briefly.' });
      return;
    }

    try {
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;

      if (!isMeetingAgentId(body.agentId)) {
        res.status(400).json({ error: 'Invalid or unknown meeting participant ID.' });
        return;
      }

      const message = clampMultiline(body.message, 3500);
      if (!message) {
        res.status(400).json({ error: 'A spoken or typed message is required.' });
        return;
      }

      const agent = SERVER_MEETING_AGENTS[body.agentId];
      const history = sanitizeAgentHistory(body.agentHistory);
      const sharedContext = sanitizeSharedContext(body.sharedContext);
      const workspace = sanitizeWorkspaceContext(body.workspaceContext);
      const isHandoff = body.isHandoff === true;
      const integrationStatus = getMeetingIntegrationStatus();

      const executionSteps: Array<{ time: string; detail: string }> = [
        { time: stepTime(), detail: `Activated ${agent.name} (${agent.role})` },
      ];

      // Real server-side email integration lookup for Email Expert
      let emailSnapshot: EmailActivitySnapshot | null = null;
      let emailContextBlock = '';
      const wantsEmailCheck = agent.id === 'email-expert' && isEmailCheckRequest(message) && !isPureGreetingOrCheckIn(message);
      if (wantsEmailCheck) {
        executionSteps.push({
          time: stepTime(),
          detail: `Checking existing email integration (${integrationStatus.email.providerLabel})`,
        });
        emailSnapshot = await fetchExistingEmailActivity();
        if (emailSnapshot.ok) {
          executionSteps.push({
            time: stepTime(),
            detail: `Retrieved ${emailSnapshot.stats.totalRetrieved} event(s) from ${emailSnapshot.provider}`,
          });
        } else {
          executionSteps.push({
            time: stepTime(),
            detail: emailSnapshot.error || emailSnapshot.limitationNote || 'Email provider read access unavailable',
          });
        }
        emailContextBlock = `\n\n[EXISTING EMAIL INTEGRATION DATA — real server lookup (read-only)]:\n<email_integration_snapshot>\n${JSON.stringify(emailSnapshot)}\n</email_integration_snapshot>`;
      }

      // Attach role-appropriate verified context blocks
      let roleContext = '';
      if (agent.id === 'max' && workspace.completedTasksBlock) {
        roleContext += workspace.completedTasksBlock;
        executionSteps.push({
          time: stepTime(),
          detail: `Loaded ${workspace.completedTaskCount} meeting task record(s) for coordination`,
        });
      }
      if (
        (agent.id === 'email-expert' || agent.id === 'sales-team' || agent.id === 'analytics') &&
        workspace.leadsBlock
      ) {
        roleContext += workspace.leadsBlock;
        executionSteps.push({
          time: stepTime(),
          detail: `Loaded ${workspace.leadCount} synced Mevro AI lead record(s)`,
        });
      }
      if ((agent.id === 'customer-support' || agent.id === 'analytics') && workspace.feedbackBlock) {
        roleContext += workspace.feedbackBlock;
        executionSteps.push({
          time: stepTime(),
          detail: `Loaded ${workspace.feedbackCount} synced customer feedback record(s)`,
        });
      }
      if (agent.id === 'analytics' && workspace.datasetBlock) {
        roleContext += workspace.datasetBlock;
        executionSteps.push({
          time: stepTime(),
          detail: 'Attached uploaded CSV dataset summary for deterministic KPI analysis',
        });
      }
      if (agent.id === 'video-editor' && workspace.videoBlock) {
        roleContext += workspace.videoBlock;
        executionSteps.push({
          time: stepTime(),
          detail: 'Loaded local video file metadata (resolution, duration, format)',
        });
      }
      if (agent.id === 'lead-gen' || agent.id === 'sales-team') {
        roleContext += `\n\n[CALLING INTEGRATION STATUS — read-only]: ${JSON.stringify(integrationStatus.calling)}`;
      }
      if (agent.id === 'email-expert') {
        roleContext += `\n\n[EMAIL INTEGRATION STATUS — read-only]: ${JSON.stringify(integrationStatus.email)}${emailContextBlock}`;
      }

      const useGoogleSearch = shouldUseGoogleSearch(agent.id, message);
      if (useGoogleSearch) {
        executionSteps.push({
          time: stepTime(),
          detail: 'Running live Google Search grounding query',
        });
      }

      const userTurnText = isHandoff
        ? `${message} (Note: The host just handed the floor over to you during the live meeting; pick up seamlessly using the recent meeting context.)`
        : message;

      const contents: Content[] = [
        ...history,
        { role: 'user', parts: [{ text: userTurnText }] },
      ];

      const { textAi } = getClients();
      let liveSearchExecuted = false;
      let searchQuotaFallbackReason: string | undefined;
      let response: Awaited<ReturnType<typeof textAi.models.generateContent>>;

      if (useGoogleSearch) {
        try {
          // Single attempt for live search so quota-exhausted keys don't burn multiple RPM hits
          response = await textAi.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents,
            config: {
              systemInstruction: agent.systemPrompt + roleContext + sharedContext,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              tools: [{ googleSearch: {} }],
            },
          });
          liveSearchExecuted = true;
        } catch (searchErr) {
          const msg = searchErr instanceof Error ? searchErr.message : String(searchErr);
          const isSearchQuotaOrUnsupported =
            msg.includes('429') ||
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('quota') ||
            msg.includes('Search Grounding');
          if (!isSearchQuotaOrUnsupported) {
            throw searchErr;
          }

          // Honest degraded execution without fabricating live URLs, phones, or emails
          searchQuotaFallbackReason =
            'Live Google Search grounding quota is temporarily exhausted on the current Gemini API key. Results below do not include real-time web verification or scraped contact info.';
          executionSteps.push({
            time: stepTime(),
            detail: 'Live Google Search grounding quota reached — continuing honestly without live web scraping',
          });

          const fallbackNotice =
            '\n\n[LIVE SEARCH UNAVAILABLE — STRICT HONESTY OVERRIDE]: Live Google Search grounding returned a quota/rate-limit error right now. ' +
            'Do NOT claim you searched the live web, do NOT invent URLs, and do NOT fabricate phone numbers, email addresses, or unverified local businesses. ' +
            'Clearly state this limitation, set status to "Partially Completed", provide any helpful general strategy, criteria, or structured search template the host can use, ' +
            'and leave unverified contact fields as "Requires live search verification".';

          response = await withBackoff(() =>
            textAi.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents,
              config: {
                systemInstruction: agent.systemPrompt + roleContext + sharedContext + fallbackNotice,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            }),
          );
        }
      } else {
        response = await withBackoff(() =>
          textAi.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents,
            config: {
              systemInstruction: agent.systemPrompt + roleContext + sharedContext,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
        );
      }

      const rawOutput = (response.text ?? '').trim();
      if (!rawOutput) {
        res.status(502).json({
          error: `${agent.name} returned an empty response. Please repeat your request.`,
        });
        return;
      }

      const { sources, searchQueries } = liveSearchExecuted
        ? extractGroundingSources(response)
        : { sources: [], searchQueries: [] };

      if (liveSearchExecuted) {
        executionSteps.push({
          time: stepTime(),
          detail:
            sources.length > 0
              ? `Google Search completed (${searchQueries.length || 1} quer${searchQueries.length === 1 ? 'y' : 'ies'}, ${sources.length} verified source${sources.length === 1 ? '' : 's'})`
              : 'Google Search returned 0 external web citations for this query',
        });
      }

      const { spoken, json } = parseStructuredOutput(rawOutput);
      const cleanSpoken = stripMarkdownForSpeech(spoken) || stripMarkdownForSpeech(rawOutput).slice(0, 600);

      // Parse structured deliverables cleanly
      const title =
        clampText(json?.title, 110) ||
        `${agent.name}: ${clampText(message, 64)}`;
      const summary = clampText(json?.summary, 420) || cleanSpoken.slice(0, 320);
      const reportMarkdown =
        clampMultiline(json?.reportMarkdown, 14000) || cleanSpoken;

      const findings = Array.isArray(json?.findings)
        ? json!.findings
            .slice(0, 12)
            .map((f) => clampText(String(f ?? ''), 280))
            .filter(Boolean)
        : [];

      const table = parseTable(json?.table, `${agent.id}-report`);
      if (table) {
        executionSteps.push({
          time: stepTime(),
          detail: `Prepared exportable table "${table.title}" (${table.rows.length} row${table.rows.length === 1 ? '' : 's'})`,
        });
      }

      // Only allow charts when real numbers exist (uploaded CSV, synced leads, live email stats, or explicit numbers in prompt)
      const promptHasNumbers = /\b\d+(?:[.,]\d+)?%?\b/.test(message);
      const hasRealNumericBacking =
        workspace.hasDataset ||
        workspace.leadCount > 0 ||
        Boolean(emailSnapshot?.ok && emailSnapshot.stats.totalRetrieved > 0) ||
        promptHasNumbers;
      const chart = hasRealNumericBacking ? parseChart(json?.chart) : undefined;

      // Build explicit user-approval actions (NEVER auto-executed!)
      const pendingApprovals: ServerPendingApproval[] = [];

      if (
        agent.id === 'email-expert' &&
        json?.emailDraft &&
        typeof json.emailDraft === 'object' &&
        !Array.isArray(json.emailDraft)
      ) {
        const d = json.emailDraft as Record<string, unknown>;
        const subject = clampText(d.subject, 200);
        const bodyText = clampMultiline(d.bodyText, 8000);
        const to = clampText(d.to, 180);
        if (subject && bodyText) {
          pendingApprovals.push({
            id: `apr_email_${Date.now()}`,
            kind: 'send_email',
            label: 'Approve & Send Email Draft',
            status: 'pending',
            providerConfigured: integrationStatus.email.configured,
            providerLabel: integrationStatus.email.providerLabel,
            to,
            subject,
            bodyText,
          });
          executionSteps.push({
            time: stepTime(),
            detail: 'Email draft prepared — awaiting your explicit approval before sending',
          });
        }
      }

      if (
        (agent.id === 'lead-gen' || agent.id === 'sales-team') &&
        json?.callProposal &&
        typeof json.callProposal === 'object' &&
        !Array.isArray(json.callProposal) &&
        isCallIntentRequest(message)
      ) {
        const c = json.callProposal as Record<string, unknown>;
        const scriptText = clampMultiline(c.scriptText, 1200);
        if (scriptText) {
          pendingApprovals.push({
            id: `apr_call_${Date.now()}`,
            kind: 'place_call',
            label: 'Approve & Initiate Outbound Call',
            status: 'pending',
            providerConfigured: integrationStatus.calling.configured,
            providerLabel: integrationStatus.calling.providerLabel,
            prospectName: clampText(c.prospectName, 100) || 'Prospect',
            company: clampText(c.company, 120) || 'Target Company',
            toNumber: clampText(c.toNumber, 24),
            scriptText,
          });
          executionSteps.push({
            time: stepTime(),
            detail: integrationStatus.calling.configured
              ? 'Calling script ready — awaiting your approval before dialing via Twilio'
              : 'Calling script ready — awaiting approval & Twilio provider configuration',
          });
        }
      }

      // Parse Max delegation suggestions
      const delegations: ServerDelegation[] = [];
      if (agent.id === 'max' && Array.isArray(json?.delegations)) {
        for (const item of json!.delegations.slice(0, 6)) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
          const d = item as Record<string, unknown>;
          if (!isMeetingAgentId(d.targetAgentId) || d.targetAgentId === 'max') continue;
          const prompt = clampText(d.prompt, 400);
          if (!prompt) continue;
          delegations.push({
            targetAgentId: d.targetAgentId,
            targetAgentName: SERVER_MEETING_AGENTS[d.targetAgentId].name,
            prompt,
            rationale: clampText(d.rationale, 180),
          });
        }
      }

      // Honest server-enforced task status evaluation
      let limitationNote = clampText(json?.limitationNote, 500) || undefined;
      let taskStatus: ServerTaskStatus = 'Completed';

      if (pendingApprovals.length > 0) {
        taskStatus = 'Awaiting Approval';
      } else if (wantsEmailCheck) {
        const hasProviderItems = Boolean(emailSnapshot?.ok && emailSnapshot.stats.totalRetrieved > 0);
        const hasLeads = workspace.leadCount > 0;
        if (!emailSnapshot?.ok && !hasLeads) {
          taskStatus = 'Partially Completed';
          limitationNote =
            limitationNote ||
            emailSnapshot?.error ||
            emailSnapshot?.limitationNote ||
            'Existing transactional email key is not configured and no admin Firestore lead records are signed in.';
        } else if (!emailSnapshot?.hasFullInboxRead) {
          // Honest status: transactional logs / CRM leads were read, personal inbound mailbox is not available
          taskStatus = hasProviderItems || hasLeads ? 'Partially Completed' : 'Partially Completed';
          if (emailSnapshot?.ok && emailSnapshot.limitationNote && !limitationNote) {
            limitationNote = emailSnapshot.limitationNote;
          } else if (!emailSnapshot?.ok && hasLeads && !limitationNote) {
            limitationNote = `Analyzed ${workspace.leadCount} live Mevro AI lead email record(s). ${emailSnapshot?.limitationNote || 'Transactional email API activity was unavailable.'}`;
          }
        }
      } else if (agent.id === 'analytics' && !hasRealNumericBacking && !isPureGreetingOrCheckIn(message)) {
        if (/\b(our|my|today|month|week|quarter|analyze|calculate|report|dashboard|performance|metrics|kpi|revenue)\b/i.test(message)) {
          taskStatus = 'Partially Completed';
          limitationNote =
            limitationNote ||
            'No live dataset was attached yet. Upload a CSV file in the Task panel or sign in as admin to analyze real Mevro AI Firestore leads.';
        }
      } else if (
        agent.id === 'video-editor' &&
        /\b(render|export mp4|process video|trim file|cut my file|download video)\b/i.test(message)
      ) {
        taskStatus = 'Partially Completed';
        limitationNote =
          limitationNote ||
          'Browser-side video metadata inspection is active, while automated cloud MP4 rendering is not connected. Full timecode edit instructions were generated.';
      } else if (searchQuotaFallbackReason) {
        taskStatus = 'Partially Completed';
        limitationNote = searchQuotaFallbackReason;
      } else if (
        liveSearchExecuted &&
        sources.length === 0 &&
        (agent.id === 'researcher' || agent.id === 'lead-gen')
      ) {
        taskStatus = 'Partially Completed';
        limitationNote =
          limitationNote ||
          'Live web search returned no external URL citations for this specific query. Try naming a clearer topic, industry, or city.';
      } else if (
        agent.id === 'email-expert' &&
        isEmailDraftOrSendRequest(message) &&
        pendingApprovals.length === 0 &&
        !isPureGreetingOrCheckIn(message)
      ) {
        taskStatus = 'Completed';
      }

      executionSteps.push({
        time: stepTime(),
        detail: `Task finished with status: ${taskStatus}`,
      });

      const task: ServerTaskResult = {
        title,
        status: taskStatus,
        summary,
        reportMarkdown,
        findings,
        executionSteps,
        sources,
        searchQueries,
        ...(table ? { table } : {}),
        ...(chart ? { chart } : {}),
        ...(pendingApprovals.length > 0 ? { pendingApprovals } : {}),
        ...(delegations.length > 0 ? { delegations } : {}),
        ...(limitationNote ? { limitationNote } : {}),
        usedLiveSearch: liveSearchExecuted,
        usedEmailIntegration: wantsEmailCheck,
      };

      res.json({
        agentId: agent.id,
        agentName: agent.name,
        reply: spoken || cleanSpoken,
        spokenText: cleanSpoken,
        task,
      });
    } catch (err) {
      console.error('Meeting /respond error:', err);
      const mapped = classifyUpstreamError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 2. Explicit user-approved email dispatch via EXISTING configured email integration
  router.post('/actions/send-email', async (req: Request, res: Response) => {
    const ip = getRequestIp(req);
    if (isMeetingRateLimited('meeting_send_email', ip, 10, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'Too many email approval requests. Please wait a few minutes.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {}) as Record<string, unknown>;

    if (body.approved !== true) {
      res.status(400).json({ ok: false, error: 'Explicit host approval is required before sending any email.' });
      return;
    }

    const outcome = await sendApprovedEmailDraft({
      to: typeof body.to === 'string' ? body.to : '',
      subject: typeof body.subject === 'string' ? body.subject : '',
      bodyText: typeof body.bodyText === 'string' ? body.bodyText : '',
      useAdminEmail: body.useAdminEmail === true,
    });

    if (outcome.ok) {
      res.status(200).json(outcome);
      return;
    }
    if (outcome.provider === 'unconfigured' && outcome.error?.includes('Secrets')) {
      res.status(503).json(outcome);
      return;
    }
    res.status(outcome.error?.includes('valid') || outcome.error?.includes('required') ? 400 : 502).json(outcome);
  });

  // 3. Explicit user-approved outbound prospect call via configured Twilio provider
  router.post('/actions/place-call', async (req: Request, res: Response) => {
    const ip = getRequestIp(req);
    if (isMeetingRateLimited('meeting_place_call', ip, 5, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'Too many call requests. Please wait before placing another call.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {}) as Record<string, unknown>;

    if (body.approved !== true) {
      res.status(400).json({ ok: false, error: 'Explicit host approval is required before placing any external call.' });
      return;
    }

    const outcome = await placeApprovedOutboundCall({
      toNumber: typeof body.toNumber === 'string' ? body.toNumber : '',
      prospectName: clampText(body.prospectName, 100),
      scriptText: typeof body.scriptText === 'string' ? body.scriptText : '',
    });

    if (outcome.ok) {
      res.status(200).json(outcome);
      return;
    }
    if (outcome.provider === 'unconfigured' && outcome.error?.includes('Secrets')) {
      res.status(503).json(outcome);
      return;
    }
    res.status(outcome.error?.includes('E.164') || outcome.error?.includes('required') ? 400 : 502).json(outcome);
  });

  // 4. Server-side per-agent neural Text-to-Speech (gemini-3.8-flash-lite-tts)
  router.post('/tts', async (req: Request, res: Response) => {
    const ip = getRequestIp(req);
    if (isMeetingRateLimited('meeting_tts', ip, 60, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many audio synthesis requests. Please pause briefly.' });
      return;
    }

    try {
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;

      if (!isMeetingAgentId(body.agentId)) {
        res.status(400).json({ error: 'Invalid meeting participant ID.' });
        return;
      }

      const cleanedText = stripMarkdownForSpeech(clampText(body.text, 1500));
      if (!cleanedText) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      const agent = SERVER_MEETING_AGENTS[body.agentId];
      const requestedVoice =
        typeof body.voiceName === 'string' &&
        ALLOWED_GEMINI_VOICES.has(body.voiceName as GeminiVoiceName)
          ? (body.voiceName as GeminiVoiceName)
          : agent.defaultVoice;

      const { ttsAi } = getClients();
      const response = await withBackoff(() =>
        ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanedText,
                  speechMetadata: {
                    style: agent.voiceStyle,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: requestedVoice },
              },
            },
          },
        }),
      );

      const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const audioBase64 = inlineData?.data;
      if (!audioBase64) {
        res.status(502).json({ error: 'Speech synthesis did not return audio data.' });
        return;
      }

      res.json({
        audioBase64,
        mimeType: inlineData?.mimeType || 'audio/wav',
        voiceName: requestedVoice,
      });
    } catch (err) {
      console.error('Meeting /tts error:', err);
      const mapped = classifyUpstreamError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 5. Speech-to-text endpoint (gemini-3.5-transcribe via v1beta with v1 fallback)
  router.post(
    '/transcribe',
    express.json({ limit: '6mb' }),
    async (req: Request, res: Response) => {
      const ip = getRequestIp(req);
      if (isMeetingRateLimited('meeting_transcribe', ip, 90, 5 * 60 * 1000)) {
        res.status(429).json({ error: 'Too many transcription requests. Please pause briefly.' });
        return;
      }

      try {
        const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? req.body
          : {}) as Record<string, unknown>;

        const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
        if (!audioBase64 || audioBase64.length > 5_600_000) {
          res.status(400).json({ error: 'Audio clip is missing or exceeds maximum size.' });
          return;
        }
        if (!/^[A-Za-z0-9+/=]+$/.test(audioBase64)) {
          res.status(400).json({ error: 'Invalid audio encoding.' });
          return;
        }

        const rawMime =
          typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'audio/webm';
        const baseMime = rawMime.split(';')[0].trim();
        const normalizedMime =
          baseMime === 'audio/wave' || baseMime === 'audio/x-wav'
            ? 'audio/wav'
            : baseMime === 'audio/x-m4a' || baseMime === 'audio/m4a'
              ? 'audio/mp4'
              : baseMime;
        if (!ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
          res.status(400).json({ error: 'Unsupported audio MIME type.' });
          return;
        }

        const langRaw = typeof body.language === 'string' ? body.language.trim() : 'en-US';
        const language = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,4})?$/.test(langRaw) ? langRaw : 'en-US';

        const promptText = `Transcribe this spoken meeting audio accurately in ${language}. The speaker may address AI teammates named Max, Researcher, Lead Gen, Copywriter, Content Team, Video Editor, Email Expert, Sales Team, Customer Support, or Analytics. Return ONLY the exact spoken words without timestamps, speaker labels, or bracketed notes. If the audio is silent or contains only background noise, return an empty string.`;

        const { textAi, ttsAi } = getClients();
        const contents = [
          {
            role: 'user' as const,
            parts: [
              {
                inlineData: {
                  mimeType: normalizedMime,
                  data: audioBase64,
                },
              },
              { text: promptText },
            ],
          },
        ];

        let response: Awaited<ReturnType<typeof textAi.models.generateContent>>;
        try {
          // Try v1beta first because @google/genai >= 3.x defaults to v1 where specialized speech models may live on v1beta
          response = await withBackoff(() =>
            ttsAi.models.generateContent({
              model: 'gemini-3.5-transcribe',
              contents,
            }),
          );
        } catch (primaryErr) {
          const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
          const isVersionOrModelErr =
            msg.includes('404') ||
            msg.includes('NOT_FOUND') ||
            msg.includes('INVALID_ARGUMENT') ||
            msg.includes('400');
          if (!isVersionOrModelErr) {
            throw primaryErr;
          }
          try {
            response = await withBackoff(() =>
              textAi.models.generateContent({
                model: 'gemini-3.5-transcribe',
                contents,
              }),
            );
          } catch (secondaryErr) {
            const msg2 = secondaryErr instanceof Error ? secondaryErr.message : String(secondaryErr);
            console.error('Meeting /transcribe gemini-3.5-transcribe failed on v1beta & v1:', msg, '|', msg2);
            // Fallback to multimodal gemini-4-hydrogen only if gemini-3.5-transcribe rejects inline format
            response = await withBackoff(() =>
              textAi.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                },
              }),
            );
          }
        }

        let transcript = (response.text ?? '').trim();
        // Clean common silence/noise placeholder outputs from transcription models
        if (
          /^(?:\[.*(?:silence|no speech|noise|inaudible|blank|music).*\]|\(.*(?:silence|no speech|noise|inaudible|blank|music).*\)|\.{1,3}|-+|""|''|none|empty)$/i.test(
            transcript,
          )
        ) {
          transcript = '';
        }

        res.json({ transcript });
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        console.error('Meeting /transcribe error:', rawMsg.slice(0, 400));
        const mapped = classifyUpstreamError(err);
        res.status(mapped.status).json({ error: mapped.message });
      }
    },
  );

  return router;
}
