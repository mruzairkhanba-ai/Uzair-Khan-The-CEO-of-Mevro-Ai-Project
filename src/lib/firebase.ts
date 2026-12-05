import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  calculateHoursSaved,
  calculateQuoteUsd,
  type ProjectBriefDraft,
  type ServiceId,
} from '../data/mevroCatalog';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

const VALID_SERVICE_IDS: ServiceId[] = [
  'whatsapp-sales',
  'appointment-booking',
  'customer-support',
  'lead-qualification',
  'voice-receptionist',
  'business-reporting',
  'custom-workflow',
];

const VALID_QUALIFICATION_LEVELS = new Set<ProjectBriefDraft['leadQualification']>([
  'hot',
  'warm',
  'cold',
  'not_qualified',
]);

export type LeadQualification = ProjectBriefDraft['leadQualification'];
export type LeadEmailStatus = 'sent' | 'failed' | 'pending_config';

export interface SavedLeadRecord {
  id: string;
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
  estimatedHoursSaved: number;
  quotedTotalUsd: number;
  budgetConfirmed: boolean;
  handoverRequested: boolean;
  contactPermission: boolean;
  leadQualification: LeadQualification;
  emailNotificationStatus: LeadEmailStatus;
  emailNotificationError: string;
  additionalFeedback: string;
  conversationSummary: string;
  sourceMode: 'voice' | 'chat' | 'form';
  reviewStatus: 'new' | 'reviewed' | 'scheduled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SavedFeedbackRecord {
  id: string;
  businessType: string;
  preferredPlatform: string;
  requestedFeature: string;
  missingCapability: string;
  notes: string;
  leadId: string;
  sourceMode: 'voice' | 'chat' | 'form';
  createdAt?: unknown;
}

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function saveLeadToFirestore(
  draft: ProjectBriefDraft,
  options: {
    leadId?: string;
    sourceMode: 'voice' | 'chat' | 'form';
    conversationSummary?: string;
    emailNotificationStatus?: LeadEmailStatus;
    emailNotificationError?: string;
  },
): Promise<{ leadId: string; quotedTotalUsd: number; estimatedHoursSaved: number }> {
  const fullName = clampString(draft.fullName, 120);
  const businessName = clampString(draft.businessName, 160);
  const businessEmail = clampString(draft.businessEmail, 180);
  const businessType = clampString(draft.businessType, 120);
  const operationalProblem = clampString(draft.operationalProblem, 1500);

  if (!fullName || !businessName || !EMAIL_REGEX.test(businessEmail) || !businessType || !operationalProblem) {
    throw new Error(
      'Missing required lead fields: full name, business name, valid business email, business type, and operational problem are required.',
    );
  }

  if (draft.contactPermission !== true) {
    throw new Error(
      'Explicit visitor permission is required before storing and forwarding contact details.',
    );
  }

  const sanitizedServices = Array.from(
    new Set(draft.selectedServices.filter((id): id is ServiceId => VALID_SERVICE_IDS.includes(id))),
  ).slice(0, 7);
  if (sanitizedServices.length === 0) {
    sanitizedServices.push('custom-workflow');
  }

  const weeklyManualHours = Math.max(0, Math.min(168, Number(draft.weeklyManualHours) || 0));
  const estimatedAutomatablePct = Math.max(0, Math.min(100, Number(draft.estimatedAutomatablePct) || 0));
  const estimatedHoursSaved = calculateHoursSaved(weeklyManualHours, estimatedAutomatablePct);
  const quotedTotalUsd = calculateQuoteUsd(sanitizedServices);

  const leadId = options.leadId ? clampString(options.leadId, 128) : makeDocId('lead');
  const path = `leads/${leadId}`;
  const qualification = VALID_QUALIFICATION_LEVELS.has(draft.leadQualification)
    ? draft.leadQualification
    : 'warm';
  const emailStatus: LeadEmailStatus =
    options.emailNotificationStatus === 'sent' ||
    options.emailNotificationStatus === 'failed' ||
    options.emailNotificationStatus === 'pending_config'
      ? options.emailNotificationStatus
      : 'pending_config';

  const payload = {
    fullName,
    businessName,
    businessEmail,
    contactNumber: clampString(draft.contactNumber, 40),
    country: clampString(draft.country, 80),
    websiteUrl: clampString(draft.websiteUrl, 250),
    businessType,
    selectedServices: sanitizedServices,
    operationalProblem,
    desiredFeatures: clampString(draft.desiredFeatures, 1500),
    expectedOutcome: clampString(draft.expectedOutcome, 1000),
    preferredTimeline: clampString(draft.preferredTimeline, 120),
    budgetExpectations: clampString(draft.budgetExpectations, 160),
    customerQuestions: clampString(draft.customerQuestions, 1500),
    existingSoftware: clampString(draft.existingSoftware, 400),
    weeklyManualHours,
    estimatedAutomatablePct,
    estimatedHoursSaved,
    quotedTotalUsd,
    budgetConfirmed: Boolean(draft.budgetConfirmed),
    handoverRequested: Boolean(draft.handoverRequested),
    contactPermission: true,
    leadQualification: qualification,
    emailNotificationStatus: emailStatus,
    emailNotificationError: clampString(options.emailNotificationError ?? '', 300),
    additionalFeedback: clampString(draft.additionalFeedback, 1500),
    conversationSummary: clampString(options.conversationSummary ?? '', 3000),
    sourceMode: options.sourceMode,
    reviewStatus: 'new' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'leads', leadId), payload);
    return { leadId, quotedTotalUsd, estimatedHoursSaved };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface SubmitLeadOutcome {
  leadId: string;
  quotedTotalUsd: number;
  estimatedHoursSaved: number;
  emailSent: boolean;
  emailNotificationStatus: LeadEmailStatus;
  emailNotificationError: string;
}

export async function submitLeadWithNotification(
  draft: ProjectBriefDraft,
  options: {
    sourceMode: 'voice' | 'chat' | 'form';
    conversationSummary?: string;
  },
): Promise<SubmitLeadOutcome> {
  const fullName = clampString(draft.fullName, 120);
  const businessName = clampString(draft.businessName, 160);
  const businessEmail = clampString(draft.businessEmail, 180);
  const businessType = clampString(draft.businessType, 120);
  const operationalProblem = clampString(draft.operationalProblem, 1500);

  if (!fullName || !businessName || !EMAIL_REGEX.test(businessEmail) || !businessType || !operationalProblem) {
    throw new Error(
      'Missing required lead fields: full name, business name, valid business email, business type, and operational problem are required.',
    );
  }
  if (draft.contactPermission !== true) {
    throw new Error(
      'Explicit visitor permission is required before storing and forwarding contact details.',
    );
  }

  const leadId = makeDocId('lead');
  const sanitizedServices = Array.from(
    new Set(draft.selectedServices.filter((id): id is ServiceId => VALID_SERVICE_IDS.includes(id))),
  ).slice(0, 7);
  if (sanitizedServices.length === 0) {
    sanitizedServices.push('custom-workflow');
  }

  let emailNotificationStatus: LeadEmailStatus = 'failed';
  let emailNotificationError = '';

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 9000);

  try {
    const response = await fetch('/api/leads/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        leadId,
        sourceMode: options.sourceMode,
        fullName,
        businessName,
        businessEmail,
        contactNumber: clampString(draft.contactNumber, 40),
        country: clampString(draft.country, 80),
        websiteUrl: clampString(draft.websiteUrl, 250),
        businessType,
        selectedServices: sanitizedServices,
        operationalProblem,
        desiredFeatures: clampString(draft.desiredFeatures, 1500),
        expectedOutcome: clampString(draft.expectedOutcome, 1000),
        preferredTimeline: clampString(draft.preferredTimeline, 120),
        budgetExpectations: clampString(draft.budgetExpectations, 160),
        customerQuestions: clampString(draft.customerQuestions, 1500),
        existingSoftware: clampString(draft.existingSoftware, 400),
        weeklyManualHours: Math.max(0, Math.min(168, Number(draft.weeklyManualHours) || 0)),
        estimatedAutomatablePct: Math.max(0, Math.min(100, Number(draft.estimatedAutomatablePct) || 0)),
        dailyInquiries: Math.max(0, Math.min(10000, Number(draft.dailyInquiries) || 0)),
        budgetConfirmed: Boolean(draft.budgetConfirmed),
        handoverRequested: Boolean(draft.handoverRequested),
        contactPermission: true,
        leadQualification: VALID_QUALIFICATION_LEVELS.has(draft.leadQualification)
          ? draft.leadQualification
          : 'warm',
        additionalFeedback: clampString(draft.additionalFeedback, 1500),
        conversationSummary: clampString(options.conversationSummary ?? '', 3000),
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      emailSent?: boolean;
      emailNotificationStatus?: LeadEmailStatus;
      error?: string;
    };

    if (
      data.emailNotificationStatus === 'sent' ||
      data.emailNotificationStatus === 'pending_config' ||
      data.emailNotificationStatus === 'failed'
    ) {
      emailNotificationStatus = data.emailNotificationStatus;
    } else {
      emailNotificationStatus = response.ok && data.emailSent ? 'sent' : 'failed';
    }

    if (emailNotificationStatus !== 'sent' && typeof data.error === 'string') {
      emailNotificationError = clampString(data.error, 300);
    }
  } catch (err) {
    emailNotificationStatus = 'failed';
    emailNotificationError = clampString(
      err instanceof Error ? err.message : 'Unable to reach notification service.',
      300,
    );
  } finally {
    window.clearTimeout(timeout);
  }

  const saved = await saveLeadToFirestore(draft, {
    leadId,
    sourceMode: options.sourceMode,
    conversationSummary: options.conversationSummary,
    emailNotificationStatus,
    emailNotificationError,
  });

  return {
    leadId: saved.leadId,
    quotedTotalUsd: saved.quotedTotalUsd,
    estimatedHoursSaved: saved.estimatedHoursSaved,
    emailSent: emailNotificationStatus === 'sent',
    emailNotificationStatus,
    emailNotificationError,
  };
}

export async function saveFeedbackToFirestore(input: {
  businessType?: string;
  preferredPlatform?: string;
  requestedFeature: string;
  missingCapability?: string;
  notes?: string;
  leadId?: string;
  sourceMode: 'voice' | 'chat' | 'form';
}): Promise<{ feedbackId: string }> {
  const requestedFeature = clampString(input.requestedFeature, 1000);
  if (!requestedFeature) {
    throw new Error('Requested feature description is required to save feedback.');
  }

  const feedbackId = makeDocId('fb');
  const path = `feedback/${feedbackId}`;

  const payload = {
    businessType: clampString(input.businessType, 120),
    preferredPlatform: clampString(input.preferredPlatform, 120),
    requestedFeature,
    missingCapability: clampString(input.missingCapability, 1000),
    notes: clampString(input.notes, 1500),
    leadId: clampString(input.leadId, 128),
    sourceMode: input.sourceMode,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'feedback', feedbackId), payload);
    return { feedbackId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLeadReviewStatus(
  leadId: string,
  reviewStatus: 'new' | 'reviewed' | 'scheduled',
): Promise<void> {
  const path = `leads/${leadId}`;
  try {
    await updateDoc(doc(db, 'leads', leadId), {
      reviewStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeAdminLeads(
  onData: (leads: SavedLeadRecord[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(collection(db, 'leads'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SavedLeadRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SavedLeadRecord, 'id'>),
      }));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'leads');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeAdminFeedback(
  onData: (items: SavedFeedbackRecord[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(collection(db, 'feedback'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SavedFeedbackRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SavedFeedbackRecord, 'id'>),
      }));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'feedback');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutAdmin() {
  return signOut(auth);
}
