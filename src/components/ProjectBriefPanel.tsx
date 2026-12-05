import React, { useState } from 'react';
import { CheckCircle2, Download, Loader2, AlertCircle, ChevronDown, X } from 'lucide-react';
import {
  MEVRO_SERVICES,
  SERVICE_PRICE_USD,
  calculateHoursSaved,
  calculateQuoteUsd,
  type ProjectBriefDraft,
  type ServiceId,
} from '../data/mevroCatalog';
import { EMAIL_REGEX, submitLeadWithNotification, type LeadEmailStatus } from '../lib/firebase';

interface ProjectBriefPanelProps {
  brief: ProjectBriefDraft;
  onUpdateBrief: (patch: Partial<ProjectBriefDraft>) => void;
  onToggleService: (id: ServiceId) => void;
  savedLeadId: string | null;
  onLeadPersisted: (id: string) => void;
  conversationSummary: string;
}

export const ProjectBriefPanel: React.FC<ProjectBriefPanelProps> = ({
  brief,
  onUpdateBrief,
  onToggleService,
  savedLeadId,
  onLeadPersisted,
  conversationSummary,
}) => {
  const [submittingLead, setSubmittingLead] = useState(false);
  const [leadError, setLeadError] = useState<string | null>(null);
  const [emailStatus, setEmailStatus] = useState<LeadEmailStatus | null>(null);
  const [submittedSig, setSubmittedSig] = useState<string | null>(null);

  const totalQuote = calculateQuoteUsd(brief.selectedServices);
  const hoursSaved = calculateHoursSaved(brief.weeklyManualHours, brief.estimatedAutomatablePct);

  const handleSubmitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeadError(null);

    if (!brief.fullName.trim()) {
      setLeadError('Please enter your full name.');
      return;
    }
    if (!brief.businessName.trim()) {
      setLeadError('Please enter your business name.');
      return;
    }
    if (!EMAIL_REGEX.test(brief.businessEmail.trim())) {
      setLeadError('Please enter a valid business email address.');
      return;
    }
    if (!brief.businessType.trim()) {
      setLeadError('Please specify your business type or industry.');
      return;
    }
    if (!brief.operationalProblem.trim()) {
      setLeadError('Please describe the main operational problem you want to automate.');
      return;
    }
    if (brief.selectedServices.length === 0) {
      setLeadError('Please select at least one Mevro AI service.');
      return;
    }
    if (!brief.contactPermission) {
      setLeadError('Please confirm permission for Mevro AI to store your details and contact you.');
      return;
    }

    const sig = `${brief.businessEmail.trim().toLowerCase()}::${brief.operationalProblem.trim().toLowerCase().slice(0, 120)}`;
    if (submittedSig === sig) {
      setLeadError('This project brief has already been submitted.');
      return;
    }

    setSubmittingLead(true);
    try {
      const res = await submitLeadWithNotification(brief, {
        sourceMode: 'form',
        conversationSummary,
      });
      setSubmittedSig(sig);
      setEmailStatus(res.emailNotificationStatus);
      onLeadPersisted(res.leadId);
    } catch (err) {
      setLeadError(
        err instanceof Error ? err.message : 'Unable to save project brief to Firestore.',
      );
    } finally {
      setSubmittingLead(false);
    }
  };

  const handleDownloadBrief = () => {
    const selectedNames = brief.selectedServices.map(
      (id) => MEVRO_SERVICES.find((s) => s.id === id)?.name ?? id,
    );
    const payload = {
      agency: 'Mevro AI',
      website: 'https://mevroai.netlify.app',
      generatedAt: new Date().toISOString(),
      firestoreLeadId: savedLeadId,
      contact: {
        fullName: brief.fullName,
        businessName: brief.businessName,
        businessEmail: brief.businessEmail,
        contactNumber: brief.contactNumber,
        businessType: brief.businessType,
      },
      scope: {
        selectedServices: selectedNames,
        quotedTotalUsd: totalQuote,
        pricingRule: `$${SERVICE_PRICE_USD} USD per service`,
        operationalProblem: brief.operationalProblem,
        desiredFeatures: brief.desiredFeatures,
        existingSoftware: brief.existingSoftware,
      },
      timeSavingsEstimate: {
        weeklyManualHours: brief.weeklyManualHours,
        estimatedAutomatablePct: brief.estimatedAutomatablePct,
        potentialWeeklyHoursSaved: hoursSaved,
        disclaimer: 'Initial estimate only, not a guaranteed result.',
      },
      handoverRequested: brief.handoverRequested,
      budgetConfirmed: brief.budgetConfirmed,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mevro-ai-project-brief-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section id="brief" className="py-20 border-t border-white/[0.08] bg-[#000000]">
      <div className="max-w-6xl mx-auto px-6">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-mono text-[#35E69A] mb-3 tracking-wide">
            Lead Qualification & Handover
          </p>
          <h2 className="text-3xl md:text-4xl font-semibold tracking-tight text-white mb-3 [text-wrap:balance]">
            Structured project brief for the Mevro AI engineering team
          </h2>
          <p className="text-sm text-[#9CA8A3] leading-relaxed">
            Details shared with the Voice Agent sync here automatically. Submit to persist your
            project brief in Firebase Firestore for a free engineering consultation.
          </p>
        </div>

        <form
          onSubmit={handleSubmitLead}
          className="bg-[#070A09] border border-white/[0.08] rounded-xl p-6 md:p-8 space-y-6"
        >
          {savedLeadId && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-[#35E69A]/10 border border-[#35E69A]/35 px-4 py-3 text-sm text-[#35E69A]"
            >
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {emailStatus === 'sent' ? (
                    <>
                      <strong className="font-semibold">Email sent</strong> — Project brief submitted
                      (Reference: <span className="font-mono">{savedLeadId}</span>).
                    </>
                  ) : emailStatus === 'pending_config' ? (
                    <>
                      Project brief saved (Reference:{' '}
                      <span className="font-mono">{savedLeadId}</span>) — Automatic email delivery
                      awaits server key configuration.
                    </>
                  ) : emailStatus === 'failed' ? (
                    <>
                      Project brief saved (Reference:{' '}
                      <span className="font-mono">{savedLeadId}</span>) — Automatic email delivery
                      could not be completed.
                    </>
                  ) : (
                    <>
                      Project brief saved (Reference:{' '}
                      <span className="font-mono">{savedLeadId}</span>).
                    </>
                  )}
                </span>
              </div>
            </div>
          )}

          {leadError && (
            <div className="flex items-center gap-2 rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{leadError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Full Name *
              </label>
              <input
                type="text"
                value={brief.fullName}
                onChange={(e) => onUpdateBrief({ fullName: e.target.value })}
                placeholder="Alex Rivera"
                maxLength={120}
                className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Business Name *
              </label>
              <input
                type="text"
                value={brief.businessName}
                onChange={(e) => onUpdateBrief({ businessName: e.target.value })}
                placeholder="Northstar Apparel"
                maxLength={160}
                className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Business Email *
              </label>
              <input
                type="email"
                value={brief.businessEmail}
                onChange={(e) => onUpdateBrief({ businessEmail: e.target.value })}
                placeholder="alex@northstarapparel.com"
                maxLength={180}
                className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Phone Number (optional)
              </label>
              <input
                type="tel"
                value={brief.contactNumber}
                onChange={(e) => onUpdateBrief({ contactNumber: e.target.value })}
                placeholder="+1 555 234 5678"
                maxLength={40}
                className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Industry ID / Business Type *
              </label>
              <input
                type="text"
                value={brief.businessType}
                onChange={(e) => onUpdateBrief({ businessType: e.target.value })}
                placeholder="E-commerce, Dental clinic, Consulting..."
                maxLength={120}
                className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Existing Tools
              </label>
              <input
                type="text"
                value={brief.existingSoftware}
                onChange={(e) => onUpdateBrief({ existingSoftware: e.target.value })}
                placeholder="WhatsApp, Google Calendar, HubSpot, Stripe..."
                maxLength={400}
                className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Country Options (optional)
              </label>
              <input
                type="text"
                value={brief.country}
                onChange={(e) => onUpdateBrief({ country: e.target.value })}
                placeholder="United States, UAE, UK..."
                maxLength={80}
                className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Website URL (optional)
              </label>
              <input
                type="text"
                value={brief.websiteUrl}
                onChange={(e) => onUpdateBrief({ websiteUrl: e.target.value })}
                placeholder="https://yourcompany.com"
                maxLength={250}
                className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Preferred Time Zone / Timeline
              </label>
              <input
                type="text"
                value={brief.preferredTimeline}
                onChange={(e) => onUpdateBrief({ preferredTimeline: e.target.value })}
                placeholder="EST (UTC-5) · Within 2-4 weeks"
                maxLength={120}
                className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>
          </div>

          <div className="rounded-xl border border-[#35E69A]/35 bg-[#06110D] p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <label htmlFor="panel-service-select" className="text-xs font-semibold text-[#D6F5E7]">
                Automation Services (${SERVICE_PRICE_USD} USD each)
              </label>
              <span className="text-xs font-mono tabular-nums text-[#35E69A]">
                Total: ${totalQuote} USD
              </span>
            </div>
            <div className="relative">
              <select
                id="panel-service-select"
                value=""
                onChange={(e) => {
                  const picked = e.target.value as ServiceId;
                  if (picked) onToggleService(picked);
                }}
                className="w-full appearance-none bg-[#081510] border border-[#35E69A]/45 hover:border-[#35E69A]/80 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 pr-10 text-sm text-white cursor-pointer transition-all"
              >
                <option value="" disabled className="bg-[#07110D] text-[#9CA8A3]">
                  Select automation services from dropdown...
                </option>
                {MEVRO_SERVICES.map((srv) => {
                  const active = brief.selectedServices.includes(srv.id);
                  return (
                    <option key={srv.id} value={srv.id} className="bg-[#07110D] text-white">
                      {active ? `✓ ${srv.name} (Selected)` : `${srv.name} ($${SERVICE_PRICE_USD} USD)`}
                    </option>
                  );
                })}
              </select>
              <ChevronDown className="w-4 h-4 text-[#35E69A] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
            </div>
            <div className="flex flex-wrap gap-2">
              {brief.selectedServices.map((id) => {
                const srv = MEVRO_SERVICES.find((s) => s.id === id);
                return (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0E261C] border border-[#35E69A]/45 text-xs font-medium text-[#86FFC8]"
                  >
                    <span>{srv?.name ?? id}</span>
                    {brief.selectedServices.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onToggleService(id)}
                        aria-label={`Remove ${srv?.name ?? id}`}
                        className="text-[#86FFC8]/80 hover:text-white transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Main Operational Problem to Automate *
              </label>
              <textarea
                rows={4}
                value={brief.operationalProblem}
                onChange={(e) => onUpdateBrief({ operationalProblem: e.target.value })}
                placeholder="Describe the repetitive workload or customer communication bottleneck..."
                maxLength={1500}
                className="w-full min-h-[124px] bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-4 py-3 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6F5E7] mb-1.5">
                Desired Outcomes, Features &amp; Expected Notes
              </label>
              <textarea
                rows={4}
                value={brief.desiredFeatures}
                onChange={(e) => onUpdateBrief({ desiredFeatures: e.target.value })}
                placeholder="Specific workflows, expected outcomes, escalation rules, or notes..."
                maxLength={1500}
                className="w-full min-h-[124px] bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-4 py-3 text-sm text-white placeholder:text-[#7E9289] transition-all"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-3">
              <label
                className={`inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium cursor-pointer transition-all ${
                  brief.budgetConfirmed
                    ? 'border-[#35E69A] bg-[#0D251B] text-white'
                    : 'border-[#35E69A]/45 bg-[#081510] text-[#E6F2EC] hover:border-[#35E69A]/80'
                }`}
              >
                <input
                  type="checkbox"
                  checked={brief.budgetConfirmed}
                  onChange={(e) => onUpdateBrief({ budgetConfirmed: e.target.checked })}
                  className="w-4 h-4 rounded border-[#35E69A]/50 bg-black accent-[#35E69A]"
                />
                <span>
                  Confirm standard ${totalQuote} USD estimate ({brief.selectedServices.length} ×
                  $200)
                </span>
              </label>

              <label
                className={`inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium cursor-pointer transition-all ${
                  brief.handoverRequested
                    ? 'border-[#35E69A] bg-[#0D251B] text-white'
                    : 'border-[#35E69A]/45 bg-[#081510] text-[#E6F2EC] hover:border-[#35E69A]/80'
                }`}
              >
                <input
                  type="checkbox"
                  checked={brief.handoverRequested}
                  onChange={(e) => onUpdateBrief({ handoverRequested: e.target.checked })}
                  className="w-4 h-4 rounded border-[#35E69A]/50 bg-black accent-[#35E69A]"
                />
                <span>Request free engineering consultation</span>
              </label>

              <label
                className={`inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium cursor-pointer transition-all ${
                  brief.contactPermission
                    ? 'border-[#35E69A] bg-[#0D251B] text-white'
                    : 'border-[#35E69A]/45 bg-[#081510] text-[#E6F2EC] hover:border-[#35E69A]/80'
                }`}
              >
                <input
                  type="checkbox"
                  checked={brief.contactPermission}
                  onChange={(e) => onUpdateBrief({ contactPermission: e.target.checked })}
                  className="w-4 h-4 rounded border-[#35E69A]/50 bg-black accent-[#35E69A]"
                />
                <span>I give Mevro AI permission to store my details and contact me *</span>
              </label>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleDownloadBrief}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg border border-white/[0.12] text-white hover:border-[#35E69A]/45 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download Brief
              </button>
              <button
                type="submit"
                disabled={submittingLead}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {submittingLead && <Loader2 className="w-4 h-4 animate-spin" />}
                Submit Project Brief
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
};
