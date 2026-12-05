import React from 'react';
import {
  MessageSquare,
  Zap,
  Layers,
  Filter,
  CalendarCheck,
  BarChart3,
} from 'lucide-react';

const BENEFITS = [
  {
    title: 'Automated customer communication',
    description:
      'Consistent 24/7 coverage across WhatsApp, website chat, and voice inquiries using approved business knowledge.',
    Icon: MessageSquare,
  },
  {
    title: 'Faster response times',
    description:
      'Immediate answers for routine customer questions so prospects do not wait hours outside office schedules.',
    Icon: Zap,
  },
  {
    title: 'Reduced repetitive workload',
    description:
      'Offloads predictable FAQ, sizing, pricing, and routing tasks so staff focus on high-judgment decisions.',
    Icon: Layers,
  },
  {
    title: 'Better lead management',
    description:
      'Collects structured contact and qualification criteria cleanly instead of scattered manual notes.',
    Icon: Filter,
  },
  {
    title: 'Automated appointment handling',
    description:
      'Checks live calendar integrations to schedule, reschedule, and remind clients with fewer errors.',
    Icon: CalendarCheck,
  },
  {
    title: 'Improved business reporting',
    description:
      'Connects supported SQL, Stripe, and CRM systems to surface structured summaries for management.',
    Icon: BarChart3,
  },
];

export const BenefitsSection: React.FC = () => {
  return (
    <section id="benefits" className="py-20 border-t border-white/[0.08] bg-[#000000]">
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
          <div className="max-w-2xl">
            <p className="text-xs font-mono text-[#35E69A] mb-3 tracking-wide">
              Operational Impact
            </p>
            <h2 className="text-3xl md:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
              Less Manual Work. More Intelligent Business.
            </h2>
          </div>
          <p className="text-xs text-[#9CA8A3] max-w-sm leading-relaxed">
            Built to assist your team rather than replace human judgment. Actual outcomes depend on
            implementation scope and inquiry complexity.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {BENEFITS.map(({ title, description, Icon }) => (
            <div
              key={title}
              className="rounded-xl border border-white/[0.08] hover:border-[#35E69A]/35 bg-[#070A09] p-6 transition-colors"
            >
              <div className="w-9 h-9 rounded-lg bg-[#0D2B1F] border border-[#35E69A]/25 flex items-center justify-center text-[#35E69A] mb-4">
                <Icon className="w-4 h-4" />
              </div>
              <h3 className="text-base font-semibold text-white mb-2">{title}</h3>
              <p className="text-sm text-[#9CA8A3] leading-relaxed">{description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
