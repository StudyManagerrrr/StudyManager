export type PauseSource = 'none' | 'manual' | 'auto_absence';

export type PresenceTrackerOptions = {
  absenceThresholdMs?: number;
  returnThresholdMs?: number;
  onAbsent?: () => void;
  onReturn?: () => void;
};

export type PresenceTracker = {
  feedSample: (present: boolean, nowMs?: number) => PauseSource;
  setManualPause: () => void;
  clearPause: () => void;
  getPauseSource: () => PauseSource;
  reset: () => void;
};

export function createPresenceTracker(options: PresenceTrackerOptions = {}): PresenceTracker {
  const absenceThresholdMs = Math.max(0, options.absenceThresholdMs ?? 5000);
  const returnThresholdMs = Math.max(0, options.returnThresholdMs ?? 2000);
  const { onAbsent, onReturn } = options;

  let pauseSource: PauseSource = 'none';
  let absentSinceMs: number | null = null;
  let presentSinceMs: number | null = null;

  const feedSample = (present: boolean, nowMs = Date.now()): PauseSource => {
    if (!present) {
      presentSinceMs = null;
      if (pauseSource === 'none') {
        if (absentSinceMs === null) {
          absentSinceMs = nowMs;
        }
        if (nowMs - absentSinceMs >= absenceThresholdMs) {
          pauseSource = 'auto_absence';
          absentSinceMs = null;
          onAbsent?.();
        }
      }
      return pauseSource;
    }

    absentSinceMs = null;
    if (pauseSource === 'auto_absence') {
      if (presentSinceMs === null) {
        presentSinceMs = nowMs;
      }
      if (nowMs - presentSinceMs >= returnThresholdMs) {
        pauseSource = 'none';
        presentSinceMs = null;
        onReturn?.();
      }
    } else {
      presentSinceMs = null;
    }
    return pauseSource;
  };

  const setManualPause = () => {
    pauseSource = 'manual';
    absentSinceMs = null;
    presentSinceMs = null;
  };

  const clearPause = () => {
    pauseSource = 'none';
    absentSinceMs = null;
    presentSinceMs = null;
  };

  const getPauseSource = () => pauseSource;

  const reset = () => {
    pauseSource = 'none';
    absentSinceMs = null;
    presentSinceMs = null;
  };

  return {
    feedSample,
    setManualPause,
    clearPause,
    getPauseSource,
    reset,
  };
}

export type VideoPresenceSample = {
  present: boolean;
  frame?: Uint8ClampedArray;
  meanLuminance?: number;
  luminanceStdDev?: number;
  frameDiff?: number;
};

export type SampleVideoPresenceOptions = {
  width?: number;
  height?: number;
  minLuminance?: number;
  minStdDev?: number;
  minContrastStdDev?: number;
  minMotionDiff?: number;
  canvas?: HTMLCanvasElement | null;
};

let sharedSamplerCanvas: HTMLCanvasElement | null = null;

function getSamplerCanvas(width: number, height: number, provided?: HTMLCanvasElement | null): HTMLCanvasElement | null {
  if (provided) {
    provided.width = width;
    provided.height = height;
    return provided;
  }
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  if (!sharedSamplerCanvas) {
    sharedSamplerCanvas = document.createElement('canvas');
  }
  sharedSamplerCanvas.width = width;
  sharedSamplerCanvas.height = height;
  return sharedSamplerCanvas;
}

export function sampleVideoPresence(
  video: HTMLVideoElement | null,
  prevFrame?: Uint8ClampedArray | null,
  options: SampleVideoPresenceOptions = {},
): VideoPresenceSample | null {
  if (!video || video.readyState < 2 || !(video.videoWidth > 0) || !(video.videoHeight > 0)) {
    return null;
  }

  const width = Math.max(8, Math.floor(options.width ?? 48));
  const height = Math.max(8, Math.floor(options.height ?? 36));
  const minLuminance = options.minLuminance ?? 18;
  const minStdDev = options.minStdDev ?? 8;
  const minContrastStdDev = options.minContrastStdDev ?? 12;
  const minMotionDiff = options.minMotionDiff ?? 1.5;

  try {
    const canvas = getSamplerCanvas(width, height, options.canvas);
    if (!canvas || typeof canvas.getContext !== 'function') {
      return null;
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || typeof ctx.drawImage !== 'function' || typeof ctx.getImageData !== 'function') {
      return null;
    }

    ctx.drawImage(video, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData?.data;
    const pixelCount = width * height;
    if (!data || data.length < pixelCount * 4) {
      return null;
    }

    const frame = new Uint8ClampedArray(pixelCount);
    let sum = 0;
    for (let i = 0; i < pixelCount; i += 1) {
      const offset = i * 4;
      const y = Math.round(0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2]);
      frame[i] = y;
      sum += y;
    }

    const meanLuminance = sum / pixelCount;
    let varianceSum = 0;
    for (let i = 0; i < pixelCount; i += 1) {
      const delta = frame[i] - meanLuminance;
      varianceSum += delta * delta;
    }
    const luminanceStdDev = Math.sqrt(varianceSum / pixelCount);

    let frameDiff: number | undefined;
    if (prevFrame && prevFrame.length === pixelCount) {
      let diffSum = 0;
      for (let i = 0; i < pixelCount; i += 1) {
        diffSum += Math.abs(frame[i] - prevFrame[i]);
      }
      frameDiff = diffSum / pixelCount;
    }

    const hasNormalLuminance = meanLuminance >= minLuminance;
    const hasContrast = luminanceStdDev >= minContrastStdDev;
    const hasMotion = frameDiff !== undefined && frameDiff >= minMotionDiff;
    const isUniformStatic = luminanceStdDev < minStdDev && !hasMotion;

    const present = hasNormalLuminance && !isUniformStatic && (hasContrast || hasMotion);

    return {
      present,
      frame,
      meanLuminance,
      luminanceStdDev,
      frameDiff,
    };
  } catch {
    return null;
  }
}

export type CameraPresenceLoopOptions = {
  video: HTMLVideoElement | null | (() => HTMLVideoElement | null);
  tracker: PresenceTracker;
  intervalMs?: number;
  onSample?: (sample: VideoPresenceSample | null) => void;
  sampler?: (video: HTMLVideoElement | null, prevFrame?: Uint8ClampedArray | null) => VideoPresenceSample | null;
};

export function startCameraPresenceLoop({
  video,
  tracker,
  intervalMs = 1000,
  onSample,
  sampler = sampleVideoPresence,
}: CameraPresenceLoopOptions): () => void {
  const safeIntervalMs = Math.max(100, intervalMs);
  let prevFrame: Uint8ClampedArray | null = null;
  let stopped = false;

  const timerId = setInterval(() => {
    if (stopped) return;
    const currentVideo = typeof video === 'function' ? video() : video;
    const sample = sampler(currentVideo, prevFrame);
    if (sample) {
      if (sample.frame) {
        prevFrame = sample.frame;
      }
      tracker.feedSample(sample.present, Date.now());
    }
    onSample?.(sample);
  }, safeIntervalMs);

  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timerId);
    prevFrame = null;
  };
}

export type SessionKeepaliveAction = 'finish' | 'pause';

export type SendSessionKeepaliveOptions = {
  apiBase: string;
  sessionId: string;
  action: SessionKeepaliveAction;
  token?: string | null;
  fetchImpl?: typeof fetch;
};

export function sendSessionKeepaliveAction({
  apiBase,
  sessionId,
  action,
  token,
  fetchImpl = typeof fetch === 'function' ? fetch : undefined,
}: SendSessionKeepaliveOptions): boolean {
  if (!sessionId || !fetchImpl) {
    return false;
  }

  const normalizedBase = apiBase.replace(/\/$/, '');
  const url = `${normalizedBase}/study-sessions/${encodeURIComponent(sessionId)}/${action}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const result = fetchImpl(url, {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers,
      body: JSON.stringify({}),
    });
    if (result && typeof (result as Promise<Response>).catch === 'function') {
      void (result as Promise<Response>).catch(() => undefined);
    }
    return true;
  } catch {
    return false;
  }
}

export type UnloadSessionGuardOptions = {
  onPageUnload: () => void;
  onVisibilityHidden?: () => void;
  targetWindow?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  targetDocument?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'> | null;
};

export function registerUnloadSessionGuard({
  onPageUnload,
  onVisibilityHidden,
  targetWindow = typeof window !== 'undefined' ? window : null,
  targetDocument = typeof document !== 'undefined' ? document : null,
}: UnloadSessionGuardOptions): () => void {
  let unloaded = false;
  let disposed = false;

  const handleUnload = () => {
    if (disposed || unloaded) return;
    unloaded = true;
    try {
      onPageUnload();
    } catch {
      /* ignore errors during page unload */
    }
  };

  const handleVisibilityChange = () => {
    if (disposed) return;
    if (targetDocument?.visibilityState === 'hidden') {
      try {
        onVisibilityHidden?.();
      } catch {
        /* ignore visibility callback errors */
      }
    }
  };

  targetWindow?.addEventListener('pagehide', handleUnload);
  targetWindow?.addEventListener('beforeunload', handleUnload);
  targetDocument?.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    if (disposed) return;
    disposed = true;
    targetWindow?.removeEventListener('pagehide', handleUnload);
    targetWindow?.removeEventListener('beforeunload', handleUnload);
    targetDocument?.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}
