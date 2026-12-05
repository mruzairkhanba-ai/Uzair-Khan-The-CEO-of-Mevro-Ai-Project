import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  MessageSquarePlus,
  Star,
} from 'lucide-react';
import { saveFeedbackToFirestore } from '../lib/firebase';

export interface SessionFeedbackItem {
  id: string;
  businessType: string;
  preferredPlatform: string;
  requestedFeature: string;
}

interface FeedbackCarouselSectionProps {
  sessionFeedback: SessionFeedbackItem[];
  savedLeadId: string | null;
  defaultBusinessType: string;
  onFeedbackPersisted: (id: string, item: SessionFeedbackItem) => void;
}

interface ReviewItem {
  id: string;
  name: string;
  role: string;
  quote: string;
  rating: number;
  avatarVariant: 'male-beard' | 'female' | 'male-glasses' | 'female-exec' | 'live';
  isLiveSubmission: boolean;
}

const REFERENCE_REVIEWS: ReviewItem[] = [
  {
    id: 'rev-ali',
    name: 'Ali Raza',
    role: 'CEO, TechVista',
    quote:
      '"Mevro AI helped us automate our daily workflows and save hours of manual work. The team is professional and the results are outstanding!"',
    rating: 5,
    avatarVariant: 'male-beard',
    isLiveSubmission: false,
  },
  {
    id: 'rev-sara',
    name: 'Sara Khan',
    role: 'Founder, Digital Hive',
    quote:
      '"Incredible AI solutions! Mevro AI made our business more productive and brought real efficiency. Highly recommended!"',
    rating: 5,
    avatarVariant: 'female',
    isLiveSubmission: false,
  },
  {
    id: 'rev-hamza',
    name: 'Hamza Malik',
    role: 'Product Manager',
    quote:
      'Professional, reliable and easy to work with. Mevro AI exceeded our expectations and delivered exactly what we needed.',
    rating: 5,
    avatarVariant: 'male-glasses',
    isLiveSubmission: false,
  },
  {
    id: 'rev-ayesha',
    name: 'Ayesha Noor',
    role: 'Operations Director, CarePoint',
    quote:
      '"Our WhatsApp inquiries and appointment bookings run around the clock now, letting our staff focus on high-value customer conversations."',
    rating: 5,
    avatarVariant: 'female-exec',
    isLiveSubmission: false,
  },
];

const ReviewAvatar: React.FC<{ variant: ReviewItem['avatarVariant']; name: string }> = ({
  variant,
  name,
}) => {
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (variant === 'live') {
    return (
      <div className="w-12 h-12 rounded-full border-2 border-[#35E69A]/75 bg-gradient-to-br from-[#0F2C20] to-[#040B08] flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(53,230,154,0.2)]">
        <span className="text-xs font-semibold text-[#35E69A] tracking-wide">{initials}</span>
      </div>
    );
  }

  return (
    <div className="w-12 h-12 rounded-full border-2 border-[#35E69A]/75 bg-gradient-to-b from-[#172821] to-[#080F0C] overflow-hidden flex items-end justify-center shrink-0 shadow-[0_0_16px_rgba(53,230,154,0.18)]">
      <svg viewBox="0 0 64 64" className="w-full h-full" aria-hidden="true">
        <defs>
          <linearGradient id={`bg-${variant}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1B3027" />
            <stop offset="100%" stopColor="#09130F" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" fill={`url(#bg-${variant})`} />

        {/* Shoulders / Suit */}
        <path
          d="M10 64 C12 49, 22 45, 32 45 C42 45, 52 49, 54 64 Z"
          fill={variant === 'female' || variant === 'female-exec' ? '#13241D' : '#101815'}
        />
        <path d="M26 45 L32 54 L38 45 Z" fill="#D5E2DC" opacity="0.85" />

        {/* Neck */}
        <rect x="28" y="37" width="8" height="10" rx="3" fill="#D9B295" />

        {/* Hair Back (for female variants) */}
        {(variant === 'female' || variant === 'female-exec') && (
          <path
            d="M18 28 C18 14, 46 14, 46 28 L48 45 C44 43, 41 40, 41 34 L23 34 C23 40, 20 43, 16 45 Z"
            fill="#1D1918"
          />
        )}

        {/* Face */}
        <ellipse cx="32" cy="27" rx="10.5" ry="12.5" fill="#E3BEA2" />

        {/* Hair Top */}
        {variant === 'male-beard' || variant === 'male-glasses' ? (
          <path
            d="M21 25 C20 14, 44 13, 43 25 C41 19, 23 19, 21 25 Z"
            fill="#1B1918"
          />
        ) : (
          <path
            d="M21 26 C21 14, 43 14, 43 26 C38 19, 26 19, 21 26 Z"
            fill="#1D1918"
          />
        )}

        {/* Beard for male variants */}
        {(variant === 'male-beard' || variant === 'male-glasses') && (
          <path
            d="M22.5 29 C23 37, 27 40, 32 40 C37 40, 41 37, 41.5 29 C39 33, 36 34.5, 32 34.5 C28 34.5, 25 33, 22.5 29 Z"
            fill="#24201E"
            opacity="0.9"
          />
        )}

        {/* Eyes */}
        <circle cx="28" cy="26" r="1.2" fill="#1C1917" />
        <circle cx="36" cy="26" r="1.2" fill="#1C1917" />

        {/* Glasses for Hamza Malik */}
        {variant === 'male-glasses' && (
          <g stroke="#2B3632" strokeWidth="1.2" fill="none">
            <rect x="24.5" y="23.5" width="6.5" height="4.8" rx="1.4" />
            <rect x="33" y="23.5" width="6.5" height="4.8" rx="1.4" />
            <line x1="31" y1="25.5" x2="33" y2="25.5" />
          </g>
        )}

        {/* Warm Smile */}
        <path
          d="M28.5 32.5 Q32 35 35.5 32.5"
          fill="none"
          stroke="#A86D56"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};

export const FeedbackCarouselSection: React.FC<FeedbackCarouselSectionProps> = ({
  sessionFeedback,
  savedLeadId,
  defaultBusinessType,
  onFeedbackPersisted,
}) => {
  const [activeStep, setActiveStep] = useState(0);
  const [showForm, setShowForm] = useState(false);
  const [reviewerName, setReviewerName] = useState('');
  const [businessType, setBusinessType] = useState(defaultBusinessType);
  const [preferredPlatform, setPreferredPlatform] = useState('');
  const [requestedFeature, setRequestedFeature] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedId, setConfirmedId] = useState<string | null>(null);

  const allReviews = useMemo<ReviewItem[]>(() => {
    const liveItems: ReviewItem[] = sessionFeedback.map((fb) => ({
      id: fb.id,
      name: fb.businessType || 'Business Visitor',
      role: fb.preferredPlatform || 'Mevro AI Client Review',
      quote: `"${fb.requestedFeature}"`,
      rating: 5,
      avatarVariant: 'live',
      isLiveSubmission: true,
    }));
    return [...liveItems, ...REFERENCE_REVIEWS];
  }, [sessionFeedback]);

  useEffect(() => {
    if (activeStep >= allReviews.length) {
      setActiveStep(0);
    }
  }, [activeStep, allReviews.length]);

  useEffect(() => {
    if (showForm || allReviews.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % allReviews.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [showForm, allReviews.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!requestedFeature.trim()) {
      setError('Please enter your review message before submitting.');
      return;
    }

    const displayName = reviewerName.trim() || businessType.trim() || defaultBusinessType || 'Visitor';

    setSubmitting(true);
    try {
      const res = await saveFeedbackToFirestore({
        businessType: displayName,
        preferredPlatform: preferredPlatform.trim() || 'Business Automation',
        requestedFeature: requestedFeature.trim(),
        missingCapability: '',
        notes: businessType.trim(),
        leadId: savedLeadId ?? '',
        sourceMode: 'form',
      });
      setConfirmedId(res.feedbackId);
      onFeedbackPersisted(res.feedbackId, {
        id: res.feedbackId,
        businessType: displayName,
        preferredPlatform: preferredPlatform.trim() || businessType.trim() || 'Mevro AI Client',
        requestedFeature: requestedFeature.trim(),
      });
      setActiveStep(0);
      setReviewerName('');
      setRequestedFeature('');
      setPreferredPlatform('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save review right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const orderedWindow = useMemo(() => {
    const result: ReviewItem[] = [];
    for (let i = 0; i < allReviews.length; i += 1) {
      result.push(allReviews[(activeStep + i) % allReviews.length]);
    }
    return result;
  }, [activeStep, allReviews]);

  return (
    <section id="reviews" className="py-16 md:py-20 bg-[#000000]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        {/* Clean Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="text-2xl md:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
              Trusted Feedback
            </h2>
            <p className="mt-1.5 text-sm text-[#9CA8A3]">
              What businesses say about automating workflows and customer engagement with Mevro AI.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            {showForm ? 'Close' : 'Add Review'}
          </button>
        </div>

        {/* Automatic Step-by-Step 3-Card Review Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 overflow-hidden">
          {orderedWindow.slice(0, 3).map((item) => (
            <article
              key={`${item.id}-${activeStep}`}
              className="animate-review-step rounded-xl border border-[#35E69A]/25 hover:border-[#35E69A]/50 bg-gradient-to-b from-[#08120E] to-[#040807] p-6 flex flex-col justify-between transition-colors shadow-[0_0_28px_rgba(53,230,154,0.06)]"
            >
              <div>
                {/* Card Header: Avatar + Name/Role on left, 5 Emerald Stars on right */}
                <div className="flex items-start justify-between gap-3 mb-5">
                  <div className="flex items-center gap-3 min-w-0">
                    <ReviewAvatar variant={item.avatarVariant} name={item.name} />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-white truncate">
                        {item.name}
                      </h3>
                      <p className="text-xs text-[#9CA8A3] truncate">{item.role}</p>
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-0.5 shrink-0 pt-1"
                    aria-label={`${item.rating} out of 5 stars`}
                  >
                    {Array.from({ length: item.rating }).map((_, idx) => (
                      <Star
                        key={idx}
                        className="w-3.5 h-3.5 fill-[#35E69A] text-[#35E69A]"
                      />
                    ))}
                  </div>
                </div>

                {/* Quote with Emerald Opening Quote Icon */}
                <div className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="text-3xl leading-none font-serif font-bold text-[#35E69A] select-none shrink-0 -mt-1"
                  >
                    &ldquo;
                  </span>
                  <p className="text-sm text-[#D6E0DC] leading-relaxed">{item.quote}</p>
                </div>
              </div>
            </article>
          ))}
        </div>

        {/* Connected Firestore Review Submission Form */}
        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="mt-8 rounded-xl border border-[#35E69A]/30 bg-[#060E0B] p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-base font-semibold text-white">
                Add Your Mevro AI Review
              </h3>
              <span className="text-xs text-[#9CA8A3]">Saved directly to Firestore</span>
            </div>

            {confirmedId && (
              <div className="flex items-center gap-2 rounded-lg bg-[#35E69A]/10 border border-[#35E69A]/30 px-4 py-2.5 text-xs text-[#35E69A]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Review saved to Firestore (ID: <span className="font-mono">{confirmedId}</span>).
                </span>
              </div>
            )}

            {error && (
              <div className="flex items-center gap-2 rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <input
                type="text"
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                placeholder="Your Name (e.g., Ali Raza)"
                maxLength={120}
                className="w-full bg-black border border-white/[0.12] focus:border-[#35E69A] focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#6B7873]"
              />
              <input
                type="text"
                value={preferredPlatform}
                onChange={(e) => setPreferredPlatform(e.target.value)}
                placeholder="Role & Company (e.g., CEO, TechVista)"
                maxLength={120}
                className="w-full bg-black border border-white/[0.12] focus:border-[#35E69A] focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#6B7873]"
              />
              <input
                type="text"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                placeholder="Industry (optional)"
                maxLength={120}
                className="w-full bg-black border border-white/[0.12] focus:border-[#35E69A] focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#6B7873]"
              />
            </div>

            <textarea
              rows={3}
              value={requestedFeature}
              onChange={(e) => setRequestedFeature(e.target.value)}
              placeholder="Write your review about Mevro AI *"
              maxLength={1000}
              className="w-full bg-black border border-white/[0.12] focus:border-[#35E69A] focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#6B7873]"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Submit Review
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
};
