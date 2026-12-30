import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Search, AlertCircle, ExternalLink, ShieldCheck, Camera, MapPin } from 'lucide-react';
import { AP_STAGES, LEGACY_STAGES } from '../constants';
import { type ComplaintRecord, type PublicTrackingRecord } from '../types';
import { lookupPublicTracking, formatTimestamp } from '../firebase';

interface TrackPageProps {
  initialCode: string;
  userComplaints: ComplaintRecord[];
  onCodeChange: (code: string) => void;
}

export const TrackPage: React.FC<TrackPageProps> = ({
  initialCode,
  userComplaints,
  onCodeChange,
}) => {
  const [inputCode, setInputCode] = useState(initialCode);
  const [tracked, setTracked] = useState<PublicTrackingRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedCode, setSearchedCode] = useState('');

  const performLookup = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim().toUpperCase();
      if (!code) return;
      setLoading(true);
      setError(null);
      setSearchedCode(code);
      onCodeChange(code);
      try {
        const result = await lookupPublicTracking(code);
        setTracked(result);
      } catch {
        setError('Could not retrieve ticket status. Verify the ID format (e.g., JSA-2026-VSP1).');
        setTracked(null);
      } finally {
        setLoading(false);
      }
    },
    [onCodeChange],
  );

  useEffect(() => {
    if (initialCode) {
      setInputCode(initialCode);
      void performLookup(initialCode);
    }
  }, [initialCode, performLookup]);

  const stagesList =
    tracked && (LEGACY_STAGES as readonly string[]).includes(tracked.status)
      ? LEGACY_STAGES
      : AP_STAGES;

  const activeIdx = tracked ? stagesList.indexOf(tracked.status as never) : -1;
  const isRejected = tracked?.status === 'Rejected';
  const isResolved = tracked?.status === 'Resolved' || tracked?.status === 'Issue Resolved';

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 sm:py-10 space-y-8">
      <div className="text-center">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white">Complaint Tracking Dashboard</h1>
        <p className="text-sm text-slate-400 mt-1">
          Enter your JANASETU internal ID to inspect routing, official portal status, and resolution progress.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void performLookup(inputCode);
          }}
          className="max-w-lg mx-auto mt-5 flex gap-2 glass p-2 rounded-2xl"
        >
          <input
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value)}
            placeholder="Enter ID (e.g. JSA-2026-VSP1)"
            className="flex-1 min-w-0 bg-transparent px-3 py-2 text-sm text-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="glow-btn px-5 py-2 rounded-xl text-sm font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Track
          </button>
        </form>

        {userComplaints.length > 0 && (
          <div className="mt-4 flex flex-wrap justify-center items-center gap-2">
            <span className="text-xs text-slate-400">Your recent tickets:</span>
            {userComplaints.slice(0, 6).map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  setInputCode(c.complaintCode);
                  void performLookup(c.complaintCode);
                }}
                className={`px-3 py-1 rounded-full text-xs font-mono border cursor-pointer transition ${
                  searchedCode === c.complaintCode
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700 text-slate-300 hover:border-cyan-400/50'
                }`}
              >
                {c.complaintCode}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="glass rounded-2xl p-5 max-w-md mx-auto border-rose-400/40 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && !searchedCode && (
        <div className="glass rounded-2xl p-8 text-center max-w-md mx-auto text-sm text-slate-300">
          Enter a JANASETU ticket ID above to view its live routing details and status timeline.
        </div>
      )}

      {!loading && !error && searchedCode && !tracked && (
        <div className="glass rounded-2xl p-8 text-center max-w-md mx-auto text-sm text-slate-300">
          No complaint found for <span className="font-mono text-cyan-300">{searchedCode}</span>.
        </div>
      )}

      {tracked && (
        <div className="grid lg:grid-cols-12 gap-6 sm:gap-8">
          <div className="lg:col-span-5 glass rounded-2xl p-6 space-y-4">
            <div className="border-b border-slate-800 pb-3 space-y-2">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <div className="text-[10px] uppercase text-slate-400">JANASETU Internal ID</div>
                  <span className="font-mono text-xl font-extrabold text-cyan-300">
                    {tracked.complaintCode}
                  </span>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold ${
                    isResolved
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : isRejected
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-blue-500/20 text-cyan-300'
                  }`}
                >
                  {tracked.status}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs flex justify-between items-center gap-2">
                <span className="text-slate-400">Govt Registration ID:</span>
                <span className="font-mono font-bold text-amber-200">
                  {tracked.govRegistrationId || 'Not yet registered'}
                </span>
              </div>
            </div>

            <div className="text-sm text-slate-100 font-bold">{tracked.category}</div>
            <div className="text-xs space-y-1.5 text-slate-300">
              <div><strong>Department:</strong> {tracked.department}</div>
              {tracked.districtName && (
                <div>
                  <strong>AP District:</strong> {tracked.districtName} ({tracked.districtCode})
                  {tracked.jurisdictionLevel && ` • ${tracked.jurisdictionLevel}`}
                </div>
              )}
              {tracked.responsibleOffice && (
                <div><strong>Office:</strong> {tracked.responsibleOffice}</div>
              )}
              <div><strong>General Area:</strong> {tracked.generalArea}</div>
              <div><strong>Priority:</strong> {tracked.priority}</div>
              {tracked.helpline && (
                <div><strong>Verified Helpline:</strong> {tracked.helpline}</div>
              )}
              <div><strong>Last Updated:</strong> {formatTimestamp(tracked.updatedAt)}</div>
            </div>

            <div className="flex flex-wrap gap-2 text-[11px]">
              {tracked.contactVerificationStatus === 'VERIFIED' && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" /> Verified Channel
                </span>
              )}
              {tracked.evidenceSource === 'live_camera' && (
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-200 border border-cyan-400/30 inline-flex items-center gap-1">
                  <Camera className="w-3 h-3" /> Live Camera Proof
                </span>
              )}
              {tracked.gpsVerified && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/30 inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> GPS Verified
                </span>
              )}
            </div>

            {tracked.portalUrl && (
              <a
                href={tracked.portalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="glow-btn w-full py-2.5 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Official Government Portal
              </a>
            )}

            {tracked.estimatedResolution && (
              <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-400/30 text-xs">
                <div className="text-cyan-300 font-semibold">Department Estimated Resolution</div>
                <div className="text-white mt-0.5">{tracked.estimatedResolution}</div>
              </div>
            )}
            {tracked.remarks && (
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-xs">
                <div className="text-slate-400 font-semibold">Remarks</div>
                <div className="text-slate-200 mt-0.5">{tracked.remarks}</div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 glass rounded-2xl p-6 space-y-2.5">
            <h3 className="font-bold text-lg text-white mb-4">
              {stagesList.length}-Stage Complaint Lifecycle
            </h3>
            {stagesList.map((stage, idx) => {
              const done =
                !isRejected &&
                (idx < activeIdx || (isResolved && (stage === 'Resolved' || stage === 'Issue Resolved')));
              const active = idx === activeIdx && !isResolved;
              const rejectedNode = stage === 'Rejected' && isRejected;
              return (
                <div
                  key={stage}
                  className={`flex items-center justify-between gap-2 p-3 rounded-xl border ${
                    rejectedNode
                      ? 'border-rose-500/50 bg-rose-950/30'
                      : done
                      ? 'border-emerald-500/40 bg-emerald-950/20'
                      : active
                      ? 'border-cyan-400/50 bg-blue-950/40'
                      : 'border-slate-800 bg-slate-950/50'
                  }`}
                >
                  <span
                    className={`text-sm font-semibold ${
                      rejectedNode
                        ? 'text-rose-300'
                        : done
                        ? 'text-emerald-300'
                        : active
                        ? 'text-cyan-300'
                        : 'text-slate-400'
                    }`}
                  >
                    {idx + 1}. {stage}
                  </span>
                  <span
                    className={`text-xs px-2.5 py-0.5 rounded-full font-semibold shrink-0 ${
                      rejectedNode
                        ? 'bg-rose-500/20 text-rose-300'
                        : done
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : active
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {rejectedNode ? 'Rejected' : done ? 'Completed' : active ? 'Current' : 'Pending'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
