import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Mail,
  MapPin,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Building2,
} from 'lucide-react';
import { AP_26_DISTRICTS } from '../data/apRoutingDatabase';
import { type EvidenceMetadata, type OfficialRoutingResult } from '../types';
import { forwardComplaintEmailApi, generateSubmissionPacketApi } from '../services/api';

interface SmartRoutingPanelProps {
  routing: OfficialRoutingResult;
  complaintCode?: string;
  govRegistrationId?: string;
  category: string;
  priority: string;
  location: string;
  summary: string;
  rawTranscript: string;
  recommendedAction?: string;
  evidence?: EvidenceMetadata;
  selectedDistrictCode?: string;
  onDistrictChange?: (districtCode: string) => void;
  showForwardActions?: boolean;
  onEmailResult?: (status: string, message: string) => void;
}

export const SmartRoutingPanel: React.FC<SmartRoutingPanelProps> = ({
  routing,
  complaintCode = 'DRAFT',
  govRegistrationId = '',
  category,
  priority,
  location,
  summary,
  rawTranscript,
  recommendedAction,
  evidence,
  selectedDistrictCode,
  onDistrictChange,
  showForwardActions = true,
  onEmailResult,
}) => {
  const [copiedPacket, setCopiedPacket] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const handleCopyPacket = async () => {
    try {
      const res = await generateSubmissionPacketApi({
        complaintCode,
        govRegistrationId,
        category,
        priority,
        summary,
        rawTranscript,
        location,
        districtCode: routing.districtCode !== 'STATE' ? routing.districtCode : undefined,
        mandal: routing.mandalOrMunicipality,
        ward: routing.ward,
        gpsLat: evidence?.gpsLat ?? null,
        gpsLng: evidence?.gpsLng ?? null,
        gpsAccuracy: evidence?.gpsAccuracyMeters ?? null,
        evidenceSource: evidence?.source || 'none',
        photoHash: evidence?.photoHash || '',
        recommendedAction,
      });
      await navigator.clipboard.writeText(res.text);
      setCopiedPacket(true);
      setActionNotice({ type: 'ok', text: 'Formatted complaint packet copied. Paste it into the official portal.' });
      window.setTimeout(() => setCopiedPacket(false), 2000);
    } catch {
      setActionNotice({ type: 'err', text: 'Could not copy packet right now. Try downloading instead.' });
    }
  };

  const handleDownloadPacket = async () => {
    setDownloading(true);
    try {
      const res = await generateSubmissionPacketApi({
        complaintCode,
        govRegistrationId,
        category,
        priority,
        summary,
        rawTranscript,
        location,
        districtCode: routing.districtCode !== 'STATE' ? routing.districtCode : undefined,
        mandal: routing.mandalOrMunicipality,
        ward: routing.ward,
        gpsLat: evidence?.gpsLat ?? null,
        gpsLng: evidence?.gpsLng ?? null,
        gpsAccuracy: evidence?.gpsAccuracyMeters ?? null,
        evidenceSource: evidence?.source || 'none',
        photoHash: evidence?.photoHash || '',
        recommendedAction,
      });
      const blob = new Blob([res.text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setActionNotice({ type: 'ok', text: `Downloaded ${res.filename} for manual submission.` });
    } catch {
      setActionNotice({ type: 'err', text: 'Failed to generate complaint document.' });
    } finally {
      setDownloading(false);
    }
  };

  const handleSendOfficialEmail = async () => {
    setSendingEmail(true);
    setActionNotice(null);
    try {
      const res = await forwardComplaintEmailApi({
        complaintCode,
        officialEmail: routing.officialEmail,
        verificationStatus: routing.verificationStatus,
        active: true,
        category,
        department: routing.department,
        priority,
        location,
        districtCode: routing.districtCode !== 'STATE' ? routing.districtCode : undefined,
        summary,
        rawTranscript,
        gpsLat: evidence?.gpsLat ?? null,
        gpsLng: evidence?.gpsLng ?? null,
        gpsAccuracy: evidence?.gpsAccuracyMeters ?? null,
        evidenceSource: evidence?.source || 'none',
        photoHash: evidence?.photoHash || '',
        evidenceImageBase64: evidence?.previewDataUrl,
      });
      if (res.status === 'SUCCESS') {
        const msg = `Official email sent to ${res.recipientEmail}.`;
        setActionNotice({ type: 'ok', text: msg });
        onEmailResult?.('SUCCESS', msg);
      } else if (res.status === 'NOT_CONFIGURED') {
        const msg = res.error || 'Email service requires RESEND_API_KEY & EMAIL_FROM in server secrets.';
        setActionNotice({ type: 'warn', text: msg });
        onEmailResult?.('NOT_CONFIGURED', msg);
      } else {
        const msg = res.error || 'Email forwarding blocked or failed.';
        setActionNotice({ type: 'err', text: msg });
        onEmailResult?.(res.status, msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Email request failed.';
      setActionNotice({ type: 'err', text: msg });
      onEmailResult?.('FAILED', msg);
    } finally {
      setSendingEmail(false);
    }
  };

  const verified = routing.verificationStatus === 'VERIFIED';

  return (
    <div className="rounded-2xl bg-slate-950/85 border border-cyan-400/35 p-4 space-y-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2 font-bold text-sm text-cyan-200">
          <Building2 className="w-4 h-4 text-cyan-400" />
          Smart Official Routing (AP 26 Districts)
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 border ${
            verified
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
              : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
          }`}
        >
          {verified ? <ShieldCheck className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
          {routing.verificationStatus}
        </span>
      </div>

      {/* Optional District Override Dropdown */}
      {onDistrictChange && (
        <div className="space-y-1">
          <label className="text-[11px] text-slate-400 flex items-center gap-1">
            <MapPin className="w-3 h-3 text-cyan-400" /> Andhra Pradesh District (Auto-detected, override if needed)
          </label>
          <select
            value={selectedDistrictCode || (routing.districtCode !== 'STATE' ? routing.districtCode : '')}
            onChange={(e) => onDistrictChange(e.target.value)}
            className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="">Auto-detect from location / GPS</option>
            {AP_26_DISTRICTS.map((d) => (
              <option key={d.districtCode} value={d.districtCode}>
                {d.name} ({d.districtCode}) — {d.discom}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Routing Details Grid */}
      <div className="grid sm:grid-cols-2 gap-2.5">
        <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
          <div className="text-slate-400 text-[10px] uppercase">District & Jurisdiction</div>
          <div className="font-semibold text-white mt-0.5">
            {routing.districtName} ({routing.districtCode})
          </div>
          <div className="text-slate-300 mt-0.5">
            Level: <span className="capitalize text-cyan-300">{routing.jurisdictionLevel}</span>
            {routing.mandalOrMunicipality ? ` • ${routing.mandalOrMunicipality}` : ''}
            {routing.ward ? ` • Ward ${routing.ward}` : ''}
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
          <div className="text-slate-400 text-[10px] uppercase">Responsible Department & Office</div>
          <div className="font-semibold text-cyan-200 mt-0.5">{routing.department}</div>
          <div className="text-slate-400 mt-0.5">{routing.responsibleOffice}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
          <div className="text-slate-400 text-[10px] uppercase">Verified Contact & Helpline</div>
          <div className="flex items-center gap-1.5 text-white font-semibold mt-0.5">
            <PhoneCall className="w-3 h-3 text-emerald-400" /> Helpline: {routing.helpline || '1100 (AP MeeKosam)'}
          </div>
          <div className="text-slate-400 mt-0.5">
            {routing.officialEmail ? (
              <span>Verified Email: <span className="text-emerald-300">{routing.officialEmail}</span></span>
            ) : (
              'No direct verified email published — submit via official portal'
            )}
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
          <div className="text-slate-400 text-[10px] uppercase">Channel & Portal Status</div>
          <div className="text-white font-semibold mt-0.5 capitalize">
            Primary: {routing.submissionChannel === 'email' ? 'Verified Email / Portal' : 'Official Portal + Manual Packet'}
          </div>
          <div className="text-amber-300/90 mt-0.5 text-[11px]">
            Direct Portal API: Unauthorized (no automatic push simulated)
          </div>
        </div>
      </div>

      {/* Verification metadata line */}
      <div className="text-[11px] text-slate-400 leading-relaxed">
        {routing.routingReason} Last verified: <strong className="text-slate-300">{routing.lastVerifiedDate}</strong>.
        {routing.sourceUrl && (
          <>
            {' '}
            Source:{' '}
            <a
              href={routing.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-400 underline hover:text-cyan-300"
            >
              {routing.sourceUrl}
            </a>
          </>
        )}
      </div>

      {/* 3 Honest Submission Channels */}
      {showForwardActions && (
        <div className="flex flex-wrap gap-2 pt-1">
          <a
            href={routing.portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="glow-btn px-3.5 py-2 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open Official Portal
          </a>

          <button
            type="button"
            onClick={() => void handleSendOfficialEmail()}
            disabled={sendingEmail || !routing.autoForwardEligible}
            title={
              routing.autoForwardEligible
                ? `Send verified email to ${routing.officialEmail}`
                : 'Disabled: requires a VERIFIED active official email address'
            }
            className="px-3.5 py-2 rounded-xl border border-cyan-400/40 bg-cyan-500/10 text-xs font-semibold text-cyan-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {sendingEmail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
            Forward via Email
          </button>

          <button
            type="button"
            onClick={() => void handleCopyPacket()}
            className="px-3.5 py-2 rounded-xl border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer hover:border-cyan-400/40"
          >
            {copiedPacket ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedPacket ? 'Copied!' : 'Copy Packet'}
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadPacket()}
            disabled={downloading}
            className="px-3.5 py-2 rounded-xl border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer hover:border-cyan-400/40 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Download .txt
          </button>

          <a
            href={routing.secondaryChannelUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 rounded-xl border border-slate-700 text-[11px] text-slate-300 inline-flex items-center gap-1 hover:border-slate-500"
          >
            CPGRAMS <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}

      {actionNotice && (
        <div
          className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
            actionNotice.type === 'ok'
              ? 'border-emerald-400/40 bg-emerald-950/40 text-emerald-200'
              : actionNotice.type === 'warn'
              ? 'border-amber-400/40 bg-amber-950/40 text-amber-200'
              : 'border-rose-400/40 bg-rose-950/40 text-rose-200'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{actionNotice.text}</span>
        </div>
      )}
    </div>
  );
};
