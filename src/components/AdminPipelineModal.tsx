import React, { useEffect, useState } from 'react';
import { X, LogIn, LogOut, AlertCircle } from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  signInWithGoogle,
  signOutAdmin,
  subscribeAdminFeedback,
  subscribeAdminLeads,
  updateLeadReviewStatus,
  type SavedFeedbackRecord,
  type SavedLeadRecord,
} from '../lib/firebase';
import { MEVRO_SERVICES } from '../data/mevroCatalog';

interface AdminPipelineModalProps {
  open: boolean;
  onClose: () => void;
}

export const AdminPipelineModal: React.FC<AdminPipelineModalProps> = ({ open, onClose }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [leads, setLeads] = useState<SavedLeadRecord[]>([]);
  const [feedback, setFeedback] = useState<SavedFeedbackRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'new' | 'reviewed' | 'scheduled'>('all');
  const [accessDenied, setAccessDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (current) => {
      setUser(current);
      setAuthReady(true);
      setAccessDenied(false);
    });
    return () => unsub();
  }, []);

  const isVerifiedUser = Boolean(user?.emailVerified);

  useEffect(() => {
    if (!open || !authReady || !isVerifiedUser) {
      setLeads([]);
      setFeedback([]);
      return;
    }

    setError(null);
    setAccessDenied(false);

    const handleListenerError = (err: Error) => {
      if (err.message.toLowerCase().includes('permission')) {
        setAccessDenied(true);
        setError(null);
      } else {
        setError('Unable to load pipeline records right now.');
      }
    };

    const unsubLeads = subscribeAdminLeads(
      (rows) => setLeads(rows),
      handleListenerError,
    );
    const unsubFeedback = subscribeAdminFeedback(
      (rows) => setFeedback(rows),
      handleListenerError,
    );

    return () => {
      unsubLeads();
      unsubFeedback();
    };
  }, [open, authReady, isVerifiedUser]);

  if (!open) return null;

  const filteredLeads =
    statusFilter === 'all' ? leads : leads.filter((l) => l.reviewStatus === statusFilter);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Mevro AI Sales Pipeline"
    >
      <div className="w-full max-w-4xl max-h-[88vh] bg-[#111518] border border-white/[0.1] rounded-xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08] bg-[#14191D]">
          <div>
            <h3 className="text-base font-semibold text-[#F4F7F6]">
              Mevro AI Sales Pipeline & Feedback
            </h3>
            <p className="text-xs text-[#9BA8A3]">
              Authenticated Firestore lead briefs and requirement submissions
            </p>
          </div>
          <div className="flex items-center gap-3">
            {user && (
              <button
                type="button"
                onClick={() => void signOutAdmin()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/10 text-[#9BA8A3] hover:text-[#F4F7F6] whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close pipeline view"
              className="p-2 rounded-lg text-[#9BA8A3] hover:text-[#F4F7F6] hover:bg-white/5 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {!user ? (
            <div className="py-12 text-center space-y-4">
              <p className="text-sm text-[#9BA8A3] max-w-md mx-auto">
                Visitor contact details are protected by Firestore security rules. Sign in with the
                authorized Mevro AI administrator Google account to view captured leads.
              </p>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#2EE59D] text-[#090B0D] hover:bg-[#24C987] transition-colors whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                Sign In with Google
              </button>
            </div>
          ) : !isVerifiedUser || accessDenied ? (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-5 text-sm text-amber-200 space-y-2">
              <div className="font-medium">Access Restricted</div>
              <p className="text-xs leading-relaxed">
                This Google account is not authorized to access Mevro AI sales pipeline records.
              </p>
            </div>
          ) : (
            <>
              {error && (
                <div className="flex items-center gap-2 rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="text-xs text-[#9BA8A3] font-mono tabular-nums">
                  {leads.length} leads · {feedback.length} feedback entries
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#090B0D] border border-white/[0.08] rounded-lg">
                  {(['all', 'new', 'reviewed', 'scheduled'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                        statusFilter === st
                          ? 'bg-[#171D21] text-[#2EE59D]'
                          : 'text-[#9BA8A3] hover:text-[#F4F7F6]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {filteredLeads.length === 0 ? (
                <div className="rounded-xl border border-white/[0.08] bg-[#0B0E11] p-8 text-center text-sm text-[#9BA8A3]">
                  No qualified project briefs match this filter yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredLeads.map((lead) => (
                    <div
                      key={lead.id}
                      className="rounded-xl border border-white/[0.08] bg-[#0B0E11] p-5 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#F4F7F6]">
                            <span>{lead.businessName} · {lead.fullName}</span>
                            {lead.leadQualification && (
                              <span className="px-2 py-0.5 text-[10px] font-mono uppercase rounded bg-[#35E69A]/15 text-[#35E69A] border border-[#35E69A]/30">
                                {lead.leadQualification.replace('_', ' ')}
                              </span>
                            )}
                            {lead.emailNotificationStatus && (
                              <span
                                className={`px-2 py-0.5 text-[10px] font-mono rounded border ${
                                  lead.emailNotificationStatus === 'sent'
                                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                    : 'bg-amber-500/10 text-amber-200 border-amber-500/30'
                                }`}
                              >
                                Email: {lead.emailNotificationStatus}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#9BA8A3] mt-0.5">
                            {lead.businessEmail}
                            {lead.contactNumber ? ` · ${lead.contactNumber}` : ''}
                            {lead.country ? ` · ${lead.country}` : ''} ·{' '}
                            {lead.businessType} · via {lead.sourceMode}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono text-sm font-semibold text-[#2EE59D] tabular-nums">
                            ${lead.quotedTotalUsd}
                          </span>
                          <select
                            value={lead.reviewStatus}
                            onChange={(e) =>
                              void updateLeadReviewStatus(
                                lead.id,
                                e.target.value as 'new' | 'reviewed' | 'scheduled',
                              )
                            }
                            className="bg-[#111518] border border-white/[0.12] rounded-md px-2.5 py-1 text-xs text-[#F4F7F6]"
                          >
                            <option value="new">New</option>
                            <option value="reviewed">Reviewed</option>
                            <option value="scheduled">Scheduled</option>
                          </select>
                        </div>
                      </div>

                      <p className="text-xs text-[#D5DEDB] leading-relaxed">
                        <span className="text-[#9BA8A3]">Problem:</span> {lead.operationalProblem}
                      </p>

                      <div className="text-xs text-[#9BA8A3]">
                        Services:{' '}
                        {lead.selectedServices
                          .map((id) => MEVRO_SERVICES.find((s) => s.id === id)?.name ?? id)
                          .join(', ')}{' '}
                        · Est. {lead.estimatedHoursSaved} hrs/wk saved
                        {lead.preferredTimeline ? ` · Timeline: ${lead.preferredTimeline}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {feedback.length > 0 && (
                <div className="pt-4 border-t border-white/[0.08] space-y-3">
                  <h4 className="text-sm font-semibold text-[#F4F7F6]">
                    Customer Feature Feedback
                  </h4>
                  {feedback.map((fb) => (
                    <div
                      key={fb.id}
                      className="rounded-lg border border-white/[0.08] bg-[#0B0E11] p-4 text-xs space-y-1"
                    >
                      <div className="text-[#F4F7F6] font-medium">{fb.requestedFeature}</div>
                      <div className="text-[#9BA8A3]">
                        {fb.businessType || 'Unspecified industry'} ·{' '}
                        {fb.preferredPlatform || 'Unspecified platform'} · via {fb.sourceMode}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
