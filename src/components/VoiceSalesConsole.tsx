import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  MessageSquare,
  Send,
  Volume2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Activity,
  FileText,
  Headphones,
  Phone,
  BarChart3,
  Bot,
  Calendar,
  Workflow,
  Download,
  Bell,
  Radio,
  ArrowUpRight,
  ChevronDown,
  X,
} from 'lucide-react';
import {
  MEVRO_SERVICES,
  SERVICE_PRICE_USD,
  calculateHoursSaved,
  calculateQuoteUsd,
  type ProjectBriefDraft,
  type ServiceId,
} from '../data/mevroCatalog';
import {
  EMAIL_REGEX,
  saveFeedbackToFirestore,
  submitLeadWithNotification,
  type LeadEmailStatus,
} from '../lib/firebase';

export interface TranscriptEntry {
  id: string;
  role: 'user' | 'agent' | 'system';
  text: string;
  timestamp: string;
}

interface VoiceSalesConsoleProps {
  brief: ProjectBriefDraft;
  onUpdateBrief: (patch: Partial<ProjectBriefDraft>) => void;
  onSelectServices: (services: ServiceId[]) => void;
  onToggleService?: (id: ServiceId) => void;
  savedLeadId?: string | null;
  onLeadPersisted: (leadId: string) => void;
  onFeedbackPersisted: (
    feedbackId: string,
    summary?: { businessType: string; requestedFeature: string },
  ) => void;
  externalPrompt?: { id: number; text: string } | null;
  autoStartTrigger?: number;
  onTranscriptChange?: (summary: string) => void;
  conversationSummary?: string;
}

type ConnectionState = 'idle' | 'connecting' | 'active' | 'error';

type AgentDisplayStatus =
  | 'Ready to assist'
  | 'Listening to you'
  | 'Understanding your request'
  | 'Preparing a response'
  | 'Speaking'
  | 'Conversation ended';

type DashboardTab = 'dashboard' | 'transcript' | 'brief';

const STARTER_PROMPTS = [
  'We run an online store with 100 WhatsApp inquiries daily',
  'How much do your AI automation services cost?',
  'We need WhatsApp automation and appointment booking',
  'I already have employees—how would AI help?',
];

const ROUTING_PINS = [
  { id: 'pin-0', y: 72 },
  { id: 'pin-1', y: 146 },
  { id: 'pin-2', y: 220 },
  { id: 'pin-3', y: 294 },
  { id: 'pin-4', y: 368 },
];

const SERVICE_SHORT_LABELS: Record<ServiceId, { label: string; short: string }> = {
  'whatsapp-sales': { label: 'WhatsApp Sales', short: '24/7 WhatsApp Lead & Sales' },
  'appointment-booking': { label: 'Appointment Booking', short: 'Calendar & Reminder Sync' },
  'customer-support': { label: 'Customer Support', short: 'Approved Docs & Escalation' },
  'lead-qualification': { label: 'Lead Qualification', short: 'Buyer Scoring & Pipeline' },
  'voice-receptionist': { label: 'Voice Receptionist', short: 'Inbound Call Routing' },
  'business-reporting': { label: 'Business Reporting', short: 'SQL, Stripe & CRM Metrics' },
  'custom-workflow': { label: 'Custom Automation', short: 'Multi-Agent API Workflows' },
};

function getServiceIcon(id: ServiceId) {
  switch (id) {
    case 'whatsapp-sales':
      return MessageSquare;
    case 'appointment-booking':
      return Calendar;
    case 'customer-support':
      return Headphones;
    case 'lead-qualification':
      return Bot;
    case 'voice-receptionist':
      return Phone;
    case 'business-reporting':
      return BarChart3;
    case 'custom-workflow':
      return Workflow;
  }
}

function downsampleTo16k(buffer: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000) return buffer;
  const ratio = inputSampleRate / 16000;
  const newLength = Math.max(1, Math.round(buffer.length / ratio));
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.min(buffer.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      accum += buffer[i];
      count += 1;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function floatTo16BitBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i += 1) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const sampleCount = Math.floor(binary.length / 2);
  if (sampleCount === 0) return new Float32Array(0);
  const bytes = new Uint8Array(sampleCount * 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

function formatTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const VoiceSalesConsole: React.FC<VoiceSalesConsoleProps> = ({
  brief,
  onUpdateBrief,
  onSelectServices,
  onToggleService,
  savedLeadId = null,
  onLeadPersisted,
  onFeedbackPersisted,
  externalPrompt,
  autoStartTrigger,
  onTranscriptChange,
  conversationSummary = '',
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>('dashboard');
  const [mode, setMode] = useState<'voice' | 'chat'>('voice');
  const [connState, setConnState] = useState<ConnectionState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [isAwaitingResponse, setIsAwaitingResponse] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [inputLevel, setInputLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);
  const [isAgentSpeaking, setIsAgentSpeaking] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([
    {
      id: 'welcome-msg',
      role: 'agent',
      text: "Hello! Welcome to Mevro AI. I'm the AI voice assistant here to help you discover how intelligent automation can make your business more efficient. Before I recommend anything, may I ask what type of business you operate?",
      timestamp: formatTime(),
    },
  ]);

  // Brief submission state (embedded cleanly in Brief tab)
  const [submittingLead, setSubmittingLead] = useState(false);
  const [leadError, setLeadError] = useState<string | null>(null);
  const [leadNotificationInfo, setLeadNotificationInfo] = useState<{
    status: LeadEmailStatus;
    error?: string;
  } | null>(null);
  const lastSubmittedLeadRef = useRef<{ signature: string; leadId: string; emailSent: boolean; emailNotificationStatus: LeadEmailStatus } | null>(null);

  // Text fallback state
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatHistory, setChatHistory] = useState<unknown[]>([]);

  // Live visual state driven by AnalyserNode FFT frequency bins
  const [spectrumBars, setSpectrumBars] = useState<number[]>(() => Array(18).fill(12));
  const [historyPoints, setHistoryPoints] = useState<number[]>(() => Array(28).fill(0.16));
  const [waveStyle, setWaveStyle] = useState<'harmonic' | 'ribbon'>('harmonic');
  const [hoveredService, setHoveredService] = useState<ServiceId | null>(null);
  const [hoveredPin, setHoveredPin] = useState<number | null>(null);

  // Refs for WebSocket & AudioContexts (avoids stale closures in onaudioprocess)
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const isMutedRef = useRef<boolean>(false);
  const briefRef = useRef<ProjectBriefDraft>(brief);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
  const transcriptRef = useRef<TranscriptEntry[]>(transcript);
  const lastAutoStartRef = useRef<number>(0);

  // Live animation refs for smooth 60fps canvas waveform rendering without React re-render lag
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveStyleRef = useRef<'harmonic' | 'ribbon'>('harmonic');
  const freqBinsRef = useRef<Uint8Array>(new Uint8Array(32));
  const inputLevelRef = useRef<number>(0);
  const outputLevelRef = useRef<number>(0);
  const isAgentSpeakingRef = useRef<boolean>(false);
  const isActiveVoiceRef = useRef<boolean>(false);
  const isProcessingRef = useRef<boolean>(false);

  useEffect(() => {
    waveStyleRef.current = waveStyle;
  }, [waveStyle]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    briefRef.current = brief;
  }, [brief]);

  useEffect(() => {
    inputLevelRef.current = inputLevel;
  }, [inputLevel]);

  useEffect(() => {
    outputLevelRef.current = outputLevel;
  }, [outputLevel]);

  useEffect(() => {
    isAgentSpeakingRef.current = isAgentSpeaking;
  }, [isAgentSpeaking]);

  useEffect(() => {
    isActiveVoiceRef.current = connState === 'active';
    isProcessingRef.current =
      connState === 'connecting' ||
      chatLoading ||
      (connState === 'active' && isAwaitingResponse && !isAgentSpeaking);
  }, [connState, chatLoading, isAwaitingResponse, isAgentSpeaking]);

  useEffect(() => {
    transcriptRef.current = transcript;
    if (transcriptScrollRef.current) {
      transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight;
    }
    if (onTranscriptChange) {
      const summary = transcript
        .filter((t) => t.role !== 'system')
        .map((t) => `${t.role === 'user' ? 'Visitor' : 'Mevro AI'}: ${t.text}`)
        .join('\n')
        .slice(0, 2900);
      onTranscriptChange(summary);
    }
  }, [transcript, onTranscriptChange]);

  // Real-time frequency metering from Gemini 24kHz output AnalyserNode and user mic AnalyserNode
  useEffect(() => {
    let rafId = 0;
    let tick = 0;
    const outData = new Uint8Array(32);
    const inData = new Uint8Array(32);

    const sample = () => {
      let currentOutput = 0;
      const outAnalyser = outputAnalyserRef.current;
      const inAnalyser = inputAnalyserRef.current;

      if (isAgentSpeakingRef.current && outAnalyser) {
        outAnalyser.getByteFrequencyData(outData);
        let sum = 0;
        const len = Math.min(24, outData.length);
        for (let i = 0; i < len; i += 1) {
          sum += outData[i];
          freqBinsRef.current[i] = outData[i];
        }
        currentOutput = len > 0 ? Math.min(1, sum / (len * 170)) : 0;
        setOutputLevel(currentOutput);
      } else if (isActiveVoiceRef.current && !isMutedRef.current && inAnalyser) {
        inAnalyser.getByteFrequencyData(inData);
        const len = Math.min(24, inData.length);
        for (let i = 0; i < len; i += 1) {
          freqBinsRef.current[i] = inData[i];
        }
        setOutputLevel(0);
      } else {
        for (let i = 0; i < 24; i += 1) {
          freqBinsRef.current[i] = Math.max(0, freqBinsRef.current[i] * 0.85);
        }
        setOutputLevel(0);
      }

      tick += 1;
      if (tick % 3 === 0) {
        const energy = isAgentSpeakingRef.current
          ? Math.max(0.22, currentOutput)
          : inputLevelRef.current;

        const nextBars = Array.from({ length: 18 }, (_, i) => {
          const binVal = freqBinsRef.current[i % 24] / 255;
          const centerEnv = 1 - Math.abs(i - 8.5) / 11;
          if (!isActiveVoiceRef.current && !isProcessingRef.current) {
            const idleWave = 14 + Math.sin(tick * 0.04 + i * 0.55) * 6 + centerEnv * 10;
            return Math.round(Math.max(8, Math.min(42, idleWave)));
          }
          if (isProcessingRef.current && !isAgentSpeakingRef.current) {
            const scanWave = 22 + Math.sin(tick * 0.14 + i * 0.65) * 18 * centerEnv;
            return Math.round(Math.max(12, Math.min(72, scanWave)));
          }
          const combined = Math.max(binVal, energy * (0.45 + 0.55 * Math.abs(Math.sin(i * 0.8 + tick * 0.15))));
          return Math.round(Math.max(10, Math.min(98, 12 + combined * 86 * (0.65 + centerEnv * 0.35))));
        });
        setSpectrumBars(nextBars);

        if (tick % 6 === 0) {
          const samplePoint = isAgentSpeakingRef.current
            ? Math.max(0.28, currentOutput)
            : isActiveVoiceRef.current
              ? Math.max(0.18, inputLevelRef.current)
              : isProcessingRef.current
                ? 0.42
                : 0.14 + Math.sin(tick * 0.03) * 0.04;
          setHistoryPoints((prev) => [...prev.slice(1), Math.min(1, samplePoint)]);
        }
      }

      rafId = window.requestAnimationFrame(sample);
    };

    rafId = window.requestAnimationFrame(sample);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // High-FPS Interactive Glowing Waveform Canvas matching the shared dashboard
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;

    const particles = Array.from({ length: 34 }, (_, i) => ({
      x: (i / 34) * 1.0,
      yOffset: Math.sin(i * 1.85) * 0.36,
      speed: 0.002 + (i % 6) * 0.00065,
      radius: 1.1 + (i % 3) * 0.75,
    }));

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) {
        rafId = window.requestAnimationFrame(draw);
        return;
      }
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const midY = h * 0.5;
      const speaking = isAgentSpeakingRef.current;
      const active = isActiveVoiceRef.current;
      const processing = isProcessingRef.current;
      const styleMode = waveStyleRef.current;
      const energy = speaking
        ? Math.max(0.36, outputLevelRef.current)
        : active
          ? Math.max(0.18, inputLevelRef.current)
          : processing
            ? 0.32
            : 0.14;

      // Ambient dark emerald center aura behind waveform
      const glow = ctx.createRadialGradient(w * 0.48, midY, 8, w * 0.5, midY, w * 0.56);
      glow.addColorStop(0, `rgba(53, 230, 154, ${0.18 + energy * 0.24})`);
      glow.addColorStop(0.55, 'rgba(14, 63, 44, 0.1)');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // Subtle architectural gridlines (horizontal dB bands + vertical frequency markers)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.lineWidth = 1;
      for (const ratio of [0.22, 0.78]) {
        ctx.beginPath();
        ctx.moveTo(12, h * ratio);
        ctx.lineTo(w - 12, h * ratio);
        ctx.stroke();
      }
      for (let g = 1; g < 6; g += 1) {
        const gx = (w / 6) * g;
        ctx.beginPath();
        ctx.moveTo(gx, 10);
        ctx.lineTo(gx, h - 10);
        ctx.stroke();
      }

      // Center reference horizon
      ctx.strokeStyle = 'rgba(53, 230, 154, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(12, midY);
      ctx.lineTo(w - 12, midY);
      ctx.stroke();

      if (styleMode === 'harmonic') {
        // Dense vertical emerald frequency stems with glowing peak caps
        const stemCount = 80;
        const stepX = (w - 28) / (stemCount - 1);
        for (let i = 0; i < stemCount; i += 1) {
          const x = 14 + i * stepX;
          const normX = i / (stemCount - 1);
          const envelope = Math.pow(Math.sin(normX * Math.PI), 0.76);
          const binIndex = Math.min(23, Math.floor(normX * 24));
          const binAmp = freqBinsRef.current[binIndex] / 255;

          const harmonic =
            Math.sin(normX * 14 + phase * (speaking ? 2.6 : 1.4)) * 0.5 +
            Math.cos(normX * 27 - phase * 1.9) * 0.35 +
            Math.sin(normX * 43 + phase * 3.1) * 0.15;

          const baseAmp =
            speaking || active
              ? Math.max(binAmp * 0.94, energy * (0.48 + 0.52 * Math.abs(harmonic)))
              : processing
                ? 0.24 + 0.16 * Math.abs(harmonic)
                : 0.13 + 0.08 * Math.abs(harmonic);

          const stemHalfHeight = Math.max(4, baseAmp * (h * 0.43) * envelope);

          const stemGrad = ctx.createLinearGradient(x, midY - stemHalfHeight, x, midY + stemHalfHeight);
          stemGrad.addColorStop(0, 'rgba(134, 255, 200, 0.14)');
          stemGrad.addColorStop(0.5, `rgba(53, 230, 154, ${0.46 + energy * 0.5})`);
          stemGrad.addColorStop(1, 'rgba(134, 255, 200, 0.14)');

          ctx.strokeStyle = stemGrad;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, midY - stemHalfHeight);
          ctx.lineTo(x, midY + stemHalfHeight);
          ctx.stroke();

          if (stemHalfHeight > 14 && i % 2 === 0) {
            ctx.fillStyle = `rgba(167, 255, 214, ${0.35 + energy * 0.55})`;
            ctx.fillRect(x - 1, midY - stemHalfHeight - 1.5, 2, 2);
            ctx.fillRect(x - 1, midY + stemHalfHeight - 0.5, 2, 2);
          }
        }
      } else {
        // Layered translucent harmonic ribbon fills
        for (let layer = 0; layer < 3; layer += 1) {
          const mult = 1 - layer * 0.22;
          const speedOffset = layer * 1.3;
          ctx.beginPath();
          ctx.moveTo(12, midY);
          for (let x = 12; x <= w - 12; x += 4) {
            const normX = (x - 12) / (w - 24);
            const env = Math.pow(Math.sin(normX * Math.PI), 0.72);
            const binIdx = Math.min(23, Math.floor(normX * 24));
            const binAmp = freqBinsRef.current[binIdx] / 255;
            const wave =
              Math.sin(normX * (10 + layer * 4) + phase * (speaking ? 2.5 : 1.3) + speedOffset) * 0.65 +
              Math.cos(normX * 19 - phase * 1.7 + speedOffset) * 0.35;
            const amp = (0.14 + Math.max(energy, binAmp * 0.9) * 0.85) * (h * 0.4) * env * mult;
            ctx.lineTo(x, midY - Math.abs(wave) * amp);
          }
          for (let x = w - 12; x >= 12; x -= 4) {
            const normX = (x - 12) / (w - 24);
            const env = Math.pow(Math.sin(normX * Math.PI), 0.72);
            const binIdx = Math.min(23, Math.floor(normX * 24));
            const binAmp = freqBinsRef.current[binIdx] / 255;
            const wave =
              Math.sin(normX * (10 + layer * 4) + phase * (speaking ? 2.5 : 1.3) + speedOffset) * 0.65 +
              Math.cos(normX * 19 - phase * 1.7 + speedOffset) * 0.35;
            const amp = (0.14 + Math.max(energy, binAmp * 0.9) * 0.85) * (h * 0.4) * env * mult;
            ctx.lineTo(x, midY + Math.abs(wave) * amp);
          }
          ctx.closePath();
          ctx.fillStyle = `rgba(53, 230, 154, ${0.14 - layer * 0.03 + energy * 0.08})`;
          ctx.fill();
        }
      }

      // Smooth outer mirrored harmonic contour traces
      ctx.save();
      ctx.shadowColor = 'rgba(53, 230, 154, 0.75)';
      ctx.shadowBlur = speaking ? 12 : 6;
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        for (let x = 12; x <= w - 12; x += 4) {
          const normX = (x - 12) / (w - 24);
          const env = Math.pow(Math.sin(normX * Math.PI), 0.75);
          const binIdx = Math.min(23, Math.floor(normX * 24));
          const binAmp = freqBinsRef.current[binIdx] / 255;
          const wave =
            Math.sin(normX * 12 + phase * (speaking ? 2.8 : 1.5)) * 0.6 +
            Math.sin(normX * 23 - phase * 2.1) * 0.4;
          const amp = (0.14 + Math.max(energy, binAmp * 0.85) * 0.85) * (h * 0.37) * env;
          const y = midY + dir * Math.abs(wave) * amp;
          if (x === 12) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = speaking ? 'rgba(167, 255, 214, 0.92)' : 'rgba(53, 230, 154, 0.66)';
        ctx.lineWidth = speaking ? 2.1 : 1.5;
        ctx.stroke();
      }
      ctx.restore();

      // Floating glowing data photons streaming right toward Intelligent Call Routing
      particles.forEach((p) => {
        p.x = (p.x + p.speed * (speaking ? 2.8 : active ? 1.8 : 1)) % 1;
        const px = 16 + p.x * (w - 24);
        const spread = Math.sin(p.x * Math.PI) * (h * 0.36);
        const py = midY + p.yOffset * spread + Math.sin(phase + p.x * 8) * 6;
        const alpha = Math.sin(p.x * Math.PI) * (0.5 + energy * 0.5);
        ctx.beginPath();
        ctx.arc(px, py, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(134, 255, 200, ${alpha})`;
        ctx.fill();
      });

      ctx.restore();
      phase += speaking ? 0.075 : active ? 0.05 : 0.024;
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const appendTranscript = useCallback((role: 'user' | 'agent' | 'system', text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      if (
        last &&
        last.role === role &&
        role !== 'system' &&
        Date.now() - Number(last.id.split('-')[1] || 0) < 4000
      ) {
        const updated = [...prev];
        const needsSpace =
          last.text.length > 0 &&
          !last.text.endsWith(' ') &&
          !trimmed.startsWith(' ') &&
          !/^[.,!?;:]/.test(trimmed);
        updated[updated.length - 1] = {
          ...last,
          text: `${last.text}${needsSpace ? ' ' : ''}${trimmed}`,
        };
        return updated;
      }
      return [
        ...prev,
        {
          id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role,
          text: trimmed,
          timestamp: formatTime(),
        },
      ];
    });
  }, []);

  const applyUiEffect = useCallback(
    (name: string, args: Record<string, unknown>) => {
      if (name === 'update_project_brief') {
        const patch: Partial<ProjectBriefDraft> = {};
        if (typeof args.fullName === 'string' && args.fullName) patch.fullName = args.fullName;
        if (typeof args.businessName === 'string' && args.businessName) patch.businessName = args.businessName;
        if (typeof args.businessEmail === 'string' && args.businessEmail) patch.businessEmail = args.businessEmail;
        if (typeof args.contactNumber === 'string' && args.contactNumber) patch.contactNumber = args.contactNumber;
        if (typeof args.country === 'string' && args.country) patch.country = args.country;
        if (typeof args.websiteUrl === 'string' && args.websiteUrl) patch.websiteUrl = args.websiteUrl;
        if (typeof args.businessType === 'string' && args.businessType) patch.businessType = args.businessType;
        if (typeof args.operationalProblem === 'string' && args.operationalProblem) {
          patch.operationalProblem = args.operationalProblem;
        }
        if (typeof args.desiredFeatures === 'string' && args.desiredFeatures) {
          patch.desiredFeatures = args.desiredFeatures;
        }
        if (typeof args.expectedOutcome === 'string' && args.expectedOutcome) {
          patch.expectedOutcome = args.expectedOutcome;
        }
        if (typeof args.preferredTimeline === 'string' && args.preferredTimeline) {
          patch.preferredTimeline = args.preferredTimeline;
        }
        if (typeof args.budgetExpectations === 'string' && args.budgetExpectations) {
          patch.budgetExpectations = args.budgetExpectations;
        }
        if (typeof args.customerQuestions === 'string' && args.customerQuestions) {
          patch.customerQuestions = args.customerQuestions;
        }
        if (typeof args.existingSoftware === 'string' && args.existingSoftware) {
          patch.existingSoftware = args.existingSoftware;
        }
        if (typeof args.budgetConfirmed === 'boolean') patch.budgetConfirmed = args.budgetConfirmed;
        if (typeof args.contactPermission === 'boolean') patch.contactPermission = args.contactPermission;
        if (
          args.leadQualification === 'hot' ||
          args.leadQualification === 'warm' ||
          args.leadQualification === 'cold' ||
          args.leadQualification === 'not_qualified'
        ) {
          patch.leadQualification = args.leadQualification;
        }
        if (typeof args.additionalFeedback === 'string' && args.additionalFeedback) {
          patch.additionalFeedback = args.additionalFeedback;
        }
        onUpdateBrief(patch);
        setStatusNote('Project brief updated from conversation');
      } else if (name === 'recommend_services') {
        const ids = Array.isArray(args.serviceIds)
          ? (args.serviceIds.filter((s) => typeof s === 'string') as ServiceId[])
          : [];
        if (ids.length > 0) {
          onSelectServices(ids);
          const names = ids
            .map((id) => MEVRO_SERVICES.find((s) => s.id === id)?.name ?? id)
            .join(', ');
          setStatusNote(`Routed to: ${names} ($${ids.length * 200})`);
        }
      } else if (name === 'estimate_time_savings') {
        const patch: Partial<ProjectBriefDraft> = {};
        if (typeof args.weeklyManualHours === 'number') patch.weeklyManualHours = args.weeklyManualHours;
        if (typeof args.estimatedAutomatablePct === 'number') {
          patch.estimatedAutomatablePct = args.estimatedAutomatablePct;
        }
        if (typeof args.dailyInquiries === 'number' && args.dailyInquiries > 0) {
          patch.dailyInquiries = args.dailyInquiries;
        }
        onUpdateBrief(patch);
        setStatusNote(`Estimator updated: ~${args.potentialHoursSaved ?? 0} hrs/wk estimated savings`);
      } else if (name === 'request_human_handover') {
        onUpdateBrief({ handoverRequested: true });
        setStatusNote('Engineering consultation handover requested');
      }
    },
    [onSelectServices, onUpdateBrief],
  );

  const executeFirestorePersist = useCallback(
    async (
      name: string,
      args: Record<string, unknown>,
      sourceMode: 'voice' | 'chat',
    ): Promise<Record<string, unknown>> => {
      try {
        if (name === 'submit_lead_brief') {
          const current = briefRef.current;
          const qual =
            args.leadQualification === 'hot' ||
            args.leadQualification === 'warm' ||
            args.leadQualification === 'cold' ||
            args.leadQualification === 'not_qualified'
              ? args.leadQualification
              : current.leadQualification;

          const merged: ProjectBriefDraft = {
            ...current,
            fullName: typeof args.fullName === 'string' && args.fullName ? args.fullName : current.fullName,
            businessName:
              typeof args.businessName === 'string' && args.businessName ? args.businessName : current.businessName,
            businessEmail:
              typeof args.businessEmail === 'string' && args.businessEmail ? args.businessEmail : current.businessEmail,
            contactNumber:
              typeof args.contactNumber === 'string' && args.contactNumber ? args.contactNumber : current.contactNumber,
            country:
              typeof args.country === 'string' && args.country ? args.country : current.country,
            websiteUrl:
              typeof args.websiteUrl === 'string' && args.websiteUrl ? args.websiteUrl : current.websiteUrl,
            businessType:
              typeof args.businessType === 'string' && args.businessType ? args.businessType : current.businessType,
            selectedServices:
              Array.isArray(args.selectedServices) && args.selectedServices.length > 0
                ? (args.selectedServices as ServiceId[])
                : current.selectedServices,
            operationalProblem:
              typeof args.operationalProblem === 'string' && args.operationalProblem
                ? args.operationalProblem
                : current.operationalProblem,
            desiredFeatures:
              typeof args.desiredFeatures === 'string' && args.desiredFeatures
                ? args.desiredFeatures
                : current.desiredFeatures,
            expectedOutcome:
              typeof args.expectedOutcome === 'string' && args.expectedOutcome
                ? args.expectedOutcome
                : current.expectedOutcome,
            preferredTimeline:
              typeof args.preferredTimeline === 'string' && args.preferredTimeline
                ? args.preferredTimeline
                : current.preferredTimeline,
            budgetExpectations:
              typeof args.budgetExpectations === 'string' && args.budgetExpectations
                ? args.budgetExpectations
                : current.budgetExpectations,
            customerQuestions:
              typeof args.customerQuestions === 'string' && args.customerQuestions
                ? args.customerQuestions
                : current.customerQuestions,
            existingSoftware:
              typeof args.existingSoftware === 'string' && args.existingSoftware
                ? args.existingSoftware
                : current.existingSoftware,
            weeklyManualHours:
              typeof args.weeklyManualHours === 'number' ? args.weeklyManualHours : current.weeklyManualHours,
            estimatedAutomatablePct:
              typeof args.estimatedAutomatablePct === 'number'
                ? args.estimatedAutomatablePct
                : current.estimatedAutomatablePct,
            budgetConfirmed:
              typeof args.budgetConfirmed === 'boolean' ? args.budgetConfirmed : current.budgetConfirmed,
            handoverRequested:
              typeof args.handoverRequested === 'boolean' ? args.handoverRequested : current.handoverRequested,
            contactPermission:
              typeof args.contactPermission === 'boolean' ? args.contactPermission : current.contactPermission,
            leadQualification: qual,
            additionalFeedback:
              typeof args.additionalFeedback === 'string' && args.additionalFeedback
                ? args.additionalFeedback
                : current.additionalFeedback,
          };
          onUpdateBrief(merged);

          if (merged.contactPermission !== true) {
            return {
              saved: false,
              emailSent: false,
              error:
                'Explicit visitor permission is required before saving and forwarding their contact details. Ask for their permission first.',
            };
          }

          const signature = `${merged.businessEmail.trim().toLowerCase()}::${merged.operationalProblem.trim().toLowerCase().slice(0, 120)}`;
          if (lastSubmittedLeadRef.current?.signature === signature) {
            return {
              saved: true,
              deduplicated: true,
              leadId: lastSubmittedLeadRef.current.leadId,
              emailSent: lastSubmittedLeadRef.current.emailSent,
              emailNotificationStatus: lastSubmittedLeadRef.current.emailNotificationStatus,
            };
          }

          const summary =
            typeof args.conversationSummary === 'string' && args.conversationSummary
              ? args.conversationSummary
              : transcriptRef.current
                  .filter((t) => t.role !== 'system')
                  .map((t) => `${t.role === 'user' ? 'Visitor' : 'Mevro AI'}: ${t.text}`)
                  .join('\n')
                  .slice(0, 2900);

          const res = await submitLeadWithNotification(merged, {
            sourceMode,
            conversationSummary: summary,
          });
          lastSubmittedLeadRef.current = {
            signature,
            leadId: res.leadId,
            emailSent: res.emailSent,
            emailNotificationStatus: res.emailNotificationStatus,
          };
          onLeadPersisted(res.leadId);
          setLeadNotificationInfo({
            status: res.emailNotificationStatus,
            error: res.emailNotificationError || undefined,
          });

          if (res.emailSent) {
            setStatusNote(`Email sent — Project brief submitted (${res.leadId})`);
            appendTranscript(
              'system',
              `Email sent — Project brief submitted (ID: ${res.leadId}).`,
            );
          } else {
            setStatusNote(
              `Lead saved (${res.leadId}) — email notification ${res.emailNotificationStatus === 'pending_config' ? 'pending server email setup' : 'could not be delivered'}`,
            );
            appendTranscript(
              'system',
              `Project brief saved in database (ID: ${res.leadId}). Automatic email notification ${res.emailNotificationStatus === 'pending_config' ? 'is awaiting server email key configuration' : 'failed to deliver'}.`,
            );
          }

          return {
            saved: true,
            leadId: res.leadId,
            quotedTotalUsd: res.quotedTotalUsd,
            estimatedHoursSaved: res.estimatedHoursSaved,
            emailSent: res.emailSent,
            emailNotificationStatus: res.emailNotificationStatus,
          };
        }

        if (name === 'record_customer_feedback') {
          const reqFeature =
            typeof args.requestedFeature === 'string' ? args.requestedFeature : 'Custom workflow inquiry';
          const bizType =
            typeof args.businessType === 'string' ? args.businessType : briefRef.current.businessType;
          const res = await saveFeedbackToFirestore({
            businessType: bizType,
            preferredPlatform: typeof args.preferredPlatform === 'string' ? args.preferredPlatform : '',
            requestedFeature: reqFeature,
            missingCapability: typeof args.missingCapability === 'string' ? args.missingCapability : '',
            notes: typeof args.notes === 'string' ? args.notes : '',
            sourceMode,
          });
          onFeedbackPersisted(res.feedbackId, {
            businessType: bizType || 'Visitor',
            requestedFeature: reqFeature,
          });
          setStatusNote(`Customer feedback saved to Firestore (${res.feedbackId})`);
          appendTranscript('system', `Customer feedback saved (ID: ${res.feedbackId}).`);
          return {
            saved: true,
            feedbackId: res.feedbackId,
          };
        }

        return { saved: false, error: 'Unsupported persistence tool' };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Firestore write failed.';
        return { saved: false, emailSent: false, error: message };
      }
    },
    [appendTranscript, onFeedbackPersisted, onLeadPersisted, onUpdateBrief],
  );

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore already stopped sources
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
    setIsAgentSpeaking(false);
    setOutputLevel(0);
  }, []);

  const playPcm24kChunk = useCallback((base64Audio: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const floatData = base64ToFloat32(base64Audio);
    if (floatData.length === 0) return;

    const buffer = ctx.createBuffer(1, floatData.length, 24000);
    buffer.getChannelData(0).set(floatData);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (outputAnalyserRef.current) {
      source.connect(outputAnalyserRef.current);
    } else {
      source.connect(ctx.destination);
    }

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    setIsAgentSpeaking(true);
    setIsAwaitingResponse(false);

    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
      if (activeSourcesRef.current.length === 0) {
        setIsAgentSpeaking(false);
      }
    };
  }, []);

  const stopVoiceSession = useCallback(
    (markEnded = false) => {
      stopPlaybackQueue();

      if (processorRef.current) {
        processorRef.current.disconnect();
        processorRef.current.onaudioprocess = null;
        processorRef.current = null;
      }
      inputAnalyserRef.current = null;
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      if (inputCtxRef.current) {
        void inputCtxRef.current.close();
        inputCtxRef.current = null;
      }
      outputAnalyserRef.current = null;
      if (outputCtxRef.current) {
        void outputCtxRef.current.close();
        outputCtxRef.current = null;
      }
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore close errors
        }
        wsRef.current = null;
      }
      setInputLevel(0);
      setIsAgentSpeaking(false);
      setIsAwaitingResponse(false);
      setConnState('idle');
      if (markEnded) {
        setHasEnded(true);
      }
    },
    [stopPlaybackQueue],
  );

  useEffect(() => {
    return () => {
      stopVoiceSession(false);
    };
  }, [stopVoiceSession]);

  const startVoiceSession = useCallback(
    async (initialText?: string) => {
      if (connState === 'connecting' || connState === 'active') return;
      setMode('voice');
      setErrorMsg(null);
      setHasEnded(false);
      setConnState('connecting');

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error(
            'Microphone access is not available in this browser context. Please use Text Chat mode below.',
          );
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = stream;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const inputCtx = new AudioCtx();
        const outputCtx = new AudioCtx({ sampleRate: 24000 });
        await inputCtx.resume();
        await outputCtx.resume();

        const analyser = outputCtx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.72;
        analyser.connect(outputCtx.destination);
        outputAnalyserRef.current = analyser;

        const inAnalyser = inputCtx.createAnalyser();
        inAnalyser.fftSize = 64;
        inAnalyser.smoothingTimeConstant = 0.72;
        inputAnalyserRef.current = inAnalyser;

        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'init',
              briefContext: briefRef.current,
            }),
          );
        };

        ws.onmessage = async (event) => {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            reason?: string;
            name?: string;
            args?: Record<string, unknown>;
            callId?: string;
          };

          if (msg.type === 'ready') {
            setConnState('active');
            setIsAwaitingResponse(true);
            const source = inputCtx.createMediaStreamSource(stream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            const silentSink = inputCtx.createGain();
            silentSink.gain.value = 0;
            processorRef.current = processor;

            processor.onaudioprocess = (e) => {
              const floatData = e.inputBuffer.getChannelData(0);
              let sum = 0;
              for (let i = 0; i < floatData.length; i += 1) {
                sum += floatData[i] * floatData[i];
              }
              const rms = Math.sqrt(sum / floatData.length);
              setInputLevel(isMutedRef.current ? 0 : Math.min(1, rms * 6));

              if (!isMutedRef.current && ws.readyState === WebSocket.OPEN) {
                const pcm16k = downsampleTo16k(floatData, inputCtx.sampleRate);
                ws.send(
                  JSON.stringify({
                    type: 'audio',
                    audio: floatTo16BitBase64(pcm16k),
                  }),
                );
              }
            };

            source.connect(inAnalyser);
            source.connect(processor);
            processor.connect(silentSink);
            silentSink.connect(inputCtx.destination);

            if (initialText) {
              appendTranscript('user', initialText);
              ws.send(JSON.stringify({ type: 'text', text: initialText }));
            } else {
              ws.send(
                JSON.stringify({
                  type: 'text',
                  text: 'Please greet the visitor briefly as Mevro AI and ask what type of business they operate.',
                }),
              );
            }
          } else if (msg.type === 'audio' && msg.data) {
            playPcm24kChunk(msg.data);
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
          } else if (msg.type === 'turn_complete') {
            setIsAwaitingResponse(false);
          } else if (msg.type === 'input_transcript' && msg.text) {
            setIsAwaitingResponse(true);
            appendTranscript('user', msg.text);
          } else if (msg.type === 'output_transcript' && msg.text) {
            setIsAwaitingResponse(false);
            appendTranscript('agent', msg.text);
          } else if (msg.type === 'tool_effect' && msg.name && msg.args) {
            applyUiEffect(msg.name, msg.args);
          } else if (msg.type === 'persist_request' && msg.callId && msg.name && msg.args) {
            const result = await executeFirestorePersist(msg.name, msg.args, 'voice');
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'persist_result',
                  callId: msg.callId,
                  name: msg.name,
                  result,
                }),
              );
            }
          } else if (msg.type === 'error') {
            setErrorMsg(msg.message ?? 'Voice connection interrupted.');
            stopVoiceSession(false);
            setConnState('error');
          } else if (msg.type === 'closed') {
            if (msg.reason) {
              setErrorMsg(`Voice session closed: ${msg.reason}`);
            }
            stopVoiceSession(true);
          }
        };

        ws.onerror = () => {
          setErrorMsg(
            'Unable to maintain live voice WebSocket connection. You can continue via Text Chat below.',
          );
          stopVoiceSession(false);
          setConnState('error');
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            stopVoiceSession(true);
          }
        };
      } catch (err) {
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Microphone permission was declined. Switch to Text Chat mode or allow microphone access to speak.'
            : err instanceof Error
              ? err.message
              : 'Could not initialize microphone.';
        setErrorMsg(msg);
        stopVoiceSession(false);
        setConnState('error');
      }
    },
    [
      appendTranscript,
      applyUiEffect,
      connState,
      executeFirestorePersist,
      playPcm24kChunk,
      stopPlaybackQueue,
      stopVoiceSession,
    ],
  );

  const sendTextMessage = useCallback(
    async (textToSend: string) => {
      const clean = textToSend.trim();
      if (!clean || chatLoading) return;
      setHasEnded(false);

      if (mode === 'voice' && connState === 'active' && wsRef.current?.readyState === WebSocket.OPEN) {
        appendTranscript('user', clean);
        setChatInput('');
        setIsAwaitingResponse(true);
        wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
        return;
      }

      setMode('chat');
      setErrorMsg(null);
      setChatInput('');
      appendTranscript('user', clean);
      setChatLoading(true);

      try {
        let payload: Record<string, unknown> = {
          history: chatHistory,
          message: clean,
          briefContext: briefRef.current,
        };

        for (let step = 0; step < 3; step += 1) {
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = (await res.json()) as {
            reply?: string;
            history?: unknown[];
            uiEffects?: Array<{ name: string; args: Record<string, unknown> }>;
            pendingPersist?: {
              callId: string;
              name: string;
              args: Record<string, unknown>;
              contents: unknown[];
            };
            error?: string;
          };

          if (!res.ok) {
            throw new Error(data.error || 'Chat request failed.');
          }

          if (Array.isArray(data.uiEffects)) {
            for (const eff of data.uiEffects) {
              applyUiEffect(eff.name, eff.args);
            }
          }

          if (data.pendingPersist) {
            const persistOutcome = await executeFirestorePersist(
              data.pendingPersist.name,
              data.pendingPersist.args,
              'chat',
            );
            payload = {
              briefContext: briefRef.current,
              pendingToolContinuation: {
                contents: data.pendingPersist.contents,
                callId: data.pendingPersist.callId,
                name: data.pendingPersist.name,
                result: persistOutcome,
              },
            };
            continue;
          }

          if (Array.isArray(data.history)) {
            setChatHistory(data.history);
          }
          if (data.reply) {
            appendTranscript('agent', data.reply);
          }
          break;
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Mevro AI chat service.');
      } finally {
        setChatLoading(false);
      }
    },
    [appendTranscript, applyUiEffect, chatHistory, chatLoading, connState, executeFirestorePersist, mode],
  );

  useEffect(() => {
    if (!externalPrompt) return;
    if (mode === 'voice' && connState === 'active' && wsRef.current?.readyState === WebSocket.OPEN) {
      appendTranscript('user', externalPrompt.text);
      setIsAwaitingResponse(true);
      wsRef.current.send(JSON.stringify({ type: 'text', text: externalPrompt.text }));
    } else {
      void sendTextMessage(externalPrompt.text);
    }
  }, [externalPrompt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!autoStartTrigger || autoStartTrigger === lastAutoStartRef.current) return;
    lastAutoStartRef.current = autoStartTrigger;
    if (connState === 'idle' || connState === 'error') {
      void startVoiceSession();
    }
  }, [autoStartTrigger, connState, startVoiceSession]);

  const handleServiceNodeClick = (id: ServiceId) => {
    if (onToggleService) {
      onToggleService(id);
      return;
    }
    const exists = brief.selectedServices.includes(id);
    const next = exists
      ? brief.selectedServices.filter((s) => s !== id)
      : [...brief.selectedServices, id];
    if (next.length > 0) {
      onSelectServices(next);
    }
  };

  const handleSubmitBrief = async (e: React.FormEvent) => {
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

    const signature = `${brief.businessEmail.trim().toLowerCase()}::${brief.operationalProblem.trim().toLowerCase().slice(0, 120)}`;
    if (lastSubmittedLeadRef.current?.signature === signature) {
      setLeadError('This project brief has already been submitted.');
      return;
    }

    setSubmittingLead(true);
    try {
      const res = await submitLeadWithNotification(brief, {
        sourceMode: 'form',
        conversationSummary,
      });
      lastSubmittedLeadRef.current = {
        signature,
        leadId: res.leadId,
        emailSent: res.emailSent,
        emailNotificationStatus: res.emailNotificationStatus,
      };
      onLeadPersisted(res.leadId);
      setLeadNotificationInfo({
        status: res.emailNotificationStatus,
        error: res.emailNotificationError || undefined,
      });
      setStatusNote(
        res.emailSent
          ? `Email sent — Project brief submitted (${res.leadId})`
          : `Project brief saved to Firestore (${res.leadId})`,
      );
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
        quotedTotalUsd: calculateQuoteUsd(brief.selectedServices),
        pricingRule: `$${SERVICE_PRICE_USD} USD per service`,
        operationalProblem: brief.operationalProblem,
        desiredFeatures: brief.desiredFeatures,
        existingSoftware: brief.existingSoftware,
      },
      timeSavingsEstimate: {
        weeklyManualHours: brief.weeklyManualHours,
        estimatedAutomatablePct: brief.estimatedAutomatablePct,
        potentialWeeklyHoursSaved: calculateHoursSaved(
          brief.weeklyManualHours,
          brief.estimatedAutomatablePct,
        ),
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mevro-ai-project-brief-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Truthful Live Conversation Status derived strictly from real state
  let displayStatus: AgentDisplayStatus = 'Ready to assist';
  if (connState === 'connecting') {
    displayStatus = 'Preparing a response';
  } else if (chatLoading) {
    displayStatus = 'Understanding your request';
  } else if (connState === 'active') {
    if (isAgentSpeaking) {
      displayStatus = 'Speaking';
    } else if (isAwaitingResponse) {
      displayStatus = 'Preparing a response';
    } else if (!isMuted) {
      displayStatus = 'Listening to you';
    } else {
      displayStatus = 'Ready to assist';
    }
  } else if (hasEnded) {
    displayStatus = 'Conversation ended';
  }

  const micStatusLabel =
    connState === 'active' ? (isMuted ? 'Muted' : 'Active') : 'Inactive';
  const connectionStatusLabel =
    connState === 'active'
      ? 'Connected'
      : connState === 'connecting'
        ? 'Connecting'
        : 'Standby';

  const activeEnergy = isAgentSpeaking
    ? Math.max(0.28, outputLevel)
    : connState === 'active'
      ? Math.max(0.14, inputLevel)
      : 0.08;
  const modulationPct = Math.round(Math.min(100, Math.max(12, activeEnergy * 100)));
  const isFastRouting =
    isAgentSpeaking ||
    connState === 'connecting' ||
    chatLoading ||
    (connState === 'active' && inputLevel > 0.08);

  const historyPath = useMemo(() => {
    const w = 220;
    const h = 58;
    const step = w / Math.max(1, historyPoints.length - 1);
    const pts = historyPoints.map((val, idx) => {
      const x = idx * step;
      const y = h - 6 - val * (h - 14);
      return [x, y] as const;
    });
    const line = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
      .join(' ');
    const area = `${line} L ${w} ${h} L 0 ${h} Z`;
    const lastPt = pts[pts.length - 1] ?? [w, h - 10];
    return { line, area, lastPt };
  }, [historyPoints]);

  const totalQuote = calculateQuoteUsd(brief.selectedServices);
  const latestAgentLine = [...transcript].reverse().find((t) => t.role !== 'system');
  const messageCount = transcript.filter((t) => t.role !== 'system').length;

  // Precomputed Bezier link paths connecting 5 left source pins (x=28) to 7 right service targets (x=200) in a 220x440 SVG
  const routingLinks = useMemo(() => {
    const links: Array<{
      id: string;
      d: string;
      serviceId: ServiceId;
      active: boolean;
      highlighted: boolean;
      dimmed: boolean;
      pinIndex: number;
      dur: string;
    }> = [];
    MEVRO_SERVICES.forEach((srv, sIdx) => {
      const targetY = 31 + sIdx * 63;
      const isSelected = brief.selectedServices.includes(srv.id);
      const isServiceHovered = hoveredService === srv.id;
      const primaryPin = Math.min(ROUTING_PINS.length - 1, Math.floor((sIdx / 7) * 5));
      const secondaryPin = (primaryPin + 1) % ROUTING_PINS.length;

      [primaryPin, secondaryPin].forEach((pIdx, subIdx) => {
        const sy = ROUTING_PINS[pIdx].y;
        const d = `M 28 ${sy} C 94 ${sy}, 128 ${targetY}, 202 ${targetY}`;
        const isPinHovered = hoveredPin === pIdx;
        const hasAnyHover = hoveredService !== null || hoveredPin !== null;
        const highlighted = isServiceHovered || isPinHovered;

        links.push({
          id: `${srv.id}-${pIdx}-${subIdx}`,
          d,
          serviceId: srv.id,
          active: isSelected || highlighted,
          highlighted,
          dimmed: hasAnyHover && !highlighted,
          pinIndex: pIdx,
          dur: `${(2.2 + ((sIdx + subIdx) % 3) * 0.55).toFixed(2)}s`,
        });
      });
    });
    return links;
  }, [brief.selectedServices, hoveredPin, hoveredService]);

  return (
    <section
      id="dashboard"
      className="relative py-14 md:py-20 bg-[#000000] border-b border-white/[0.08] overflow-hidden"
    >
      {/* Subtle Concentric Atmospheric Backdrop Inspired by Semiconductor Radar Rings */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
        <div className="absolute w-[620px] h-[620px] rounded-full border border-[#35E69A]/[0.06]" />
        <div className="absolute w-[900px] h-[900px] rounded-full border border-[#35E69A]/[0.04]" />
        <div className="absolute w-[1180px] h-[1180px] rounded-full border border-[#35E69A]/[0.025]" />
        <div className="w-[720px] h-[420px] rounded-full bg-[#35E69A]/[0.06] blur-[140px]" />
      </div>

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6">
        {/* Outer Obsidian-Emerald Glass Console Frame */}
        <div className="rounded-2xl border border-[#35E69A]/30 bg-[#030806]/95 backdrop-blur-xl ring-1 ring-inset ring-white/[0.05] shadow-[0_0_100px_rgba(53,230,154,0.1)] overflow-hidden">
          {/* Top Dashboard Header */}
          <div className="px-4 sm:px-6 py-4 border-b border-white/[0.08] bg-gradient-to-r from-[#07110D] via-[#050C09] to-[#07110D] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="relative w-10 h-10 rounded-xl bg-black border border-[#35E69A]/45 p-1.5 flex items-center justify-center shrink-0 shadow-[0_0_24px_rgba(53,230,154,0.18)]">
                <img
                  src="/assets/aistudio/WhatsApp_Image_2026-11-29_at_04.57.32_6ed48ef4.jpeg"
                  alt="Mevro AI logo"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-semibold tracking-tight text-white">
                  Advanced AI Voice Assistant
                </h2>
                <p className="text-[11px] font-mono text-[#8FA19A]">
                  Mevro AI · Neural Call Routing &amp; Live Frequency Console
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono">
              <div
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-colors ${
                  isAgentSpeaking || connState === 'active'
                    ? 'bg-[#0B2218] border-[#35E69A]/45 text-[#86FFC8]'
                    : 'bg-black/75 border-white/[0.08] text-white'
                }`}
              >
                <Radio
                  className={`w-3.5 h-3.5 ${
                    isAgentSpeaking || connState === 'active'
                      ? 'text-[#35E69A]'
                      : connState === 'connecting' || chatLoading
                        ? 'text-amber-400'
                        : 'text-white/40'
                  }`}
                />
                <span>{displayStatus}</span>
              </div>

              <div className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/75 border border-white/[0.08] text-[#9CA8A3]">
                <span>Mic:</span>
                <span className={connState === 'active' && !isMuted ? 'text-[#35E69A]' : 'text-white'}>
                  {micStatusLabel}
                </span>
                <span className="text-white/20">|</span>
                <span>Link:</span>
                <span className={connState === 'active' ? 'text-[#35E69A]' : 'text-white'}>
                  {connectionStatusLabel}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('brief')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B2017] border border-[#35E69A]/35 text-[#35E69A] hover:bg-[#102B20] hover:border-[#35E69A]/60 transition-all whitespace-nowrap shadow-[0_0_16px_rgba(53,230,154,0.1)]"
              >
                <Bell className="w-3.5 h-3.5" />
                <span className="tabular-nums">Brief · ${totalQuote}</span>
              </button>
            </div>
          </div>

          {/* Dashboard Body: Left Navigation Rail + Main Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left Vertical Icon Sidebar */}
            <aside className="lg:col-span-1 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#040B08] px-3 py-3 lg:py-5 flex lg:flex-col items-center justify-between gap-2">
              <div className="flex lg:flex-col items-center gap-2 w-full justify-center">
                <button
                  type="button"
                  onClick={() => setActiveTab('dashboard')}
                  className={`relative flex lg:flex-col items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-[11px] font-medium transition-all w-auto lg:w-full whitespace-nowrap ${
                    activeTab === 'dashboard'
                      ? 'bg-[#0C2218] border-[#35E69A]/50 text-[#35E69A] shadow-[0_0_20px_rgba(53,230,154,0.12)]'
                      : 'border-transparent text-[#9CA8A3] hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <Activity className="w-4 h-4 shrink-0" />
                  <span>Voice UI</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('transcript')}
                  className={`relative flex lg:flex-col items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-[11px] font-medium transition-all w-auto lg:w-full whitespace-nowrap ${
                    activeTab === 'transcript'
                      ? 'bg-[#0C2218] border-[#35E69A]/50 text-[#35E69A] shadow-[0_0_20px_rgba(53,230,154,0.12)]'
                      : 'border-transparent text-[#9CA8A3] hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span>Transcript</span>
                  {messageCount > 0 && (
                    <span className="lg:absolute lg:top-1.5 lg:right-1.5 px-1.5 py-0.5 rounded-full bg-[#35E69A]/15 text-[#35E69A] text-[9px] font-mono tabular-nums leading-none">
                      {messageCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('brief')}
                  className={`relative flex lg:flex-col items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-[11px] font-medium transition-all w-auto lg:w-full whitespace-nowrap ${
                    activeTab === 'brief'
                      ? 'bg-[#0C2218] border-[#35E69A]/50 text-[#35E69A] shadow-[0_0_20px_rgba(53,230,154,0.12)]'
                      : 'border-transparent text-[#9CA8A3] hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>Brief</span>
                  <span className="lg:absolute lg:top-1.5 lg:right-1.5 px-1.5 py-0.5 rounded-full bg-white/[0.08] text-[#D5DEDB] text-[9px] font-mono tabular-nums leading-none">
                    {brief.selectedServices.length}
                  </span>
                </button>
              </div>

              <div className="hidden lg:flex flex-col items-center gap-2 pt-4 border-t border-white/[0.08] w-full">
                <div className="w-full px-1">
                  <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full bg-[#35E69A] transition-all duration-150"
                      style={{ width: `${modulationPct}%` }}
                    />
                  </div>
                </div>
                <div className="text-center text-[10px] font-mono text-[#7C8B85] tabular-nums">
                  <div className="text-[#35E69A]">$200</div>
                  <div>/service</div>
                </div>
              </div>
            </aside>

            {/* Main Right Workspace */}
            <div className="lg:col-span-11 flex flex-col">
              {activeTab === 'dashboard' && (
                <div className="p-4 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-5 bg-[#020604]">
                  {/* LEFT COLUMN: Waveform Visualization + 3 Bottom Frequency Sub-Panels */}
                  <div className="xl:col-span-6 flex flex-col gap-4">
                    {/* Waveform Visualization Box */}
                    <div className="rounded-xl border border-[#35E69A]/25 bg-gradient-to-b from-[#07120E] to-[#040A08] p-4 flex flex-col justify-between shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-medium text-white">
                            Waveform Visualization
                          </span>
                          <span className="text-[11px] font-mono text-[#7C8B85]">
                            {isAgentSpeaking
                              ? 'Agent Voice Frequency'
                              : connState === 'active'
                                ? 'Live Mic Input'
                                : 'Standby'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="inline-flex items-center p-0.5 rounded-md bg-black/80 border border-white/[0.08] text-[10px] font-mono">
                            <button
                              type="button"
                              onClick={() => setWaveStyle('harmonic')}
                              className={`px-2 py-0.5 rounded transition-colors ${
                                waveStyle === 'harmonic'
                                  ? 'bg-[#0E261C] text-[#35E69A]'
                                  : 'text-[#8C9993] hover:text-white'
                              }`}
                            >
                              Harmonic
                            </button>
                            <button
                              type="button"
                              onClick={() => setWaveStyle('ribbon')}
                              className={`px-2 py-0.5 rounded transition-colors ${
                                waveStyle === 'ribbon'
                                  ? 'bg-[#0E261C] text-[#35E69A]'
                                  : 'text-[#8C9993] hover:text-white'
                              }`}
                            >
                              Ribbon
                            </button>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono border whitespace-nowrap ${
                              isAgentSpeaking || connState === 'active'
                                ? 'bg-[#0D261C] border-[#35E69A]/45 text-[#35E69A]'
                                : 'bg-black border-white/[0.1] text-[#9CA8A3]'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isAgentSpeaking || connState === 'active'
                                  ? 'bg-[#35E69A]'
                                  : 'bg-white/30'
                              }`}
                            />
                            {displayStatus}
                          </span>
                        </div>
                      </div>

                      <div
                        onClick={() => {
                          if (connState === 'idle' || connState === 'error') {
                            void startVoiceSession();
                          }
                        }}
                        role={connState === 'idle' || connState === 'error' ? 'button' : undefined}
                        tabIndex={connState === 'idle' || connState === 'error' ? 0 : undefined}
                        onKeyDown={(e) => {
                          if (
                            (connState === 'idle' || connState === 'error') &&
                            (e.key === 'Enter' || e.key === ' ')
                          ) {
                            e.preventDefault();
                            void startVoiceSession();
                          }
                        }}
                        title={
                          connState === 'idle' || connState === 'error'
                            ? 'Click to start live voice conversation'
                            : undefined
                        }
                        className={`relative h-[240px] sm:h-[262px] w-full rounded-lg bg-[#020504] border border-white/[0.06] overflow-hidden ${
                          connState === 'idle' || connState === 'error'
                            ? 'cursor-pointer hover:border-[#35E69A]/35 transition-colors'
                            : ''
                        }`}
                      >
                        <canvas
                          ref={waveCanvasRef}
                          aria-label="Real-time voice frequency waveform"
                          className="w-full h-full block"
                        />

                        {(connState === 'idle' || connState === 'error') && (
                          <div className="pointer-events-none absolute bottom-2.5 inset-x-0 flex justify-center">
                            <span className="px-3 py-1 rounded-md bg-black/75 border border-[#35E69A]/25 text-[11px] font-mono text-[#B7C7C0]">
                              Click waveform or Talk below to activate microphone
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom 3 Moving Frequency & Activity Sub-Charts */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      {/* Chart 1: Live Frequency Spectrum Bars */}
                      <div className="rounded-xl border border-white/[0.08] hover:border-[#35E69A]/30 transition-colors bg-gradient-to-b from-[#07110D] to-[#040907] p-3.5 flex flex-col justify-between h-[136px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#D5DEDB]">
                            Frequency Spectrum
                          </span>
                          <span className="text-[10px] font-mono text-[#7C8B85]">
                            16kHz
                          </span>
                        </div>
                        <div
                          className="flex items-end justify-between gap-1 h-[78px] pt-2 border-b border-white/[0.06]"
                          aria-label="Live voice frequency bars"
                        >
                          {spectrumBars.map((val, idx) => (
                            <div
                              key={idx}
                              className="flex-1 h-full flex flex-col justify-end items-stretch"
                            >
                              <span
                                style={{ height: `${val}%` }}
                                className={`w-full rounded-t-[2px] transition-all duration-75 relative ${
                                  isAgentSpeaking
                                    ? 'bg-gradient-to-t from-[#0E3F2C] via-[#35E69A] to-[#A7FFD6]'
                                    : connState === 'active'
                                      ? 'bg-gradient-to-t from-[#0E3F2C] to-[#35E69A]'
                                      : 'bg-gradient-to-t from-[#0A261B] to-[#35E69A]/50'
                                }`}
                              />
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Chart 2: Live Voice Modulation Ring */}
                      <div className="rounded-xl border border-white/[0.08] hover:border-[#35E69A]/30 transition-colors bg-gradient-to-b from-[#07110D] to-[#040907] p-3.5 flex flex-col justify-between h-[136px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#D5DEDB]">
                            Voice Activity
                          </span>
                          <span className="text-[10px] font-mono text-[#35E69A]">
                            {isAgentSpeaking ? 'TX' : connState === 'active' ? 'RX' : 'IDLE'}
                          </span>
                        </div>
                        <div className="flex items-center justify-center flex-1">
                          <div className="relative w-[74px] h-[74px] flex items-center justify-center">
                            <svg className="w-[74px] h-[74px] -rotate-90" viewBox="0 0 72 72">
                              <circle
                                cx="36"
                                cy="36"
                                r="32"
                                fill="none"
                                stroke="rgba(53,230,154,0.14)"
                                strokeWidth="1"
                                strokeDasharray="2 4"
                              />
                              <circle
                                cx="36"
                                cy="36"
                                r="26"
                                fill="none"
                                stroke="rgba(255,255,255,0.07)"
                                strokeWidth="5.5"
                              />
                              <circle
                                cx="36"
                                cy="36"
                                r="26"
                                fill="none"
                                stroke="#35E69A"
                                strokeWidth="5.5"
                                strokeLinecap="round"
                                strokeDasharray={2 * Math.PI * 26}
                                strokeDashoffset={
                                  2 * Math.PI * 26 * (1 - modulationPct / 100)
                                }
                                className="transition-all duration-100 drop-shadow-[0_0_6px_rgba(53,230,154,0.55)]"
                              />
                            </svg>
                            <span className="absolute text-xs font-mono font-semibold tabular-nums text-white">
                              {modulationPct}%
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Chart 3: Voice Amplitude History Sparkline */}
                      <div className="rounded-xl border border-white/[0.08] hover:border-[#35E69A]/30 transition-colors bg-gradient-to-b from-[#07110D] to-[#040907] p-3.5 flex flex-col justify-between h-[136px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#D5DEDB]">
                            Signal Envelope
                          </span>
                          <span className="text-[10px] font-mono text-[#7C8B85]">
                            dB
                          </span>
                        </div>
                        <svg viewBox="0 0 220 58" className="w-full h-[78px] overflow-visible" preserveAspectRatio="none">
                          <defs>
                            <linearGradient id="mevroEnvelopeFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#35E69A" stopOpacity="0.48" />
                              <stop offset="100%" stopColor="#35E69A" stopOpacity="0.02" />
                            </linearGradient>
                          </defs>
                          <line x1="0" y1="20" x2="220" y2="20" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                          <line x1="0" y1="40" x2="220" y2="40" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                          <path d={historyPath.area} fill="url(#mevroEnvelopeFill)" />
                          <path
                            d={historyPath.line}
                            fill="none"
                            stroke="#35E69A"
                            strokeWidth="2"
                            strokeLinecap="round"
                          />
                          <circle
                            cx={historyPath.lastPt[0]}
                            cy={historyPath.lastPt[1]}
                            r="3"
                            fill="#A7FFD6"
                          />
                        </svg>
                      </div>
                    </div>
                  </div>

                  {/* RIGHT COLUMN: Intelligent Call Routing with Moving Bezier Links & Photon Packets */}
                  <div className="xl:col-span-6 rounded-xl border border-[#35E69A]/25 bg-gradient-to-b from-[#07120E] to-[#040A08] p-4 flex flex-col shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div>
                        <h3 className="text-sm font-medium text-white">
                          Intelligent Call Routing
                        </h3>
                        <p className="text-[11px] text-[#9CA8A3]">
                          Hover nodes to trace live signal paths · Click to include in quote
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-md bg-black/70 border border-[#35E69A]/25 text-xs font-mono tabular-nums text-[#35E69A] whitespace-nowrap">
                        {brief.selectedServices.length} routed · ${totalQuote}
                      </span>
                    </div>

                    <div className="relative flex-1 grid grid-cols-12 items-stretch min-h-[418px] rounded-lg bg-[#020504] border border-white/[0.06] p-3 overflow-hidden">
                      {/* Animated Bezier Link Layer spanning pins -> agent cards */}
                      <div className="col-span-5 relative hidden sm:block">
                        <svg
                          viewBox="0 0 220 440"
                          preserveAspectRatio="none"
                          className="w-full h-full"
                          aria-hidden="true"
                        >
                          <defs>
                            <filter id="mevroGlow" x="-30%" y="-30%" width="160%" height="160%">
                              <feGaussianBlur stdDeviation="2.6" result="blur" />
                              <feMerge>
                                <feMergeNode in="blur" />
                                <feMergeNode in="SourceGraphic" />
                              </feMerge>
                            </filter>
                          </defs>

                          {/* Static background Bezier links */}
                          {routingLinks.map((lnk) => (
                            <path
                              key={`${lnk.id}-bg`}
                              d={lnk.d}
                              fill="none"
                              stroke={
                                lnk.highlighted
                                  ? 'rgba(134, 255, 200, 0.55)'
                                  : lnk.active
                                    ? lnk.dimmed
                                      ? 'rgba(53, 230, 154, 0.14)'
                                      : 'rgba(53, 230, 154, 0.34)'
                                    : lnk.dimmed
                                      ? 'rgba(255, 255, 255, 0.04)'
                                      : 'rgba(255, 255, 255, 0.09)'
                              }
                              strokeWidth={lnk.highlighted ? 2.2 : lnk.active ? 1.6 : 1}
                              className="transition-all duration-200"
                            />
                          ))}

                          {/* Animated flowing signal pulses & moving photon dots along active/hovered Bezier links */}
                          {routingLinks
                            .filter((lnk) => lnk.active && !lnk.dimmed)
                            .map((lnk) => (
                              <g key={`${lnk.id}-flow`}>
                                <path
                                  d={lnk.d}
                                  fill="none"
                                  stroke={lnk.highlighted ? '#A7FFD6' : '#35E69A'}
                                  strokeWidth={lnk.highlighted || isFastRouting ? 2.4 : 1.7}
                                  strokeLinecap="round"
                                  filter="url(#mevroGlow)"
                                  className={
                                    isFastRouting || lnk.highlighted
                                      ? 'animate-circuit-flow-fast'
                                      : 'animate-circuit-flow'
                                  }
                                />
                                <circle
                                  r={lnk.highlighted ? '3.2' : '2.3'}
                                  fill="#A7FFD6"
                                  filter="url(#mevroGlow)"
                                >
                                  <animateMotion
                                    dur={isFastRouting || lnk.highlighted ? '1.35s' : lnk.dur}
                                    repeatCount="indefinite"
                                    path={lnk.d}
                                  />
                                </circle>
                              </g>
                            ))}

                          {/* Interactive glowing emerald source pins on the left edge */}
                          {ROUTING_PINS.map((pin, pIdx) => {
                            const pinHighlighted =
                              hoveredPin === pIdx ||
                              routingLinks.some((l) => l.pinIndex === pIdx && l.highlighted);
                            const pinPulse = isFastRouting || pinHighlighted || pIdx % 2 === 0;
                            return (
                              <g
                                key={pin.id}
                                onMouseEnter={() => setHoveredPin(pIdx)}
                                onMouseLeave={() => setHoveredPin(null)}
                                className="cursor-pointer"
                              >
                                <circle
                                  cx="28"
                                  cy={pin.y}
                                  r={pinHighlighted ? 15 : pinPulse ? 11 : 8}
                                  fill={
                                    pinHighlighted
                                      ? 'rgba(53, 230, 154, 0.28)'
                                      : 'rgba(53, 230, 154, 0.14)'
                                  }
                                />
                                <circle
                                  cx="28"
                                  cy={pin.y}
                                  r={pinHighlighted ? 6.5 : 5}
                                  fill={pinHighlighted ? '#A7FFD6' : '#35E69A'}
                                  filter="url(#mevroGlow)"
                                />
                              </g>
                            );
                          })}
                        </svg>
                      </div>

                      {/* 7 Interactive Mevro AI Service Nodes */}
                      <div className="col-span-12 sm:col-span-7 flex flex-col justify-between gap-2 z-10">
                        {MEVRO_SERVICES.map((srv) => {
                          const Icon = getServiceIcon(srv.id);
                          const isSelected = brief.selectedServices.includes(srv.id);
                          const isHovered = hoveredService === srv.id;
                          const meta = SERVICE_SHORT_LABELS[srv.id];

                          return (
                            <div
                              key={srv.id}
                              onMouseEnter={() => setHoveredService(srv.id)}
                              onMouseLeave={() => setHoveredService(null)}
                              onClick={() => handleServiceNodeClick(srv.id)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleServiceNodeClick(srv.id);
                                }
                              }}
                              className={`group w-full text-left px-3 py-2 rounded-lg border transition-all duration-200 flex items-center justify-between gap-2 cursor-pointer ${
                                isSelected
                                  ? 'bg-gradient-to-r from-[#0A2218] to-[#06130E] border-[#35E69A]/60 shadow-[0_0_24px_rgba(53,230,154,0.14)]'
                                  : isHovered
                                    ? 'bg-[#091510] border-[#35E69A]/45'
                                    : 'bg-[#060B09] border-white/[0.08] hover:border-[#35E69A]/35'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
                                    isSelected || isHovered
                                      ? 'bg-[#35E69A]/18 border-[#35E69A]/50 text-[#35E69A]'
                                      : 'bg-black border-white/[0.08] text-[#9CA8A3]'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-white truncate">
                                    {meta.label}
                                  </div>
                                  <div className="text-[10px] text-[#8E9B95] truncate">
                                    {meta.short}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void sendTextMessage(
                                      `Tell me how ${srv.name} works for my business and why it costs $200.`,
                                    );
                                  }}
                                  title={`Ask Mevro AI about ${srv.name}`}
                                  className="hidden sm:inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-black/80 border border-white/[0.1] hover:border-[#35E69A]/60 text-[10px] font-mono text-[#B7C7C0] hover:text-[#35E69A] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity whitespace-nowrap"
                                >
                                  <span>Ask</span>
                                  <ArrowUpRight className="w-2.5 h-2.5" />
                                </button>
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono border ${
                                    isSelected
                                      ? 'bg-[#35E69A]/12 border-[#35E69A]/35 text-[#35E69A]'
                                      : 'bg-black/60 border-white/[0.07] text-[#7C8B85]'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      isSelected ? 'bg-[#35E69A]' : 'bg-white/25'
                                    }`}
                                  />
                                  {isSelected ? 'active' : '$200'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'transcript' && (
                <div className="p-4 sm:p-6 bg-[#020604] space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Live Conversation Transcript
                      </h3>
                      <p className="text-xs text-[#9CA8A3]">
                        Spoken turns and text chat messages appear here in real time.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('dashboard')}
                      className="px-3 py-1.5 rounded-lg bg-[#0A1D15] border border-[#35E69A]/30 text-xs font-medium text-[#35E69A] hover:bg-[#0F2A1E] transition-colors whitespace-nowrap"
                    >
                      Back to Waveform
                    </button>
                  </div>

                  <div
                    ref={transcriptScrollRef}
                    className="h-[360px] overflow-y-auto rounded-xl border border-white/[0.08] bg-[#040907] p-4 space-y-3"
                  >
                    {transcript.map((item) => (
                      <div
                        key={item.id}
                        className={`flex flex-col ${
                          item.role === 'user'
                            ? 'items-end'
                            : item.role === 'system'
                              ? 'items-center'
                              : 'items-start'
                        }`}
                      >
                        {item.role === 'system' ? (
                          <div className="px-3 py-1.5 text-xs text-[#35E69A] bg-[#35E69A]/10 border border-[#35E69A]/25 rounded-md">
                            {item.text}
                          </div>
                        ) : (
                          <div
                            className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                              item.role === 'user'
                                ? 'bg-[#0C1712] border border-white/[0.12] text-white'
                                : 'bg-[#06110D] border border-[#35E69A]/25 text-[#E8F0ED]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-4 mb-1 text-[11px] text-[#9CA8A3]">
                              <span className="font-medium text-[#35E69A]">
                                {item.role === 'user' ? 'You' : 'Mevro AI'}
                              </span>
                              <span className="tabular-nums font-mono">{item.timestamp}</span>
                            </div>
                            <p className="whitespace-pre-wrap">{item.text}</p>
                          </div>
                        )}
                      </div>
                    ))}
                    {chatLoading && (
                      <div className="flex items-center gap-2 text-xs text-[#9CA8A3]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#35E69A]" />
                        <span>Preparing a response...</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'brief' && (
                <form
                  onSubmit={handleSubmitBrief}
                  className="p-4 sm:p-6 bg-[#020604] space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Project Brief &amp; Firestore Handover
                      </h3>
                      <p className="text-xs text-[#9CA8A3]">
                        Details discussed with the voice agent populate here automatically.
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="px-2.5 py-1 rounded-md bg-[#0A1D15] border border-[#35E69A]/30 text-xs font-mono tabular-nums text-[#35E69A]">
                        Total Quote: ${totalQuote} USD
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('dashboard')}
                        className="text-xs font-medium text-[#9CA8A3] hover:text-white whitespace-nowrap"
                      >
                        Back to Voice UI
                      </button>
                    </div>
                  </div>

                  {savedLeadId && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#35E69A]/10 border border-[#35E69A]/35 px-4 py-3 text-xs text-[#35E69A]"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {leadNotificationInfo?.status === 'sent' ? (
                            <>
                              <strong className="font-semibold">Email sent</strong> — Project brief
                              submitted (ID: <span className="font-mono">{savedLeadId}</span>).
                            </>
                          ) : leadNotificationInfo?.status === 'pending_config' ? (
                            <>
                              Project brief saved (ID:{' '}
                              <span className="font-mono">{savedLeadId}</span>) · Automatic email
                              delivery awaits server key configuration.
                            </>
                          ) : leadNotificationInfo?.status === 'failed' ? (
                            <>
                              Project brief saved (ID:{' '}
                              <span className="font-mono">{savedLeadId}</span>) · Email notification
                              could not be sent.
                            </>
                          ) : (
                            <>
                              Project brief saved (ID:{' '}
                              <span className="font-mono">{savedLeadId}</span>).
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  )}

                  {leadError && (
                    <div className="flex items-center gap-2 rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{leadError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Full Name *
                      </span>
                      <input
                        type="text"
                        value={brief.fullName}
                        onChange={(e) => onUpdateBrief({ fullName: e.target.value })}
                        placeholder="e.g. Alex Rivera"
                        maxLength={120}
                        className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Business Name *
                      </span>
                      <input
                        type="text"
                        value={brief.businessName}
                        onChange={(e) => onUpdateBrief({ businessName: e.target.value })}
                        placeholder="e.g. Northstar Apparel"
                        maxLength={160}
                        className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Business Email *
                      </span>
                      <input
                        type="email"
                        value={brief.businessEmail}
                        onChange={(e) => onUpdateBrief({ businessEmail: e.target.value })}
                        placeholder="alex@company.com"
                        maxLength={180}
                        className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Industry ID / Business Type *
                      </span>
                      <input
                        type="text"
                        value={brief.businessType}
                        onChange={(e) => onUpdateBrief({ businessType: e.target.value })}
                        placeholder="e.g. E-commerce, Healthcare, Real Estate"
                        maxLength={120}
                        className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Phone Number / WhatsApp
                      </span>
                      <input
                        type="tel"
                        value={brief.contactNumber}
                        onChange={(e) => onUpdateBrief({ contactNumber: e.target.value })}
                        placeholder="+1 555 234 5678"
                        maxLength={40}
                        className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Country Options
                      </span>
                      <input
                        type="text"
                        value={brief.country}
                        onChange={(e) => onUpdateBrief({ country: e.target.value })}
                        placeholder="e.g. United States, UAE, UK"
                        maxLength={80}
                        className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Website URL
                      </span>
                      <input
                        type="text"
                        value={brief.websiteUrl}
                        onChange={(e) => onUpdateBrief({ websiteUrl: e.target.value })}
                        placeholder="https://yourcompany.com"
                        maxLength={250}
                        className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Preferred Time Zone / Timeline
                      </span>
                      <input
                        type="text"
                        value={brief.preferredTimeline}
                        onChange={(e) => onUpdateBrief({ preferredTimeline: e.target.value })}
                        placeholder="e.g. EST (UTC-5) · 2-4 weeks"
                        maxLength={120}
                        className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Existing Tools
                      </span>
                      <input
                        type="text"
                        value={brief.existingSoftware}
                        onChange={(e) => onUpdateBrief({ existingSoftware: e.target.value })}
                        placeholder="WhatsApp, Google Calendar, CRM..."
                        maxLength={400}
                        className="w-full bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>
                  </div>

                  <div className="rounded-xl border border-[#35E69A]/35 bg-[#06110D] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="brief-service-select" className="text-xs font-semibold text-[#D6F5E7]">
                        Automation Services ($200 USD each)
                      </label>
                      <span className="text-xs font-mono tabular-nums text-[#35E69A]">
                        {brief.selectedServices.length} selected · ${totalQuote} USD
                      </span>
                    </div>

                    <div className="relative">
                      <select
                        id="brief-service-select"
                        value=""
                        onChange={(e) => {
                          const picked = e.target.value as ServiceId;
                          if (picked) handleServiceNodeClick(picked);
                        }}
                        className="w-full appearance-none bg-[#081510] border border-[#35E69A]/45 hover:border-[#35E69A]/80 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-3.5 py-2.5 pr-10 text-sm text-white cursor-pointer transition-all"
                      >
                        <option value="" disabled className="bg-[#07110D] text-[#9CA8A3]">
                          Select automation services from dropdown...
                        </option>
                        {MEVRO_SERVICES.map((srv) => {
                          const active = brief.selectedServices.includes(srv.id);
                          return (
                            <option
                              key={srv.id}
                              value={srv.id}
                              className="bg-[#07110D] text-white"
                            >
                              {active ? `✓ ${srv.name} (Selected)` : `${srv.name} ($${SERVICE_PRICE_USD} USD)`}
                            </option>
                          );
                        })}
                      </select>
                      <ChevronDown className="w-4 h-4 text-[#35E69A] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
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
                                onClick={() => handleServiceNodeClick(id)}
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

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Main Operational Problem to Automate *
                      </span>
                      <textarea
                        rows={4}
                        value={brief.operationalProblem}
                        onChange={(e) => onUpdateBrief({ operationalProblem: e.target.value })}
                        placeholder="Describe the repetitive workload, customer support delay, or manual workflow you want to automate..."
                        maxLength={1500}
                        className="w-full min-h-[124px] bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-4 py-3 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#D6F5E7]">
                        Desired Outcomes, Features &amp; Expected Notes
                      </span>
                      <textarea
                        rows={4}
                        value={brief.desiredFeatures}
                        onChange={(e) => onUpdateBrief({ desiredFeatures: e.target.value })}
                        placeholder="Share desired automation features, expected business outcomes, integrations, or additional notes..."
                        maxLength={1500}
                        className="w-full min-h-[124px] bg-[#081510] border border-[#35E69A]/40 hover:border-[#35E69A]/70 focus:border-[#35E69A] focus:ring-2 focus:ring-[#35E69A]/25 focus:outline-none rounded-lg px-4 py-3 text-sm text-white placeholder:text-[#7E9289] shadow-[0_0_16px_rgba(53,230,154,0.06)] transition-all"
                      />
                    </label>
                  </div>

                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-3 border-t border-white/[0.08]">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                      <label
                        className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium cursor-pointer transition-all ${
                          brief.budgetConfirmed
                            ? 'border-[#35E69A] bg-[#0D251B] text-white shadow-[0_0_20px_rgba(53,230,154,0.16)]'
                            : 'border-[#35E69A]/45 bg-[#081510] text-[#E6F2EC] hover:border-[#35E69A]/80'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={brief.budgetConfirmed}
                          onChange={(e) => onUpdateBrief({ budgetConfirmed: e.target.checked })}
                          className="w-4 h-4 shrink-0 rounded border-[#35E69A]/50 bg-black accent-[#35E69A]"
                        />
                        <span>Confirm ${totalQuote} USD estimate ({brief.selectedServices.length} × $200)</span>
                      </label>
                      <label
                        className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium cursor-pointer transition-all ${
                          brief.contactPermission
                            ? 'border-[#35E69A] bg-[#0D251B] text-white shadow-[0_0_20px_rgba(53,230,154,0.16)]'
                            : 'border-[#35E69A]/45 bg-[#081510] text-[#E6F2EC] hover:border-[#35E69A]/80'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={brief.contactPermission}
                          onChange={(e) => onUpdateBrief({ contactPermission: e.target.checked })}
                          className="w-4 h-4 shrink-0 rounded border-[#35E69A]/50 bg-black accent-[#35E69A]"
                        />
                        <span>Permission for Mevro AI to contact me *</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadBrief}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-white/[0.12] text-white hover:border-[#35E69A]/45 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </button>
                      <button
                        type="submit"
                        disabled={submittingLead}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] disabled:opacity-60 whitespace-nowrap"
                      >
                        {submittingLead && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Submit Brief
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Prominent Voice Controls + Live Conversation Preview + Large Message Input */}
              <div className="border-t border-[#35E69A]/25 bg-gradient-to-b from-[#07130E] to-[#040A08] px-4 sm:px-6 py-5 space-y-4">
                {/* Action Row: Primary Voice Controls + Mode Switch */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {connState === 'active' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setIsMuted((m) => !m)}
                          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-lg border transition-all whitespace-nowrap shrink-0 ${
                            isMuted
                              ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                              : 'bg-[#0C1A14] border-[#35E69A]/35 text-white hover:border-[#35E69A]/65'
                          }`}
                        >
                          {isMuted ? (
                            <MicOff className="w-4 h-4" />
                          ) : (
                            <Mic className="w-4 h-4 text-[#35E69A]" />
                          )}
                          {isMuted ? 'Unmute' : 'Mute'}
                        </button>

                        <button
                          type="button"
                          onClick={() => stopVoiceSession(true)}
                          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-lg bg-red-500/15 text-red-300 border border-red-500/35 hover:bg-red-500/25 transition-colors whitespace-nowrap shrink-0"
                        >
                          <PhoneOff className="w-4 h-4" />
                          End Conversation
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={connState === 'connecting'}
                        onClick={() => void startVoiceSession()}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] disabled:opacity-60 transition-all shadow-[0_0_24px_rgba(53,230,154,0.28)] whitespace-nowrap shrink-0"
                      >
                        {connState === 'connecting' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <PhoneCall className="w-4 h-4" />
                        )}
                        {connState === 'connecting'
                          ? 'Connecting Voice...'
                          : 'Talk / Start Conversation'}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-black border border-white/[0.08] rounded-lg shrink-0">
                    <button
                      type="button"
                      onClick={() => setMode('voice')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        mode === 'voice'
                          ? 'bg-[#0E231A] text-[#35E69A]'
                          : 'text-[#9CA8A3] hover:text-white'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Voice
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (connState === 'active') stopVoiceSession(true);
                        setMode('chat');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        mode === 'chat'
                          ? 'bg-[#0E231A] text-[#35E69A]'
                          : 'text-[#9CA8A3] hover:text-white'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Text Chat
                    </button>
                  </div>
                </div>

                {/* Live Conversation Preview Strip (Visible on Dashboard so replies are immediately readable) */}
                {latestAgentLine && activeTab === 'dashboard' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('transcript')}
                    className="w-full text-left px-4 py-3 rounded-xl bg-[#030705] border border-white/[0.08] hover:border-[#35E69A]/40 transition-colors flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-[11px] font-mono font-semibold text-[#35E69A]">
                          {latestAgentLine.role === 'user' ? 'You' : 'Mevro AI'}
                        </span>
                        <span className="text-[10px] font-mono text-[#6F7E78] tabular-nums">
                          {latestAgentLine.timestamp}
                        </span>
                        {chatLoading && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#9CA8A3]">
                            <Loader2 className="w-3 h-3 animate-spin text-[#35E69A]" />
                            Typing...
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-[#DDE7E3] line-clamp-2 leading-relaxed">
                        {latestAgentLine.text}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-[#35E69A] shrink-0 pt-0.5 whitespace-nowrap">
                      Open Chat ({messageCount})
                    </span>
                  </button>
                )}

                {/* Error or Live Action Notification */}
                {(errorMsg || statusNote) && (
                  <div className="px-3.5 py-2 rounded-lg border border-white/[0.08] bg-black/90 flex items-center justify-between gap-3">
                    {errorMsg ? (
                      <div className="flex items-center gap-2 text-xs text-red-300">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{errorMsg}</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-[#35E69A]">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{statusNote}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setStatusNote(null);
                      }}
                      className="text-xs text-[#9CA8A3] hover:text-white whitespace-nowrap"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {/* Prominent, Large Conversation Message Composer */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendTextMessage(chatInput);
                  }}
                  className="rounded-xl border-2 border-[#35E69A]/45 focus-within:border-[#35E69A] bg-[#020504] p-2 sm:p-2.5 flex items-center gap-2.5 shadow-[0_0_32px_rgba(53,230,154,0.14)] focus-within:shadow-[0_0_44px_rgba(53,230,154,0.24)] transition-all"
                >
                  <div className="hidden sm:flex w-10 h-10 rounded-lg bg-[#0A2017] border border-[#35E69A]/35 items-center justify-center shrink-0 text-[#35E69A]">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    aria-label="Write a message to Mevro AI"
                    placeholder={
                      mode === 'voice' && connState === 'active'
                        ? 'Speak into your microphone or type a message here during the call...'
                        : 'Write your message here to chat with Mevro AI about automation or pricing...'
                    }
                    className="flex-1 min-w-0 bg-transparent focus:outline-none px-2 py-2.5 sm:py-3 text-sm sm:text-base text-white placeholder:text-[#869790]"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || chatLoading}
                    className="inline-flex items-center gap-2 px-5 sm:px-6 py-3 sm:py-3.5 text-sm font-semibold rounded-lg bg-[#35E69A] text-black hover:bg-[#28CC86] disabled:opacity-40 transition-all shadow-[0_0_20px_rgba(53,230,154,0.25)] whitespace-nowrap shrink-0"
                  >
                    {chatLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>Send Message</span>
                  </button>
                </form>

                {/* Quick Starter Prompts */}
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendTextMessage(prompt)}
                      className="px-3 py-1.5 text-xs text-[#9CA8A3] hover:text-[#86FFC8] bg-black/80 border border-white/[0.08] hover:border-[#35E69A]/45 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
