import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import {
  AP_26_DISTRICTS,
  AP_COMPLAINT_CATEGORIES,
  CATEGORY_DEFAULT_DEPT,
  LEGACY_TO_AP_CATEGORY,
  VERIFIED_OFFICIAL_CONTACTS,
  buildManualSubmissionPacketText,
  isSafeOfficialHttpsUrl,
  normalizeCategory,
  resolveOfficialRoute,
  type APComplaintCategory,
  type OfficialContactRecord,
} from './src/data/apRoutingDatabase';

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

// Security & cache headers on /api
app.use('/api', (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        const allowedHosts = host.split(',').map((h) => h.trim());
        if (!allowedHosts.includes(originHost) && !originHost.startsWith('localhost') && !originHost.startsWith('127.0.0.1')) {
          res.status(403).json({ error: 'Forbidden origin' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Invalid origin header' });
        return;
      }
    }
  }
  next();
});

const VALID_CATEGORIES = [...AP_COMPLAINT_CATEGORIES, ...Object.keys(LEGACY_TO_AP_CATEGORY)];
const VALID_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
const VALID_LANGUAGES = ['en', 'te', 'hi'];

const SARVAM_LANG_MAP: Record<string, string> = {
  en: 'en-IN',
  te: 'te-IN',
  hi: 'hi-IN',
};

const RECOMMENDED_ACTIONS: Record<APComplaintCategory, string> = {
  'Drainage and sewage': 'Dispatch desilting jetting vehicle to clear blocked drainage line and sanitize overflow.',
  'Drinking water supply': 'Dispatch water-works plumbing & valve inspection crew to repair leak and verify potable supply.',
  'Electricity and streetlights': 'Alert regional DISCOM fault crew (1912) / municipal electrical van for line or luminaire repair.',
  'Garbage collection and sanitation': 'Schedule waste collection compactor truck and sanitize affected collection point.',
  'Road damage and potholes': 'Place warning barricades and schedule hot-mix road patching and resurfacing.',
  'Public health and sanitation': 'Notify municipal health officer for fogging, anti-larval spray, and public health inspection.',
  'Environmental pollution': 'Escalate to Andhra Pradesh Pollution Control Board (APPCB) field engineer for inspection.',
  'Public infrastructure': 'Inspect damaged public asset and schedule civil repair work order.',
  'Rural development': 'Route to Mandal Parishad / Gram Panchayat secretariat for rural infrastructure resolution.',
  'Other civic complaints': 'Log under District Collectorate MeeKosam PGRS (1100) for department assignment.',
};

// Bounded TTL cache helper (zero external dependency, low memory footprint)
class TtlCache<V> {
  private map = new Map<string, { value: V; expiresAt: number }>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries: number, ttlMs: number) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    while (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
      else break;
    }
    this.map.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }
}

interface TtsCacheValue {
  audioBase64: string;
  mimeType: string;
  provider: string;
}

const classifyCache = new TtlCache<Record<string, unknown>>(120, 5 * 60 * 1000);
const ttsCache = new TtlCache<TtsCacheValue>(100, 24 * 60 * 60 * 1000);
const prepareIdempotencyCache = new TtlCache<Record<string, unknown>>(200, 3 * 60 * 1000);

// Circuit breakers
let geminiTtsCooldownUntil = 0;
let geminiTtsCooldownReason: 'rate_limit' | 'timeout' | null = null;
let geminiTranscribeCooldownUntil = 0;
let sarvamAuthCooldownUntil = 0;
let sarvamAuthInvalid = false;
let xaiAuthCooldownUntil = 0;
let xaiAuthInvalid = false;

interface MetricBucket {
  count: number;
  cacheHits: number;
  errors: number;
  totalMs: number;
  lastMs: number;
}

const perfMetrics: Record<'classification' | 'stt' | 'translation' | 'tts', MetricBucket> = {
  classification: { count: 0, cacheHits: 0, errors: 0, totalMs: 0, lastMs: 0 },
  stt: { count: 0, cacheHits: 0, errors: 0, totalMs: 0, lastMs: 0 },
  translation: { count: 0, cacheHits: 0, errors: 0, totalMs: 0, lastMs: 0 },
  tts: { count: 0, cacheHits: 0, errors: 0, totalMs: 0, lastMs: 0 },
};

function recordMetric(key: keyof typeof perfMetrics, ms: number, opts?: { cacheHit?: boolean; error?: boolean }) {
  const b = perfMetrics[key];
  b.count += 1;
  b.totalMs += ms;
  b.lastMs = ms;
  if (opts?.cacheHit) b.cacheHits += 1;
  if (opts?.error) b.errors += 1;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`TIMEOUT:${label}`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function withTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const isTransient = /\b(500|502|503|504|ECONNRESET|ETIMEDOUT|fetch failed)\b/i.test(raw);
    if (!isTransient) throw err;
    await new Promise((r) => setTimeout(r, 250));
    return await fn();
  }
}

// Local fast-path for greetings, thanks/courtesy, help requests & pure noise
const LOCAL_GREETING_EN = /^(hi+|hlo+|hello+|hey+|helo+|yo|good\s*(morning|afternoon|evening|night|day)|greetings|namaste|namaskaram|vanakkam|how\s+are\s+you(\s+doing)?|what'?s\s+up)[\s!.?,]*$/i;
const LOCAL_GREETING_TE = /^(నమస్కారం|నమస్తే|హలో|హాయ్|హాయి|శుభోదయం|శుభ\s*సాయంత్రం|వందనాలు)[\s!.?,]*$/i;
const LOCAL_GREETING_HI = /^(नमस्ते|नमस्कार|हैलो|हेलो|हाय|प्रणाम|सुप्रभात|शुभ\s*संध्या|राम\s*राम|कैसे\s*हैं)[\s!.?,]*$/i;
const LOCAL_THANKS_EN = /^(thank\s*you(\s+so\s+much|\s+very\s+much)?|thanks(\s+a\s+lot)?|ty|thx|ok|okay|got\s+it|bye|goodbye|see\s+you|nice|cool|great|fine|test|testing)[\s!.?,]*$/i;
const LOCAL_THANKS_TE = /^(ధన్యవాదాలు|ధన్యవాదములు|థాంక్స్|థాంక్యూ|సరే|ఓకే|బై)[\s!.?,]*$/i;
const LOCAL_THANKS_HI = /^(धन्यवाद|शुक्रिया|थैंक\s*यू|थैंक्स|ठीक\s*है|ओके|बाय|अलविदा)[\s!.?,]*$/i;
const LOCAL_HELP_EN = /^(help|help\s+me|i\s+need\s+help|need\s+help|please\s+help|can\s+you\s+help(\s+me)?|assist\s+me)[\s!.?,]*$/i;
const LOCAL_HELP_TE = /^(సహాయం|సహాయం\s+కావాలి|నాకు\s+సహాయం\s+కావాలి|హెల్ప్)[\s!.?,]*$/i;
const LOCAL_HELP_HI = /^(मदद|मदद\s+चाहिए|मुझे\s+मदद\s+चाहिए|सहायता|सहायता\s+चाहिए)[\s!.?,]*$/i;

function matchServerFastPath(message: string, preferredLanguage: string, phase: string): Record<string, unknown> | null {
  const clean = message.trim();
  const detectedLang = /[\u0C00-\u0C7F]/.test(clean)
    ? 'te'
    : /[\u0900-\u097F]/.test(clean)
    ? 'hi'
    : preferredLanguage;

  const greetingReplies: Record<string, string> = {
    en: 'Hello! Welcome to JANASETU AI. Describe your civic problem in Andhra Pradesh and I will route it to the verified department.',
    te: 'నమస్కారం! JANASETU AI కు స్వాగతం. మీరు ఏ ప్రజా సమస్యను నివేదించాలనుకుంటున్నారో చెప్పండి.',
    hi: 'नमस्ते! JANASETU AI में आपका स्वागत है। आप कौन-सी नागरिक समस्या दर्ज कराना चाहते हैं?',
  };
  const helpReplies: Record<string, string> = {
    en: 'I can classify drainage, drinking water, electricity/streetlights, garbage, road damage, public health, pollution, infrastructure, and rural issues across all 26 Andhra Pradesh districts.',
    te: 'డ్రైనేజీ, తాగునీరు, విద్యుత్, వీధి దీపాలు, చెత్త, రోడ్లు, ప్రజారోగ్యం, కాలుష్యం మరియు గ్రామీణ సమస్యలను 26 జిల్లాల అధికారులకు దారి చూపిస్తాను.',
    hi: 'मैं आंध्र प्रदेश के सभी 26 जिलों में नाली, पानी, बिजली, कचरा, सड़क, स्वास्थ्य, प्रदूषण और ग्रामीण समस्याओं को सही विभाग तक पहुँचा सकता हूँ।',
  };
  const unclearReplies: Record<string, string> = {
    en: 'I could not understand that message. Please describe your actual civic problem and location.',
    te: 'ఆ సందేశం నాకు అర్థం కాలేదు. దయచేసి మీ ప్రజా సమస్యను స్పష్టంగా చెప్పండి.',
    hi: 'मुझे यह संदेश समझ नहीं आया। कृपया अपनी वास्तविक नागरिक समस्या स्पष्ट रूप से बताएं।',
  };

  const thanksReplies: Record<string, string> = {
    en: 'You are welcome! Whenever you need to report a civic issue, please describe the problem and location.',
    te: 'ధన్యవాదాలు! ఏదైనా ప్రజా సమస్యను నివేదించాలంటే సమస్య మరియు ప్రాంతాన్ని వివరించండి.',
    hi: 'धन्यवाद! जब भी आपको कोई नागरिक समस्या दर्ज करनी हो, कृपया समस्या और स्थान बताएं।',
  };

  if (LOCAL_GREETING_EN.test(clean) || LOCAL_GREETING_TE.test(clean) || LOCAL_GREETING_HI.test(clean)) {
    const lang = LOCAL_GREETING_TE.test(clean) ? 'te' : LOCAL_GREETING_HI.test(clean) ? 'hi' : detectedLang;
    return {
      intent: 'greeting',
      isValidCivicIssue: false,
      needsClarification: false,
      needsLocation: false,
      category: null,
      department: null,
      priority: null,
      confidence: 1,
      detectedLanguage: lang,
      extractedLocation: null,
      extractedDistrict: null,
      extractedMandal: null,
      extractedWard: null,
      summary: null,
      recommendedAction: null,
      reply: greetingReplies[lang],
      aiEngine: 'Instant Reply (Local)',
      isLocalFastPath: true,
    };
  }

  if (LOCAL_THANKS_EN.test(clean) || LOCAL_THANKS_TE.test(clean) || LOCAL_THANKS_HI.test(clean)) {
    const lang = LOCAL_THANKS_TE.test(clean) ? 'te' : LOCAL_THANKS_HI.test(clean) ? 'hi' : detectedLang;
    return {
      intent: 'greeting',
      isValidCivicIssue: false,
      needsClarification: false,
      needsLocation: false,
      category: null,
      department: null,
      priority: null,
      confidence: 1,
      detectedLanguage: lang,
      extractedLocation: null,
      extractedDistrict: null,
      extractedMandal: null,
      extractedWard: null,
      summary: null,
      recommendedAction: null,
      reply: thanksReplies[lang] || thanksReplies.en,
      aiEngine: 'Instant Reply (Local)',
      isLocalFastPath: true,
    };
  }

  if (phase === 'awaiting_issue') {
    if (LOCAL_HELP_EN.test(clean) || LOCAL_HELP_TE.test(clean) || LOCAL_HELP_HI.test(clean)) {
      return {
        intent: 'help_request',
        isValidCivicIssue: false,
        needsClarification: true,
        needsLocation: false,
        category: null,
        department: null,
        priority: null,
        confidence: 1,
        detectedLanguage: detectedLang,
        extractedLocation: null,
        extractedDistrict: null,
        extractedMandal: null,
        extractedWard: null,
        summary: null,
        recommendedAction: null,
        reply: helpReplies[detectedLang],
        aiEngine: 'Instant Reply (Local)',
        isLocalFastPath: true,
      };
    }
    if (/^[\s\d\p{P}\p{S}]+$/u.test(clean) || /^(.)\1{2,}$/u.test(clean)) {
      return {
        intent: 'unclear',
        isValidCivicIssue: false,
        needsClarification: true,
        needsLocation: false,
        category: null,
        department: null,
        priority: null,
        confidence: 0.99,
        detectedLanguage: detectedLang,
        extractedLocation: null,
        extractedDistrict: null,
        extractedMandal: null,
        extractedWard: null,
        summary: null,
        recommendedAction: null,
        reply: unclearReplies[detectedLang],
        aiEngine: 'Instant Reply (Local)',
        isLocalFastPath: true,
      };
    }
  }

  return null;
}

// Secret helpers (strictly server-side process.env)
function cleanEnvKey(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '').trim();
  return cleaned.length > 0 && !/^MY_.*_KEY$/.test(cleaned) ? cleaned : null;
}

function getGeminiClient() {
  const apiKey = cleanEnvKey(process.env.GEMINI_API_KEY);
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getGeminiAudioClient() {
  const apiKey = cleanEnvKey(process.env.GEMINI_API_KEY);
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const ai = getGeminiClient();
const audioAi = getGeminiAudioClient();

const getSarvamApiKey = () => cleanEnvKey(process.env.SARVAM_API_KEY);
const isSarvamConfigured = () => getSarvamApiKey() !== null;
const isSarvamUsable = () => isSarvamConfigured() && Date.now() >= sarvamAuthCooldownUntil;

const getXaiApiKey = () => cleanEnvKey(process.env.XAI_API_KEY);
const getXaiModel = () => cleanEnvKey(process.env.XAI_MODEL) || 'grok-3-mini';
const isXaiConfigured = () => getXaiApiKey() !== null;
const isXaiUsable = () => isXaiConfigured() && Date.now() >= xaiAuthCooldownUntil;

const getResendApiKey = () => cleanEnvKey(process.env.RESEND_API_KEY);
const getEmailFrom = () => cleanEnvKey(process.env.EMAIL_FROM);
const isEmailServiceConfigured = () => Boolean(getResendApiKey() && getEmailFrom());

const isGeminiConfigured = () => cleanEnvKey(process.env.GEMINI_API_KEY) !== null;

function noteSarvamAuthFailure(status: number, service: string): void {
  if (status === 401 || status === 403) {
    sarvamAuthInvalid = true;
    sarvamAuthCooldownUntil = Date.now() + 5 * 60 * 1000;
    console.warn(`Sarvam ${service} returned HTTP ${status}; pausing Sarvam calls for 5m.`);
  }
}

function noteSarvamSuccess(): void {
  sarvamAuthInvalid = false;
  sarvamAuthCooldownUntil = 0;
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getGeminiErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.startsWith('TIMEOUT:')) {
    return { status: 504, message: 'The AI service is responding slowly right now. Please try again in a moment.' };
  }
  if (/API_KEY_INVALID|400/.test(raw)) {
    return { status: 400, message: 'Invalid AI API key. Check Settings > Secrets.' };
  }
  if (/PERMISSION_DENIED|403/.test(raw)) {
    return { status: 403, message: 'AI API permission denied. Check Settings > Secrets.' };
  }
  if (/RESOURCE_EXHAUSTED|429/.test(raw)) {
    return { status: 429, message: 'AI service is temporarily busy (rate limit reached). Please wait a few seconds and retry.' };
  }
  return { status: 502, message: 'Upstream AI service returned an error. Please try again.' };
}

// ---------------------------------------------------------------------------
// 1. Integration Health & Performance Metrics
// ---------------------------------------------------------------------------
app.get('/api/health/integrations', (_req: Request, res: Response) => {
  const gemini = isGeminiConfigured();
  const xai = isXaiConfigured();
  const xaiActive = xai && !xaiAuthInvalid;
  const sarvam = isSarvamConfigured();
  const sarvamActive = sarvam && !sarvamAuthInvalid;
  const emailConfigured = isEmailServiceConfigured();

  const summarize = (b: MetricBucket) => ({
    count: b.count,
    cacheHits: b.cacheHits,
    errors: b.errors,
    avgMs: b.count > 0 ? Math.round(b.totalMs / b.count) : 0,
    lastMs: b.lastMs,
  });

  res.json({
    geminiConfigured: gemini,
    xaiConfigured: xai,
    xaiAuthValid: xai ? !xaiAuthInvalid : false,
    sarvamConfigured: sarvam,
    sarvamAuthValid: sarvam ? !sarvamAuthInvalid : false,
    emailServiceConfigured: emailConfigured,
    governmentPortalConnected: false,
    classificationEngine: gemini
      ? 'Gemini (gemini-3.5-flash-lite)'
      : xaiActive
      ? `xAI (${getXaiModel()})`
      : 'Unavailable (configure GEMINI_API_KEY or XAI_API_KEY)',
    xaiEngine: xaiActive
      ? `xAI (${getXaiModel()})`
      : xai
      ? 'XAI_API_KEY rejected (paused 5m)'
      : 'Optional XAI_API_KEY not configured',
    sttEngine: sarvamActive
      ? 'Sarvam AI (saaras:v4)'
      : gemini
      ? Date.now() < geminiTranscribeCooldownUntil
        ? 'Gemini Audio (gemini-3.5-flash-lite)'
        : 'Gemini Audio (gemini-3.5-transcribe)'
      : 'Browser SpeechRecognition fallback',
    ttsEngine: sarvamActive
      ? 'Sarvam AI (bulbul:v3)'
      : gemini
      ? 'Gemini TTS (gemini-3.8-flash-lite-tts)'
      : 'Browser SpeechSynthesis fallback',
    translationEngine: sarvamActive
      ? 'Sarvam AI (mayura:v1)'
      : gemini
      ? 'Gemini (gemini-3.5-flash-lite)'
      : 'Unavailable',
    emailEngine: emailConfigured
      ? 'Resend API (verified official emails only)'
      : 'Not configured (RESEND_API_KEY & EMAIL_FROM required)',
    apDistrictsCount: AP_26_DISTRICTS.length,
    verifiedContactsCount: VERIFIED_OFFICIAL_CONTACTS.filter((c) => c.verificationStatus === 'VERIFIED' && c.active).length,
    timings: {
      classification: summarize(perfMetrics.classification),
      stt: summarize(perfMetrics.stt),
      translation: summarize(perfMetrics.translation),
      tts: summarize(perfMetrics.tts),
    },
  });
});

// ---------------------------------------------------------------------------
// 2. Smart Official Routing Database & Self-Test Endpoints
// ---------------------------------------------------------------------------
app.get('/api/routing/database', (_req: Request, res: Response) => {
  const verifiedDistrictLevel = new Set(
    VERIFIED_OFFICIAL_CONTACTS.filter((c) => c.districtCode !== 'STATE' && c.verificationStatus === 'VERIFIED' && c.active).map(
      (c) => c.districtCode,
    ),
  );
  res.json({
    categories: AP_COMPLAINT_CATEGORIES,
    categoryDepartments: CATEGORY_DEFAULT_DEPT,
    districts: AP_26_DISTRICTS,
    verifiedContacts: VERIFIED_OFFICIAL_CONTACTS,
    coverage: {
      totalDistricts: AP_26_DISTRICTS.length,
      districtsWithDirectVerifiedUlb: verifiedDistrictLevel.size,
      districtsUsingStateVerifiedFallback: AP_26_DISTRICTS.length - verifiedDistrictLevel.size,
    },
  });
});

app.post('/api/routing/resolve', (req: Request, res: Response) => {
  const categoryRaw = sanitizeText(req.body?.category, 100) || 'Other civic complaints';
  const locationText = sanitizeText(req.body?.location, 300);
  const districtCode = sanitizeText(req.body?.districtCode, 20) || undefined;
  const mandal = sanitizeText(req.body?.mandal, 120) || undefined;
  const ward = sanitizeText(req.body?.ward, 20) || undefined;
  const gpsLat = typeof req.body?.gpsLat === 'number' && Number.isFinite(req.body.gpsLat) ? req.body.gpsLat : null;
  const gpsLng = typeof req.body?.gpsLng === 'number' && Number.isFinite(req.body.gpsLng) ? req.body.gpsLng : null;

  const customContacts: OfficialContactRecord[] = Array.isArray(req.body?.customContacts)
    ? req.body.customContacts
        .slice(0, 200)
        .filter(
          (c: unknown): c is OfficialContactRecord =>
            typeof c === 'object' && c !== null && typeof (c as OfficialContactRecord).id === 'string',
        )
    : [];

  const mergedContacts = [...customContacts, ...VERIFIED_OFFICIAL_CONTACTS];
  const routing = resolveOfficialRoute({
    category: categoryRaw,
    locationText,
    districtCode,
    mandal,
    ward,
    gpsLat,
    gpsLng,
    contacts: mergedContacts,
  });

  res.json({ routing, category: normalizeCategory(categoryRaw) });
});

app.get('/api/routing/test-suite', (_req: Request, res: Response) => {
  const cases: { id: string; city: string; location: string; category: APComplaintCategory; expectedDistrict: string }[] = [
    { id: 'T1', city: 'Visakhapatnam', location: 'MVP Colony, Ward 18, Visakhapatnam', category: 'Drainage and sewage', expectedDistrict: 'AP-VSP' },
    { id: 'T2', city: 'Visakhapatnam', location: 'Gajuwaka Main Road, Visakhapatnam', category: 'Electricity and streetlights', expectedDistrict: 'AP-VSP' },
    { id: 'T3', city: 'Vijayawada', location: 'Benz Circle, Vijayawada, NTR', category: 'Drinking water supply', expectedDistrict: 'AP-NTR' },
    { id: 'T4', city: 'Vijayawada', location: 'Patamata High Road, Vijayawada', category: 'Road damage and potholes', expectedDistrict: 'AP-NTR' },
    { id: 'T5', city: 'Guntur', location: 'Brodipet 4th Lane, Guntur', category: 'Drainage and sewage', expectedDistrict: 'AP-GNT' },
    { id: 'T6', city: 'Guntur', location: 'Lakshmipuram Main Road, Guntur', category: 'Electricity and streetlights', expectedDistrict: 'AP-GNT' },
    { id: 'T7', city: 'Tirupati', location: 'Tirupati Urban, Ward 12', category: 'Drinking water supply', expectedDistrict: 'AP-TPT' },
    { id: 'T8', city: 'Tirupati', location: 'Renigunta Road, Tirupati', category: 'Electricity and streetlights', expectedDistrict: 'AP-TPT' },
    { id: 'T9', city: 'Kakinada', location: 'Bhanugudi Junction, Kakinada', category: 'Road damage and potholes', expectedDistrict: 'AP-KKD' },
    { id: 'T10', city: 'Anantapur', location: 'Anantapur Urban, Clock Tower Road', category: 'Drainage and sewage', expectedDistrict: 'AP-ATP' },
    { id: 'T11', city: 'Anantapur', location: 'Ananthapuramu rural village borewell issue', category: 'Drinking water supply', expectedDistrict: 'AP-ATP' },
  ];

  // Inject an intentionally UNVERIFIED contact to prove it is strictly excluded from auto-forwarding
  const poisonUnverifiedContact: OfficialContactRecord = {
    id: 'test_unverified_vsp',
    districtCode: 'AP-VSP',
    districtName: 'Visakhapatnam',
    jurisdictionLevel: 'municipal',
    mandalOrMunicipality: 'GVMC',
    ward: '18',
    department: 'Unverified Test Department',
    categories: ['Drainage and sewage'],
    officeName: 'UNVERIFIED TEST CONTACT (MUST BE BLOCKED)',
    officerDesignation: 'Test Only',
    officialEmail: 'unverified-test@invalid.example',
    officialPhone: '',
    helpline: '',
    grievancePortalUrl: 'https://www.gvmc.gov.in/',
    submissionMethod: 'email',
    sourceUrl: '',
    lastVerifiedDate: '',
    verificationStatus: 'UNVERIFIED',
    active: true,
  };

  const results = cases.map((tc) => {
    const r = resolveOfficialRoute({
      category: tc.category,
      locationText: tc.location,
      contacts: [poisonUnverifiedContact, ...VERIFIED_OFFICIAL_CONTACTS],
    });
    const unverifiedBlocked =
      r.verificationStatus === 'VERIFIED' &&
      !r.responsibleOffice.includes('UNVERIFIED') &&
      r.officialEmail !== 'unverified-test@invalid.example';
    const districtOk = r.districtCode === tc.expectedDistrict;
    const portalOk = isSafeOfficialHttpsUrl(r.portalUrl);
    const passed = districtOk && unverifiedBlocked && portalOk;
    return {
      testId: tc.id,
      city: tc.city,
      category: tc.category,
      expectedDistrictCode: tc.expectedDistrict,
      actualDistrictCode: r.districtCode,
      actualDistrictName: r.districtName,
      department: r.department,
      responsibleOffice: r.responsibleOffice,
      portalUrl: r.portalUrl,
      verificationStatus: r.verificationStatus,
      excludedUnverifiedCount: r.excludedUnverifiedCount,
      autoForwardEligible: r.autoForwardEligible,
      passed,
      notes: passed
        ? tc.id === 'T1'
          ? 'Passed & strictly skipped injected UNVERIFIED contact.'
          : 'Routed to verified official channel.'
        : `Check failed (districtOk=${districtOk}, unverifiedBlocked=${unverifiedBlocked}, portalOk=${portalOk})`,
    };
  });

  res.json({
    total: results.length,
    passed: results.filter((x) => x.passed).length,
    failed: results.filter((x) => !x.passed).length,
    allPassed: results.every((x) => x.passed),
    executedAt: new Date().toISOString(),
    results,
  });
});

// ---------------------------------------------------------------------------
// 3. AI Complaint Classification (Gemini + xAI Grok + Smart Routing)
// ---------------------------------------------------------------------------
const CLASSIFICATION_SCHEMA = {
  type: 'object',
  properties: {
    intent: {
      type: 'string',
      enum: ['greeting', 'help_request', 'civic_complaint', 'location_only', 'correction', 'unclear', 'irrelevant'],
    },
    isValidCivicIssue: { type: 'boolean' },
    needsClarification: { type: 'boolean' },
    needsLocation: { type: 'boolean' },
    category: {
      type: 'string',
      enum: ['', ...AP_COMPLAINT_CATEGORIES],
    },
    department: { type: 'string' },
    priority: {
      type: 'string',
      enum: ['', ...VALID_PRIORITIES],
    },
    confidence: { type: 'number' },
    detectedLanguage: {
      type: 'string',
      enum: ['en', 'te', 'hi'],
    },
    extractedLocation: { type: 'string' },
    extractedDistrict: { type: 'string' },
    extractedMandal: { type: 'string' },
    extractedWard: { type: 'string' },
    summary: { type: 'string' },
    recommendedAction: { type: 'string' },
    reply: { type: 'string' },
  },
  required: [
    'intent',
    'isValidCivicIssue',
    'needsClarification',
    'needsLocation',
    'category',
    'department',
    'priority',
    'confidence',
    'detectedLanguage',
    'extractedLocation',
    'extractedDistrict',
    'extractedMandal',
    'extractedWard',
    'summary',
    'recommendedAction',
    'reply',
  ],
};

const COMPACT_SYSTEM_INSTRUCTION = `You are JANASETU AI, an Andhra Pradesh civic grievance classifier for English(en), Telugu(te), Hindi(hi).
Return STRICT JSON matching the requested schema.
Rules:
- Understand the ACTUAL SEMANTIC MEANING of the message — never guess from isolated keywords.
- NEVER default greetings, courtesy, vague, or off-topic text to any complaint category (especially NEVER default to water supply).
- Greetings/courtesy ("hi","hello","good morning","thank you","thanks","how are you","namaste","నమస్కారం","ధన్యవాదాలు","नमस्ते","धन्यवाद"): intent="greeting", isValidCivicIssue=false, category="".
- Help requests: intent="help_request", isValidCivicIssue=false, needsClarification=true, category="".
- Unclear/irrelevant/ambiguous messages: intent="unclear" or "irrelevant", isValidCivicIssue=false, needsClarification=true, category="", politely ask the citizen to explain the civic issue clearly.
- Valid categories ONLY (exact English string from these 10):
  1. "Drainage and sewage" (e.g., overflowing sewage, blocked drain, manhole leak, foul drain water)
  2. "Drinking water supply" (e.g., no water in taps, contaminated drinking water, water pipe burst/leakage)
  3. "Electricity and streetlights" (e.g., streetlights not working, power cut, transformer sparking, dangling wire)
  4. "Garbage collection and sanitation" (e.g., garbage not collected, overflowing bins, illegal dumping)
  5. "Road damage and potholes" (e.g., large potholes, broken/eroded road, caved-in pavement)
  6. "Public health and sanitation" (e.g., mosquito breeding, dengue risk, stagnant unclean public space, dead animal)
  7. "Environmental pollution" (e.g., industrial smoke, toxic waste, water/air/noise pollution)
  8. "Public infrastructure" (e.g., damaged bus shelter, broken footbridge, public park/building damage)
  9. "Rural development" (e.g., panchayat borewell/handpump/rural road/village sanitation issue)
  10. "Other civic complaints" (only genuine civic issues that do not fit 1–9)
- Priority: Critical (imminent danger/sparking wire/open manhole/hospital/school), High (no water supply/water leak/sewage overflow/major road hazard/power cut), Medium (garbage not collected/streetlight out/potholes), Low (minor upkeep).
- Extract Andhra Pradesh location details if present: extractedLocation (full text), extractedDistrict (one of the 26 AP districts if identifiable), extractedMandal (mandal/municipality/area), extractedWard (numeric ward if mentioned).
- If phase="awaiting_location" and user gives a place/area/district/ward, set intent="location_only", preserve existingCategory, fill extractedLocation, needsLocation=false, isValidCivicIssue=true.
- If valid issue has no location, set needsLocation=true and politely ask for exact district/mandal/area/landmark.
- Reply in user's language (en/te/hi), 1-2 short voice-friendly sentences.`;

async function callXaiClassify(prompt: string): Promise<Record<string, unknown>> {
  const key = getXaiApiKey();
  if (!key) throw new Error('XAI_API_KEY not configured');
  const model = getXaiModel();

  const res = await fetchWithTimeout(
    'https://api.x.ai/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `${COMPACT_SYSTEM_INSTRUCTION}\nOutput ONLY a single JSON object with keys: intent, isValidCivicIssue, needsClarification, needsLocation, category, department, priority, confidence, detectedLanguage, extractedLocation, extractedDistrict, extractedMandal, extractedWard, summary, recommendedAction, reply.`,
          },
          { role: 'user', content: prompt },
        ],
      }),
    },
    10000,
  );

  if (res.status === 401 || res.status === 403) {
    xaiAuthInvalid = true;
    xaiAuthCooldownUntil = Date.now() + 5 * 60 * 1000;
    throw new Error(`PERMISSION_DENIED: xAI HTTP ${res.status}`);
  }
  if (res.status === 429) {
    throw new Error('RESOURCE_EXHAUSTED: xAI rate limit');
  }
  if (!res.ok) {
    throw new Error(`xAI HTTP ${res.status}`);
  }

  xaiAuthInvalid = false;
  xaiAuthCooldownUntil = 0;
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const raw = data.choices?.[0]?.message?.content?.trim();
  if (!raw) throw new Error('xAI returned empty output');
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
  return JSON.parse(cleaned) as Record<string, unknown>;
}

async function callGeminiClassify(prompt: string): Promise<Record<string, unknown>> {
  if (!ai || !isGeminiConfigured()) throw new Error('GEMINI_API_KEY not configured');
  const interaction = await withTransientRetry(() =>
    withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction: COMPACT_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: CLASSIFICATION_SCHEMA,
        },
        store: false,
      }),
      9500,
      'classification',
    ),
  );
  const rawText = interaction.output_text?.trim();
  if (!rawText) throw new Error('Gemini returned empty output');
  return JSON.parse(rawText) as Record<string, unknown>;
}

app.post('/api/ai/classify', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const message = sanitizeText(req.body?.message, 1200);
    if (!message) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }

    const preferredLanguage = VALID_LANGUAGES.includes(req.body?.language) ? req.body.language : 'en';
    const providerChoice = ['auto', 'gemini', 'xai'].includes(req.body?.provider) ? req.body.provider : 'auto';
    const currentPhase = sanitizeText(req.body?.phase, 40) || 'awaiting_issue';
    const existingIssue = sanitizeText(req.body?.existingIssue, 600);
    const existingCategory = VALID_CATEGORIES.includes(req.body?.existingCategory) ? normalizeCategory(req.body.existingCategory) : '';
    const existingLocation = sanitizeText(req.body?.existingLocation, 240);
    const gpsLat = typeof req.body?.gpsLat === 'number' && Number.isFinite(req.body.gpsLat) ? req.body.gpsLat : null;
    const gpsLng = typeof req.body?.gpsLng === 'number' && Number.isFinite(req.body.gpsLng) ? req.body.gpsLng : null;

    // 1. Local fast-path
    const fast = matchServerFastPath(message, preferredLanguage, currentPhase);
    if (fast) {
      const latencyMs = Date.now() - startedAt;
      recordMetric('classification', latencyMs, { cacheHit: true });
      res.json({ ...fast, latencyMs, cached: true });
      return;
    }

    // 2. Short-TTL cache
    const cacheKey = `${providerChoice}|${currentPhase}|${preferredLanguage}|${existingCategory}|${existingLocation}|${message.toLowerCase()}`;
    const cachedResult = classifyCache.get(cacheKey);
    if (cachedResult) {
      const latencyMs = Date.now() - startedAt;
      recordMetric('classification', latencyMs, { cacheHit: true });
      res.json({ ...cachedResult, latencyMs, cached: true });
      return;
    }

    const historyRaw =
      currentPhase !== 'awaiting_issue' && Array.isArray(req.body?.history) ? req.body.history.slice(-4) : [];
    const historyText = historyRaw
      .map((item: { sender?: unknown; text?: unknown }) => {
        const who = item?.sender === 'citizen' ? 'C' : 'A';
        return `${who}: ${sanitizeText(item?.text, 220)}`;
      })
      .join('\n');

    const contextLine =
      currentPhase === 'awaiting_issue'
        ? `lang=${preferredLanguage}, phase=awaiting_issue`
        : `lang=${preferredLanguage}, phase=${currentPhase}, prevIssue="${existingIssue}", prevCat="${existingCategory}", prevLoc="${existingLocation}"`;

    const prompt = `${contextLine}${historyText ? `\n${historyText}` : ''}\nMessage: "${message}"`;

    let parsed: Record<string, unknown> | null = null;
    let usedEngine = '';

    const tryGemini = async () => {
      parsed = await callGeminiClassify(prompt);
      usedEngine = 'Gemini (gemini-3.5-flash-lite)';
    };
    const tryXai = async () => {
      parsed = await callXaiClassify(prompt);
      usedEngine = `xAI (${getXaiModel()})`;
    };

    if (providerChoice === 'xai' && isXaiUsable()) {
      try {
        await tryXai();
      } catch (err) {
        if (isGeminiConfigured()) {
          console.warn('xAI classify failed, falling back to Gemini:', err);
          await tryGemini();
          usedEngine += ' (xAI fallback)';
        } else {
          throw err;
        }
      }
    } else if (providerChoice === 'gemini' && isGeminiConfigured()) {
      try {
        await tryGemini();
      } catch (err) {
        if (isXaiUsable()) {
          console.warn('Gemini classify failed, falling back to xAI:', err);
          await tryXai();
          usedEngine += ' (Gemini fallback)';
        } else {
          throw err;
        }
      }
    } else {
      // Auto mode: Gemini -> xAI fallback (or xAI if only xAI is configured)
      if (isGeminiConfigured()) {
        try {
          await tryGemini();
        } catch (err) {
          if (isXaiUsable()) {
            console.warn('Gemini classify failed in auto mode, using xAI:', err);
            await tryXai();
            usedEngine += ' (auto fallback)';
          } else {
            throw err;
          }
        }
      } else if (isXaiUsable()) {
        await tryXai();
      } else {
        res.status(503).json({
          error: 'No AI API key configured. Add GEMINI_API_KEY or XAI_API_KEY in Settings > Secrets.',
        });
        return;
      }
    }

    if (!parsed) {
      res.status(502).json({ error: 'AI returned an empty response.' });
      return;
    }

    const p = parsed as Record<string, unknown>;
    const intent = typeof p.intent === 'string' ? p.intent : 'unclear';
    const rawCat = typeof p.category === 'string' ? p.category : '';
    const isCivic =
      Boolean(p.isValidCivicIssue) &&
      !['greeting', 'help_request', 'unclear', 'irrelevant'].includes(intent) &&
      (rawCat.length > 0 || existingCategory.length > 0);

    const category = isCivic ? normalizeCategory(rawCat || existingCategory) : null;
    const rawPriority = typeof p.priority === 'string' ? p.priority : '';
    const priority = category && VALID_PRIORITIES.includes(rawPriority) ? rawPriority : category ? 'Medium' : null;
    const confidence =
      typeof p.confidence === 'number' && Number.isFinite(p.confidence)
        ? Math.max(0, Math.min(1, p.confidence))
        : 0;
    const detectedLanguage = VALID_LANGUAGES.includes(String(p.detectedLanguage))
      ? String(p.detectedLanguage)
      : preferredLanguage;

    const extractedLocation = sanitizeText(p.extractedLocation, 240) || (existingLocation || null);
    const extractedDistrict = sanitizeText(p.extractedDistrict, 120) || null;
    const extractedMandal = sanitizeText(p.extractedMandal, 120) || null;
    const extractedWard = sanitizeText(p.extractedWard, 20) || null;
    const needsLocation = isCivic ? !extractedLocation && Boolean(p.needsLocation ?? true) : false;

    const routing = category
      ? resolveOfficialRoute({
          category,
          locationText: [extractedLocation, extractedMandal, extractedDistrict, message].filter(Boolean).join(', '),
          mandal: extractedMandal || undefined,
          ward: extractedWard || undefined,
          gpsLat,
          gpsLng,
        })
      : undefined;

    const department = routing ? routing.department : category ? CATEGORY_DEFAULT_DEPT[category] : null;

    const payload = {
      intent,
      isValidCivicIssue: isCivic,
      needsClarification: Boolean(p.needsClarification),
      needsLocation,
      category,
      department,
      priority,
      confidence,
      detectedLanguage,
      extractedLocation,
      extractedDistrict: routing?.districtName || extractedDistrict,
      extractedMandal: routing?.mandalOrMunicipality || extractedMandal,
      extractedWard: routing?.ward || extractedWard,
      summary: isCivic ? sanitizeText(p.summary, 800) || null : null,
      recommendedAction: isCivic
        ? sanitizeText(p.recommendedAction, 500) || (category ? RECOMMENDED_ACTIONS[category] : null)
        : null,
      reply: sanitizeText(p.reply, 600) || 'Could you please describe the civic problem you want to report?',
      aiEngine: usedEngine,
      isLocalFastPath: false,
      routing,
    };

    classifyCache.set(cacheKey, payload);
    const latencyMs = Date.now() - startedAt;
    recordMetric('classification', latencyMs);
    res.json({ ...payload, latencyMs, cached: false });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    recordMetric('classification', latencyMs, { error: true });
    console.error('Classification error:', err);
    const mapped = getGeminiErrorMessage(err);
    res.status(mapped.status).json({ error: mapped.message, latencyMs });
  }
});

// ---------------------------------------------------------------------------
// 4. Multilingual Speech-to-Text (Sarvam AI -> Gemini fallback)
// ---------------------------------------------------------------------------
app.post('/api/voice/transcribe', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
    const mimeType = sanitizeText(req.body?.mimeType, 80) || 'audio/webm';
    const language = VALID_LANGUAGES.includes(req.body?.language) ? req.body.language : 'en';

    if (!audioBase64 || audioBase64.length > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'Valid audio recording is required.' });
      return;
    }

    const cleanBase64 = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
    const audioBuffer = Buffer.from(cleanBase64, 'base64');
    if (audioBuffer.length < 100) {
      res.status(400).json({ error: 'Audio recording appears too short. Please try speaking again.' });
      return;
    }

    const baseMime = (mimeType.split(';')[0] || '').trim().toLowerCase() || 'audio/webm';

    if (isSarvamUsable()) {
      const sarvamKey = getSarvamApiKey() as string;
      try {
        const formData = new FormData();
        const ext = baseMime.includes('mp4') || baseMime.includes('m4a')
          ? 'mp4'
          : baseMime.includes('ogg')
          ? 'ogg'
          : baseMime.includes('wav')
          ? 'wav'
          : baseMime.includes('mpeg') || baseMime.includes('mp3')
          ? 'mp3'
          : 'webm';
        const blob = new Blob([audioBuffer], { type: baseMime });
        formData.append('file', blob, `recording.${ext}`);
        formData.append('model', 'saaras:v4');
        formData.append('mode', 'transcribe');
        formData.append('language_code', SARVAM_LANG_MAP[language] || 'unknown');

        const sarvamRes = await fetchWithTimeout(
          'https://api.sarvam.ai/speech-to-text',
          {
            method: 'POST',
            headers: { 'api-subscription-key': sarvamKey },
            body: formData,
          },
          8000,
        );

        if (sarvamRes.ok) {
          noteSarvamSuccess();
          const data = (await sarvamRes.json()) as { transcript?: string; language_code?: string };
          const cleanTranscript = data.transcript?.trim() || '';
          const latencyMs = Date.now() - startedAt;
          if (!cleanTranscript) {
            recordMetric('stt', latencyMs, { error: true });
            res.status(422).json({
              error: 'Could not hear clear speech. Please speak closer to the mic or type your issue.',
              latencyMs,
            });
            return;
          }
          recordMetric('stt', latencyMs);
          res.json({
            transcript: cleanTranscript,
            provider: 'Sarvam AI (saaras:v4)',
            languageCode: data.language_code || SARVAM_LANG_MAP[language],
            latencyMs,
          });
          return;
        }
        const errBody = await sarvamRes.text().catch(() => '');
        console.warn(`Sarvam STT returned HTTP ${sarvamRes.status}:`, errBody.slice(0, 240));
        noteSarvamAuthFailure(sarvamRes.status, 'STT');
      } catch (sarvamErr) {
        console.warn('Sarvam STT unavailable, falling back to Gemini:', sarvamErr);
      }
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({ error: 'No speech-to-text API key configured on the server.' });
      return;
    }

    const langName = language === 'te' ? 'Telugu' : language === 'hi' ? 'Hindi' : 'English';
    let transcript = '';
    let usedProvider = '';

    // Try dedicated gemini-3.5-transcribe first when healthy (short timeout + cooldown circuit breaker)
    if (audioAi && Date.now() >= geminiTranscribeCooldownUntil) {
      try {
        const transcribeInteraction = await withTimeout(
          audioAi.interactions.create({
            model: 'gemini-3.5-transcribe',
            input: [
              { type: 'audio', data: cleanBase64, mime_type: baseMime },
              {
                type: 'text',
                text: `Transcribe accurately in ${langName}, Telugu, Hindi, or English. Output only the spoken words.`,
              },
            ],
            store: false,
          }),
          5500,
          'stt_transcribe',
        );
        transcript = transcribeInteraction.output_text?.trim() || '';
        usedProvider = 'Gemini Audio (gemini-3.5-transcribe)';
      } catch (transcribeErr) {
        const errMsg = transcribeErr instanceof Error ? transcribeErr.message : String(transcribeErr);
        console.warn('gemini-3.5-transcribe slow/failed, falling back to gemini-3.5-flash-lite:', errMsg);
        if (errMsg.startsWith('TIMEOUT:') || /429|RESOURCE_EXHAUSTED|503|504/i.test(errMsg)) {
          geminiTranscribeCooldownUntil = Date.now() + 10 * 60 * 1000;
        }
      }
    }

    // Fast multimodal audio fallback via gemini-3.5-flash-lite
    if (!transcript && ai) {
      const fastInteraction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: [
            { type: 'audio', data: cleanBase64, mime_type: baseMime },
            {
              type: 'text',
              text: `Transcribe the spoken words accurately in ${langName}, Telugu, Hindi, or English. Output only the spoken words. If there is only silence or no intelligible speech, output exactly: [NO_SPEECH]`,
            },
          ],
          generation_config: { thinking_level: 'minimal' },
          store: false,
        }),
        11000,
        'stt',
      );
      const rawText = fastInteraction.output_text?.trim() || '';
      transcript = rawText === '[NO_SPEECH]' ? '' : rawText.replace(/\[NO_SPEECH\]/g, '').trim();
      usedProvider = 'Gemini Audio (gemini-3.5-flash-lite)';
    }

    if (!transcript) {
      recordMetric('stt', Date.now() - startedAt, { error: true });
      res.status(422).json({ error: 'Could not hear clear speech. Please speak closer to the mic or type your issue.' });
      return;
    }

    const latencyMs = Date.now() - startedAt;
    recordMetric('stt', latencyMs);
    res.json({
      transcript,
      provider: usedProvider || 'Gemini Audio (gemini-3.5-flash-lite)',
      languageCode: SARVAM_LANG_MAP[language],
      latencyMs,
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    recordMetric('stt', latencyMs, { error: true });
    console.error('Transcribe error:', err);
    const mapped = getGeminiErrorMessage(err);
    res.status(mapped.status).json({ error: mapped.message, latencyMs });
  }
});

// ---------------------------------------------------------------------------
// 5. Translation (Sarvam AI -> Gemini fallback)
// ---------------------------------------------------------------------------
app.post('/api/voice/translate', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const text = sanitizeText(req.body?.text, 1500);
    const sourceLang = VALID_LANGUAGES.includes(req.body?.sourceLang) ? req.body.sourceLang : 'en';
    const targetLang = VALID_LANGUAGES.includes(req.body?.targetLang) ? req.body.targetLang : 'en';

    if (!text) {
      res.status(400).json({ error: 'Text is required for translation.' });
      return;
    }
    if (sourceLang === targetLang) {
      res.json({ translatedText: text, provider: 'none', latencyMs: 0 });
      return;
    }

    if (isSarvamUsable()) {
      const sarvamKey = getSarvamApiKey() as string;
      try {
        const sarvamRes = await fetchWithTimeout(
          'https://api.sarvam.ai/translate',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'api-subscription-key': sarvamKey,
            },
            body: JSON.stringify({
              input: text.slice(0, 1000),
              source_language_code: SARVAM_LANG_MAP[sourceLang],
              target_language_code: SARVAM_LANG_MAP[targetLang],
              model: 'mayura:v1',
            }),
          },
          8000,
        );
        if (sarvamRes.ok) {
          noteSarvamSuccess();
          const data = (await sarvamRes.json()) as { translated_text?: string };
          if (data.translated_text) {
            const latencyMs = Date.now() - startedAt;
            recordMetric('translation', latencyMs);
            res.json({ translatedText: data.translated_text, provider: 'Sarvam AI (mayura:v1)', latencyMs });
            return;
          }
        } else {
          noteSarvamAuthFailure(sarvamRes.status, 'Translate');
        }
      } catch (err) {
        console.warn('Sarvam translate failed, falling back to Gemini:', err);
      }
    }

    if (!ai || !isGeminiConfigured()) {
      res.status(503).json({ error: 'Translation service is not configured.' });
      return;
    }

    const targetName = targetLang === 'te' ? 'Telugu' : targetLang === 'hi' ? 'Hindi' : 'English';
    const interaction = await withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: `Translate into ${targetName}. Return only the translation.\n\n${text}`,
        generation_config: { thinking_level: 'minimal' },
        store: false,
      }),
      10000,
      'translation',
    );

    const latencyMs = Date.now() - startedAt;
    recordMetric('translation', latencyMs);
    res.json({
      translatedText: interaction.output_text?.trim() || text,
      provider: 'Gemini (gemini-3.5-flash-lite)',
      latencyMs,
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    recordMetric('translation', latencyMs, { error: true });
    console.error('Translate error:', err);
    const mapped = getGeminiErrorMessage(err);
    res.status(mapped.status).json({ error: mapped.message, latencyMs });
  }
});

// ---------------------------------------------------------------------------
// 6. Text-to-Speech (Cached + Sarvam AI -> Gemini TTS -> Browser fallback)
// ---------------------------------------------------------------------------
app.post('/api/voice/tts', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const text = sanitizeText(req.body?.text, 600);
    const language = VALID_LANGUAGES.includes(req.body?.language) ? req.body.language : 'en';

    if (!text) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    const cacheKey = `${language}|${text}`;
    const cachedAudio = ttsCache.get(cacheKey);
    if (cachedAudio) {
      const latencyMs = Date.now() - startedAt;
      recordMetric('tts', latencyMs, { cacheHit: true });
      res.json({ ...cachedAudio, cached: true, latencyMs });
      return;
    }

    if (isSarvamUsable()) {
      const sarvamKey = getSarvamApiKey() as string;
      try {
        const sarvamRes = await fetchWithTimeout(
          'https://api.sarvam.ai/text-to-speech',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'api-subscription-key': sarvamKey,
            },
            body: JSON.stringify({
              text,
              language_code: SARVAM_LANG_MAP[language] || 'en-IN',
              speaker: 'priya',
              model: 'bulbul:v3',
            }),
          },
          6000,
        );
        if (sarvamRes.ok) {
          noteSarvamSuccess();
          const data = (await sarvamRes.json()) as { audios?: string[] };
          if (data.audios && data.audios[0]) {
            const out: TtsCacheValue = {
              audioBase64: data.audios[0],
              mimeType: 'audio/wav',
              provider: 'Sarvam AI (bulbul:v3)',
            };
            ttsCache.set(cacheKey, out);
            const latencyMs = Date.now() - startedAt;
            recordMetric('tts', latencyMs);
            res.json({ ...out, fallback: false, cached: false, latencyMs });
            return;
          }
        } else {
          noteSarvamAuthFailure(sarvamRes.status, 'TTS');
        }
      } catch (err) {
        console.warn('Sarvam TTS failed, falling back to Gemini TTS:', err);
      }
    }

    if (!audioAi || !isGeminiConfigured() || Date.now() < geminiTtsCooldownUntil) {
      res.json({
        audioBase64: null,
        mimeType: null,
        fallback: true,
        reason: Date.now() < geminiTtsCooldownUntil ? geminiTtsCooldownReason || 'timeout' : 'unavailable',
        provider: 'Browser SpeechSynthesis (fallback)',
        cached: false,
        latencyMs: Date.now() - startedAt,
      });
      return;
    }

    const interaction = await withTimeout(
      audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text,
            annotations: [
              { type: 'speech_metadata', style: 'Warm, calm, helpful public grievance assistant' },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: SARVAM_LANG_MAP[language] || 'en-IN', voice: 'Kore' }],
        },
        store: false,
      }),
      4500,
      'tts',
    );

    const audio = interaction.output_audio;
    if (!audio?.data) {
      recordMetric('tts', Date.now() - startedAt, { error: true });
      res.json({
        audioBase64: null,
        mimeType: null,
        fallback: true,
        reason: 'empty',
        provider: 'Browser SpeechSynthesis (fallback)',
        cached: false,
        latencyMs: Date.now() - startedAt,
      });
      return;
    }

    geminiTtsCooldownUntil = 0;
    geminiTtsCooldownReason = null;

    const out: TtsCacheValue = {
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      provider: 'Gemini TTS (gemini-3.8-flash-lite-tts)',
    };
    ttsCache.set(cacheKey, out);
    const latencyMs = Date.now() - startedAt;
    recordMetric('tts', latencyMs);
    res.json({ ...out, fallback: false, cached: false, latencyMs });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const raw = err instanceof Error ? err.message : String(err);
    const isRateLimit = /RESOURCE_EXHAUSTED|429|Rate limit/i.test(raw);
    const isTimeout = raw.startsWith('TIMEOUT:');

    if (isRateLimit) {
      geminiTtsCooldownUntil = Date.now() + 15 * 60 * 1000;
      geminiTtsCooldownReason = 'rate_limit';
    } else if (isTimeout) {
      geminiTtsCooldownUntil = Date.now() + 60 * 1000;
      geminiTtsCooldownReason = 'timeout';
    }

    recordMetric('tts', latencyMs, { error: true });
    res.json({
      audioBase64: null,
      mimeType: null,
      fallback: true,
      reason: isRateLimit ? 'rate_limit' : isTimeout ? 'timeout' : 'error',
      provider: 'Browser SpeechSynthesis (fallback)',
      cached: false,
      latencyMs,
    });
  }
});

// ---------------------------------------------------------------------------
// 7. Server-side Complaint Validation + Smart Official Routing + Anti-Fraud
// ---------------------------------------------------------------------------
app.post('/api/complaints/prepare', (req: Request, res: Response) => {
  const idempotencyKey = sanitizeText(req.body?.idempotencyKey, 80);
  if (idempotencyKey) {
    const existing = prepareIdempotencyCache.get(idempotencyKey);
    if (existing) {
      res.json({ ...existing, deduplicated: true });
      return;
    }
  }

  const rawCategory = sanitizeText(req.body?.category, 100);
  if (!rawCategory || !VALID_CATEGORIES.includes(rawCategory)) {
    res.status(400).json({ error: 'Invalid or missing civic complaint category.' });
    return;
  }
  const category = normalizeCategory(rawCategory);

  const location = sanitizeText(req.body?.location, 240);
  if (location.length < 3) {
    res.status(400).json({ error: 'Please provide a valid area, street, or landmark (at least 3 characters).' });
    return;
  }

  const rawTranscript = sanitizeText(req.body?.rawTranscript, 2000);
  if (rawTranscript.length < 5) {
    res.status(400).json({ error: 'Please provide a clear description of the civic problem.' });
    return;
  }

  const priority = VALID_PRIORITIES.includes(req.body?.priority) ? req.body.priority : 'Medium';
  const language = VALID_LANGUAGES.includes(req.body?.language) ? req.body.language : 'en';
  const citizenName = sanitizeText(req.body?.citizenName, 120) || 'Citizen User';
  const summary =
    sanitizeText(req.body?.summary, 800) || `Citizen reported ${category.toLowerCase()} near ${location}.`;
  const recommendedAction =
    sanitizeText(req.body?.recommendedAction, 500) || RECOMMENDED_ACTIONS[category];
  const confidence =
    typeof req.body?.confidence === 'number' && Number.isFinite(req.body.confidence)
      ? Math.max(0, Math.min(1, req.body.confidence))
      : 0.85;
  const aiEngine = sanitizeText(req.body?.aiEngine, 100) || 'Gemini (gemini-3.5-flash-lite)';
  const isDemo = Boolean(req.body?.isDemo);

  const districtCode = sanitizeText(req.body?.districtCode, 20) || undefined;
  const mandal = sanitizeText(req.body?.mandal, 120) || undefined;
  const ward = sanitizeText(req.body?.ward, 20) || undefined;
  const gpsLat = typeof req.body?.gpsLat === 'number' && Number.isFinite(req.body.gpsLat) ? req.body.gpsLat : null;
  const gpsLng = typeof req.body?.gpsLng === 'number' && Number.isFinite(req.body.gpsLng) ? req.body.gpsLng : null;
  const gpsAccuracy = typeof req.body?.gpsAccuracy === 'number' && Number.isFinite(req.body.gpsAccuracy) ? req.body.gpsAccuracy : null;
  const evidenceSource = ['live_camera', 'upload', 'none'].includes(req.body?.evidenceSource)
    ? req.body.evidenceSource
    : 'none';
  const photoHash = sanitizeText(req.body?.photoHash, 128);
  const fraudRiskScore =
    typeof req.body?.fraudRiskScore === 'number' && Number.isFinite(req.body.fraudRiskScore)
      ? Math.max(0, Math.min(100, Math.round(req.body.fraudRiskScore)))
      : 50;
  const duplicateOfCode = sanitizeText(req.body?.duplicateOfCode, 30);

  const customContacts: OfficialContactRecord[] = Array.isArray(req.body?.customContacts)
    ? req.body.customContacts
        .slice(0, 200)
        .filter(
          (c: unknown): c is OfficialContactRecord =>
            typeof c === 'object' && c !== null && typeof (c as OfficialContactRecord).id === 'string',
        )
    : [];

  const routing = resolveOfficialRoute({
    category,
    locationText: location,
    districtCode,
    mandal,
    ward,
    gpsLat,
    gpsLng,
    contacts: [...customContacts, ...VERIFIED_OFFICIAL_CONTACTS],
  });

  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const complaintCode = `JSA-${year}-${suffix}`;
  const parts = location.split(',');
  const generalArea =
    routing.districtName !== 'Andhra Pradesh (Statewide)'
      ? `${routing.mandalOrMunicipality ? `${routing.mandalOrMunicipality}, ` : ''}${routing.districtName}`.slice(0, 120)
      : parts.length > 1
      ? parts.slice(-2).join(',').trim().slice(0, 120)
      : location.slice(0, 80);

  const payload = {
    complaintCode,
    govRegistrationId: '',
    citizenName,
    category,
    department: routing.department,
    priority,
    confidence,
    location,
    generalArea,
    summary,
    rawTranscript,
    recommendedAction,
    language,
    aiEngine,
    status: 'Ready for submission',
    estimatedResolution: '',
    remarks: isDemo
      ? 'Prepared via DEMO simulation. Submit on verified official portal to receive a Government Registration ID.'
      : 'Verified & routed by JANASETU AI. Not yet registered with external government portal.',
    isDemo,
    districtCode: routing.districtCode,
    districtName: routing.districtName,
    jurisdictionLevel: routing.jurisdictionLevel,
    mandalOrMunicipality: routing.mandalOrMunicipality,
    ward: routing.ward,
    responsibleOffice: routing.responsibleOffice,
    submissionChannel: routing.submissionChannel,
    portalUrl: routing.portalUrl,
    helpline: routing.helpline,
    contactVerificationStatus: routing.verificationStatus,
    evidenceSource,
    photoHash,
    gpsLat,
    gpsLng,
    gpsAccuracy,
    fraudRiskScore,
    duplicateOfCode,
    routing,
  };

  if (idempotencyKey) {
    prepareIdempotencyCache.set(idempotencyKey, payload);
  }

  res.json({ ...payload, deduplicated: false });
});

// ---------------------------------------------------------------------------
// 8. Official Email Forwarding (Strict VERIFIED-only, Server-Side Resend API)
// ---------------------------------------------------------------------------
app.post('/api/complaints/forward-email', async (req: Request, res: Response) => {
  const recipientEmail = sanitizeText(req.body?.officialEmail, 200);
  const verificationStatus = sanitizeText(req.body?.verificationStatus, 20);
  const active = Boolean(req.body?.active);
  const complaintCode = sanitizeText(req.body?.complaintCode, 30);
  const summary = sanitizeText(req.body?.summary, 1200);
  const location = sanitizeText(req.body?.location, 300);
  const category = sanitizeText(req.body?.category, 100);
  const department = sanitizeText(req.body?.department, 200);
  const evidenceImageBase64 = typeof req.body?.evidenceImageBase64 === 'string' ? req.body.evidenceImageBase64 : '';

  // Enforce strict anti-spoofing rule: NEVER email UNVERIFIED or inactive contacts
  if (verificationStatus !== 'VERIFIED' || !active) {
    res.status(403).json({
      status: 'BLOCKED',
      error: 'Automatic email forwarding is blocked because this official contact is UNVERIFIED or inactive.',
    });
    return;
  }

  if (!isValidEmail(recipientEmail)) {
    res.status(400).json({
      status: 'BLOCKED',
      error: 'No valid verified official email address is available for this jurisdiction. Use the official portal link or manual packet.',
    });
    return;
  }

  const resendKey = getResendApiKey();
  const fromEmail = getEmailFrom();
  if (!resendKey || !fromEmail) {
    res.status(503).json({
      status: 'NOT_CONFIGURED',
      error:
        'Server email service is not configured yet. Add RESEND_API_KEY and EMAIL_FROM in Settings > Secrets to enable real official email dispatch. Use the official portal link or download the complaint packet meanwhile.',
    });
    return;
  }

  try {
    const packetText = buildManualSubmissionPacketText({
      complaintCode: complaintCode || 'UNASSIGNED',
      createdAtText: new Date().toISOString(),
      category: category || 'Other civic complaints',
      priority: sanitizeText(req.body?.priority, 20) || 'Medium',
      summary: summary || 'Civic grievance forwarded via JANASETU AI.',
      rawTranscript: sanitizeText(req.body?.rawTranscript, 2000) || summary,
      location: location || 'Andhra Pradesh',
      routing: resolveOfficialRoute({
        category: category || 'Other civic complaints',
        locationText: location,
        districtCode: sanitizeText(req.body?.districtCode, 20) || undefined,
      }),
      gpsLat: typeof req.body?.gpsLat === 'number' ? req.body.gpsLat : null,
      gpsLng: typeof req.body?.gpsLng === 'number' ? req.body.gpsLng : null,
      gpsAccuracy: typeof req.body?.gpsAccuracy === 'number' ? req.body.gpsAccuracy : null,
      evidenceSource: sanitizeText(req.body?.evidenceSource, 30),
      evidenceHash: sanitizeText(req.body?.photoHash, 128),
    });

    const attachments: { filename: string; content: string }[] = [];
    if (evidenceImageBase64 && evidenceImageBase64.startsWith('data:image/') && evidenceImageBase64.length < 4 * 1024 * 1024) {
      const base64Part = evidenceImageBase64.split(',')[1];
      if (base64Part) {
        attachments.push({
          filename: `${complaintCode || 'evidence'}.jpg`,
          content: base64Part,
        });
      }
    }

    const emailRes = await fetchWithTimeout(
      'https://api.resend.com/emails',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [recipientEmail],
          subject: `[JANASETU AI Grievance ${complaintCode}] ${category} — ${department}`,
          text: packetText,
          attachments: attachments.length > 0 ? attachments : undefined,
        }),
      },
      12000,
    );

    if (!emailRes.ok) {
      const errText = await emailRes.text().catch(() => '');
      res.status(502).json({
        status: 'FAILED',
        error: `Email gateway returned HTTP ${emailRes.status}. ${errText.slice(0, 160)}`,
      });
      return;
    }

    const data = (await emailRes.json()) as { id?: string };
    res.json({
      status: 'SUCCESS',
      messageId: data.id || null,
      recipientEmail,
      sentAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Official email dispatch error:', err);
    res.status(502).json({
      status: 'FAILED',
      error: 'Unable to reach email forwarding service. Please use the official portal link or manual complaint packet.',
    });
  }
});

// ---------------------------------------------------------------------------
// 9. Formatted Manual Submission Document Generator
// ---------------------------------------------------------------------------
app.post('/api/complaints/submission-packet', (req: Request, res: Response) => {
  const category = normalizeCategory(sanitizeText(req.body?.category, 100) || 'Other civic complaints');
  const location = sanitizeText(req.body?.location, 300) || 'Andhra Pradesh';
  const routing = resolveOfficialRoute({
    category,
    locationText: location,
    districtCode: sanitizeText(req.body?.districtCode, 20) || undefined,
    mandal: sanitizeText(req.body?.mandal, 120) || undefined,
    ward: sanitizeText(req.body?.ward, 20) || undefined,
    gpsLat: typeof req.body?.gpsLat === 'number' ? req.body.gpsLat : null,
    gpsLng: typeof req.body?.gpsLng === 'number' ? req.body.gpsLng : null,
  });

  const text = buildManualSubmissionPacketText({
    complaintCode: sanitizeText(req.body?.complaintCode, 30) || 'DRAFT',
    govRegistrationId: sanitizeText(req.body?.govRegistrationId, 80) || '',
    createdAtText: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
    category,
    priority: sanitizeText(req.body?.priority, 20) || 'Medium',
    summary: sanitizeText(req.body?.summary, 1000) || '',
    rawTranscript: sanitizeText(req.body?.rawTranscript, 2000) || '',
    location,
    routing,
    gpsLat: typeof req.body?.gpsLat === 'number' ? req.body.gpsLat : null,
    gpsLng: typeof req.body?.gpsLng === 'number' ? req.body.gpsLng : null,
    gpsAccuracy: typeof req.body?.gpsAccuracy === 'number' ? req.body.gpsAccuracy : null,
    evidenceSource: sanitizeText(req.body?.evidenceSource, 40),
    evidenceHash: sanitizeText(req.body?.photoHash, 128),
    recommendedAction: sanitizeText(req.body?.recommendedAction, 500),
  });

  res.json({ text, routing, filename: `${sanitizeText(req.body?.complaintCode, 30) || 'janasetu-complaint'}.txt` });
});

// ---------------------------------------------------------------------------
// Mount Vite (Dev) or Static dist/ (Prod)
// ---------------------------------------------------------------------------
async function startServer() {
  const distPath = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distPath, 'index.html'));

  if (isProd) {
    app.use(express.static(distPath, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JANASETU AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
