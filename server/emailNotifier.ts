export type EmailProviderName = 'resend' | 'brevo' | 'sendgrid';
export type LeadQualification = 'hot' | 'warm' | 'cold' | 'not_qualified';
export type EmailDeliveryStatus = 'sent' | 'failed' | 'pending_config';

export interface LeadNotificationInput {
  leadId: string;
  sourceMode: 'voice' | 'chat' | 'form';
  fullName: string;
  businessName: string;
  businessEmail: string;
  contactNumber?: string;
  country?: string;
  websiteUrl?: string;
  businessType: string;
  selectedServices: string[];
  operationalProblem: string;
  desiredFeatures?: string;
  expectedOutcome?: string;
  preferredTimeline?: string;
  budgetExpectations?: string;
  customerQuestions?: string;
  existingSoftware?: string;
  weeklyManualHours?: number;
  estimatedAutomatablePct?: number;
  dailyInquiries?: number;
  budgetConfirmed?: boolean;
  handoverRequested?: boolean;
  contactPermission: boolean;
  leadQualification?: LeadQualification;
  additionalFeedback?: string;
  conversationSummary?: string;
}

export interface EmailNotificationResult {
  ok: boolean;
  leadId: string;
  emailSent: boolean;
  emailNotificationStatus: EmailDeliveryStatus;
  provider: EmailProviderName | 'unconfigured';
  deduplicated?: boolean;
  messageId?: string;
  message: string;
  error?: string;
}

const EMAIL_SUBJECT = 'New Potential Client Lead — Mevro AI';
const DEFAULT_ADMIN_EMAIL = 'mevroai@gmail.com';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SERVICE_NAME_MAP: Record<string, string> = {
  'whatsapp-sales': 'WhatsApp AI Sales Agent',
  'appointment-booking': 'AI Appointment Booking Agent',
  'customer-support': 'AI Customer Support Agent',
  'lead-qualification': 'AI Lead Qualification Agent',
  'voice-receptionist': 'AI Voice Receptionist',
  'business-reporting': 'AI Business Reporting Agent',
  'custom-workflow': 'Custom AI Agents & Workflow Automation',
};

const VALID_SERVICE_IDS = new Set(Object.keys(SERVICE_NAME_MAP));
const VALID_QUALIFICATIONS = new Set<LeadQualification>([
  'hot',
  'warm',
  'cold',
  'not_qualified',
]);

// Deduplication cache prevents duplicate admin emails on retries or rapid resubmissions
const DEDUPE_TTL_MS = 10 * 60 * 1000;
const recentSentByLeadId = new Map<string, { ts: number; messageId?: string }>();
const recentSentBySignature = new Map<string, { ts: number; leadId: string; messageId?: string }>();

function pruneDedupeCaches(now: number): void {
  for (const [key, entry] of recentSentByLeadId.entries()) {
    if (now - entry.ts > DEDUPE_TTL_MS) recentSentByLeadId.delete(key);
  }
  for (const [key, entry] of recentSentBySignature.entries()) {
    if (now - entry.ts > DEDUPE_TTL_MS) recentSentBySignature.delete(key);
  }
}

export function clearNotificationDedupeCacheForTests(): void {
  recentSentByLeadId.clear();
  recentSentBySignature.clear();
}

function stripControlChars(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\r\n\0\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeMultilineText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\0\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, '')
    .trim()
    .slice(0, maxLen);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatQualificationLabel(q: LeadQualification): string {
  switch (q) {
    case 'hot':
      return 'HOT LEAD';
    case 'warm':
      return 'WARM LEAD';
    case 'cold':
      return 'COLD LEAD';
    case 'not_qualified':
      return 'NOT QUALIFIED';
  }
}

function recommendNextAction(q: LeadQualification, handoverRequested: boolean): string {
  if (q === 'hot' || handoverRequested) {
    return 'Prioritize within 2 hours: reply to prospect email/WhatsApp to schedule technical consultation and scope verification.';
  }
  if (q === 'warm') {
    return 'Send tailored Mevro AI service walkthrough & confirm timeline within 24 hours.';
  }
  if (q === 'cold') {
    return 'Follow up with introductory overview and $200/service workflow examples.';
  }
  return 'Review inquiry details and archive or send general information.';
}

function resolveEmailProvider(): {
  provider: EmailProviderName | null;
  apiKey: string;
  fromAddress: string;
  adminEmail: string;
  baseUrlOverride: string | null;
} {
  const rawAdmin = stripControlChars(process.env.ADMIN_EMAIL, 180);
  const adminEmail = EMAIL_REGEX.test(rawAdmin) ? rawAdmin : DEFAULT_ADMIN_EMAIL;
  const apiKey = (process.env.EMAIL_API_KEY || '').trim();
  const explicitProvider = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const rawFrom = stripControlChars(process.env.EMAIL_FROM, 200);

  let provider: EmailProviderName | null = null;
  if (explicitProvider === 'resend' || explicitProvider === 'brevo' || explicitProvider === 'sendgrid') {
    provider = explicitProvider;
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

  const fromAddress = rawFrom || `Mevro AI Leads <onboarding@resend.dev>`;

  return {
    provider,
    apiKey,
    fromAddress,
    adminEmail,
    baseUrlOverride,
  };
}

function formatLeadEmailContent(sanitized: {
  leadId: string;
  sourceMode: 'voice' | 'chat' | 'form';
  fullName: string;
  businessName: string;
  businessEmail: string;
  contactNumber: string;
  country: string;
  websiteUrl: string;
  businessType: string;
  serviceNames: string[];
  quotedTotalUsd: number;
  operationalProblem: string;
  desiredFeatures: string;
  expectedOutcome: string;
  preferredTimeline: string;
  budgetExpectations: string;
  customerQuestions: string;
  existingSoftware: string;
  weeklyManualHours: number;
  estimatedAutomatablePct: number;
  estimatedHoursSaved: number;
  dailyInquiries: number;
  budgetConfirmed: boolean;
  handoverRequested: boolean;
  leadQualification: LeadQualification;
  additionalFeedback: string;
  conversationSummary: string;
  submittedAtIso: string;
}) {
  const qualificationLabel = formatQualificationLabel(sanitized.leadQualification);
  const interestLevel =
    sanitized.leadQualification === 'hot'
      ? 'High Interest (Ready to Discuss / Proceed)'
      : sanitized.leadQualification === 'warm'
        ? 'Moderate Interest (Exploring Fit & Requirements)'
        : sanitized.leadQualification === 'cold'
          ? 'Early Exploration (Longer-Term)'
          : 'Informational Only';
  const nextAction = recommendNextAction(sanitized.leadQualification, sanitized.handoverRequested);

  const textBody = [
    'NEW POTENTIAL CLIENT LEAD — MEVRO AI',
    `Submitted At: ${sanitized.submittedAtIso}`,
    `Lead ID: ${sanitized.leadId}`,
    `Source Channel: ${sanitized.sourceMode.toUpperCase()}`,
    '',
    '1. CUSTOMER INFORMATION',
    `Full Name: ${sanitized.fullName}`,
    `Business / Company Name: ${sanitized.businessName}`,
    `Email Address: ${sanitized.businessEmail}`,
    `Phone / WhatsApp Number: ${sanitized.contactNumber || 'Not provided'}`,
    `Country: ${sanitized.country || 'Not provided'}`,
    `Website URL: ${sanitized.websiteUrl || 'Not provided'}`,
    '',
    '2. BUSINESS INFORMATION',
    `Business Type / Industry: ${sanitized.businessType}`,
    `Existing Software / Tools: ${sanitized.existingSoftware || 'Not provided'}`,
    `Daily Inquiries: ${sanitized.dailyInquiries || 'Not specified'}`,
    `Weekly Manual Hours: ${sanitized.weeklyManualHours} hrs/week (Est. ${sanitized.estimatedHoursSaved} hrs/week saved at ${sanitized.estimatedAutomatablePct}%)`,
    '',
    '3. PROJECT REQUIREMENTS',
    `Recommended Mevro AI Solution: ${sanitized.serviceNames.join(', ')}`,
    `Quoted Price: $${sanitized.quotedTotalUsd} USD ($200 per service${sanitized.budgetConfirmed ? ' — acknowledged by prospect' : ''})`,
    `Customer's Main Pain Point: ${sanitized.operationalProblem}`,
    `Desired Features / Tasks to Automate: ${sanitized.desiredFeatures || 'Not specified'}`,
    `Expected Outcome: ${sanitized.expectedOutcome || 'Not specified'}`,
    `Preferred Timeline: ${sanitized.preferredTimeline || 'Not specified'}`,
    `Budget Expectations: ${sanitized.budgetExpectations || 'Not shared'}`,
    `Additional Notes / Feedback: ${sanitized.additionalFeedback || 'None'}`,
    '',
    '4. LEAD INFORMATION',
    `Lead Qualification Status: ${qualificationLabel}`,
    `Customer Interest Level: ${interestLevel}`,
    `Human Consultation Requested: ${sanitized.handoverRequested ? 'Yes' : 'No'}`,
    `Customer Permission to Be Contacted: Yes (Explicit consent confirmed)`,
    `Customer Questions: ${sanitized.customerQuestions || 'None recorded'}`,
    `Next Recommended Action: ${nextAction}`,
    '',
    'CONVERSATION SUMMARY:',
    sanitized.conversationSummary || 'Submitted directly via structured brief form.',
  ].join('\n');

  const row = (label: string, value: string) => `
    <tr>
      <td style="padding:8px 12px;border-bottom:1px solid #1e2a24;color:#8fa19a;font-size:13px;width:220px;vertical-align:top;">${escapeHtml(label)}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #1e2a24;color:#f4f7f6;font-size:13px;vertical-align:top;white-space:pre-wrap;">${escapeHtml(value)}</td>
    </tr>
  `;

  const htmlBody = `
    <div style="background:#050807;color:#f4f7f6;font-family:Inter,system-ui,-apple-system,sans-serif;padding:24px;">
      <div style="max-width:680px;margin:0 auto;background:#0a110e;border:1px solid #1e3a2d;border-radius:12px;overflow:hidden;">
        <div style="padding:20px 24px;background:#081610;border-bottom:1px solid #1e3a2d;">
          <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#35e69a;font-weight:700;">Mevro AI Lead Notification</div>
          <h1 style="margin:6px 0 4px;font-size:20px;color:#ffffff;">${escapeHtml(EMAIL_SUBJECT)}</h1>
          <div style="font-size:12px;color:#9ca8a3;">
            Lead ID: ${escapeHtml(sanitized.leadId)} &bull; Status: <strong style="color:#35e69a;">${escapeHtml(qualificationLabel)}</strong> &bull; Channel: ${escapeHtml(sanitized.sourceMode.toUpperCase())}
          </div>
        </div>

        <div style="padding:20px 24px;">
          <h2 style="font-size:14px;color:#35e69a;margin:0 0 8px;text-transform:uppercase;letter-spacing:0.05em;">1. Customer Information</h2>
          <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
            ${row('Full Name', sanitized.fullName)}
            ${row('Business / Company', sanitized.businessName)}
            ${row('Email Address', sanitized.businessEmail)}
            ${row('Phone / WhatsApp', sanitized.contactNumber || 'Not provided')}
            ${row('Country', sanitized.country || 'Not provided')}
            ${row('Website URL', sanitized.websiteUrl || 'Not provided')}
          </table>

          <h2 style="font-size:14px;color:#35e69a;margin:0 0 8px;text-transform:uppercase;letter-spacing:0.05em;">2. Business Information</h2>
          <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
            ${row('Business Type / Industry', sanitized.businessType)}
            ${row('Existing Software / Tools', sanitized.existingSoftware || 'Not provided')}
            ${row('Daily Inquiries', sanitized.dailyInquiries ? String(sanitized.dailyInquiries) : 'Not specified')}
            ${row('Weekly Manual Workload', `${sanitized.weeklyManualHours} hrs/wk (~${sanitized.estimatedHoursSaved} hrs/wk potential savings at ${sanitized.estimatedAutomatablePct}%)`)}
          </table>

          <h2 style="font-size:14px;color:#35e69a;margin:0 0 8px;text-transform:uppercase;letter-spacing:0.05em;">3. Project Requirements</h2>
          <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
            ${row('Recommended Solution', sanitized.serviceNames.join(', '))}
            ${row('Quoted Price', `$${sanitized.quotedTotalUsd} USD ($200/service${sanitized.budgetConfirmed ? ' — confirmed' : ''})`)}
            ${row("Customer's Main Pain Point", sanitized.operationalProblem)}
            ${row('Desired Features', sanitized.desiredFeatures || 'Not specified')}
            ${row('Expected Outcome', sanitized.expectedOutcome || 'Not specified')}
            ${row('Preferred Timeline', sanitized.preferredTimeline || 'Not specified')}
            ${row('Budget Expectations', sanitized.budgetExpectations || 'Not shared')}
            ${row('Additional Notes', sanitized.additionalFeedback || 'None')}
          </table>

          <h2 style="font-size:14px;color:#35e69a;margin:0 0 8px;text-transform:uppercase;letter-spacing:0.05em;">4. Lead Information</h2>
          <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
            ${row('Lead Qualification Status', qualificationLabel)}
            ${row('Customer Interest Level', interestLevel)}
            ${row('Customer Questions', sanitized.customerQuestions || 'None recorded')}
            ${row('Consultation Handover', sanitized.handoverRequested ? 'Requested' : 'Not explicitly flagged')}
            ${row('Permission to Contact', 'Yes — Explicit consent given')}
            ${row('Date & Time (UTC)', sanitized.submittedAtIso)}
            ${row('Next Recommended Action', nextAction)}
          </table>

          <h2 style="font-size:14px;color:#35e69a;margin:0 0 8px;text-transform:uppercase;letter-spacing:0.05em;">Conversation Summary</h2>
          <div style="background:#050a08;border:1px solid #1e2a24;border-radius:8px;padding:12px;font-size:12px;line-height:1.55;color:#d5dedb;white-space:pre-wrap;">${escapeHtml(sanitized.conversationSummary || 'Submitted directly via structured brief form.')}</div>
        </div>
      </div>
    </div>
  `;

  return { textBody, htmlBody };
}

async function dispatchToProvider(params: {
  provider: EmailProviderName;
  apiKey: string;
  fromAddress: string;
  adminEmail: string;
  replyToEmail: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  baseUrlOverride: string | null;
}): Promise<{ ok: boolean; messageId?: string; retryable?: boolean; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    let endpoint = '';
    let headers: Record<string, string> = {};
    let bodyPayload: Record<string, unknown> = {};

    if (params.provider === 'resend') {
      endpoint = `${params.baseUrlOverride ?? 'https://api.resend.com'}/emails`;
      headers = {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
      };
      bodyPayload = {
        from: params.fromAddress,
        to: [params.adminEmail],
        reply_to: params.replyToEmail,
        subject: params.subject,
        html: params.htmlBody,
        text: params.textBody,
      };
    } else if (params.provider === 'brevo') {
      endpoint = `${params.baseUrlOverride ?? 'https://api.brevo.com'}/v3/smtp/email`;
      headers = {
        'api-key': params.apiKey,
        'Content-Type': 'application/json',
      };
      bodyPayload = {
        sender: { email: params.fromAddress.replace(/^.*<([^>]+)>$/, '$1').trim(), name: 'Mevro AI Leads' },
        to: [{ email: params.adminEmail }],
        replyTo: { email: params.replyToEmail },
        subject: params.subject,
        htmlContent: params.htmlBody,
        textContent: params.textBody,
      };
    } else {
      endpoint = `${params.baseUrlOverride ?? 'https://api.sendgrid.com'}/v3/mail/send`;
      headers = {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
      };
      bodyPayload = {
        personalizations: [{ to: [{ email: params.adminEmail }] }],
        from: { email: params.fromAddress.replace(/^.*<([^>]+)>$/, '$1').trim(), name: 'Mevro AI Leads' },
        reply_to: { email: params.replyToEmail },
        subject: params.subject,
        content: [
          { type: 'text/plain', value: params.textBody },
          { type: 'text/html', value: params.htmlBody },
        ],
      };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });

    if (res.ok) {
      const json = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string };
      return {
        ok: true,
        messageId: json.id || json.messageId || `msg_${Date.now()}`,
      };
    }

    const errText = await res.text().catch(() => '');
    const retryable = res.status === 429 || res.status >= 500;
    return {
      ok: false,
      retryable,
      error: `Provider HTTP ${res.status}: ${stripControlChars(errText, 200) || res.statusText}`,
    };
  } catch (err) {
    return {
      ok: false,
      retryable: true,
      error: stripControlChars(err instanceof Error ? err.message : String(err), 200),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendLeadNotificationEmail(
  rawInput: LeadNotificationInput,
): Promise<EmailNotificationResult> {
  const now = Date.now();
  pruneDedupeCaches(now);

  const leadId = stripControlChars(rawInput.leadId, 128) || `lead_${now}`;
  const fullName = stripControlChars(rawInput.fullName, 120);
  const businessName = stripControlChars(rawInput.businessName, 160);
  const businessEmail = stripControlChars(rawInput.businessEmail, 180);
  const businessType = stripControlChars(rawInput.businessType, 120);
  const operationalProblem = sanitizeMultilineText(rawInput.operationalProblem, 1500);

  if (!fullName || !businessName || !EMAIL_REGEX.test(businessEmail) || !businessType || !operationalProblem) {
    return {
      ok: false,
      leadId,
      emailSent: false,
      emailNotificationStatus: 'failed',
      provider: 'unconfigured',
      message: 'Required lead fields or valid email address are missing.',
      error: 'Validation failed: fullName, businessName, valid businessEmail, businessType, and operationalProblem are required.',
    };
  }

  if (rawInput.contactPermission !== true) {
    return {
      ok: false,
      leadId,
      emailSent: false,
      emailNotificationStatus: 'failed',
      provider: 'unconfigured',
      message: 'Explicit permission to be contacted is required before sending lead notifications.',
      error: 'Contact permission was not confirmed.',
    };
  }

  const dedupeSignature = `${businessEmail.toLowerCase()}::${operationalProblem.toLowerCase().slice(0, 120)}`;
  const existingLeadSent = recentSentByLeadId.get(leadId);
  const existingSigSent = recentSentBySignature.get(dedupeSignature);
  if (existingLeadSent || existingSigSent) {
    console.info(`[Mevro Email] Deduplicated repeat notification for lead ${leadId}`);
    return {
      ok: true,
      leadId,
      emailSent: true,
      emailNotificationStatus: 'sent',
      provider: 'resend',
      deduplicated: true,
      messageId: existingLeadSent?.messageId ?? existingSigSent?.messageId,
      message: 'Lead notification email already dispatched for this submission.',
    };
  }

  const config = resolveEmailProvider();
  if (!config.apiKey || !config.provider) {
    console.warn(
      `[Mevro Email] Notification pending provider configuration for lead ${leadId} (ADMIN_EMAIL=${config.adminEmail}). Set EMAIL_PROVIDER, EMAIL_API_KEY, and EMAIL_FROM in environment secrets.`,
    );
    return {
      ok: false,
      leadId,
      emailSent: false,
      emailNotificationStatus: 'pending_config',
      provider: 'unconfigured',
      message: 'Lead saved, but automatic email notification is not yet enabled on the server.',
      error: 'Email delivery service is not configured.',
    };
  }

  const selectedIds = Array.isArray(rawInput.selectedServices)
    ? Array.from(
        new Set(rawInput.selectedServices.filter((id): id is string => typeof id === 'string' && VALID_SERVICE_IDS.has(id))),
      ).slice(0, 7)
    : [];
  if (selectedIds.length === 0) selectedIds.push('custom-workflow');

  const serviceNames = selectedIds.map((id) => SERVICE_NAME_MAP[id] ?? id);
  const quotedTotalUsd = selectedIds.length * 200;
  const weeklyManualHours = Math.max(0, Math.min(168, Number(rawInput.weeklyManualHours) || 0));
  const estimatedAutomatablePct = Math.max(0, Math.min(100, Number(rawInput.estimatedAutomatablePct) || 0));
  const estimatedHoursSaved = Math.round(weeklyManualHours * (estimatedAutomatablePct / 100) * 10) / 10;
  const dailyInquiries = Math.max(0, Math.min(10000, Number(rawInput.dailyInquiries) || 0));

  const sourceMode: 'voice' | 'chat' | 'form' =
    rawInput.sourceMode === 'voice' || rawInput.sourceMode === 'chat' || rawInput.sourceMode === 'form'
      ? rawInput.sourceMode
      : 'chat';
  const leadQualification: LeadQualification = VALID_QUALIFICATIONS.has(
    rawInput.leadQualification as LeadQualification,
  )
    ? (rawInput.leadQualification as LeadQualification)
    : 'warm';

  const { textBody, htmlBody } = formatLeadEmailContent({
    leadId,
    sourceMode,
    fullName,
    businessName,
    businessEmail,
    contactNumber: stripControlChars(rawInput.contactNumber, 40),
    country: stripControlChars(rawInput.country, 80),
    websiteUrl: stripControlChars(rawInput.websiteUrl, 250),
    businessType,
    serviceNames,
    quotedTotalUsd,
    operationalProblem,
    desiredFeatures: sanitizeMultilineText(rawInput.desiredFeatures, 1500),
    expectedOutcome: sanitizeMultilineText(rawInput.expectedOutcome, 1000),
    preferredTimeline: stripControlChars(rawInput.preferredTimeline, 120),
    budgetExpectations: stripControlChars(rawInput.budgetExpectations, 160),
    customerQuestions: sanitizeMultilineText(rawInput.customerQuestions, 1500),
    existingSoftware: stripControlChars(rawInput.existingSoftware, 400),
    weeklyManualHours,
    estimatedAutomatablePct,
    estimatedHoursSaved,
    dailyInquiries,
    budgetConfirmed: Boolean(rawInput.budgetConfirmed),
    handoverRequested: Boolean(rawInput.handoverRequested),
    leadQualification,
    additionalFeedback: sanitizeMultilineText(rawInput.additionalFeedback, 1500),
    conversationSummary: sanitizeMultilineText(rawInput.conversationSummary, 3000),
    submittedAtIso: new Date(now).toISOString(),
  });

  // Bounded retry: up to 2 attempts for transient HTTP 429/5xx/network errors
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const attemptRes = await dispatchToProvider({
      provider: config.provider,
      apiKey: config.apiKey,
      fromAddress: config.fromAddress,
      adminEmail: config.adminEmail,
      replyToEmail: businessEmail,
      subject: EMAIL_SUBJECT,
      textBody,
      htmlBody,
      baseUrlOverride: config.baseUrlOverride,
    });

    if (attemptRes.ok) {
      recentSentByLeadId.set(leadId, { ts: now, messageId: attemptRes.messageId });
      recentSentBySignature.set(dedupeSignature, {
        ts: now,
        leadId,
        messageId: attemptRes.messageId,
      });
      console.info(
        `[Mevro Email] Notification sent via ${config.provider} for lead ${leadId} -> ${config.adminEmail} (messageId=${attemptRes.messageId ?? 'ok'})`,
      );
      return {
        ok: true,
        leadId,
        emailSent: true,
        emailNotificationStatus: 'sent',
        provider: config.provider,
        messageId: attemptRes.messageId,
        message: 'Lead notification email dispatched to the Mevro AI team.',
      };
    }

    lastError = attemptRes.error || 'Email provider rejected the request.';
    if (!attemptRes.retryable || attempt === 1) break;
    await new Promise((resolve) => setTimeout(resolve, 650));
  }

  console.error(
    `[Mevro Email] Failed sending lead ${leadId} via ${config.provider} to ${config.adminEmail}: ${lastError}`,
  );
  return {
    ok: false,
    leadId,
    emailSent: false,
    emailNotificationStatus: 'failed',
    provider: config.provider,
    message: 'Lead saved in Firestore, but automatic email delivery failed.',
    error: 'Upstream email delivery failed.',
  };
}
