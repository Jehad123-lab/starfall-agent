// Face tracking adapter — MediaPipe Face Landmarker (wasm, runs fully on-device).
// Video never leaves the browser. Only structured signals are used by the app,
// and only those signals (+ transcript) may be sent to /api/decide.

export interface FaceSignals {
  faceFound: boolean;
  /** Raw gaze estimate, roughly 0..1 before calibration. */
  gazeRaw: { x: number; y: number };
  /** Eye aspect ratio, ~0.25 open, <0.15 closed. */
  ear: number;
  /** Mouth openness ratio, ~0.05 closed, >0.35 open. */
  mouth: number;
  /** Smile proxy 0..1. */
  smile: number;
}

export const EMPTY_SIGNALS: FaceSignals = {
  faceFound: false,
  gazeRaw: { x: 0.5, y: 0.5 },
  ear: 0.28,
  mouth: 0.05,
  smile: 0,
};

type Landmark = { x: number; y: number; z?: number };

const dist = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y);

function eyeAspectRatio(lm: Landmark[], idx: number[]): number {
  const [p1, p2, p3, p4, p5, p6] = idx.map((i) => lm[i]);
  const vertical = dist(p2, p6) + dist(p3, p5);
  const horizontal = 2 * dist(p1, p4);
  return horizontal > 0 ? vertical / horizontal : 0.28;
}

export function signalsFromLandmarks(lm: Landmark[]): FaceSignals {
  if (!lm || lm.length < 478) return EMPTY_SIGNALS;

  const earLeft = eyeAspectRatio(lm, [33, 160, 158, 133, 153, 144]);
  const earRight = eyeAspectRatio(lm, [362, 385, 387, 263, 373, 380]);
  const ear = (earLeft + earRight) / 2;

  // Iris centers: 468 (left), 473 (right). Normalize inside each eye's corners.
  const irisInEye = (iris: Landmark, cornerA: Landmark, cornerB: Landmark, top: Landmark, bottom: Landmark) => {
    const w = Math.abs(cornerB.x - cornerA.x) || 0.001;
    const h = Math.abs(bottom.y - top.y) || 0.001;
    return {
      x: (iris.x - Math.min(cornerA.x, cornerB.x)) / w,
      y: (iris.y - top.y) / h,
    };
  };
  const gL = irisInEye(lm[468], lm[33], lm[133], lm[159], lm[145]);
  const gR = irisInEye(lm[473], lm[362], lm[263], lm[386], lm[374]);
  // Head-turn proxy from nose tip vs face edges, so gaze range is usable.
  const faceW = Math.abs(lm[454].x - lm[234].x) || 0.001;
  const headX = (lm[1].x - Math.min(lm[234].x, lm[454].x)) / faceW; // ~0.5 centered
  const headY = lm[1].y;

  // Camera is mirrored for the user, so invert x to match screen direction.
  const gazeRaw = {
    x: clamp01(1 - ((gL.x + gR.x) / 2) * 0.7 - headX * 0.3 + 0.15),
    y: clamp01(((gL.y + gR.y) / 2) * 0.55 + headY * 0.75 - 0.18),
  };

  const mouthWidth = dist(lm[61], lm[291]) || 0.001;
  const mouth = dist(lm[13], lm[14]) / mouthWidth;
  const cornerY = (lm[61].y + lm[291].y) / 2;
  const smile = clamp01(((lm[13].y - cornerY) / mouthWidth + 0.12) * 2.2);

  return { faceFound: true, gazeRaw, ear, mouth, smile };
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** 9-point calibration: raw gaze captured while looking at each screen point. */
export interface Calibration {
  cols: [number, number, number]; // raw x for screen left / center / right
  rows: [number, number, number]; // raw y for screen top / center / bottom
}

export const DEFAULT_CALIBRATION: Calibration = {
  cols: [0.22, 0.5, 0.78],
  rows: [0.25, 0.5, 0.75],
};

function piecewise(raw: number, stops: [number, number, number]): number {
  const [a, b, c] = stops;
  const out = [0.08, 0.5, 0.92];
  if (raw <= a) return clamp01(out[0] + ((raw - a) / Math.max(0.01, b - a)) * (out[1] - out[0]));
  if (raw <= b) return out[0] + ((raw - a) / Math.max(0.01, b - a)) * (out[1] - out[0]);
  if (raw <= c) return out[1] + ((raw - b) / Math.max(0.01, c - b)) * (out[2] - out[1]);
  return clamp01(out[2] + ((raw - c) / Math.max(0.01, c - b)) * (out[2] - out[1]));
}

export function applyCalibration(raw: { x: number; y: number }, cal: Calibration, sensitivity: number) {
  const x = piecewise(raw.x, cal.cols);
  const y = piecewise(raw.y, cal.rows);
  return {
    x: clamp01(0.5 + (x - 0.5) * sensitivity),
    y: clamp01(0.5 + (y - 0.5) * sensitivity),
  };
}

export function calibrationFromSamples(samples: { x: number; y: number }[]): Calibration {
  // samples ordered row-major over the 3x3 grid.
  const col = (c: number) => avg([samples[c].x, samples[3 + c].x, samples[6 + c].x]);
  const row = (r: number) => avg([samples[r * 3].y, samples[r * 3 + 1].y, samples[r * 3 + 2].y]);
  const cols = [col(0), col(1), col(2)] as [number, number, number];
  const rows = [row(0), row(1), row(2)] as [number, number, number];
  // Guard against degenerate captures.
  if (!(cols[0] < cols[1] && cols[1] < cols[2])) return DEFAULT_CALIBRATION;
  if (!(rows[0] < rows[1] && rows[1] < rows[2])) return DEFAULT_CALIBRATION;
  return { cols, rows };
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export class FaceTracker {
  private landmarker: { detectForVideo: (v: HTMLVideoElement, t: number) => { faceLandmarks?: Landmark[][] } } | null =
    null;
  private raf = 0;
  private lastTime = -1;

  async init(): Promise<void> {
    const vision = await import("@mediapipe/tasks-vision");
    const fileset = await vision.FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm",
    );
    this.landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath:
          "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: false,
    });
  }

  start(video: HTMLVideoElement, onSignals: (s: FaceSignals) => void): void {
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (!this.landmarker || video.readyState < 2) return;
      if (video.currentTime === this.lastTime) return;
      this.lastTime = video.currentTime;
      try {
        const result = this.landmarker.detectForVideo(video, performance.now());
        const lm = result.faceLandmarks?.[0];
        onSignals(lm ? signalsFromLandmarks(lm) : EMPTY_SIGNALS);
      } catch {
        onSignals(EMPTY_SIGNALS);
      }
    };
    loop();
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }
}
