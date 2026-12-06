// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DEBOUNCE_MS,
  getViolationDebounceKey,
  isFullscreenSupported,
  safeExitFullscreen,
  shouldDebounceViolation,
  useQuizGuard,
  type QuizViolationEvent,
} from './quizGuard';

function defineDocProp<K extends keyof Document>(
  key: K,
  value: unknown,
): () => void {
  const original = Object.getOwnPropertyDescriptor(document, key);
  Object.defineProperty(document, key, {
    configurable: true,
    writable: true,
    value,
  });
  return () => {
    if (original) {
      Object.defineProperty(document, key, original);
    } else {
      delete (document as unknown as Record<string, unknown>)[key as string];
    }
  };
}

function defineElementProp(
  el: Element,
  key: string,
  value: unknown,
): () => void {
  const original = Object.getOwnPropertyDescriptor(el, key);
  Object.defineProperty(el, key, {
    configurable: true,
    writable: true,
    value,
  });
  return () => {
    if (original) {
      Object.defineProperty(el, key, original);
    } else {
      delete (el as unknown as Record<string, unknown>)[key];
    }
  };
}

describe('quizGuard pure helpers', () => {
  it('checks fullscreen support accurately', () => {
    expect(isFullscreenSupported(null)).toBe(false);
    expect(
      isFullscreenSupported({
        documentElement: { requestFullscreen: vi.fn() },
        fullscreenEnabled: true,
      } as unknown as Document),
    ).toBe(true);
    expect(
      isFullscreenSupported({
        documentElement: { requestFullscreen: vi.fn() },
        fullscreenEnabled: false,
      } as unknown as Document),
    ).toBe(false);
    expect(
      isFullscreenSupported({
        documentElement: {},
        fullscreenEnabled: true,
      } as unknown as Document),
    ).toBe(false);
  });

  it('groups tab_switch and window_blur into the same debounce bucket', () => {
    expect(getViolationDebounceKey('tab_switch')).toBe('focus_loss');
    expect(getViolationDebounceKey('window_blur')).toBe('focus_loss');
    expect(getViolationDebounceKey('pointer_leave')).toBe('pointer_leave');
    expect(getViolationDebounceKey('fullscreen_exit')).toBe('fullscreen_exit');

    const last: Record<string, number> = { focus_loss: 1000, pointer_leave: 1000 };
    expect(shouldDebounceViolation('window_blur', 1500, last, DEFAULT_DEBOUNCE_MS)).toBe(true);
    expect(shouldDebounceViolation('tab_switch', 1800, last, DEFAULT_DEBOUNCE_MS)).toBe(false);
    expect(shouldDebounceViolation('fullscreen_exit', 1100, last, DEFAULT_DEBOUNCE_MS)).toBe(false);
    expect(shouldDebounceViolation('pointer_leave', 1100, last, 0)).toBe(false);
  });

  it('exits fullscreen safely without throwing', async () => {
    const exitOk = vi.fn().mockResolvedValue(undefined);
    await safeExitFullscreen({ fullscreenElement: null, exitFullscreen: exitOk } as unknown as Document);
    expect(exitOk).not.toHaveBeenCalled();

    await safeExitFullscreen({ fullscreenElement: document.body, exitFullscreen: exitOk } as unknown as Document);
    expect(exitOk).toHaveBeenCalledOnce();

    const exitFail = vi.fn().mockRejectedValue(new Error('not active'));
    await expect(
      safeExitFullscreen({ fullscreenElement: document.body, exitFullscreen: exitFail } as unknown as Document),
    ).resolves.toBeUndefined();
  });
});

describe('useQuizGuard hook', () => {
  let restorers: Array<() => void> = [];

  beforeEach(() => {
    restorers = [];
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T06:00:00Z'));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    for (let i = restorers.length - 1; i >= 0; i -= 1) {
      restorers[i]();
    }
    restorers = [];
    vi.restoreAllMocks();
  });

  it('attaches zero listeners, never requests fullscreen, and records no violations when enabled is false', async () => {
    const docAddSpy = vi.spyOn(document, 'addEventListener');
    const docElAddSpy = vi.spyOn(document.documentElement, 'addEventListener');
    const winAddSpy = vi.spyOn(window, 'addEventListener');

    const container = document.createElement('div');
    const containerAddSpy = vi.spyOn(container, 'addEventListener');
    const containerRef = { current: container };

    const requestFullscreen = vi.fn().mockResolvedValue(undefined);
    restorers.push(defineElementProp(document.documentElement, 'requestFullscreen', requestFullscreen));
    restorers.push(defineDocProp('fullscreenEnabled', true));
    restorers.push(defineDocProp('fullscreenElement', null));
    restorers.push(defineDocProp('visibilityState', 'visible'));

    const onViolation = vi.fn();
    const { result } = renderHook(() =>
      useQuizGuard({ enabled: false, containerRef, onViolation }),
    );

    const guardDocEvents = docAddSpy.mock.calls
      .map(([eventName]) => eventName)
      .filter((name) => name === 'fullscreenchange' || name === 'visibilitychange');
    expect(guardDocEvents).toEqual([]);
    expect(docElAddSpy).not.toHaveBeenCalled();
    expect(winAddSpy).not.toHaveBeenCalled();
    expect(containerAddSpy).not.toHaveBeenCalled();

    let entered = true;
    await act(async () => {
      entered = await result.current.enterFullscreen();
    });
    expect(entered).toBe(false);
    expect(requestFullscreen).not.toHaveBeenCalled();

    act(() => {
      document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
      container.dispatchEvent(new MouseEvent('mouseleave'));
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(result.current.violationCount).toBe(0);
    expect(result.current.lastViolation).toBeNull();
    expect(result.current.violations).toEqual([]);
    expect(onViolation).not.toHaveBeenCalled();
  });

  it('enters fullscreen successfully and records fullscreen_exit on fullscreenchange exit', async () => {
    let currentFullscreenEl: Element | null = null;
    const requestFullscreen = vi.fn().mockImplementation(async () => {
      currentFullscreenEl = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    const exitFullscreen = vi.fn().mockImplementation(async () => {
      currentFullscreenEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    restorers.push(defineElementProp(document.documentElement, 'requestFullscreen', requestFullscreen));
    restorers.push(defineDocProp('fullscreenEnabled', true));
    restorers.push(defineDocProp('exitFullscreen', exitFullscreen));
    const originalFsEl = Object.getOwnPropertyDescriptor(document, 'fullscreenElement');
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => currentFullscreenEl,
    });
    restorers.push(() => {
      if (originalFsEl) {
        Object.defineProperty(document, 'fullscreenElement', originalFsEl);
      } else {
        delete (document as unknown as Record<string, unknown>).fullscreenElement;
      }
    });

    const onViolation = vi.fn();
    const { result } = renderHook(() => useQuizGuard({ enabled: true, onViolation }));

    expect(result.current.fullscreenSupported).toBe(true);
    expect(result.current.isFullscreen).toBe(false);
    expect(result.current.fullscreenBlocked).toBe(false);

    let entered = false;
    await act(async () => {
      entered = await result.current.enterFullscreen();
    });

    expect(entered).toBe(true);
    expect(requestFullscreen).toHaveBeenCalledOnce();
    expect(result.current.isFullscreen).toBe(true);
    expect(result.current.fullscreenBlocked).toBe(false);
    expect(result.current.violationCount).toBe(0);

    // User presses Escape -> fullscreen exits unexpectedly
    act(() => {
      currentFullscreenEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(result.current.isFullscreen).toBe(false);
    expect(result.current.violationCount).toBe(1);
    expect(result.current.lastViolation?.type).toBe('fullscreen_exit');
    expect(result.current.lastViolation?.count).toBe(1);
    expect(onViolation).toHaveBeenCalledOnce();
    expect(onViolation).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'fullscreen_exit', count: 1 }),
    );

    // Re-enter fullscreen and intentionally exit via exitFullscreen() -> no extra violation
    vi.advanceTimersByTime(1000);
    await act(async () => {
      await result.current.enterFullscreen();
    });
    expect(result.current.isFullscreen).toBe(true);

    await act(async () => {
      await result.current.exitFullscreen();
    });
    expect(exitFullscreen).toHaveBeenCalledOnce();
    expect(result.current.isFullscreen).toBe(false);
    expect(result.current.violationCount).toBe(1);
  });

  it('handles requestFullscreen rejection and unsupported environments gracefully without throwing', async () => {
    const requestFullscreen = vi.fn().mockRejectedValue(new Error('Permissions check failed'));
    restorers.push(defineElementProp(document.documentElement, 'requestFullscreen', requestFullscreen));
    restorers.push(defineDocProp('fullscreenEnabled', true));
    restorers.push(defineDocProp('fullscreenElement', null));

    const { result } = renderHook(() => useQuizGuard({ enabled: true }));

    let entered = true;
    await act(async () => {
      entered = await result.current.enterFullscreen();
    });

    expect(entered).toBe(false);
    expect(result.current.fullscreenBlocked).toBe(true);
    expect(result.current.isFullscreen).toBe(false);
    expect(result.current.violationCount).toBe(0);

    // Unsupported environment (fullscreenEnabled = false)
    restorers.push(defineDocProp('fullscreenEnabled', false));
    const { result: unsupportedResult } = renderHook(() => useQuizGuard({ enabled: true }));
    expect(unsupportedResult.current.fullscreenSupported).toBe(false);

    let enteredUnsupported = true;
    await act(async () => {
      enteredUnsupported = await unsupportedResult.current.enterFullscreen();
    });
    expect(enteredUnsupported).toBe(false);
    expect(unsupportedResult.current.fullscreenBlocked).toBe(true);
  });

  it('detects mouseleave, mouseout(null), visibilitychange(hidden), and window blur with debounce', () => {
    restorers.push(defineDocProp('visibilityState', 'visible'));
    restorers.push(defineDocProp('fullscreenElement', null));

    const container = document.createElement('div');
    const child = document.createElement('span');
    container.appendChild(child);
    document.body.appendChild(container);
    restorers.push(() => container.remove());

    const containerRef = { current: container };
    const events: QuizViolationEvent[] = [];
    const onViolation = vi.fn((ev: QuizViolationEvent) => events.push(ev));

    const { result } = renderHook(() =>
      useQuizGuard({ enabled: true, containerRef, onViolation, debounceMs: 800 }),
    );

    // 1. mouseout with non-null relatedTarget should NOT trigger pointer_leave
    act(() => {
      document.documentElement.dispatchEvent(
        new MouseEvent('mouseout', { relatedTarget: child }),
      );
    });
    expect(result.current.violationCount).toBe(0);

    // 2. Simultaneous mouseleave + mouseout(null) + container mouseleave -> debounced to 1 violation
    act(() => {
      document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
      document.documentElement.dispatchEvent(
        new MouseEvent('mouseout', { relatedTarget: null }),
      );
      container.dispatchEvent(new MouseEvent('mouseleave'));
    });
    expect(result.current.violationCount).toBe(1);
    expect(result.current.lastViolation?.type).toBe('pointer_leave');

    // Still within 800ms debounce window -> ignored
    act(() => {
      vi.advanceTimersByTime(400);
      container.dispatchEvent(new MouseEvent('mouseleave'));
    });
    expect(result.current.violationCount).toBe(1);

    // 3. Alt+Tab: visibilitychange (hidden) + window blur within debounceMs -> counted ONCE
    act(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(50);
      window.dispatchEvent(new Event('blur'));
    });
    expect(result.current.violationCount).toBe(2);
    expect(result.current.lastViolation?.type).toBe('tab_switch');

    // Returning to visible should NOT record a violation
    act(() => {
      vi.advanceTimersByTime(1000);
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current.violationCount).toBe(2);

    // 4. After debounceMs elapses, window blur records 'window_blur'
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(result.current.violationCount).toBe(3);
    expect(result.current.lastViolation?.type).toBe('window_blur');
    expect(events.map((e) => e.type)).toEqual(['pointer_leave', 'tab_switch', 'window_blur']);
    expect(events.map((e) => e.count)).toEqual([1, 2, 3]);
    expect(onViolation).toHaveBeenCalledTimes(3);

    // 5. resetViolations resets count, lastViolation, violations, and debounce state
    act(() => {
      result.current.resetViolations();
    });
    expect(result.current.violationCount).toBe(0);
    expect(result.current.lastViolation).toBeNull();
    expect(result.current.violations).toEqual([]);

    // Immediately triggering blur right after reset works because debounce timestamps were cleared
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(result.current.violationCount).toBe(1);
    expect(result.current.lastViolation?.type).toBe('window_blur');
  });

  it('removes all listeners and exits fullscreen cleanly when enabled turns false or on unmount', () => {
    const exitFullscreen = vi.fn().mockResolvedValue(undefined);
    restorers.push(defineDocProp('exitFullscreen', exitFullscreen));
    restorers.push(defineDocProp('fullscreenElement', document.documentElement));
    restorers.push(defineDocProp('visibilityState', 'visible'));

    const docRemoveSpy = vi.spyOn(document, 'removeEventListener');
    const docElRemoveSpy = vi.spyOn(document.documentElement, 'removeEventListener');
    const winRemoveSpy = vi.spyOn(window, 'removeEventListener');

    const container = document.createElement('div');
    const containerRemoveSpy = vi.spyOn(container, 'removeEventListener');
    const containerRef = { current: container };
    const onViolation = vi.fn();

    // Case A: turning enabled from true -> false
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useQuizGuard({ enabled, containerRef, onViolation }),
      { initialProps: { enabled: true } },
    );

    expect(result.current.isFullscreen).toBe(true);

    rerender({ enabled: false });

    expect(docRemoveSpy).toHaveBeenCalledWith('fullscreenchange', expect.any(Function));
    expect(docRemoveSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(docElRemoveSpy).toHaveBeenCalledWith('mouseleave', expect.any(Function));
    expect(docElRemoveSpy).toHaveBeenCalledWith('mouseout', expect.any(Function));
    expect(containerRemoveSpy).toHaveBeenCalledWith('mouseleave', expect.any(Function));
    expect(winRemoveSpy).toHaveBeenCalledWith('blur', expect.any(Function));
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(result.current.isFullscreen).toBe(false);

    // Events after disabling must NOT trigger any violations
    act(() => {
      vi.advanceTimersByTime(2000);
      document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
      container.dispatchEvent(new MouseEvent('mouseleave'));
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));
    });
    expect(result.current.violationCount).toBe(0);
    expect(onViolation).not.toHaveBeenCalled();

    // Case B: unmount while enabled and in fullscreen
    exitFullscreen.mockClear();
    docRemoveSpy.mockClear();
    docElRemoveSpy.mockClear();
    winRemoveSpy.mockClear();
    containerRemoveSpy.mockClear();

    const { unmount } = renderHook(() =>
      useQuizGuard({ enabled: true, containerRef, onViolation }),
    );

    unmount();

    expect(docRemoveSpy).toHaveBeenCalledWith('fullscreenchange', expect.any(Function));
    expect(docRemoveSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(docElRemoveSpy).toHaveBeenCalledWith('mouseleave', expect.any(Function));
    expect(docElRemoveSpy).toHaveBeenCalledWith('mouseout', expect.any(Function));
    expect(containerRemoveSpy).toHaveBeenCalledWith('mouseleave', expect.any(Function));
    expect(winRemoveSpy).toHaveBeenCalledWith('blur', expect.any(Function));
    expect(exitFullscreen).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(2000);
      window.dispatchEvent(new Event('blur'));
      document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
    });
    expect(onViolation).not.toHaveBeenCalled();
  });
});
