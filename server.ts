import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: DecodedIdToken;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BOOTSTRAPPED_ADMIN_EMAIL = 'violetevergraden6@gmail.com';
const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function loadFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  return JSON.parse(raw) as FirebaseAppletConfig;
}

const firebaseConfig = loadFirebaseConfig();

// Verify Firebase ID tokens using only projectId (works on every project without IAM roles).
const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });
const adminAuth = getAuth(adminApp);

const SUPPORTED_PHRASES = ['HELLO', 'YES', 'NO', 'PEACE', 'I LOVE YOU', 'SPACE'];
const SUPPORTED_ALPHABET = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));

function isAdminToken(decoded: DecodedIdToken): boolean {
  return decoded.email === BOOTSTRAPPED_ADMIN_EMAIL && decoded.email_verified === true;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Missing or invalid Authorization header. Expected: Authorization: Bearer <Firebase ID Token>.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 4096) {
    res.status(401).json({ error: 'Invalid Firebase ID token format.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.authUser = decoded;
    next();
  } catch (err) {
    res.status(401).json({
      error: 'Firebase ID token verification failed.',
      detail: err instanceof Error ? err.message : 'Invalid or expired token.',
    });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // Public backend health & configuration status (non-sensitive identifiers only)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'signspeak-backend',
      runtime: IS_PRODUCTION ? 'production' : 'development',
      projectId: firebaseConfig.projectId,
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || '(default)',
      endpoints: [
        'GET /api/health',
        'GET /api/signs',
        'GET /api/auth/me',
        'POST /api/backend/verify-session',
        'POST /api/backend/report',
      ],
      timestamp: new Date().toISOString(),
    });
  });

  // Public vocabulary metadata endpoint
  app.get('/api/signs', (_req: Request, res: Response) => {
    res.json({
      totalSigns: SUPPORTED_PHRASES.length + SUPPORTED_ALPHABET.length,
      phrases: SUPPORTED_PHRASES,
      alphabet: SUPPORTED_ALPHABET,
    });
  });

  // Protected endpoint: verify caller's Firebase ID token server-side
  app.get('/api/auth/me', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const decoded = req.authUser;
    if (!decoded) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    res.json({
      authenticated: true,
      uid: decoded.uid,
      email: decoded.email ?? null,
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === 'string' ? decoded.name : null,
      signInProvider: decoded.firebase?.sign_in_provider ?? 'unknown',
      isAdmin: isAdminToken(decoded),
      tokenIssuedAt: new Date(decoded.iat * 1000).toISOString(),
      tokenExpiresAt: new Date(decoded.exp * 1000).toISOString(),
    });
  });

  // Protected endpoint: bind an anonymous/local session ID with a verified Firebase account
  app.post('/api/backend/verify-session', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const decoded = req.authUser;
    if (!decoded) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{20,64}$/.test(sessionId)) {
      res.status(400).json({ error: 'Invalid sessionId format.' });
      return;
    }

    res.json({
      verified: true,
      uid: decoded.uid,
      email: decoded.email ?? null,
      isAdmin: isAdminToken(decoded),
      sessionId,
      verifiedAt: new Date().toISOString(),
    });
  });

  // Protected endpoint: validate and timestamp a backend telemetry report payload
  app.post('/api/backend/report', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const decoded = req.authUser;
    if (!decoded) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const summary = req.body?.summary;
    if (!summary || typeof summary !== 'object') {
      res.status(400).json({ error: 'Missing telemetry summary object.' });
      return;
    }

    const totalAttempts = Number(summary.totalAttempts);
    const successfulRecognitions = Number(summary.successfulRecognitions);
    const unrecognizedGestures = Number(summary.unrecognizedGestures);
    const averageConfidence = Number(summary.averageConfidence);

    if (
      !Number.isFinite(totalAttempts) ||
      !Number.isFinite(successfulRecognitions) ||
      !Number.isFinite(unrecognizedGestures) ||
      !Number.isFinite(averageConfidence)
    ) {
      res.status(400).json({ error: 'Telemetry summary fields must be valid finite numbers.' });
      return;
    }

    res.json({
      reportId: `rep_${Date.now().toString(36)}`,
      generatedAt: new Date().toISOString(),
      generatedBy: {
        uid: decoded.uid,
        email: decoded.email ?? null,
        isAdmin: isAdminToken(decoded),
      },
      summary: {
        totalAttempts: Math.max(0, Math.trunc(totalAttempts)),
        successfulRecognitions: Math.max(0, Math.trunc(successfulRecognitions)),
        unrecognizedGestures: Math.max(0, Math.trunc(unrecognizedGestures)),
        averageConfidence: Math.min(100, Math.max(0, Math.round(averageConfidence * 10) / 10)),
      },
    });
  });

  // Return clean JSON 404 for unknown API paths
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Global JSON error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Backend request error:', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SignSpeak server listening on http://0.0.0.0:${PORT} (${IS_PRODUCTION ? 'production' : 'development'})`);
  });
}

void startServer();
