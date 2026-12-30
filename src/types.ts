import {
  type APComplaintCategory,
  type APDistrictRecord,
  type APTrackingStatus,
  type JurisdictionLevel,
  type OfficialContactRecord,
  type OfficialRoutingResult,
  type SubmissionChannelType,
  type VerificationStatus,
} from './data/apRoutingDatabase';

export type {
  APComplaintCategory,
  APDistrictRecord,
  APTrackingStatus,
  JurisdictionLevel,
  OfficialContactRecord,
  OfficialRoutingResult,
  SubmissionChannelType,
  VerificationStatus,
};

export type LanguageCode = 'en' | 'te' | 'hi';

export type AiProviderChoice = 'auto' | 'gemini' | 'xai';

export type LegacyComplaintCategory =
  | 'Garbage accumulation'
  | 'Drainage problems'
  | 'Water leakage'
  | 'Electricity interruptions'
  | 'Damaged streetlights'
  | 'Road damage';

export type ComplaintCategory = APComplaintCategory | LegacyComplaintCategory;

export type ComplaintPriority = 'Low' | 'Medium' | 'High' | 'Critical';

export type LegacyComplaintStage =
  | 'Complaint Submitted'
  | 'AI Verified'
  | 'Forwarded to Department'
  | 'Department Reviewing'
  | 'Work in Progress'
  | 'Issue Resolved';

export type ComplaintStage = APTrackingStatus | LegacyComplaintStage;

export type AppPage = 'home' | 'report' | 'track' | 'about' | 'admin-login' | 'admin';

export type VoiceState = 'idle' | 'recording' | 'processing' | 'speaking' | 'error';

export type ConversationPhase =
  | 'awaiting_issue'
  | 'awaiting_location'
  | 'confirming'
  | 'submitted';

export type IntentType =
  | 'greeting'
  | 'help_request'
  | 'civic_complaint'
  | 'location_only'
  | 'correction'
  | 'unclear'
  | 'irrelevant';

export type EvidenceSource = 'live_camera' | 'upload' | 'none';

export interface EvidenceMetadata {
  source: EvidenceSource;
  photoHash: string; // SHA-256 hex digest for tamper & duplicate checks
  capturedAt: string;
  mimeType: string;
  sizeBytes: number;
  gpsLat: number | null;
  gpsLng: number | null;
  gpsAccuracyMeters: number | null;
  gpsVerified: boolean;
  fraudRiskScore: number; // 0 (lowest risk / strongest proof) to 100 (highest risk)
  fraudFlags: string[];
  // Local-only data URL used for preview & email attachment; never saved raw inside Firestore
  previewDataUrl?: string;
}

export interface ClassificationResult {
  intent: IntentType;
  isValidCivicIssue: boolean;
  needsClarification: boolean;
  needsLocation: boolean;
  category: ComplaintCategory | null;
  department: string | null;
  priority: ComplaintPriority | null;
  confidence: number;
  detectedLanguage: LanguageCode;
  extractedLocation: string | null;
  extractedDistrict?: string | null;
  extractedMandal?: string | null;
  extractedWard?: string | null;
  summary: string | null;
  recommendedAction: string | null;
  reply: string;
  aiEngine: string;
  latencyMs?: number;
  cached?: boolean;
  isLocalFastPath?: boolean;
  routing?: OfficialRoutingResult;
}

export interface ChatMessage {
  id: string;
  sender: 'ai' | 'citizen';
  text: string;
  meta?: string;
  isDemo?: boolean;
  timestamp: string;
}

export interface DraftComplaint {
  category: ComplaintCategory;
  department: string;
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
  aiEngine: string;
  isDemo: boolean;
  routing?: OfficialRoutingResult;
}

export interface ComplaintRecord {
  id: string;
  complaintCode: string; // JANASETU internal ID
  govRegistrationId?: string; // Actual external government portal acknowledgement ID
  ownerUid: string;
  citizenName: string;
  category: ComplaintCategory;
  department: string;
  priority: ComplaintPriority;
  confidence: number;
  location: string;
  summary: string;
  rawTranscript: string;
  recommendedAction: string;
  language: LanguageCode;
  aiEngine: string;
  status: ComplaintStage;
  estimatedResolution: string;
  remarks: string;
  isDemo: boolean;
  // AP Smart Official Routing fields
  districtCode?: string;
  districtName?: string;
  jurisdictionLevel?: JurisdictionLevel;
  mandalOrMunicipality?: string;
  ward?: string;
  responsibleOffice?: string;
  submissionChannel?: SubmissionChannelType;
  portalUrl?: string;
  helpline?: string;
  contactVerificationStatus?: VerificationStatus;
  // Anti-fraud evidence metadata (no large base64 blobs stored in Firestore)
  evidenceSource?: EvidenceSource;
  photoHash?: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  fraudRiskScore?: number;
  duplicateOfCode?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PublicTrackingRecord {
  complaintCode: string;
  govRegistrationId?: string;
  category: ComplaintCategory;
  department: string;
  priority: ComplaintPriority;
  generalArea: string;
  districtCode?: string;
  districtName?: string;
  jurisdictionLevel?: JurisdictionLevel;
  responsibleOffice?: string;
  portalUrl?: string;
  helpline?: string;
  contactVerificationStatus?: VerificationStatus;
  status: ComplaintStage;
  estimatedResolution: string;
  remarks: string;
  evidenceSource?: EvidenceSource;
  gpsVerified?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  complaintCode: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: unknown;
}

export interface RoutingLogRecord {
  id: string;
  actionType: 'contact_verified' | 'contact_updated' | 'contact_deactivated' | 'district_updated' | 'department_updated' | 'submission_attempt' | 'email_forwarded' | 'portal_redirect' | 'routing_decision';
  targetId: string;
  summary: string;
  status: 'SUCCESS' | 'BLOCKED' | 'FAILED' | 'NOT_CONFIGURED';
  actorEmail: string;
  createdAt: unknown;
}

export interface DepartmentRecord {
  id: string;
  category: APComplaintCategory;
  departmentName: string;
  description: string;
  defaultPortalUrl: string;
  defaultHelpline: string;
  active: boolean;
  updatedAt?: unknown;
}

export interface IntegrationStatus {
  geminiConfigured: boolean;
  xaiConfigured: boolean;
  xaiAuthValid?: boolean;
  sarvamConfigured: boolean;
  sarvamAuthValid?: boolean;
  emailServiceConfigured: boolean;
  governmentPortalConnected: boolean;
  classificationEngine: string;
  xaiEngine: string;
  sttEngine: string;
  ttsEngine: string;
  translationEngine: string;
  emailEngine: string;
  apDistrictsCount: number;
  verifiedContactsCount: number;
}

export interface RoutingTestResult {
  testId: string;
  city: string;
  category: APComplaintCategory;
  expectedDistrictCode: string;
  actualDistrictCode: string;
  actualDistrictName: string;
  department: string;
  responsibleOffice: string;
  portalUrl: string;
  verificationStatus: VerificationStatus;
  excludedUnverifiedCount: number;
  autoForwardEligible: boolean;
  passed: boolean;
  notes: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  preferredLanguage: LanguageCode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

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
