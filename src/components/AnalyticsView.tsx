import React, { useMemo, useState } from 'react';
import { Lock, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import {
  deleteFeedbackRecord,
  resetAnalyticsAsAdmin,
} from '../services/firestoreService';
import type {
  ApplicationAnalyticsData,
  FeedbackType,
  UserFeedbackRecord,
} from '../types';

interface AnalyticsViewProps {
  analytics: ApplicationAnalyticsData;
  feedbackList: UserFeedbackRecord[];
  isAdmin: boolean;
  isSignedIn: boolean;
  userEmail?: string | null;
  onSignIn: () => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  analytics,
  feedbackList,
  isAdmin,
  isSignedIn,
  userEmail,
  onSignIn,
}) => {
  const [feedbackFilter, setFeedbackFilter] = useState<'all' | FeedbackType>('all');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Measured System Telemetry
  const recognitionRate =
    analytics.totalAttempts > 0
      ? (analytics.successfulRecognitions / analytics.totalAttempts) * 100
      : 0;
  const unrecognizedRate =
    analytics.totalAttempts > 0
      ? (analytics.unrecognizedGestures / analytics.totalAttempts) * 100
      : 0;

  // User-Reported Feedback Averages
  const avgUserRating =
    analytics.feedbackCount > 0 ? analytics.userRatingSum / analytics.feedbackCount : 0;
  const avgAccuracyRating =
    analytics.feedbackCount > 0 ? analytics.accuracyRatingSum / analytics.feedbackCount : 0;
  const avgEaseRating =
    analytics.feedbackCount > 0 ? analytics.easeOfUseRatingSum / analytics.feedbackCount : 0;

  const topGestures = useMemo(() => {
    const entries = Object.entries(analytics.gestureCounts || {});
    entries.sort((a, b) => b[1] - a[1]);
    return entries.slice(0, 10);
  }, [analytics.gestureCounts]);

  const maxGestureCount = useMemo(
    () => (topGestures.length > 0 ? Math.max(...topGestures.map((g) => g[1])) : 1),
    [topGestures]
  );

  const filteredFeedback = useMemo(() => {
    if (feedbackFilter === 'all') return feedbackList;
    return feedbackList.filter((item) => item.feedbackType === feedbackFilter);
  }, [feedbackList, feedbackFilter]);

  const handleReset = async () => {
    setResetting(true);
    try {
      await resetAnalyticsAsAdmin();
      setConfirmReset(false);
    } finally {
      setResetting(false);
    }
  };

  const formatTimestamp = (ts: UserFeedbackRecord['timestamp']) => {
    if (!ts || typeof ts.toDate !== 'function') return 'Just now';
    return ts.toDate().toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Admin Analytics Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Live Firestore metrics separating measured MediaPipe model telemetry from user-reported
            feedback.
          </p>
        </div>

        {isAdmin && !confirmReset && (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reset Aggregate Counters
          </button>
        )}
      </div>

      {confirmReset && isAdmin && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm text-amber-950">
            Reset all aggregate counters in <span className="font-mono">Application_Analytics/global</span>{' '}
            to zero before a live demo? (History and feedback logs remain intact.)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleReset()}
              disabled={resetting}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {resetting ? 'Resetting...' : 'Confirm Reset'}
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Attempts</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {analytics.totalAttempts}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Successful Recognitions</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {analytics.successfulRecognitions}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Failed / Unrecognized</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {analytics.unrecognizedGestures}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Conversions</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {analytics.totalConversions}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 col-span-2 lg:col-span-1">
          <div className="text-xs text-slate-500">Avg Model Confidence</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-blue-700 mt-1">
            {analytics.averageConfidence.toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Explicit Distinction: System Accuracy vs User-Reported Feedback */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Panel 1: Measured System Recognition Accuracy */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <div className="text-xs font-medium text-blue-700">
              Measured System Telemetry
            </div>
            <h2 className="text-lg font-bold text-slate-900 mt-0.5">
              Actual Classifier Performance
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Computed strictly from MediaPipe landmark classification attempts logged to
              Application_Analytics.
            </p>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">Confirmed Recognition Rate</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">
                  {recognitionRate.toFixed(1)}% ({analytics.successfulRecognitions} /{' '}
                  {analytics.totalAttempts})
                </span>
              </div>
              <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-[width] duration-300"
                  style={{ width: `${Math.min(100, recognitionRate)}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">Unrecognized Gesture Rate</span>
                <span className="font-mono tabular-nums font-semibold text-amber-700">
                  {unrecognizedRate.toFixed(1)}% ({analytics.unrecognizedGestures} /{' '}
                  {analytics.totalAttempts})
                </span>
              </div>
              <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-[width] duration-300"
                  style={{ width: `${Math.min(100, unrecognizedRate)}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">Mean Classification Confidence</span>
                <span className="font-mono tabular-nums font-semibold text-blue-700">
                  {analytics.averageConfidence.toFixed(1)}%
                </span>
              </div>
              <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-[width] duration-300"
                  style={{ width: `${Math.min(100, analytics.averageConfidence)}%` }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Panel 2: User-Reported Feedback */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <div className="text-xs font-medium text-slate-500">
              Qualitative Human Evaluation
            </div>
            <h2 className="text-lg font-bold text-slate-900 mt-0.5">
              User-Reported Feedback Ratings
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Derived exclusively from real User_Feedback submissions ({analytics.feedbackCount}{' '}
              total review{analytics.feedbackCount === 1 ? '' : 's'}).
            </p>
          </div>

          {analytics.feedbackCount === 0 ? (
            <div className="py-8 text-center border border-dashed border-slate-200 rounded-lg">
              <p className="text-sm font-medium text-slate-700">No user feedback ratings yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Averages appear automatically once users submit the Feedback form.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {[
                { label: 'User-Reported Accuracy', value: avgAccuracyRating },
                { label: 'Application Ease of Use', value: avgEaseRating },
                { label: 'Overall User Satisfaction', value: avgUserRating },
              ].map((metric) => (
                <div key={metric.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{metric.label}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {metric.value.toFixed(2)} / 5.00
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-slate-900 transition-[width] duration-300"
                      style={{ width: `${Math.min(100, (metric.value / 5) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Top Recognized Gestures Bar Chart */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Most Frequently Recognized Gestures
            </h2>
            <p className="text-xs text-slate-500">
              Real-time frequency distribution from Firestore Application_Analytics
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {Object.keys(analytics.gestureCounts || {}).length} distinct gestures
          </span>
        </div>

        {topGestures.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-slate-200 rounded-lg">
            <p className="text-sm text-slate-600">
              No confirmed gestures logged yet. Perform signs in the Translator to populate this
              chart.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {topGestures.map(([gesture, count]) => {
              const pct = Math.max(4, Math.round((count / maxGestureCount) * 100));
              return (
                <div key={gesture} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <div className="col-span-3 sm:col-span-2 font-semibold text-slate-900 truncate">
                    {gesture}
                  </div>
                  <div className="col-span-7 sm:col-span-8 h-6 bg-slate-100 rounded-md overflow-hidden flex items-center">
                    <div
                      className="h-full bg-blue-700 rounded-md transition-[width] duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="col-span-2 text-right font-mono tabular-nums text-slate-700 font-medium">
                    {count}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Administrator Feedback Moderation Inbox */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              {isAdmin ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span className="text-emerald-700">Verified Administrator Access</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 text-slate-500" />
                  <span>Protected Administrator Log</span>
                </>
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-900 mt-1">
              Collected User Feedback &amp; Gesture Issue Reports
            </h2>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'incorrect_gesture', label: 'Incorrect' },
                  { id: 'unsupported_gesture', label: 'Unsupported' },
                  { id: 'accuracy', label: 'Accuracy' },
                  { id: 'usability', label: 'Usability' },
                  { id: 'suggestion', label: 'Suggestions' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFeedbackFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    feedbackFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {!isAdmin ? (
          <div className="p-6 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <p className="text-sm font-semibold text-slate-900">
                Administrator authentication required to inspect all user feedback logs
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isSignedIn
                  ? `Signed in as ${userEmail}. Full feedback inbox requires administrator role permissions in Firestore Security Rules.`
                  : 'Sign in with the administrator Google account to review all submitted accuracy issues, unsupported gesture requests, and user comments.'}
              </p>
            </div>
            {!isSignedIn && (
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in with Google (Admin)
              </button>
            )}
          </div>
        ) : filteredFeedback.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-slate-200 rounded-lg">
            <p className="text-sm text-slate-600">
              No feedback entries found for the selected filter.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredFeedback.map((fb) => (
              <div key={fb.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900 capitalize">
                      {fb.feedbackType.replace('_', ' ')}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      Overall {fb.userRating}/5 · Accuracy {fb.accuracyRating}/5 · Ease{' '}
                      {fb.easeOfUseRating}/5
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {formatTimestamp(fb.timestamp)}
                    </span>
                  </div>

                  {(fb.detectedGesture || fb.expectedGesture) && (
                    <div className="text-xs text-blue-800 font-medium">
                      {fb.detectedGesture ? `Detected: ${fb.detectedGesture}` : ''}
                      {fb.detectedGesture && fb.expectedGesture ? '  →  ' : ''}
                      {fb.expectedGesture ? `Expected: ${fb.expectedGesture}` : ''}
                    </div>
                  )}

                  <p className="text-sm text-slate-800 leading-relaxed">{fb.comments}</p>
                </div>

                <button
                  type="button"
                  onClick={() => void deleteFeedbackRecord(fb.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-500 hover:text-red-700 rounded shrink-0 cursor-pointer self-start"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
