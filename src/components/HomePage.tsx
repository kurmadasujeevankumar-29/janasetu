import React from 'react';
import { Activity, Cpu, Globe, Mic, Search, Sparkles } from 'lucide-react';
import { type AppPage } from '../types';

interface HomePageProps {
  setPage: (page: AppPage) => void;
}

export const HomePage: React.FC<HomePageProps> = React.memo(({ setPage }) => {
  return (
    <div className="max-w-7xl mx-auto px-4 py-8 sm:py-12 space-y-12 sm:space-y-16">
      <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        <div className="lg:col-span-7 space-y-5 sm:space-y-6">
          <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-cyan-400/30 bg-cyan-500/10 text-xs font-semibold text-cyan-300">
            <Sparkles className="w-3.5 h-3.5" /> Smart Public Grievance AI
          </span>
          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold leading-tight">
            Your Voice. Your Rights.{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-cyan-300 to-white">
              Your Solution.
            </span>
          </h1>
          <p className="text-base sm:text-lg text-slate-300 max-w-2xl">
            Report public problems in your own language. Let AI find the right department for you.
          </p>
          <div className="flex flex-col sm:flex-row flex-wrap gap-3 sm:gap-4">
            <button
              onClick={() => setPage('report')}
              className="glow-btn px-7 py-4 rounded-2xl font-semibold flex items-center justify-center gap-2.5 text-white cursor-pointer"
            >
              <Mic className="w-5 h-5" /> Report an Issue
            </button>
            <button
              onClick={() => setPage('track')}
              className="px-7 py-4 rounded-2xl border border-cyan-400/40 bg-slate-900/70 font-semibold text-cyan-200 flex items-center justify-center gap-2.5 hover:border-cyan-300 transition cursor-pointer"
            >
              <Search className="w-5 h-5 text-cyan-400" /> Track My Complaint
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 glass rounded-3xl p-8 text-center animate-float">
          <button
            onClick={() => setPage('report')}
            aria-label="Open Voice Assistant"
            className="mx-auto h-32 w-32 sm:h-36 sm:w-36 rounded-full glow-btn flex items-center justify-center ring-8 ring-cyan-400/15 cursor-pointer"
          >
            <Mic className="w-12 h-12 sm:w-14 sm:h-14 text-white" />
          </button>
          <div className="mt-4 flex justify-center gap-1.5 h-8 items-center">
            {[0.4, 0.8, 1, 0.6, 0.9, 0.5, 0.85, 0.45].map((h, i) => (
              <span
                key={i}
                style={{ height: `${h * 28}px`, animationDelay: `${i * 90}ms` }}
                className="w-1.5 rounded-full bg-cyan-300 animate-wave"
              />
            ))}
          </div>
          <p className="mt-3 text-sm text-cyan-300 font-semibold">Click Orb to Speak a Grievance</p>
          <p className="mt-1 text-xs text-slate-400">English • తెలుగు • हिन्दी</p>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
        {[
          {
            icon: Mic,
            title: 'AI Voice Assistance',
            desc: 'Simply speak about civic problems using real microphone input and hear spoken AI replies.',
          },
          {
            icon: Globe,
            title: 'Multilingual Support',
            desc: 'Supports English, Telugu, and Hindi voice recognition, understanding, and speech playback.',
          },
          {
            icon: Cpu,
            title: 'AP 26-District Smart Routing',
            desc: 'Matches district, mandal/ULB, and ward to verified official portals (MeeKosam, GVMC, VMC, APEPDCL, APCPDCL, APSPDCL).',
          },
          {
            icon: Activity,
            title: 'Live Camera, GPS & Tracking',
            desc: 'Watermarked live photo & GPS verification reduce fraud, paired with 8-stage dual-ID tracking.',
          },
        ].map(({ icon: CardIcon, title, desc }) => (
          <div key={title} className="glass rounded-2xl p-6">
            <div className="h-11 w-11 rounded-xl bg-blue-600/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 mb-4">
              <CardIcon className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-lg text-white">{title}</h3>
            <p className="mt-2 text-sm text-slate-300">{desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
});
