import React from 'react';
import { CATEGORY_DEFAULT_DEPT, AP_26_DISTRICTS, VERIFIED_OFFICIAL_CONTACTS } from '../data/apRoutingDatabase';
import { type IntegrationStatus } from '../types';
import { CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';

interface AboutPageProps {
  integrations: IntegrationStatus | null;
}

export const AboutPage: React.FC<AboutPageProps> = ({ integrations }) => {
  return (
    <div className="max-w-6xl mx-auto px-4 py-10 sm:py-12 space-y-8">
      <div className="text-center">
        <h1 className="text-3xl font-extrabold text-white">About JANASETU AI</h1>
        <p className="mt-2 text-slate-300">
          Multilingual Voice AI & Andhra Pradesh 26-District Smart Official Routing Platform.
        </p>
      </div>

      {/* 10 Official AP Categories */}
      <div className="glass rounded-3xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-white">10 Supported Civic Complaint Categories</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Object.entries(CATEGORY_DEFAULT_DEPT).map(([issue, dept]) => (
            <div key={issue} className="p-4 rounded-xl bg-slate-950/80 border border-slate-800">
              <div className="text-[10px] uppercase text-slate-400">Category</div>
              <div className="font-bold text-white text-sm">{issue}</div>
              <div className="text-[10px] uppercase text-cyan-400 mt-2">Default Department</div>
              <div className="text-xs font-semibold text-cyan-200">{dept}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Verified AP Coverage & Integration Status */}
      <div className="glass rounded-3xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-white">Connected Services, AI Engines & Credentials Status</h2>
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex items-start gap-3">
            {integrations?.geminiConfigured ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-semibold text-white">Gemini AI Classification & Audio</div>
              <div className="text-slate-400 mt-0.5">
                {integrations?.classificationEngine || 'Checking server connection...'}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex items-start gap-3">
            {integrations?.xaiConfigured && integrations.xaiAuthValid !== false ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-semibold text-white">xAI (Grok) Secondary Classification</div>
              <div className="text-slate-400 mt-0.5">
                {integrations?.xaiEngine || 'Add XAI_API_KEY in Settings > Secrets to enable xAI.'}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex items-start gap-3">
            {integrations?.sarvamConfigured && integrations.sarvamAuthValid !== false ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-semibold text-white">Sarvam AI Multilingual Speech</div>
              <div className="text-slate-400 mt-0.5">
                {integrations?.sarvamConfigured && integrations.sarvamAuthValid === false
                  ? 'SARVAM_API_KEY rejected. Check Settings > Secrets. Using Gemini & Browser Voice automatically.'
                  : integrations?.sarvamConfigured
                  ? 'Active: saaras:v4 (STT), mayura:v1 (Translation), bulbul:v3 (TTS).'
                  : 'Optional SARVAM_API_KEY not configured. Gemini & Browser Voice handle speech automatically.'}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex items-start gap-3">
            {integrations?.emailServiceConfigured ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-semibold text-white">Official Email Forwarding (Resend)</div>
              <div className="text-slate-400 mt-0.5">
                {integrations?.emailEngine || 'Requires RESEND_API_KEY & EMAIL_FROM server secrets. Blocks UNVERIFIED emails.'}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex items-start gap-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-white">AP 26-District Routing Database & Firestore</div>
              <div className="text-slate-400 mt-0.5">
                {AP_26_DISTRICTS.length} districts indexed, {VERIFIED_OFFICIAL_CONTACTS.length} verified official portals & utilities (MeeKosam, CPGRAMS, CDMA, GVMC, VMC, GMC, MCT, KMC, AMC, APEPDCL, APCPDCL, APSPDCL, APPCB).
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-white">Direct Government Portal API</div>
              <div className="text-slate-400 mt-0.5">
                Requires official government authorization (MeeKosam PGRS / CPGRAMS API access). JANASETU never simulates external registration and instead opens verified official portals + generates printable submission packets.
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Verified Official Portals */}
      <div className="glass rounded-3xl p-6 space-y-3">
        <h2 className="text-lg font-bold text-white">Primary Verified Government Sources</h2>
        <div className="flex flex-wrap gap-2.5 text-xs">
          {[
            ['AP MeeKosam PGRS (1100)', 'https://meekosam.ap.gov.in/'],
            ['CPGRAMS (India)', 'https://pgportal.gov.in/'],
            ['CDMA Andhra Pradesh', 'https://cdma.ap.gov.in/'],
            ['GVMC Visakhapatnam', 'https://www.gvmc.gov.in/'],
            ['APEPDCL (1912)', 'https://www.apeasternpower.com/'],
            ['APCPDCL (1912)', 'https://www.apcpdcl.in/'],
            ['APSPDCL (1912)', 'https://www.apspdcl.in/'],
            ['APPCB Pollution Control', 'https://pcb.ap.gov.in/'],
          ].map(([label, url]) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl border border-slate-700 bg-slate-950/70 text-cyan-200 hover:border-cyan-400/50 inline-flex items-center gap-1.5"
            >
              {label} <ExternalLink className="w-3 h-3" />
            </a>
          ))}
        </div>
      </div>
    </div>
  );
};
