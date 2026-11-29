import { auth } from '../firebase';

export interface BackendHealthResponse {
  status: string;
  service: string;
  runtime: string;
  projectId: string;
  firestoreDatabaseId: string;
  endpoints: string[];
  timestamp: string;
}

export interface BackendAuthMeResponse {
  authenticated: boolean;
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  signInProvider: string;
  isAdmin: boolean;
  tokenIssuedAt: string;
  tokenExpiresAt: string;
}

export interface BackendSessionVerifyResponse {
  verified: boolean;
  uid: string;
  email: string | null;
  isAdmin: boolean;
  sessionId: string;
  verifiedAt: string;
}

export async function fetchBackendHealth(): Promise<{
  data: BackendHealthResponse;
  latencyMs: number;
}> {
  const start = performance.now();
  const res = await fetch('/api/health');
  const latencyMs = Math.round(performance.now() - start);
  const body = (await res.json()) as BackendHealthResponse & { error?: string };
  if (!res.ok) {
    throw new Error(body.error || `Backend health check failed (HTTP ${res.status})`);
  }
  return { data: body, latencyMs };
}

async function getBearerHeaders(): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in first to obtain a Firebase ID token.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchBackendAuthMe(): Promise<{
  data: BackendAuthMeResponse;
  latencyMs: number;
}> {
  const headers = await getBearerHeaders();
  const start = performance.now();
  const res = await fetch('/api/auth/me', { headers });
  const latencyMs = Math.round(performance.now() - start);
  const body = (await res.json()) as BackendAuthMeResponse & { error?: string };
  if (!res.ok) {
    throw new Error(body.error || `Token verification failed (HTTP ${res.status})`);
  }
  return { data: body, latencyMs };
}

export async function verifySessionWithBackend(sessionId: string): Promise<BackendSessionVerifyResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/backend/verify-session', {
    method: 'POST',
    headers,
    body: JSON.stringify({ sessionId }),
  });
  const body = (await res.json()) as BackendSessionVerifyResponse & { error?: string };
  if (!res.ok) {
    throw new Error(body.error || `Session verification failed (HTTP ${res.status})`);
  }
  return body;
}
