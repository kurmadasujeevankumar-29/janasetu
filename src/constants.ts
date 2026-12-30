import {
  type APComplaintCategory,
  type APTrackingStatus,
  type ComplaintCategory,
  type ComplaintPriority,
  type LanguageCode,
  type LegacyComplaintStage,
} from './types';
import {
  AP_COMPLAINT_CATEGORIES,
  AP_TRACKING_STATUSES,
  CATEGORY_DEFAULT_DEPT,
  LEGACY_TO_AP_CATEGORY,
} from './data/apRoutingDatabase';

export const CATEGORY_TO_DEPT: Record<ComplaintCategory, string> = {
  ...CATEGORY_DEFAULT_DEPT,
  // Legacy 6 mappings kept for backward compatibility
  'Garbage accumulation': 'Sanitation & Solid Waste Management Department',
  'Drainage problems': 'Municipal Administration & Urban Development (Drainage Wing)',
  'Water leakage': 'Water Supply & Public Health Engineering Department',
  'Electricity interruptions': 'Power Distribution Utility (DISCOM) & Municipal Electrical Wing',
  'Damaged streetlights': 'Power Distribution Utility (DISCOM) & Municipal Electrical Wing',
  'Road damage': 'Roads & Buildings / Municipal Engineering Department',
};

export const ALL_CATEGORIES: APComplaintCategory[] = [...AP_COMPLAINT_CATEGORIES];
export const ALL_DEPARTMENTS = Array.from(new Set(Object.values(CATEGORY_DEFAULT_DEPT)));

export const AP_STAGES: APTrackingStatus[] = [...AP_TRACKING_STATUSES];

export const LEGACY_STAGES: LegacyComplaintStage[] = [
  'Complaint Submitted',
  'AI Verified',
  'Forwarded to Department',
  'Department Reviewing',
  'Work in Progress',
  'Issue Resolved',
];

export const STAGES: (APTrackingStatus | LegacyComplaintStage)[] = [...AP_TRACKING_STATUSES];

export const ALL_PRIORITIES: ComplaintPriority[] = ['Low', 'Medium', 'High', 'Critical'];

export const RECOMMENDED_ACTIONS: Record<ComplaintCategory, string> = {
  'Drainage and sewage': 'Dispatch desilting jetting vehicle to clear blocked drainage line and sanitize overflow.',
  'Drinking water supply': 'Dispatch water-works plumbing & valve inspection crew to repair leak and test supply.',
  'Electricity and streetlights': 'Alert regional DISCOM fault crew (1912) / municipal electrical van for line or luminaire repair.',
  'Garbage collection and sanitation': 'Schedule waste collection compactor truck and sanitize affected collection point.',
  'Road damage and potholes': 'Place warning barricades and schedule hot-mix road patching and resurfacing.',
  'Public health and sanitation': 'Notify municipal health officer for fogging, anti-larval spray, and public health inspection.',
  'Environmental pollution': 'Escalate to Andhra Pradesh Pollution Control Board (APPCB) field engineer for inspection.',
  'Public infrastructure': 'Inspect damaged public asset and schedule civil repair work order.',
  'Rural development': 'Route to Mandal Parishad / Gram Panchayat secretariat for rural infrastructure resolution.',
  'Other civic complaints': 'Log under District Collectorate MeeKosam PGRS (1100) for department assignment.',
  // Legacy 6 mappings
  'Garbage accumulation': 'Schedule waste collection compactor truck and sanitize affected area.',
  'Drainage problems': 'Dispatch desilting jetting vehicle to clear blocked drainage line.',
  'Water leakage': 'Dispatch plumbing & valve inspection crew to repair leaking pipeline.',
  'Electricity interruptions': 'Deploy rapid line-maintenance crew to inspect feeder or transformer fault.',
  'Damaged streetlights': 'Dispatch pole maintenance van to replace faulty LED luminaire.',
  'Road damage': 'Place safety barricades and schedule hot-mix road patching.',
};

export function toAPCategory(cat: string): APComplaintCategory {
  if (AP_COMPLAINT_CATEGORIES.includes(cat as APComplaintCategory)) return cat as APComplaintCategory;
  return LEGACY_TO_AP_CATEGORY[cat] || 'Other civic complaints';
}

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  idPattern: /^[a-zA-Z0-9_\-]+$/,
  codePattern: /^JSA-[0-9]{4}-[0-9A-Z]{4,8}$/,
  citizenNameMax: 120,
  locationMax: 240,
  summaryMax: 800,
  rawTranscriptMax: 2000,
  recommendedActionMax: 500,
  remarksMax: 1000,
  estimatedResolutionMax: 120,
  aiEngineMax: 100,
  notifTitleMax: 160,
  notifMessageMax: 500,
  displayNameMax: 120,
  emailMax: 200,
  govRegIdMax: 80,
  portalUrlMax: 300,
  photoHashMax: 128,
} as const;

export const LANG_CONFIG: Record<
  LanguageCode,
  {
    label: string;
    locale: string;
    sarvamCode: string;
    greeting: string;
    askLoc: string;
    sampleIssue: string;
    sampleLoc: string;
    placeholder: string;
    locationPlaceholder: string;
  }
> = {
  en: {
    label: 'English',
    locale: 'en-IN',
    sarvamCode: 'en-IN',
    greeting: 'Hello! Welcome to JANASETU AI. Speak or type your civic problem in Andhra Pradesh to route it to the verified department.',
    askLoc: 'I understand your concern. Please share the exact district, mandal/area, street, or landmark.',
    sampleIssue: 'There is a water pipe leakage near my house.',
    sampleLoc: 'MVP Colony, Ward 18, Visakhapatnam',
    placeholder: 'Describe your civic problem (water, drainage, electricity, roads, sanitation...)',
    locationPlaceholder: 'Enter district, mandal, area, street, or landmark (e.g., MVP Colony, Visakhapatnam)',
  },
  te: {
    label: 'తెలుగు',
    locale: 'te-IN',
    sarvamCode: 'te-IN',
    greeting: 'నమస్కారం! JANASETU AI కు స్వాగతం. ఆంధ్రప్రదేశ్‌లోని ఏ ప్రజా సమస్యను అయినా నివేదించండి — మేము సరైన అధికారులకు దారి చూపిస్తాము.',
    askLoc: 'మీ సమస్య నాకు అర్థమైంది. దయచేసి మీ జిల్లా, మండలం, ప్రాంతం లేదా ల్యాండ్‌మార్క్ చెప్పగలరా?',
    sampleIssue: 'మా ఇంటి దగ్గర నీటి పైపు లీకేజీ ఉంది.',
    sampleLoc: 'MVP కాలనీ, విశాఖపట్నం',
    placeholder: 'మీ సందేశం లేదా సమస్యను ఇక్కడ టైప్ చేయండి...',
    locationPlaceholder: 'మీ జిల్లా, ప్రాంతం, వీధి లేదా ల్యాండ్‌మార్క్ నమోదు చేయండి...',
  },
  hi: {
    label: 'हिन्दी',
    locale: 'hi-IN',
    sarvamCode: 'hi-IN',
    greeting: 'नमस्ते! JANASETU AI में आपका स्वागत है। आंध्र प्रदेश की किसी भी नागरिक समस्या को बोलकर या लिखकर दर्ज करें।',
    askLoc: 'मैं आपकी समस्या समझ गया हूँ। कृपया अपना जिला, मंडल, क्षेत्र या नज़दीकी स्थान बताएं।',
    sampleIssue: 'मेरे घर के पास पानी की पाइप लीक हो रही है।',
    sampleLoc: 'एमवीपी कॉलोनी, विशाखापत्तनम',
    placeholder: 'अपना संदेश या समस्या यहाँ लिखें...',
    locationPlaceholder: 'अपना जिला, क्षेत्र, गली या लैंडमार्क दर्ज करें...',
  },
};

export const INITIAL_ADMIN_EMAIL = 'kurmadasujeevankumar@gmail.com';
