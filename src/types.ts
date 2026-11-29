import type { Timestamp } from 'firebase/firestore';

export type AppTab = 'translator' | 'history' | 'feedback' | 'analytics' | 'deploy' | 'auth';

export type RecognitionMode = 'all' | 'alphabet' | 'phrases';

export type EntryType = 'letter' | 'phrase' | 'sentence';

export type FeedbackType =
  | 'accuracy'
  | 'usability'
  | 'incorrect_gesture'
  | 'suggestion'
  | 'unsupported_gesture';

export interface RecognitionRecord {
  id: string;
  sessionId: string;
  userId?: string;
  recognizedGesture: string;
  convertedText: string;
  entryType: EntryType;
  confidenceScore: number;
  timestamp: Timestamp | null;
}

export interface UserFeedbackRecord {
  id: string;
  sessionId: string;
  userId?: string;
  userRating: number;
  accuracyRating: number;
  easeOfUseRating: number;
  feedbackType: FeedbackType;
  comments: string;
  expectedGesture?: string;
  detectedGesture?: string;
  timestamp: Timestamp | null;
}

export interface ApplicationAnalyticsData {
  totalAttempts: number;
  successfulRecognitions: number;
  unrecognizedGestures: number;
  totalConversions: number;
  confidenceSum: number;
  averageConfidence: number;
  feedbackCount: number;
  userRatingSum: number;
  accuracyRatingSum: number;
  easeOfUseRatingSum: number;
  gestureCounts: Record<string, number>;
  updatedAt: Timestamp | null;
}

export interface GestureClassification {
  gesture: string | null;
  entryType: EntryType;
  confidence: number;
  isRecognized: boolean;
  fingerSummary: string;
}

export interface SignDefinition {
  label: string;
  category: 'alphabet' | 'phrase';
  cue: string;
}
