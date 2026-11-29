import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FilesetResolver,
  HandLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Check,
  Copy,
  Delete,
  Flag,
  FlipHorizontal2,
  Hand,
  Save,
  Search,
  Space,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  recordConfirmedRecognition,
  recordSentenceConversion,
  recordUnrecognizedAttempt,
} from '../services/firestoreService';
import {
  classifyHandLandmarks,
  GestureMotionTracker,
  SUPPORTED_SIGNS,
} from '../services/signClassifier';
import type { GestureClassification, RecognitionMode } from '../types';

const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

interface LiveTranslatorProps {
  sessionId: string;
  userId?: string | null;
  onReportMisclassification: (detectedGesture: string) => void;
}

interface SessionFeedItem {
  id: string;
  gesture: string;
  confidence: number;
  time: string;
}

export const LiveTranslator: React.FC<LiveTranslatorProps> = ({
  sessionId,
  userId,
  onReportMisclassification,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const lastDetectTsRef = useRef<number>(0);

  const [cameraActive, setCameraActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [modelStatus, setModelStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [mirrored, setMirrored] = useState(true);
  const [autoCommit, setAutoCommit] = useState(true);
  const [holdMs, setHoldMs] = useState<number>(850);
  const [recognitionMode, setRecognitionMode] = useState<RecognitionMode>('all');

  const [classification, setClassification] = useState<GestureClassification>({
    gesture: null,
    entryType: 'letter',
    confidence: 0,
    isRecognized: false,
    fingerSummary: 'Camera standby',
  });
  const [handDetected, setHandDetected] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);

  const [generatedText, setGeneratedText] = useState('');
  const [confirmedFlash, setConfirmedFlash] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [sessionFeed, setSessionFeed] = useState<SessionFeedItem[]>([]);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Text-to-Speech state
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [autoSpeakPhrases, setAutoSpeakPhrases] = useState(false);
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  // Vocabulary search & filter
  const [vocabFilter, setVocabFilter] = useState<'all' | 'alphabet' | 'phrase'>('all');
  const [vocabSearch, setVocabSearch] = useState('');

  // Temporal stability / anti-duplicate refs
  const candidateGestureRef = useRef<string | null>(null);
  const candidateSinceRef = useRef<number>(0);
  const candidateScoresRef = useRef<number[]>([]);
  const lastCommittedGestureRef = useRef<string | null>(null);
  const lastCommittedAtRef = useRef<number>(0);
  const unrecognizedSinceRef = useRef<number>(0);
  const lastUnrecognizedLoggedAtRef = useRef<number>(0);
  const isCommittingRef = useRef<boolean>(false);

  const motionTrackerRef = useRef<GestureMotionTracker>(new GestureMotionTracker());

  const autoCommitRef = useRef(autoCommit);
  autoCommitRef.current = autoCommit;
  const holdMsRef = useRef(holdMs);
  holdMsRef.current = holdMs;
  const mirroredRef = useRef(mirrored);
  mirroredRef.current = mirrored;
  const autoSpeakRef = useRef(autoSpeakPhrases);
  autoSpeakRef.current = autoSpeakPhrases;
  const modeRef = useRef(recognitionMode);
  modeRef.current = recognitionMode;

  // Load TTS voices
  useEffect(() => {
    if (!ttsSupported) return;
    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices();
      setVoices(available);
      if (available.length > 0 && !selectedVoiceUri) {
        const english = available.find((v) => v.lang.startsWith('en')) || available[0];
        setSelectedVoiceUri(english.voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, [ttsSupported, selectedVoiceUri]);

  const speakText = useCallback(
    (textToSpeak: string) => {
      if (!ttsSupported) return;
      const trimmed = textToSpeak.trim();
      if (!trimmed) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(trimmed);
      const chosen = voices.find((v) => v.voiceURI === selectedVoiceUri);
      if (chosen) utterance.voice = chosen;
      utterance.rate = speechRate;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported, voices, selectedVoiceUri, speechRate]
  );

  const stopSpeaking = useCallback(() => {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  }, [ttsSupported]);

  const commitConfirmedGesture = useCallback(
    async (gesture: string, entryType: 'letter' | 'phrase', confidence: number) => {
      if (isCommittingRef.current) return;
      isCommittingRef.current = true;

      let appendedChunk = '';
      if (gesture === 'SPACE') {
        appendedChunk = ' ';
      } else if (entryType === 'phrase') {
        appendedChunk = `${gesture} `;
      } else {
        appendedChunk = gesture;
      }

      setGeneratedText((prev) => {
        if (gesture === 'SPACE') {
          return prev.endsWith(' ') || prev.length === 0 ? prev : `${prev} `;
        }
        if (entryType === 'phrase' && prev.length > 0 && !prev.endsWith(' ')) {
          return `${prev} ${appendedChunk}`;
        }
        return `${prev}${appendedChunk}`;
      });

      if (autoSpeakRef.current && gesture !== 'SPACE') {
        speakText(gesture);
      }

      setSessionFeed((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          gesture,
          confidence,
          time: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        },
        ...prev.slice(0, 5),
      ]);

      try {
        await recordConfirmedRecognition({
          sessionId,
          userId,
          recognizedGesture: gesture,
          convertedText: gesture === 'SPACE' ? '[SPACE]' : gesture,
          entryType,
          confidenceScore: confidence,
        });
        setSyncError(null);
        setConfirmedFlash(gesture);
        setTimeout(() => setConfirmedFlash(null), 900);
      } catch (err) {
        console.error('Failed to persist recognition event:', err);
        setSyncError(
          'Live Firestore sync failed for this recognition. Check network connection or Firebase quota.'
        );
      } finally {
        isCommittingRef.current = false;
      }
    },
    [sessionId, userId, speakText]
  );

  const drawLandmarks = useCallback(
    (landmarks: NormalizedLandmark[] | undefined, recognized: boolean) => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video) return;

      const width = video.videoWidth || 640;
      const height = video.videoHeight || 480;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, width, height);
      if (!landmarks || landmarks.length < 21) return;

      ctx.save();
      if (mirroredRef.current) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }

      ctx.strokeStyle = recognized ? '#38BDF8' : '#F59E0B';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';

      for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
        const a = landmarks[startIdx];
        const b = landmarks[endIdx];
        ctx.beginPath();
        ctx.moveTo(a.x * width, a.y * height);
        ctx.lineTo(b.x * width, b.y * height);
        ctx.stroke();
      }

      for (let i = 0; i < landmarks.length; i++) {
        const pt = landmarks[i];
        const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        ctx.beginPath();
        ctx.arc(pt.x * width, pt.y * height, isTip ? 5 : 3.2, 0, Math.PI * 2);
        ctx.fillStyle = isTip ? '#FFFFFF' : recognized ? '#2563EB' : '#D97706';
        ctx.fill();
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.restore();
    },
    []
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setCameraActive(false);
    setStartingCamera(false);
    setHandDetected(false);
    setHoldProgress(0);
    candidateGestureRef.current = null;
    lastVideoTimeRef.current = -1;
    setClassification({
      gesture: null,
      entryType: 'letter',
      confidence: 0,
      isRecognized: false,
      fingerSummary: 'Camera stopped',
    });
  }, []);

  const ensureLandmarker = useCallback(async (): Promise<HandLandmarker> => {
    if (handLandmarkerRef.current) return handLandmarkerRef.current;
    setModelStatus('loading');
    try {
      const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      let landmarker: HandLandmarker;
      try {
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/hand_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch {
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/hand_landmarker.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }
      handLandmarkerRef.current = landmarker;
      setModelStatus('ready');
      return landmarker;
    } catch (err) {
      setModelStatus('error');
      throw err;
    }
  }, []);

  const refreshCameraList = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      setCameras(videoInputs);
    } catch {
      // Ignore enumeration failures
    }
  }, []);

  const formatCameraError = (err: unknown): string => {
    if (err instanceof DOMException) {
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        return 'Camera permission was denied. Allow camera access in your browser site settings (click the lock/camera icon in the address bar) or open the app in a standalone HTTPS tab.';
      }
      if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        return 'No webcam was found on this device. Connect a camera and try again.';
      }
      if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        return 'Your camera is currently busy in another application or browser tab. Close the other app and click Start Camera again.';
      }
      if (err.name === 'OverconstrainedError') {
        return 'Selected camera settings are unsupported on this device. Switching to default camera constraints failed.';
      }
    }
    return err instanceof Error
      ? err.message
      : 'Unable to access webcam or initialize hand tracking model.';
  };

  const startCamera = useCallback(
    async (overrideDeviceId?: string) => {
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'Webcam API is unavailable in this browser context. Ensure you are running on HTTPS or localhost.'
        );
        return;
      }

      // Stop any existing stream cleanly before opening a new one
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }

      setStartingCamera(true);
      const targetDevice = overrideDeviceId ?? selectedDeviceId;

      try {
        // 1. Request webcam IMMEDIATELY to preserve user gesture activation
        let stream: MediaStream;
        const primaryConstraints: MediaStreamConstraints = {
          video: targetDevice
            ? { deviceId: { exact: targetDevice }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        };

        try {
          stream = await navigator.mediaDevices.getUserMedia(primaryConstraints);
        } catch (constraintErr) {
          if (
            constraintErr instanceof DOMException &&
            (constraintErr.name === 'OverconstrainedError' ||
              constraintErr.name === 'NotFoundError' ||
              constraintErr.name === 'ConstraintNotSatisfiedError')
          ) {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw constraintErr;
          }
        }

        streamRef.current = stream;
        const activeTrack = stream.getVideoTracks()[0];
        const activeSettings = activeTrack?.getSettings();
        if (activeSettings?.deviceId) {
          setSelectedDeviceId(activeSettings.deviceId);
        }
        void refreshCameraList();

        // Start loading MediaPipe concurrently while video element attaches
        void ensureLandmarker().catch((modelErr) => {
          setCameraError(
            modelErr instanceof Error
              ? `Hand tracking model failed to initialize: ${modelErr.message}`
              : 'Hand tracking model failed to initialize.'
          );
        });

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          setCameraActive(true);
          setStartingCamera(false);
          if (video.readyState < 1) {
            await new Promise<void>((resolve) => {
              const onMeta = () => {
                video.removeEventListener('loadedmetadata', onMeta);
                resolve();
              };
              video.addEventListener('loadedmetadata', onMeta);
              setTimeout(resolve, 1500);
            });
          }
          try {
            await video.play();
          } catch (playErr) {
            if (!(playErr instanceof DOMException && playErr.name === 'AbortError')) {
              throw playErr;
            }
          }
        } else {
          setCameraActive(true);
          setStartingCamera(false);
        }

        if (!streamRef.current) return;

        lastVideoTimeRef.current = -1;

        const processFrame = () => {
          if (!streamRef.current) return;
          const currentVideo = videoRef.current;
          const landmarker = handLandmarkerRef.current;

          try {
            if (
              currentVideo &&
              landmarker &&
              currentVideo.readyState >= 2 &&
              currentVideo.videoWidth > 0 &&
              currentVideo.videoHeight > 0 &&
              currentVideo.currentTime !== lastVideoTimeRef.current
            ) {
              lastVideoTimeRef.current = currentVideo.currentTime;
              const nowMs = performance.now();
              const detectTs = Math.max(lastDetectTsRef.current + 1, Math.floor(nowMs));
              lastDetectTsRef.current = detectTs;

              const result = landmarker.detectForVideo(currentVideo, detectTs);
              const landmarks = result.landmarks?.[0];

              if (landmarks && landmarks.length >= 21) {
                setHandDetected(true);
                const aspectRatio = currentVideo.videoWidth / currentVideo.videoHeight;
                const motionHints = motionTrackerRef.current.update(
                  landmarks,
                  nowMs,
                  aspectRatio
                );
                const cls = classifyHandLandmarks(
                  landmarks,
                  aspectRatio,
                  modeRef.current,
                  motionHints
                );
                setClassification(cls);
                drawLandmarks(landmarks, cls.isRecognized);

                if (cls.isRecognized && cls.gesture) {
                  unrecognizedSinceRef.current = 0;

                  if (candidateGestureRef.current !== cls.gesture) {
                    candidateGestureRef.current = cls.gesture;
                    candidateSinceRef.current = nowMs;
                    candidateScoresRef.current = [cls.confidence];
                    setHoldProgress(0);
                  } else {
                    candidateScoresRef.current.push(cls.confidence);
                    const elapsed = nowMs - candidateSinceRef.current;
                    const progress = Math.min(100, Math.round((elapsed / holdMsRef.current) * 100));
                    setHoldProgress(progress);

                    if (autoCommitRef.current && elapsed >= holdMsRef.current) {
                      const sameAsLast = lastCommittedGestureRef.current === cls.gesture;
                      const cooldownPassed = nowMs - lastCommittedAtRef.current >= 1900;

                      if (!sameAsLast || cooldownPassed) {
                        const scores = candidateScoresRef.current;
                        const avgScore =
                          scores.reduce((acc, v) => acc + v, 0) / Math.max(1, scores.length);
                        lastCommittedGestureRef.current = cls.gesture;
                        lastCommittedAtRef.current = nowMs;
                        candidateSinceRef.current = nowMs;
                        candidateScoresRef.current = [];
                        setHoldProgress(0);
                        void commitConfirmedGesture(
                          cls.gesture,
                          cls.entryType === 'phrase' ? 'phrase' : 'letter',
                          Math.round(avgScore * 10) / 10
                        );
                      }
                    }
                  }
                } else {
                  candidateGestureRef.current = null;
                  candidateScoresRef.current = [];
                  setHoldProgress(0);

                  if (unrecognizedSinceRef.current === 0) {
                    unrecognizedSinceRef.current = nowMs;
                  } else if (
                    nowMs - unrecognizedSinceRef.current >= 1800 &&
                    nowMs - lastUnrecognizedLoggedAtRef.current >= 5000
                  ) {
                    lastUnrecognizedLoggedAtRef.current = nowMs;
                    unrecognizedSinceRef.current = 0;
                    void recordUnrecognizedAttempt().catch(() => {});
                  }
                }
              } else {
                setHandDetected(false);
                setHoldProgress(0);
                candidateGestureRef.current = null;
                candidateScoresRef.current = [];
                unrecognizedSinceRef.current = 0;
                drawLandmarks(undefined, false);
                setClassification({
                  gesture: null,
                  entryType: 'letter',
                  confidence: 0,
                  isRecognized: false,
                  fingerSummary: 'Show one hand clearly inside the frame',
                });
              }
            }
          } catch (frameErr) {
            console.warn('Frame detection warning:', frameErr);
          }

          if (streamRef.current) {
            rafRef.current = requestAnimationFrame(processFrame);
          }
        };

        rafRef.current = requestAnimationFrame(processFrame);
      } catch (err) {
        setCameraError(formatCameraError(err));
        stopCamera();
      }
    },
    [
      commitConfirmedGesture,
      drawLandmarks,
      ensureLandmarker,
      refreshCameraList,
      selectedDeviceId,
      stopCamera,
    ]
  );

  useEffect(() => {
    return () => {
      stopCamera();
      handLandmarkerRef.current?.close();
      handLandmarkerRef.current = null;
    };
  }, [stopCamera]);

  const handleManualCapture = () => {
    if (!classification.isRecognized || !classification.gesture) return;
    void commitConfirmedGesture(
      classification.gesture,
      classification.entryType === 'phrase' ? 'phrase' : 'letter',
      classification.confidence
    );
  };

  const handleSaveSentence = async () => {
    const trimmed = generatedText.trim();
    if (!trimmed) return;
    try {
      await recordSentenceConversion({
        sessionId,
        userId,
        sentence: trimmed,
        averageConfidence: classification.isRecognized ? classification.confidence : 90,
      });
      setSaveNotice('Sentence saved to Firestore history.');
      setTimeout(() => setSaveNotice(null), 3000);
    } catch (err) {
      console.error(err);
      setSaveNotice('Could not save sentence.');
    }
  };

  const handleCopy = async () => {
    if (!generatedText.trim()) return;
    await navigator.clipboard.writeText(generatedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const filteredSigns = SUPPORTED_SIGNS.filter((item) => {
    if (vocabFilter !== 'all' && item.category !== vocabFilter) return false;
    if (vocabSearch.trim()) {
      const q = vocabSearch.trim().toLowerCase();
      return item.label.toLowerCase().includes(q) || item.cue.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-8">
      {/* Main Studio Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left 7 Cols: Camera & MediaPipe Stage */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Live Sign Recognition Studio
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                On-device MediaPipe 21-point hand tracking · No raw video is ever uploaded or stored
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600 tabular-nums">
              <span>{cameraActive ? 'Camera active' : 'Camera standby'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {modelStatus === 'loading'
                  ? 'Loading model'
                  : modelStatus === 'ready'
                    ? 'Landmarker ready'
                    : modelStatus === 'error'
                      ? 'Model error'
                      : 'Model idle'}
              </span>
            </div>
          </div>

          {/* Video + Canvas Viewport */}
          <div className="relative aspect-video w-full bg-slate-950 rounded-lg overflow-hidden border border-slate-200">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${mirrored ? '-scale-x-100' : ''} ${
                cameraActive ? 'opacity-100' : 'opacity-0'
              }`}
            />
            <canvas
              ref={canvasRef}
              className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            />

            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-900/95">
                <div className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-blue-400 mb-3">
                  <Hand className="w-6 h-6" />
                </div>
                <h2 className="text-base font-semibold text-white">
                  Start webcam to begin translating signs
                </h2>
                <p className="text-sm text-slate-300 max-w-md mt-1.5 leading-relaxed">
                  Position one hand in bright, even lighting. Confirmed gestures automatically update
                  text and sync to Firestore.
                </p>
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  disabled={startingCamera}
                  className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-600 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  {startingCamera ? 'Starting Camera...' : 'Start Camera'}
                </button>
              </div>
            )}

            {/* Contrast scrim overlay during active tracking */}
            {cameraActive && (
              <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-end justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="text-xs font-medium text-slate-300">
                    {modelStatus === 'loading'
                      ? 'Loading hand tracking model...'
                      : handDetected
                        ? classification.isRecognized
                          ? 'Detected Sign'
                          : 'Hand Detected — Unrecognized Posture'
                        : 'Scanning Frame'}
                  </div>
                  <div className="flex items-baseline gap-3">
                    <span className="text-2xl font-bold text-white tracking-tight">
                      {modelStatus === 'loading'
                        ? 'Initializing'
                        : classification.isRecognized && classification.gesture
                          ? classification.gesture
                          : handDetected
                            ? 'Unknown'
                            : 'Waiting'}
                    </span>
                    {handDetected && (
                      <span className="text-sm font-mono tabular-nums text-blue-300">
                        {classification.confidence.toFixed(1)}%
                      </span>
                    )}
                  </div>
                </div>

                {autoCommit && holdProgress > 0 && (
                  <div className="min-w-[130px] text-right">
                    <div className="text-xs font-mono tabular-nums text-slate-200 mb-1">
                      Hold to commit · {holdProgress}%
                    </div>
                    <div className="h-1.5 w-full bg-white/20 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-[width] duration-75"
                        style={{ width: `${holdProgress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {confirmedFlash && (
              <div className="absolute top-4 right-4 bg-emerald-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm">
                <Check className="w-3.5 h-3.5" />
                Saved: {confirmedFlash}
              </div>
            )}
          </div>

          {cameraError && (
            <div className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <div className="space-y-1">
                <p className="font-semibold">Camera initialization failed</p>
                <p>{cameraError}</p>
              </div>
            </div>
          )}

          {syncError && (
            <div className="flex items-center justify-between gap-2.5 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
              <span>{syncError}</span>
              <button
                type="button"
                onClick={() => setSyncError(null)}
                className="font-semibold underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Camera Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  Stop Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  disabled={startingCamera}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {startingCamera ? 'Starting...' : 'Start Camera'}
                </button>
              )}

              {cameras.length > 1 && (
                <select
                  aria-label="Select camera device"
                  value={selectedDeviceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedDeviceId(nextId);
                    if (cameraActive) {
                      void startCamera(nextId);
                    }
                  }}
                  className="max-w-[180px] bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs text-slate-700 truncate"
                >
                  {cameras.map((cam, idx) => (
                    <option key={cam.deviceId} value={cam.deviceId}>
                      {cam.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => setMirrored((m) => !m)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mirrored
                    ? 'bg-slate-100 border-slate-300 text-slate-900'
                    : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                {mirrored ? 'Mirrored' : 'Unmirrored'}
              </button>

              {!autoCommit && cameraActive && (
                <button
                  type="button"
                  onClick={handleManualCapture}
                  disabled={!classification.isRecognized || !classification.gesture}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Capture Sign
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'alphabet', label: 'A–Z' },
                    { id: 'phrases', label: 'Phrases' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRecognitionMode(opt.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      recognitionMode === opt.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoCommit}
                  onChange={(e) => setAutoCommit(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Auto-commit</span>
              </label>

              {autoCommit && (
                <select
                  aria-label="Hold duration"
                  value={holdMs}
                  onChange={(e) => setHoldMs(Number(e.target.value))}
                  className="bg-white border border-slate-200 rounded-md px-2 py-1 text-xs font-mono tabular-nums text-slate-700"
                >
                  <option value={600}>0.6s</option>
                  <option value={850}>0.85s</option>
                  <option value={1200}>1.2s</option>
                </select>
              )}
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Translation Output & Text-to-Speech */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
          {/* Live Classification Readout */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Real-Time Gesture Output
              </h2>
              {classification.isRecognized && classification.gesture && (
                <button
                  type="button"
                  onClick={() => onReportMisclassification(classification.gesture || '')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-700 transition-colors cursor-pointer"
                >
                  <Flag className="w-3 h-3" />
                  Report mismatch
                </button>
              )}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500">Classified Sign</div>
                <div className="text-3xl font-bold tracking-tight text-slate-900 mt-0.5">
                  {classification.isRecognized && classification.gesture
                    ? classification.gesture
                    : handDetected
                      ? 'Unrecognized'
                      : '—'}
                </div>
                <div className="text-xs font-mono text-slate-500 mt-1">
                  {classification.fingerSummary}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">Confidence</div>
                <div
                  className={`text-2xl font-bold font-mono tabular-nums mt-0.5 ${
                    classification.confidence >= 85
                      ? 'text-emerald-700'
                      : classification.confidence >= 70
                        ? 'text-amber-700'
                        : 'text-slate-400'
                  }`}
                >
                  {handDetected ? `${classification.confidence.toFixed(1)}%` : '0.0%'}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {classification.isRecognized ? 'Confirmed model match' : 'Below 70% threshold'}
                </div>
              </div>
            </div>
          </div>

          {/* Generated Text Composer */}
          <div className="space-y-2.5 flex-1 flex flex-col">
            <div className="flex items-center justify-between">
              <label htmlFor="generated-text" className="text-sm font-semibold text-slate-900">
                Converted Text &amp; Sentence
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {generatedText.length} chars
              </span>
            </div>

            <textarea
              id="generated-text"
              value={generatedText}
              onChange={(e) => setGeneratedText(e.target.value)}
              placeholder="Confirmed signs appear here automatically. You can also edit or type directly..."
              rows={4}
              className="w-full flex-1 min-h-[112px] bg-white border border-slate-200 rounded-lg p-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-y"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setGeneratedText((t) => (t.endsWith(' ') ? t : `${t} `))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
              >
                <Space className="w-3.5 h-3.5" />
                Space
              </button>
              <button
                type="button"
                onClick={() => setGeneratedText((t) => t.slice(0, -1))}
                disabled={generatedText.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
              >
                <Delete className="w-3.5 h-3.5" />
                Backspace
              </button>
              <button
                type="button"
                onClick={() => setGeneratedText('')}
                disabled={generatedText.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
              <button
                type="button"
                onClick={() => void handleCopy()}
                disabled={!generatedText.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => void handleSaveSentence()}
                disabled={!generatedText.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-md transition-colors ml-auto cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Sentence
              </button>
            </div>

            {saveNotice && (
              <p className="text-xs text-emerald-700 font-medium">{saveNotice}</p>
            )}
          </div>

          {/* Text-to-Speech Controls */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">
                Text-to-Speech Output
              </span>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoSpeakPhrases}
                  onChange={(e) => setAutoSpeakPhrases(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Auto-speak confirmed signs</span>
              </label>
            </div>

            {ttsSupported ? (
              <div className="flex flex-wrap items-center gap-2.5">
                {isSpeaking ? (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Stop Speaking
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => speakText(generatedText)}
                    disabled={!generatedText.trim()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Speak Text
                  </button>
                )}

                <select
                  aria-label="Speech synthesis voice"
                  value={selectedVoiceUri}
                  onChange={(e) => setSelectedVoiceUri(e.target.value)}
                  className="flex-1 min-w-[140px] max-w-[220px] bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs text-slate-700 truncate"
                >
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1.5 text-xs text-slate-600 font-mono tabular-nums">
                  <span>{speechRate.toFixed(1)}x</span>
                  <input
                    aria-label="Speech rate"
                    type="range"
                    min="0.7"
                    max="1.4"
                    step="0.1"
                    value={speechRate}
                    onChange={(e) => setSpeechRate(Number(e.target.value))}
                    className="w-16 accent-blue-700"
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <VolumeX className="w-4 h-4" />
                <span>Speech synthesis is unavailable in this browser environment.</span>
              </div>
            )}
          </div>

          {/* Live Confirmed Session Feed */}
          {sessionFeed.length > 0 && (
            <div className="pt-3 border-t border-slate-100">
              <div className="text-xs font-medium text-slate-500 mb-2">
                Recent Confirmed Events (Synced to Firestore)
              </div>
              <div className="divide-y divide-slate-100">
                {sessionFeed.map((item) => (
                  <div
                    key={item.id}
                    className="py-1.5 flex items-center justify-between text-xs"
                  >
                    <span className="font-semibold text-slate-900">{item.gesture}</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {item.confidence.toFixed(1)}% · {item.time}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Supported ASL Vocabulary Reference */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Supported Sign Vocabulary ({SUPPORTED_SIGNS.length} Gestures)
            </h2>
            <p className="text-sm text-slate-500">
              Hold any supported posture steady inside the frame for {holdMs}ms to record and append text.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={vocabSearch}
                onChange={(e) => setVocabSearch(e.target.value)}
                placeholder="Search gestures..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'phrase', 'alphabet'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setVocabFilter(tab)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    vocabFilter === tab
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'all' ? 'All Signs' : tab === 'phrase' ? 'Phrases' : 'Alphabet A–Z'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {filteredSigns.map((sign) => (
            <div
              key={sign.label}
              className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-base font-bold text-slate-900">{sign.label}</span>
                <span className="text-xs text-slate-500">
                  {sign.category === 'phrase' ? 'Phrase' : 'Letter'}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{sign.cue}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
