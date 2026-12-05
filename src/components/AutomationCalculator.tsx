import React from 'react';
import {
  MEVRO_SERVICES,
  SERVICE_PRICE_USD,
  calculateHoursSaved,
  calculateQuoteUsd,
  type ProjectBriefDraft,
  type ServiceId,
} from '../data/mevroCatalog';

interface AutomationCalculatorProps {
  brief: ProjectBriefDraft;
  onUpdateBrief: (patch: Partial<ProjectBriefDraft>) => void;
  onToggleService: (id: ServiceId) => void;
  onScrollToBrief: () => void;
}

export const AutomationCalculator: React.FC<AutomationCalculatorProps> = ({
  brief,
  onUpdateBrief,
  onToggleService,
  onScrollToBrief,
}) => {
  const hoursSaved = calculateHoursSaved(brief.weeklyManualHours, brief.estimatedAutomatablePct);
  const annualHoursSaved = Math.round(hoursSaved * 52);
  const totalQuote = calculateQuoteUsd(brief.selectedServices);

  return (
    <section id="calculator" className="py-20 border-t border-white/[0.08] bg-[#040605]">
      <div className="max-w-6xl mx-auto px-6">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-mono text-[#35E69A] mb-3 tracking-wide">
            Time-Saving & Pricing Estimator
          </p>
          <h2 className="text-3xl md:text-4xl font-semibold tracking-tight text-white mb-3 [text-wrap:balance]">
            Estimate weekly time freed up and service quote
          </h2>
          <p className="text-sm text-[#9CA8A3] leading-relaxed">
            Adjust your current manual hours below or ask the Voice Agent to compute an estimate
            during your conversation.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 bg-[#070A09] border border-white/[0.08] rounded-xl p-6 md:p-8 space-y-6">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="calc-weekly-hours" className="text-sm font-medium text-white">
                  Weekly team hours spent on repetitive tasks
                </label>
                <span className="font-mono text-sm text-[#35E69A] tabular-nums">
                  {brief.weeklyManualHours} hrs/wk
                </span>
              </div>
              <input
                id="calc-weekly-hours"
                type="range"
                min={1}
                max={120}
                value={brief.weeklyManualHours}
                onChange={(e) => onUpdateBrief({ weeklyManualHours: Number(e.target.value) })}
                className="w-full accent-[#35E69A] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-[#6B7873] font-mono tabular-nums mt-1">
                <span>1 hr</span>
                <span>60 hrs</span>
                <span>120 hrs</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="calc-automatable-pct" className="text-sm font-medium text-white">
                  Estimated share of tasks that are repetitive & rule-based
                </label>
                <span className="font-mono text-sm text-[#35E69A] tabular-nums">
                  {brief.estimatedAutomatablePct}%
                </span>
              </div>
              <input
                id="calc-automatable-pct"
                type="range"
                min={10}
                max={90}
                step={5}
                value={brief.estimatedAutomatablePct}
                onChange={(e) =>
                  onUpdateBrief({ estimatedAutomatablePct: Number(e.target.value) })
                }
                className="w-full accent-[#35E69A] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-[#6B7873] font-mono tabular-nums mt-1">
                <span>10% conservative</span>
                <span>50%</span>
                <span>90% high-volume</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="calc-daily-inquiries"
                  className="block text-xs font-medium text-[#9CA8A3] mb-1.5"
                >
                  Approximate daily inquiries or transactions
                </label>
                <input
                  id="calc-daily-inquiries"
                  type="number"
                  min={0}
                  max={10000}
                  value={brief.dailyInquiries}
                  onChange={(e) =>
                    onUpdateBrief({
                      dailyInquiries: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full bg-black border border-white/[0.12] focus:border-[#35E69A] focus:outline-none rounded-lg px-3.5 py-2 text-sm font-mono tabular-nums text-white"
                />
              </div>

              <div>
                <div className="block text-xs font-medium text-[#9CA8A3] mb-1.5">
                  Standard rate per selected service
                </div>
                <div className="w-full bg-black border border-white/[0.08] rounded-lg px-3.5 py-2 text-sm font-mono tabular-nums text-[#D5DEDB]">
                  ${SERVICE_PRICE_USD} USD per service
                </div>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-[#9CA8A3] mb-2.5">
                Services included ({brief.selectedServices.length} selected)
              </div>
              <div className="flex flex-wrap gap-2">
                {MEVRO_SERVICES.map((srv) => {
                  const active = brief.selectedServices.includes(srv.id);
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => onToggleService(srv.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#35E69A]/15 border-[#35E69A]/60 text-[#35E69A]'
                          : 'bg-black border-white/[0.08] text-[#9CA8A3] hover:text-white'
                      }`}
                    >
                      {srv.number}. {srv.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#070A09] border border-white/[0.08] rounded-xl p-6 md:p-8 flex flex-col justify-between">
            <div className="space-y-6">
              <div>
                <div className="text-xs text-[#9CA8A3] mb-1">Potential weekly time freed up</div>
                <div className="text-4xl font-semibold font-mono tabular-nums text-[#35E69A]">
                  {hoursSaved} hrs/week
                </div>
                <div className="text-xs font-mono tabular-nums text-[#9CA8A3] mt-1">
                  ~{annualHoursSaved} hrs/year across {brief.weeklyManualHours} hrs ×{' '}
                  {brief.estimatedAutomatablePct}%
                </div>
              </div>

              <div className="pt-5 border-t border-white/[0.08]">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-xs text-[#9CA8A3]">Combined service quote</span>
                  <span className="text-2xl font-semibold font-mono tabular-nums text-white">
                    ${totalQuote} USD
                  </span>
                </div>
                <p className="text-xs text-[#9CA8A3] mt-1.5">
                  {brief.selectedServices.length}{' '}
                  {brief.selectedServices.length === 1 ? 'service' : 'services'} × ${SERVICE_PRICE_USD}{' '}
                  USD. Not a recurring monthly charge. Third-party API, hosting, or usage costs are
                  separate.
                </p>
              </div>

              <div className="rounded-lg bg-black border border-white/[0.08] p-4 space-y-2 text-xs text-[#9CA8A3] leading-relaxed">
                <p>
                  <span className="text-white font-medium">Initial estimate only:</span> This
                  projection is not a guaranteed result. Actual outcomes depend on implementation,
                  integration scope, and inquiry complexity.
                </p>
              </div>
            </div>

            <div className="pt-6 mt-6 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={onScrollToBrief}
                className="w-full py-2.5 px-4 text-sm font-semibold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] transition-colors whitespace-nowrap"
              >
                Continue to Project Brief
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
