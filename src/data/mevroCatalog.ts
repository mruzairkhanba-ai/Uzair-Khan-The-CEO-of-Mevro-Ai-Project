export type ServiceId =
  | 'whatsapp-sales'
  | 'appointment-booking'
  | 'customer-support'
  | 'lead-qualification'
  | 'voice-receptionist'
  | 'business-reporting'
  | 'custom-workflow';

export interface MevroService {
  id: ServiceId;
  number: string;
  name: string;
  priceUsd: number;
  summary: string;
  capabilities: string[];
  benefits: string[];
  idealFor: string;
  caveat?: string;
}

export const SERVICE_PRICE_USD = 200;

export const MEVRO_SERVICES: MevroService[] = [
  {
    id: 'whatsapp-sales',
    number: '01',
    name: 'WhatsApp AI Sales Agent',
    priceUsd: SERVICE_PRICE_USD,
    summary:
      'Responds to incoming WhatsApp inquiries 24/7, explains products and pricing, handles routine objections, qualifies prospects, and transfers interested buyers to human representatives.',
    capabilities: [
      'Answers WhatsApp inquiries automatically around the clock',
      'Explains products, services, sizing, availability, and delivery',
      'Handles common customer objections and collects buyer details',
      'Qualifies leads and transfers warm prospects to your sales team',
    ],
    benefits: [
      'Faster response times inside and outside business hours',
      'Fewer repetitive conversations for staff',
      'Structured lead collection without missed inquiries',
    ],
    idealFor: 'E-commerce stores, retail brands, local service businesses, clinics',
  },
  {
    id: 'appointment-booking',
    number: '02',
    name: 'AI Appointment Booking Agent',
    priceUsd: SERVICE_PRICE_USD,
    summary:
      'Manages booking requests, checks live calendar availability through configured integrations, confirms appointments, handles rescheduling or cancellations, and dispatches reminders.',
    capabilities: [
      'Checks availability through configured calendar integrations',
      'Books, reschedules, and cancels appointments automatically',
      'Sends timely appointment reminders to reduce no-shows',
      'Synchronizes with Google Calendar, Outlook, or Cal.com',
    ],
    benefits: [
      'Less manual scheduling back-and-forth',
      'Fewer double-bookings and calendar mistakes',
      'Faster confirmations and better client convenience',
    ],
    idealFor: 'Clinics, consulting firms, educational institutions, salons, agencies',
    caveat: 'Bookings are only confirmed when the connected calendar integration returns confirmation.',
  },
  {
    id: 'customer-support',
    number: '03',
    name: 'AI Customer Support Agent',
    priceUsd: SERVICE_PRICE_USD,
    summary:
      'Resolves routine customer questions using approved company documentation, guides multi-step support conversations, and escalates complex or sensitive cases to human staff.',
    capabilities: [
      'Answers common questions grounded in approved company documentation',
      'Understands conversational, multi-step support inquiries',
      'Escalates complex or policy-sensitive tickets to human agents',
      'Provides consistent availability outside working hours',
    ],
    benefits: [
      'Faster first-response resolution for customers',
      'Reduced repetitive ticket volume for support teams',
      'Consistent, policy-accurate communication',
    ],
    idealFor: 'SaaS platforms, online stores, logistics teams, membership portals',
    caveat: 'Trained strictly on approved documentation—never invents refund or technical policies.',
  },
  {
    id: 'lead-qualification',
    number: '04',
    name: 'AI Lead Qualification Agent',
    priceUsd: SERVICE_PRICE_USD,
    summary:
      'Identifies prospective buyers, gathers structured qualification data against your business criteria, organizes records, and prepares personalized outreach for human validation.',
    capabilities: [
      'Captures and structures essential prospect information',
      'Evaluates incoming inquiries against your qualification criteria',
      'Organizes clean lead briefs for pipeline prioritization',
      'Drafts personalized outreach ready for human review',
    ],
    benefits: [
      'Cleaner, better-organized sales pipelines',
      'Less manual lead research and data entry',
      'Higher focus on ready-to-buy opportunities',
    ],
    idealFor: 'B2B consultancies, real estate teams, agencies, service providers',
  },
  {
    id: 'voice-receptionist',
    number: '05',
    name: 'AI Voice Receptionist',
    priceUsd: SERVICE_PRICE_USD,
    summary:
      'Answers incoming business calls professionally, introduces your company, handles approved FAQs, collects caller context, and routes or escalates calls to the right team.',
    capabilities: [
      'Answers incoming business calls with natural spoken dialogue',
      'Introduces your company and answers approved FAQs',
      'Collects caller name, contact details, and inquiry reason',
      'Routes callers to the right department or escalates complex issues',
    ],
    benefits: [
      'Eliminates missed routine calls during peak hours',
      'Consistent call handling across every customer touchpoint',
      'Frees front-desk staff for high-priority interactions',
    ],
    idealFor: 'Medical practices, law firms, hospitality, property management, multi-desk offices',
  },
  {
    id: 'business-reporting',
    number: '06',
    name: 'AI Business Reporting Agent',
    priceUsd: SERVICE_PRICE_USD,
    summary:
      'Connects to supported SQL databases, Stripe, and CRM systems to retrieve operational metrics, generate scheduled reports, and surface notable trends or anomalies for management.',
    capabilities: [
      'Connects to SQL databases, Stripe, CRM systems, and supported data sources',
      'Retrieves key operational metrics and generates structured reports',
      'Highlights trends, shifts, and unusual changes automatically',
      'Delivers actionable summaries to management',
    ],
    benefits: [
      'Eliminates manual spreadsheet compilation',
      'Faster visibility into revenue and operational bottlenecks',
      'More informed leadership decisions',
    ],
    idealFor: 'Operations teams, finance leads, multi-location businesses, founders',
  },
  {
    id: 'custom-workflow',
    number: '07',
    name: 'Custom AI Agents & Workflow Automation',
    priceUsd: SERVICE_PRICE_USD,
    summary:
      'Bespoke multi-agent pipelines, CRM synchronization, invoice and document data extraction, automated email workflows, Slack automation, and custom API integrations tailored to your stack.',
    capabilities: [
      'Automated email workflows and smart inquiry routing',
      'Two-way CRM synchronization and API-based integrations',
      'Invoice, form, and document data extraction',
      'WhatsApp, Slack, and multi-agent operational workflows',
    ],
    benefits: [
      'Connects disconnected systems without manual copy-pasting',
      'Engineered specifically around your existing processes',
      'Clear $200 per agreed service pricing structure',
    ],
    idealFor: 'Companies with unique workflows or multi-tool automation requirements',
    caveat: 'Custom integrations are evaluated by our engineering team to confirm technical feasibility and final scope.',
  },
];

export interface ProcessStep {
  step: string;
  title: string;
  timeline: string;
  description: string;
}

export const IMPLEMENTATION_PROCESS: ProcessStep[] = [
  {
    step: '01',
    title: 'Discover',
    timeline: 'Consultation',
    description:
      'We examine how your team works today, pinpoint repetitive clerical tasks, and isolate the highest-value automation opportunities.',
  },
  {
    step: '02',
    title: 'Design',
    timeline: 'Architecture',
    description:
      'We map the agent behavior, conversation guardrails, approved knowledge sources, and integration touchpoints around your exact criteria.',
  },
  {
    step: '03',
    title: 'Build & Integrate',
    timeline: '2–6 weeks indicative',
    description:
      'Our engineering team builds the agent and connects supported APIs, calendars, databases, or messaging channels. Single-function agents typically take around 2 weeks; multi-system enterprise workflows take 3–6 weeks.',
  },
  {
    step: '04',
    title: 'Launch & Improve',
    timeline: 'Ongoing tuning',
    description:
      'We test every escalation rule, deploy the live workflow, and monitor real operational performance for ongoing refinement.',
  },
];

export interface ObjectionFaq {
  question: string;
  answer: string;
}

export const OBJECTION_FAQS: ObjectionFaq[] = [
  {
    question: 'Why is each service $200, and is that a monthly fee?',
    answer:
      'Our standard price is $200 USD per service—never a surprise monthly subscription from us. Two separate services total $400, and three total $600. You are investing in a customized system built around your workflow. Third-party API, hosting, or usage costs are separate, and unusual custom integrations are scoped upfront by our engineering team.',
  },
  {
    question: 'I already have employees. Will AI replace my team?',
    answer:
      'Our goal is not necessarily to replace your employees. Automation handles repetitive, predictable tasks—like routine status checks, FAQ replies, or data entry—so your team can focus on sensitive conversations, complex decisions, and customer relationships.',
  },
  {
    question: 'I do not have technical AI knowledge. Can I still use this?',
    answer:
      'Yes. You do not need technical expertise. You explain the operational bottleneck in plain language, and our engineering team handles configuration, integrations, testing, and deployment.',
  },
  {
    question: 'Can you customize the agent to match my exact business rules?',
    answer:
      'Yes. Customization is core to Mevro AI. Rather than selling a generic off-the-shelf chatbot, we align the agent with your approved policies, qualification rules, tone, and supported software.',
  },
  {
    question: 'How accurate are the 70% clerical reduction and time-savings estimates?',
    answer:
      'The 70% reduction in repetitive clerical duties is a Mevro AI website benchmark, not a guarantee for every business. Your actual time savings depend on weekly manual hours, how repetitive your inquiries are, and final integration complexity.',
  },
];

export type LeadQualificationLevel = 'hot' | 'warm' | 'cold' | 'not_qualified';
export type EmailNotificationStatus = 'sent' | 'failed' | 'pending_config';

export interface ProjectBriefDraft {
  fullName: string;
  businessName: string;
  businessEmail: string;
  contactNumber: string;
  country: string;
  websiteUrl: string;
  businessType: string;
  selectedServices: ServiceId[];
  operationalProblem: string;
  desiredFeatures: string;
  expectedOutcome: string;
  preferredTimeline: string;
  budgetExpectations: string;
  customerQuestions: string;
  existingSoftware: string;
  weeklyManualHours: number;
  estimatedAutomatablePct: number;
  dailyInquiries: number;
  budgetConfirmed: boolean;
  handoverRequested: boolean;
  contactPermission: boolean;
  leadQualification: LeadQualificationLevel;
  additionalFeedback: string;
}

export const INITIAL_BRIEF_DRAFT: ProjectBriefDraft = {
  fullName: '',
  businessName: '',
  businessEmail: '',
  contactNumber: '',
  country: '',
  websiteUrl: '',
  businessType: '',
  selectedServices: ['whatsapp-sales'],
  operationalProblem: '',
  desiredFeatures: '',
  expectedOutcome: '',
  preferredTimeline: '',
  budgetExpectations: '',
  customerQuestions: '',
  existingSoftware: '',
  weeklyManualHours: 20,
  estimatedAutomatablePct: 60,
  dailyInquiries: 45,
  budgetConfirmed: false,
  handoverRequested: false,
  contactPermission: false,
  leadQualification: 'warm',
  additionalFeedback: '',
};

export function getServiceById(id: string): MevroService | undefined {
  return MEVRO_SERVICES.find((s) => s.id === id);
}

export function calculateQuoteUsd(selectedServices: ServiceId[]): number {
  return selectedServices.length * SERVICE_PRICE_USD;
}

export function calculateHoursSaved(weeklyHours: number, automatablePct: number): number {
  const safeHours = Math.max(0, Math.min(168, Number.isFinite(weeklyHours) ? weeklyHours : 0));
  const safePct = Math.max(0, Math.min(100, Number.isFinite(automatablePct) ? automatablePct : 0));
  return Math.round(safeHours * (safePct / 100) * 10) / 10;
}
