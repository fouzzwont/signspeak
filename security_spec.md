# SignSpeak Firestore Security Specification

## 1. Data Invariants

1. **Identity & Session Integrity**:
   - Every `Recognition_History` and `User_Feedback` document must contain a valid `sessionId` matching `^[a-zA-Z0-9_\-]{20,64}$`.
   - If `userId` is present on a document, the user MUST be authenticated (`request.auth != null`) and `userId` MUST strictly equal `request.auth.uid`.
   - Unauthenticated users may never spoof a `userId` field or read/delete documents belonging to an authenticated `userId`.
2. **Temporal Integrity**:
   - All `timestamp` and `updatedAt` fields MUST equal `request.time` on creation and update. Client-forged timestamps are rejected.
3. **Volumetric & Schema Integrity**:
   - Every document must satisfy strict `keys().hasAll(...)` and `keys().hasOnly(...)` constraints — no shadow or ghost fields allowed.
   - All strings have strict `.size()` upper and lower bounds; document IDs match `^[a-zA-Z0-9_\-]+$` with max length 128.
   - `confidenceScore` is bounded to `[0, 100]`; feedback ratings (`userRating`, `accuracyRating`, `easeOfUseRating`) are integers bounded to `[1, 5]`.
4. **Analytics Monotonicity & Doc Isolation**:
   - `Application_Analytics` only permits writes to document ID `'global'`.
   - Non-admin updates to `Application_Analytics/global` can only monotonically increment counters (`>= existing()`), preventing counter resets or tampering.
   - `gestureCounts` map size is bounded (`<= 64` entries).
5. **PII Isolation & Admin Access**:
   - Zero PII (`email`, `phone`, `address`) is stored in `Recognition_History`, `User_Feedback`, or `Application_Analytics`.
   - Admin access requires `request.auth != null` and either `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` or verified bootstrapped admin email (`request.auth.token.email == 'violetevergraden6@gmail.com' && request.auth.token.email_verified == true`).

## 2. The "Dirty Dozen" Attack Payloads

1. **Identity Spoofing (History)**: Anonymous or authenticated user attempts to create a `Recognition_History` record with `userId: "victim-uid-123"`. -> MUST FAIL (`PERMISSION_DENIED`).
2. **Shadow Field Injection (History)**: Payload includes all valid fields plus `"isAdmin": true` or `"verified": true`. -> MUST FAIL (`PERMISSION_DENIED`).
3. **Forged Timestamp (History)**: Payload sets `timestamp` to a client-chosen past/future `Timestamp` instead of `serverTimestamp()`. -> MUST FAIL (`PERMISSION_DENIED`).
4. **Confidence Out-of-Bounds (History)**: Payload sets `confidenceScore: 999` or `-5`. -> MUST FAIL (`PERMISSION_DENIED`).
5. **Resource Exhaustion / 1MB String (History)**: Payload sets `convertedText` to a 5,000-character string or `recordId` to a 200-char string with special characters. -> MUST FAIL (`PERMISSION_DENIED`).
6. **Unauthorized History Deletion**: User A attempts to delete User B's `Recognition_History` document (`userId == "user-b"`). -> MUST FAIL (`PERMISSION_DENIED`).
7. **Rating Tampering (Feedback)**: Payload submits `userRating: 10` or `accuracyRating: 0` or non-integer `easeOfUseRating: 4.5`. -> MUST FAIL (`PERMISSION_DENIED`).
8. **Shadow Field Injection (Feedback)**: Payload includes `"moderatorApproved": true` on `User_Feedback`. -> MUST FAIL (`PERMISSION_DENIED`).
9. **Analytics Counter Reset**: Non-admin user attempts to update `Application_Analytics/global` with `totalAttempts: 0` when existing `totalAttempts` is `10`. -> MUST FAIL (`PERMISSION_DENIED`).
10. **Arbitrary Analytics Doc ID**: User attempts to write to `Application_Analytics/fake_doc` instead of `Application_Analytics/global`. -> MUST FAIL (`PERMISSION_DENIED`).
11. **Privilege Escalation (Admins)**: Non-admin user attempts to write `/admins/{myUid}` with `{ role: "admin" }`. -> MUST FAIL (`PERMISSION_DENIED`).
12. **Unverified Admin Email Spoof**: User with `email: "violetevergraden6@gmail.com"` and `email_verified: false` attempts to list all `User_Feedback` documents. -> MUST FAIL (`PERMISSION_DENIED`).
