import React, { useEffect, useState } from 'react';
import { CheckCircle2, Send, Star } from 'lucide-react';
import { submitUserFeedback } from '../services/firestoreService';
import type { FeedbackType, UserFeedbackRecord } from '../types';

interface FeedbackViewProps {
  sessionId: string;
  userId?: string | null;
  initialDetectedGesture?: string;
  myFeedback: UserFeedbackRecord[];
}

const FEEDBACK_CATEGORIES: { value: FeedbackType; label: string; description: string }[] = [
  {
    value: 'accuracy',
    label: 'Recognition Accuracy',
    description: 'Evaluate how accurately signs were classified during your session.',
  },
  {
    value: 'usability',
    label: 'Application Usability',
    description: 'Share feedback on layout, workflow, speed, or text-to-speech controls.',
  },
  {
    value: 'incorrect_gesture',
    label: 'Report Incorrect Gesture',
    description: 'Log when the classifier misread a sign as a different letter or phrase.',
  },
  {
    value: 'unsupported_gesture',
    label: 'Report Unsupported Gesture',
    description: 'Request support for an ASL letter or sign not yet in the vocabulary.',
  },
  {
    value: 'suggestion',
    label: 'Feature Suggestion',
    description: 'Propose accessibility or functional improvements for SignSpeak.',
  },
];

const StarRatingInput: React.FC<{
  label: string;
  value: number;
  onChange: (val: number) => void;
}> = ({ label, value, onChange }) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-xs">
      <span className="font-medium text-slate-700">{label}</span>
      <span className="font-mono tabular-nums text-slate-500">{value} / 5</span>
    </div>
    <div className="flex items-center gap-1.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => onChange(star)}
          aria-label={`${label}: ${star} out of 5`}
          className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
            star <= value
              ? 'bg-blue-50 border-blue-200 text-blue-700'
              : 'bg-white border-slate-200 text-slate-300 hover:text-slate-500'
          }`}
        >
          <Star className={`w-4 h-4 ${star <= value ? 'fill-current' : ''}`} />
        </button>
      ))}
    </div>
  </div>
);

export const FeedbackView: React.FC<FeedbackViewProps> = ({
  sessionId,
  userId,
  initialDetectedGesture,
  myFeedback,
}) => {
  const [feedbackType, setFeedbackType] = useState<FeedbackType>(
    initialDetectedGesture ? 'incorrect_gesture' : 'accuracy'
  );
  const [userRating, setUserRating] = useState(5);
  const [accuracyRating, setAccuracyRating] = useState(4);
  const [easeOfUseRating, setEaseOfUseRating] = useState(5);
  const [detectedGesture, setDetectedGesture] = useState(initialDetectedGesture || '');
  const [expectedGesture, setExpectedGesture] = useState('');
  const [comments, setComments] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);

  useEffect(() => {
    if (initialDetectedGesture) {
      setFeedbackType('incorrect_gesture');
      setDetectedGesture(initialDetectedGesture);
    }
  }, [initialDetectedGesture]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmittedSuccess(false);

    if (!comments.trim()) {
      setError('Please enter your feedback comments or observations.');
      return;
    }

    setSubmitting(true);
    try {
      await submitUserFeedback({
        sessionId,
        userId,
        userRating,
        accuracyRating,
        easeOfUseRating,
        feedbackType,
        comments,
        expectedGesture: expectedGesture.trim() || undefined,
        detectedGesture: detectedGesture.trim() || undefined,
      });
      setComments('');
      setExpectedGesture('');
      setDetectedGesture('');
      setSubmittedSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  const formatDate = (ts: UserFeedbackRecord['timestamp']) => {
    if (!ts || typeof ts.toDate !== 'function') return 'Just now';
    return ts.toDate().toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left 7 Cols: Feedback Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-6"
      >
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            User Feedback &amp; Accuracy Reports
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            All submissions are stored directly in Firestore without personal identifiers and update
            the administrator dashboard in real time.
          </p>
        </div>

        {/* Feedback Type Selector */}
        <div className="space-y-2">
          <label className="block text-sm font-semibold text-slate-900">
            Feedback Category
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {FEEDBACK_CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                onClick={() => setFeedbackType(cat.value)}
                className={`p-3 text-left rounded-lg border transition-colors cursor-pointer ${
                  feedbackType === cat.value
                    ? 'bg-blue-50/70 border-blue-600 text-slate-900'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">{cat.label}</div>
                <div className="text-xs text-slate-500 mt-0.5 leading-snug">
                  {cat.description}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Ratings Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
          <StarRatingInput
            label="Overall Rating"
            value={userRating}
            onChange={setUserRating}
          />
          <StarRatingInput
            label="Recognition Accuracy"
            value={accuracyRating}
            onChange={setAccuracyRating}
          />
          <StarRatingInput
            label="Ease of Use"
            value={easeOfUseRating}
            onChange={setEaseOfUseRating}
          />
        </div>

        {/* Conditional Gesture Fields */}
        {(feedbackType === 'incorrect_gesture' || feedbackType === 'unsupported_gesture') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            {feedbackType === 'incorrect_gesture' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="detected-gesture"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Detected Gesture (What SignSpeak showed)
                </label>
                <input
                  id="detected-gesture"
                  type="text"
                  maxLength={64}
                  value={detectedGesture}
                  onChange={(e) => setDetectedGesture(e.target.value)}
                  placeholder="e.g., S or U"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="expected-gesture"
                className="block text-xs font-semibold text-slate-700"
              >
                {feedbackType === 'unsupported_gesture'
                  ? 'Requested / Unsupported Gesture'
                  : 'Expected Gesture (What you signed)'}
              </label>
              <input
                id="expected-gesture"
                type="text"
                maxLength={64}
                value={expectedGesture}
                onChange={(e) => setExpectedGesture(e.target.value)}
                placeholder={
                  feedbackType === 'unsupported_gesture'
                    ? 'e.g., THANK YOU, PLEASE, J, Z'
                    : 'e.g., A or V'
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>
        )}

        {/* Comments */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="feedback-comments" className="text-sm font-semibold text-slate-900">
              Detailed Comments
            </label>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {comments.length} / 1000
            </span>
          </div>
          <textarea
            id="feedback-comments"
            rows={4}
            maxLength={1000}
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            placeholder="Describe lighting conditions, hand position, recognition behavior, or suggestions..."
            className="w-full p-3.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            {error}
          </div>
        )}

        {submittedSuccess && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>
              Feedback saved to Firestore User_Feedback and reflected on the Analytics dashboard.
            </span>
          </div>
        )}

        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {submitting ? 'Submitting...' : 'Submit Feedback'}
          </button>
        </div>
      </form>

      {/* Right 5 Cols: User's Real Submitted Feedback */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Your Submitted Reports</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live records submitted from your current account or session
          </p>
        </div>

        {myFeedback.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-slate-200 rounded-lg px-4">
            <p className="text-sm font-medium text-slate-700">No feedback submitted yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Submit an accuracy rating, bug report, or suggestion on the left to test real-time
              Firestore logging.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {myFeedback.map((item) => (
              <div key={item.id} className="py-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 capitalize">
                    {item.feedbackType.replace('_', ' ')}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {formatDate(item.timestamp)}
                  </span>
                </div>
                <div className="text-xs text-slate-600 font-mono tabular-nums">
                  Overall {item.userRating}/5 · Accuracy {item.accuracyRating}/5 · Ease{' '}
                  {item.easeOfUseRating}/5
                </div>
                {(item.detectedGesture || item.expectedGesture) && (
                  <div className="text-xs text-slate-600">
                    {item.detectedGesture ? `Detected: ${item.detectedGesture}` : ''}
                    {item.detectedGesture && item.expectedGesture ? ' · ' : ''}
                    {item.expectedGesture ? `Expected: ${item.expectedGesture}` : ''}
                  </div>
                )}
                <p className="text-sm text-slate-800 leading-relaxed">{item.comments}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
