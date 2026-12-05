export type ExistingEmailProvider = 'resend' | 'brevo' | 'sendgrid';

export interface MeetingIntegrationStatus {
  search: {
    configured: boolean;
    provider: 'google-search-grounding';
  };
  email: {
    configured: boolean;
    provider: ExistingEmailProvider | 'unconfigured';
    providerLabel: string;
    sharedWithVoiceBot: boolean;
    fromConfigured: boolean;
    fromDomain: string | null;
    adminEmailConfigured: boolean;
    adminEmailMasked: string | null;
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

export interface EmailActivityItem {
  id: string;
  subject: string;
  to: string;
  from?: string;
  status: string;
  timestamp: string;
  source: 'provider_api' | 'crm_leads' | 'meeting_session';
}

export interface EmailDomainSummary {
  name: string;
  status: string;
  region?: string;
}

export interface EmailActivitySnapshot {
  ok: boolean;
  provider: ExistingEmailProvider | 'unconfigured';
  configured: boolean;
  sharedWithVoiceBot: boolean;
  fromConfigured: boolean;
  fromDomain: string | null;
  adminEmailConfigured: boolean;
  adminEmailMasked: string | null;
  apiKeyScope: 'full_read_write' | 'send_only' | 'invalid_key' | 'unknown' | 'unconfigured';
  canReadProviderActivity: boolean;
  hasFullInboxRead: boolean;
  fetchedAtIso: string;
  items: EmailActivityItem[];
  domains?: EmailDomainSummary[];
  audienceCount?: number;
  broadcastCount?: number;
  sessionSentCount: number;
  stats: {
    totalRetrieved: number;
    delivered: number;
    pendingOrQueued: number;
    bouncedOrFailed: number;
    opened?: number;
    clicked?: number;
    last24hCount?: number;
    last7dCount?: number;
    deliveryRatePct?: number;
    openRatePct?: number;
    clickRatePct?: number;
    bounceRatePct?: number;
  };
  limitationNote?: string;
  error?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;
const EMERGENCY_DIGITS = new Set(['911', '999', '112', '000', '110', '119']);
const MAX_SESSION_DISPATCHES = 50;
const recentMeetingDispatches: EmailActivityItem[] = [];

function stripHeaderControls(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\r\n\0\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeMultiline(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\0\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, '')
    .trim()
    .slice(0, maxLen);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractRawEmailAddress(value: string): string {
  const bracketMatch = value.match(/<([^>]+)>/);
  return (bracketMatch?.[1] ?? value).trim();
}

function extractEmailDomain(value: string): string | null {
  const addr = extractRawEmailAddress(value);
  const atIdx = addr.lastIndexOf('@');
  if (atIdx < 1 || atIdx >= addr.length - 1) return null;
  return addr.slice(atIdx + 1).toLowerCase();
}

function maskEmailAddress(value: string): string | null {
  const addr = extractRawEmailAddress(value);
  if (!EMAIL_REGEX.test(addr)) return null;
  const [local, domain] = addr.split('@');
  if (!local || !domain) return null;
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain.toLowerCase()}`;
}

function computeRatePct(part: number, total: number): number | undefined {
  if (!total || total <= 0) return undefined;
  return Math.round((part / total) * 1000) / 10;
}

function recordMeetingDispatch(item: EmailActivityItem): void {
  recentMeetingDispatches.unshift(item);
  if (recentMeetingDispatches.length > MAX_SESSION_DISPATCHES) {
    recentMeetingDispatches.length = MAX_SESSION_DISPATCHES;
  }
}

export function sanitizeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractDomainLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
}

/**
 * Reuses the EXACT existing server-side email environment variables used by
 * server/emailNotifier.ts (the deployed Voice Bot & Brief notifier) without
 * modifying, replacing, or reconnecting it. Zero secret values ever leave the server.
 */
function readExistingEmailConfig(): {
  provider: ExistingEmailProvider | null;
  apiKey: string;
  fromAddress: string;
  fromConfigured: boolean;
  fromDomain: string | null;
  adminEmail: string;
  adminEmailConfigured: boolean;
  adminEmailMasked: string | null;
  baseUrlOverride: string | null;
} {
  const apiKey = (process.env.EMAIL_API_KEY || '').trim();
  const explicit = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const rawFrom = stripHeaderControls(process.env.EMAIL_FROM, 200);
  const rawAdmin = stripHeaderControls(process.env.ADMIN_EMAIL, 180);
  const adminEmailConfigured = EMAIL_REGEX.test(rawAdmin);
  const adminEmail = adminEmailConfigured ? rawAdmin : 'mevroai@gmail.com';

  let provider: ExistingEmailProvider | null = null;
  if (explicit === 'resend' || explicit === 'brevo' || explicit === 'sendgrid') {
    provider = explicit;
  } else if (apiKey.startsWith('re_')) {
    provider = 'resend';
  } else if (apiKey.startsWith('xkeysib-')) {
    provider = 'brevo';
  } else if (apiKey.startsWith('SG.')) {
    provider = 'sendgrid';
  } else if (apiKey) {
    provider = 'resend';
  }

  let baseUrlOverride: string | null = null;
  const rawBaseUrl = (process.env.EMAIL_API_BASE_URL || '').trim();
  if (rawBaseUrl) {
    try {
      const parsed = new URL(rawBaseUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        baseUrlOverride = parsed.toString().replace(/\/+$/, '');
      }
    } catch {
      baseUrlOverride = null;
    }
  }

  const fromAddress = rawFrom || 'Mevro AI <onboarding@resend.dev>';

  return {
    provider,
    apiKey,
    fromAddress,
    fromConfigured: Boolean(rawFrom),
    fromDomain: extractEmailDomain(fromAddress),
    adminEmail,
    adminEmailConfigured,
    adminEmailMasked: maskEmailAddress(adminEmail),
    baseUrlOverride,
  };
}

function readCallingConfig(): {
  configured: boolean;
  accountSid: string;
  authToken: string;
  fromNumber: string;
} {
  const accountSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const authToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const fromNumber = (process.env.TWILIO_FROM_NUMBER || '').trim();
  const validSid = /^AC[a-zA-Z0-9]{32}$/.test(accountSid);
  const validFrom = E164_PHONE_REGEX.test(fromNumber);
  return {
    configured: Boolean(validSid && authToken.length >= 16 && validFrom),
    accountSid,
    authToken,
    fromNumber,
  };
}

export function getMeetingIntegrationStatus(): MeetingIntegrationStatus {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const emailCfg = readExistingEmailConfig();
  const callingCfg = readCallingConfig();

  const emailProviderLabel =
    emailCfg.provider === 'resend'
      ? 'Resend (shared with Voice Bot)'
      : emailCfg.provider === 'brevo'
        ? 'Brevo (shared with Voice Bot)'
        : emailCfg.provider === 'sendgrid'
          ? 'SendGrid (shared with Voice Bot)'
          : 'Not configured';

  const emailConfigured = Boolean(emailCfg.provider && emailCfg.apiKey);
  const senderSummary = emailCfg.fromConfigured
    ? `verified sender @${emailCfg.fromDomain ?? 'configured'}`
    : `default sender @${emailCfg.fromDomain ?? 'resend.dev'}`;
  const adminSummary = emailCfg.adminEmailMasked
    ? `admin email ${emailCfg.adminEmailMasked}`
    : 'admin email set';

  return {
    search: {
      configured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
      provider: 'google-search-grounding',
    },
    email: {
      configured: emailConfigured,
      provider: emailConfigured && emailCfg.provider ? emailCfg.provider : 'unconfigured',
      providerLabel: emailProviderLabel,
      sharedWithVoiceBot: true,
      fromConfigured: emailCfg.fromConfigured,
      fromDomain: emailCfg.fromDomain,
      adminEmailConfigured: emailCfg.adminEmailConfigured,
      adminEmailMasked: emailCfg.adminEmailMasked,
      canReadProviderActivity: emailConfigured,
      canSendApprovedDraft: emailConfigured,
      hasFullInboxRead: false,
      note: emailConfigured
        ? `Sharing the exact same server-side email credentials as your Voice Bot (${emailProviderLabel}, ${senderSummary}, ${adminSummary}). Sends approved drafts & insight reports and reads outbound delivery logs when your API key includes read permissions.`
        : 'Existing transactional email secrets (EMAIL_PROVIDER / EMAIL_API_KEY / EMAIL_FROM / ADMIN_EMAIL) are not currently set in server Secrets. Email Expert can still analyze your signed-in Mevro AI Firestore lead records and prepare drafts awaiting approval.',
    },
    calling: {
      configured: callingCfg.configured,
      provider: callingCfg.configured ? 'twilio' : 'unconfigured',
      providerLabel: callingCfg.configured ? 'Twilio Programmable Voice' : 'Not configured',
      note: callingCfg.configured
        ? 'Twilio calling provider ready. Every outbound call still requires your explicit click approval.'
        : 'No calling provider is connected yet. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in server Secrets to initiate live external calls.',
    },
  };
}

/**
 * Queries real read-only outbound email activity & marketing insights from the
 * existing configured transactional provider shared with the Voice Bot.
 */
export async function fetchExistingEmailActivity(): Promise<EmailActivitySnapshot> {
  const fetchedAtIso = new Date().toISOString();
  const cfg = readExistingEmailConfig();
  const baseMeta = {
    sharedWithVoiceBot: true,
    fromConfigured: cfg.fromConfigured,
    fromDomain: cfg.fromDomain,
    adminEmailConfigured: cfg.adminEmailConfigured,
    adminEmailMasked: cfg.adminEmailMasked,
    sessionSentCount: recentMeetingDispatches.length,
  };

  if (!cfg.provider || !cfg.apiKey) {
    return {
      ok: false,
      provider: 'unconfigured',
      configured: false,
      ...baseMeta,
      apiKeyScope: 'unconfigured',
      canReadProviderActivity: false,
      hasFullInboxRead: false,
      fetchedAtIso,
      items: recentMeetingDispatches.slice(0, 15),
      stats: {
        totalRetrieved: recentMeetingDispatches.length,
        delivered: recentMeetingDispatches.length,
        pendingOrQueued: 0,
        bouncedOrFailed: 0,
      },
      limitationNote:
        'EMAIL_API_KEY is not configured in server Secrets. Only signed-in Firestore lead email records (if available) can be inspected.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    if (cfg.provider === 'resend') {
      const resendBase = cfg.baseUrlOverride ?? 'https://api.resend.com';
      const authHeaders = {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: 'application/json',
      };

      const res = await fetch(`${resendBase}/emails?limit=50`, {
        method: 'GET',
        headers: authHeaders,
        signal: controller.signal,
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          name?: string;
          message?: string;
        };
        const errName = stripHeaderControls(errJson.name || '', 60).toLowerCase();
        const errMsg = stripHeaderControls(errJson.message || '', 160).toLowerCase();
        const isSendOnly =
          errName === 'restricted_api_key' ||
          errMsg.includes('restricted') ||
          errMsg.includes('only send');
        const isInvalidKey =
          errName === 'validation_error' ||
          errName === 'invalid_api_key' ||
          errMsg.includes('invalid') ||
          errMsg.includes('api key is invalid');

        const apiKeyScope: EmailActivitySnapshot['apiKeyScope'] = isSendOnly
          ? 'send_only'
          : isInvalidKey
            ? 'invalid_key'
            : res.status === 401 || res.status === 403
              ? 'send_only'
              : 'unknown';

        const limitationNote = isSendOnly
          ? 'Connected using the same Resend API key as your Voice Bot, which is currently set to Sending Access only ("restricted_api_key"). It CAN send approved emails and insight reports, but Resend blocks reading sent-email logs, domains, or audiences until the key is changed to Full Access in Resend Dashboard -> API Keys.'
          : isInvalidKey
            ? 'Resend rejected the shared EMAIL_API_KEY as invalid or expired (HTTP ' +
              res.status +
              '). Verify EMAIL_API_KEY in server Secrets.'
            : res.status === 401 || res.status === 403
              ? `Resend denied read access (HTTP ${res.status}${errName ? `: ${errName}` : ''}). The shared key may be restricted to sending only; switch to a Full Access key in Resend to unlock delivery, open, and click logs.`
              : `Resend API returned HTTP ${res.status} while checking recent email activity.`;

        return {
          ok: false,
          provider: 'resend',
          configured: true,
          ...baseMeta,
          apiKeyScope,
          canReadProviderActivity: false,
          hasFullInboxRead: false,
          fetchedAtIso,
          items: recentMeetingDispatches.slice(0, 20),
          stats: {
            totalRetrieved: recentMeetingDispatches.length,
            delivered: recentMeetingDispatches.length,
            pendingOrQueued: 0,
            bouncedOrFailed: 0,
          },
          limitationNote,
        };
      }

      const json = (await res.json().catch(() => ({}))) as {
        data?: Array<{
          id?: string;
          subject?: string;
          to?: string[] | string;
          from?: string;
          last_event?: string;
          created_at?: string;
        }>;
      };

      // When Full Access is enabled, fetch verified domains, audiences & broadcasts in parallel
      const [domainsRes, audiencesRes, broadcastsRes] = await Promise.allSettled([
        fetch(`${resendBase}/domains`, { method: 'GET', headers: authHeaders, signal: controller.signal }),
        fetch(`${resendBase}/audiences`, { method: 'GET', headers: authHeaders, signal: controller.signal }),
        fetch(`${resendBase}/broadcasts`, { method: 'GET', headers: authHeaders, signal: controller.signal }),
      ]);

      let domains: EmailDomainSummary[] | undefined;
      if (domainsRes.status === 'fulfilled' && domainsRes.value.ok) {
        const dJson = (await domainsRes.value.json().catch(() => ({}))) as {
          data?: Array<{ name?: string; status?: string; region?: string }>;
        };
        if (Array.isArray(dJson.data)) {
          domains = dJson.data.slice(0, 12).map((d) => ({
            name: stripHeaderControls(d.name || '', 120),
            status: stripHeaderControls(d.status || 'unknown', 40),
            region: d.region ? stripHeaderControls(d.region, 40) : undefined,
          }));
        }
      }

      let audienceCount: number | undefined;
      if (audiencesRes.status === 'fulfilled' && audiencesRes.value.ok) {
        const aJson = (await audiencesRes.value.json().catch(() => ({}))) as { data?: unknown[] };
        if (Array.isArray(aJson.data)) audienceCount = aJson.data.length;
      }

      let broadcastCount: number | undefined;
      if (broadcastsRes.status === 'fulfilled' && broadcastsRes.value.ok) {
        const bJson = (await broadcastsRes.value.json().catch(() => ({}))) as { data?: unknown[] };
        if (Array.isArray(bJson.data)) broadcastCount = bJson.data.length;
      }

      const rows = Array.isArray(json.data) ? json.data : [];
      const items: EmailActivityItem[] = rows.slice(0, 50).map((row, idx) => ({
        id: String(row.id || `resend_${idx}`),
        subject: stripHeaderControls(row.subject || '(No subject)', 160),
        to: Array.isArray(row.to)
          ? row.to.map((addr) => maskEmailAddress(String(addr)) || String(addr)).join(', ').slice(0, 160)
          : (maskEmailAddress(String(row.to || '')) || String(row.to || '')).slice(0, 160),
        from: stripHeaderControls(row.from || '', 160),
        status: stripHeaderControls(row.last_event || 'sent', 40),
        timestamp: stripHeaderControls(row.created_at || fetchedAtIso, 40),
        source: 'provider_api',
      }));

      const nowMs = Date.now();
      const last24hCount = items.filter((i) => {
        const ts = Date.parse(i.timestamp);
        return Number.isFinite(ts) && nowMs - ts <= 86400_000;
      }).length;
      const last7dCount = items.filter((i) => {
        const ts = Date.parse(i.timestamp);
        return Number.isFinite(ts) && nowMs - ts <= 7 * 86400_000;
      }).length;

      const delivered = items.filter((i) => /deliver|open|click|sent/i.test(i.status)).length;
      const bounced = items.filter((i) => /bounce|fail|complain|suppress/i.test(i.status)).length;
      const opened = items.filter((i) => /open/i.test(i.status)).length;
      const clicked = items.filter((i) => /click/i.test(i.status)).length;

      return {
        ok: true,
        provider: 'resend',
        configured: true,
        ...baseMeta,
        apiKeyScope: 'full_read_write',
        canReadProviderActivity: true,
        hasFullInboxRead: false,
        fetchedAtIso,
        items: items.slice(0, 30),
        ...(domains ? { domains } : {}),
        ...(typeof audienceCount === 'number' ? { audienceCount } : {}),
        ...(typeof broadcastCount === 'number' ? { broadcastCount } : {}),
        stats: {
          totalRetrieved: items.length,
          delivered,
          pendingOrQueued: Math.max(0, items.length - delivered - bounced),
          bouncedOrFailed: bounced,
          opened,
          clicked,
          last24hCount,
          last7dCount,
          deliveryRatePct: computeRatePct(delivered, items.length),
          openRatePct: computeRatePct(opened, delivered || items.length),
          clickRatePct: computeRatePct(clicked, delivered || items.length),
          bounceRatePct: computeRatePct(bounced, items.length),
        },
        limitationNote:
          'Resend is an outbound transactional & broadcast email service: live sent delivery events, opens, clicks, and domains were retrieved using your Voice Bot Resend key. Incoming personal mailbox replies are separate from Resend.',
      };
    }

    if (cfg.provider === 'brevo') {
      const brevoBase = cfg.baseUrlOverride ?? 'https://api.brevo.com';
      const today = fetchedAtIso.slice(0, 10);
      const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
      const url = `${brevoBase}/v3/smtp/statistics/events?limit=50&startDate=${weekAgo}&endDate=${today}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'api-key': cfg.apiKey,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        return {
          ok: false,
          provider: 'brevo',
          configured: true,
          ...baseMeta,
          apiKeyScope: res.status === 401 || res.status === 403 ? 'send_only' : 'unknown',
          canReadProviderActivity: false,
          hasFullInboxRead: false,
          fetchedAtIso,
          items: recentMeetingDispatches.slice(0, 20),
          stats: {
            totalRetrieved: recentMeetingDispatches.length,
            delivered: recentMeetingDispatches.length,
            pendingOrQueued: 0,
            bouncedOrFailed: 0,
          },
          limitationNote:
            res.status === 401 || res.status === 403
              ? 'Your existing Voice Bot Brevo key lacks permission to read SMTP statistics events.'
              : `Brevo API returned HTTP ${res.status} while checking recent email activity.`,
        };
      }

      const json = (await res.json().catch(() => ({}))) as {
        events?: Array<{
          messageId?: string;
          subject?: string;
          email?: string;
          from?: string;
          event?: string;
          date?: string;
        }>;
      };

      const rows = Array.isArray(json.events) ? json.events : [];
      const items: EmailActivityItem[] = rows.slice(0, 50).map((row, idx) => ({
        id: String(row.messageId || `brevo_${idx}`),
        subject: stripHeaderControls(row.subject || '(No subject)', 160),
        to: (maskEmailAddress(String(row.email || '')) || stripHeaderControls(row.email || '', 160)).slice(0, 160),
        from: stripHeaderControls(row.from || '', 160),
        status: stripHeaderControls(row.event || 'sent', 40),
        timestamp: stripHeaderControls(row.date || fetchedAtIso, 40),
        source: 'provider_api',
      }));

      const delivered = items.filter((i) => /deliver|open|click|request/i.test(i.status)).length;
      const bounced = items.filter((i) => /bounce|block|error|invalid|spam/i.test(i.status)).length;
      const opened = items.filter((i) => /open/i.test(i.status)).length;
      const clicked = items.filter((i) => /click/i.test(i.status)).length;

      return {
        ok: true,
        provider: 'brevo',
        configured: true,
        ...baseMeta,
        apiKeyScope: 'full_read_write',
        canReadProviderActivity: true,
        hasFullInboxRead: false,
        fetchedAtIso,
        items: items.slice(0, 30),
        stats: {
          totalRetrieved: items.length,
          delivered,
          pendingOrQueued: Math.max(0, items.length - delivered - bounced),
          bouncedOrFailed: bounced,
          opened,
          clicked,
          last7dCount: items.length,
          deliveryRatePct: computeRatePct(delivered, items.length),
          openRatePct: computeRatePct(opened, delivered || items.length),
          clickRatePct: computeRatePct(clicked, delivered || items.length),
          bounceRatePct: computeRatePct(bounced, items.length),
        },
        limitationNote:
          'Brevo SMTP event logs from the last 7 days were retrieved via your Voice Bot Brevo key. Incoming personal mailbox folders are separate from transactional SMTP logs.',
      };
    }

    // SendGrid stats endpoint
    const sgBase = cfg.baseUrlOverride ?? 'https://api.sendgrid.com';
    const startDate = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
    const res = await fetch(`${sgBase}/v3/stats?start_date=${startDate}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        provider: 'sendgrid',
        configured: true,
        ...baseMeta,
        apiKeyScope: res.status === 401 || res.status === 403 ? 'send_only' : 'unknown',
        canReadProviderActivity: false,
        hasFullInboxRead: false,
        fetchedAtIso,
        items: recentMeetingDispatches.slice(0, 20),
        stats: {
          totalRetrieved: recentMeetingDispatches.length,
          delivered: recentMeetingDispatches.length,
          pendingOrQueued: 0,
          bouncedOrFailed: 0,
        },
        limitationNote:
          res.status === 401 || res.status === 403
            ? 'Your existing Voice Bot SendGrid key is scoped for sending only and does not include stats.read.'
            : `SendGrid API returned HTTP ${res.status} while checking email activity.`,
      };
    }

    const days = (await res.json().catch(() => [])) as Array<{
      date?: string;
      stats?: Array<{
        metrics?: {
          requests?: number;
          delivered?: number;
          bounces?: number;
          blocks?: number;
          opens?: number;
          clicks?: number;
        };
      }>;
    }>;

    let requests = 0;
    let delivered = 0;
    let bounced = 0;
    let opened = 0;
    let clicked = 0;
    const items: EmailActivityItem[] = [];

    for (const day of Array.isArray(days) ? days : []) {
      const m = day.stats?.[0]?.metrics;
      if (!m) continue;
      requests += m.requests ?? 0;
      delivered += m.delivered ?? 0;
      bounced += (m.bounces ?? 0) + (m.blocks ?? 0);
      opened += m.opens ?? 0;
      clicked += m.clicks ?? 0;
      if ((m.requests ?? 0) > 0) {
        items.push({
          id: `sg_${day.date}`,
          subject: `Daily SendGrid aggregate (${m.requests} sent, ${m.opens ?? 0} opens)`,
          to: 'All recipients',
          status: `${m.delivered ?? 0} delivered`,
          timestamp: String(day.date || fetchedAtIso),
          source: 'provider_api',
        });
      }
    }

    return {
      ok: true,
      provider: 'sendgrid',
      configured: true,
      ...baseMeta,
      apiKeyScope: 'full_read_write',
      canReadProviderActivity: true,
      hasFullInboxRead: false,
      fetchedAtIso,
      items,
      stats: {
        totalRetrieved: requests,
        delivered,
        pendingOrQueued: Math.max(0, requests - delivered - bounced),
        bouncedOrFailed: bounced,
        opened,
        clicked,
        last7dCount: requests,
        deliveryRatePct: computeRatePct(delivered, requests),
        openRatePct: computeRatePct(opened, delivered || requests),
        clickRatePct: computeRatePct(clicked, delivered || requests),
        bounceRatePct: computeRatePct(bounced, requests),
      },
      limitationNote:
        'SendGrid 7-day aggregate delivery stats were retrieved via your Voice Bot SendGrid key. Individual inbound replies require a separate mailbox API.',
    };
  } catch {
    return {
      ok: false,
      provider: cfg.provider,
      configured: true,
      ...baseMeta,
      apiKeyScope: 'unknown',
      canReadProviderActivity: false,
      hasFullInboxRead: false,
      fetchedAtIso,
      items: recentMeetingDispatches.slice(0, 20),
      stats: {
        totalRetrieved: recentMeetingDispatches.length,
        delivered: recentMeetingDispatches.length,
        pendingOrQueued: 0,
        bouncedOrFailed: 0,
      },
      error: 'Timed out or could not reach the email provider API.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

function buildBrandedMeetingEmailHtml(subject: string, bodyText: string): string {
  return `
    <div style="background:#050807;color:#f4f7f6;font-family:Inter,system-ui,-apple-system,sans-serif;padding:24px;">
      <div style="max-width:660px;margin:0 auto;background:#0a110e;border:1px solid #1e3a2d;border-radius:12px;overflow:hidden;">
        <div style="padding:18px 24px;background:#081610;border-bottom:1px solid #1e3a2d;">
          <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#35e69a;font-weight:700;">Mevro AI · Email Expert</div>
          <h1 style="margin:6px 0 0;font-size:18px;color:#ffffff;">${escapeHtml(subject)}</h1>
        </div>
        <div style="padding:22px 24px;font-size:14px;line-height:1.65;color:#e6f2ec;white-space:pre-wrap;">${escapeHtml(bodyText)}</div>
        <div style="padding:12px 24px;background:#060c09;border-top:1px solid #182e24;font-size:11px;color:#8fa19a;">
          Sent via Mevro AI Team Meeting (approved by host)
        </div>
      </div>
    </div>
  `;
}

/**
 * Dispatches an EXPLICITLY USER-APPROVED email draft through the exact same
 * server-side transactional email provider, EMAIL_FROM, and ADMIN_EMAIL used by
 * the Voice Bot (server/emailNotifier.ts). Never called without user approval.
 */
export async function sendApprovedEmailDraft(params: {
  to: string;
  subject: string;
  bodyText: string;
  useAdminEmail?: boolean;
}): Promise<{
  ok: boolean;
  provider: ExistingEmailProvider | 'unconfigured';
  messageId?: string;
  sentToMasked?: string;
  error?: string;
}> {
  const cfg = readExistingEmailConfig();
  const rawTo = stripHeaderControls(params.to, 180);
  const requestedAdminToken =
    params.useAdminEmail === true ||
    /^admin(_email)?$|^@admin$|^my\s*admin\s*email$/i.test(rawTo);
  const to = requestedAdminToken ? cfg.adminEmail : rawTo;
  const subject = stripHeaderControls(params.subject, 200);
  const bodyText = sanitizeMultiline(params.bodyText, 12000);

  if (!EMAIL_REGEX.test(to)) {
    return {
      ok: false,
      provider: 'unconfigured',
      error: 'A valid recipient email address is required (or select Send to Admin Email).',
    };
  }
  if (!subject || !bodyText) {
    return { ok: false, provider: 'unconfigured', error: 'Both email subject and body are required.' };
  }

  if (!cfg.provider || !cfg.apiKey) {
    return {
      ok: false,
      provider: 'unconfigured',
      error: 'Existing email provider is not configured in server Secrets (EMAIL_PROVIDER / EMAIL_API_KEY). Draft was NOT sent.',
    };
  }

  const htmlBody = buildBrandedMeetingEmailHtml(subject, bodyText);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    let endpoint = '';
    let headers: Record<string, string> = {};
    let payload: Record<string, unknown> = {};

    if (cfg.provider === 'resend') {
      endpoint = `${cfg.baseUrlOverride ?? 'https://api.resend.com'}/emails`;
      headers = { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' };
      payload = {
        from: cfg.fromAddress,
        to: [to],
        reply_to: cfg.adminEmail,
        subject,
        text: bodyText,
        html: htmlBody,
      };
    } else if (cfg.provider === 'brevo') {
      endpoint = `${cfg.baseUrlOverride ?? 'https://api.brevo.com'}/v3/smtp/email`;
      headers = { 'api-key': cfg.apiKey, 'Content-Type': 'application/json' };
      const senderEmail = extractRawEmailAddress(cfg.fromAddress);
      payload = {
        sender: { email: senderEmail, name: 'Mevro AI' },
        to: [{ email: to }],
        replyTo: { email: cfg.adminEmail },
        subject,
        textContent: bodyText,
        htmlContent: htmlBody,
      };
    } else {
      endpoint = `${cfg.baseUrlOverride ?? 'https://api.sendgrid.com'}/v3/mail/send`;
      headers = { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' };
      const senderEmail = extractRawEmailAddress(cfg.fromAddress);
      payload = {
        personalizations: [{ to: [{ email: to }] }],
        from: { email: senderEmail, name: 'Mevro AI' },
        reply_to: { email: cfg.adminEmail },
        subject,
        content: [
          { type: 'text/plain', value: bodyText },
          { type: 'text/html', value: htmlBody },
        ],
      };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (res.ok) {
      const json = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string };
      const messageId =
        json.id || json.messageId || res.headers.get('x-message-id') || `msg_${Date.now()}`;
      const sentToMasked = maskEmailAddress(to) || 'recipient';
      recordMeetingDispatch({
        id: messageId,
        subject,
        to: sentToMasked,
        from: cfg.fromDomain ? `@${cfg.fromDomain}` : undefined,
        status: 'sent',
        timestamp: new Date().toISOString(),
        source: 'meeting_session',
      });
      return {
        ok: true,
        provider: cfg.provider,
        messageId,
        sentToMasked,
      };
    }

    const errJson = (await res.json().catch(() => ({}))) as { name?: string; message?: string };
    const safeErrCode = stripHeaderControls(errJson.name || '', 50);
    const hint =
      res.status === 403 && !cfg.fromConfigured
        ? ' Your sender is using the default Resend test domain; verify a domain and set EMAIL_FROM in Secrets to send to external recipients.'
        : ' Verify sender domain (EMAIL_FROM) and API key permissions in server Secrets.';

    return {
      ok: false,
      provider: cfg.provider,
      error: `Email provider returned HTTP ${res.status}${safeErrCode ? ` (${safeErrCode})` : ''}.${hint}`,
    };
  } catch {
    return {
      ok: false,
      provider: cfg.provider,
      error: 'Could not reach the configured email provider. Draft was NOT sent.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Initiates an EXPLICITLY USER-APPROVED outbound call via Twilio Programmable Voice.
 * Never claims a call was placed unless Twilio confirms with HTTP 2xx and returns a Call SID.
 */
export async function placeApprovedOutboundCall(params: {
  toNumber: string;
  prospectName: string;
  scriptText: string;
}): Promise<{
  ok: boolean;
  provider: 'twilio' | 'unconfigured';
  callSid?: string;
  callStatus?: string;
  error?: string;
}> {
  const normalized = typeof params.toNumber === 'string' ? params.toNumber.replace(/[\s().-]+/g, '').trim() : '';
  const digitsOnly = normalized.replace(/\D/g, '');
  if (!E164_PHONE_REGEX.test(normalized) || EMERGENCY_DIGITS.has(digitsOnly)) {
    return {
      ok: false,
      provider: 'unconfigured',
      error: 'Enter a valid E.164 phone number (e.g. +14155550199). Short/emergency numbers are blocked.',
    };
  }

  const scriptText = sanitizeMultiline(params.scriptText, 1200);
  if (!scriptText) {
    return { ok: false, provider: 'unconfigured', error: 'A calling script is required before placing a call.' };
  }

  const cfg = readCallingConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      provider: 'unconfigured',
      error:
        'No calling provider is configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in server Secrets to initiate live external calls. No call was placed.',
    };
  }

  const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Pause length="1"/><Say voice="Polly.Matthew">${escapeXml(scriptText)}</Say></Response>`;
  const formBody = new URLSearchParams({
    To: normalized,
    From: cfg.fromNumber,
    Twiml: twiml,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  const authHeader = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');

  try {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}/Calls.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: formBody.toString(),
        signal: controller.signal,
      },
    );

    const json = (await res.json().catch(() => ({}))) as {
      sid?: string;
      status?: string;
      message?: string;
    };

    if (res.ok && json.sid) {
      return {
        ok: true,
        provider: 'twilio',
        callSid: json.sid,
        callStatus: json.status || 'queued',
      };
    }

    return {
      ok: false,
      provider: 'twilio',
      error: `Twilio rejected the call request (HTTP ${res.status}). No call was completed.`,
    };
  } catch {
    return {
      ok: false,
      provider: 'twilio',
      error: 'Could not reach Twilio calling API. No call was completed.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
