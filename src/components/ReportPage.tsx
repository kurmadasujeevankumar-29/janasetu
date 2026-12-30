import React, { useState, useRef, useEffect, useCallback, memo } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  AlertCircle,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { type User } from 'firebase/auth';
import {
  ALL_CATEGORIES,
  ALL_PRIORITIES,
  CATEGORY_TO_DEPT,
  LANG_CONFIG,
  RECOMMENDED_ACTIONS,
  toAPCategory,
} from '../constants';
import {
  type AiProviderChoice,
  type AppPage,
  type ChatMessage,
  type ComplaintCategory,
  type ComplaintPriority,
  type ComplaintRecord,
  type ConversationPhase,
  type DraftComplaint,
  type EvidenceMetadata,
  type LanguageCode,
  type OfficialContactRecord,
  type OfficialRoutingResult,
} from '../types';
import { classifyMessage, prepareComplaintPayload } from '../services/api';
import {
  createComplaintAtomic,
  formatTimestamp,
  listVerifiedOfficialContactsPublic,
  logRoutingAudit,
  recordGovtRegistrationId,
} from '../firebase';
import { useVoiceEngine } from '../hooks/useVoiceEngine';
import { matchLocalIntent } from '../utils/localIntent';
import { resolveOfficialRoute, type APDistrictRecord } from '../data/apRoutingDatabase';
import { EvidenceCapturePanel } from './EvidenceCapturePanel';
import { SmartRoutingPanel } from './SmartRoutingPanel';

const ChatBubble = memo(({ m, onSpeak }: { m: ChatMessage; onSpeak: (text: string) => void }) => (
  <div className={`flex flex-col ${m.sender === 'citizen' ? 'items-end' : 'items-start'}`}>
    <div
      className={`max-w-[90%] sm:max-w-[80%] px-4 py-3 rounded-2xl text-sm leading-relaxed ${
        m.sender === 'citizen'
          ? 'bg-blue-600 text-white'
          : 'bg-slate-950/75 border border-slate-800/90 text-slate-100'
      }`}
    >
      <div>{m.text}</div>
    </div>
    <div className="mt-1.5 flex items-center gap-3 px-1 text-[11px] text-slate-400">
      {m.isDemo && (
        <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 text-[10px] font-semibold">
          DEMO
        </span>
      )}
      {m.meta && !m.isDemo && <span>{m.meta}</span>}
      {m.sender === 'ai' && (
        <button
          type="button"
          onClick={() => onSpeak(m.text)}
          aria-label="Listen to voice response"
          className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-medium transition cursor-pointer"
        >
          <Volume2 className="w-3.5 h-3.5" /> Listen
        </button>
      )}
    </div>
  </div>
));
ChatBubble.displayName = 'ChatBubble';

const INITIAL_EVIDENCE: EvidenceMetadata = {
  source: 'none',
  photoHash: '',
  capturedAt: '',
  mimeType: '',
  sizeBytes: 0,
  gpsLat: null,
  gpsLng: null,
  gpsAccuracyMeters: null,
  gpsVerified: false,
  fraudRiskScore: 80,
  fraudFlags: ['No photo evidence attached', 'Live GPS location not verified'],
};

interface ReportPageProps {
  user: User | null;
  preferredLang: LanguageCode;
  userComplaints?: ComplaintRecord[];
  onLanguageChange: (lang: LanguageCode) => void;
  onSignIn: () => Promise<void>;
  onTicketSubmitted: (ticket: ComplaintRecord) => void;
  setPage: (p: AppPage) => void;
}

const makeGreetingMessage = (l: LanguageCode): ChatMessage => ({
  id: `init_${Date.now()}`,
  sender: 'ai',
  text: LANG_CONFIG[l].greeting,
  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
});

export const ReportPage: React.FC<ReportPageProps> = ({
  user,
  preferredLang,
  userComplaints = [],
  onLanguageChange,
  onSignIn,
  onTicketSubmitted,
  setPage,
}) => {
  const [lang, setLang] = useState<LanguageCode>(preferredLang);
  const [aiProvider, setAiProvider] = useState<AiProviderChoice>('auto');
  const [phase, setPhase] = useState<ConversationPhase>('awaiting_issue');
  const [chat, setChat] = useState<ChatMessage[]>(() => [makeGreetingMessage(preferredLang)]);
  const [typedText, setTypedText] = useState('');
  const [isClassifying, setIsClassifying] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [issueText, setIssueText] = useState('');
  const [pendingCategory, setPendingCategory] = useState<ComplaintCategory | null>(null);
  const [pendingPriority, setPendingPriority] = useState<ComplaintPriority>('Medium');
  const [pendingConfidence, setPendingConfidence] = useState(0);
  const [pendingSummary, setPendingSummary] = useState('');
  const [pendingAction, setPendingAction] = useState('');
  const [pendingEngine, setPendingEngine] = useState('Gemini (gemini-3.5-flash-lite)');
  const [usedDemo, setUsedDemo] = useState(false);

  // Live Camera + GPS anti-fraud evidence
  const [evidence, setEvidence] = useState<EvidenceMetadata>(INITIAL_EVIDENCE);
  const [selectedDistrictCode, setSelectedDistrictCode] = useState('');
  const [autoGpsLocation, setAutoGpsLocation] = useState('');
  const [verifiedContactsDb, setVerifiedContactsDb] = useState<OfficialContactRecord[]>([]);

  // Direct & Voice-synced Complaint Form state
  const [showManualForm, setShowManualForm] = useState(false);
  const [formDescription, setFormDescription] = useState('');
  const [formCategory, setFormCategory] = useState<ComplaintCategory | ''>('');
  const [formPriority, setFormPriority] = useState<ComplaintPriority>('Medium');
  const [formLocation, setFormLocation] = useState('');
  const [formConfirmed, setFormConfirmed] = useState(false);
  const [formAiNotice, setFormAiNotice] = useState<{ type: 'info' | 'warning' | 'success'; text: string } | null>(null);

  // Draft & Submitted states
  const [draft, setDraft] = useState<DraftComplaint | null>(null);
  const [citizenName, setCitizenName] = useState(user?.displayName || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<ComplaintRecord | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [govIdInput, setGovIdInput] = useState('');
  const [savingGovId, setSavingGovId] = useState(false);
  const [govIdNotice, setGovIdNotice] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const reviewSectionRef = useRef<HTMLDivElement | null>(null);
  const inFlightClassifyRef = useRef(false);
  const inFlightSubmitRef = useRef(false);
  const submitKeyRef = useRef<string>('');

  useEffect(() => {
    void listVerifiedOfficialContactsPublic().then(setVerifiedContactsDb);
  }, []);

  useEffect(() => {
    if (user?.displayName && !citizenName) {
      setCitizenName(user.displayName);
    }
  }, [user, citizenName]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.length, isClassifying]);

  const computeRouting = useCallback(
    (category: string, locationText: string, overrideDistrictCode?: string): OfficialRoutingResult => {
      return resolveOfficialRoute({
        category,
        locationText,
        districtCode: overrideDistrictCode || selectedDistrictCode || undefined,
        gpsLat: evidence.gpsLat,
        gpsLng: evidence.gpsLng,
        contacts: verifiedContactsDb.length > 0 ? verifiedContactsDb : undefined,
      });
    },
    [selectedDistrictCode, evidence.gpsLat, evidence.gpsLng, verifiedContactsDb],
  );

  // Duplicate complaint check against user's recent complaints
  const duplicateCheckCat = formCategory || draft?.category || '';
  const duplicateCheckLoc = (formLocation || draft?.location || '').toLowerCase().trim();
  const duplicateMatch = duplicateCheckCat
    ? userComplaints.find((c) => {
        if (evidence.photoHash && c.photoHash && c.photoHash === evidence.photoHash) return true;
        const sameCat = toAPCategory(c.category) === toAPCategory(duplicateCheckCat);
        const locA = c.location.toLowerCase().trim();
        return sameCat && duplicateCheckLoc.length >= 6 && (locA.includes(duplicateCheckLoc) || duplicateCheckLoc.includes(locA));
      })
    : undefined;

  const handleCitizenTurnRef = useRef<(text: string, opts?: { isDemo?: boolean; sourceLabel?: string }) => Promise<void>>(
    async () => {},
  );

  const onTranscript = useCallback((text: string, provider: string) => {
    void handleCitizenTurnRef.current(text, { isDemo: false, sourceLabel: provider });
  }, []);

  const voice = useVoiceEngine(lang, onTranscript);

  const pushChat = useCallback((msg: Omit<ChatMessage, 'id' | 'timestamp'>) => {
    setChat((prev) => [
      ...prev,
      {
        ...msg,
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  }, []);

  const resetConversation = (nextLang: LanguageCode = lang) => {
    voice.stopSpeaking();
    voice.setLivePreview('');
    voice.setVoiceError(null);
    inFlightClassifyRef.current = false;
    inFlightSubmitRef.current = false;
    submitKeyRef.current = '';
    setLang(nextLang);
    onLanguageChange(nextLang);
    setPhase('awaiting_issue');
    setIssueText('');
    setPendingCategory(null);
    setPendingPriority('Medium');
    setPendingConfidence(0);
    setPendingSummary('');
    setPendingAction('');
    setUsedDemo(false);
    setEvidence(INITIAL_EVIDENCE);
    setSelectedDistrictCode('');
    setAutoGpsLocation('');
    setShowManualForm(false);
    setFormDescription('');
    setFormCategory('');
    setFormPriority('Medium');
    setFormLocation('');
    setFormConfirmed(false);
    setFormAiNotice(null);
    setDraft(null);
    setSubmittedTicket(null);
    setGovIdInput('');
    setGovIdNotice(null);
    setSubmitError(null);
    setAiError(null);
    setTypedText('');
    setChat([makeGreetingMessage(nextLang)]);
  };

  const handleSpeakMessage = useCallback(
    (text: string) => {
      voice.unlockAudio();
      voice.speak(text, lang, { force: true });
    },
    [voice, lang],
  );

  const handleGpsDistrictDetected = useCallback(
    (district: APDistrictRecord | null, lat: number, lng: number, resolvedAddress?: string) => {
      if (district) {
        setSelectedDistrictCode(district.districtCode);
      }
      // Never fabricate a street/HQ address — only store genuine reverse-geocoded addresses
      if (resolvedAddress && resolvedAddress.trim()) {
        const cleanAddr = resolvedAddress.trim();
        setAutoGpsLocation(cleanAddr);
        setFormLocation((prev) => (prev.trim().length >= 3 ? prev : cleanAddr));
      }
      setDraft((prev) => {
        if (!prev) return prev;
        const nextLoc =
          prev.location?.trim().length >= 3 ? prev.location : resolvedAddress?.trim() || prev.location;
        const nextDistrictCode = district?.districtCode || prev.districtCode;
        const nextRouting = resolveOfficialRoute({
          category: prev.category,
          locationText: nextLoc,
          districtCode: nextDistrictCode,
          gpsLat: lat,
          gpsLng: lng,
          contacts: verifiedContactsDb.length > 0 ? verifiedContactsDb : undefined,
        });
        return {
          ...prev,
          location: nextLoc,
          districtCode: nextDistrictCode,
          department: nextRouting.department,
          routing: nextRouting,
        };
      });
    },
    [verifiedContactsDb],
  );

  const handleCitizenTurn = async (text: string, opts?: { isDemo?: boolean; sourceLabel?: string }) => {
    const clean = text.trim();
    if (!clean || inFlightClassifyRef.current || phase === 'submitted') return;

    voice.unlockAudio();
    const isDemo = Boolean(opts?.isDemo);
    if (isDemo) setUsedDemo(true);

    setAiError(null);
    setSubmitError(null);
    setTypedText('');
    voice.setLivePreview('');

    pushChat({
      sender: 'citizen',
      text: clean,
      isDemo,
      meta: isDemo ? 'DEMO Simulated Voice' : opts?.sourceLabel || 'Typed',
    });

    const localResult = matchLocalIntent(clean, lang, phase);
    if (localResult) {
      pushChat({
        sender: 'ai',
        text: localResult.reply,
        meta: localResult.aiEngine,
      });
      voice.speak(localResult.reply, localResult.detectedLanguage);
      return;
    }

    inFlightClassifyRef.current = true;
    setIsClassifying(true);
    try {
      const result = await classifyMessage({
        message: clean,
        language: lang,
        provider: aiProvider,
        phase,
        existingIssue: issueText,
        existingCategory: pendingCategory,
        existingLocation: draft?.location || autoGpsLocation || '',
        gpsLat: evidence.gpsLat,
        gpsLng: evidence.gpsLng,
        history: chat,
      });

      const activeLang = result.detectedLanguage || lang;
      pushChat({
        sender: 'ai',
        text: result.reply,
        meta: result.aiEngine,
      });
      setIsClassifying(false);
      inFlightClassifyRef.current = false;

      voice.speak(result.reply, activeLang);

      if (!result.isValidCivicIssue || !result.category) {
        if (phase !== 'awaiting_location' && phase !== 'confirming') {
          setPhase('awaiting_issue');
        }
        setFormAiNotice({
          type: 'warning',
          text: result.reply || 'Please describe a specific civic problem (e.g., no water in taps, streetlights not working, overflowing sewage, garbage, or potholes).',
        });
        return;
      }

      const updatedCategory = toAPCategory(result.category);
      const updatedPriority = result.priority || pendingPriority || 'Medium';
      const updatedConfidence = result.confidence || pendingConfidence || 0.85;
      const updatedIssue = result.intent === 'location_only' && issueText ? issueText : clean;
      const updatedSummary =
        result.summary ||
        pendingSummary ||
        `Citizen reported ${updatedCategory.toLowerCase()}. ("${updatedIssue}")`;
      const updatedAction = result.recommendedAction || RECOMMENDED_ACTIONS[updatedCategory];

      setIssueText(updatedIssue);
      setPendingCategory(updatedCategory);
      setPendingPriority(updatedPriority);
      setPendingConfidence(updatedConfidence);
      setPendingSummary(updatedSummary);
      setPendingAction(updatedAction);
      setPendingEngine(result.aiEngine);

      // Sync directly into the Review & Submit complaint form and reveal it
      setShowManualForm(true);
      setFormCategory(updatedCategory);
      setFormPriority(updatedPriority);
      setFormDescription(updatedSummary);
      setFormAiNotice({
        type: 'success',
        text: `AI classified this as "${updatedCategory}" (${updatedPriority} priority, ${Math.round(updatedConfidence * 100)}% confidence). Review details below and confirm to submit.`,
      });

      const effectiveLocation = result.extractedLocation?.trim() || formLocation.trim() || autoGpsLocation.trim();
      if (effectiveLocation) {
        setFormLocation(effectiveLocation);
        const resolvedRoute =
          result.extractedLocation?.trim() && result.routing
            ? result.routing
            : computeRouting(updatedCategory, effectiveLocation);
        if (resolvedRoute.districtCode !== 'STATE') {
          setSelectedDistrictCode(resolvedRoute.districtCode);
        }
        submitKeyRef.current = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        setDraft({
          category: updatedCategory,
          department: resolvedRoute.department,
          priority: updatedPriority,
          confidence: updatedConfidence,
          location: effectiveLocation,
          districtCode: resolvedRoute.districtCode !== 'STATE' ? resolvedRoute.districtCode : undefined,
          mandal: resolvedRoute.mandalOrMunicipality,
          ward: resolvedRoute.ward,
          summary: `${updatedSummary}${updatedSummary.includes(effectiveLocation) ? '' : ` Location: ${effectiveLocation}.`}`,
          rawTranscript: updatedIssue,
          recommendedAction: updatedAction,
          language: activeLang,
          aiEngine: result.aiEngine,
          isDemo: usedDemo || isDemo,
          routing: resolvedRoute,
        });
        setPhase('confirming');
      } else {
        setPhase('awaiting_location');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI classification service.';
      setAiError(msg);
      setFormAiNotice({ type: 'warning', text: msg });
      pushChat({
        sender: 'ai',
        text: `I could not process that right now: ${msg}`,
        meta: 'Service Error',
      });
    } finally {
      inFlightClassifyRef.current = false;
      setIsClassifying(false);
    }
  };

  useEffect(() => {
    handleCitizenTurnRef.current = handleCitizenTurn;
  });

  const handleSimulateDemo = () => {
    if (phase === 'submitted' || isClassifying) return;
    const sample =
      phase === 'awaiting_location' || issueText
        ? LANG_CONFIG[lang].sampleLoc
        : LANG_CONFIG[lang].sampleIssue;
    voice.setLivePreview(sample);
    voice.setVoiceState('recording');
    window.setTimeout(() => {
      voice.setVoiceState('idle');
      void handleCitizenTurn(sample, { isDemo: true, sourceLabel: 'DEMO Simulated Voice' });
    }, 650);
  };

  const handleAnalyzeFormDescription = async () => {
    const clean = formDescription.trim();
    if (!clean || isClassifying) {
      setFormAiNotice({ type: 'warning', text: 'Enter your complaint description first so AI can classify it.' });
      return;
    }
    setFormAiNotice(null);
    setSubmitError(null);
    await handleCitizenTurn(clean, { sourceLabel: 'Form Description' });
  };

  const handleCategoryCorrection = (nextCategory: ComplaintCategory) => {
    setFormCategory(nextCategory);
    if (!draft) return;
    const route = computeRouting(nextCategory, formLocation || draft.location, draft.districtCode);
    setDraft({
      ...draft,
      category: nextCategory,
      department: route.department,
      recommendedAction: RECOMMENDED_ACTIONS[nextCategory],
      routing: route,
    });
  };

  const handleDistrictOverride = (code: string) => {
    setSelectedDistrictCode(code);
    if (!draft) return;
    const route = computeRouting(formCategory || draft.category, formLocation || draft.location, code);
    setDraft({
      ...draft,
      districtCode: code || undefined,
      department: route.department,
      routing: route,
    });
  };

  const handleLocationEdit = (nextLocation: string) => {
    setFormLocation(nextLocation);
    if (!draft) return;
    const route = computeRouting(formCategory || draft.category, nextLocation, draft.districtCode);
    setDraft({
      ...draft,
      location: nextLocation,
      department: route.department,
      routing: route,
    });
  };

  const handleConfirmSubmit = async () => {
    if (isSubmitting || inFlightSubmitRef.current) return;
    setSubmitError(null);

    const effectiveDesc = formDescription.trim() || draft?.summary?.trim() || '';
    const effectiveLoc = formLocation.trim() || draft?.location?.trim() || '';
    const effectiveCat = (formCategory || draft?.category || '') as ComplaintCategory | '';
    const effectivePriority = formPriority || draft?.priority || 'Medium';

    if (effectiveDesc.length < 5) {
      setSubmitError('Please describe the civic complaint in at least 5 characters.');
      return;
    }
    if (!effectiveCat) {
      setSubmitError('Please select a complaint category or click "Analyze with AI".');
      return;
    }
    if (effectiveLoc.length < 3) {
      setSubmitError('Please detect your GPS location or enter a valid street/area/landmark.');
      return;
    }
    if (!formConfirmed) {
      setSubmitError('Please check the confirmation box confirming your complaint details are genuine and accurate.');
      return;
    }

    if (!user) {
      try {
        await onSignIn();
        setFormAiNotice({
          type: 'info',
          text: 'Signed in successfully! Click "Confirm & Submit Complaint" once more to save your ticket.',
        });
      } catch {
        setSubmitError('Google sign-in is required to save your complaint and track updates.');
      }
      return;
    }

    if (!submitKeyRef.current) {
      submitKeyRef.current = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }

    const effectiveRoute = computeRouting(effectiveCat, effectiveLoc, draft?.districtCode);
    const effectiveTranscript = (issueText || effectiveDesc).trim().slice(0, 1900);
    const effectiveAction = draft?.recommendedAction || RECOMMENDED_ACTIONS[effectiveCat];
    const effectiveConfidence = draft?.confidence || pendingConfidence || 0.85;
    const effectiveEngine = draft?.aiEngine || pendingEngine || 'Manual Selection + AP Smart Routing';

    inFlightSubmitRef.current = true;
    setIsSubmitting(true);
    try {
      const prepared = await prepareComplaintPayload({
        idempotencyKey: submitKeyRef.current,
        category: effectiveCat,
        priority: effectivePriority,
        confidence: effectiveConfidence,
        location: effectiveLoc,
        districtCode: effectiveRoute.districtCode !== 'STATE' ? effectiveRoute.districtCode : selectedDistrictCode || undefined,
        mandal: effectiveRoute.mandalOrMunicipality,
        ward: effectiveRoute.ward,
        summary: effectiveDesc,
        rawTranscript: effectiveTranscript,
        recommendedAction: effectiveAction,
        language: draft?.language || lang,
        citizenName: citizenName.trim() || user.displayName || 'Citizen User',
        aiEngine: effectiveEngine,
        isDemo: draft?.isDemo ?? usedDemo,
        gpsLat: evidence.gpsLat,
        gpsLng: evidence.gpsLng,
        gpsAccuracy: evidence.gpsAccuracyMeters,
        evidenceSource: evidence.source,
        photoHash: evidence.photoHash,
        fraudRiskScore: evidence.fraudRiskScore,
        duplicateOfCode: duplicateMatch?.complaintCode || '',
        customContacts: verifiedContactsDb,
      });

      const saved = await createComplaintAtomic(prepared);
      setSubmittedTicket(saved);
      setPhase('submitted');
      onTicketSubmitted(saved);

      const confirmVoice =
        lang === 'te'
          ? `మీ ఫిర్యాదు నమోదైంది. అంతర్గత ఐడి ${saved.complaintCode}.`
          : lang === 'hi'
          ? `आपकी शिकायत दर्ज हो गई है। आपका आईडी ${saved.complaintCode} है।`
          : `Your complaint has been saved with internal ID ${saved.complaintCode}. You can track it anytime or submit it on the official portal.`;
      voice.speak(confirmVoice, lang);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save complaint.');
    } finally {
      inFlightSubmitRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSaveGovId = async () => {
    if (!submittedTicket || !govIdInput.trim()) return;
    setSavingGovId(true);
    setGovIdNotice(null);
    try {
      await recordGovtRegistrationId(submittedTicket.complaintCode, govIdInput.trim());
      setSubmittedTicket({
        ...submittedTicket,
        govRegistrationId: govIdInput.trim(),
        status: 'Government acknowledgement received',
      });
      setGovIdNotice('Official Government Registration ID saved and status updated.');
    } catch (err) {
      setGovIdNotice(err instanceof Error ? err.message : 'Could not save acknowledgement ID.');
    } finally {
      setSavingGovId(false);
    }
  };

  const handleCopyCode = async () => {
    if (!submittedTicket) return;
    try {
      await navigator.clipboard.writeText(submittedTicket.complaintCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const isListening = voice.voiceState === 'recording';
  const isBusy = isClassifying || voice.voiceState === 'processing';
  const isSpeaking = voice.voiceState === 'speaking';

  const statusLabel = isListening
    ? 'Recording...'
    : voice.voiceState === 'processing'
    ? 'Processing audio...'
    : isClassifying
    ? 'Analyzing with AI...'
    : isSpeaking
    ? 'Speaking reply...'
    : voice.voiceState === 'error'
    ? 'Mic issue — type below or retry'
    : 'Tap mic to speak';

  const previewRouting = formCategory
    ? computeRouting(formCategory, formLocation || autoGpsLocation, draft?.districtCode)
    : draft
    ? draft.routing || computeRouting(draft.category, draft.location, draft.districtCode)
    : null;

  const openManualForm = () => {
    setShowManualForm(true);
    window.setTimeout(() => {
      reviewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const isFormRevealed = showManualForm || Boolean(formCategory) || Boolean(formDescription.trim());

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      {/* Header & Language Controls */}
      <div className="space-y-4">
        <div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
            Report a Civic Issue
          </h1>
          <p className="mt-1.5 text-sm sm:text-base text-slate-400">
            Speak or type in English, Telugu, or Hindi. Review and confirm all details before submitting.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="glass rounded-xl p-1 flex gap-1">
            {Object.entries(LANG_CONFIG).map(([code, cfg]) => (
              <button
                key={code}
                onClick={() => resetConversation(code as LanguageCode)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  lang === code ? 'glow-btn text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {cfg.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              if (voice.voiceEnabled) voice.stopSpeaking();
              voice.setVoiceEnabled((v) => !v);
            }}
            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              voice.voiceEnabled
                ? 'border-slate-700 bg-slate-900/80 text-cyan-200 hover:border-cyan-400/50'
                : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
            }`}
          >
            {voice.voiceEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5 text-cyan-300" /> Voice On
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5" /> Text Only
              </>
            )}
          </button>

          <button
            onClick={() => resetConversation(lang)}
            className="px-3.5 py-2 rounded-xl border border-slate-700 bg-slate-900/80 text-xs font-medium text-slate-200 hover:border-cyan-400/40 flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>

          <select
            value={aiProvider}
            onChange={(e) => setAiProvider(e.target.value as AiProviderChoice)}
            aria-label="Select AI engine"
            className="rounded-xl bg-slate-900/80 border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 focus:border-cyan-400 focus:outline-none sm:ml-auto"
          >
            <option value="auto">AI: Auto (Gemini + xAI)</option>
            <option value="gemini">AI: Gemini</option>
            <option value="xai">AI: xAI (Grok)</option>
          </select>
        </div>
      </div>

      {/* SECTION 1: Voice Assistant Orb + Chat */}
      <div className="glass rounded-3xl p-7 sm:p-10 text-center space-y-5">
        <button
          onClick={voice.toggleRecording}
          disabled={phase === 'submitted' || isClassifying}
          aria-label={isListening ? 'Stop recording' : 'Start recording'}
          className={`mx-auto h-24 w-24 sm:h-28 sm:w-28 rounded-full flex items-center justify-center transition cursor-pointer disabled:opacity-50 ${
            isListening
              ? 'bg-rose-600 ring-4 ring-rose-400/40 shadow-[0_0_40px_rgba(225,29,72,0.6)]'
              : 'glow-btn shadow-[0_0_45px_rgba(14,165,233,0.45)]'
          }`}
        >
          {isBusy ? (
            <Loader2 className="w-10 h-10 text-white animate-spin" />
          ) : isListening ? (
            <MicOff className="w-10 h-10 text-white" />
          ) : (
            <Mic className="w-10 h-10 text-white" />
          )}
        </button>

        <div className="flex justify-center gap-2 h-7 items-center">
          {[0.3, 0.7, 1, 0.5, 0.9, 0.4, 0.8, 0.6].map((h, i) => (
            <span
              key={i}
              style={{
                height: isListening || isSpeaking ? `${h * 26}px` : '6px',
                animationDelay: `${i * 85}ms`,
              }}
              className={`w-1.5 rounded-full transition-all ${
                isListening
                  ? 'bg-rose-400 animate-wave'
                  : isSpeaking
                  ? 'bg-cyan-300 animate-wave'
                  : 'bg-blue-500/45'
              }`}
            />
          ))}
        </div>

        {(isListening || isBusy || isSpeaking) && (
          <div className="text-xs font-semibold text-cyan-300">{statusLabel}</div>
        )}

        <div className="flex flex-wrap justify-center items-center gap-3 pt-1">
          <button
            onClick={voice.toggleRecording}
            disabled={phase === 'submitted' || isClassifying}
            className="glow-btn px-6 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-40"
          >
            {isListening ? 'Stop & Process' : 'Start Speaking'}
          </button>

          {isSpeaking && (
            <button
              onClick={voice.stopSpeaking}
              className="px-4 py-2.5 rounded-xl border border-slate-600 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              Stop Audio
            </button>
          )}

          <button
            type="button"
            onClick={openManualForm}
            className="px-5 py-2.5 rounded-xl border border-slate-700 bg-slate-900/70 hover:border-cyan-400/50 text-sm font-semibold text-slate-100 flex items-center gap-2 cursor-pointer transition"
          >
            <Edit3 className="w-4 h-4 text-slate-300" />
            Fill Form Manually
          </button>
        </div>

        {voice.voiceError && (
          <div className="max-w-xl mx-auto p-3 rounded-xl bg-rose-950/50 border border-rose-400/40 text-left text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
            <span>{voice.voiceError}</span>
          </div>
        )}

        {voice.livePreview && (
          <div className="max-w-xl mx-auto p-3 rounded-xl bg-slate-950/80 border border-cyan-400/30 text-left text-sm">
            <div className="text-[10px] uppercase text-cyan-400 font-bold">Live Transcription</div>
            <div className="mt-1 text-slate-100">{voice.livePreview}</div>
          </div>
        )}

        {!isListening && !isBusy && (
          <div className="pt-1">
            <button
              type="button"
              onClick={handleSimulateDemo}
              disabled={phase === 'submitted' || isBusy}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-300/80 hover:text-amber-200 disabled:opacity-40 cursor-pointer"
            >
              <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 text-[10px] font-bold">
                DEMO
              </span>
              Try sample voice message
            </button>
          </div>
        )}
      </div>

      {/* Conversation Chat Card */}
      <div className="glass rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="max-h-72 overflow-y-auto space-y-4 pr-1">
          {chat.map((m) => (
            <ChatBubble key={m.id} m={m} onSpeak={handleSpeakMessage} />
          ))}
          {isClassifying && (
            <div className="flex justify-start">
              <div className="px-4 py-3 rounded-2xl bg-slate-950/85 border border-cyan-400/30 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-cyan-300 animate-bounce" />
                <span className="h-2 w-2 rounded-full bg-cyan-300 animate-bounce" style={{ animationDelay: '120ms' }} />
                <span className="h-2 w-2 rounded-full bg-cyan-300 animate-bounce" style={{ animationDelay: '240ms' }} />
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {aiError && (
          <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-400/30 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{aiError}</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleCitizenTurn(typedText);
          }}
          className="flex gap-2.5"
        >
          <input
            value={typedText}
            onChange={(e) => setTypedText(e.target.value)}
            disabled={phase === 'submitted' || isClassifying}
            placeholder={
              phase === 'awaiting_location'
                ? LANG_CONFIG[lang].locationPlaceholder
                : 'Describe your problem or say hello...'
            }
            className="flex-1 min-w-0 rounded-xl bg-slate-950/85 border border-slate-800 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={phase === 'submitted' || isClassifying || !typedText.trim()}
            aria-label="Send message"
            className="glow-btn px-4 rounded-xl flex items-center justify-center text-white disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* SECTION 2: Live Location (GPS + Editable Address + Interactive OpenStreetMap) */}
      <EvidenceCapturePanel
        mode="location"
        evidence={evidence}
        onChange={setEvidence}
        onDistrictDetected={handleGpsDistrictDetected}
        addressValue={formLocation}
        onAddressChange={handleLocationEdit}
        autoStart={true}
      />

      {/* SECTION 3: Live Camera & Photo Evidence */}
      <EvidenceCapturePanel
        mode="camera"
        evidence={evidence}
        onChange={setEvidence}
        autoStart={true}
      />

      {/* SECTION 4: Ready to Review & Submit / Editable Complaint Form / Confirmation Card */}
      <div ref={reviewSectionRef}>
        {submittedTicket ? (
          <div className="glass rounded-3xl p-6 sm:p-7 border-emerald-400/40 space-y-5">
            <div className="flex flex-wrap justify-between items-start gap-3">
              <div>
                <div className="text-xs font-bold uppercase text-emerald-300">
                  Complaint Saved — Confirmation Card
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Unique JANASETU Internal ID (stored in Firestore)
                </div>
                <div className="flex items-center gap-3 mt-1 flex-wrap">
                  <span className="text-2xl sm:text-3xl font-extrabold font-mono text-white">
                    {submittedTicket.complaintCode}
                  </span>
                  <button
                    onClick={() => void handleCopyCode()}
                    className="px-2.5 py-1 rounded-lg border border-slate-700 text-xs text-cyan-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> {copiedCode ? 'Copied!' : 'Copy'}
                  </button>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-200 border border-amber-400/40">
                {submittedTicket.status}
              </span>
            </div>

            {/* Submitted Complaint Summary Grid */}
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                <div className="text-slate-400">Category</div>
                <div className="font-semibold text-white mt-0.5">{submittedTicket.category}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                <div className="text-slate-400">Priority</div>
                <div className="font-semibold text-orange-300 mt-0.5">{submittedTicket.priority}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                <div className="text-slate-400">Status</div>
                <div className="font-semibold text-emerald-300 mt-0.5">{submittedTicket.status}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                <div className="text-slate-400">Location</div>
                <div className="font-semibold text-cyan-200 mt-0.5">{submittedTicket.location}</div>
              </div>
            </div>

            {/* Dual ID distinction */}
            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-2 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-slate-400">JANASETU Internal ID:</span>
                <span className="font-mono font-bold text-cyan-300">{submittedTicket.complaintCode}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-slate-400">Government Registration ID:</span>
                <span className="font-mono font-bold text-amber-200">
                  {submittedTicket.govRegistrationId || 'Not yet recorded'}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-slate-400">Submitted On:</span>
                <span>{formatTimestamp(submittedTicket.createdAt)}</span>
              </div>

              {!submittedTicket.govRegistrationId && (
                <div className="pt-2 border-t border-slate-800 flex flex-col sm:flex-row gap-2">
                  <input
                    value={govIdInput}
                    onChange={(e) => setGovIdInput(e.target.value)}
                    placeholder="Enter real MeeKosam / CPGRAMS acknowledgement ID after filing"
                    className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    onClick={() => void handleSaveGovId()}
                    disabled={savingGovId || !govIdInput.trim()}
                    className="px-3.5 py-2 rounded-xl border border-emerald-400/40 bg-emerald-500/15 text-xs font-semibold text-emerald-200 cursor-pointer disabled:opacity-40"
                  >
                    {savingGovId ? 'Saving...' : 'Save Govt ID'}
                  </button>
                </div>
              )}
              {govIdNotice && <div className="text-emerald-300">{govIdNotice}</div>}
            </div>

            {/* 3 Official Forwarding Channels */}
            <SmartRoutingPanel
              routing={computeRouting(submittedTicket.category, submittedTicket.location, submittedTicket.districtCode)}
              complaintCode={submittedTicket.complaintCode}
              govRegistrationId={submittedTicket.govRegistrationId || ''}
              category={submittedTicket.category}
              priority={submittedTicket.priority}
              location={submittedTicket.location}
              summary={submittedTicket.summary}
              rawTranscript={submittedTicket.rawTranscript}
              recommendedAction={submittedTicket.recommendedAction}
              evidence={evidence}
              showForwardActions
              onEmailResult={(status, msg) => {
                void logRoutingAudit({
                  actionType: 'email_forwarded',
                  targetId: submittedTicket.complaintCode,
                  summary: msg,
                  status:
                    status === 'SUCCESS'
                      ? 'SUCCESS'
                      : status === 'NOT_CONFIGURED'
                      ? 'NOT_CONFIGURED'
                      : status === 'BLOCKED'
                      ? 'BLOCKED'
                      : 'FAILED',
                });
              }}
            />

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={() => setPage('track')}
                className="glow-btn flex-1 py-3 rounded-xl font-semibold text-white cursor-pointer"
              >
                Track This Complaint →
              </button>
              <button
                onClick={() => resetConversation(lang)}
                className="px-4 py-3 rounded-xl border border-slate-700 text-sm font-semibold text-slate-200 cursor-pointer hover:border-cyan-400/40"
              >
                Report Another Issue
              </button>
            </div>
          </div>
        ) : !isFormRevealed ? (
          <div className="glass rounded-3xl px-6 py-12 sm:py-16 text-center space-y-4">
            <Sparkles className="w-11 h-11 text-cyan-300 mx-auto" />
            <h2 className="text-xl sm:text-2xl font-bold text-white">Ready to Review & Submit</h2>
            <p className="max-w-lg mx-auto text-sm text-slate-400 leading-relaxed">
              Describe a real civic problem in the chat or voice box. Greetings and unclear messages will never create a complaint automatically.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={openManualForm}
                className="px-5 py-2.5 rounded-xl border border-cyan-400/40 bg-cyan-500/5 hover:bg-cyan-500/15 text-sm font-semibold text-cyan-200 transition cursor-pointer"
              >
                Or Fill Complaint Details Manually
              </button>
            </div>
          </div>
        ) : (
          <div className="glass rounded-3xl p-5 sm:p-6 space-y-4 border-cyan-400/40">
            <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-800 pb-3">
              <div>
                <span className="font-bold text-lg text-white">Review & Submit Complaint</span>
                <div className="text-[11px] text-slate-400">
                  Review your description, category, priority, and location confirmed above before submitting.
                </div>
              </div>
              {formCategory && (
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-cyan-500/15 text-cyan-200 border border-cyan-400/40">
                  {formCategory}
                </span>
              )}
            </div>

            {formAiNotice && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  formAiNotice.type === 'success'
                    ? 'bg-emerald-950/35 border-emerald-400/40 text-emerald-200'
                    : formAiNotice.type === 'warning'
                    ? 'bg-amber-950/40 border-amber-400/40 text-amber-200'
                    : 'bg-blue-950/40 border-cyan-400/40 text-cyan-200'
                }`}
              >
                {formAiNotice.type === 'success' ? (
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{formAiNotice.text}</span>
              </div>
            )}

            {duplicateMatch && (
              <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-400/40 text-xs text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                <span>
                  Possible duplicate detected: matches existing complaint{' '}
                  <strong className="font-mono">{duplicateMatch.complaintCode}</strong> ({duplicateMatch.category}). Submitting will flag it for admin review.
                </span>
              </div>
            )}

            {/* 1. Complaint Description Textarea + AI Classify */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-200">
                  Complaint Description <span className="text-rose-400">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => void handleAnalyzeFormDescription()}
                  disabled={isClassifying || !formDescription.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-cyan-400/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-[11px] font-semibold text-cyan-200 cursor-pointer disabled:opacity-40"
                >
                  {isClassifying ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  {isClassifying ? 'Analyzing...' : 'Analyze with AI'}
                </button>
              </div>
              <textarea
                rows={3}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                maxLength={800}
                placeholder="Describe the civic problem in detail (e.g., There is no water coming from our taps since morning...)"
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              {/* Category Selection */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-200">
                  Complaint Category <span className="text-rose-400">*</span>
                </label>
                <select
                  value={formCategory ? toAPCategory(formCategory) : ''}
                  onChange={(e) => handleCategoryCorrection(e.target.value as ComplaintCategory)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                >
                  <option value="">-- Select category (or Analyze with AI) --</option>
                  {ALL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Priority Selection */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-200">
                  Priority Level <span className="text-rose-400">*</span>
                </label>
                <select
                  value={formPriority}
                  onChange={(e) => setFormPriority(e.target.value as ComplaintPriority)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                >
                  {ALL_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {/* Confirmed Address synced with Section 2 */}
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-semibold text-slate-200 flex items-center justify-between gap-2">
                  <span>
                    Confirmed Address <span className="text-rose-400">*</span>
                  </span>
                  {autoGpsLocation && (
                    <span className="text-[11px] font-normal text-emerald-300">
                      Synced with Live Location above
                    </span>
                  )}
                </label>
                <input
                  value={formLocation}
                  onChange={(e) => handleLocationEdit(e.target.value)}
                  placeholder="Auto-filled from GPS above or enter street, area, mandal, ward, AP district"
                  maxLength={240}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs text-slate-400">Your Name (Optional)</label>
                <input
                  value={citizenName}
                  onChange={(e) => setCitizenName(e.target.value)}
                  placeholder="Citizen Name"
                  maxLength={120}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Smart Official Routing Preview */}
            {previewRouting && formCategory && (
              <SmartRoutingPanel
                routing={previewRouting}
                complaintCode="DRAFT"
                category={formCategory}
                priority={formPriority}
                location={formLocation || autoGpsLocation}
                summary={formDescription}
                rawTranscript={issueText || formDescription}
                recommendedAction={draft?.recommendedAction || RECOMMENDED_ACTIONS[formCategory]}
                evidence={evidence}
                selectedDistrictCode={selectedDistrictCode}
                onDistrictChange={handleDistrictOverride}
                showForwardActions={false}
              />
            )}

            {/* Confirmation Checkbox */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-950/75 border border-slate-800 cursor-pointer text-xs text-slate-200 hover:border-cyan-400/40 transition">
              <input
                type="checkbox"
                checked={formConfirmed}
                onChange={(e) => setFormConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-cyan-400 shrink-0 cursor-pointer"
              />
              <span>
                I confirm that this civic complaint is genuine, and the description, category, priority, and location details above are accurate to the best of my knowledge.
              </span>
            </label>

            {submitError && (
              <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-400/40 text-xs text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            {!user && (
              <div className="p-3 rounded-xl bg-blue-950/40 border border-cyan-400/30 text-xs text-cyan-200 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 text-cyan-300" />
                <span>Sign in with Google to save your complaint in Firestore, receive a unique ID, and track updates.</span>
              </div>
            )}

            {/* Confirm & Submit Complaint Button */}
            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={() => resetConversation(lang)}
                className="px-4 py-3 rounded-xl border border-slate-700 text-sm font-semibold text-slate-200 hover:border-cyan-400/40 cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Edit3 className="w-4 h-4" /> Clear Form
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSubmit()}
                disabled={isSubmitting || !formConfirmed}
                className="glow-btn flex-1 py-3 rounded-xl font-semibold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
                {isSubmitting
                  ? 'Submitting Complaint...'
                  : user
                  ? 'Confirm & Submit Complaint'
                  : 'Sign In & Submit Complaint'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
