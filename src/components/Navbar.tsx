import React, { useState } from 'react';
import { Bell, LogOut, Menu, Mic, Shield, Search, Home, Info, X } from 'lucide-react';
import { type User } from 'firebase/auth';
import { type AppPage, type NotificationRecord } from '../types';
import { formatTimestamp } from '../firebase';

interface NavbarProps {
  page: AppPage;
  setPage: (p: AppPage) => void;
  user: User | null;
  isAdmin: boolean;
  notifications: NotificationRecord[];
  onMarkAllRead: () => void;
  onSelectNotification: (n: NotificationRecord) => void;
  onSignOut: () => void;
  onSignIn: () => void;
}

const NAV_ITEMS: { id: AppPage; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home },
  { id: 'report', label: 'Report Complaint', shortLabel: 'Report', icon: Mic },
  { id: 'track', label: 'Track Complaint', shortLabel: 'Track', icon: Search },
  { id: 'about', label: 'About Us', shortLabel: 'About', icon: Info },
];

export const Navbar: React.FC<NavbarProps> = ({
  page,
  setPage,
  user,
  isAdmin,
  notifications,
  onMarkAllRead,
  onSelectNotification,
  onSignOut,
  onSignIn,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const unreadCount = notifications.filter((n) => !n.read).length;

  const navigate = (target: AppPage) => {
    setPage(target);
    setDrawerOpen(false);
    setNotifOpen(false);
  };

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-cyan-400/20 bg-[#04091a]/90 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <button onClick={() => navigate('home')} className="flex items-center gap-3 text-left shrink-0">
            <div className="h-10 w-10 rounded-xl glow-btn flex items-center justify-center text-white">
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <div className="font-extrabold text-lg text-white leading-tight">
                JANASETU <span className="text-cyan-400">AI</span>
              </div>
              <div className="text-[11px] text-slate-400 hidden sm:block">Andhra Pradesh 26-District Smart Civic Routing</div>
            </div>
          </button>

          <nav className="hidden md:flex items-center gap-1.5 text-sm font-medium">
            {NAV_ITEMS.map(({ id, label }) => (
              <button
                key={id}
                onClick={() => navigate(id)}
                className={`px-3.5 py-2 rounded-lg transition cursor-pointer ${
                  page === id
                    ? 'bg-blue-600/25 text-cyan-300 border border-cyan-400/30'
                    : 'text-slate-300 hover:text-white border border-transparent'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            {/* Persistent Notification Bell */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative h-10 w-10 rounded-xl border border-slate-700 bg-slate-900/70 flex items-center justify-center hover:border-cyan-400/50 transition cursor-pointer"
              >
                <Bell className="w-5 h-5 text-slate-200" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-5 min-w-[20px] px-1 rounded-full bg-cyan-400 text-slate-950 text-[11px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-[min(90vw,20rem)] glass rounded-2xl p-4 z-50">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-700/70 text-xs font-semibold">
                    <span>Notifications ({notifications.length})</span>
                    {unreadCount > 0 && (
                      <button onClick={onMarkAllRead} className="text-cyan-400 hover:text-cyan-300 cursor-pointer">
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="mt-2 max-h-64 overflow-y-auto space-y-2">
                    {!user ? (
                      <div className="text-center py-4 space-y-2">
                        <p className="text-xs text-slate-400">Sign in to view your saved notifications.</p>
                        <button onClick={onSignIn} className="glow-btn px-3 py-1.5 rounded-lg text-xs font-semibold text-white">
                          Sign In
                        </button>
                      </div>
                    ) : notifications.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4 text-center">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => {
                            onSelectNotification(n);
                            setNotifOpen(false);
                          }}
                          className={`w-full text-left p-2.5 rounded-xl border text-xs transition cursor-pointer ${
                            n.read
                              ? 'bg-slate-900/50 border-slate-800 text-slate-300'
                              : 'bg-slate-900/90 border-cyan-400/40 text-white'
                          }`}
                        >
                          <div className="flex justify-between items-center gap-2">
                            <span className="font-semibold text-cyan-300 truncate">{n.title}</span>
                            {!n.read && <span className="h-2 w-2 rounded-full bg-cyan-400 shrink-0" />}
                          </div>
                          <div className="text-slate-300 mt-0.5">{n.message}</div>
                          <div className="text-[10px] text-slate-500 mt-1">{formatTimestamp(n.createdAt)}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Desktop Auth / Admin */}
            <div className="hidden sm:flex items-center gap-2">
              {isAdmin ? (
                <button
                  onClick={() => navigate('admin')}
                  className="glow-btn px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 text-white cursor-pointer"
                >
                  <Shield className="w-4 h-4" /> Admin Dashboard
                </button>
              ) : (
                <button
                  onClick={() => navigate('admin-login')}
                  className="px-3.5 py-2 rounded-xl border border-blue-500/40 bg-blue-600/15 text-xs font-semibold text-cyan-200 hover:border-cyan-400 transition cursor-pointer"
                >
                  Admin Login
                </button>
              )}
              {user && (
                <button
                  onClick={onSignOut}
                  aria-label="Sign Out"
                  title={`Sign out (${user.email})`}
                  className="h-10 w-10 rounded-xl border border-slate-700 flex items-center justify-center text-slate-300 hover:text-rose-300 hover:border-rose-400/40 transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Mobile menu toggle */}
            <button
              onClick={() => setDrawerOpen((v) => !v)}
              aria-label="Toggle Menu"
              className="md:hidden h-10 w-10 rounded-xl border border-slate-700 bg-slate-900/70 flex items-center justify-center text-slate-200"
            >
              {drawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {drawerOpen && (
          <div className="md:hidden border-t border-cyan-400/15 bg-[#04091a]/95 px-4 py-4 space-y-2">
            {NAV_ITEMS.map(({ id, label, icon: ItemIcon }) => (
              <button
                key={id}
                onClick={() => navigate(id)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium ${
                  page === id
                    ? 'bg-blue-600/25 text-cyan-300 border border-cyan-400/30'
                    : 'text-slate-200 border border-transparent hover:bg-slate-900/60'
                }`}
              >
                <ItemIcon className="w-4 h-4" />
                {label}
              </button>
            ))}
            <div className="pt-2 border-t border-slate-800 space-y-2">
              {isAdmin ? (
                <button
                  onClick={() => navigate('admin')}
                  className="w-full glow-btn py-3 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2"
                >
                  <Shield className="w-4 h-4" /> Admin Dashboard
                </button>
              ) : (
                <button
                  onClick={() => navigate('admin-login')}
                  className="w-full py-3 rounded-xl border border-blue-500/40 bg-blue-600/15 text-sm font-semibold text-cyan-200"
                >
                  Admin Login
                </button>
              )}
              {user ? (
                <button
                  onClick={() => {
                    onSignOut();
                    setDrawerOpen(false);
                  }}
                  className="w-full py-2.5 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" /> Sign Out ({user.displayName || user.email})
                </button>
              ) : (
                <button
                  onClick={() => {
                    onSignIn();
                    setDrawerOpen(false);
                  }}
                  className="w-full py-2.5 rounded-xl border border-cyan-400/30 text-xs font-semibold text-cyan-300"
                >
                  Sign In with Google
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-cyan-400/20 bg-[#04091a]/95 backdrop-blur-xl pb-safe">
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map(({ id, shortLabel, icon: ItemIcon }) => (
            <button
              key={id}
              onClick={() => navigate(id)}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
                page === id ? 'text-cyan-300' : 'text-slate-400'
              }`}
            >
              <ItemIcon className="w-5 h-5" />
              <span>{shortLabel}</span>
            </button>
          ))}
          <button
            onClick={() => navigate(isAdmin ? 'admin' : 'admin-login')}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              page === 'admin' || page === 'admin-login' ? 'text-cyan-300' : 'text-slate-400'
            }`}
          >
            <Shield className="w-5 h-5" />
            <span>Admin</span>
          </button>
        </div>
      </nav>
    </>
  );
};
