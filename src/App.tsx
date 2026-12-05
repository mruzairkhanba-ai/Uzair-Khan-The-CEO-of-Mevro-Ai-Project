import React, { useCallback, useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import {
  INITIAL_BRIEF_DRAFT,
  type ProjectBriefDraft,
  type ServiceId,
} from './data/mevroCatalog';
import { testConnection } from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HeroDemoSection } from './components/HeroDemoSection';
import { VoiceSalesConsole } from './components/VoiceSalesConsole';
import {
  FeedbackCarouselSection,
  type SessionFeedbackItem,
} from './components/FeedbackCarouselSection';
import { AdminPipelineModal } from './components/AdminPipelineModal';
import { AITeamMeetingSection } from './meeting/components/AITeamMeetingSection';

export default function App() {
  const [brief, setBrief] = useState<ProjectBriefDraft>(INITIAL_BRIEF_DRAFT);
  const [savedLeadId, setSavedLeadId] = useState<string | null>(null);
  const [sessionFeedback, setSessionFeedback] = useState<SessionFeedbackItem[]>([]);
  const [conversationSummary, setConversationSummary] = useState('');
  const [autoStartTrigger, setAutoStartTrigger] = useState(0);
  const [pipelineOpen, setPipelineOpen] = useState(false);

  useEffect(() => {
    void testConnection();
  }, []);

  const handleUpdateBrief = useCallback((patch: Partial<ProjectBriefDraft>) => {
    setBrief((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleToggleService = useCallback((id: ServiceId) => {
    setBrief((prev) => {
      const exists = prev.selectedServices.includes(id);
      const next = exists
        ? prev.selectedServices.filter((s) => s !== id)
        : [...prev.selectedServices, id];
      return {
        ...prev,
        selectedServices: next.length > 0 ? next : prev.selectedServices,
      };
    });
  }, []);

  const handleSelectServices = useCallback((services: ServiceId[]) => {
    if (services.length === 0) return;
    setBrief((prev) => ({ ...prev, selectedServices: services }));
  }, []);

  const handleStartTalking = useCallback(() => {
    document.getElementById('dashboard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setAutoStartTrigger((n) => n + 1);
  }, []);

  const handleFeedbackPersisted = useCallback(
    (
      id: string,
      summary?: { businessType: string; preferredPlatform?: string; requestedFeature: string },
    ) => {
      if (!summary) return;
      setSessionFeedback((prev) => [
        {
          id,
          businessType: summary.businessType || 'Business Visitor',
          preferredPlatform: summary.preferredPlatform || 'AI Consultation',
          requestedFeature: summary.requestedFeature,
        },
        ...prev,
      ]);
    },
    [],
  );

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#000000] text-white flex flex-col">
        {/* Three-Zone Top Navigation Bar */}
        <header className="sticky top-0 z-40 bg-black/90 backdrop-blur-md border-b border-white/[0.08]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-8">
            <a
              href="#home"
              className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              <img
                src="/assets/aistudio/WhatsApp_Image_2026-11-29_at_04.57.32_6ed48ef4.jpeg"
                alt="Mevro AI logo"
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded object-cover"
              />
              <span>Mevro AI</span>
            </a>

            <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-[#9CA8A3]">
              <a
                href="#home"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Home
              </a>
              <a
                href="#dashboard"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Dashboard
              </a>
              <a
                href="#meeting"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                AI Meeting
              </a>
              <a
                href="#reviews"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Reviews
              </a>
            </nav>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={handleStartTalking}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] transition-colors whitespace-nowrap shrink-0"
              >
                Start Voice Call
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1">
          {/* 1. Front Home Page: Full-Screen Live-Action Video & Hero */}
          <HeroDemoSection onStartVoiceAgent={handleStartTalking} />

          {/* 2. Live Interactive AI Voice Dashboard: Real-Time Frequency Waveforms + Intelligent Call Routing */}
          <VoiceSalesConsole
            brief={brief}
            onUpdateBrief={handleUpdateBrief}
            onSelectServices={handleSelectServices}
            onToggleService={handleToggleService}
            savedLeadId={savedLeadId}
            onLeadPersisted={setSavedLeadId}
            onFeedbackPersisted={handleFeedbackPersisted}
            autoStartTrigger={autoStartTrigger}
            onTranscriptChange={setConversationSummary}
            conversationSummary={conversationSummary}
          />

          {/* 3. Independent Multi-Agent Live Video Meeting Room */}
          <AITeamMeetingSection />

          {/* 4. Step-by-Step Favorite Business Reviews & Firestore Submission */}
          <FeedbackCarouselSection
            sessionFeedback={sessionFeedback}
            savedLeadId={savedLeadId}
            defaultBusinessType={brief.businessType}
            onFeedbackPersisted={(id, item) => handleFeedbackPersisted(id, item)}
          />
        </main>

        {/* Minimal Pure-Black Footer */}
        <footer className="border-t border-white/[0.08] bg-[#000000] py-8">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#889690]">
            <div className="flex flex-wrap items-center gap-4">
              <div className="inline-flex items-center gap-2 font-semibold text-white">
                <img
                  src="/assets/aistudio/WhatsApp_Image_2026-11-29_at_04.57.32_6ed48ef4.jpeg"
                  alt="Mevro AI logo"
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded object-cover"
                />
                <span>Mevro AI</span>
              </div>
              <a
                href="https://mevroai.netlify.app"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-[#9CA8A3] hover:text-[#35E69A] transition-colors"
              >
                <Globe className="w-3.5 h-3.5" />
                mevroai.netlify.app
              </a>
              <span>&copy; {new Date().getFullYear()} Mevro AI</span>
            </div>

            <div className="flex items-center gap-5">
              <a href="#home" className="hover:text-white transition-colors">
                Home
              </a>
              <a href="#dashboard" className="hover:text-white transition-colors">
                Dashboard
              </a>
              <a href="#meeting" className="hover:text-white transition-colors whitespace-nowrap">
                AI Meeting
              </a>
              <a href="#reviews" className="hover:text-white transition-colors">
                Reviews
              </a>
              <button
                type="button"
                onClick={() => setPipelineOpen(true)}
                className="text-[#9CA8A3] hover:text-[#35E69A] transition-colors whitespace-nowrap"
              >
                Team Pipeline
              </button>
            </div>
          </div>
        </footer>

        <AdminPipelineModal open={pipelineOpen} onClose={() => setPipelineOpen(false)} />
      </div>
    </ErrorBoundary>
  );
}
