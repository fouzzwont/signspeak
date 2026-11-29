import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { GestureClassification, RecognitionMode, SignDefinition } from '../types';

export const SUPPORTED_SIGNS: SignDefinition[] = [
  { label: 'HELLO', category: 'phrase', cue: 'Open 5-finger palm upright, fingers natural or spread.' },
  { label: 'YES', category: 'phrase', cue: 'Thumbs-up gesture with thumb clearly raised above fist.' },
  { label: 'NO', category: 'phrase', cue: 'Index and middle fingertips tap/pinch thumb tip; ring and pinky curled.' },
  { label: 'PEACE', category: 'phrase', cue: 'Index and middle fingers spread wide in a V (or use Phrases mode).' },
  { label: 'I LOVE YOU', category: 'phrase', cue: 'Thumb, index, and pinky extended; middle and ring curled.' },
  { label: 'SPACE', category: 'phrase', cue: 'Open flat hand held sideways horizontally.' },
  { label: 'A', category: 'alphabet', cue: 'Closed fist with thumb resting upright beside index.' },
  { label: 'B', category: 'alphabet', cue: 'Four fingers straight up together; thumb tucked across palm.' },
  { label: 'C', category: 'alphabet', cue: 'Fingers and thumb curved into a clear C arc.' },
  { label: 'D', category: 'alphabet', cue: 'Index finger straight up; thumb meets middle/ring tips.' },
  { label: 'E', category: 'alphabet', cue: 'All four fingertips tightly curled down over tucked thumb.' },
  { label: 'F', category: 'alphabet', cue: 'Thumb and index touch in O-ring; other three fingers up.' },
  { label: 'G', category: 'alphabet', cue: 'Index and thumb extended sideways parallel.' },
  { label: 'H', category: 'alphabet', cue: 'Index and middle extended sideways together.' },
  { label: 'I', category: 'alphabet', cue: 'Pinky finger straight up; other fingers curled.' },
  { label: 'J', category: 'alphabet', cue: 'Pinky extended and swept in a J-curve or tilted sideways.' },
  { label: 'K', category: 'alphabet', cue: 'Index and middle up in V; thumb wedged between them.' },
  { label: 'L', category: 'alphabet', cue: 'Index up and thumb extended out forming a 90° L.' },
  { label: 'M', category: 'alphabet', cue: 'Index, middle, ring folded over tucked thumb.' },
  { label: 'N', category: 'alphabet', cue: 'Index and middle folded over tucked thumb.' },
  { label: 'O', category: 'alphabet', cue: 'All fingertips meet thumb tip in a closed O.' },
  { label: 'P', category: 'alphabet', cue: 'Index and middle angled downward with thumb between.' },
  { label: 'Q', category: 'alphabet', cue: 'Index and thumb pointing downward.' },
  { label: 'R', category: 'alphabet', cue: 'Index and middle upright and crossed or pressed tightly.' },
  { label: 'S', category: 'alphabet', cue: 'Firm fist with thumb wrapped across front of fingers.' },
  { label: 'T', category: 'alphabet', cue: 'Fist with thumb tucked up between index and middle fingers.' },
  { label: 'U', category: 'alphabet', cue: 'Index and middle straight up pressed together.' },
  { label: 'V', category: 'alphabet', cue: 'Index and middle straight up spread in a V.' },
  { label: 'W', category: 'alphabet', cue: 'Index, middle, and ring up and spread apart.' },
  { label: 'X', category: 'alphabet', cue: 'Index finger hooked half-bent; other fingers curled.' },
  { label: 'Y', category: 'alphabet', cue: 'Thumb and pinky extended out; middle three curled.' },
  { label: 'Z', category: 'alphabet', cue: 'Index extended and traced horizontally in a Z-motion or angled diagonally.' },
];

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MotionHints {
  jMotion: boolean;
  zMotion: boolean;
}

export class GestureMotionTracker {
  private indexHistory: { x: number; y: number; t: number }[] = [];
  private pinkyHistory: { x: number; y: number; t: number }[] = [];

  reset(): void {
    this.indexHistory = [];
    this.pinkyHistory = [];
  }

  update(landmarks: NormalizedLandmark[] | undefined, nowMs: number, aspectRatio: number): MotionHints {
    if (!landmarks || landmarks.length < 21) {
      this.reset();
      return { jMotion: false, zMotion: false };
    }

    const palmScale = Math.max(
      0.04,
      Math.hypot((landmarks[0].x - landmarks[9].x) * aspectRatio, landmarks[0].y - landmarks[9].y)
    );
    const ix = (landmarks[8].x * aspectRatio) / palmScale;
    const iy = landmarks[8].y / palmScale;
    const px = (landmarks[20].x * aspectRatio) / palmScale;
    const py = landmarks[20].y / palmScale;

    this.indexHistory.push({ x: ix, y: iy, t: nowMs });
    this.pinkyHistory.push({ x: px, y: py, t: nowMs });

    const cutoff = nowMs - 850;
    this.indexHistory = this.indexHistory.filter((p) => p.t >= cutoff);
    this.pinkyHistory = this.pinkyHistory.filter((p) => p.t >= cutoff);

    // J motion: pinky sweeps down (positive dy) and laterally
    let jMotion = false;
    if (this.pinkyHistory.length >= 6) {
      const first = this.pinkyHistory[0];
      const last = this.pinkyHistory[this.pinkyHistory.length - 1];
      const dy = last.y - first.y;
      const dx = Math.abs(last.x - first.x);
      if (dy > 0.35 && dx > 0.2) {
        jMotion = true;
      }
    }

    // Z motion: index traces horizontal/zig-zag path (multiple X direction reversals or strong lateral sweep)
    let zMotion = false;
    if (this.indexHistory.length >= 8) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let dirChanges = 0;
      let prevDir = 0;
      for (let i = 1; i < this.indexHistory.length; i++) {
        const pt = this.indexHistory[i];
        minX = Math.min(minX, pt.x);
        maxX = Math.max(maxX, pt.x);
        minY = Math.min(minY, pt.y);
        maxY = Math.max(maxY, pt.y);
        const stepX = pt.x - this.indexHistory[i - 1].x;
        if (Math.abs(stepX) > 0.04) {
          const dir = Math.sign(stepX);
          if (prevDir !== 0 && dir !== prevDir) {
            dirChanges += 1;
          }
          prevDir = dir;
        }
      }
      const spanX = maxX - minX;
      const spanY = maxY - minY;
      if (spanX > 0.45 && (dirChanges >= 1 || spanY > 0.25)) {
        zMotion = true;
      }
    }

    return { jMotion, zMotion };
  }
}

function toMetricPoints(lm: NormalizedLandmark[], aspectRatio: number): Vec3[] {
  return lm.map((p) => ({
    x: p.x * aspectRatio,
    y: p.y,
    z: (p.z ?? 0) * aspectRatio,
  }));
}

function dist2D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function angleDeg(a: Vec3, b: Vec3, c: Vec3): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v1z = (a.z - b.z) * 0.5;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const v2z = (c.z - b.z) * 0.5;
  const dot = v1x * v2x + v1y * v2y + v1z * v2z;
  const mag1 = Math.hypot(v1x, v1y, v1z);
  const mag2 = Math.hypot(v2x, v2y, v2z);
  if (mag1 < 1e-6 || mag2 < 1e-6) return 180;
  const cosTheta = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

type FingerCurl = 'extended' | 'hooked' | 'curled';

interface HandFeatures {
  index: FingerCurl;
  middle: FingerCurl;
  ring: FingerCurl;
  pinky: FingerCurl;
  indexAngle: number;
  middleAngle: number;
  ringAngle: number;
  pinkyAngle: number;
  thumbOut: boolean;
  thumbAcross: boolean;
  thumbUp: boolean;
  thumbIndexDist: number;
  thumbMiddleDist: number;
  thumbPinkyMcpDist: number;
  thumbIndexPipDist: number;
  thumbMiddlePipDist: number;
  indexMiddleSpread: number;
  middleRingSpread: number;
  ringPinkySpread: number;
  avgOpenSpread: number;
  indexMiddleCrossed: boolean;
  orientation: 'up' | 'side' | 'down';
  isDiagonalAxis: boolean;
  palmScale: number;
  wristToMiddleTip: number;
}

function evaluateFingerCurl(
  lm: Vec3[],
  mcp: number,
  pip: number,
  dip: number,
  tip: number
): { state: FingerCurl; angle: number } {
  const pipAngle = angleDeg(lm[mcp], lm[pip], lm[dip]);
  const dipAngle = angleDeg(lm[pip], lm[dip], lm[tip]);
  const avgAngle = (pipAngle + dipAngle) / 2;

  const wrist = lm[0];
  const tipDist = dist2D(lm[tip], wrist);
  const pipDist = dist2D(lm[pip], wrist);
  const mcpDist = dist2D(lm[mcp], wrist);

  if (avgAngle >= 136 && tipDist > pipDist * 1.01 && tipDist > mcpDist * 1.18) {
    return { state: 'extended', angle: avgAngle };
  }
  if (avgAngle >= 98 && tipDist >= mcpDist * 0.94) {
    return { state: 'hooked', angle: avgAngle };
  }
  return { state: 'curled', angle: avgAngle };
}

function extractFeatures(lm: Vec3[]): HandFeatures {
  const palmScale = Math.max(0.04, dist2D(lm[0], lm[9]));

  const idx = evaluateFingerCurl(lm, 5, 6, 7, 8);
  const mid = evaluateFingerCurl(lm, 9, 10, 11, 12);
  const rng = evaluateFingerCurl(lm, 13, 14, 15, 16);
  const pnk = evaluateFingerCurl(lm, 17, 18, 19, 20);

  const thumbAbductDist = dist2D(lm[4], lm[5]) / palmScale;
  const thumbPinkyMcpDist = dist2D(lm[4], lm[17]) / palmScale;
  const thumbIndexDist = dist2D(lm[4], lm[8]) / palmScale;
  const thumbMiddleDist = dist2D(lm[4], lm[12]) / palmScale;
  const thumbIndexPipDist = dist2D(lm[4], lm[6]) / palmScale;
  const thumbMiddlePipDist = dist2D(lm[4], lm[10]) / palmScale;

  const thumbAngle = angleDeg(lm[1], lm[2], lm[4]);
  const thumbOutsidePalm =
    Math.sign(lm[4].x - lm[5].x) === Math.sign(lm[5].x - lm[17].x) &&
    thumbAbductDist > 0.36;
  const thumbOut =
    (thumbAbductDist > 0.46 && thumbAngle > 124 && thumbPinkyMcpDist > 0.72) ||
    (thumbOutsidePalm && thumbAngle > 120);
  const thumbAcross = !thumbOutsidePalm && thumbPinkyMcpDist < 0.78 && thumbAbductDist < 0.58;
  const highestKnuckleY = Math.min(lm[5].y, lm[9].y, lm[13].y);
  const thumbUp =
    lm[4].y < lm[3].y &&
    lm[3].y < lm[2].y &&
    lm[4].y < highestKnuckleY - 0.03 * palmScale &&
    thumbAbductDist > 0.36 &&
    thumbAngle > 112;

  const indexMiddleSpread = dist2D(lm[8], lm[12]) / palmScale;
  const middleRingSpread = dist2D(lm[12], lm[16]) / palmScale;
  const ringPinkySpread = dist2D(lm[16], lm[20]) / palmScale;
  const avgOpenSpread = (indexMiddleSpread + middleRingSpread + ringPinkySpread) / 3;

  const indexMiddleCrossed =
    idx.state === 'extended' &&
    mid.state === 'extended' &&
    dist2D(lm[8], lm[12]) / palmScale < 0.24 &&
    dist2D(lm[8], lm[12]) < dist2D(lm[6], lm[10]) * 0.95;

  const dx = lm[9].x - lm[0].x;
  const dy = lm[9].y - lm[0].y;
  const axisAngle = Math.atan2(dy, dx) * (180 / Math.PI);

  let orientation: 'up' | 'side' | 'down' = 'up';
  if (axisAngle >= 32 && axisAngle <= 148) {
    orientation = 'down';
  } else if ((axisAngle > -32 && axisAngle < 32) || axisAngle < -148 || axisAngle > 148) {
    orientation = 'side';
  }

  const isDiagonalAxis =
    orientation === 'up' && Math.abs(dx) > Math.abs(dy) * 0.72;

  return {
    index: idx.state,
    middle: mid.state,
    ring: rng.state,
    pinky: pnk.state,
    indexAngle: idx.angle,
    middleAngle: mid.angle,
    ringAngle: rng.angle,
    pinkyAngle: pnk.angle,
    thumbOut,
    thumbAcross,
    thumbUp,
    thumbIndexDist,
    thumbMiddleDist,
    thumbPinkyMcpDist,
    thumbIndexPipDist,
    thumbMiddlePipDist,
    indexMiddleSpread,
    middleRingSpread,
    ringPinkySpread,
    avgOpenSpread,
    indexMiddleCrossed,
    orientation,
    isDiagonalAxis,
    palmScale,
    wristToMiddleTip: dist2D(lm[0], lm[12]) / palmScale,
  };
}

interface CandidateScore {
  label: string;
  entryType: 'letter' | 'phrase';
  score: number;
}

export function classifyHandLandmarks(
  rawLandmarks: NormalizedLandmark[] | undefined,
  aspectRatio = 1,
  mode: RecognitionMode = 'all',
  motion: MotionHints = { jMotion: false, zMotion: false }
): GestureClassification {
  if (!rawLandmarks || rawLandmarks.length < 21) {
    return {
      gesture: null,
      entryType: 'letter',
      confidence: 0,
      isRecognized: false,
      fingerSummary: 'No hand in frame',
    };
  }

  const landmarks = toMetricPoints(rawLandmarks, aspectRatio);
  const f = extractFeatures(landmarks);
  const candidates: CandidateScore[] = [];

  const allowPhrases = mode === 'all' || mode === 'phrases';
  const allowAlphabet = mode === 'all' || mode === 'alphabet';

  const extCount = [f.index, f.middle, f.ring, f.pinky].filter((s) => s === 'extended').length;
  const curlCount = [f.index, f.middle, f.ring, f.pinky].filter((s) => s === 'curled').length;

  // --- PHRASES ---

  // HELLO (Open 5-finger palm upright, thumb open/not tucked across palm)
  if (
    allowPhrases &&
    curlCount === 0 &&
    extCount >= 3 &&
    f.orientation === 'up' &&
    f.thumbIndexDist >= 0.42 &&
    (f.thumbOut || (!f.thumbAcross && extCount === 4))
  ) {
    const spreadBonus = Math.min(12, Math.round(f.avgOpenSpread * 20));
    const thumbBonus = f.thumbOut ? 6 : 0;
    const fullExtBonus = extCount === 4 ? 3 : 0;
    candidates.push({
      label: 'HELLO',
      entryType: 'phrase',
      score: Math.min(97, 81 + spreadBonus + thumbBonus + fullExtBonus),
    });
  }

  // SPACE (Open 5-finger hand held clearly horizontally sideways)
  if (allowPhrases && extCount === 4 && f.orientation === 'side') {
    candidates.push({ label: 'SPACE', entryType: 'phrase', score: 88 });
  }

  // I LOVE YOU (Thumb + Index + Pinky extended; middle & ring curled)
  if (
    allowPhrases &&
    f.thumbOut &&
    f.index === 'extended' &&
    f.middle === 'curled' &&
    f.ring === 'curled' &&
    f.pinky === 'extended'
  ) {
    candidates.push({ label: 'I LOVE YOU', entryType: 'phrase', score: 94 });
  }

  // NO (ASL: Index + Middle fingertips pinch/tap against thumb tip; ring & pinky curled)
  if (
    allowPhrases &&
    f.thumbIndexDist < 0.44 &&
    f.thumbMiddleDist < 0.48 &&
    f.ring === 'curled' &&
    f.pinky === 'curled' &&
    f.index !== 'extended'
  ) {
    candidates.push({ label: 'NO', entryType: 'phrase', score: 93 });
  }

  // YES (Thumbs-up gesture, thumb clearly separated from index & middle tips)
  if (
    allowPhrases &&
    curlCount >= 3 &&
    f.index !== 'extended' &&
    f.pinky !== 'extended' &&
    f.thumbUp &&
    f.thumbIndexDist >= 0.50 &&
    f.thumbMiddleDist >= 0.50
  ) {
    candidates.push({ label: 'YES', entryType: 'phrase', score: 92 });
  }

  // --- ALPHABET A–Z (+ PEACE shared V-shape handling) ---

  // B (4 fingers upright pressed together, thumb tucked across palm)
  if (allowAlphabet && extCount === 4 && f.orientation === 'up' && !f.thumbOut && f.thumbAcross) {
    candidates.push({ label: 'B', entryType: 'letter', score: 92 });
  }

  // Y (Thumb + Pinky extended; index, middle, ring curled)
  if (
    allowAlphabet &&
    f.thumbOut &&
    f.index === 'curled' &&
    f.middle === 'curled' &&
    f.ring === 'curled' &&
    f.pinky === 'extended'
  ) {
    candidates.push({ label: 'Y', entryType: 'letter', score: 93 });
  }

  // I & J (Only pinky extended, thumb across)
  if (
    allowAlphabet &&
    !f.thumbOut &&
    f.index === 'curled' &&
    f.middle === 'curled' &&
    f.ring === 'curled' &&
    f.pinky === 'extended'
  ) {
    if (motion.jMotion || f.orientation === 'side' || f.orientation === 'down') {
      candidates.push({ label: 'J', entryType: 'letter', score: 91 });
    } else {
      candidates.push({ label: 'I', entryType: 'letter', score: 91 });
    }
  }

  // L (Thumb out + Index extended upright; middle, ring, pinky curled)
  if (
    allowAlphabet &&
    f.thumbOut &&
    f.index === 'extended' &&
    f.middle === 'curled' &&
    f.ring === 'curled' &&
    f.pinky === 'curled' &&
    f.orientation === 'up'
  ) {
    candidates.push({ label: 'L', entryType: 'letter', score: 93 });
  }

  // G (Index + thumb pointing sideways)
  if (
    allowAlphabet &&
    f.index === 'extended' &&
    f.middle === 'curled' &&
    f.ring === 'curled' &&
    f.pinky === 'curled' &&
    f.orientation === 'side'
  ) {
    candidates.push({ label: 'G', entryType: 'letter', score: 88 });
  }

  // Q (Index + thumb pointing downward)
  if (
    allowAlphabet &&
    f.index === 'extended' &&
    f.middle === 'curled' &&
    f.ring === 'curled' &&
    f.pinky === 'curled' &&
    f.orientation === 'down'
  ) {
    candidates.push({ label: 'Q', entryType: 'letter', score: 87 });
  }

  // D & Z (Index extended upright; middle, ring, pinky curled)
  if (
    allowAlphabet &&
    f.index === 'extended' &&
    f.middle !== 'extended' &&
    f.ring === 'curled' &&
    f.pinky === 'curled' &&
    f.orientation === 'up' &&
    !f.thumbOut
  ) {
    if (motion.zMotion || (f.isDiagonalAxis && f.thumbMiddleDist >= 0.55)) {
      candidates.push({ label: 'Z', entryType: 'letter', score: motion.zMotion ? 93 : 88 });
    } else {
      const oRingBonus = f.thumbMiddleDist < 0.55 ? 10 : 4;
      candidates.push({ label: 'D', entryType: 'letter', score: 82 + oRingBonus });
    }
  }

  // F (Thumb + Index pinch; middle, ring, pinky extended)
  if (
    allowAlphabet &&
    f.thumbIndexDist < 0.42 &&
    f.middle === 'extended' &&
    f.ring === 'extended' &&
    f.pinky === 'extended'
  ) {
    candidates.push({ label: 'F', entryType: 'letter', score: 92 });
  }

  // W (Index, middle, ring extended & spread; pinky curled)
  if (
    allowAlphabet &&
    f.index === 'extended' &&
    f.middle === 'extended' &&
    f.ring === 'extended' &&
    f.pinky === 'curled'
  ) {
    candidates.push({ label: 'W', entryType: 'letter', score: 92 });
  }

  // H (Index + middle extended sideways)
  if (
    allowAlphabet &&
    f.index === 'extended' &&
    f.middle === 'extended' &&
    f.ring === 'curled' &&
    f.pinky === 'curled' &&
    f.orientation === 'side'
  ) {
    candidates.push({ label: 'H', entryType: 'letter', score: 89 });
  }

  // P (Index + middle downward)
  if (
    allowAlphabet &&
    f.index === 'extended' &&
    f.middle === 'extended' &&
    f.ring === 'curled' &&
    f.pinky === 'curled' &&
    f.orientation === 'down'
  ) {
    candidates.push({ label: 'P', entryType: 'letter', score: 86 });
  }

  // R, U, V, K, PEACE (Index + middle extended upright; ring & pinky curled)
  if (
    f.index === 'extended' &&
    f.middle === 'extended' &&
    f.ring === 'curled' &&
    f.pinky === 'curled' &&
    f.orientation === 'up'
  ) {
    if (allowAlphabet && f.indexMiddleCrossed) {
      candidates.push({ label: 'R', entryType: 'letter', score: 89 });
    } else if (allowAlphabet && f.indexMiddleSpread < 0.28) {
      candidates.push({ label: 'U', entryType: 'letter', score: 91 });
    } else if (
      allowAlphabet &&
      f.thumbOut &&
      dist2D(landmarks[4], landmarks[10]) / f.palmScale < 0.55
    ) {
      candidates.push({ label: 'K', entryType: 'letter', score: 86 });
    } else if (mode === 'phrases') {
      candidates.push({ label: 'PEACE', entryType: 'phrase', score: 93 });
    } else if (mode === 'alphabet') {
      candidates.push({ label: 'V', entryType: 'letter', score: 92 });
    } else {
      // 'all' mode: wide V-spread maps to PEACE, moderate V-spread maps to V
      if (f.indexMiddleSpread >= 0.44) {
        candidates.push({ label: 'PEACE', entryType: 'phrase', score: 93 });
      } else {
        candidates.push({ label: 'V', entryType: 'letter', score: 92 });
      }
    }
  }

  // X (Index hooked, other fingers curled)
  if (
    allowAlphabet &&
    f.index === 'hooked' &&
    f.middle === 'curled' &&
    f.ring === 'curled' &&
    f.pinky === 'curled' &&
    !f.thumbOut
  ) {
    candidates.push({ label: 'X', entryType: 'letter', score: 85 });
  }

  // C & O (All fingers hooked / curved)
  const hookedCount = [f.index, f.middle, f.ring, f.pinky].filter((s) => s === 'hooked').length;
  if (allowAlphabet && hookedCount >= 3 && f.orientation === 'up') {
    if (f.thumbIndexDist < 0.42) {
      candidates.push({ label: 'O', entryType: 'letter', score: 89 });
    } else if (f.thumbIndexDist >= 0.48 && f.thumbIndexDist < 1.35) {
      candidates.push({ label: 'C', entryType: 'letter', score: 87 });
    }
  }

  // Fist family: A, S, T, E, M, N
  if (allowAlphabet && curlCount >= 3 && f.index !== 'extended' && f.pinky !== 'extended') {
    if (f.thumbOut && !f.thumbAcross && f.thumbIndexDist > 0.45 && !f.thumbUp) {
      candidates.push({ label: 'A', entryType: 'letter', score: 88 });
    } else if (
      !f.thumbOut &&
      !f.thumbUp &&
      f.thumbIndexPipDist < 0.44 &&
      f.thumbMiddlePipDist < 0.52 &&
      landmarks[4].y < landmarks[5].y + 0.08 * f.palmScale
    ) {
      candidates.push({ label: 'T', entryType: 'letter', score: 89 });
    } else if (f.thumbAcross && f.wristToMiddleTip < 1.05) {
      candidates.push({ label: 'S', entryType: 'letter', score: 86 });
    } else if (!f.thumbOut && f.thumbIndexDist < 0.55 && f.indexAngle < 115) {
      candidates.push({ label: 'E', entryType: 'letter', score: 82 });
    } else if (f.thumbPinkyMcpDist < 0.55 && f.ring === 'curled') {
      candidates.push({ label: 'M', entryType: 'letter', score: 78 });
    } else if (f.thumbPinkyMcpDist >= 0.55 && f.thumbAcross) {
      candidates.push({ label: 'N', entryType: 'letter', score: 77 });
    } else if (mode === 'alphabet' && f.thumbUp) {
      candidates.push({ label: 'A', entryType: 'letter', score: 86 });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  const fingerSummary = `I:${f.index[0].toUpperCase()} M:${f.middle[0].toUpperCase()} R:${f.ring[0].toUpperCase()} P:${f.pinky[0].toUpperCase()} · ${f.orientation}`;

  if (!best || best.score < 70) {
    return {
      gesture: null,
      entryType: 'letter',
      confidence: best ? Math.min(68, best.score) : 34,
      isRecognized: false,
      fingerSummary,
    };
  }

  const clarityBonus =
    best.label === 'V' ||
    best.label === 'PEACE' ||
    best.label === 'L' ||
    best.label === 'Y' ||
    best.label === 'HELLO'
      ? Math.min(5, Math.round((f.indexMiddleSpread + f.ringPinkySpread) * 4))
      : 0;

  return {
    gesture: best.label,
    entryType: best.entryType,
    confidence: Math.min(99, Math.round((best.score + clarityBonus) * 10) / 10),
    isRecognized: true,
    fingerSummary,
  };
}
