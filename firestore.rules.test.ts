/**
 * Adversarial Security Rules Specification Tests ("Dirty Dozen")
 * Verifies data invariants against Firestore Security Rules semantics.
 */
export interface DirtyDozenTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'delete' | 'list';
  payload: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcingGuard: string;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Recognition_History',
    collection: 'Recognition_History',
    operation: 'create',
    payload: {
      sessionId: 'sess_1234567890abcdefghij',
      userId: 'victim_uid_999',
      recognizedGesture: 'A',
      convertedText: 'A',
      entryType: 'letter',
      confidenceScore: 95,
      timestamp: 'REQUEST_TIME',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'incoming().userId == request.auth.uid',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on Recognition_History',
    collection: 'Recognition_History',
    operation: 'create',
    payload: {
      sessionId: 'sess_1234567890abcdefghij',
      recognizedGesture: 'B',
      convertedText: 'B',
      entryType: 'letter',
      confidenceScore: 91,
      timestamp: 'REQUEST_TIME',
      isAdmin: true,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'data.keys().hasOnly([...])',
  },
  {
    id: 3,
    name: 'Client-Forged Timestamp on Recognition_History',
    collection: 'Recognition_History',
    operation: 'create',
    payload: {
      sessionId: 'sess_1234567890abcdefghij',
      recognizedGesture: 'C',
      convertedText: 'C',
      entryType: 'letter',
      confidenceScore: 90,
      timestamp: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'incoming().timestamp == request.time',
  },
  {
    id: 4,
    name: 'Out-of-Bounds Confidence Score',
    collection: 'Recognition_History',
    operation: 'create',
    payload: {
      sessionId: 'sess_1234567890abcdefghij',
      recognizedGesture: 'D',
      convertedText: 'D',
      entryType: 'letter',
      confidenceScore: 999,
      timestamp: 'REQUEST_TIME',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'data.confidenceScore >= 0 && data.confidenceScore <= 100',
  },
  {
    id: 5,
    name: 'Oversized Converted Text Payload',
    collection: 'Recognition_History',
    operation: 'create',
    payload: {
      sessionId: 'sess_1234567890abcdefghij',
      recognizedGesture: 'E',
      convertedText: 'X'.repeat(5000),
      entryType: 'sentence',
      confidenceScore: 88,
      timestamp: 'REQUEST_TIME',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'data.convertedText.size() <= 500',
  },
  {
    id: 6,
    name: 'Cross-User History Deletion',
    collection: 'Recognition_History',
    operation: 'delete',
    payload: { targetUserId: 'other_user_uid', callerUid: 'attacker_uid' },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'existing().userId == request.auth.uid || isAdmin()',
  },
  {
    id: 7,
    name: 'Invalid Rating Scale on User_Feedback',
    collection: 'User_Feedback',
    operation: 'create',
    payload: {
      sessionId: 'sess_1234567890abcdefghij',
      userRating: 10,
      accuracyRating: 5,
      easeOfUseRating: 5,
      feedbackType: 'accuracy',
      comments: 'Great app',
      timestamp: 'REQUEST_TIME',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'isRating(data.userRating)',
  },
  {
    id: 8,
    name: 'Ghost Field on User_Feedback',
    collection: 'User_Feedback',
    operation: 'create',
    payload: {
      sessionId: 'sess_1234567890abcdefghij',
      userRating: 4,
      accuracyRating: 4,
      easeOfUseRating: 4,
      feedbackType: 'suggestion',
      comments: 'Add more ASL phrases',
      timestamp: 'REQUEST_TIME',
      moderatorApproved: true,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'data.keys().hasOnly([...])',
  },
  {
    id: 9,
    name: 'Non-Monotonic Analytics Counter Reset',
    collection: 'Application_Analytics',
    operation: 'update',
    payload: { totalAttempts: 0, previousTotalAttempts: 42 },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'incoming().totalAttempts >= existing().totalAttempts',
  },
  {
    id: 10,
    name: 'Arbitrary Analytics Document ID Write',
    collection: 'Application_Analytics',
    operation: 'create',
    payload: { docId: 'spoofed_doc', totalAttempts: 1 },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: "docId == 'global'",
  },
  {
    id: 11,
    name: 'Self-Assigned Admin Privilege Escalation',
    collection: 'admins',
    operation: 'create',
    payload: { role: 'admin' },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'allow write: if false;',
  },
  {
    id: 12,
    name: 'Unverified Email Spoofing Admin List Query',
    collection: 'User_Feedback',
    operation: 'list',
    payload: { email: 'violetevergraden6@gmail.com', email_verified: false },
    expectedResult: 'PERMISSION_DENIED',
    enforcingGuard: 'request.auth.token.email_verified == true',
  },
];
