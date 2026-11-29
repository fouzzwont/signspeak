import React, { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { testConnection } from '../firebase';
import { fetchBackendHealth } from '../services/backendService';

interface CheckResult {
  label: string;
  passed: boolean;
  detail: string;
}

export const DeployView: React.FC = () => {
  const [checks, setChecks] = useState<CheckResult[]>([]);
  const [running, setRunning] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const runReadinessChecks = async () => {
    setRunning(true);
    const results: CheckResult[] = [];

    // 1. Secure HTTPS Context
    const isSecure = typeof window !== 'undefined' && window.isSecureContext;
    results.push({
      label: 'HTTPS / Secure Context (Webcam Requirement)',
      passed: isSecure,
      detail: isSecure
        ? `Active (${window.location.protocol}//${window.location.host})`
        : 'Insecure context — getUserMedia requires HTTPS outside localhost.',
    });

    // 2. MediaDevices Webcam API
    const hasMedia =
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function';
    results.push({
      label: 'Browser Webcam API (getUserMedia)',
      passed: hasMedia,
      detail: hasMedia ? 'Available' : 'Unavailable in current browser/context.',
    });

    // 3. Web Speech Synthesis
    const hasTts = typeof window !== 'undefined' && 'speechSynthesis' in window;
    results.push({
      label: 'Web Speech Synthesis (TTS)',
      passed: hasTts,
      detail: hasTts ? 'Available' : 'SpeechSynthesis API not supported.',
    });

    // 4. Local MediaPipe Model Asset
    let modelOk = false;
    let modelDetail = 'Could not reach /mediapipe/hand_landmarker.task';
    try {
      const resp = await fetch('/mediapipe/hand_landmarker.task', { method: 'HEAD' });
      modelOk = resp.ok;
      const bytes = resp.headers.get('content-length');
      modelDetail = resp.ok
        ? `Bundled locally (${bytes ? `${(Number(bytes) / 1024 / 1024).toFixed(1)} MB` : 'Ready'})`
        : `HTTP ${resp.status}`;
    } catch {
      modelOk = false;
    }
    results.push({
      label: 'MediaPipe HandLandmarker Asset',
      passed: modelOk,
      detail: modelDetail,
    });

    // 5. Firestore Connectivity
    const dbOk = await testConnection();
    results.push({
      label: 'Firebase Firestore Connectivity',
      passed: dbOk,
      detail: dbOk
        ? 'Connected to provisioned Firestore database'
        : 'Client offline or unreachable',
    });

    // 6. Express Backend API (/api/health)
    let apiOk = false;
    let apiDetail = 'Could not reach /api/health';
    try {
      const { data, latencyMs } = await fetchBackendHealth();
      apiOk = data.status === 'ok';
      apiDetail = `Connected (${data.runtime} · ${latencyMs} ms · ${data.endpoints.length} endpoints)`;
    } catch (err) {
      apiDetail = err instanceof Error ? err.message : 'Backend API unreachable';
    }
    results.push({
      label: 'Express Backend API Server',
      passed: apiOk,
      detail: apiDetail,
    });

    setChecks(results);
    setRunning(false);
  };

  useEffect(() => {
    void runReadinessChecks();
  }, []);

  const copyCommand = async (id: string, cmd: string) => {
    await navigator.clipboard.writeText(cmd);
    setCopiedCmd(id);
    setTimeout(() => setCopiedCmd(null), 1600);
  };

  const buildCommands = `# 1. Install production dependencies & verify build
npm ci
npm run lint
npm run build

# 2. Deploy Firestore Rules & Production Hosting (HTTPS enabled automatically)
firebase deploy --only firestore:rules,hosting`;

  const previewChannelCmd = `# Create a 7-day HTTPS preview URL for hackathon testers & judges
firebase hosting:channel:deploy hackathon-testers --expires 7d`;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Deployment &amp; Tester Distribution
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Live environment verification, HTTPS webcam readiness, security checklist, and tester
          distribution workflow.
        </p>
      </div>

      {/* Live Runtime Readiness Probe */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Live Environment Readiness Check
            </h2>
            <p className="text-xs text-slate-500">
              Real-time browser and backend verification against the active runtime
            </p>
          </div>
          <button
            type="button"
            onClick={() => void runReadinessChecks()}
            disabled={running}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${running ? 'animate-spin' : ''}`} />
            Re-run Checks
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {checks.map((chk) => (
            <div
              key={chk.label}
              className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <div>
                <div className="font-medium text-slate-900">{chk.label}</div>
                <div className="text-xs text-slate-500 font-mono mt-0.5">{chk.detail}</div>
              </div>
              <span
                className={`text-xs font-semibold ${
                  chk.passed ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {chk.passed ? 'Pass' : 'Action Required'}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Deployment & Security Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              01. Production Build &amp; Hosting Deployment
            </h2>
            <button
              type="button"
              onClick={() => void copyCommand('build', buildCommands)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {copiedCmd === 'build' ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedCmd === 'build' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            MediaPipe WASM binaries and <span className="font-mono">hand_landmarker.task</span>{' '}
            are bundled inside <span className="font-mono">public/mediapipe/</span> so production
            deployments on Firebase Hosting or Cloud Run work offline-resiliently over HTTPS
            without external CDN failures.
          </p>
          <pre className="p-3.5 bg-slate-950 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
            {buildCommands}
          </pre>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              02. Tester &amp; Judge Distribution Workflow
            </h2>
            <button
              type="button"
              onClick={() => void copyCommand('preview', previewChannelCmd)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {copiedCmd === 'preview' ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedCmd === 'preview' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Use Firebase Hosting Preview Channels (or the AI Studio Shared App URL over HTTPS) to
            distribute SignSpeak to mobile and desktop testers without rebuilding native binaries.
          </p>
          <pre className="p-3.5 bg-slate-950 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
            {previewChannelCmd}
          </pre>
          <ul className="space-y-1.5 text-xs text-slate-600 list-disc pl-4">
            <li>
              Add your production and preview hostnames to Firebase Console → Authentication →
              Settings → Authorized domains for Google Sign-In.
            </li>
            <li>
              Ensure testers open the HTTPS URL in Chrome, Safari, or Edge so{' '}
              <span className="font-mono">getUserMedia</span> grants front-camera access.
            </li>
            <li>
              Never commit <span className="font-mono">.env</span> files, service account JSON
              keys, or private OAuth client secrets to version control.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
};
