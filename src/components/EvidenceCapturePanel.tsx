import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Camera,
  CheckCircle2,
  LocateFixed,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  AlertCircle,
  X,
} from 'lucide-react';
import { type EvidenceMetadata } from '../types';
import { detectDistrictByCoordinates, type APDistrictRecord } from '../data/apRoutingDatabase';
import { ComplaintLocationMap } from './ComplaintLocationMap';

interface EvidenceCapturePanelProps {
  evidence: EvidenceMetadata;
  onChange: (next: EvidenceMetadata) => void;
  onDistrictDetected?: (
    district: APDistrictRecord | null,
    lat: number,
    lng: number,
    resolvedAddress?: string,
  ) => void;
  mode?: 'all' | 'location' | 'camera';
  addressValue?: string;
  onAddressChange?: (value: string) => void;
  autoStart?: boolean;
  compact?: boolean;
}

async function computeSha256Hex(dataUrl: string): Promise<string> {
  try {
    const encoder = new TextEncoder();
    const bytes = encoder.encode(dataUrl);
    const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return `fnv_${dataUrl.length}_${Date.now()}`;
  }
}

function evaluateFraudRisk(ev: Pick<EvidenceMetadata, 'source' | 'gpsVerified' | 'gpsAccuracyMeters'>): {
  fraudRiskScore: number;
  fraudFlags: string[];
} {
  let score = 10;
  const flags: string[] = [];

  if (ev.source === 'none') {
    score += 35;
    flags.push('No photo evidence attached');
  } else if (ev.source === 'upload') {
    score += 22;
    flags.push('Uploaded gallery photo (live camera recommended to prevent stale/fake images)');
  }

  if (!ev.gpsVerified) {
    score += 35;
    flags.push('Live GPS location not verified');
  } else if (ev.gpsAccuracyMeters !== null && ev.gpsAccuracyMeters > 150) {
    score += 12;
    flags.push(`Low GPS accuracy (±${Math.round(ev.gpsAccuracyMeters)}m)`);
  }

  return {
    fraudRiskScore: Math.max(0, Math.min(100, score)),
    fraudFlags: flags,
  };
}

async function reverseGeocodeAddress(lat: number, lng: number): Promise<string> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat,
    )}&lon=${encodeURIComponent(lng)}&zoom=16&addressdetails=1`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return '';
    const data = (await res.json()) as {
      display_name?: string;
      address?: {
        road?: string;
        suburb?: string;
        neighbourhood?: string;
        village?: string;
        town?: string;
        city?: string;
        county?: string;
        state_district?: string;
      };
    };
    const a = data.address;
    if (a) {
      const parts = [
        a.road,
        a.neighbourhood || a.suburb,
        a.village || a.town || a.city,
        a.state_district || a.county,
      ].filter(Boolean);
      if (parts.length > 0) return parts.join(', ').slice(0, 220);
    }
    return (data.display_name || '').slice(0, 220);
  } catch {
    return '';
  } finally {
    window.clearTimeout(timer);
  }
}

export const EvidenceCapturePanel: React.FC<EvidenceCapturePanelProps> = ({
  evidence,
  onChange,
  onDistrictDetected,
  mode = 'all',
  addressValue = '',
  onAddressChange,
  autoStart = true,
  compact = false,
}) => {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(true);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [addressLoading, setAddressLoading] = useState(false);
  const [detectedDistrictName, setDetectedDistrictName] = useState<string>('');
  const [resolvedAddress, setResolvedAddress] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const evidenceRef = useRef(evidence);
  const mountedRef = useRef(true);
  const autoStartedRef = useRef(false);

  useEffect(() => {
    evidenceRef.current = evidence;
  }, [evidence]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (mountedRef.current) {
      setCameraOpen(false);
      setCameraStarting(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const startLiveCamera = useCallback(
    async (preferredFacing: 'environment' | 'user' = facingMode) => {
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera API is unavailable on this browser. Please upload a photo instead.');
        return;
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      setCameraStarting(true);
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: preferredFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch {
          // Fallback to any available camera (e.g. desktop webcam without facingMode)
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        setCameraOpen(true);
        setCameraStarting(false);
        setFacingMode(preferredFacing);

        if (navigator.mediaDevices.enumerateDevices) {
          void navigator.mediaDevices
            .enumerateDevices()
            .then((devices) => {
              if (!mountedRef.current) return;
              const videoInputs = devices.filter((d) => d.kind === 'videoinput');
              setHasMultipleCameras(videoInputs.length > 1);
            })
            .catch(() => {});
        }

        window.setTimeout(() => {
          if (videoRef.current && streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
            void videoRef.current.play().catch(() => {});
          }
        }, 40);
      } catch (err) {
        if (!mountedRef.current) return;
        setCameraStarting(false);
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError('Camera permission was denied. Tap "Open Live Camera" after allowing access, or upload a photo.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('No camera detected on this device. You can upload a photo from your device.');
        } else {
          setCameraError('Could not start camera automatically. Tap "Open Live Camera" to retry or upload a photo.');
        }
        stopCamera();
      }
    },
    [facingMode, stopCamera],
  );

  const applyCoordinates = useCallback(
    (lat: number, lng: number, acc: number | null) => {
      const current = evidenceRef.current;
      const hit = detectDistrictByCoordinates(lat, lng);

      const risk = evaluateFraudRisk({
        source: current.source,
        gpsVerified: true,
        gpsAccuracyMeters: acc,
      });

      onChange({
        ...current,
        gpsLat: lat,
        gpsLng: lng,
        gpsAccuracyMeters: acc,
        gpsVerified: true,
        ...risk,
      });

      if (hit) {
        setDetectedDistrictName(`${hit.district.name} (~${hit.distanceKm} km from district HQ)`);
      } else {
        setDetectedDistrictName('Outside AP district centroid range');
      }

      // Never fabricate an address — fetch real reverse-geocoded street address only
      setAddressLoading(true);
      void reverseGeocodeAddress(lat, lng).then((addr) => {
        if (!mountedRef.current) return;
        setAddressLoading(false);
        setResolvedAddress(addr);
        onDistrictDetected?.(hit ? hit.district : null, lat, lng, addr || undefined);
      });
    },
    [onChange, onDistrictDetected],
  );

  const captureLiveGps = useCallback(() => {
    setGpsError(null);
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported in this browser. Please enter your address manually.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!mountedRef.current) return;
        setGpsLoading(false);
        applyCoordinates(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
      },
      (err) => {
        if (!mountedRef.current) return;
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('Location permission denied. Allow GPS access in browser settings or enter your address manually.');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError('GPS position is currently unavailable. Try Refresh Location or enter your address manually.');
        } else if (err.code === err.TIMEOUT) {
          setGpsError('Location request timed out. Tap Refresh Location to retry or enter your address manually.');
        } else {
          setGpsError('Unable to auto-detect GPS right now. Tap Refresh Location or enter location manually.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 },
    );
  }, [applyCoordinates]);

  // Automatically detect live GPS & open live camera once per mode when mounted
  useEffect(() => {
    if (!autoStart || autoStartedRef.current) return;
    autoStartedRef.current = true;
    if (mode === 'all' || mode === 'location') {
      captureLiveGps();
    }
    if (mode === 'all' || mode === 'camera') {
      void startLiveCamera('environment');
    }
  }, [autoStart, mode, captureLiveGps, startLiveCamera]);

  const captureSnapshot = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setCameraError('Camera feed is still loading. Please wait a second and tap capture.');
      return;
    }

    const canvas = document.createElement('canvas');
    const maxW = 960;
    const scale = Math.min(1, maxW / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const nowText = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const gpsText =
      evidence.gpsVerified && evidence.gpsLat !== null && evidence.gpsLng !== null
        ? `GPS ${evidence.gpsLat.toFixed(5)}, ${evidence.gpsLng.toFixed(5)} (±${Math.round(evidence.gpsAccuracyMeters || 0)}m)`
        : 'GPS Pending';
    const barH = Math.max(38, Math.round(canvas.height * 0.08));
    ctx.fillStyle = 'rgba(4, 9, 26, 0.78)';
    ctx.fillRect(0, canvas.height - barH, canvas.width, barH);
    ctx.fillStyle = '#22d3ee';
    ctx.font = `bold ${Math.max(11, Math.round(barH * 0.34))}px monospace`;
    ctx.fillText(`JANASETU LIVE CAPTURE • ${nowText} • ${gpsText}`, 12, canvas.height - barH / 2 + 4);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    const hash = await computeSha256Hex(dataUrl);
    const approxBytes = Math.round((dataUrl.length * 3) / 4);
    const risk = evaluateFraudRisk({
      source: 'live_camera',
      gpsVerified: evidence.gpsVerified,
      gpsAccuracyMeters: evidence.gpsAccuracyMeters,
    });

    onChange({
      ...evidence,
      source: 'live_camera',
      photoHash: hash,
      capturedAt: new Date().toISOString(),
      mimeType: 'image/jpeg',
      sizeBytes: approxBytes,
      previewDataUrl: dataUrl,
      ...risk,
    });

    stopCamera();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setCameraError('Please select a valid image file (JPEG, PNG, or WebP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setCameraError('Image exceeds 5MB limit. Please choose a smaller image.');
      return;
    }
    setCameraError(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const dataUrl = String(reader.result || '');
      const hash = await computeSha256Hex(dataUrl);
      const current = evidenceRef.current;
      const risk = evaluateFraudRisk({
        source: 'upload',
        gpsVerified: current.gpsVerified,
        gpsAccuracyMeters: current.gpsAccuracyMeters,
      });
      onChange({
        ...current,
        source: 'upload',
        photoHash: hash,
        capturedAt: new Date().toISOString(),
        mimeType: file.type,
        sizeBytes: file.size,
        previewDataUrl: dataUrl,
        ...risk,
      });
    };
    reader.readAsDataURL(file);
  };

  const clearPhoto = () => {
    const risk = evaluateFraudRisk({
      source: 'none',
      gpsVerified: evidence.gpsVerified,
      gpsAccuracyMeters: evidence.gpsAccuracyMeters,
    });
    onChange({
      ...evidence,
      source: 'none',
      photoHash: '',
      capturedAt: '',
      mimeType: '',
      sizeBytes: 0,
      previewDataUrl: undefined,
      ...risk,
    });
  };

  const trustLevel =
    evidence.fraudRiskScore <= 25
      ? { label: 'High Trust (Live Verified)', cls: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300' }
      : evidence.fraudRiskScore <= 55
      ? { label: 'Medium Trust', cls: 'border-amber-400/40 bg-amber-500/15 text-amber-200' }
      : { label: 'Low Verification', cls: 'border-rose-400/40 bg-rose-500/15 text-rose-200' };

  const showLocation = mode === 'all' || mode === 'location';
  const showCamera = mode === 'all' || mode === 'camera';

  return (
    <div className="space-y-6">
      {/* SECTION: ISSUE LOCATION (matches Screenshots 2 & 3) */}
      {showLocation && (
        <div className={`glass rounded-3xl ${compact ? 'p-5 sm:p-6' : 'p-6'} space-y-4 border-cyan-400/25`}>
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">Issue Location (Required)</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Automatically detects your location using device GPS when available. Click Refresh Location to detect again, or edit manually.
              </p>
            </div>
            <button
              type="button"
              onClick={captureLiveGps}
              disabled={gpsLoading}
              className="glow-btn shrink-0 px-4 py-2.5 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {gpsLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}
              {gpsLoading ? 'Detecting...' : 'Refresh Location'}
            </button>
          </div>

          {onAddressChange && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-200">
                Confirmed Address / Landmark
              </label>
              <input
                value={addressValue}
                onChange={(e) => onAddressChange(e.target.value)}
                placeholder="Waiting for GPS or enter street, area, mandal, ward, AP district..."
                maxLength={240}
                className="w-full rounded-xl bg-slate-950/90 border border-cyan-400/35 px-4 py-3 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>
                  {addressLoading
                    ? 'Source: Looking up street address from GPS...'
                    : evidence.gpsVerified
                    ? `Source: Browser GPS (editable)${detectedDistrictName ? ` • ${detectedDistrictName}` : ''}`
                    : 'Source: Manual entry (allow GPS for automatic detection)'}
                </span>
                <span>{addressValue.length}/240</span>
              </div>
            </div>
          )}

          {gpsError && (
            <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-400/30 text-xs text-amber-200 flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{gpsError}</span>
            </div>
          )}

          {!onAddressChange && evidence.gpsVerified && evidence.gpsLat !== null && evidence.gpsLng !== null && (
            <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 text-xs text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>
                {resolvedAddress || `${evidence.gpsLat.toFixed(5)}, ${evidence.gpsLng.toFixed(5)}`}
                {detectedDistrictName && ` (${detectedDistrictName})`}
              </span>
            </div>
          )}

          <ComplaintLocationMap
            lat={evidence.gpsLat}
            lng={evidence.gpsLng}
            accuracyMeters={evidence.gpsAccuracyMeters}
            loading={gpsLoading}
            onRequestGps={captureLiveGps}
            onPinMove={(newLat, newLng) => applyCoordinates(newLat, newLng, null)}
          />
        </div>
      )}

      {/* SECTION: LIVE CAMERA & PHOTO EVIDENCE (matches Screenshot 4 top) */}
      {showCamera && (
        <div className={`glass rounded-3xl ${compact ? 'p-5 sm:p-6' : 'p-6'} space-y-4 border-cyan-400/25`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-base font-bold text-white">
              <ShieldCheck className="w-4 h-4 text-cyan-300" />
              Live Camera & Photo Evidence
            </div>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${trustLevel.cls}`}>
              {trustLevel.label} • Risk {evidence.fraudRiskScore}/100
            </span>
          </div>

          {/* Live Camera Viewfinder */}
          {cameraOpen ? (
            <div className="space-y-3">
              <div className="relative rounded-2xl overflow-hidden border border-cyan-400/45 bg-black">
                <video ref={videoRef} playsInline muted autoPlay className="w-full h-64 sm:h-80 object-cover" />
                <div className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-rose-600/90 text-[10px] font-bold text-white flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                  LIVE CAMERA ({facingMode === 'environment' ? 'REAR' : 'FRONT'})
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void captureSnapshot()}
                  className="glow-btn px-5 py-2.5 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-4 h-4" /> Capture Photo
                </button>
                <button
                  type="button"
                  onClick={() => void startLiveCamera(facingMode === 'environment' ? 'user' : 'environment')}
                  disabled={!hasMultipleCameras}
                  title={hasMultipleCameras ? 'Switch between front and rear camera' : 'Only one camera detected'}
                  className="px-4 py-2.5 rounded-xl bg-slate-900/90 border border-slate-700 hover:border-cyan-400/40 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Switch Camera
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-4 py-2.5 rounded-xl bg-slate-900/90 border border-slate-700 hover:border-rose-400/40 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" /> Close Camera
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900/70 hover:border-slate-500 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer transition sm:ml-auto"
                >
                  <Upload className="w-3.5 h-3.5" /> Upload Photo
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => void startLiveCamera(facingMode)}
                disabled={cameraStarting}
                className="glow-btn px-4 py-2.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {cameraStarting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                {evidence.previewDataUrl ? 'Retake Live Photo' : 'Open Live Camera'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900/70 hover:border-slate-500 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer transition"
              >
                <Upload className="w-3.5 h-3.5" /> Upload Photo
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleFileUpload(e)}
            className="hidden"
          />

          {/* Photo Preview */}
          {evidence.previewDataUrl && (
            <div className="flex flex-col sm:flex-row gap-3 items-start p-3 rounded-xl bg-slate-950/80 border border-slate-800">
              <img
                src={evidence.previewDataUrl}
                alt="Captured civic evidence"
                className="w-full sm:w-40 h-28 object-cover rounded-lg border border-slate-700"
              />
              <div className="flex-1 min-w-0 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-bold ${
                      evidence.source === 'live_camera' ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {evidence.source === 'live_camera' ? 'Live Camera Snapshot (Watermarked)' : 'Gallery Upload (Higher Fraud Risk)'}
                  </span>
                  <button
                    type="button"
                    onClick={clearPhoto}
                    className="text-rose-300 hover:text-rose-200 p-1 cursor-pointer"
                    aria-label="Remove photo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-slate-400">
                  SHA-256: <span className="font-mono text-slate-300">{evidence.photoHash.slice(0, 20)}...</span>
                </div>
                <div className="text-slate-500">
                  Size: {Math.max(1, Math.round(evidence.sizeBytes / 1024))} KB • Hash stored for duplicate detection.
                </div>
              </div>
            </div>
          )}

          {cameraError && (
            <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-400/30 text-xs text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          {evidence.fraudFlags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-300">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>{evidence.fraudFlags.join(' • ')}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
