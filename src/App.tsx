import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthView } from './components/AuthView';
import { DeployView } from './components/DeployView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeedbackView } from './components/FeedbackView';
import { HistoryView } from './components/HistoryView';
import { LiveTranslator } from './components/LiveTranslator';
import { auth, checkUserIsAdmin, googleProvider, testConnection } from './firebase';
import {
  getOrCreateSessionId,
  subscribeToAnalytics,
  subscribeToFeedback,
  subscribeToHistory,
} from './services/firestoreService';
import type {
  ApplicationAnalyticsData,
  AppTab,
  RecognitionRecord,
  UserFeedbackRecord,
} from './types';

const INITIAL_ANALYTICS: ApplicationAnalyticsData = {
  totalAttempts: 0,
  successfulRecognitions: 0,
  unrecognizedGestures: 0,
  totalConversions: 0,
  confidenceSum: 0,
  averageConfidence: 0,
  feedbackCount: 0,
  userRatingSum: 0,
  accuracyRatingSum: 0,
  easeOfUseRatingSum: 0,
  gestureCounts: {},
  updatedAt: null,
};

function SignSpeakApp() {
  const [activeTab, setActiveTab] = useState<AppTab>('translator');
  const [sessionId] = useState<string>(() => getOrCreateSessionId());

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [analytics, setAnalytics] = useState<ApplicationAnalyticsData>(INITIAL_ANALYTICS);
  const [historyRecords, setHistoryRecords] = useState<RecognitionRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [feedbackRecords, setFeedbackRecords] = useState<UserFeedbackRecord[]>([]);
  const [reportedGesture, setReportedGesture] = useState<string | undefined>(undefined);

  // Boot connection check & Auth listener
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      const adminStatus = await checkUserIsAdmin(nextUser);
      setIsAdmin(adminStatus);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Real-time Analytics listener
  useEffect(() => {
    const unsub = subscribeToAnalytics(
      (data) => setAnalytics(data),
      (err) => console.error('Analytics listener error:', err)
    );
    return () => unsub();
  }, []);

  // Real-time Recognition History listener
  useEffect(() => {
    if (!authReady) return;
    setHistoryLoading(true);
    const unsub = subscribeToHistory(
      {
        userId: user?.uid ?? null,
        sessionId,
        isAdminView: isAdmin && activeTab === 'analytics',
      },
      (items) => {
        setHistoryRecords(items);
        setHistoryLoading(false);
      },
      (err) => {
        console.error('History listener error:', err);
        setHistoryLoading(false);
      }
    );
    return () => unsub();
  }, [authReady, user?.uid, sessionId, isAdmin, activeTab]);

  // Real-time Feedback listener
  useEffect(() => {
    if (!authReady) return;
    const unsub = subscribeToFeedback(
      {
        userId: user?.uid ?? null,
        sessionId,
        isAdmin,
      },
      (items) => setFeedbackRecords(items),
      (err) => console.error('Feedback listener error:', err)
    );
    return () => unsub();
  }, [authReady, user?.uid, sessionId, isAdmin]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await signOut(auth);
  };

  const handleReportMisclassification = (gesture: string) => {
    setReportedGesture(gesture);
    setActiveTab('feedback');
  };

  const navItems: { id: AppTab; label: string }[] = [
    { id: 'translator', label: 'Translator' },
    { id: 'history', label: 'History' },
    { id: 'feedback', label: 'Feedback' },
    { id: 'analytics', label: 'Analytics' },
    { id: 'deploy', label: 'Deploy' },
    { id: 'auth', label: 'Account' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('translator')}
            className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            SignSpeak
          </button>

          {/* Zone 2: Concise Single-Line Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-blue-700 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => setActiveTab('auth')}
                title={user.email || 'Signed in'}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {user.displayName?.split(' ')[0] || user.email?.split('@')[0] || 'Account'} · Backend
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('auth')}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In / Sign Up
              </button>
            )}
          </div>
        </div>

        {/* Mobile Navigation Strip (single compact row, well within 15% mobile height cap) */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-slate-100 px-3 py-1.5 flex items-center justify-between gap-1 overflow-x-auto"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {authError && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4">
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center justify-between">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8">
        {activeTab === 'translator' && (
          <LiveTranslator
            sessionId={sessionId}
            userId={user?.uid ?? null}
            onReportMisclassification={handleReportMisclassification}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            records={historyRecords}
            loading={historyLoading}
            isAdmin={isAdmin}
            userId={user?.uid ?? null}
            onGoToTranslator={() => setActiveTab('translator')}
          />
        )}

        {activeTab === 'feedback' && (
          <FeedbackView
            sessionId={sessionId}
            userId={user?.uid ?? null}
            initialDetectedGesture={reportedGesture}
            myFeedback={feedbackRecords.filter((f) =>
              user?.uid ? f.userId === user.uid : f.sessionId === sessionId
            )}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            analytics={analytics}
            feedbackList={feedbackRecords}
            isAdmin={isAdmin}
            isSignedIn={Boolean(user)}
            userEmail={user?.email}
            onSignIn={() => void handleSignIn()}
          />
        )}

        {activeTab === 'deploy' && <DeployView />}

        {activeTab === 'auth' && (
          <AuthView
            user={user}
            isAdmin={isAdmin}
            sessionId={sessionId}
            onGoogleSignIn={handleSignIn}
            onSignOut={handleSignOut}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>SignSpeak · Real-Time Sign Language to Text Converter</span>
          <span>
            {user?.email
              ? `Signed in as ${user.email}${isAdmin ? ' (Admin)' : ''}`
              : 'Anonymous Session Active'}
          </span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SignSpeakApp />
    </ErrorBoundary>
  );
}
