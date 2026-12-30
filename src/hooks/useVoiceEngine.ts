import { useState, useRef, useCallback, useEffect } from 'react';
import { type LanguageCode, type VoiceState } from '../types';
import { LANG_CONFIG } from '../constants';
import { transcribeAudio, synthesizeSpeech } from '../services/api';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

// Client-side bounded audio cache for instant playback of repeated greetings & prompts
const MAX_CLIENT_TTS_CACHE = 25;
const clientTtsCache = new Map<string, { audioBase64: string; mimeType: string; provider: string }>();

function getCachedAudio(key: string) {
  const hit = clientTtsCache.get(key);
  if (!hit) return undefined;
  clientTtsCache.delete(key);
  clientTtsCache.set(key, hit);
  return hit;
}

function setCachedAudio(key: string, value: { audioBase64: string; mimeType: string; provider: string }) {
  if (clientTtsCache.has(key)) clientTtsCache.delete(key);
  while (clientTtsCache.size >= MAX_CLIENT_TTS_CACHE) {
    const oldest = clientTtsCache.keys().next().value;
    if (oldest !== undefined) clientTtsCache.delete(oldest);
    else break;
  }
  clientTtsCache.set(key, value);
}

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = window.atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

function pickBestVoice(lang: LanguageCode): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const targetLocale = LANG_CONFIG[lang].locale.toLowerCase(); // en-in, te-in, hi-in
  const prefix = lang.toLowerCase();

  return (
    voices.find((v) => v.lang.toLowerCase() === targetLocale) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(`${prefix}-`)) ||
    voices.find((v) => v.lang.toLowerCase() === prefix) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    voices[0] ||
    null
  );
}

export function useVoiceEngine(language: LanguageCode, onTranscript: (text: string, provider: string) => void) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [livePreview, setLivePreview] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [activeProvider, setActiveProvider] = useState<string>('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const speakTimerRef = useRef<number | null>(null);
  const ttsCooldownUntilRef = useRef(0);
  const sarvamAvailableRef = useRef<boolean | null>(null);
  const cloudTtsAvailableRef = useRef<boolean | null>(null);
  const mountedRef = useRef(true);
  const livePreviewRef = useRef('');

  useEffect(() => {
    livePreviewRef.current = livePreview;
  }, [livePreview]);

  // Detect fast Sarvam AI or Gemini TTS availability once on mount (never blocks UI)
  useEffect(() => {
    fetch('/api/health/integrations')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { sarvamConfigured?: boolean; sarvamAuthValid?: boolean; geminiConfigured?: boolean } | null) => {
        if (mountedRef.current && d) {
          const sarvamOk = Boolean(d.sarvamConfigured && d.sarvamAuthValid !== false);
          sarvamAvailableRef.current = sarvamOk;
          cloudTtsAvailableRef.current = sarvamOk || Boolean(d.geminiConfigured);
        }
      })
      .catch(() => {
        if (mountedRef.current) {
          sarvamAvailableRef.current = false;
          cloudTtsAvailableRef.current = false;
        }
      });
  }, []);

  // Pre-load browser speechSynthesis voices early so fallback works immediately
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const warmVoices = () => {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // ignore
      }
    };
    warmVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', warmVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', warmVoices);
    };
  }, []);

  // Call inside user click/submit handlers to unlock mobile & iframe audio playback
  const unlockAudio = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.resume();
      }
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        void ctx.close().catch(() => {});
      }
    } catch {
      // ignore
    }
  }, []);

  const revokeObjectUrl = useCallback(() => {
    if (audioObjectUrlRef.current) {
      URL.revokeObjectURL(audioObjectUrlRef.current);
      audioObjectUrlRef.current = null;
    }
  }, []);

  const cleanupMedia = useCallback(() => {
    try {
      speechRecRef.current?.stop();
    } catch {
      // ignore
    }
    speechRecRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
  }, []);

  const stopSpeaking = useCallback(() => {
    if (speakTimerRef.current !== null) {
      window.clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current = null;
    }
    revokeObjectUrl();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (mountedRef.current) {
      setVoiceState((prev) => (prev === 'speaking' ? 'idle' : prev));
    }
  }, [revokeObjectUrl]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopSpeaking();
      cleanupMedia();
    };
  }, [stopSpeaking, cleanupMedia]);

  const speakWithBrowserFallback = useCallback((text: string, lang: LanguageCode) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (mountedRef.current) {
        setVoiceError('This browser does not support voice playback.');
        setVoiceState('idle');
      }
      return;
    }

    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
    } catch {
      // ignore
    }

    // Small delay after cancel() avoids Chrome/Safari silently dropping the next utterance
    speakTimerRef.current = window.setTimeout(() => {
      speakTimerRef.current = null;
      if (!mountedRef.current) return;

      const utterance = new SpeechSynthesisUtterance(text);
      const voice = pickBestVoice(lang);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = LANG_CONFIG[lang].locale;
      }
      utterance.volume = 1;
      utterance.rate = 0.98;
      utterance.pitch = 1;

      utterance.onstart = () => {
        if (mountedRef.current) {
          setVoiceError(null);
          setVoiceState('speaking');
        }
      };
      utterance.onend = () => {
        if (mountedRef.current) setVoiceState((prev) => (prev === 'speaking' ? 'idle' : prev));
      };
      utterance.onerror = (event) => {
        if (mountedRef.current) {
          if (event.error === 'not-allowed') {
            setVoiceError('Browser blocked automatic audio. Tap the speaker icon on the message to play it.');
          }
          setVoiceState((prev) => (prev === 'speaking' ? 'idle' : prev));
        }
      };

      setActiveProvider('Browser Voice');
      setVoiceState('speaking');
      try {
        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utterance);
      } catch {
        setVoiceError('Could not play voice output. Tap the speaker icon on the message to retry.');
        setVoiceState('idle');
      }
    }, 60);
  }, []);

  const playBase64Audio = useCallback(
    async (
      audioBase64: string,
      mimeType: string,
      provider: string,
      text: string,
      lang: LanguageCode,
    ) => {
      revokeObjectUrl();
      let src = '';
      try {
        const objectUrl = base64ToBlobUrl(audioBase64, mimeType);
        audioObjectUrlRef.current = objectUrl;
        src = objectUrl;
      } catch {
        src = `data:${mimeType};base64,${audioBase64}`;
      }

      const audio = new Audio(src);
      audio.volume = 1;
      audioPlayerRef.current = audio;
      setActiveProvider(provider);
      setVoiceState('speaking');
      setVoiceError(null);

      audio.onended = () => {
        if (mountedRef.current) {
          audioPlayerRef.current = null;
          revokeObjectUrl();
          setVoiceState((prev) => (prev === 'speaking' ? 'idle' : prev));
        }
      };
      audio.onerror = () => {
        audioPlayerRef.current = null;
        revokeObjectUrl();
        speakWithBrowserFallback(text, lang);
      };

      try {
        await audio.play();
      } catch {
        audioPlayerRef.current = null;
        revokeObjectUrl();
        // If autoplay blocked, fall back smoothly AND show hint to tap speaker icon
        setVoiceError('Tap the speaker icon on any AI reply if your browser muted automatic playback.');
        speakWithBrowserFallback(text, lang);
      }
    },
    [revokeObjectUrl, speakWithBrowserFallback],
  );

  // Non-blocking background TTS — force=true ignores text-only toggle when user clicks replay speaker icon
  const speak = useCallback(
    (text: string, lang: LanguageCode = language, options?: { force?: boolean }) => {
      const clean = text.trim();
      if (!clean) return;
      if (!options?.force && !voiceEnabled) return;

      stopSpeaking();
      setVoiceError(null);

      const cacheKey = `${lang}|${clean}`;
      const cached = getCachedAudio(cacheKey);
      if (cached) {
        void playBase64Audio(cached.audioBase64, cached.mimeType, `${cached.provider} (cached)`, clean, lang);
        return;
      }

      // Speak immediately via browser voice when neither Sarvam nor Gemini TTS is available or cloud TTS is in cooldown
      if (cloudTtsAvailableRef.current !== true || Date.now() < ttsCooldownUntilRef.current) {
        speakWithBrowserFallback(clean, lang);
        return;
      }

      const controller = new AbortController();
      ttsAbortRef.current = controller;

      void (async () => {
        try {
          const result = await synthesizeSpeech({ text: clean, language: lang }, controller.signal);
          if (!mountedRef.current || controller.signal.aborted) return;
          if (!result.audioBase64 || result.fallback) {
            if (result.reason === 'rate_limit') {
              ttsCooldownUntilRef.current = Date.now() + 10 * 60 * 1000;
            } else if (result.reason === 'timeout') {
              ttsCooldownUntilRef.current = Date.now() + 60 * 1000;
            }
            speakWithBrowserFallback(clean, lang);
            return;
          }
          const mimeType = result.mimeType || 'audio/wav';
          setCachedAudio(cacheKey, {
            audioBase64: result.audioBase64,
            mimeType,
            provider: result.provider,
          });
          await playBase64Audio(result.audioBase64, mimeType, result.provider, clean, lang);
        } catch {
          if (!mountedRef.current || controller.signal.aborted) return;
          speakWithBrowserFallback(clean, lang);
        } finally {
          if (ttsAbortRef.current === controller) {
            ttsAbortRef.current = null;
          }
        }
      })();
    },
    [language, voiceEnabled, stopSpeaking, playBase64Audio, speakWithBrowserFallback],
  );

  const startRecording = useCallback(async () => {
    setVoiceError(null);
    setLivePreview('');
    unlockAudio();
    stopSpeaking();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setVoiceError('Microphone access is not available in this browser. Please type your message below.');
      setVoiceState('error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      let mimeType = '';
      if (typeof MediaRecorder !== 'undefined') {
        const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
        mimeType = candidates.find((c) => MediaRecorder.isTypeSupported?.(c)) || '';
      } else {
        cleanupMedia();
        setVoiceError('Audio recording is not supported on this browser. Please type your message.');
        setVoiceState('error');
        return;
      }

      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
      } catch {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const recordedType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: recordedType });
        const previewBackup = livePreviewRef.current.trim();
        cleanupMedia();

        if (blob.size < 250) {
          if (previewBackup) {
            setVoiceState('idle');
            onTranscript(previewBackup, 'Browser SpeechRecognition');
            return;
          }
          setVoiceError('No audio captured. Please tap the mic and speak clearly.');
          setVoiceState('error');
          return;
        }

        if (mountedRef.current) setVoiceState('processing');
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read audio recording.'));
            reader.readAsDataURL(blob);
          });

          const result = await transcribeAudio({
            audioBase64: base64,
            mimeType: recordedType,
            language,
          });
          if (!mountedRef.current) return;
          setActiveProvider(result.provider);
          setLivePreview(result.transcript);
          setVoiceState('idle');
          onTranscript(result.transcript, result.provider);
        } catch (err) {
          if (!mountedRef.current) return;
          if (previewBackup) {
            setVoiceState('idle');
            onTranscript(previewBackup, 'Browser SpeechRecognition (fallback)');
          } else {
            const msg = err instanceof Error ? err.message : 'Speech transcription failed.';
            setVoiceError(msg);
            setVoiceState('error');
          }
        }
      };

      recorder.onerror = () => {
        cleanupMedia();
        if (mountedRef.current) {
          setVoiceError('Microphone recording encountered an error. Please try again.');
          setVoiceState('error');
        }
      };

      recorder.start();
      setVoiceState('recording');

      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.lang = LANG_CONFIG[language].locale;
          rec.interimResults = true;
          rec.continuous = true;
          rec.onresult = (e) => {
            let text = '';
            for (let i = 0; i < e.results.length; i += 1) {
              text += e.results[i][0].transcript + ' ';
            }
            if (mountedRef.current) setLivePreview(text.trim());
          };
          rec.onerror = () => {};
          speechRecRef.current = rec;
          rec.start();
        } catch {
          // Non-fatal
        }
      }
    } catch (err) {
      cleanupMedia();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceError('Microphone permission was denied. Allow mic access in your browser settings or type below.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setVoiceError('No microphone detected on this device. Please connect a microphone or type below.');
      } else if (name === 'NotReadableError') {
        setVoiceError('Microphone is currently in use by another app. Close it and retry.');
      } else {
        setVoiceError('Could not start microphone recording. You can type your complaint below.');
      }
      setVoiceState('error');
    }
  }, [language, onTranscript, stopSpeaking, cleanupMedia, unlockAudio]);

  const stopRecording = useCallback(() => {
    try {
      speechRecRef.current?.stop();
    } catch {
      // ignore
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupMedia();
      setVoiceState('idle');
    }
  }, [cleanupMedia]);

  const toggleRecording = useCallback(() => {
    if (voiceState === 'recording') {
      stopRecording();
    } else if (voiceState !== 'processing') {
      void startRecording();
    }
  }, [voiceState, startRecording, stopRecording]);

  return {
    voiceState,
    setVoiceState,
    livePreview,
    setLivePreview,
    voiceError,
    setVoiceError,
    voiceEnabled,
    setVoiceEnabled,
    activeProvider,
    unlockAudio,
    toggleRecording,
    stopRecording,
    speak,
    stopSpeaking,
  };
}
