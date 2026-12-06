// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPresenceTracker,
  registerUnloadSessionGuard,
  sampleVideoPresence,
  sendSessionKeepaliveAction,
  startCameraPresenceLoop,
} from './cameraPresence';

function makeRgbaData(width: number, height: number, fill: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = fill(x, y);
      const offset = (y * width + x) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
  }
  return data;
}

function makeMockCanvas(rgbaData: Uint8ClampedArray): HTMLCanvasElement {
  const ctx = {
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data: rgbaData })),
  };
  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement;
}

describe('cameraPresence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T06:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('createPresenceTracker', () => {
    it('auto-pauses after continuous absence >= absenceThresholdMs and fires onAbsent once', () => {
      const onAbsent = vi.fn();
      const onReturn = vi.fn();
      const tracker = createPresenceTracker({
        absenceThresholdMs: 5000,
        returnThresholdMs: 2000,
        onAbsent,
        onReturn,
      });

      expect(tracker.getPauseSource()).toBe('none');

      tracker.feedSample(false);
      vi.advanceTimersByTime(4999);
      tracker.feedSample(false);
      expect(onAbsent).not.toHaveBeenCalled();
      expect(tracker.getPauseSource()).toBe('none');

      vi.advanceTimersByTime(1);
      tracker.feedSample(false);
      expect(onAbsent).toHaveBeenCalledTimes(1);
      expect(tracker.getPauseSource()).toBe('auto_absence');

      // Continued absence does not re-fire onAbsent.
      vi.advanceTimersByTime(10000);
      tracker.feedSample(false);
      expect(onAbsent).toHaveBeenCalledTimes(1);
      expect(onReturn).not.toHaveBeenCalled();
    });

    it('auto-resumes after continuous presence >= returnThresholdMs only when auto_absence', () => {
      const onAbsent = vi.fn();
      const onReturn = vi.fn();
      const tracker = createPresenceTracker({
        absenceThresholdMs: 5000,
        returnThresholdMs: 2000,
        onAbsent,
        onReturn,
      });

      tracker.feedSample(false, 1000);
      tracker.feedSample(false, 6000);
      expect(tracker.getPauseSource()).toBe('auto_absence');
      expect(onAbsent).toHaveBeenCalledTimes(1);

      tracker.feedSample(true, 7000);
      tracker.feedSample(true, 8999);
      expect(onReturn).not.toHaveBeenCalled();
      expect(tracker.getPauseSource()).toBe('auto_absence');

      tracker.feedSample(true, 9000);
      expect(onReturn).toHaveBeenCalledTimes(1);
      expect(tracker.getPauseSource()).toBe('none');

      // Continued presence does not re-fire onReturn.
      tracker.feedSample(true, 15000);
      expect(onReturn).toHaveBeenCalledTimes(1);
    });

    it('NEVER auto-resumes when paused manually', () => {
      const onAbsent = vi.fn();
      const onReturn = vi.fn();
      const tracker = createPresenceTracker({
        absenceThresholdMs: 5000,
        returnThresholdMs: 2000,
        onAbsent,
        onReturn,
      });

      tracker.setManualPause();
      expect(tracker.getPauseSource()).toBe('manual');

      // Even long presence or absence does not alter manual pause.
      tracker.feedSample(false, 1000);
      tracker.feedSample(false, 10000);
      expect(onAbsent).not.toHaveBeenCalled();
      expect(tracker.getPauseSource()).toBe('manual');

      tracker.feedSample(true, 11000);
      tracker.feedSample(true, 20000);
      expect(onReturn).not.toHaveBeenCalled();
      expect(tracker.getPauseSource()).toBe('manual');

      // Clearing pause restores active tracking.
      tracker.clearPause();
      expect(tracker.getPauseSource()).toBe('none');

      tracker.feedSample(false, 21000);
      tracker.feedSample(false, 26000);
      expect(onAbsent).toHaveBeenCalledTimes(1);
      expect(tracker.getPauseSource()).toBe('auto_absence');
    });

    it('ignores brief flickers shorter than absence and return thresholds', () => {
      const onAbsent = vi.fn();
      const onReturn = vi.fn();
      const tracker = createPresenceTracker({
        absenceThresholdMs: 5000,
        returnThresholdMs: 2000,
        onAbsent,
        onReturn,
      });

      // 4s absence, then brief presence flicker -> resets absence timer.
      tracker.feedSample(false, 0);
      tracker.feedSample(false, 4000);
      tracker.feedSample(true, 4500);
      tracker.feedSample(false, 5000);
      tracker.feedSample(false, 9500);
      expect(onAbsent).not.toHaveBeenCalled();
      expect(tracker.getPauseSource()).toBe('none');

      // Now reaches full 5000ms from 5000 -> 10000.
      tracker.feedSample(false, 10000);
      expect(onAbsent).toHaveBeenCalledTimes(1);
      expect(tracker.getPauseSource()).toBe('auto_absence');

      // 1.5s presence, then brief absence flicker -> resets return timer.
      tracker.feedSample(true, 11000);
      tracker.feedSample(true, 12500);
      tracker.feedSample(false, 12800);
      tracker.feedSample(true, 13000);
      tracker.feedSample(true, 14900);
      expect(onReturn).not.toHaveBeenCalled();
      expect(tracker.getPauseSource()).toBe('auto_absence');

      // Reaches full 2000ms from 13000 -> 15000.
      tracker.feedSample(true, 15000);
      expect(onReturn).toHaveBeenCalledTimes(1);
      expect(tracker.getPauseSource()).toBe('none');
    });

    it('reset() clears pause source and pending timers', () => {
      const onAbsent = vi.fn();
      const tracker = createPresenceTracker({ absenceThresholdMs: 5000, onAbsent });

      tracker.feedSample(false, 1000);
      tracker.reset();
      expect(tracker.getPauseSource()).toBe('none');

      // Timer was cleared, so 5000ms after original 1000ms should not trigger.
      tracker.feedSample(false, 6000);
      expect(onAbsent).not.toHaveBeenCalled();

      tracker.feedSample(false, 11000);
      expect(onAbsent).toHaveBeenCalledTimes(1);
    });
  });

  describe('sampleVideoPresence and startCameraPresenceLoop', () => {
    it('returns null safely when video is not ready or 2D canvas is unavailable in jsdom', () => {
      expect(sampleVideoPresence(null)).toBeNull();
      expect(sampleVideoPresence({ readyState: 1, videoWidth: 640, videoHeight: 480 } as HTMLVideoElement)).toBeNull();
      expect(sampleVideoPresence({ readyState: 4, videoWidth: 0, videoHeight: 480 } as HTMLVideoElement)).toBeNull();

      // In jsdom without canvas implementation, getContext('2d') returns null or throws; must return null without throwing.
      const readyVideo = { readyState: 4, videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;
      expect(() => sampleVideoPresence(readyVideo)).not.toThrow();
      expect(sampleVideoPresence(readyVideo)).toBeNull();
    });

    it('distinguishes covered/black lens and uniform static frames from live human frames', () => {
      const video = { readyState: 4, videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;

      // Covered / black lens (very low luminance)
      const blackData = makeRgbaData(48, 36, () => [5, 5, 5]);
      const blackSample = sampleVideoPresence(video, null, { canvas: makeMockCanvas(blackData) });
      expect(blackSample).not.toBeNull();
      expect(blackSample?.present).toBe(false);
      expect(blackSample?.frame).toBeInstanceOf(Uint8ClampedArray);

      // Uniform static gray frame (normal luminance, zero variance, zero motion)
      const flatData = makeRgbaData(48, 36, () => [140, 140, 140]);
      const flatFirst = sampleVideoPresence(video, null, { canvas: makeMockCanvas(flatData) });
      expect(flatFirst?.present).toBe(false);
      const flatSecond = sampleVideoPresence(video, flatFirst?.frame, { canvas: makeMockCanvas(flatData) });
      expect(flatSecond?.present).toBe(false);
      expect(flatSecond?.frameDiff).toBe(0);

      // Live human scene with normal luminance, contrast, and motion
      const liveFrame1 = makeRgbaData(48, 36, (x, y) => {
        const isPerson = x > 14 && x < 34 && y > 6 && y < 32;
        return isPerson ? [180, 145, 120] : [55, 60, 70];
      });
      const liveFrame2 = makeRgbaData(48, 36, (x, y) => {
        const isPerson = x > 16 && x < 36 && y > 6 && y < 32;
        return isPerson ? [185, 148, 122] : [55, 60, 70];
      });

      const firstLive = sampleVideoPresence(video, null, { canvas: makeMockCanvas(liveFrame1) });
      expect(firstLive?.present).toBe(true);

      const secondLive = sampleVideoPresence(video, firstLive?.frame, { canvas: makeMockCanvas(liveFrame2) });
      expect(secondLive?.present).toBe(true);
      expect((secondLive?.frameDiff ?? 0)).toBeGreaterThan(1);
    });

    it('runs polling loop via setInterval, drives tracker, and cleans up on stop()', () => {
      const onAbsent = vi.fn();
      const onReturn = vi.fn();
      const onSample = vi.fn();
      const tracker = createPresenceTracker({
        absenceThresholdMs: 3000,
        returnThresholdMs: 2000,
        onAbsent,
        onReturn,
      });

      let isPresent = false;
      const sampler = vi.fn(() => ({
        present: isPresent,
        frame: new Uint8ClampedArray([isPresent ? 180 : 5]),
      }));
      const video = { readyState: 4, videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;

      const stop = startCameraPresenceLoop({
        video: () => video,
        tracker,
        intervalMs: 1000,
        onSample,
        sampler,
      });

      // t=1000, 2000, 3000 -> absentSince=1000, at t=4000 elapsed=3000 -> onAbsent!
      vi.advanceTimersByTime(3000);
      expect(onAbsent).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000);
      expect(onAbsent).toHaveBeenCalledTimes(1);
      expect(tracker.getPauseSource()).toBe('auto_absence');

      // Student returns -> t=5000 (presentSince=5000), t=6000 (1000ms), t=7000 (2000ms) -> onReturn!
      isPresent = true;
      vi.advanceTimersByTime(3000);
      expect(onReturn).toHaveBeenCalledTimes(1);
      expect(tracker.getPauseSource()).toBe('none');

      const sampleCountBeforeStop = onSample.mock.calls.length;
      stop();
      stop(); // idempotent

      vi.advanceTimersByTime(10000);
      expect(onSample).toHaveBeenCalledTimes(sampleCountBeforeStop);
    });
  });

  describe('sendSessionKeepaliveAction and registerUnloadSessionGuard', () => {
    it('sends POST with keepalive: true, credentials: include, Authorization header, and never logs token', () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true } as Response);
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const sent = sendSessionKeepaliveAction({
        apiBase: '/api/v1/',
        sessionId: 'session 42/abc',
        action: 'finish',
        token: 'super-secret-jwt-token',
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      expect(sent).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/study-sessions/session%2042%2Fabc/finish',
        {
          method: 'POST',
          keepalive: true,
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer super-secret-jwt-token',
          },
          body: '{}',
        },
      );
      expect(consoleLogSpy).not.toHaveBeenCalled();
      expect(consoleWarnSpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    it('handles fetch errors gracefully without throwing or leaking token', () => {
      const throwingFetch = vi.fn(() => {
        throw new Error('network blocked');
      });
      const rejectingFetch = vi.fn().mockRejectedValue(new Error('aborted'));

      expect(() =>
        sendSessionKeepaliveAction({
          apiBase: '/api/v1',
          sessionId: 'sess-1',
          action: 'pause',
          token: 'secret-token',
          fetchImpl: throwingFetch as unknown as typeof fetch,
        }),
      ).not.toThrow();

      expect(
        sendSessionKeepaliveAction({
          apiBase: '/api/v1',
          sessionId: 'sess-1',
          action: 'pause',
          token: 'secret-token',
          fetchImpl: throwingFetch as unknown as typeof fetch,
        }),
      ).toBe(false);

      expect(
        sendSessionKeepaliveAction({
          apiBase: '/api/v1',
          sessionId: 'sess-1',
          action: 'pause',
          token: 'secret-token',
          fetchImpl: rejectingFetch as unknown as typeof fetch,
        }),
      ).toBe(true);
    });

    it('fires onPageUnload with keepalive at most once across beforeunload + pagehide, handles visibilitychange, and cleans up on dispose()', () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true } as Response);
      const onVisibilityHidden = vi.fn();

      const dispose = registerUnloadSessionGuard({
        onPageUnload: () => {
          sendSessionKeepaliveAction({
            apiBase: '/api/v1',
            sessionId: 'sess-unload-1',
            action: 'finish',
            token: 'tok-123',
            fetchImpl: fetchMock as unknown as typeof fetch,
          });
        },
        onVisibilityHidden,
      });

      // Visibility visible -> does not trigger hidden callback
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      expect(onVisibilityHidden).not.toHaveBeenCalled();

      // Visibility hidden -> triggers callback
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      expect(onVisibilityHidden).toHaveBeenCalledTimes(1);

      // Both beforeunload and pagehide fire -> onPageUnload runs ONCE only
      window.dispatchEvent(new Event('beforeunload'));
      window.dispatchEvent(new Event('pagehide'));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/study-sessions/sess-unload-1/finish',
        expect.objectContaining({ method: 'POST', keepalive: true }),
      );

      // After dispose(), listeners are removed
      dispose();
      document.dispatchEvent(new Event('visibilitychange'));
      expect(onVisibilityHidden).toHaveBeenCalledTimes(1);
    });

    it('prevents unload callback from running after dispose()', () => {
      const onPageUnload = vi.fn();
      const onVisibilityHidden = vi.fn();

      const dispose = registerUnloadSessionGuard({
        onPageUnload,
        onVisibilityHidden,
      });

      dispose();

      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('beforeunload'));
      window.dispatchEvent(new Event('pagehide'));

      expect(onPageUnload).not.toHaveBeenCalled();
      expect(onVisibilityHidden).not.toHaveBeenCalled();
    });
  });
});
