import React, { useEffect, useRef } from 'react';
import { PhoneCall, ArrowDown } from 'lucide-react';

interface HeroDemoSectionProps {
  onStartVoiceAgent: () => void;
}

export const HeroDemoSection: React.FC<HeroDemoSectionProps> = ({ onStartVoiceAgent }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = true;
    const playPromise = vid.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Ignore browser autoplay policy interruptions
      });
    }
  }, []);

  return (
    <section
      id="home"
      className="relative w-full min-h-[calc(100vh-61px)] flex items-end bg-[#000000] border-b border-white/[0.08] overflow-hidden"
    >
      {/* Full-Screen Live-Action Looping Video Background (No Images, No Controls) */}
      <video
        ref={videoRef}
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
      >
        <source src="/assets/mevro-hero-video.mp4" type="video/mp4" />
      </video>

      {/* Atmospheric Dark Gradient Scrim for Foreground Readability */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-black/20 pointer-events-none"
      />

      {/* Foreground Hero Messaging & Primary Actions */}
      <div className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 pb-14 md:pb-20 pt-20">
        <div className="max-w-2xl space-y-5">
          <h1 className="text-[clamp(2.25rem,4.5vw,3.85rem)] leading-[1.06] font-semibold tracking-tight text-white [text-wrap:balance]">
            Meet Your AI-Powered Business Assistant
          </h1>

          <p className="text-base sm:text-lg text-[#D5E0DC] leading-relaxed max-w-xl">
            Discover how intelligent voice automation transforms customer calls, team
            collaboration, sales, and daily business operations.
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={onStartVoiceAgent}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] transition-colors whitespace-nowrap shrink-0"
            >
              <PhoneCall className="w-4 h-4" />
              Talk to Voice Agent
            </button>

            <a
              href="#dashboard"
              className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-medium rounded-lg border border-white/20 bg-black/55 backdrop-blur-sm text-white hover:border-[#35E69A]/60 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Open Voice Dashboard</span>
              <ArrowDown className="w-4 h-4 text-[#35E69A]" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};
