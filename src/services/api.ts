import {
  type AiProviderChoice,
  type APDistrictRecord,
  type ClassificationResult,
  type ChatMessage,
  type ComplaintCategory,
  type ComplaintPriority,
  type ConversationPhase,
  type EvidenceSource,
  type IntegrationStatus,
  type LanguageCode,
  type OfficialContactRecord,
  type OfficialRoutingResult,
  type RoutingTestResult,
} from '../types';

async function fetchJsonWithTimeout<T>(url: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string })?.error || `Request failed (${res.status})`);
    }
    return data as T;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('The service is taking longer than expected. Please check your connection and try again.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchIntegrationStatus(): Promise<IntegrationStatus> {
  return fetchJsonWithTimeout<IntegrationStatus>('/api/health/integrations', {}, 8000);
}

export async function classifyMessage(params: {
  message: string;
  language: LanguageCode;
  provider?: AiProviderChoice;
  phase: ConversationPhase;
  existingIssue?: string;
  existingCategory?: ComplaintCategory | null;
  existingLocation?: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  history: ChatMessage[];
}): Promise<ClassificationResult> {
  const trimmedHistory =
    params.phase === 'awaiting_issue'
      ? []
      : params.history.slice(-4).map((m) => ({ sender: m.sender, text: m.text.slice(0, 220) }));

  return fetchJsonWithTimeout<ClassificationResult>(
    '/api/ai/classify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: params.message,
        language: params.language,
        provider: params.provider || 'auto',
        phase: params.phase,
        existingIssue: params.existingIssue || '',
        existingCategory: params.existingCategory || '',
        existingLocation: params.existingLocation || '',
        gpsLat: params.gpsLat ?? null,
        gpsLng: params.gpsLng ?? null,
        history: trimmedHistory,
      }),
    },
    14000,
  );
}

export async function transcribeAudio(params: {
  audioBase64: string;
  mimeType: string;
  language: LanguageCode;
}): Promise<{ transcript: string; provider: string; languageCode: string; latencyMs?: number }> {
  return fetchJsonWithTimeout(
    '/api/voice/transcribe',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    28000,
  );
}

export async function synthesizeSpeech(
  params: { text: string; language: LanguageCode },
  signal?: AbortSignal,
): Promise<{
  audioBase64: string | null;
  mimeType: string | null;
  provider: string;
  cached?: boolean;
  fallback?: boolean;
  reason?: string;
  latencyMs?: number;
}> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 16000);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch('/api/voice/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string })?.error || 'Voice synthesis failed.');
    }
    return data;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function resolveOfficialRouteApi(params: {
  category: string;
  location: string;
  districtCode?: string;
  mandal?: string;
  ward?: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  customContacts?: OfficialContactRecord[];
}): Promise<{ routing: OfficialRoutingResult; category: string }> {
  return fetchJsonWithTimeout(
    '/api/routing/resolve',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    8000,
  );
}

export async function runRoutingTestSuite(): Promise<{
  total: number;
  passed: number;
  failed: number;
  allPassed: boolean;
  executedAt: string;
  results: RoutingTestResult[];
}> {
  return fetchJsonWithTimeout('/api/routing/test-suite', {}, 8000);
}

export async function fetchRoutingDatabase(): Promise<{
  categories: string[];
  categoryDepartments: Record<string, string>;
  districts: APDistrictRecord[];
  verifiedContacts: OfficialContactRecord[];
  coverage: {
    totalDistricts: number;
    districtsWithDirectVerifiedUlb: number;
    districtsUsingStateVerifiedFallback: number;
  };
}> {
  return fetchJsonWithTimeout('/api/routing/database', {}, 8000);
}

export async function forwardComplaintEmailApi(params: {
  complaintCode: string;
  officialEmail: string;
  verificationStatus: 'VERIFIED' | 'UNVERIFIED';
  active: boolean;
  category: string;
  department: string;
  priority: string;
  location: string;
  districtCode?: string;
  summary: string;
  rawTranscript: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  evidenceSource?: EvidenceSource;
  photoHash?: string;
  evidenceImageBase64?: string;
}): Promise<{ status: string; messageId?: string | null; recipientEmail?: string; sentAt?: string; error?: string }> {
  const res = await fetch('/api/complaints/forward-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  return {
    status: (data as { status?: string }).status || (res.ok ? 'SUCCESS' : 'FAILED'),
    ...(data as Record<string, unknown>),
  };
}

export async function generateSubmissionPacketApi(params: {
  complaintCode: string;
  govRegistrationId?: string;
  category: string;
  priority: string;
  summary: string;
  rawTranscript: string;
  location: string;
  districtCode?: string;
  mandal?: string;
  ward?: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  evidenceSource?: string;
  photoHash?: string;
  recommendedAction?: string;
}): Promise<{ text: string; filename: string; routing: OfficialRoutingResult }> {
  return fetchJsonWithTimeout(
    '/api/complaints/submission-packet',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    8000,
  );
}

export async function prepareComplaintPayload(params: {
  idempotencyKey: string;
  category: ComplaintCategory;
  priority: ComplaintPriority;
  confidence: number;
  location: string;
  districtCode?: string;
  mandal?: string;
  ward?: string;
  summary: string;
  rawTranscript: string;
  recommendedAction: string;
  language: LanguageCode;
  citizenName: string;
  aiEngine: string;
  isDemo: boolean;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  evidenceSource?: EvidenceSource;
  photoHash?: string;
  fraudRiskScore?: number;
  duplicateOfCode?: string;
  customContacts?: OfficialContactRecord[];
}): Promise<{
  complaintCode: string;
  govRegistrationId: string;
  citizenName: string;
  category: ComplaintCategory;
  department: string;
  priority: ComplaintPriority;
  confidence: number;
  location: string;
  generalArea: string;
  summary: string;
  rawTranscript: string;
  recommendedAction: string;
  language: LanguageCode;
  aiEngine: string;
  isDemo: boolean;
  districtCode: string;
  districtName: string;
  jurisdictionLevel: 'village' | 'mandal' | 'municipal' | 'district';
  mandalOrMunicipality: string;
  ward: string;
  responsibleOffice: string;
  submissionChannel: 'portal' | 'email' | 'manual';
  portalUrl: string;
  helpline: string;
  contactVerificationStatus: 'VERIFIED' | 'UNVERIFIED';
  evidenceSource: EvidenceSource;
  photoHash: string;
  gpsLat: number | null;
  gpsLng: number | null;
  gpsAccuracy: number | null;
  fraudRiskScore: number;
  duplicateOfCode: string;
  routing: OfficialRoutingResult;
  deduplicated?: boolean;
}> {
  return fetchJsonWithTimeout(
    '/api/complaints/prepare',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    10000,
  );
}
