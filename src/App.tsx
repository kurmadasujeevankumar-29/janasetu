import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import {
  auth,
  checkIsAdmin,
  markAllNotificationsRead,
  markNotificationRead,
  signInWithGoogle,
  signOutUser,
  subscribeAllComplaintsAdmin,
  subscribeUserComplaints,
  subscribeUserNotifications,
  updateUserLanguage,
} from './firebase';
import { fetchIntegrationStatus } from './services/api';
import {
  type AppPage,
  type ComplaintRecord,
  type IntegrationStatus,
  type LanguageCode,
  type NotificationRecord,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { HomePage } from './components/HomePage';
import { ReportPage } from './components/ReportPage';

// Lazy-load secondary routes so initial mobile boot bundle stays fast
const TrackPage = lazy(() => import('./components/TrackPage').then((m) => ({ default: m.TrackPage })));
const AboutPage = lazy(() => import('./components/AboutPage').then((m) => ({ default: m.AboutPage })));
const AdminLoginPage = lazy(() => import('./components/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })));
const AdminDashboardPage = lazy(() =>
  import('./components/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);

const PageLoader = () => (
  <div className="flex items-center justify-center py-20 text-cyan-300 gap-2 text-sm">
    <Loader2 className="w-5 h-5 animate-spin" /> Loading...
  </div>
);

export default function App() {
  const [page, setPage] = useState<AppPage>('home');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [preferredLang, setPreferredLang] = useState<LanguageCode>('en');
  const [trackCode, setTrackCode] = useState('');
  const [userComplaints, setUserComplaints] = useState<ComplaintRecord[]>([]);
  const [adminComplaints, setAdminComplaints] = useState<ComplaintRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        const adminFlag = await checkIsAdmin(currentUser);
        setIsAdmin(adminFlag);
      } else {
        setIsAdmin(false);
        setUserComplaints([]);
        setAdminComplaints([]);
        setNotifications([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Refresh integration status whenever About page is opened
  useEffect(() => {
    if (page !== 'about') return;
    void fetchIntegrationStatus()
      .then(setIntegrations)
      .catch(() => setIntegrations(null));
  }, [page]);

  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const unsubComplaints = subscribeUserComplaints(user.uid, (items) => {
      setUserComplaints(items);
      setTrackCode((prev) => prev || (items[0]?.complaintCode ?? ''));
    });
    const unsubNotifs = subscribeUserNotifications(user.uid, setNotifications);
    return () => {
      unsubComplaints();
      unsubNotifs();
    };
  }, [authReady, user?.uid]);

  useEffect(() => {
    if (!authReady || !isAdmin) return;
    const unsub = subscribeAllComplaintsAdmin(setAdminComplaints);
    return unsub;
  }, [authReady, isAdmin]);

  const handleSignIn = useCallback(async () => {
    const signedUser = await signInWithGoogle();
    const adminFlag = await checkIsAdmin(signedUser);
    setIsAdmin(adminFlag);
    setPage((prev) => (adminFlag && prev === 'admin-login' ? 'admin' : prev));
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
    setIsAdmin(false);
    setUserComplaints([]);
    setAdminComplaints([]);
    setNotifications([]);
    setPage((prev) => (prev === 'admin' ? 'home' : prev));
  }, []);

  const handleLanguageChange = useCallback(
    (nextLang: LanguageCode) => {
      setPreferredLang(nextLang);
      if (user?.uid) {
        void updateUserLanguage(user.uid, nextLang).catch(() => {});
      }
    },
    [user?.uid],
  );

  const handleSelectNotification = useCallback((n: NotificationRecord) => {
    setTrackCode(n.complaintCode);
    setPage('track');
    if (!n.read) {
      void markNotificationRead(n.id).catch(() => {});
    }
  }, []);

  const handleMarkAllRead = useCallback(() => {
    void markAllNotificationsRead(notifications).catch(() => {});
  }, [notifications]);

  const handleTicketSubmitted = useCallback((ticket: ComplaintRecord) => {
    setTrackCode(ticket.complaintCode);
  }, []);

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#04091a] text-slate-100">
        <Navbar
          page={page}
          setPage={setPage}
          user={user}
          isAdmin={isAdmin}
          notifications={notifications}
          onMarkAllRead={handleMarkAllRead}
          onSelectNotification={handleSelectNotification}
          onSignOut={() => void handleSignOut()}
          onSignIn={() => void handleSignIn()}
        />

        <main className="flex-1 pb-20 md:pb-0">
          {page === 'home' && <HomePage setPage={setPage} />}

          {page === 'report' && (
            <ReportPage
              user={user}
              preferredLang={preferredLang}
              userComplaints={userComplaints}
              onLanguageChange={handleLanguageChange}
              onSignIn={handleSignIn}
              onTicketSubmitted={handleTicketSubmitted}
              setPage={setPage}
            />
          )}

          <Suspense fallback={<PageLoader />}>
            {page === 'track' && (
              <TrackPage
                initialCode={trackCode}
                userComplaints={userComplaints}
                onCodeChange={setTrackCode}
              />
            )}

            {page === 'about' && <AboutPage integrations={integrations} />}

            {page === 'admin-login' && (
              <AdminLoginPage
                user={user}
                isAdmin={isAdmin}
                onSignIn={handleSignIn}
                onGoToDashboard={() => setPage('admin')}
                onGoHome={() => setPage('home')}
              />
            )}

            {page === 'admin' && isAdmin && <AdminDashboardPage complaints={adminComplaints} />}
            {page === 'admin' && !isAdmin && (
              <AdminLoginPage
                user={user}
                isAdmin={false}
                onSignIn={handleSignIn}
                onGoToDashboard={() => setPage('admin')}
                onGoHome={() => setPage('home')}
              />
            )}
          </Suspense>
        </main>

        <footer className="border-t border-cyan-400/10 py-5 text-center text-xs text-slate-400 mb-16 md:mb-0">
          JANASETU AI — Speak. Report. Track. Get It Resolved.
        </footer>
      </div>
    </ErrorBoundary>
  );
}
