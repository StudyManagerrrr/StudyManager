import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export type QuizViolationType =
  | 'fullscreen_exit'
  | 'pointer_leave'
  | 'tab_switch'
  | 'window_blur';

export interface QuizViolationEvent {
  type: QuizViolationType;
  count: number;
  timestamp: number;
}

export interface UseQuizGuardOptions {
  enabled: boolean;
  containerRef?: RefObject<HTMLElement | null>;
  onViolation?: (event: QuizViolationEvent) => void;
  debounceMs?: number;
}

export interface UseQuizGuardResult {
  violationCount: number;
  lastViolation: QuizViolationEvent | null;
  violations: QuizViolationEvent[];
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  fullscreenBlocked: boolean;
  enterFullscreen: (options?: { force?: boolean }) => Promise<boolean>;
  exitFullscreen: () => Promise<void>;
  resetViolations: () => void;
}

export const DEFAULT_DEBOUNCE_MS = 800;

export function getViolationDebounceKey(type: QuizViolationType): string {
  if (type === 'tab_switch' || type === 'window_blur') {
    return 'focus_loss';
  }
  return type;
}

export function shouldDebounceViolation(
  type: QuizViolationType,
  now: number,
  lastTimestamps: Record<string, number>,
  debounceMs: number,
): boolean {
  if (debounceMs <= 0) {
    return false;
  }
  const key = getViolationDebounceKey(type);
  const last = lastTimestamps[key];
  return typeof last === 'number' && now - last < debounceMs;
}

export function isFullscreenSupported(
  doc: Document | null = typeof document !== 'undefined' ? document : null,
): boolean {
  if (!doc) {
    return false;
  }
  return (
    typeof doc.documentElement?.requestFullscreen === 'function' &&
    doc.fullscreenEnabled !== false
  );
}

export function getFullscreenElement(
  doc: Document | null = typeof document !== 'undefined' ? document : null,
): Element | null {
  if (!doc) {
    return null;
  }
  return doc.fullscreenElement ?? null;
}

export async function safeExitFullscreen(
  doc: Document | null = typeof document !== 'undefined' ? document : null,
): Promise<void> {
  if (!doc || !doc.fullscreenElement || typeof doc.exitFullscreen !== 'function') {
    return;
  }
  try {
    await doc.exitFullscreen();
  } catch {
    // Ignore errors when exiting fullscreen (e.g., document not active or already exited).
  }
}

export function useQuizGuard(options: UseQuizGuardOptions): UseQuizGuardResult {
  const {
    enabled,
    containerRef,
    onViolation,
    debounceMs = DEFAULT_DEBOUNCE_MS,
  } = options;

  const fullscreenSupported = isFullscreenSupported();

  const [violations, setViolations] = useState<QuizViolationEvent[]>([]);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    Boolean(getFullscreenElement()),
  );
  const [fullscreenBlocked, setFullscreenBlocked] = useState<boolean>(false);

  const enabledRef = useRef<boolean>(enabled);
  enabledRef.current = enabled;

  const onViolationRef = useRef<UseQuizGuardOptions['onViolation']>(onViolation);
  onViolationRef.current = onViolation;

  const debounceMsRef = useRef<number>(debounceMs);
  debounceMsRef.current = debounceMs;

  const isMountedRef = useRef<boolean>(true);
  const violationCountRef = useRef<number>(0);
  const lastTimestampsRef = useRef<Record<string, number>>({});
  const wasFullscreenRef = useRef<boolean>(Boolean(getFullscreenElement()));
  const intentionalExitRef = useRef<boolean>(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const recordViolation = useCallback((type: QuizViolationType) => {
    if (!enabledRef.current) {
      return;
    }
    const now = Date.now();
    if (shouldDebounceViolation(type, now, lastTimestampsRef.current, debounceMsRef.current)) {
      return;
    }
    const key = getViolationDebounceKey(type);
    lastTimestampsRef.current[key] = now;

    const nextCount = violationCountRef.current + 1;
    violationCountRef.current = nextCount;

    const event: QuizViolationEvent = {
      type,
      count: nextCount,
      timestamp: now,
    };

    if (isMountedRef.current) {
      setViolations((prev) => [...prev, event]);
    }
    onViolationRef.current?.(event);
  }, []);

  const enterFullscreen = useCallback(async (options?: { force?: boolean }): Promise<boolean> => {
    if (!enabledRef.current && !options?.force) {
      return false;
    }
    if (typeof document === 'undefined') {
      if (isMountedRef.current) {
        setFullscreenBlocked(true);
      }
      return false;
    }

    const containerEl = containerRef?.current ?? null;
    const target =
      containerEl && typeof containerEl.requestFullscreen === 'function'
        ? containerEl
        : document.documentElement;

    if (
      document.fullscreenEnabled === false ||
      !target ||
      typeof target.requestFullscreen !== 'function'
    ) {
      if (isMountedRef.current) {
        setFullscreenBlocked(true);
      }
      return false;
    }

    try {
      intentionalExitRef.current = false;
      await target.requestFullscreen();
      wasFullscreenRef.current = true;
      if (isMountedRef.current) {
        setFullscreenBlocked(false);
        setIsFullscreen(true);
      }
      return true;
    } catch {
      const currentlyFullscreen = Boolean(getFullscreenElement(document));
      wasFullscreenRef.current = currentlyFullscreen;
      if (isMountedRef.current) {
        setFullscreenBlocked(true);
        setIsFullscreen(currentlyFullscreen);
      }
      return false;
    }
  }, [containerRef]);

  const exitFullscreen = useCallback(async (): Promise<void> => {
    if (typeof document === 'undefined') {
      return;
    }
    intentionalExitRef.current = true;
    try {
      await safeExitFullscreen(document);
      wasFullscreenRef.current = false;
      if (isMountedRef.current) {
        setIsFullscreen(false);
      }
    } finally {
      intentionalExitRef.current = false;
    }
  }, []);

  const resetViolations = useCallback(() => {
    violationCountRef.current = 0;
    lastTimestampsRef.current = {};
    if (isMountedRef.current) {
      setViolations([]);
    }
  }, []);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }

    const docEl = document.documentElement;
    const containerEl = containerRef?.current ?? null;

    intentionalExitRef.current = false;
    const initialFullscreen = Boolean(getFullscreenElement(document));
    wasFullscreenRef.current = initialFullscreen;
    setIsFullscreen(initialFullscreen);

    const handleFullscreenChange = () => {
      const nowFullscreen = Boolean(getFullscreenElement(document));
      const wasFullscreen = wasFullscreenRef.current;
      wasFullscreenRef.current = nowFullscreen;
      if (isMountedRef.current) {
        setIsFullscreen(nowFullscreen);
      }
      if (wasFullscreen && !nowFullscreen && !intentionalExitRef.current) {
        recordViolation('fullscreen_exit');
      }
    };

    const handleDocMouseLeave = () => {
      recordViolation('pointer_leave');
    };

    const handleDocMouseOut = (event: MouseEvent) => {
      if (event.relatedTarget === null) {
        recordViolation('pointer_leave');
      }
    };

    const handleContainerMouseLeave = () => {
      recordViolation('pointer_leave');
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        recordViolation('tab_switch');
      }
    };

    const handleWindowBlur = () => {
      recordViolation('window_blur');
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    docEl?.addEventListener('mouseleave', handleDocMouseLeave);
    docEl?.addEventListener('mouseout', handleDocMouseOut);
    if (containerEl && containerEl !== docEl) {
      containerEl.addEventListener('mouseleave', handleContainerMouseLeave);
    }
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      docEl?.removeEventListener('mouseleave', handleDocMouseLeave);
      docEl?.removeEventListener('mouseout', handleDocMouseOut);
      if (containerEl && containerEl !== docEl) {
        containerEl.removeEventListener('mouseleave', handleContainerMouseLeave);
      }
      window.removeEventListener('blur', handleWindowBlur);

      if (getFullscreenElement(document)) {
        intentionalExitRef.current = true;
        wasFullscreenRef.current = false;
        void safeExitFullscreen(document).finally(() => {
          intentionalExitRef.current = false;
        });
        if (isMountedRef.current) {
          setIsFullscreen(false);
        }
      }
    };
  }, [enabled, containerRef, recordViolation]);

  const violationCount = violations.length;
  const lastViolation = violationCount > 0 ? violations[violationCount - 1] : null;

  return {
    violationCount,
    lastViolation,
    violations,
    isFullscreen,
    fullscreenSupported,
    fullscreenBlocked,
    enterFullscreen,
    exitFullscreen,
    resetViolations,
  };
}
