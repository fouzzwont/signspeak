# SignSpeak Deployment & Tester Distribution Guide

## 1. Prerequisites
- Node.js 20+
- Firebase CLI (`npm install -g firebase-tools`)
- HTTPS hosting target (Firebase Hosting, Google Cloud Run, or equivalent TLS-enabled host).
  - **Webcam Requirement:** `navigator.mediaDevices.getUserMedia` requires a secure context (`https://` or `http://localhost`). Browsers block camera access on plain `http://` remote origins.

## 2. Environment Variables & Secrets Hygiene
- Client-side Firebase identifiers (`projectId`, `apiKey`, `appId`, `firestoreDatabaseId`) are stored in `firebase-applet-config.json` and are public client-scoped identifiers, NOT private secrets.
- Database security is enforced server-side by `firestore.rules` (not by hiding client config).
- Never commit `.env` files, Firebase Admin service account JSON credentials, or private API tokens. Reference `.env.example` for server-side environment variable definitions (`GEMINI_API_KEY`, `APP_URL`).

## 3. Production Build & Verification
```bash
npm ci
npm run lint
npx eslint firestore.rules
npm run build
```
Verify that `dist/mediapipe/wasm/` and `dist/mediapipe/hand_landmarker.task` are present in the build output (Vite automatically copies `public/mediapipe/` into `dist/mediapipe/`).

## 4. Deploy to Firebase Hosting & Firestore
1. Authenticate and select your Firebase project:
   ```bash
   firebase login
   firebase use <your-firebase-project-id>
   ```
2. Deploy Firestore security rules and the built web bundle:
   ```bash
   firebase deploy --only firestore:rules,hosting
   ```
3. In the **Firebase Console → Authentication → Settings → Authorized domains**, add your production domain (e.g., `<project-id>.web.app` or your Cloud Run URL) so Google Sign-In works outside localhost.

## 5. Distributing to Hackathon Testers & Judges
1. Deploy an isolated, shareable HTTPS preview channel:
   ```bash
   firebase hosting:channel:deploy hackathon-testers --expires 7d
   ```
2. Share the generated `https://...web.app` preview URL with mobile (iOS Safari / Android Chrome) and desktop testers.
3. Ask testers to:
   - Grant Camera permission when prompted.
   - Test sign translation, sentence building, and Text-to-Speech output.
   - Submit real accuracy and usability ratings in the **Feedback** tab.
   - Verify live updates in **History** and **Analytics** without refreshing.
