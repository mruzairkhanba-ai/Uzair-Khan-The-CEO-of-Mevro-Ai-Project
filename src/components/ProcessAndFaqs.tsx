import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { IMPLEMENTATION_PROCESS, OBJECTION_FAQS } from '../data/mevroCatalog';

export const ProcessAndFaqs: React.FC = () => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [studioImgFailed, setStudioImgFailed] = useState(false);

  return (
    <section id="process" className="py-20 border-t border-white/[0.08]">
      <div className="max-w-6xl mx-auto px-6 space-y-20">
        {/* 4-Step Implementation Process */}
        <div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch mb-12">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-mono text-[#2EE59D] mb-3 tracking-wide">
                How Mevro AI Delivers
              </p>
              <h2 className="text-3xl md:text-4xl font-semibold tracking-tight text-[#F4F7F6] mb-4 [text-wrap:balance]">
                Four structured steps from discovery to live deployment
              </h2>
              <p className="text-sm text-[#9BA8A3] leading-relaxed">
                Single-function targeted agents typically take around 2 weeks, while larger
                multi-system enterprise workflows typically take 3–6 weeks. Final delivery dates are
                confirmed by our engineering team after reviewing your integrations.
              </p>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[220px] rounded-xl overflow-hidden border border-white/[0.08] bg-[#111518]">
                {!studioImgFailed ? (
                  <img
                    src="/src/assets/images/mevro_agency_studio_1795957397729.jpg"
                    alt="Mevro AI engineering and consultancy workspace"
                    referrerPolicy="no-referrer"
                    onError={() => setStudioImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[220px] flex items-center justify-center p-6 bg-gradient-to-br from-[#14191D] to-[#090B0D]">
                    <span className="text-sm text-[#9BA8A3]">
                      Mevro AI Implementation Engineering
                    </span>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#090B0D]/80 via-transparent to-transparent pointer-events-none" />
                <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-xs text-[#E6ECEA]">
                  <span>Dedicated engineering configuration</span>
                  <span className="font-mono tabular-nums text-[#2EE59D]">2–6 wks indicative</span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {IMPLEMENTATION_PROCESS.map((item) => (
              <div
                key={item.step}
                className="bg-[#111518] border border-white/[0.08] rounded-xl p-6 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between text-xs font-mono text-[#9BA8A3] mb-3 tabular-nums">
                    <span className="text-[#2EE59D]">{item.step}</span>
                    <span>{item.timeline}</span>
                  </div>
                  <h3 className="text-base font-semibold text-[#F4F7F6] mb-2">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#9BA8A3] leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Objection Handling & Scope Clarity */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start pt-10 border-t border-white/[0.08]">
          <div className="lg:col-span-5">
            <p className="text-xs font-mono text-[#2EE59D] mb-3 tracking-wide">
              Common Questions
            </p>
            <h2 className="text-2xl md:text-3xl font-semibold tracking-tight text-[#F4F7F6] mb-3 [text-wrap:balance]">
              Clear answers on pricing, team roles, and customization
            </h2>
            <p className="text-sm text-[#9BA8A3] leading-relaxed">
              We keep expectations honest: no inflated guarantees, no hidden recurring fees from
              Mevro AI, and human supervision stays in your hands.
            </p>
          </div>

          <div className="lg:col-span-7 divide-y divide-white/[0.08] border border-white/[0.08] rounded-xl bg-[#111518]">
            {OBJECTION_FAQS.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={faq.question}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 px-6 py-4 text-left hover:bg-white/[0.02] transition-colors"
                  >
                    <span className="text-sm font-medium text-[#F4F7F6]">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#9BA8A3] shrink-0 transition-transform duration-150 ${
                        isOpen ? 'rotate-180 text-[#2EE59D]' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-5 text-sm text-[#9BA8A3] leading-relaxed">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
