import React, { useState } from 'react';
import { Shield, AlertCircle, Loader2 } from 'lucide-react';
import { type User } from 'firebase/auth';

interface AdminLoginPageProps {
  user: User | null;
  isAdmin: boolean;
  onSignIn: () => Promise<void>;
  onGoToDashboard: () => void;
  onGoHome: () => void;
}

export const AdminLoginPage: React.FC<AdminLoginPageProps> = ({
  user,
  isAdmin,
  onSignIn,
  onGoToDashboard,
  onGoHome,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await onSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12 sm:py-16">
      <div className="glass rounded-3xl p-7 sm:p-8 space-y-5 text-center">
        <div className="mx-auto h-14 w-14 rounded-2xl glow-btn flex items-center justify-center text-white">
          <Shield className="w-7 h-7" />
        </div>
        <div>
          <h2 className="text-2xl font-extrabold text-white">Government Admin Access</h2>
          <p className="text-xs text-slate-400 mt-2">
            Sign in with your verified Google account. Access is enforced through server-verified Firebase role-based
            security rules — no passwords are stored in the browser.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-400/40 text-xs text-rose-200 flex items-start gap-2 text-left">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {user && !isAdmin && (
          <div className="p-4 rounded-xl bg-amber-950/40 border border-amber-400/40 text-xs text-amber-200 space-y-2 text-left">
            <div className="font-semibold">Signed in as {user.email}</div>
            <div>
              This account does not currently have an admin role. Ask an existing administrator to add your UID (
              <span className="font-mono break-all text-white">{user.uid}</span>) in the Admin Dashboard.
            </div>
          </div>
        )}

        {isAdmin ? (
          <button
            onClick={onGoToDashboard}
            className="glow-btn w-full py-3 rounded-xl font-semibold text-sm text-white cursor-pointer"
          >
            Open Admin Dashboard
          </button>
        ) : (
          <button
            onClick={() => void handleSignIn()}
            disabled={loading}
            className="glow-btn w-full py-3 rounded-xl font-semibold text-sm text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {user ? 'Switch Google Account' : 'Sign In with Google'}
          </button>
        )}

        <button
          onClick={onGoHome}
          className="text-xs text-slate-400 hover:text-cyan-300 cursor-pointer"
        >
          ← Back to Home
        </button>
      </div>
    </div>
  );
};
