import { type ClassificationResult, type ConversationPhase, type LanguageCode } from '../types';

const GREETING_PATTERNS = {
  en: /^(hi+|hlo+|hello+|hey+|helo+|yo|good\s*(morning|afternoon|evening|night|day)|greetings|namaste|namaskaram|vanakkam|how\s+are\s+you(\s+doing)?|what'?s\s+up)[\s!.?,]*$/i,
  te: /^(నమస్కారం|నమస్తే|హలో|హాయ్|హాయి|శుభోదయం|శుభ\s*సాయంత్రం|వందనాలు)[\s!.?,]*$/i,
  hi: /^(नमस्ते|नमस्कार|हैलो|हेलो|हाय|प्रणाम|सुप्रभात|शुभ\s*संध्या|राम\s*राम|कैसे\s*हैं)[\s!.?,]*$/i,
};

const THANKS_PATTERNS = {
  en: /^(thank\s*you(\s+so\s+much|\s+very\s+much)?|thanks(\s+a\s+lot)?|ty|thx|ok|okay|got\s+it|bye|goodbye|see\s+you|nice|cool|great|fine|test|testing)[\s!.?,]*$/i,
  te: /^(ధన్యవాదాలు|ధన్యవాదములు|థాంక్స్|థాంక్యూ|సరే|ఓకే|బై)[\s!.?,]*$/i,
  hi: /^(धन्यवाद|शुक्रिया|थैंक\s*यू|थैंक्स|ठीक\s*है|ओके|बाय|अलविदा)[\s!.?,]*$/i,
};

const HELP_PATTERNS = {
  en: /^(help|help\s+me|i\s+need\s+help|need\s+help|please\s+help|can\s+you\s+help(\s+me)?|assist\s+me|what\s+can\s+you\s+do|how\s+does\s+this\s+work)[\s!.?,]*$/i,
  te: /^(సహాయం|సహాయం\s+కావాలి|నాకు\s+సహాయం\s+కావాలి|హెల్ప్|ఏం\s+చేయగలవు)[\s!.?,]*$/i,
  hi: /^(मदद|मदद\s+चाहिए|मुझे\s+मदद\s+चाहिए|सहायता|सहायता\s+चाहिए|आप\s+क्या\s+कर\s+सकते\s+हैं)[\s!.?,]*$/i,
};

const GREETING_REPLIES: Record<LanguageCode, string> = {
  en: 'Hello! Welcome to JANASETU AI. Please describe the civic problem you would like to report today.',
  te: 'నమస్కారం! JANASETU AI కు స్వాగతం. మీరు ఏ ప్రజా సమస్యను నివేదించాలనుకుంటున్నారో చెప్పండి.',
  hi: 'नमस्ते! JANASETU AI में आपका स्वागत है। आप कौन-सी नागरिक समस्या दर्ज कराना चाहते हैं?',
};

const THANKS_REPLIES: Record<LanguageCode, string> = {
  en: 'You are welcome! Whenever you need to report a civic issue, please describe the problem and location.',
  te: 'ధన్యవాదాలు! ఏదైనా ప్రజా సమస్యను నివేదించాలంటే సమస్య మరియు ప్రాంతాన్ని వివరించండి.',
  hi: 'धन्यवाद! जब भी आपको कोई नागरिक समस्या दर्ज करनी हो, कृपया समस्या और स्थान बताएं।',
};

const HELP_REPLIES: Record<LanguageCode, string> = {
  en: 'I can help you report civic issues like water supply, drainage/sewage, garbage/sanitation, electricity/streetlights, roads/potholes, public health, pollution, or infrastructure. Please describe the problem you are facing.',
  te: 'నీటి సరఫరా, డ్రైనేజీ, చెత్త/పారిశుధ్యం, విద్యుత్, వీధి దీపాలు, రోడ్డు గుంతలు లేదా ఇతర ప్రజా సమస్యలను నివేదించడంలో నేను సహాయం చేస్తాను. దయచేసి మీ సమస్యను వివరించండి.',
  hi: 'मैं पानी की आपूर्ति, नाली/ड्रेनेज, कचरा/सफाई, बिजली, स्ट्रीट लाइट, सड़क के गड्ढे या अन्य नागरिक समस्याओं की शिकायत दर्ज करने में मदद कर सकता हूँ। कृपया अपनी समस्या बताएं।',
};

const UNCLEAR_REPLIES: Record<LanguageCode, string> = {
  en: 'I could not understand a specific civic issue from that message. Please explain the problem clearly (for example: no water in taps, streetlights not working, overflowing sewage, garbage not collected, or potholes on the road).',
  te: 'ఆ సందేశం నాకు స్పష్టంగా అర్థం కాలేదు. దయచేసి మీ ప్రజా సమస్యను (నీటి సరఫరా, చెత్త, డ్రైనేజీ, కరెంట్, వీధి దీపం లేదా రోడ్డు గుంతలు) స్పష్టంగా వివరించండి.',
  hi: 'मुझे इस संदेश से कोई स्पष्ट नागरिक समस्या समझ नहीं आई। कृपया अपनी समस्या स्पष्ट रूप से बताएं (जैसे नलों में पानी नहीं आ रहा, स्ट्रीट लाइट बंद है, कचरा नहीं उठा, नाली बह रही है या सड़क पर गड्ढे हैं)।',
};

function detectScriptLanguage(text: string, fallback: LanguageCode): LanguageCode {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  return fallback;
}

function isPureNoise(text: string): boolean {
  // Only punctuation, numbers, symbols, or ultra-short meaningless strings
  if (/^[\s\d\p{P}\p{S}]+$/u.test(text)) return true;
  // Single repeated character like "aaaa", "xxxx"
  if (/^(.)\1{2,}$/u.test(text.trim())) return true;
  // Keyboard mash token with no vowels and no Indian script (only during awaiting_issue)
  if (
    /^[a-z]{3,10}$/i.test(text) &&
    !/[aeiouy]/i.test(text) &&
    !/^(mvp|kphb|kgh|bhel|rtc|pwd)$/i.test(text)
  ) {
    return true;
  }
  return false;
}

/**
 * Lightweight local fast-path for greetings, simple help requests, and pure noise.
 * Intentionally does NOT classify civic complaints — real issues always go to Gemini AI.
 */
export function matchLocalIntent(
  rawText: string,
  preferredLang: LanguageCode,
  phase: ConversationPhase,
): ClassificationResult | null {
  const clean = rawText.trim();
  if (!clean) return null;

  const detectedLang = detectScriptLanguage(clean, preferredLang);

  // Check greetings across all 3 languages
  if (GREETING_PATTERNS.en.test(clean)) {
    const l = /\b(namaste|namaskaram)\b/i.test(clean) ? preferredLang : 'en';
    return {
      intent: 'greeting',
      isValidCivicIssue: false,
      needsClarification: false,
      needsLocation: false,
      category: null,
      department: null,
      priority: null,
      confidence: 1,
      detectedLanguage: l,
      extractedLocation: null,
      summary: null,
      recommendedAction: null,
      reply: GREETING_REPLIES[l],
      aiEngine: 'Instant Reply (Local)',
      latencyMs: 1,
      cached: true,
      isLocalFastPath: true,
    };
  }
  if (GREETING_PATTERNS.te.test(clean)) {
    return {
      intent: 'greeting',
      isValidCivicIssue: false,
      needsClarification: false,
      needsLocation: false,
      category: null,
      department: null,
      priority: null,
      confidence: 1,
      detectedLanguage: 'te',
      extractedLocation: null,
      summary: null,
      recommendedAction: null,
      reply: GREETING_REPLIES.te,
      aiEngine: 'Instant Reply (Local)',
      latencyMs: 1,
      cached: true,
      isLocalFastPath: true,
    };
  }
  if (GREETING_PATTERNS.hi.test(clean)) {
    return {
      intent: 'greeting',
      isValidCivicIssue: false,
      needsClarification: false,
      needsLocation: false,
      category: null,
      department: null,
      priority: null,
      confidence: 1,
      detectedLanguage: 'hi',
      extractedLocation: null,
      summary: null,
      recommendedAction: null,
      reply: GREETING_REPLIES.hi,
      aiEngine: 'Instant Reply (Local)',
      latencyMs: 1,
      cached: true,
      isLocalFastPath: true,
    };
  }

  // Check thanks / courtesy / acknowledgement messages across all 3 languages
  if (THANKS_PATTERNS.en.test(clean) || THANKS_PATTERNS.te.test(clean) || THANKS_PATTERNS.hi.test(clean)) {
    const l: LanguageCode = THANKS_PATTERNS.te.test(clean)
      ? 'te'
      : THANKS_PATTERNS.hi.test(clean)
      ? 'hi'
      : detectedLang;
    return {
      intent: 'greeting',
      isValidCivicIssue: false,
      needsClarification: false,
      needsLocation: false,
      category: null,
      department: null,
      priority: null,
      confidence: 1,
      detectedLanguage: l,
      extractedLocation: null,
      summary: null,
      recommendedAction: null,
      reply: THANKS_REPLIES[l],
      aiEngine: 'Instant Reply (Local)',
      latencyMs: 1,
      cached: true,
      isLocalFastPath: true,
    };
  }

  // Only short-circuit help & noise when awaiting an issue (never interrupt location entry)
  if (phase === 'awaiting_issue') {
    if (HELP_PATTERNS.en.test(clean) || HELP_PATTERNS.te.test(clean) || HELP_PATTERNS.hi.test(clean)) {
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
        summary: null,
        recommendedAction: null,
        reply: HELP_REPLIES[detectedLang],
        aiEngine: 'Instant Reply (Local)',
        latencyMs: 1,
        cached: true,
        isLocalFastPath: true,
      };
    }

    if (isPureNoise(clean)) {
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
        summary: null,
        recommendedAction: null,
        reply: UNCLEAR_REPLIES[detectedLang],
        aiEngine: 'Instant Reply (Local)',
        latencyMs: 1,
        cached: true,
        isLocalFastPath: true,
      };
    }
  }

  return null;
}
