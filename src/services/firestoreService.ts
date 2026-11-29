import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ApplicationAnalyticsData,
  EntryType,
  FeedbackType,
  RecognitionRecord,
  UserFeedbackRecord,
} from '../types';

const SESSION_STORAGE_KEY = 'signspeak_session_id';

export function getOrCreateSessionId(): string {
  try {
    const existing = localStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{20,64}$/.test(existing)) {
      return existing;
    }
    const rawUuid =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}-${Math.random().toString(36).slice(2, 10)}`;
    const nextId = `sess_${rawUuid}`.slice(0, 64);
    localStorage.setItem(SESSION_STORAGE_KEY, nextId);
    return nextId;
  } catch {
    return `sess_${Date.now().toString(36)}_fallback_session_id`;
  }
}

function clampString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function clampScore(score: number): number {
  const num = Number.isFinite(score) ? score : 0;
  return Math.max(0, Math.min(100, Math.round(num * 10) / 10));
}

function clampRating(rating: number): number {
  const num = Math.round(Number.isFinite(rating) ? rating : 3);
  return Math.max(1, Math.min(5, num));
}

function emptyAnalyticsBase(): Omit<ApplicationAnalyticsData, 'updatedAt'> {
  return {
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
  };
}

export async function recordConfirmedRecognition(params: {
  sessionId: string;
  userId?: string | null;
  recognizedGesture: string;
  convertedText: string;
  entryType: EntryType;
  confidenceScore: number;
}): Promise<string> {
  const gesture = clampString(params.recognizedGesture, 64) || 'UNKNOWN';
  const convertedText = clampString(params.convertedText, 500) || gesture;
  const confidenceScore = clampScore(params.confidenceScore);
  const historyRef = doc(collection(db, 'Recognition_History'));
  const analyticsRef = doc(db, 'Application_Analytics', 'global');

  try {
    await runTransaction(db, async (tx) => {
      const analyticsSnap = await tx.get(analyticsRef);
      const current = analyticsSnap.exists()
        ? (analyticsSnap.data() as ApplicationAnalyticsData)
        : emptyAnalyticsBase();

      const nextAttempts = Math.trunc(current.totalAttempts || 0) + 1;
      const nextSuccess = Math.trunc(current.successfulRecognitions || 0) + 1;
      const nextConversions = Math.trunc(current.totalConversions || 0) + 1;
      const nextConfidenceSum = Math.round(((current.confidenceSum || 0) + confidenceScore) * 10) / 10;
      const nextAverageConfidence =
        nextSuccess > 0 ? Math.round((nextConfidenceSum / nextSuccess) * 10) / 10 : 0;

      const updatedGestureCounts: Record<string, number> = {
        ...(current.gestureCounts || {}),
      };
      if (gesture in updatedGestureCounts || Object.keys(updatedGestureCounts).length < 64) {
        updatedGestureCounts[gesture] = Math.trunc(updatedGestureCounts[gesture] || 0) + 1;
      }

      const historyPayload: Record<string, unknown> = {
        sessionId: params.sessionId,
        recognizedGesture: gesture,
        convertedText,
        entryType: params.entryType,
        confidenceScore,
        timestamp: serverTimestamp(),
      };
      if (params.userId) {
        historyPayload.userId = params.userId;
      }

      tx.set(historyRef, historyPayload);
      tx.set(analyticsRef, {
        totalAttempts: nextAttempts,
        successfulRecognitions: nextSuccess,
        unrecognizedGestures: Math.trunc(current.unrecognizedGestures || 0),
        totalConversions: nextConversions,
        confidenceSum: nextConfidenceSum,
        averageConfidence: Math.min(100, Math.max(0, nextAverageConfidence)),
        feedbackCount: Math.trunc(current.feedbackCount || 0),
        userRatingSum: current.userRatingSum || 0,
        accuracyRatingSum: current.accuracyRatingSum || 0,
        easeOfUseRatingSum: current.easeOfUseRatingSum || 0,
        gestureCounts: updatedGestureCounts,
        updatedAt: serverTimestamp(),
      });
    });
    return historyRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'Recognition_History');
  }
}

export async function recordSentenceConversion(params: {
  sessionId: string;
  userId?: string | null;
  sentence: string;
  averageConfidence: number;
}): Promise<string> {
  const convertedText = clampString(params.sentence, 500);
  if (!convertedText) {
    throw new Error('Cannot save an empty sentence.');
  }
  const confidenceScore = clampScore(params.averageConfidence);
  const historyRef = doc(collection(db, 'Recognition_History'));
  const analyticsRef = doc(db, 'Application_Analytics', 'global');

  try {
    await runTransaction(db, async (tx) => {
      const analyticsSnap = await tx.get(analyticsRef);
      const current = analyticsSnap.exists()
        ? (analyticsSnap.data() as ApplicationAnalyticsData)
        : emptyAnalyticsBase();

      const historyPayload: Record<string, unknown> = {
        sessionId: params.sessionId,
        recognizedGesture: 'SENTENCE',
        convertedText,
        entryType: 'sentence',
        confidenceScore,
        timestamp: serverTimestamp(),
      };
      if (params.userId) {
        historyPayload.userId = params.userId;
      }

      tx.set(historyRef, historyPayload);
      tx.set(analyticsRef, {
        totalAttempts: Math.trunc(current.totalAttempts || 0),
        successfulRecognitions: Math.trunc(current.successfulRecognitions || 0),
        unrecognizedGestures: Math.trunc(current.unrecognizedGestures || 0),
        totalConversions: Math.trunc(current.totalConversions || 0) + 1,
        confidenceSum: current.confidenceSum || 0,
        averageConfidence: Math.min(100, Math.max(0, current.averageConfidence || 0)),
        feedbackCount: Math.trunc(current.feedbackCount || 0),
        userRatingSum: current.userRatingSum || 0,
        accuracyRatingSum: current.accuracyRatingSum || 0,
        easeOfUseRatingSum: current.easeOfUseRatingSum || 0,
        gestureCounts: current.gestureCounts || {},
        updatedAt: serverTimestamp(),
      });
    });
    return historyRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'Recognition_History');
  }
}

export async function recordUnrecognizedAttempt(): Promise<void> {
  const analyticsRef = doc(db, 'Application_Analytics', 'global');
  try {
    await runTransaction(db, async (tx) => {
      const analyticsSnap = await tx.get(analyticsRef);
      const current = analyticsSnap.exists()
        ? (analyticsSnap.data() as ApplicationAnalyticsData)
        : emptyAnalyticsBase();

      tx.set(analyticsRef, {
        totalAttempts: Math.trunc(current.totalAttempts || 0) + 1,
        successfulRecognitions: Math.trunc(current.successfulRecognitions || 0),
        unrecognizedGestures: Math.trunc(current.unrecognizedGestures || 0) + 1,
        totalConversions: Math.trunc(current.totalConversions || 0),
        confidenceSum: current.confidenceSum || 0,
        averageConfidence: Math.min(100, Math.max(0, current.averageConfidence || 0)),
        feedbackCount: Math.trunc(current.feedbackCount || 0),
        userRatingSum: current.userRatingSum || 0,
        accuracyRatingSum: current.accuracyRatingSum || 0,
        easeOfUseRatingSum: current.easeOfUseRatingSum || 0,
        gestureCounts: current.gestureCounts || {},
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'Application_Analytics/global');
  }
}

export async function submitUserFeedback(params: {
  sessionId: string;
  userId?: string | null;
  userRating: number;
  accuracyRating: number;
  easeOfUseRating: number;
  feedbackType: FeedbackType;
  comments: string;
  expectedGesture?: string;
  detectedGesture?: string;
}): Promise<string> {
  const comments = clampString(params.comments, 1000);
  if (!comments) {
    throw new Error('Please enter feedback comments before submitting.');
  }
  const userRating = clampRating(params.userRating);
  const accuracyRating = clampRating(params.accuracyRating);
  const easeOfUseRating = clampRating(params.easeOfUseRating);

  const feedbackRef = doc(collection(db, 'User_Feedback'));
  const analyticsRef = doc(db, 'Application_Analytics', 'global');

  try {
    await runTransaction(db, async (tx) => {
      const analyticsSnap = await tx.get(analyticsRef);
      const current = analyticsSnap.exists()
        ? (analyticsSnap.data() as ApplicationAnalyticsData)
        : emptyAnalyticsBase();

      const feedbackPayload: Record<string, unknown> = {
        sessionId: params.sessionId,
        userRating,
        accuracyRating,
        easeOfUseRating,
        feedbackType: params.feedbackType,
        comments,
        timestamp: serverTimestamp(),
      };
      if (params.userId) {
        feedbackPayload.userId = params.userId;
      }
      const expected = params.expectedGesture ? clampString(params.expectedGesture, 64) : '';
      const detected = params.detectedGesture ? clampString(params.detectedGesture, 64) : '';
      if (expected) feedbackPayload.expectedGesture = expected;
      if (detected) feedbackPayload.detectedGesture = detected;

      tx.set(feedbackRef, feedbackPayload);
      tx.set(analyticsRef, {
        totalAttempts: Math.trunc(current.totalAttempts || 0),
        successfulRecognitions: Math.trunc(current.successfulRecognitions || 0),
        unrecognizedGestures: Math.trunc(current.unrecognizedGestures || 0),
        totalConversions: Math.trunc(current.totalConversions || 0),
        confidenceSum: current.confidenceSum || 0,
        averageConfidence: Math.min(100, Math.max(0, current.averageConfidence || 0)),
        feedbackCount: Math.trunc(current.feedbackCount || 0) + 1,
        userRatingSum: (current.userRatingSum || 0) + userRating,
        accuracyRatingSum: (current.accuracyRatingSum || 0) + accuracyRating,
        easeOfUseRatingSum: (current.easeOfUseRatingSum || 0) + easeOfUseRating,
        gestureCounts: current.gestureCounts || {},
        updatedAt: serverTimestamp(),
      });
    });
    return feedbackRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'User_Feedback');
  }
}

export async function deleteHistoryRecord(recordId: string): Promise<void> {
  const path = `Recognition_History/${recordId}`;
  try {
    await deleteDoc(doc(db, 'Recognition_History', recordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearUserHistory(recordIds: string[]): Promise<void> {
  if (recordIds.length === 0) return;
  try {
    const chunkSize = 400;
    for (let i = 0; i < recordIds.length; i += chunkSize) {
      const batch = writeBatch(db);
      const slice = recordIds.slice(i, i + chunkSize);
      for (const id of slice) {
        batch.delete(doc(db, 'Recognition_History', id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'Recognition_History');
  }
}

export async function deleteFeedbackRecord(feedbackId: string): Promise<void> {
  const path = `User_Feedback/${feedbackId}`;
  try {
    await deleteDoc(doc(db, 'User_Feedback', feedbackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetAnalyticsAsAdmin(): Promise<void> {
  const path = 'Application_Analytics/global';
  try {
    await setDoc(doc(db, 'Application_Analytics', 'global'), {
      ...emptyAnalyticsBase(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToAnalytics(
  onData: (data: ApplicationAnalyticsData) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const analyticsRef = doc(db, 'Application_Analytics', 'global');
  return onSnapshot(
    analyticsRef,
    (snapshot) => {
      if (snapshot.exists()) {
        onData(snapshot.data() as ApplicationAnalyticsData);
      } else {
        onData({ ...emptyAnalyticsBase(), updatedAt: null });
      }
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, 'Application_Analytics/global');
      }
    }
  );
}

export function subscribeToHistory(
  params: { userId?: string | null; sessionId: string; isAdminView?: boolean },
  onData: (records: RecognitionRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colRef = collection(db, 'Recognition_History');
  const q = params.isAdminView
    ? query(colRef, limit(250))
    : params.userId
      ? query(colRef, where('userId', '==', params.userId), limit(250))
      : query(colRef, where('sessionId', '==', params.sessionId), limit(250));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: RecognitionRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<RecognitionRecord, 'id'>),
      }));
      items.sort((a, b) => {
        const ta = a.timestamp?.toMillis?.() ?? 0;
        const tb = b.timestamp?.toMillis?.() ?? 0;
        return tb - ta;
      });
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, 'Recognition_History');
      }
    }
  );
}

export function subscribeToFeedback(
  params: { userId?: string | null; sessionId: string; isAdmin: boolean },
  onData: (records: UserFeedbackRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colRef = collection(db, 'User_Feedback');
  const q = params.isAdmin
    ? query(colRef, limit(250))
    : params.userId
      ? query(colRef, where('userId', '==', params.userId), limit(100))
      : query(colRef, where('sessionId', '==', params.sessionId), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: UserFeedbackRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<UserFeedbackRecord, 'id'>),
      }));
      items.sort((a, b) => {
        const ta = a.timestamp?.toMillis?.() ?? 0;
        const tb = b.timestamp?.toMillis?.() ?? 0;
        return tb - ta;
      });
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, 'User_Feedback');
      }
    }
  );
}
