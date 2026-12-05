import React from 'react';
import {
  Check,
  Plus,
  Mic,
  MessageSquare,
  CalendarClock,
  Headphones,
  Target,
  PhoneIncoming,
  BarChart2,
  Cpu,
} from 'lucide-react';
import {
  MEVRO_SERVICES,
  type MevroService,
  type ServiceId,
} from '../data/mevroCatalog';

interface ServicesSectionProps {
  selectedServices: ServiceId[];
  onToggleService: (id: ServiceId) => void;
  onAskAgentAboutService: (service: MevroService) => void;
}

const SERVICE_ICONS: Record<ServiceId, React.ComponentType<{ className?: string }>> = {
  'whatsapp-sales': MessageSquare,
  'appointment-booking': CalendarClock,
  'customer-support': Headphones,
  'lead-qualification': Target,
  'voice-receptionist': PhoneIncoming,
  'business-reporting': BarChart2,
  'custom-workflow': Cpu,
};

export const ServicesSection: React.FC<ServicesSectionProps> = ({
  selectedServices,
  onToggleService,
  onAskAgentAboutService,
}) => {
  return (
    <section id="services" className="py-20 border-t border-white/[0.08] bg-[#000000]">
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
          <div className="max-w-2xl">
            <p className="text-xs font-mono text-[#35E69A] mb-3 tracking-wide">
              Mevro AI Services · $200 USD Per Service
            </p>
            <h2 className="text-3xl md:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
              Specialized AI agents built for your workflows
            </h2>
          </div>
          <p className="text-sm text-[#9CA8A3] max-w-sm leading-relaxed">
            Select any service below or ask our Voice Agent to recommend the best fit for your
            operations.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {MEVRO_SERVICES.map((service) => {
            const isSelected = selectedServices.includes(service.id);
            const isCustom = service.id === 'custom-workflow';
            const Icon = SERVICE_ICONS[service.id];
            const primaryBenefit = service.benefits[0] ?? 'Streamlines repetitive business tasks';

            return (
              <article
                key={service.id}
                className={`group flex flex-col justify-between rounded-xl border p-6 transition-all duration-200 hover:-translate-y-0.5 ${
                  isCustom ? 'md:col-span-2 lg:col-span-3' : ''
                } ${
                  isSelected
                    ? 'bg-[#07120D] border-[#35E69A]/55'
                    : 'bg-[#070A09] border-white/[0.08] hover:border-[#35E69A]/40'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-4 mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-[#0D2B1F] border border-[#35E69A]/25 flex items-center justify-center text-[#35E69A] shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-[11px] font-mono text-[#9CA8A3] tabular-nums block">
                          {service.number}
                        </span>
                        <h3 className="text-base font-semibold text-white tracking-tight">
                          {service.name}
                        </h3>
                      </div>
                    </div>

                    <span className="font-mono text-sm font-semibold text-[#35E69A] tabular-nums whitespace-nowrap shrink-0">
                      ${service.priceUsd}
                    </span>
                  </div>

                  <p className="text-sm text-[#9CA8A3] leading-relaxed mb-4">
                    {service.summary}
                  </p>

                  <p className="text-xs text-[#D5DEDB] mb-5">
                    <span className="text-[#35E69A] font-medium">Benefit:</span> {primaryBenefit}
                  </p>
                </div>

                <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onToggleService(service.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-[#35E69A] text-black border-[#35E69A]'
                        : 'bg-black text-white border-white/[0.12] hover:border-[#35E69A]/50'
                    }`}
                  >
                    {isSelected ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Selected
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        Add to Brief
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onAskAgentAboutService(service)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9CA8A3] hover:text-[#35E69A] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    Ask Voice Agent
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
};
