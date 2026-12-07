import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, CalendarDays, BookOpen, ClipboardCheck, Brain,
  ChartNoAxesCombined, Monitor, Settings, Bell, Search, Plus, Clock3,
  ChevronRight, ChevronLeft, Menu, LogOut, CheckCircle2, Flame, Play, Pause, Square,
  ShieldCheck, FileText, RefreshCw, X, UserRound, Pencil, Trash2, Sun, Moon, Eye, EyeOff, Upload,
  Download, Sparkles, Maximize2, Minimize2, AlertTriangle,
} from 'lucide-react';
import { useI18n, LanguageSwitcher } from './i18n';
import {
  api, apiDownload, ApiError, localizedApiMessage, setApiLanguage, setAccessTokenUpdated,
  setAuthFailureHandler, refreshAccessToken,
} from './services/api';
import { useNotifications, useConfirm } from './notifications';
import {
  answerGuardianPeerOffer, attachMediaStream, cameraErrorKey, closePeerConnection,
  flushPendingIceCandidates, negotiateStudentPeerOffer, publishStudentCloudflareCalls,
  queueOrAddIceCandidate, sendSignal, setReceiverTracksEnabled, setStreamVideoEnabled,
  stopStream, subscribeGuardianCloudflareCalls, websocketUrl, type CameraState,
} from './liveCamera';
import {
  createPresenceTracker, registerUnloadSessionGuard, sampleVideoPresence,
  sendSessionKeepaliveAction, startCameraPresenceLoop, type PauseSource, type PresenceTracker,
} from './cameraPresence';
import { useQuizGuard, type QuizViolationEvent } from './quizGuard';
import AIChat from './AIChat';
import StudyManagerLogo from './BrandLogo';

type User = { id: string; username: string; full_name: string; role: string };

const elapsedLabel = (seconds: number) => `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

function usernameSuggestion(name: string) {
  return name.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 32);
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function statusText(value: string | undefined, t: (key: string) => string) {
  if (!value) return '';
  const key = `status.${value.toLowerCase()}`;
  const translated = t(key);
  return translated === key ? value : translated;
}

function toLocalDateTimeInput(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function ApiErrorDetails({ error, t }: { error: unknown; t: (key: string, values?: Record<string, string | number>) => string }) {
  if (!(error instanceof ApiError)) return null;
  return <details className="error-details">
    <summary>{t('errors.debugDetails')}</summary>
    <code>{error.status ? `HTTP ${error.status} · ` : ''}{error.code}</code>
    {error.requestId && <small>{t('errors.requestId', { id: error.requestId })}</small>}
  </details>;
}

const SHOW_SESSION_SCHEDULE_PICKER = false;

const allNav = [
  ['common.nav.dashboard', LayoutDashboard, 'dashboard', ['GUARDIAN', 'STUDENT']],
  ['sessions.title', Clock3, 'sessions', ['GUARDIAN', 'STUDENT']],
  ['common.nav.subjects', BookOpen, 'subjects', ['GUARDIAN', 'STUDENT']],
  ['common.nav.materials', FileText, 'materials', ['GUARDIAN', 'STUDENT']],
  ['common.nav.ai', Brain, 'ai', ['GUARDIAN', 'STUDENT']],
  ['common.nav.quizzes', ClipboardCheck, 'quizzes', ['GUARDIAN', 'STUDENT']],
  ['common.nav.monitoring', Monitor, 'monitoring', ['GUARDIAN', 'STUDENT']],
  ['common.nav.analytics', ChartNoAxesCombined, 'analytics', ['GUARDIAN', 'STUDENT']],
  ['notifications.title', Bell, 'notifications', ['GUARDIAN', 'STUDENT']],
  ['common.nav.settings', Settings, 'settings', ['GUARDIAN', 'STUDENT', 'ADMIN']],
] as const;

export default function App() {
  const { language, t, formatDate, formatTime, formatDateTime, formatNumber } = useI18n();
  const { notify, clearAll } = useNotifications();
  const confirm = useConfirm();
  const previousLanguage = useRef(language);
  const [token, setToken] = useState('');
  const restoreStarted = useRef(false);
  const [restoring, setRestoring] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [page, setPage] = useState('dashboard');
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('guardian_sidebar') === 'collapsed');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => localStorage.getItem('guardian_theme') === 'dark' ? 'dark' : 'light');
  const [accountMenu, setAccountMenu] = useState(false);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<unknown>(null);
  const [dashboardError, setDashboardError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [login, setLogin] = useState({ username: '', password: '' });
  const [register, setRegister] = useState({ username: '', email: '', full_name: '', password: '' });
  const [studentForm, setStudentForm] = useState({ username: '', email: '', full_name: '', password: '' });
  const [showStudentPassword, setShowStudentPassword] = useState(false);
  const [studentCreateError, setStudentCreateError] = useState<unknown>(null);
  const [studentListError, setStudentListError] = useState<unknown>(null);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [registerMode, setRegisterMode] = useState(false);
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [registerNotice, setRegisterNotice] = useState('');
  const [modal, setModal] = useState('');
  const [form, setForm] = useState<any>({});
  const [modalError, setModalError] = useState<unknown>(null);
  const [modalValidation, setModalValidation] = useState('');
  const [scheduleRefreshKey, setScheduleRefreshKey] = useState(0);
  const [floatingChatOpen, setFloatingChatOpen] = useState(false);
  const [quizAttemptActive, setQuizAttemptActive] = useState(false);
  const [isDocFullscreen, setIsDocFullscreen] = useState(() => Boolean(typeof document !== 'undefined' && document.fullscreenElement));
  const [scheduleStudentId, setScheduleStudentId] = useState('');
  const [analyticsRefreshKey, setAnalyticsRefreshKey] = useState(0);
  const [analyticsStudentId, setAnalyticsStudentId] = useState('');
  const [students, setStudents] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [activeSession, setActiveSession] = useState<any>(null);
  const [sessionHistory, setSessionHistory] = useState<any[]>([]);
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [bulkDeletingSessions, setBulkDeletingSessions] = useState(false);
  const [sessionClock, setSessionClock] = useState(0);
  const [sessionScheduleId, setSessionScheduleId] = useState('');
  const [cameraConsentOpen, setCameraConsentOpen] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraState, setCameraState] = useState<CameraState>('DISABLED');
  const [cameraError, setCameraError] = useState('');
  const [cameraViewerPresent, setCameraViewerPresent] = useState(false);
  const [cameraChoice, setCameraChoice] = useState(false);
  const [guardianStudentId, setGuardianStudentId] = useState('');
  const [guardianSessions, setGuardianSessions] = useState<any[]>([]);
  const [selectedAssignment, setSelectedAssignment] = useState<any>(null);
  const [submissionHistory, setSubmissionHistory] = useState<any[]>([]);
  const [submissionContent, setSubmissionContent] = useState('');
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [submissionLoading, setSubmissionLoading] = useState(false);
  const [submissionBusy, setSubmissionBusy] = useState(false);
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const [submissionValidation, setSubmissionValidation] = useState('');
  const cameraStream = useRef<MediaStream | null>(null);
  const cameraSocket = useRef<WebSocket | null>(null);
  const cameraPeer = useRef<RTCPeerConnection | null>(null);
  const cameraVideo = useRef<HTMLVideoElement | null>(null);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const cameraIceServers = useRef<RTCIceServer[]>([]);
  const cameraActiveRef = useRef(false);
  const cameraStateRef = useRef<CameraState>('DISABLED');
  const cameraViewerPresentRef = useRef(false);
  const cameraUseCloudflareRef = useRef(false);
  const setStudentVideoEl = useCallback((el: HTMLVideoElement | null) => {
    cameraVideo.current = el;
    if (el && cameraStream.current) {
      attachMediaStream(el, cameraStream.current, { muted: true });
    }
  }, []);
  const [presenceStatus, setPresenceStatus] = useState<'idle' | 'monitoring' | 'absent'>('idle');
  const [pauseSource, setPauseSource] = useState<PauseSource>('none');
  const pauseSourceRef = useRef<PauseSource>('none');
  const presenceTrackerRef = useRef<PresenceTracker | null>(null);
  const presenceLoopStopRef = useRef<(() => void) | null>(null);
  const presenceActionBusyRef = useRef(false);
  const activeSessionRef = useRef<any>(null);
  const tokenRef = useRef(token);

  activeSessionRef.current = activeSession;
  tokenRef.current = token;

  function updatePauseSource(next: PauseSource) {
    pauseSourceRef.current = next;
    setPauseSource(next);
  }

  function stopPresenceMonitoring(resetTracker = true) {
    presenceLoopStopRef.current?.();
    presenceLoopStopRef.current = null;
    if (resetTracker) {
      presenceTrackerRef.current?.reset();
      updatePauseSource('none');
    }
    setPresenceStatus('idle');
  }

  function updateCameraState(next: CameraState) {
    cameraStateRef.current = next;
    setCameraState(next);
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('guardian_theme', theme); } catch { /* theme preference is optional */ }
  }, [theme]);

  useEffect(() => {
    if (previousLanguage.current !== language) {
      previousLanguage.current = language;
      notify('success', t('toast.languageUpdated'));
    }
  }, [language, notify, t]);

  function changeTheme(next: 'light' | 'dark') {
    if (next === theme) return;
    setTheme(next);
    notify('success', t('toast.themeUpdated'));
  }

  const themeToggle = <button className="icon-btn theme-toggle" type="button" aria-label={t(theme === 'dark' ? 'common.switchToLight' : 'common.switchToDark')} title={t(theme === 'dark' ? 'common.switchToLight' : 'common.switchToDark')} onClick={() => changeTheme(theme === 'dark' ? 'light' : 'dark')}>
    {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
  </button>;

  useEffect(() => {
    localStorage.removeItem('guardian_token');
  }, []);

  useEffect(() => {
    setApiLanguage(language);
    setAccessTokenUpdated(setToken);
    setAuthFailureHandler(() => {
      setToken('');
      setUser(null);
      setRestoring(false);
      notify('warning', t('errors.AUTH_TOKEN_EXPIRED'));
    });
  }, [language, t, notify]);

  useEffect(() => {
    if (token) {
      api('/auth/me', token).then(setUser).catch((e: any) => {
        if (e.status === 401) {
          setToken('');
          setUser(null);
        } else setError(e);
      }).finally(() => setRestoring(false));
    } else if (!restoreStarted.current) {
      restoreStarted.current = true;
      refreshAccessToken()
        .then((session) => setToken(session.access_token))
        .catch(() => setRestoring(false));
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(() => {
      refreshAccessToken().then((session) => setToken(session.access_token)).catch((e: any) => {
        if (e.status === 401) {
          setToken('');
          setUser(null);
          setRestoring(false);
          notify('warning', t('errors.AUTH_TOKEN_EXPIRED'));
        }
      });
    }, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [token, notify, t]);

  useEffect(() => {
    if (!token || !user) return;
    setLoading(true);
    setError(null);
    setDashboardError(null);
    if (page === 'ai' || page === 'schedules' || page === 'analytics' || page === 'settings') {
      setData(null);
      setLoading(false);
      return;
    }
    const path = page === 'dashboard'
      ? `/dashboard/${user.role.toLowerCase()}`
      : page === 'sessions'
        ? '/study-sessions/history'
        : page === 'monitoring'
          ? '/monitoring/status'
          : `/${page}`;
    api(path, token).then(setData).catch((e) => {
      setData(null);
      if (page === 'dashboard') setDashboardError(e);
      else setError(e);
    }).finally(() => setLoading(false));
  }, [page, token, user]);

  useEffect(() => {
    if (!token || !user || user.role !== 'GUARDIAN' || !['assignments', 'subjects', 'sessions', 'schedules', 'quizzes', 'analytics', 'materials'].includes(page)) return;
    Promise.all([api('/relationships', token), api('/subjects', token)])
      .then(([linkedStudents, linkedSubjects]) => { setStudents(linkedStudents); setSubjects(linkedSubjects); })
      .catch((e) => setError(e));
  }, [page, token, user]);

  useEffect(() => {
    if (!token || user?.role !== 'GUARDIAN' || page !== 'settings') return;
    setStudentsLoading(true);
    setStudentListError(null);
    api('/relationships', token).then(setStudents).catch(setStudentListError).finally(() => setStudentsLoading(false));
  }, [page, token, user]);

  async function loadGuardianMonitoringSessions(authToken = token) {
    const linked: any[] = await api('/relationships', authToken);
    setStudents(linked);
    const sessions = await Promise.all(linked.map(async (student) => {
      const [history, active] = await Promise.all([
        api(`/study-sessions/history?student_id=${encodeURIComponent(student.id)}`, authToken).catch(() => []),
        api(`/study-sessions/active/${encodeURIComponent(student.id)}`, authToken).catch(() => null),
      ]);
      const merged = [...(active ? [active] : []), ...(Array.isArray(history) ? history : [])];
      const seen = new Set<string>();
      return merged.filter((item) => item?.id && !seen.has(item.id) && seen.add(item.id));
    }));
    setGuardianSessions(sessions.flat());
  }

  useEffect(() => {
    if (!token || !user || !['STUDENT', 'GUARDIAN'].includes(user.role)) return;
    if (!['dashboard', 'sessions'].includes(page)) return;
    api('/study-sessions/active', token).then(setActiveSession).catch((e) => setError(e));
    api('/study-sessions/history', token).then(setSessionHistory).catch((e) => setError(e));
  }, [token, user, page]);

  useEffect(() => {
    if (!token || user?.role !== 'GUARDIAN' || page !== 'monitoring') return;
    loadGuardianMonitoringSessions(token).catch((e) => setError(e));
  }, [page, token, user]);

  useEffect(() => {
    if (!activeSession) { setSessionClock(0); return; }
    const sync = () => setSessionClock(activeSession.study_duration_seconds || 0);
    sync();
    if (activeSession.status !== 'ACTIVE') return;
    const timer = window.setInterval(() => setSessionClock((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [activeSession]);

  useEffect(() => {
    if (user?.role === 'STUDENT' && cameraEnabled && cameraVideo.current && cameraStream.current) {
      attachMediaStream(cameraVideo.current, cameraStream.current, { muted: true });
    }
  }, [user, cameraEnabled, page, activeSession]);

  useEffect(() => {
    if (user?.role !== 'STUDENT' || !cameraEnabled || !cameraViewerPresent || cameraState === 'PAUSED' || cameraState === 'ENDED') {
      return;
    }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const timer = window.setInterval(() => {
      const socket = cameraSocket.current;
      const video = cameraVideo.current;
      if (!cameraActiveRef.current || !socket || socket.readyState !== WebSocket.OPEN || !video) return;
      if (cameraStateRef.current === 'PAUSED' || cameraStateRef.current === 'ENDED') return;
      const peer = cameraPeer.current;
      const webrtcLive = Boolean(
        peer
        && (peer.connectionState === 'connected' || peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed'),
      );
      if (webrtcLive) return;
      if (socket.bufferedAmount > 120000) return;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;
      const targetWidth = Math.min(480, vw);
      const targetHeight = Math.max(1, Math.round((vh * targetWidth) / vw));
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }
      ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
      const frame = canvas.toDataURL('image/jpeg', 0.55);
      if (frame.length <= 145000) {
        sendSignal(socket, { type: 'video_frame', payload: { frame } });
        if (cameraStateRef.current !== 'LIVE') {
          updateCameraState('LIVE');
        }
      }
    }, 350);
    return () => window.clearInterval(timer);
  }, [user?.role, cameraEnabled, cameraViewerPresent, cameraState]);

  useEffect(() => {
    const isStudentWithSession = user?.role === 'STUDENT'
      && Boolean(activeSession?.id)
      && (activeSession.status === 'ACTIVE' || activeSession.status === 'PAUSED');

    if (!isStudentWithSession || !cameraEnabled || cameraState === 'PAUSED' || cameraState === 'ENDED' || cameraState === 'DISABLED') {
      presenceLoopStopRef.current?.();
      presenceLoopStopRef.current = null;
      if (!isStudentWithSession) {
        presenceTrackerRef.current?.reset();
        updatePauseSource('none');
        setPresenceStatus('idle');
      } else if (!cameraEnabled || cameraState === 'ENDED' || cameraState === 'DISABLED') {
        setPresenceStatus('idle');
      }
      return;
    }

    if (!presenceTrackerRef.current) {
      presenceTrackerRef.current = createPresenceTracker({
        onAbsent: () => {
          const session = activeSessionRef.current;
          const authToken = tokenRef.current;
          if (!session?.id || !authToken || session.status !== 'ACTIVE' || presenceActionBusyRef.current) return;
          updatePauseSource('auto_absence');
          setPresenceStatus('absent');
          presenceActionBusyRef.current = true;
          void api(`/study-sessions/${session.id}/pause`, authToken, { method: 'POST' })
            .then(async () => {
              await syncSessions();
              notify('warning', t('camera.autoPausedAbsence'));
            })
            .catch(() => undefined)
            .finally(() => {
              presenceActionBusyRef.current = false;
            });
        },
        onReturn: () => {
          const session = activeSessionRef.current;
          const authToken = tokenRef.current;
          const tracker = presenceTrackerRef.current;
          setPresenceStatus('monitoring');
          if (
            !session?.id
            || !authToken
            || session.status !== 'PAUSED'
            || pauseSourceRef.current !== 'auto_absence'
            || tracker?.getPauseSource() === 'manual'
            || presenceActionBusyRef.current
          ) {
            return;
          }
          presenceActionBusyRef.current = true;
          void api(`/study-sessions/${session.id}/resume`, authToken, { method: 'POST' })
            .then(async () => {
              updatePauseSource('none');
              await syncSessions();
              notify('info', t('camera.autoResumedReturn'));
            })
            .catch(() => undefined)
            .finally(() => {
              presenceActionBusyRef.current = false;
            });
        },
      });
    }

    const tracker = presenceTrackerRef.current;
    if (activeSession.status === 'PAUSED' && tracker.getPauseSource() === 'none') {
      tracker.setManualPause();
      updatePauseSource('manual');
    } else if (activeSession.status === 'ACTIVE' && tracker.getPauseSource() !== 'none') {
      tracker.clearPause();
      updatePauseSource('none');
    }

    setPresenceStatus(tracker.getPauseSource() === 'auto_absence' ? 'absent' : 'monitoring');

    const stopLoop = startCameraPresenceLoop({
      video: () => cameraVideo.current,
      tracker,
      sampler: (video, prevFrame) => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          return { present: false };
        }
        return sampleVideoPresence(video, prevFrame);
      },
      onSample: (sample) => {
        if (!sample) return;
        if (!sample.present && tracker.getPauseSource() === 'auto_absence') {
          setPresenceStatus('absent');
        } else if (sample.present && tracker.getPauseSource() !== 'auto_absence') {
          setPresenceStatus('monitoring');
        }
      },
    });
    presenceLoopStopRef.current = stopLoop;
    return () => {
      stopLoop();
      if (presenceLoopStopRef.current === stopLoop) presenceLoopStopRef.current = null;
    };
  }, [user?.role, activeSession?.id, activeSession?.status, cameraEnabled, cameraState, notify, t]);

  useEffect(() => {
    if (
      user?.role !== 'STUDENT'
      || !activeSession?.id
      || (activeSession.status !== 'ACTIVE' && activeSession.status !== 'PAUSED')
    ) {
      return;
    }
    const apiBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';
    return registerUnloadSessionGuard({
      onPageUnload: () => {
        const session = activeSessionRef.current;
        if (session?.id && (session.status === 'ACTIVE' || session.status === 'PAUSED')) {
          sendSessionKeepaliveAction({
            apiBase,
            sessionId: session.id,
            action: 'finish',
            token: tokenRef.current,
          });
        }
        stopPresenceMonitoring(true);
        cleanupCamera(false);
      },
      onVisibilityHidden: () => {
        if (
          cameraActiveRef.current
          && activeSessionRef.current?.status === 'ACTIVE'
          && presenceTrackerRef.current
        ) {
          presenceTrackerRef.current.feedSample(false);
        }
      },
    });
  }, [user?.role, activeSession?.id, activeSession?.status]);

  useEffect(() => () => {
    presenceLoopStopRef.current?.();
    presenceLoopStopRef.current = null;
    presenceTrackerRef.current?.reset();
    cameraActiveRef.current = false;
    closePeerConnection(cameraPeer.current);
    if (cameraSocket.current) {
      cameraSocket.current.onclose = null;
      cameraSocket.current.onerror = null;
      cameraSocket.current.onmessage = null;
      cameraSocket.current.close();
    }
    stopStream(cameraStream.current);
  }, []);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setRegisterNotice('');
    setSubmitting(true);
    try {
      const session = await api('/auth/login', '', {
        method: 'POST',
        body: JSON.stringify(login),
      });
      setToken(session.access_token);
      setUser(session.user);
      notify('success', t('auth.loginSuccess'));
    } catch (e) {
      setError(e);
    } finally {
      setSubmitting(false);
    }
  }

  async function signUp(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setRegisterNotice('');
    setSubmitting(true);
    try {
      await api('/auth/register', '', {
        method: 'POST',
        body: JSON.stringify(register),
      });
      setRegisterMode(false);
      setLogin({ username: register.username.trim().toLowerCase(), password: '' });
      setRegister({ username: '', email: '', full_name: '', password: '' });
      setUsernameEdited(false);
      setRegisterNotice('auth.registerSuccess');
      notify('success', t('auth.registerSuccess'));
    } catch (e) {
      setError(e);
    } finally {
      setSubmitting(false);
    }
  }

  async function closeModal() {
    if (Object.values(form).some((value) => value !== '' && value !== null && value !== undefined)) {
      if (!await confirm(t('common.discardConfirm'), t('common.discardTitle'))) return;
    }
    setModal('');
    setForm({});
    setModalError(null);
    setModalValidation('');
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setModalError(null);
    setModalValidation('');
    const endpoint = modal === 'subject' ? 'subjects' : modal === 'schedule' ? 'schedules' : 'assignments';
    const payload = { ...form };
    const editing = Boolean(form.id);
    delete payload.id;
    if (endpoint === 'schedules') {
      if (payload.start_at && payload.end_at && new Date(payload.end_at) <= new Date(payload.start_at)) {
        setModalValidation('errors.SCHEDULE_INVALID_TIME');
        return;
      }
      for (const field of ['start_at', 'end_at']) {
        if (payload[field]) payload[field] = new Date(payload[field]).toISOString();
      }
    }
    setSubmitting(true);
    try {
      await api(editing ? `/${endpoint}/${form.id}` : `/${endpoint}`, token, { method: editing ? 'PATCH' : 'POST', body: JSON.stringify({ data: payload }) });
      setModal('');
      setForm({});
      setPage(endpoint === 'schedules' ? 'sessions' : endpoint);
      if (endpoint === 'schedules') {
        setScheduleRefreshKey((current) => current + 1);
      } else {
        setData(await api(`/${endpoint}`, token));
      }
      const toastKey = endpoint === 'schedules'
        ? (editing ? 'toast.scheduleUpdated' : 'toast.scheduleCreated')
        : endpoint === 'subjects'
          ? (editing ? 'toast.subjectUpdated' : 'toast.subjectCreated')
          : (editing ? 'toast.assignmentUpdated' : 'toast.assignmentCreated');
      notify('success', t(toastKey));
    } catch (e) {
      setModalError(e);
    } finally {
      setSubmitting(false);
    }
  }

  async function createStudent(event: React.FormEvent) {
    event.preventDefault();
    setStudentCreateError(null);
    setSubmitting(true);
    try {
      const result = await api('/auth/students', token, {
        method: 'POST',
        body: JSON.stringify({ ...studentForm, username: studentForm.username.trim().toLowerCase(), email: studentForm.email.trim().toLowerCase(), full_name: studentForm.full_name.trim() }),
      });
      setStudents((current) => [...current, result.student]);
      notify('success', t('settings.studentCreated', { name: result.student.full_name }));
      setStudentForm({ username: '', email: '', full_name: '', password: '' });
    } catch (e) {
      setStudentCreateError(e);
    } finally {
      setSubmitting(false);
    }
  }

  async function updateTask(task: any, status: string) {
    setSubmitting(true);
    try {
      await api(`/assignments/${task.id}/status`, token, { method: 'PATCH', body: JSON.stringify({ status }) });
      setData(await api('/assignments', token));
      notify('success', t('toast.taskProgressUpdated'));
    } catch (e) { setError(e); }
    finally { setSubmitting(false); }
  }

  async function refreshAssignments() {
    try { setData(await api('/assignments', token)); } catch (e) { setError(e); }
  }

  async function loadSubmissionHistory(taskId: string) {
    const rows = await api(`/assignments/${encodeURIComponent(taskId)}/submissions`, token);
    const history = Array.isArray(rows) ? rows : [];
    setSubmissionHistory(history);
    return history;
  }

  async function openAssignment(task: any) {
    setSelectedAssignment(task);
    setSubmissionHistory([]);
    setSubmissionContent('');
    setReviewFeedback('');
    setSubmissionError(null);
    setSubmissionValidation('');
    setSubmissionLoading(true);
    try {
      const history = await loadSubmissionHistory(task.id);
      const latest = history[0];
      if (user?.role === 'STUDENT') {
        setSubmissionContent(latest && ['DRAFT', 'NEEDS_REVISION'].includes(latest.status) ? latest.content || '' : '');
      }
    } catch (e) {
      setSubmissionError(e);
    } finally {
      setSubmissionLoading(false);
    }
  }

  function closeAssignment() {
    setSelectedAssignment(null);
    setSubmissionHistory([]);
    setSubmissionError(null);
    setSubmissionValidation('');
    setReviewFeedback('');
  }

  async function saveSubmissionDraft() {
    if (!selectedAssignment) return;
    setSubmissionBusy(true); setSubmissionError(null); setSubmissionValidation('');
    try {
      await api(`/assignments/${encodeURIComponent(selectedAssignment.id)}/submissions/draft`, token, { method: 'POST', body: JSON.stringify({ content: submissionContent }) });
      await loadSubmissionHistory(selectedAssignment.id);
      await refreshAssignments();
      notify('success', t('toast.submissionDraftSaved'));
    } catch (e) { setSubmissionError(e); }
    finally { setSubmissionBusy(false); }
  }

  async function submitSubmission() {
    if (!selectedAssignment) return;
    if (!submissionContent.trim()) { setSubmissionValidation('submission.contentRequired'); return; }
    if (!await confirm(t('submission.confirm'), t('submission.submit'))) return;
    setSubmissionBusy(true); setSubmissionError(null); setSubmissionValidation('');
    try {
      const base = `/assignments/${encodeURIComponent(selectedAssignment.id)}/submissions`;
      await api(`${base}/draft`, token, { method: 'POST', body: JSON.stringify({ content: submissionContent }) });
      await api(`${base}/submit`, token, { method: 'POST' });
      await loadSubmissionHistory(selectedAssignment.id);
      await refreshAssignments();
      notify('success', t('toast.submissionSubmitted'));
    } catch (e) { setSubmissionError(e); }
    finally { setSubmissionBusy(false); }
  }

  async function reviewSubmission(item: any, status: 'NEEDS_REVISION' | 'COMPLETED') {
    if (!selectedAssignment) return;
    if (status === 'NEEDS_REVISION' && !reviewFeedback.trim()) { setSubmissionValidation('submission.feedbackRequired'); return; }
    setSubmissionBusy(true); setSubmissionError(null); setSubmissionValidation('');
    try {
      await api(`/assignments/${encodeURIComponent(selectedAssignment.id)}/submissions/${encodeURIComponent(item.id)}/review`, token, { method: 'POST', body: JSON.stringify({ status, feedback: reviewFeedback.trim() }) });
      await loadSubmissionHistory(selectedAssignment.id);
      await refreshAssignments();
      setReviewFeedback('');
      notify('success', t('toast.submissionReviewed'));
    } catch (e) { setSubmissionError(e); }
    finally { setSubmissionBusy(false); }
  }

  async function removeTask(task: any) {
    if (!await confirm(t('tasks.deleteConfirm'), t('tasks.deleteTitle'))) return;
    try {
      await api(`/assignments/${task.id}`, token, { method: 'DELETE' });
      setData(await api('/assignments', token));
      notify('success', t('tasks.deletedSuccess'));
    } catch (e) { setError(e); }
  }

  async function markNotificationRead(notification: any) {
    if (notification.is_read) return;
    try {
      await api(`/notifications/${notification.id}/read`, token, { method: 'PATCH' });
      setData((current: any[]) => current?.map((item) => item.id === notification.id ? { ...item, is_read: true } : item));
      notify('success', t('toast.notificationMarkedRead'));
    } catch (e) { setError(e); }
  }

  async function markAllNotificationsRead() {
    try {
      await api('/notifications/read-all', token, { method: 'POST', body: JSON.stringify({}) });
      setData((current: any[]) => current?.map((item) => ({ ...item, is_read: true })));
      notify('success', t('notifications.markedAllRead'));
    } catch (e) { setError(e); }
  }

  async function syncSessions() {
    const [active, history] = await Promise.all([api('/study-sessions/active', token), api('/study-sessions/history', token)]);
    setActiveSession(active);
    setSessionHistory(history);
    setSelectedSessionIds((prev) => prev.filter((id) => Array.isArray(history) && history.some((item: any) => item.id === id)));
  }

  async function deleteSessionItem(sessionId: string) {
    if (!await confirm('Bạn có chắc chắn muốn xóa phiên học này không?', 'Xóa phiên học')) return;
    setBulkDeletingSessions(true);
    try {
      await api(`/study-sessions/${encodeURIComponent(sessionId)}`, token, { method: 'DELETE' });
      setSelectedSessionIds((prev) => prev.filter((id) => id !== sessionId));
      await syncSessions();
      notify('success', 'Đã xóa phiên học.');
    } catch (e) {
      setError(e);
    } finally {
      setBulkDeletingSessions(false);
    }
  }

  async function bulkDeleteSelectedSessions() {
    if (!selectedSessionIds.length) return;
    if (!await confirm(`Bạn có chắc chắn muốn xóa nhanh ${selectedSessionIds.length} phiên học đã chọn không?`, 'Xóa nhiều phiên học')) return;
    setBulkDeletingSessions(true);
    try {
      const results = await Promise.allSettled(
        selectedSessionIds.map((id) => api(`/study-sessions/${encodeURIComponent(id)}`, token, { method: 'DELETE' })),
      );
      const deletedCount = results.filter((r) => r.status === 'fulfilled').length;
      setSelectedSessionIds([]);
      await syncSessions();
      if (deletedCount > 0) notify('success', `Đã xóa ${deletedCount} phiên học.`);
      if (deletedCount < results.length) notify('warning', `${results.length - deletedCount} phiên học không thể xóa.`);
    } catch (e) {
      setError(e);
    } finally {
      setBulkDeletingSessions(false);
    }
  }

  async function startStudy() {
    setSubmitting(true);
    try {
      const session = await api('/study-sessions/start', token, { method: 'POST', body: JSON.stringify({ schedule_id: sessionScheduleId || null, session_type: 'STUDY' }) });
      setActiveSession(session);
      await syncSessions();
      if (cameraChoice) setCameraConsentOpen(true);
      notify('success', t('toast.sessionStarted'));
    } catch (e) { setError(e); }
    finally { setSubmitting(false); }
  }

  function connectStudentCameraSocket(sessionId: string) {
    if (cameraSocket.current) {
      cameraSocket.current.onopen = null;
      cameraSocket.current.onclose = null;
      cameraSocket.current.onerror = null;
      cameraSocket.current.onmessage = null;
      cameraSocket.current.close();
    }
    closePeerConnection(cameraPeer.current);
    cameraPeer.current = null;
    pendingIce.current = [];
    cameraUseCloudflareRef.current = false;
    const socket = new WebSocket(websocketUrl(sessionId, token));
    cameraSocket.current = socket;
    let useCloudflareCalls = false;
    const publishToCloudflare = async () => {
      if (!cameraActiveRef.current || !cameraStream.current || cameraSocket.current !== socket) return;
      try {
        await publishStudentCloudflareCalls({
          sessionId,
          token,
          stream: cameraStream.current,
          peerRef: cameraPeer,
          apiFn: api,
          isActive: () => cameraActiveRef.current && cameraSocket.current === socket,
          isPaused: () => cameraStateRef.current === 'PAUSED',
          onStateChange: updateCameraState,
        });
        if (cameraSocket.current === socket && cameraActiveRef.current) {
          setCameraError('');
        }
      } catch (err) {
        console.warn('[LiveCamera] Student Cloudflare publish failed', {
          sessionId,
          message: err instanceof Error ? err.message : String(err),
        });
        if (cameraSocket.current === socket && cameraActiveRef.current) {
          setCameraError('camera.connectionFailed');
          updateCameraState('DISCONNECTED');
        }
      }
    };
    const negotiateOffer = async () => {
      if (!cameraActiveRef.current || !cameraStream.current || cameraSocket.current !== socket) return;
      try {
        await negotiateStudentPeerOffer({
          stream: cameraStream.current,
          socket,
          iceServers: cameraIceServers.current,
          peerRef: cameraPeer,
          pendingIce: pendingIce.current,
          isActive: () => cameraActiveRef.current && cameraSocket.current === socket,
          isPaused: () => cameraStateRef.current === 'PAUSED',
          onStateChange: updateCameraState,
        });
      } catch {
        if (cameraSocket.current === socket && cameraActiveRef.current) {
          setCameraError('camera.connectionFailed');
          updateCameraState('DISCONNECTED');
        }
      }
    };
    socket.onmessage = async (event) => {
      if (cameraSocket.current !== socket) return;
      let message: any;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === 'peer_joined' && message.role === 'GUARDIAN') {
        cameraViewerPresentRef.current = true;
        setCameraViewerPresent(true);
        setCameraError('');
        if (cameraActiveRef.current && cameraStateRef.current !== 'PAUSED') {
          if (useCloudflareCalls) {
            const pc = cameraPeer.current;
            const alreadyLive = Boolean(pc && (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed'));
            if (!alreadyLive) await publishToCloudflare();
          } else {
            await negotiateOffer();
          }
        }
      }
      if (message.type === 'peer_disconnected' && message.role === 'GUARDIAN') {
        cameraViewerPresentRef.current = false;
        setCameraViewerPresent(false);
        if (!useCloudflareCalls) {
          closePeerConnection(cameraPeer.current);
          cameraPeer.current = null;
          pendingIce.current = [];
          if (cameraStateRef.current !== 'PAUSED' && cameraStateRef.current !== 'ENDED') {
            updateCameraState('CONNECTING');
          }
        }
      }
      if (message.type === 'camera_state') {
        updateCameraState(message.state);
        if (message.state === 'PAUSED') {
          setStreamVideoEnabled(cameraStream.current, false);
        } else if (message.state === 'CONNECTING' || message.state === 'LIVE') {
          setStreamVideoEnabled(cameraStream.current, true);
        } else if (message.state === 'ENDED') {
          cameraActiveRef.current = false;
          cameraViewerPresentRef.current = false;
          setCameraViewerPresent(false);
          setCameraEnabled(false);
          closePeerConnection(cameraPeer.current);
          cameraPeer.current = null;
          pendingIce.current = [];
          attachMediaStream(cameraVideo.current, null);
          stopStream(cameraStream.current);
          cameraStream.current = null;
        }
      }
      if (message.type === 'error') setCameraError('camera.signalingError');
      if (message.type === 'joined') {
        cameraIceServers.current = message.ice_servers || [];
        useCloudflareCalls = Boolean(message.cf_calls_enabled);
        cameraUseCloudflareRef.current = useCloudflareCalls;
        const hasViewer = Boolean(
          message.viewer_present
          || message.guardian_present
          || (Array.isArray(message.peers) && message.peers.includes('GUARDIAN')),
        );
        if (hasViewer) {
          cameraViewerPresentRef.current = true;
          setCameraViewerPresent(true);
        }
        sendSignal(socket, { type: 'consent', payload: { granted: true } });
        if (cameraStateRef.current === 'PAUSED') {
          sendSignal(socket, { type: 'pause', payload: {} });
        } else if (useCloudflareCalls) {
          await publishToCloudflare();
        } else {
          await negotiateOffer();
        }
      }
      if (message.type === 'answer' && cameraPeer.current && cameraPeer.current.signalingState !== 'closed') {
        const peer = cameraPeer.current;
        try {
          await peer.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: message.sdp }));
          if (cameraPeer.current !== peer || peer.signalingState === 'closed') return;
          await flushPendingIceCandidates(peer, pendingIce.current, RTCIceCandidate);
          cameraViewerPresentRef.current = true;
          setCameraViewerPresent(true);
          setCameraError('');
        } catch {
          if (cameraSocket.current === socket && cameraActiveRef.current) {
            setCameraError('camera.connectionFailed');
            updateCameraState('DISCONNECTED');
          }
        }
      }
      if (message.type === 'ice_candidate') {
        await queueOrAddIceCandidate(cameraPeer.current, pendingIce.current, message.candidate as RTCIceCandidateInit, RTCIceCandidate);
      }
    };
    socket.onclose = () => {
      if (cameraSocket.current !== socket) return;
      cameraViewerPresentRef.current = false;
      setCameraViewerPresent(false);
      if (cameraActiveRef.current && cameraStateRef.current !== 'ENDED') {
        setCameraError((prev) => prev || 'camera.connectionLost');
        updateCameraState('DISCONNECTED');
      }
    };
    socket.onerror = () => {
      if (cameraSocket.current !== socket) return;
      setCameraError('camera.connectionLost');
    };
  }

  async function enableCameraAfterConsent() {
    if (!activeSession?.id) return;
    setCameraConsentOpen(false);
    setCameraError('');
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('secure-context');
      stopStream(cameraStream.current);
      console.info('[LiveCamera] getUserMedia requesting', { sessionId: activeSession.id });
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      console.info('[LiveCamera] getUserMedia granted', {
        sessionId: activeSession.id,
        trackCount: stream.getTracks().length,
        kinds: stream.getTracks().map((track) => track.kind),
      });
      cameraStream.current = stream;
      cameraActiveRef.current = true;
      setCameraEnabled(true);
      updateCameraState('CONNECTING');
      attachMediaStream(cameraVideo.current, stream, { muted: true });
      connectStudentCameraSocket(activeSession.id);
      notify('success', t('toast.cameraEnabled'));
    } catch (e) {
      console.warn('[LiveCamera] getUserMedia failed', {
        sessionId: activeSession.id,
        errorName: (e as DOMException)?.name || (e instanceof Error ? e.message : 'unknown'),
      });
      cameraActiveRef.current = false;
      setCameraError(cameraErrorKey(e));
      updateCameraState('DISCONNECTED');
    }
  }

  async function reconnectCamera() {
    if (!activeSession?.id) return;
    if (!cameraStream.current?.getVideoTracks().some((track) => track.readyState === 'live')) {
      setCameraConsentOpen(true);
      return;
    }
    setCameraError('');
    cameraActiveRef.current = true;
    setStreamVideoEnabled(cameraStream.current, true);
    updateCameraState('CONNECTING');
    connectStudentCameraSocket(activeSession.id);
  }

  async function pauseCamera() {
    setStreamVideoEnabled(cameraStream.current, false);
    updateCameraState('PAUSED');
    sendSignal(cameraSocket.current, { type: 'pause', payload: {} });
    notify('success', t('toast.cameraPaused'));
  }

  async function resumeCamera() {
    if (!cameraStream.current?.getVideoTracks().some((track) => track.readyState === 'live')) {
      setCameraConsentOpen(true);
      return;
    }
    setCameraError('');
    setStreamVideoEnabled(cameraStream.current, true);
    updateCameraState('CONNECTING');
    if ((!cameraSocket.current || cameraSocket.current.readyState !== 1) && activeSession?.id) {
      connectStudentCameraSocket(activeSession.id);
      notify('success', t('toast.cameraResumed'));
      return;
    }
    sendSignal(cameraSocket.current, { type: 'resume', payload: {} });
    const peerLive = Boolean(
      cameraPeer.current
      && (cameraPeer.current.connectionState === 'connected'
        || cameraPeer.current.iceConnectionState === 'connected'
        || cameraPeer.current.iceConnectionState === 'completed'),
    );
    if (peerLive) {
      updateCameraState('LIVE');
      sendSignal(cameraSocket.current, { type: 'connection_state', payload: { state: 'connected' } });
    } else if (cameraUseCloudflareRef.current && activeSession?.id && cameraStream.current) {
      try {
        await publishStudentCloudflareCalls({
          sessionId: activeSession.id,
          token,
          stream: cameraStream.current,
          peerRef: cameraPeer,
          apiFn: api,
          isActive: () => cameraActiveRef.current,
          isPaused: () => cameraStateRef.current === 'PAUSED',
          onStateChange: updateCameraState,
        });
      } catch (err) {
        console.warn('[LiveCamera] Student Cloudflare resume publish failed', {
          sessionId: activeSession.id,
          message: err instanceof Error ? err.message : String(err),
        });
        setCameraError('camera.connectionFailed');
        updateCameraState('DISCONNECTED');
      }
    } else if (cameraViewerPresentRef.current && cameraSocket.current) {
      try {
        await negotiateStudentPeerOffer({
          stream: cameraStream.current,
          socket: cameraSocket.current,
          iceServers: cameraIceServers.current,
          peerRef: cameraPeer,
          pendingIce: pendingIce.current,
          isActive: () => cameraActiveRef.current,
          isPaused: () => cameraStateRef.current === 'PAUSED',
          onStateChange: updateCameraState,
        });
      } catch {
        setCameraError('camera.connectionFailed');
        updateCameraState('DISCONNECTED');
      }
    }
    notify('success', t('toast.cameraResumed'));
  }

  function cleanupCamera(showToast = false) {
    stopPresenceMonitoring(true);
    cameraActiveRef.current = false;
    cameraViewerPresentRef.current = false;
    cameraUseCloudflareRef.current = false;
    sendSignal(cameraSocket.current, { type: 'end', payload: {} });
    cameraPeer.current?.getSenders?.().forEach((sender) => { if (sender.track) sender.track.stop(); });
    closePeerConnection(cameraPeer.current);
    cameraPeer.current = null;
    pendingIce.current = [];
    if (cameraSocket.current) {
      cameraSocket.current.onopen = null;
      cameraSocket.current.onclose = null;
      cameraSocket.current.onerror = null;
      cameraSocket.current.onmessage = null;
      cameraSocket.current.close();
      cameraSocket.current = null;
    }
    attachMediaStream(cameraVideo.current, null);
    stopStream(cameraStream.current);
    cameraStream.current = null;
    setCameraEnabled(false);
    setCameraChoice(false);
    setCameraViewerPresent(false);
    updateCameraState('ENDED');
    if (showToast) notify('success', t('toast.cameraEnded'));
  }

  async function sessionAction(action: 'pause' | 'resume' | 'finish') {
    if (!activeSession) return;
    setSubmitting(true);
    try {
      if (action === 'pause') {
        presenceTrackerRef.current?.setManualPause();
        updatePauseSource('manual');
      } else if (action === 'resume') {
        presenceTrackerRef.current?.clearPause();
        updatePauseSource('none');
        if (cameraEnabled) setPresenceStatus('monitoring');
      } else if (action === 'finish') {
        stopPresenceMonitoring(true);
        cleanupCamera();
      }
      if (action === 'finish') await api(`/study-sessions/${activeSession.id}/finish`, token, { method: 'POST', body: JSON.stringify({}) });
      else await api(`/study-sessions/${activeSession.id}/${action}`, token, { method: 'POST' });
      await syncSessions();
      notify('success', t(action === 'finish' ? 'toast.sessionFinished' : action === 'pause' ? 'toast.sessionPaused' : 'toast.sessionResumed'));
    } catch (e) { setError(e); await syncSessions().catch(() => undefined); }
    finally { setSubmitting(false); }
  }

  useEffect(() => {
    const syncFullscreen = () => {
      const activeFs = Boolean(document.fullscreenElement);
      setIsDocFullscreen(activeFs);
      if (activeFs) setFloatingChatOpen(false);
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    if (quizAttemptActive || page === 'ai') {
      setFloatingChatOpen(false);
    }
  }, [quizAttemptActive, page]);

  async function handleLogout() {
    if (!await confirm(t('auth.logoutConfirm'), t('auth.logoutTitle'))) return;
    try {
      await api('/auth/logout', token, { method: 'POST' });
    } catch (e) {
      notify('error', localizedApiMessage(e, t));
      return;
    }
    stopPresenceMonitoring(true);
    presenceTrackerRef.current = null;
    cleanupCamera();
    updateCameraState('DISABLED');
    setCameraConsentOpen(false);
    setCameraError('');
    setActiveSession(null);
    setSessionHistory([]);
    setSessionScheduleId('');
    setGuardianSessions([]);
    setGuardianStudentId('');
    setScheduleStudentId('');
    setAnalyticsStudentId('');
    setStudents([]);
    setSubjects([]);
    setData(null);
    setError(null);
    setDashboardError(null);
    setStudentCreateError(null);
    setStudentListError(null);
    setStudentForm({ username: '', email: '', full_name: '', password: '' });
    setLogin({ username: '', password: '' });
    setAccountMenu(false);
    setMenu(false);
    setModal('');
    setForm({});
    setModalError(null);
    setModalValidation('');
    setSelectedAssignment(null);
    setSubmissionHistory([]);
    setSubmissionContent('');
    setReviewFeedback('');
    setSubmissionError(null);
    setSubmissionValidation('');
    setSearch('');
    setFloatingChatOpen(false);
    setQuizAttemptActive(false);
    setPage('dashboard');
    setToken('');
    setUser(null);
    clearAll();
    notify('info', t('auth.signedOut'));
  }

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      localStorage.setItem('guardian_sidebar', next ? 'collapsed' : 'expanded');
      return next;
    });
  }

  if (restoring) {
    return (
      <main className="login" data-theme={theme}>
        <div className="login-card login-loading">
          <LanguageSwitcher />
          <div className="loading" role="status">{t('common.loading')}</div>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="login" data-theme={theme}>
        <section className="login-card" aria-labelledby="auth-title">
          <div className="login-preferences">{themeToggle}<LanguageSwitcher /></div>
          <div className="login-brand">
            <StudyManagerLogo variant="full" size="lg" />
          </div>
          <h1 id="auth-title">{registerMode ? t('auth.registerTitle') : t('auth.tagline')}</h1>
          <p className="muted">{registerMode ? t('auth.registerIntro') : t('auth.loginIntro')}</p>
          {registerNotice && <div className="success" role="status">{t(registerNotice)}</div>}
          {registerMode ? (
            <form onSubmit={signUp} noValidate>
              <label>{t('auth.fullName')}
                <input autoComplete="name" maxLength={150} value={register.full_name} onChange={(event) => {
                  const full_name = event.target.value;
                  setRegister((value) => ({ ...value, full_name, username: usernameEdited ? value.username : usernameSuggestion(full_name) }));
                }} required />
              </label>
              <label>{t('auth.username')}
                <input autoComplete="username" minLength={3} maxLength={32} value={register.username} onChange={(event) => {
                  setUsernameEdited(true);
                  setRegister({ ...register, username: event.target.value });
                }} required />
              </label>
              <small className="field-hint">{t('auth.usernameHint')}</small>
              <label>{t('auth.email')}
                <input type="email" autoComplete="email" maxLength={255} value={register.email} onChange={(event) => setRegister({ ...register, email: event.target.value })} required />
              </label>
              <label>{t('auth.passwordHint')}
                <input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={register.password} onChange={(event) => setRegister({ ...register, password: event.target.value })} required />
              </label>
              {Boolean(error) && <div className="error form-error" role="alert"><span>{localizedApiMessage(error, t)}</span><ApiErrorDetails error={error} t={t} /></div>}
              <button className="primary wide" disabled={submitting}>{submitting ? t('auth.registering') : t('auth.register')} <ChevronRight size={17} /></button>
            </form>
          ) : (
            <form onSubmit={signIn} noValidate>
              <label>{t('auth.emailOrUsername')}
                <input autoComplete="username" value={login.username} onChange={(event) => setLogin({ ...login, username: event.target.value })} required />
              </label>
              <label>{t('auth.password')}
                <input type="password" autoComplete="current-password" value={login.password} onChange={(event) => setLogin({ ...login, password: event.target.value })} required />
              </label>
              {Boolean(error) && <div className="error form-error" role="alert"><span>{localizedApiMessage(error, t)}</span><ApiErrorDetails error={error} t={t} /></div>}
              <button className="primary wide" disabled={submitting}>{submitting ? t('auth.signingIn') : t('auth.signIn')} <ChevronRight size={17} /></button>
            </form>
          )}
          <button className="secondary wide" type="button" onClick={() => {
            setRegisterMode(!registerMode);
            setUsernameEdited(false);
            setError(null);
            setRegisterNotice('');
          }}>{registerMode ? t('auth.switchToLogin') : t('auth.switchToRegister')}</button>
          <small>{t('auth.studentInvitationNote')}</small>
        </section>
      </main>
    );
  }

  const nav = allNav.filter((item) => item[3].includes(user.role as never));
  const roleLabel = user.role === 'GUARDIAN' ? t('common.guardianAccount') : user.role === 'STUDENT' ? t('common.studentAccount') : user.role;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('dashboard.goodMorning') : hour < 18 ? t('dashboard.goodAfternoon') : t('dashboard.goodEvening');
  const visibleRecords = Array.isArray(data)
    ? data.filter((item: any) => JSON.stringify(item).toLowerCase().includes(search.toLowerCase()))
    : [];

  return (
    <div className={`shell ${collapsed ? 'sidebar-collapsed' : ''}`} data-theme={theme}>
      {menu && <button className="sidebar-backdrop" aria-label={t('common.close')} onClick={() => setMenu(false)} />}
      <aside className={menu ? 'sidebar open' : 'sidebar'} aria-label={t('common.workspaceNav')}>
        <div className="brand">
          <StudyManagerLogo variant={collapsed ? 'app-icon' : 'mark'} size="md" decorative={!collapsed} />
          <div className="brand-copy">
            <b className="brand-wordmark"><span className="brand-study">Study</span><span className="brand-manager">Manager</span></b>
            <small>{t('common.workspaceTag')}</small>
          </div>
          <button className="sidebar-toggle" type="button" onClick={toggleCollapsed} aria-label={collapsed ? t('common.expandSidebar') : t('common.collapseSidebar')}>
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          </button>
        </div>
        <div className="family">
          <div className="avatar">{user.full_name?.[0] || 'G'}</div>
          <div className="family-copy"><b>{user.full_name}</b><small>{roleLabel}</small></div>
        </div>
        <div className="nav-label">{t('common.workspaceNav')}</div>
        <nav>
          {nav.map(([label, Icon, key]) => (
            <button key={key} className={page === key ? 'nav active' : 'nav'} onClick={() => {
              setPage(key);
              setMenu(false);
              setSearch('');
            }} title={collapsed ? t(label) : undefined}>
              <Icon size={18} />
              <span>{t(label)}</span>
              {key === 'monitoring' && <i className="live-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-note">
            <ShieldCheck size={17} />
            <span><b>{t('common.transparentMonitoring')}</b><small>{t('common.approvedSignals')}</small></span>
          </div>
          <button className="nav" type="button" onClick={() => void handleLogout()} title={collapsed ? t('common.signOut') : undefined}>
            <LogOut size={17} /> <span>{t('common.signOut')}</span>
          </button>
        </div>
      </aside>

      <main className="main">
        <header>
          <button className="icon-btn mobile-menu" aria-label={t('common.workspaceNav')} onClick={() => setMenu(!menu)}><Menu /></button>
          <div className="crumb">
            <span>{t('common.workspace')}</span><ChevronRight size={13} />
            <b>{t(nav.find((item) => item[2] === page)?.[0] || 'common.overview')}</b>
          </div>
          <div className="head-actions">
            {themeToggle}
            <LanguageSwitcher />
            <div className="search">
              <Search size={16} />
              <input aria-label={t('common.search')} placeholder={t('common.search')} value={search} onChange={(event) => setSearch(event.target.value)} />
              {search && <button type="button" aria-label={t('common.close')} onClick={() => setSearch('')}><X size={14} /></button>}
            </div>
            <button className="icon-btn notification-button" aria-label={t('notifications.title')} title={t('notifications.title')} onClick={() => { setPage('notifications'); setSearch(''); }}><Bell size={18} /></button>
            <div className="account">
              <button className="avatar small account-button" type="button" aria-haspopup="menu" aria-expanded={accountMenu} onClick={() => setAccountMenu(!accountMenu)}>
                {user.full_name?.[0]}
              </button>
              {accountMenu && (
                <div className="account-menu" role="menu">
                  <div className="account-summary"><b>{user.full_name}</b><small>{roleLabel}</small></div>
                  <button type="button" role="menuitem" onClick={() => { setPage('settings'); setAccountMenu(false); }}><UserRound size={16} /> {t('settings.profile')}</button>
                  <button type="button" role="menuitem" onClick={() => { setPage('settings'); setAccountMenu(false); }}><Settings size={16} /> {t('settings.title')}</button>
                  <button type="button" role="menuitem" onClick={() => { setAccountMenu(false); void handleLogout(); }}><LogOut size={16} /> {t('common.signOut')}</button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="content">
          <div className="welcome">
            <div>
              <p className="eyebrow">{formatDate(new Date(), { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase()}</p>
              <h1>{page === 'dashboard'
                ? `${greeting}, ${user.full_name?.split(' ')[0] || ''}`
                : t(nav.find((item) => item[2] === page)?.[0] || 'common.overview')}</h1>
              <p className="muted">{page === 'dashboard' ? t('dashboard.subtitle') : t('subjects.section')}</p>
            </div>
            <div className="welcome-actions">
              <button className="secondary" type="button" onClick={() => {
                if (!token || !user) return;
                setLoading(true);
                setDashboardError(null);
                setError(null);
                if (page === 'ai') {
                  setData(null);
                  setLoading(false);
                  return;
                }
                if (page === 'schedules') {
                  setScheduleRefreshKey((current) => current + 1);
                  setLoading(false);
                  return;
                }
                if (page === 'sessions') {
                  setScheduleRefreshKey((current) => current + 1);
                }
                if (page === 'analytics') {
                  setAnalyticsRefreshKey((current) => current + 1);
                  setLoading(false);
                  return;
                }
                if (page === 'settings') {
                  if (user.role === 'GUARDIAN') {
                    setStudentsLoading(true);
                    setStudentListError(null);
                    api('/relationships', token).then(setStudents).catch(setStudentListError).finally(() => setStudentsLoading(false));
                  }
                  setLoading(false);
                  return;
                }
                const path = page === 'dashboard' ? `/dashboard/${user.role.toLowerCase()}` : page === 'sessions' ? '/study-sessions/history' : page === 'monitoring' ? '/monitoring/status' : `/${page}`;
                if (['STUDENT', 'GUARDIAN'].includes(user.role)) void syncSessions().catch(() => undefined);
                if (user.role === 'GUARDIAN' && page === 'monitoring') void loadGuardianMonitoringSessions(token).catch(() => undefined);
                api(path, token).then(setData).catch((e) => page === 'dashboard' ? setDashboardError(e) : setError(e)).finally(() => setLoading(false));
              }}><RefreshCw size={16} /> {t('common.refresh')}</button>
              {user.role === 'GUARDIAN' && page !== 'dashboard' && ['assignments', 'sessions', 'schedules', 'subjects'].includes(page) && (
                <button className="primary" type="button" onClick={() => {
                  setModal(page === 'sessions' || page === 'schedules' ? 'schedule' : page === 'subjects' ? 'subject' : 'assignment');
                  setForm((page === 'sessions' || page === 'schedules') && scheduleStudentId ? { student_id: scheduleStudentId } : {});
                  setModalError(null);
                  setModalValidation('');
                }}>
                  <Plus size={17} /> {t('common.create')}
                </button>
              )}
            </div>
          </div>

          {page !== 'materials' && Boolean(error) && !(page === 'dashboard' && Boolean(dashboardError)) && (
            <div className="error banner" role="alert">
              <div><span>{localizedApiMessage(error, t)}</span><ApiErrorDetails error={error} t={t} /></div>
              <button type="button" onClick={() => setError(null)}>{t('common.dismiss')}</button>
            </div>
          )}
          {user.role === 'STUDENT' && page === 'dashboard' && (
            <section className="panel session-panel">
            <div className="panel-head"><div><p className="eyebrow">{t('sessions.title').toUpperCase()}</p><h2>{activeSession ? (activeSession.status === 'PAUSED' ? t('sessions.paused') : t('sessions.active')) : t('sessions.ready')}</h2></div><span className="pill">{activeSession ? statusText(activeSession.status, t) : t('sessions.inactive')}</span></div>
              {activeSession ? <><p className="muted">{activeSession.subject_name || t('sessions.noSubject')} · {activeSession.schedule_title || t('sessions.selfStudy')}</p><strong className="session-clock">{elapsedLabel(activeSession.status === 'ACTIVE' ? sessionClock : (activeSession.study_duration_seconds || 0))}</strong>{cameraEnabled && presenceStatus !== 'idle' && <span className={`camera-presence-pill ${presenceStatus === 'absent' || pauseSource === 'auto_absence' ? 'absent' : 'monitoring'}`}>{t(presenceStatus === 'absent' || pauseSource === 'auto_absence' ? 'camera.presenceAbsent' : 'camera.presenceMonitoring')}</span>}{activeSession.status === 'PAUSED' && pauseSource === 'auto_absence' && <p className="camera-presence-notice" role="status">{t('camera.autoPausedAbsence')}</p>}{cameraEnabled ? <div><video ref={setStudentVideoEl} className="camera-video" autoPlay muted playsInline /><p>{cameraViewerPresent ? t('camera.guardianViewing') : t('camera.waitingViewer')} · {t(`camera.${cameraState.toLowerCase()}`)}</p><div className="record-actions">{cameraState === 'PAUSED' ? <button className="secondary" type="button" onClick={() => void resumeCamera()}>{t('camera.resume')}</button> : <button className="secondary" type="button" onClick={() => void pauseCamera()}>{t('camera.pause')}</button>}{cameraState === 'DISCONNECTED' && <button className="secondary" type="button" onClick={() => void reconnectCamera()}>{t('camera.retry')}</button>}<button className="secondary" type="button" onClick={() => cleanupCamera(true)}>{t('camera.end')}</button></div></div> : <button className="secondary" type="button" onClick={() => setCameraConsentOpen(true)}>{t('camera.enableChoice')}</button>}{cameraError && <p className="error" role="alert">{t(cameraError)}</p>}<div className="record-actions">{activeSession.status === 'ACTIVE' ? <button className="secondary" type="button" disabled={submitting} onClick={() => void sessionAction('pause')}><Pause size={15} /> {t('sessions.pause')}</button> : <button className="secondary" type="button" disabled={submitting} onClick={() => void sessionAction('resume')}><Play size={15} /> {t('sessions.resume')}</button>}<button className="primary" type="button" disabled={submitting} onClick={() => void sessionAction('finish')}><Square size={14} /> {t('sessions.end')}</button></div></> : <>{SHOW_SESSION_SCHEDULE_PICKER && <label>{t('sessions.studyContent')}<select value={sessionScheduleId} onChange={(event) => setSessionScheduleId(event.target.value)}><option value="">{t('sessions.selfStudy')}</option>{(data?.schedules || []).map((schedule: any) => <option value={schedule.id} key={schedule.id}>{schedule.title}</option>)}</select></label>}<label className="camera-choice"><input type="checkbox" checked={cameraChoice} onChange={(event) => setCameraChoice(event.target.checked)} />{t('camera.enableChoice')}</label><button className="primary" type="button" disabled={submitting} onClick={() => void startStudy()}><Play size={15} /> {t('sessions.startStudy')}</button></>}
            </section>
          )}
          {user.role === 'GUARDIAN' && page === 'dashboard' && (
            <section className="panel session-panel"><div className="panel-head"><div><p className="eyebrow">{t('sessions.title').toUpperCase()}</p><h2>{t('sessions.studentStatus')}</h2></div><span className="pill">{activeSession?.status ? statusText(activeSession.status, t) : t('sessions.inactive')}</span></div><p className="muted">{activeSession ? `${activeSession.subject_name || t('sessions.noSubject')} · ${activeSession.schedule_title || t('sessions.selfStudy')}` : t('sessions.notStudying')}</p>{activeSession && <><strong className="session-clock">{elapsedLabel(activeSession.status === 'ACTIVE' ? sessionClock : (activeSession.study_duration_seconds || 0))}</strong><p>{t('sessions.startedAt', { time: formatDateTime(activeSession.started_at) })}</p>{activeSession.status === 'PAUSED' && <p className="muted">{t('sessions.studentPausedNotice')}</p>}<GuardianCamera key={activeSession.id} sessionId={activeSession.id} token={token} /></>}</section>
          )}
          {page === 'dashboard' && Boolean(dashboardError) && (
            <div className="error banner" role="alert">
              <div><span>{localizedApiMessage(dashboardError, t)}</span><ApiErrorDetails error={dashboardError} t={t} /></div>
              <button type="button" onClick={() => window.location.reload()}>{t('common.retry')}</button>
            </div>
          )}

          {page === 'dashboard' && (
            <>
              {loading ? <DashboardSkeleton /> : (
                <>
                  <section className="stats">
                    <Stat icon={Clock3} label={t('dashboard.sessionsToday')} value={data?.metrics?.sessions_today != null ? t('dashboard.sessionCount', { count: formatNumber(data.metrics.sessions_today) }) : '—'} hint={t('dashboard.recordedSessions')} tone="violet" />
                    <Stat icon={CalendarDays} label={t('dashboard.todaySchedule')} value={data?.metrics?.scheduled_today != null ? formatNumber(data.metrics.scheduled_today) : '—'} hint={t('dashboard.plannedBlocks')} tone="blue" />
                    <Stat icon={Flame} label={t('dashboard.streak')} value="—" hint={t('dashboard.noVerifiedHistory')} tone="amber" />
                  </section>
                  <section className="grid">
                    <article className="panel timeline">
                      <div className="panel-head">
                        <div><p className="eyebrow">{t('dashboard.todayLearning').toUpperCase()}</p><h2>{t('dashboard.todayLearning')}</h2></div>
                        <button className="text-btn" type="button" onClick={() => setPage('sessions')}>{t('dashboard.viewSchedule')} <ChevronRight size={15} /></button>
                      </div>
                      {(data?.schedules || []).slice(0, 4).map((item: any, index: number) => (
                        <button className="event" type="button" key={item.id} onClick={() => setPage('sessions')}>
                          <span className="time">{item.start_at ? formatTime(item.start_at) : '—'}</span>
                          <span className={`event-dot c${index}`} />
                          <span className="event-copy"><b>{item.title}</b><small>{statusText(item.study_type, t) || t('schedules.learningSession')}{item.location ? ` · ${item.location}` : ''}</small></span>
                          <ChevronRight size={15} className="faint" />
                        </button>
                      ))}
                      {!data?.schedules?.length && <Empty icon={CalendarDays} title={t('dashboard.noSchedules')} body={t('dashboard.noSchedulesBody')} />}
                    </article>
                    <article className="panel insight">
                      <div className="insight-icon"><Brain /></div>
                      <div>
                        <p className="eyebrow">{t('dashboard.aiTitle')}</p><h2>{t('dashboard.aiHeadline')}</h2>
                        <p className="muted">{t('dashboard.aiBody')}</p>
                        <button className="secondary" type="button" onClick={() => setPage('ai')}>{t('dashboard.openAI')} <ChevronRight size={15} /></button>
                      </div>
                    </article>
                    <article className="panel status">
                      <div className="panel-head"><div><p className="eyebrow">{t('dashboard.deviceStatus')}</p><h2>{t('dashboard.monitoringTransparency')}</h2></div><ShieldCheck size={20} /></div>
                      <div className="status-row"><span className={data?.state === 'connected' ? 'status-dot online' : 'status-dot'} /><div><b>{data?.state === 'connected' ? t('dashboard.agentConnected') : t('dashboard.agentUnknown')}</b><small>{t('dashboard.agentLabel')}</small></div></div>
                      <p className="privacy">{t('dashboard.browserPrivacy')}</p>
                      <button className="text-btn" type="button" onClick={() => setPage('monitoring')}>{t('dashboard.monitoringDetails')} <ChevronRight size={15} /></button>
                    </article>
                  </section>
                </>
              )}
            </>
          )}

          {page !== 'dashboard' && (
            <section className={`panel records ${page === 'settings' ? 'settings-page' : ''}`}>
              <div className="panel-head">
                <div><p className="eyebrow">{page === 'settings' ? t('settings.profile').toUpperCase() : t('subjects.section')}</p><h2>{t(nav.find((item) => item[2] === page)?.[0] || 'common.overview')}</h2></div>
                {['assignments', 'sessions', 'schedules', 'subjects'].includes(page) && user.role === 'GUARDIAN' && (
                  <button className="primary" type="button" onClick={() => {
                    setModal(page === 'sessions' || page === 'schedules' ? 'schedule' : page === 'subjects' ? 'subject' : 'assignment');
                    setForm((page === 'sessions' || page === 'schedules') && scheduleStudentId ? { student_id: scheduleStudentId } : {});
                    setModalError(null);
                    setModalValidation('');
                  }}>
                    <Plus size={16} /> {t('common.createNew')}
                  </button>
                )}
                {page === 'notifications' && Array.isArray(data) && data.some((item: any) => !item.is_read) && (
                  <button className="secondary" type="button" onClick={() => void markAllNotificationsRead()}>{t('notifications.markAllRead')}</button>
                )}
              </div>
              {loading ? <RecordsSkeleton /> : page === 'ai' ? (
                user.role === 'STUDENT' ? <AIChat token={token} /> : <Empty icon={Brain} title={t('ai.providerTitle')} body={t('ai.providerBody')} />
              ) : page === 'settings' ? (
                <>
                <div className="settings-grid">
                  <article className="settings-card profile-card">
                    <div className="panel-head"><div><p className="eyebrow">{t('settings.profile').toUpperCase()}</p><h2>{user.full_name}</h2></div><div className="avatar">{user.full_name?.[0] || 'S'}</div></div>
                    <dl className="profile-details"><div><dt>{t('auth.username')}</dt><dd>{user.username}</dd></div><div><dt>{t('common.accountType')}</dt><dd>{roleLabel}</dd></div></dl>
                    <div className="settings-account-actions">
                      <button type="button" className="secondary settings-logout-btn" onClick={() => void handleLogout()}>
                        <LogOut size={16} /> {t('common.signOut')}
                      </button>
                    </div>
                  </article>
                  <article className="settings-card appearance-card">
                    <p className="eyebrow">{t('settings.appearance').toUpperCase()}</p><h2>{t('settings.appearance')}</h2>
                    <p className="muted">{t('settings.appearanceBody')}</p>
                    <div className="theme-preferences" role="group" aria-label={t('settings.theme')}>
                      <button type="button" className={theme === 'light' ? 'preference-choice selected' : 'preference-choice'} aria-pressed={theme === 'light'} onClick={() => changeTheme('light')}><Sun size={16} />{t('settings.light')}</button>
                      <button type="button" className={theme === 'dark' ? 'preference-choice selected' : 'preference-choice'} aria-pressed={theme === 'dark'} onClick={() => changeTheme('dark')}><Moon size={16} />{t('settings.dark')}</button>
                    </div>
                    <div className="language-preference"><span>{t('common.language')}</span><LanguageSwitcher /></div>
                  </article>
                </div>
                {user.role === 'GUARDIAN' && (
                  <section className="settings-management">
                  <div className="settings-section-heading"><div><p className="eyebrow">{t('settings.studentManagement')}</p><h2>{t('settings.linkedStudents')}</h2></div></div>
                  <div className="grid">
                    <article className="panel">
                      <div className="panel-head"><div><p className="eyebrow">{t('settings.studentManagement')}</p><h2>{t('settings.createStudent')}</h2></div><UserRound /></div>
                      <p className="muted">{t('settings.createStudentBody')}</p>
                      <form className="student-create-form" onSubmit={createStudent}>
                        <label className="form-field"><span>{t('auth.fullName')}</span><input autoComplete="name" maxLength={150} value={studentForm.full_name} onChange={(event) => setStudentForm({ ...studentForm, full_name: event.target.value, username: studentForm.username || usernameSuggestion(event.target.value) })} required /></label>
                        <label className="form-field"><span>{t('auth.username')}</span><input autoComplete="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9_.-]{2,31}" value={studentForm.username} onChange={(event) => setStudentForm({ ...studentForm, username: event.target.value })} required /><small>{t('settings.usernameHintEmail')}</small></label>
                        <label className="form-field"><span>{t('auth.email')}</span><input type="email" autoComplete="email" maxLength={255} value={studentForm.email} onChange={(event) => setStudentForm({ ...studentForm, email: event.target.value })} required /></label>
                        <label className="form-field"><span>{t('settings.studentPassword')}</span><span className="password-field"><input type={showStudentPassword ? 'text' : 'password'} autoComplete="new-password" minLength={12} maxLength={128} value={studentForm.password} onChange={(event) => setStudentForm({ ...studentForm, password: event.target.value })} required /><button type="button" className="password-toggle" aria-label={t(showStudentPassword ? 'settings.hidePassword' : 'settings.showPassword')} aria-pressed={showStudentPassword} onClick={() => setShowStudentPassword((visible) => !visible)}>{showStudentPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span><small>{t('auth.passwordHint')}</small></label>
                        {Boolean(studentCreateError) && <div className="error form-error" role="alert"><span>{localizedApiMessage(studentCreateError, t)}</span><ApiErrorDetails error={studentCreateError} t={t} /></div>}
                        <button className="primary student-submit" disabled={submitting}>{submitting ? t('auth.registering') : t('settings.createStudent')}</button>
                      </form>
                    </article>
                    <article className="panel">
                      <div className="panel-head"><div><p className="eyebrow">{t('settings.studentManagement')}</p><h2>{t('settings.linkedStudents')}</h2></div><span className="pill">{students.length}</span></div>
                      {Boolean(studentListError) && <div className="error form-error" role="alert"><span>{localizedApiMessage(studentListError, t)}</span><ApiErrorDetails error={studentListError} t={t} /></div>}
                      {studentsLoading ? <RecordsSkeleton /> : studentListError ? null : students.length ? students.map((student) => <div className="record student-linked-record" key={student.id}><UserRound /><div><b>{student.full_name}</b><small>{student.username}{student.email ? ` · ${student.email}` : ''}</small></div><span className="pill">{t('settings.linked')}</span></div>) : <Empty icon={UserRound} title={t('settings.noStudents')} body={t('settings.noStudentsBody')} />}
                    </article>
                  </div>
                  </section>
                )}
                </>
              ) : page === 'sessions' || page === 'schedules' ? (
                <>
                  <ScheduleWorkspace
                    token={token}
                    user={user}
                    students={students}
                    search={search}
                    confirm={confirm}
                    selectedStudentId={scheduleStudentId}
                    onSelectStudent={setScheduleStudentId}
                    refreshKey={scheduleRefreshKey}
                    onEditSchedule={async (schedule: any) => {
                      try {
                        const detail = await api(`/schedules/${encodeURIComponent(schedule.id)}`, token);
                        setForm({
                          ...detail,
                          start_at: toLocalDateTimeInput(detail.start_at),
                          end_at: toLocalDateTimeInput(detail.end_at),
                        });
                      } catch {
                        setForm({
                          ...schedule,
                          start_at: toLocalDateTimeInput(schedule.start_at),
                          end_at: toLocalDateTimeInput(schedule.end_at),
                        });
                      }
                      setModalError(null);
                      setModalValidation('');
                      setModal('schedule');
                    }}
                  />
                  <div className="panel-head" style={{ marginTop: '24px' }}>
                    <div>
                      <p className="eyebrow">{t('sessions.title').toUpperCase()}</p>
                      <h3>{t('sessions.title')}</h3>
                    </div>
                    {sessionHistory.length > 0 && (
                      <div className="record-actions" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0 }}>
                          <input
                            type="checkbox"
                            checked={sessionHistory.length > 0 && sessionHistory.every((s: any) => selectedSessionIds.includes(s.id))}
                            onChange={(event) => {
                              setSelectedSessionIds(event.target.checked ? sessionHistory.map((s: any) => s.id) : []);
                            }}
                          />
                          <span>Chọn tất cả ({sessionHistory.length})</span>
                        </label>
                        <button
                          type="button"
                          className="secondary"
                          style={{ color: '#dc2626', borderColor: '#fca5a5' }}
                          disabled={!selectedSessionIds.length || bulkDeletingSessions}
                          onClick={() => void bulkDeleteSelectedSessions()}
                        >
                          <Trash2 size={15} /> {bulkDeletingSessions ? 'Đang xóa...' : `Xóa nhanh (${selectedSessionIds.length})`}
                        </button>
                      </div>
                    )}
                  </div>
                  {sessionHistory.length ? sessionHistory.map((session: any) => (
                    <div className="record" key={session.id}>
                      <input
                        type="checkbox"
                        aria-label={`Chọn phiên học ${session.schedule_title || t('sessions.selfStudy')}`}
                        checked={selectedSessionIds.includes(session.id)}
                        onChange={(event) => {
                          setSelectedSessionIds((prev) => event.target.checked
                            ? (prev.includes(session.id) ? prev : [...prev, session.id])
                            : prev.filter((id) => id !== session.id));
                        }}
                      />
                      <Clock3 />
                      <div><b>{session.schedule_title || t('sessions.selfStudy')}</b><small>{session.started_at ? formatDateTime(session.started_at) : ''} · {elapsedLabel(session.valid_duration_seconds || session.total_duration_seconds || 0)}</small></div>
                      <span className="pill">{statusText(session.status, t)}</span>
                      <div className="record-actions">
                        <button type="button" className="icon-btn danger" aria-label={t('common.delete')} disabled={bulkDeletingSessions} onClick={() => void deleteSessionItem(session.id)}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  )) : <Empty icon={Clock3} title={t('sessions.noHistory')} body={t('sessions.noHistoryBody')} />}
                </>
              ) : page === 'quizzes' ? (
                <QuizPanel
                  token={token}
                  user={user}
                  quizzes={visibleRecords}
                  students={students}
                  subjects={subjects}
                  confirm={confirm}
                  onRefresh={() => api('/quizzes', token).then(setData).catch((e) => setError(e))}
                  onActiveAttemptChange={setQuizAttemptActive}
                />
              ) : page === 'analytics' ? (
                <AnalyticsWorkspace
                  token={token}
                  user={user}
                  students={students}
                  selectedStudentId={analyticsStudentId}
                  onSelectStudent={setAnalyticsStudentId}
                  refreshKey={analyticsRefreshKey}
                />
              ) : page === 'materials' ? (
                <MaterialsWorkspace
                  token={token}
                  user={user}
                  students={students}
                  materials={visibleRecords}
                  loading={loading}
                  loadError={error}
                  search={search}
                  onRefresh={() => api('/materials', token).then(setData).catch((e) => setError(e))}
                />
              ) : page === 'notifications' && visibleRecords.length ? (
                visibleRecords.map((notification: any) => (
                  <article className={`record notification-record ${notification.is_read ? 'read' : 'unread'}`} key={notification.id}>
                    <Bell />
                    <div><b>{notification.title || statusText(notification.notification_type, t) || t('notifications.title')}</b><small>{notification.message || ''}{notification.created_at ? ` · ${formatDateTime(notification.created_at)}` : ''}</small></div>
                    <span className="pill">{notification.is_read ? t('notifications.read') : t('notifications.unread')}</span>
                    {!notification.is_read && <button className="secondary" type="button" onClick={() => void markNotificationRead(notification)}>{t('notifications.markRead')}</button>}
                  </article>
                ))
              ) : page === 'monitoring' ? (
                <>
                  <p className="muted">{t('devices.description')}</p>
                  {user.role === 'GUARDIAN' && <label>{t('camera.selectStudent')}<select value={guardianStudentId} onChange={(event) => setGuardianStudentId(event.target.value)}><option value="">{t('common.select')}</option>{students.map((student) => <option key={student.id} value={student.id}>{student.full_name}</option>)}</select></label>}
                  {user.role === 'GUARDIAN' && guardianSessions.filter((session) => !guardianStudentId || session.student_id === guardianStudentId).map((session: any) => <article className="record guardian-session" key={session.id}><div><b>{session.schedule_title || t('sessions.selfStudy')}</b><small>{session.started_at ? formatDateTime(session.started_at) : ''} · {students.find((student) => student.id === session.student_id)?.full_name || ''}</small>{session.status === 'PAUSED' && <small className="muted"> · {t('sessions.studentPausedNotice')}</small>}</div><span className="pill">{statusText(session.status, t)}</span>{!session.ended_at && (session.status === 'ACTIVE' || session.status === 'PAUSED') ? <GuardianCamera key={session.id} sessionId={session.id} token={token} /> : <p>{t('camera.noActiveSession')}</p>}</article>)}
                  {(data?.devices || []).map((device: any) => (
                    <div className="record" key={device.id}>
                      <Monitor /><div><b>{device.device_name}</b><small>{device.operating_system || t('devices.windows')} · {t('devices.agentSubtitle', { version: device.agent_version || t('status.unknown') })}</small></div>
                      <span className="pill">{statusText(device.agent_status, t)}</span>
                      <small>{t('devices.heartbeat', { time: device.last_heartbeat_at ? formatDateTime(device.last_heartbeat_at) : t('devices.neverConnected') })}</small>
                    </div>
                  ))}
                  {!data?.devices?.length && <Empty icon={Monitor} title={t('devices.noDevice')} body={t('devices.noDeviceBody')} />}
                </>
              ) : error ? (
                <div className="empty"><p>{t('empty.loadFailed')}</p><button className="secondary" type="button" onClick={() => setPage('dashboard')}>{t('common.backDashboard')}</button></div>
              ) : page === 'assignments' && !visibleRecords.length ? (
                <Empty icon={ClipboardCheck} title={search ? t('common.noSearchResults') : t('dashboard.noAssignments')} body={search ? t('common.noSearchResultsBody') : user.role === 'GUARDIAN' ? t('tasks.emptyGuardian') : t('dashboard.noAssignmentsBody')} />
              ) : page === 'assignments' ? (
                visibleRecords.map((task: any) => (
                  <article className="record assignment-record" key={task.id}>
                    <ClipboardCheck /><div><b>{task.title}</b><small>{task.description || ''}{task.due_at ? `${task.description ? ' · ' : ''}${t('tasks.due')}: ${formatDateTime(task.due_at)}` : ''}{task.status === 'SUBMITTED' && user.role === 'GUARDIAN' ? ` · ${t('tasks.awaitingReview')}` : ''}{task.status === 'COMPLETED' && user.role === 'GUARDIAN' ? ` · ${t('tasks.studentCompleted')}` : ''}</small></div>
                    <span className="pill">{statusText(task.status, t)}</span>
                    {user.role === 'GUARDIAN' ? <div className="record-actions"><button type="button" className="secondary" onClick={() => void openAssignment(task)}>{t('submission.review')}</button><button type="button" className="icon-btn" aria-label={t('common.edit')} onClick={async () => { try { const detail = await api(`/assignments/${task.id}`, token); setForm({ ...detail, due_at: detail.due_at ? new Date(detail.due_at).toISOString().slice(0, 16) : '' }); setModalError(null); setModalValidation(''); setModal('assignment'); } catch (e) { setError(e); } }}><Pencil size={15} /></button>{'is_active' in task && <button type="button" className="icon-btn danger" aria-label={t('common.delete')} onClick={() => void removeTask(task)}><Trash2 size={15} /></button>}</div> : <div className="record-actions"><button className="secondary" type="button" onClick={() => void openAssignment(task)}>{t('submission.open')}</button>{task.status === 'TODO' && <button className="secondary" type="button" disabled={submitting} onClick={() => void updateTask(task, 'IN_PROGRESS')}>{t('tasks.start')}</button>}</div>}
                  </article>
                ))
              ) : visibleRecords.length ? (
                visibleRecords.map((item: any) => (
                  <button className="record" type="button" key={item.id}>
                    <BookOpen /><div><b>{item.title || item.name || item.domain || item.device_name || item.notification_type || t('common.emptyRecord')}</b><small>{item.description || statusText(item.status, t) || (item.created_at ? formatDateTime(item.created_at) : item.message || '')}</small></div>
                    <span className="pill">{statusText(item.status, t) || statusText(item.priority, t) || t('common.saved')}</span>
                  </button>
                ))
              ) : (
                <Empty icon={page === 'analytics' ? ChartNoAxesCombined : page === 'quizzes' ? Brain : FileText} title={search ? t('common.noSearchResults') : t('empty.sectionTitle')} body={search ? t('common.noSearchResultsBody') : t('empty.sectionBody')} />
              )}
            </section>
          )}
        </div>
      </main>

      {modal && (
        <div className="overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) void closeModal(); }}>
          <form className="modal" onSubmit={save} onClick={(event) => event.stopPropagation()}>
            <button type="button" aria-label={t('common.close')} className="close" onClick={() => void closeModal()}><X size={18} /></button>
            <p className="eyebrow">{t('modal.guardianAction')}</p>
            <h2>{t(form.id ? 'modal.edit' : 'modal.create', { item: t(modal === 'subject' ? 'modal.subject' : modal === 'schedule' ? 'modal.schedule' : 'modal.assignment') })}</h2>
            <label>{t('common.title')}<input required value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <label>{t('common.description')}<textarea value={form.description || ''} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
            {modal === 'schedule' && (
              <>
                {user.role === 'GUARDIAN' && students.length > 0 && !form.id && (
                  <label>{t('schedules.student')}<select value={form.student_id || ''} onChange={(event) => setForm({ ...form, student_id: event.target.value, subject_id: '' })}><option value="">{t('common.select')}</option>{students.map((student) => <option key={student.id} value={student.id}>{student.full_name}</option>)}</select></label>
                )}
                {subjects.length > 0 && (
                  <label>{t('schedules.subject')}<select value={form.subject_id || ''} onChange={(event) => setForm({ ...form, subject_id: event.target.value })}><option value="">{t('common.none')}</option>{subjects.filter((subject) => !form.student_id || subject.student_id === form.student_id).map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
                )}
                <label>{t('schedules.type')}<select value={form.study_type || 'STUDY'} onChange={(event) => setForm({ ...form, study_type: event.target.value })}><option value="STUDY">{t('schedules.learningSession')}</option><option value="SELF_STUDY">{t('schedules.selfStudy')}</option><option value="TUTORING">{t('schedules.tutoring')}</option><option value="EXAM_PREP">{t('schedules.examPrep')}</option></select></label>
                <label>{t('timetable.location')}<input value={form.location || ''} onChange={(event) => setForm({ ...form, location: event.target.value })} /></label>
                <label>{t('modal.start')}<input required type="datetime-local" value={form.start_at || ''} onChange={(event) => { setForm({ ...form, start_at: event.target.value }); setModalValidation(''); }} /></label>
                <label>{t('modal.end')}<input required type="datetime-local" value={form.end_at || ''} onChange={(event) => { setForm({ ...form, end_at: event.target.value }); setModalValidation(''); }} /></label>
              </>
            )}
            {modal === 'assignment' && (
              <>
                {students.length > 1 && <label>{t('tasks.student')}<select required value={form.student_id || ''} onChange={(event) => setForm({ ...form, student_id: event.target.value, subject_id: '' })}><option value="">{t('common.select')}</option>{students.map((student) => <option key={student.id} value={student.id}>{student.full_name}</option>)}</select></label>}
                {subjects.length > 0 && <label>{t('tasks.subject')}<select value={form.subject_id || ''} onChange={(event) => setForm({ ...form, subject_id: event.target.value })}><option value="">{t('common.none')}</option>{subjects.filter((subject) => !form.student_id || subject.student_id === form.student_id).map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>}
                <label>{t('tasks.due')}<input type="datetime-local" value={form.due_at || ''} onChange={(event) => setForm({ ...form, due_at: event.target.value })} /></label>
                <label>{t('tasks.estimatedMinutes')}<input type="number" min="1" max="1440" value={form.estimated_minutes || ''} onChange={(event) => setForm({ ...form, estimated_minutes: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
                <label>{t('tasks.priority')}<select value={form.priority || 'MEDIUM'} onChange={(event) => setForm({ ...form, priority: event.target.value })}><option value="LOW">{t('status.low')}</option><option value="MEDIUM">{t('status.medium')}</option><option value="HIGH">{t('status.high')}</option></select></label>
              </>
            )}
            {modalValidation && <div className="error form-error" role="alert"><span>{t(modalValidation)}</span></div>}
            {Boolean(modalError) && <div className="error form-error" role="alert"><span>{localizedApiMessage(modalError, t)}</span><ApiErrorDetails error={modalError} t={t} /></div>}
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => void closeModal()}>{t('common.cancel')}</button>
              <button className="primary" disabled={submitting}>{submitting ? t('common.saving') : t('common.save')}</button>
            </div>
          </form>
        </div>
      )}
      {selectedAssignment && (() => {
        const latest = submissionHistory[0];
        const studentLocked = Boolean(latest && ['SUBMITTED', 'COMPLETED'].includes(latest.status)) || selectedAssignment.status === 'COMPLETED';
        const storageMissing = submissionError instanceof ApiError && submissionError.code === 'SUBMISSION_STORAGE_UNAVAILABLE';
        return <div className="overlay" role="presentation"><section className="modal submission-modal" role="dialog" aria-modal="true" aria-labelledby="submission-title">
          <button className="close" type="button" aria-label={t('common.close')} onClick={closeAssignment}><X size={18} /></button>
          <p className="eyebrow">{t(user.role === 'GUARDIAN' ? 'submission.reviewEyebrow' : 'submission.workEyebrow')}</p>
          <h2 id="submission-title">{selectedAssignment.title}</h2>
          {selectedAssignment.description && <p className="muted">{selectedAssignment.description}</p>}
          <p className="submission-meta"><span className="pill">{statusText(selectedAssignment.status, t)}</span> {selectedAssignment.due_at ? `${t('tasks.due')}: ${formatDateTime(selectedAssignment.due_at)}` : t('tasks.noDeadline')}</p>
          {Boolean(submissionError) && <div className="error form-error" role="alert"><span>{storageMissing ? t('errors.SUBMISSION_STORAGE_UNAVAILABLE') : localizedApiMessage(submissionError, t)}</span>{storageMissing && <small>{t('submission.migrationHint')}</small>}<ApiErrorDetails error={submissionError} t={t} /></div>}
          {submissionValidation && <div className="error form-error" role="alert"><span>{t(submissionValidation)}</span></div>}
          {submissionLoading ? <div className="loading" role="status">{t('common.loading')}</div> : storageMissing ? null : user.role === 'STUDENT' ? <>
            {latest?.status === 'NEEDS_REVISION' && <div className="submission-feedback"><b>{t('submission.revisionNeededTitle')}</b>{latest.feedback && <blockquote>{latest.feedback}</blockquote>}</div>}
            {latest?.status === 'COMPLETED' && <div className="submission-feedback success"><b>{t('submission.completedTitle')}</b>{latest.feedback && <blockquote>{latest.feedback}</blockquote>}</div>}
            {latest?.status === 'SUBMITTED' && <p className="muted">{t('submission.awaitingReview')}</p>}
            {!studentLocked && <>
              <label className="form-field"><span>{t('submission.content')}</span><textarea aria-label={t('submission.content')} maxLength={50000} rows={8} value={submissionContent} onChange={(e) => { setSubmissionContent(e.target.value); setSubmissionValidation(''); }} placeholder={t('submission.contentPlaceholder')} /></label>
              <div className="record-actions"><button className="secondary" type="button" disabled={submissionBusy} onClick={() => void saveSubmissionDraft()}>{t('submission.saveDraft')}</button><button className="primary" type="button" disabled={submissionBusy} onClick={() => void submitSubmission()}>{submissionBusy ? t('common.saving') : t('submission.submit')}</button></div>
            </>}
          </> : null}
          {!submissionLoading && !storageMissing && <div className="submission-history">
            <h3>{t('submission.history')}</h3>
            {submissionHistory.length ? submissionHistory.map((item: any, index: number) => <article className="submission-review" key={item.id}>
              <div className="submission-review-head"><b>{t('submission.revision')} {item.revision_number}</b><span className="pill">{t(`submission.${String(item.status).toLowerCase()}`)}</span></div>
              {item.submitted_at && <small className="muted">{t('submission.submittedAt', { time: formatDateTime(item.submitted_at) })}</small>}
              {item.content ? <pre>{item.content}</pre> : <p className="muted">{t('notes.emptyContent')}</p>}
              {item.feedback && <blockquote>{item.feedback}</blockquote>}
              {user.role === 'GUARDIAN' && index === 0 && item.status === 'SUBMITTED' && <>
                <label className="form-field"><span>{t('submission.feedback')}</span><textarea aria-label={t('submission.feedback')} maxLength={10000} value={reviewFeedback} onChange={(e) => { setReviewFeedback(e.target.value); setSubmissionValidation(''); }} placeholder={t('submission.feedbackPlaceholder')} /></label>
                <div className="record-actions"><button className="secondary" type="button" disabled={submissionBusy} onClick={() => void reviewSubmission(item, 'NEEDS_REVISION')}>{t('submission.requestRevision')}</button><button className="primary" type="button" disabled={submissionBusy} onClick={() => void reviewSubmission(item, 'COMPLETED')}>{t('submission.complete')}</button></div>
              </>}
            </article>) : <p className="muted">{t(user.role === 'GUARDIAN' ? 'submission.noSubmissionsGuardian' : 'submission.noSubmissions')}</p>}
          </div>}
        </section></div>;
      })()}
      {cameraConsentOpen && <div className="overlay" role="presentation"><section className="modal consent-modal" role="dialog" aria-modal="true" aria-labelledby="camera-consent-title"><h2 id="camera-consent-title">{t('camera.consentTitle')}</h2><p>{t('camera.consentBody')}</p><button className="primary" type="button" onClick={() => void enableCameraAfterConsent()}>{t('camera.consentAllow')}</button><button className="secondary" type="button" onClick={() => { setCameraConsentOpen(false); setCameraEnabled(false); updateCameraState('DISABLED'); }}>{t('camera.consentDecline')}</button></section></div>}
      {page !== 'ai' && !quizAttemptActive && !isDocFullscreen && (
        <div className="floating-chat-root">
          {floatingChatOpen && (
            <section
              className="floating-chat-panel"
              role="dialog"
              aria-modal="false"
              aria-label={t('ai.floatingTitle')}
            >
              <AIChat
                token={token}
                allowPdfContext={user.role === 'STUDENT'}
                compact
                onClose={() => setFloatingChatOpen(false)}
              />
            </section>
          )}
          <button
            type="button"
            className={`floating-chat-launcher ${floatingChatOpen ? 'open' : ''}`}
            aria-expanded={floatingChatOpen}
            aria-label={floatingChatOpen ? t('ai.floatingClose') : t('ai.floatingOpen')}
            title={floatingChatOpen ? t('ai.floatingClose') : t('ai.floatingOpen')}
            onClick={() => setFloatingChatOpen((open) => !open)}
          >
            {floatingChatOpen ? <X size={20} /> : <StudyManagerLogo variant="app-icon" size="sm" decorative className="floating-chat-brand-icon" />}
            <span>{floatingChatOpen ? t('ai.floatingClose') : t('ai.floatingLabel')}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function GuardianCamera({ sessionId, token }: { sessionId: string; token: string }) {
  const { t } = useI18n();
  const socketRef = useRef<WebSocket | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pending = useRef<RTCIceCandidateInit[]>([]);
  const iceServers = useRef<RTCIceServer[]>([]);
  const activeCfSessionIdRef = useRef<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [fallbackFrame, setFallbackFrame] = useState('');
  const fallbackActiveRef = useRef(false);
  const [state, setState] = useState<CameraState>('CONSENT_PENDING');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);

  useEffect(() => {
    let disposed = false;
    pending.current = [];
    activeCfSessionIdRef.current = null;
    setError('');
    setState('CONSENT_PENDING');
    const socket = new WebSocket(websocketUrl(sessionId, token));
    socketRef.current = socket;
    const subscribeCloudflare = async (targetCfSessionId?: string) => {
      if (disposed || socketRef.current !== socket) return;
      if (
        targetCfSessionId
        && activeCfSessionIdRef.current === targetCfSessionId
        && peerRef.current
        && peerRef.current.signalingState !== 'closed'
      ) {
        return;
      }
      activeCfSessionIdRef.current = targetCfSessionId || null;
      try {
        await subscribeGuardianCloudflareCalls({
          sessionId,
          token,
          peerRef,
          apiFn: api,
          isDisposed: () => disposed || socketRef.current !== socket,
          onStream: (media) => {
            fallbackActiveRef.current = false;
            setFallbackFrame('');
            streamRef.current = media;
            setStream(media);
            setError('');
          },
          onStateChange: (next) => {
            if (next === 'DISCONNECTED' && fallbackActiveRef.current && socket.readyState === WebSocket.OPEN) return;
            setState((current) => (current === 'PAUSED' && next === 'LIVE' ? current : next));
          },
        });
      } catch (err) {
        activeCfSessionIdRef.current = null;
        const status = (err as { status?: number })?.status;
        console.warn('[LiveCamera] Guardian Cloudflare subscribe failed', {
          sessionId,
          status: status ?? null,
          message: err instanceof Error ? err.message : String(err),
        });
        if (!disposed && socketRef.current === socket && !fallbackActiveRef.current) {
          if (status === 404) {
            setState('CONNECTING');
          } else {
            setError('camera.connectionFailed');
            setState('DISCONNECTED');
          }
        }
      }
    };
    socket.onmessage = async (event) => {
      if (disposed || socketRef.current !== socket) return;
      let message: any;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === 'joined') {
        iceServers.current = message.ice_servers || [];
        setState(message.state === 'DISABLED' ? 'CONSENT_PENDING' : message.state);
        if (message.cf_calls_enabled && message.cf_publish?.cf_session_id) {
          void subscribeCloudflare(message.cf_publish.cf_session_id);
        }
      }
      if (message.type === 'cf_tracks_ready' && message.cf_session_id) {
        setError('');
        void subscribeCloudflare(message.cf_session_id);
      }
      if (message.type === 'peer_joined' && message.role === 'STUDENT') {
        setError('');
        setState((current) => (current === 'DISCONNECTED' || current === 'CONSENT_PENDING' ? 'CONNECTING' : current));
      }
      if (message.type === 'camera_state') {
        if (message.state === 'DISCONNECTED' && fallbackActiveRef.current && socket.readyState === WebSocket.OPEN) {
          return;
        }
        setState(message.state);
        if (message.state === 'PAUSED') {
          fallbackActiveRef.current = false;
          setFallbackFrame('');
          setReceiverTracksEnabled(peerRef.current, streamRef.current, false);
        } else if (message.state === 'CONNECTING' || message.state === 'LIVE') {
          setReceiverTracksEnabled(peerRef.current, streamRef.current, true);
        } else if (message.state === 'ENDED') {
          fallbackActiveRef.current = false;
          activeCfSessionIdRef.current = null;
          setFallbackFrame('');
          closePeerConnection(peerRef.current);
          peerRef.current = null;
          stopStream(streamRef.current);
          streamRef.current = null;
          setStream(null);
        }
      }
      if (message.type === 'video_frame' && typeof message.frame === 'string' && message.frame.startsWith('data:image/jpeg;base64,')) {
        fallbackActiveRef.current = true;
        setFallbackFrame(message.frame);
        setError('');
        setState((current) => (current === 'PAUSED' || current === 'ENDED' ? current : 'LIVE'));
      }
      if (message.type === 'peer_disconnected' && (!message.role || message.role === 'STUDENT')) {
        fallbackActiveRef.current = false;
        activeCfSessionIdRef.current = null;
        setFallbackFrame('');
        setState((current: CameraState) => current === 'ENDED' ? current : 'DISCONNECTED');
        stopStream(streamRef.current);
        streamRef.current = null;
        setStream(null);
        closePeerConnection(peerRef.current);
        peerRef.current = null;
        pending.current = [];
      }
      if (message.type === 'error') setError('camera.connectionFailed');
      if (message.type === 'offer') {
        try {
          await answerGuardianPeerOffer({
            sdp: message.sdp,
            socket,
            iceServers: iceServers.current,
            peerRef,
            pendingIce: pending.current,
            isDisposed: () => disposed || socketRef.current !== socket,
            onStream: (media) => {
              fallbackActiveRef.current = false;
              setFallbackFrame('');
              streamRef.current = media;
              setStream(media);
              setError('');
            },
            onStateChange: (next) => {
              if (next === 'DISCONNECTED' && fallbackActiveRef.current && socket.readyState === WebSocket.OPEN) return;
              setState((current) => (current === 'PAUSED' && next === 'LIVE' ? current : next));
            },
          });
        } catch {
          if (!disposed && socketRef.current === socket) {
            setError('camera.connectionFailed');
            setState('DISCONNECTED');
          }
        }
      }
      if (message.type === 'ice_candidate') {
        await queueOrAddIceCandidate(peerRef.current, pending.current, message.candidate as RTCIceCandidateInit, RTCIceCandidate);
      }
    };
    socket.onopen = () => {
      if (disposed || socketRef.current !== socket) return;
      setState((current) => (current === 'LIVE' || current === 'PAUSED' ? current : 'CONSENT_PENDING'));
      setError('');
    };
    socket.onerror = () => {
      if (disposed || socketRef.current !== socket) return;
      setError('camera.connectionLost');
    };
    socket.onclose = () => {
      if (!disposed && socketRef.current === socket) {
        setState((current: CameraState) => current === 'ENDED' ? current : 'DISCONNECTED');
      }
    };
    return () => {
      disposed = true;
      fallbackActiveRef.current = false;
      activeCfSessionIdRef.current = null;
      setFallbackFrame('');
      closePeerConnection(peerRef.current);
      peerRef.current = null;
      socket.onopen = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      socket.close();
      if (socketRef.current === socket) socketRef.current = null;
      stopStream(streamRef.current);
      streamRef.current = null;
      setStream(null);
    };
  }, [sessionId, token, retry]);

  useEffect(() => {
    attachMediaStream(videoEl, stream, { muted: true });
  }, [videoEl, stream]);

  const statusHelperKey = state === 'CONSENT_PENDING' || state === 'DISABLED'
    ? 'camera.awaitingConsent'
    : state === 'CONNECTING'
      ? 'camera.connectingNotice'
      : state === 'PAUSED'
        ? 'camera.pausedNotice'
        : state === 'ENDED'
          ? 'camera.endedNotice'
          : state === 'DISCONNECTED'
            ? 'camera.connectionLost'
            : 'camera.noLiveVideo';

  return (
    <div className="guardian-camera">
      <div className="panel-head">
        <b>{t('camera.liveTitle')}</b>
        <span className="pill">{t(`camera.${state.toLowerCase()}`)}</span>
      </div>
      {stream ? (
        <>
          <video ref={setVideoEl} className="camera-video" autoPlay muted playsInline />
          {state === 'PAUSED' && <p className="muted">{t('camera.pausedNotice')}</p>}
        </>
      ) : fallbackFrame ? (
        <>
          <img src={fallbackFrame} className="camera-video" alt={t('camera.liveTitle')} />
          {state === 'PAUSED' && <p className="muted">{t('camera.pausedNotice')}</p>}
        </>
      ) : (
        <p>{t(statusHelperKey)}</p>
      )}
      {error && <p className="error" role="alert">{t(error)}</p>}
      {(state === 'DISCONNECTED' || Boolean(error)) && state !== 'ENDED' && (
        <button className="secondary" type="button" onClick={() => { setError(''); setState('CONNECTING'); setRetry((n) => n + 1); }}>
          {t('camera.retry')}
        </button>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value, hint, tone }: any) {
  return (
    <article className="stat" title={hint}>
      <div className={`stat-icon ${tone}`}><Icon size={19} /></div>
      <div><small>{label}</small><strong>{value}</strong><span>{hint}</span></div>
    </article>
  );
}

function Empty({ icon: Icon, title, body }: any) {
  return <div className="empty"><div className="empty-icon"><Icon size={21} /></div><b>{title}</b><p>{body}</p></div>;
}

function DashboardSkeleton() {
  return (
    <>
      <section className="stats">{[0, 1, 2, 3].map((item) => <div className="stat skeleton" key={item}><div className="skeleton-block icon" /><div className="skeleton-lines"><div /><div /><div /></div></div>)}</section>
      <section className="grid">{[0, 1, 2, 3].map((item) => <div className="panel skeleton-panel" key={item}><div className="skeleton-line short" /><div className="skeleton-line" /><div className="skeleton-line" /></div>)}</section>
    </>
  );
}

function RecordsSkeleton() {
  return <div className="records-skeleton">{[0, 1, 2, 3].map((item) => <div className="record-skeleton" key={item}><div className="skeleton-block" /><div><div className="skeleton-line" /><div className="skeleton-line short" /></div></div>)}</div>;
}

type QuizOptionDraft = { option_text: string; is_correct: boolean };
type QuizQuestionDraft = {
  question_text: string;
  question_type: string;
  points: string;
  explanation: string;
  options: QuizOptionDraft[];
};

const OBJECTIVE_QUIZ_TYPES = new Set(['MULTIPLE_CHOICE', 'SINGLE_CHOICE', 'TRUE_FALSE']);
const ALL_QUIZ_TYPES = ['MULTIPLE_CHOICE', 'SINGLE_CHOICE', 'TRUE_FALSE', 'SHORT_ANSWER', 'ESSAY', 'FREE_RESPONSE'];

function emptyQuestionDraft(): QuizQuestionDraft {
  return {
    question_text: '',
    question_type: 'MULTIPLE_CHOICE',
    points: '1',
    explanation: '',
    options: [
      { option_text: '', is_correct: true },
      { option_text: '', is_correct: false },
    ],
  };
}

type QuizCompletionStatus = 'COMPLETED' | 'PENDING_REVIEW' | 'NOT_PASSED' | 'IN_PROGRESS' | 'NOT_STARTED';

const QUIZ_COMPLETION_STATUSES = new Set<QuizCompletionStatus>([
  'COMPLETED',
  'PENDING_REVIEW',
  'NOT_PASSED',
  'IN_PROGRESS',
  'NOT_STARTED',
]);

function resolveQuizCompletionStatus(quiz: any): QuizCompletionStatus {
  const raw = typeof quiz?.completion_status === 'string' ? quiz.completion_status.toUpperCase() : '';
  if (QUIZ_COMPLETION_STATUSES.has(raw as QuizCompletionStatus)) {
    return raw as QuizCompletionStatus;
  }
  if (quiz?.is_passed === true) return 'COMPLETED';
  const latest = typeof quiz?.latest_attempt_status === 'string' ? quiz.latest_attempt_status.toUpperCase() : '';
  if (latest === 'PENDING_REVIEW') return 'PENDING_REVIEW';
  if (latest === 'IN_PROGRESS') return 'IN_PROGRESS';
  if (quiz?.is_passed === false && (Number(quiz?.attempts_count ?? 0) > 0 || quiz?.best_score != null)) {
    return 'NOT_PASSED';
  }
  return 'NOT_STARTED';
}

function isAttemptPassed(attempt: any, passingScore?: number | null): boolean {
  if (!attempt || attempt.pending_review || attempt.status === 'PENDING_REVIEW') return false;
  if (typeof attempt.passed === 'boolean') return attempt.passed;
  const threshold = Number(attempt.passing_score ?? passingScore ?? 70);
  return attempt.status === 'COMPLETED' && attempt.score != null && Number(attempt.score) >= threshold;
}

function resolveAttemptCompletionStatus(attempt: any, passingScore?: number | null): QuizCompletionStatus {
  if (attempt?.status === 'IN_PROGRESS') return 'IN_PROGRESS';
  if (attempt?.pending_review || attempt?.status === 'PENDING_REVIEW' || attempt?.passed === null) {
    return 'PENDING_REVIEW';
  }
  return isAttemptPassed(attempt, passingScore) ? 'COMPLETED' : 'NOT_PASSED';
}

function renderQuizStatusBadge(
  status: QuizCompletionStatus,
  t: (key: string, params?: Record<string, any>) => string,
) {
  switch (status) {
    case 'COMPLETED':
      return (
        <span className="quiz-status-badge passed">
          <CheckCircle2 size={14} /> {t('quizzes.status.passed')}
        </span>
      );
    case 'PENDING_REVIEW':
      return <span className="quiz-status-badge pending">{t('quizzes.status.pendingReview')}</span>;
    case 'NOT_PASSED':
      return <span className="quiz-status-badge failed">{t('quizzes.status.notPassed')}</span>;
    case 'IN_PROGRESS':
      return <span className="quiz-status-badge in-progress">{t('quizzes.status.inProgress')}</span>;
    case 'NOT_STARTED':
    default:
      return <span className="quiz-status-badge not-started">{t('quizzes.status.notStarted')}</span>;
  }
}

function QuizPanel({
  token, user, quizzes, students = [], subjects = [], confirm, onRefresh, onActiveAttemptChange,
}: {
  token: string;
  user: User;
  quizzes: any[];
  students?: any[];
  subjects?: any[];
  confirm: (message: string, title?: string) => Promise<boolean>;
  onRefresh?: () => Promise<any> | void;
  onActiveAttemptChange?: (active: boolean) => void;
}) {
  const { t, language, formatNumber, formatDateTime } = useI18n();
  const { notify } = useNotifications();
  const [active, setActive] = useState<any>(null);
  const [attempt, setAttempt] = useState('');
  const [answers, setAnswers] = useState<any>({});
  const [result, setResult] = useState<any>(null);
  const [panelError, setPanelError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  // Guardian quiz creator/editor state
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [editingQuiz, setEditingQuiz] = useState<any>(null);
  const [quizTitle, setQuizTitle] = useState('');
  const [quizDescription, setQuizDescription] = useState('');
  const [quizStudentId, setQuizStudentId] = useState('');
  const [quizSubjectId, setQuizSubjectId] = useState('');
  const [quizDifficulty, setQuizDifficulty] = useState('MEDIUM');
  const [quizPassingScore, setQuizPassingScore] = useState('70');
  const [quizMaxAttempts, setQuizMaxAttempts] = useState('3');
  const [quizTimeMinutes, setQuizTimeMinutes] = useState('');
  const [quizMandatory, setQuizMandatory] = useState(false);
  const [questionsDraft, setQuestionsDraft] = useState<QuizQuestionDraft[]>([emptyQuestionDraft()]);
  const [formValidation, setFormValidation] = useState('');
  const [formError, setFormError] = useState<unknown>(null);
  const [savingQuiz, setSavingQuiz] = useState(false);

  // Optional AI draft generator state
  const [aiTopic, setAiTopic] = useState('');
  const [aiQuestionCount, setAiQuestionCount] = useState('5');
  const [aiLanguage, setAiLanguage] = useState<'vi' | 'en'>(language);
  const [generatingDraft, setGeneratingDraft] = useState(false);
  const [draftValidation, setDraftValidation] = useState('');
  const [draftError, setDraftError] = useState<unknown>(null);
  const [draftNotice, setDraftNotice] = useState('');

  // Guardian attempts viewer state
  const [attemptsQuiz, setAttemptsQuiz] = useState<any>(null);
  const [attemptsList, setAttemptsList] = useState<any[]>([]);
  const [attemptsLoading, setAttemptsLoading] = useState(false);
  const [attemptsError, setAttemptsError] = useState<unknown>(null);

  const isGuardian = user.role === 'GUARDIAN';
  const quizShellRef = useRef<HTMLDivElement | null>(null);
  const quizGuardEnabled = user.role === 'STUDENT' && Boolean(active) && Boolean(attempt) && !result;
  const quizGuard = useQuizGuard({
    enabled: quizGuardEnabled,
    containerRef: quizShellRef,
    onViolation: (event: QuizViolationEvent) => {
      notify('warning', t(`quizGuard.violation.${event.type}`));
    },
  });
  useEffect(() => {
    onActiveAttemptChange?.(quizGuardEnabled);
    return () => onActiveAttemptChange?.(false);
  }, [quizGuardEnabled, onActiveAttemptChange]);
  const filteredSubjects = quizStudentId
    ? subjects.filter((subject) => !subject.student_id || subject.student_id === quizStudentId)
    : subjects;

  function openCreator() {
    setEditingQuiz(null);
    setCreatorOpen(true);
    setAttemptsQuiz(null);
    setQuizTitle('');
    setQuizDescription('');
    setQuizStudentId(students.length === 1 ? students[0].id : '');
    setQuizSubjectId('');
    setQuizDifficulty('MEDIUM');
    setQuizPassingScore('70');
    setQuizMaxAttempts('3');
    setQuizTimeMinutes('');
    setQuizMandatory(false);
    setQuestionsDraft([emptyQuestionDraft()]);
    setFormValidation('');
    setFormError(null);
    setAiTopic('');
    setAiQuestionCount('5');
    setAiLanguage(language);
    setDraftValidation('');
    setDraftError(null);
    setDraftNotice('');
  }

  async function generateAiDraft() {
    setDraftValidation('');
    setDraftError(null);
    setDraftNotice('');
    const topic = aiTopic.trim();
    const count = Number(aiQuestionCount);
    if (!topic) {
      setDraftValidation(t('quizzes.aiTopicRequired'));
      return;
    }
    if (!Number.isInteger(count) || count < 1 || count > 10) {
      setDraftValidation(t('quizzes.aiCountRange'));
      return;
    }
    setGeneratingDraft(true);
    try {
      const draft = await api('/quizzes/generate-draft', token, {
        method: 'POST',
        body: JSON.stringify({
          topic,
          difficulty: quizDifficulty,
          question_count: count,
          language: aiLanguage,
        }),
      });
      const rawQuestions = Array.isArray(draft?.questions) ? draft.questions : [];
      if (rawQuestions.length) {
        const mapped: QuizQuestionDraft[] = rawQuestions.map((q: any) => ({
          question_text: String(q?.question_text || ''),
          question_type: q?.question_type === 'TRUE_FALSE' || q?.question_type === 'SHORT_ANSWER'
            ? q.question_type
            : 'MULTIPLE_CHOICE',
          points: String(q?.points ?? 1),
          explanation: String(q?.explanation || ''),
          options: Array.isArray(q?.options) && q.options.length
            ? q.options.map((opt: any) => ({
                option_text: String(opt?.option_text || ''),
                is_correct: Boolean(opt?.is_correct),
              }))
            : [{ option_text: '', is_correct: true }, { option_text: '', is_correct: false }],
        }));
        setQuestionsDraft(mapped);
      }
      if (!quizTitle.trim() && draft?.title) setQuizTitle(String(draft.title));
      if (!quizDescription.trim() && draft?.description) setQuizDescription(String(draft.description));
      if (draft?.difficulty) setQuizDifficulty(String(draft.difficulty));
      const readyMsg = t('quizzes.aiDraftReady', { count: rawQuestions.length });
      setDraftNotice(readyMsg);
      notify('success', t('toast.quizDraftGenerated'));
    } catch (error: any) {
      setDraftError(error);
    } finally {
      setGeneratingDraft(false);
    }
  }

  function openEditor(quiz: any) {
    setCreatorOpen(false);
    setAttemptsQuiz(null);
    setEditingQuiz(quiz);
    setQuizTitle(quiz.title || '');
    setQuizDescription(quiz.description || '');
    setQuizSubjectId(quiz.subject_id || '');
    setQuizDifficulty(quiz.difficulty || 'MEDIUM');
    setQuizPassingScore(String(quiz.passing_score ?? 70));
    setQuizMaxAttempts(quiz.max_attempts ? String(quiz.max_attempts) : '3');
    setQuizTimeMinutes(quiz.time_limit_seconds ? String(Math.round(quiz.time_limit_seconds / 60)) : '');
    setQuizMandatory(Boolean(quiz.is_mandatory));
    setFormValidation('');
    setFormError(null);
  }

  async function begin(id: string) {
    setPanelError(null);
    setBusy(true);
    if (user.role === 'STUDENT' && quizGuard.fullscreenSupported) {
      void quizGuard.enterFullscreen({ force: true });
    }
    try {
      const quiz = await api(`/quizzes/${id}`, token);
      const started = await api(`/quizzes/${id}/attempts`, token, { method: 'POST', body: '{}' });
      quizGuard.resetViolations();
      setActive(quiz);
      setAttempt(started.id);
      setAnswers({});
      setResult(null);
    } catch (error: any) {
      if (user.role === 'STUDENT') void quizGuard.exitFullscreen();
      setPanelError(error);
      notify('error', localizedApiMessage(error, t));
    } finally {
      setBusy(false);
    }
  }

  function exitActiveQuiz() {
    void quizGuard.exitFullscreen();
    quizGuard.resetViolations();
    setActive(null);
    setAttempt('');
    setResult(null);
  }

  async function submit() {
    if (!await confirm(t('quizzes.confirmSubmit'), t('quizzes.confirmTitle'))) return;
    setPanelError(null);
    setBusy(true);
    try {
      const response = await api(`/quiz-attempts/${attempt}/submit`, token, {
        method: 'POST',
        body: JSON.stringify({
          answers: Object.entries(answers).map(([question_id, value]: any) => ({ question_id, ...value })),
        }),
      });
      await quizGuard.exitFullscreen();
      quizGuard.resetViolations();
      setResult(response);
      notify('success', t('toast.quizSubmitted'));
      await onRefresh?.();
    } catch (error: any) {
      setPanelError(error);
      notify('error', localizedApiMessage(error, t));
    } finally {
      setBusy(false);
    }
  }

  async function viewAttempts(quiz: any) {
    setAttemptsQuiz(quiz);
    setCreatorOpen(false);
    setEditingQuiz(null);
    setAttemptsLoading(true);
    setAttemptsError(null);
    try {
      const res = await api(`/quizzes/${encodeURIComponent(quiz.id)}/attempts`, token);
      setAttemptsList(Array.isArray(res?.attempts) ? res.attempts : []);
    } catch (error: any) {
      setAttemptsList([]);
      setAttemptsError(error);
    } finally {
      setAttemptsLoading(false);
    }
  }

  async function archiveQuiz(quiz: any) {
    if (!await confirm(t('quizzes.archiveConfirm'), t('quizzes.archiveTitle'))) return;
    setPanelError(null);
    try {
      await api(`/quizzes/${encodeURIComponent(quiz.id)}`, token, { method: 'DELETE' });
      if (attemptsQuiz?.id === quiz.id) setAttemptsQuiz(null);
      if (editingQuiz?.id === quiz.id) setEditingQuiz(null);
      notify('success', t('toast.quizArchived'));
      await onRefresh?.();
    } catch (error: any) {
      setPanelError(error);
      notify('error', localizedApiMessage(error, t));
    }
  }

  async function saveQuiz(event: React.FormEvent) {
    event.preventDefault();
    setFormValidation('');
    setFormError(null);

    const title = quizTitle.trim();
    const passing = Number(quizPassingScore);
    const maxAttempts = quizMaxAttempts ? Number(quizMaxAttempts) : null;
    const timeSeconds = quizTimeMinutes ? Math.round(Number(quizTimeMinutes) * 60) : null;

    if (!title) { setFormValidation(t('quizzes.validationTitle')); return; }
    if (Number.isNaN(passing) || passing < 0 || passing > 100) { setFormValidation(t('quizzes.validationPassingScore')); return; }
    if (maxAttempts !== null && (Number.isNaN(maxAttempts) || maxAttempts < 1)) { setFormValidation(t('quizzes.validationMaxAttempts')); return; }

    if (editingQuiz) {
      setSavingQuiz(true);
      try {
        await api(`/quizzes/${encodeURIComponent(editingQuiz.id)}`, token, {
          method: 'PATCH',
          body: JSON.stringify({
            data: {
              title,
              description: quizDescription.trim() || null,
              subject_id: quizSubjectId || null,
              difficulty: quizDifficulty,
              passing_score: passing,
              max_attempts: maxAttempts,
              time_limit_seconds: timeSeconds && timeSeconds > 0 ? timeSeconds : null,
              is_mandatory: quizMandatory,
            },
          }),
        });
        setEditingQuiz(null);
        notify('success', t('toast.quizUpdated'));
        await onRefresh?.();
      } catch (error: any) {
        setFormError(error);
      } finally {
        setSavingQuiz(false);
      }
      return;
    }

    if (!questionsDraft.length) { setFormValidation(t('quizzes.validationQuestions')); return; }
    for (let i = 0; i < questionsDraft.length; i += 1) {
      const q = questionsDraft[i];
      if (!q.question_text.trim()) { setFormValidation(t('quizzes.validationQuestionText', { number: i + 1 })); return; }
      const pts = Number(q.points);
      if (Number.isNaN(pts) || pts <= 0) { setFormValidation(t('quizzes.validationPoints', { number: i + 1 })); return; }
      if (OBJECTIVE_QUIZ_TYPES.has(q.question_type)) {
        if (q.options.length < 2) { setFormValidation(t('quizzes.validationOptions', { number: i + 1 })); return; }
        for (let o = 0; o < q.options.length; o += 1) {
          if (!q.options[o].option_text.trim()) {
            setFormValidation(t('quizzes.validationOptionText', { number: i + 1, option: o + 1 }));
            return;
          }
        }
        if (!q.options.some((opt) => opt.is_correct)) {
          setFormValidation(t('quizzes.validationCorrectOption', { number: i + 1 }));
          return;
        }
      }
    }

    setSavingQuiz(true);
    try {
      await api('/quizzes', token, {
        method: 'POST',
        body: JSON.stringify({
          title,
          description: quizDescription.trim() || null,
          student_id: quizStudentId || null,
          subject_id: quizSubjectId || null,
          difficulty: quizDifficulty,
          passing_score: passing,
          max_attempts: maxAttempts,
          time_limit_seconds: timeSeconds && timeSeconds > 0 ? timeSeconds : null,
          is_mandatory: quizMandatory,
          questions: questionsDraft.map((q) => ({
            question_text: q.question_text.trim(),
            question_type: q.question_type,
            difficulty: quizDifficulty,
            points: Number(q.points) || 1,
            explanation: q.explanation.trim() || null,
            options: OBJECTIVE_QUIZ_TYPES.has(q.question_type)
              ? q.options.map((opt, idx) => ({
                  option_text: opt.option_text.trim(),
                  option_label: String.fromCharCode(65 + idx),
                  is_correct: Boolean(opt.is_correct),
                }))
              : [],
          })),
        }),
      });
      setCreatorOpen(false);
      notify('success', t('toast.quizCreated'));
      await onRefresh?.();
    } catch (error: any) {
      setFormError(error);
    } finally {
      setSavingQuiz(false);
    }
  }

  if (active) {
    const isPendingReview = Boolean(result?.pending_review || result?.passed === null);
    const resultPassed = Boolean(result) && !isPendingReview && isAttemptPassed(
      { ...result, status: result?.status ?? 'COMPLETED' },
      result?.passing_score ?? active?.passing_score,
    );
    const resultBadgeStatus: QuizCompletionStatus = isPendingReview
      ? 'PENDING_REVIEW'
      : resultPassed
        ? 'COMPLETED'
        : 'NOT_PASSED';
    const quizLockedByFullscreen = quizGuardEnabled
      && quizGuard.fullscreenSupported
      && !quizGuard.isFullscreen
      && !quizGuard.fullscreenBlocked;
    return (
      <div
        ref={quizShellRef}
        className={`quiz ${user.role === 'STUDENT' ? 'quiz-fullscreen-shell' : ''} ${quizGuard.isFullscreen ? 'is-fullscreen' : ''}`}
      >
        {quizGuardEnabled && (
          <>
            <div className="quiz-proctor-bar" role="region" aria-label={t('quizGuard.barLabel')}>
              <div className="quiz-proctor-meta">
                <ShieldCheck size={16} />
                <span>{t('quizGuard.activeStatus')}</span>
                <span className={`quiz-violation-pill ${quizGuard.violationCount > 0 ? 'has-violations' : 'zero'}`}>
                  {t('quizGuard.violationCount', { count: formatNumber(quizGuard.violationCount) })}
                </span>
              </div>
              <div className="record-actions">
                {quizGuard.fullscreenSupported ? (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void (quizGuard.isFullscreen ? quizGuard.exitFullscreen() : quizGuard.enterFullscreen())}
                  >
                    {quizGuard.isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                    {' '}
                    {quizGuard.isFullscreen ? t('quizGuard.exitFullscreen') : t('quizGuard.enterFullscreen')}
                  </button>
                ) : (
                  <span className="muted">{t('quizGuard.fullscreenUnsupported')}</span>
                )}
              </div>
            </div>
            {quizGuard.fullscreenBlocked && (
              <div className="quiz-proctor-warning warning" role="status">
                <AlertTriangle size={16} />
                <span>{t('quizGuard.fullscreenBlocked')}</span>
              </div>
            )}
            {quizGuard.lastViolation && (
              <div className="quiz-proctor-warning" role="alert">
                <AlertTriangle size={16} />
                <span>{t(`quizGuard.violation.${quizGuard.lastViolation.type}`)}</span>
              </div>
            )}
          </>
        )}
        <div className="panel-head">
          <div><p className="eyebrow">{t('quizzes.assessment')}</p><h2>{active.title}</h2></div>
          <span className="pill">{t('quizzes.questions', { count: formatNumber(active.questions.length) })}</span>
        </div>
        {Boolean(panelError) && (
          <div className="error form-error" role="alert">
            <span>{localizedApiMessage(panelError, t)}</span>
            <ApiErrorDetails error={panelError} t={t} />
          </div>
        )}
        <div className="quiz-content-wrap">
          <div
            className={`quiz-content-body ${quizLockedByFullscreen ? 'quiz-content-blurred' : ''}`}
            aria-hidden={quizLockedByFullscreen || undefined}
          >
            {active.questions.map((question: any, index: number) => (
              <div className="question" key={question.id}>
                <b>{t('quizzes.question', { number: index + 1, text: question.question_text })}</b>
                {question.options?.length ? question.options.map((option: any) => (
                  <label className="option" key={option.id}>
                    <input
                      type="radio"
                      name={question.id}
                      disabled={Boolean(result) || quizLockedByFullscreen}
                      checked={answers[question.id]?.selected_option_id === option.id}
                      onChange={() => setAnswers({ ...answers, [question.id]: { selected_option_id: option.id } })}
                    />
                    {option.option_label ? `${option.option_label}. ` : ''}{option.option_text}
                  </label>
                )) : (
                  <textarea
                    disabled={Boolean(result) || quizLockedByFullscreen}
                    placeholder={t('quizzes.answerPlaceholder')}
                    value={answers[question.id]?.answer_text || ''}
                    onChange={(event) => setAnswers({ ...answers, [question.id]: { answer_text: event.target.value } })}
                  />
                )}
              </div>
            ))}
            {result ? (
              <div className={`result ${isPendingReview ? 'quiz-result-pending' : ''}`}>
                <CheckCircle2 size={20} />
                <div>
                  <b>{t('quizzes.resultScore', { score: formatNumber(result.score) })}</b>
                  {renderQuizStatusBadge(resultBadgeStatus, t)}
                  <small>
                    {t('quizzes.correctSummary', { correct: result.correct_count ?? 0, total: result.total_count ?? active.questions.length })}
                  </small>
                  <span>
                    {isPendingReview
                      ? `${t('quizzes.pendingReview')}: ${result.note || t('quizzes.pendingReviewNote')}`
                      : resultPassed
                        ? t('quizzes.passed')
                        : t('quizzes.notPassed')}
                  </span>
                </div>
                <button className="secondary" type="button" onClick={exitActiveQuiz}>{t('quizzes.back')}</button>
              </div>
            ) : (
              <div className="quiz-actions-row">
                <button className="primary" type="button" disabled={busy || quizLockedByFullscreen} onClick={submit}>{t('quizzes.submit')}</button>
                <button className="secondary" type="button" disabled={busy || quizLockedByFullscreen} onClick={exitActiveQuiz}>{t('quizzes.back')}</button>
              </div>
            )}
          </div>
          {quizLockedByFullscreen && (
            <div className="quiz-lock-overlay" role="dialog" aria-modal="false" aria-label={t('quizGuard.lockedTitle')}>
              <div className="quiz-lock-card">
                <ShieldCheck size={24} />
                <h3>{t('quizGuard.lockedTitle')}</h3>
                <p className="muted">{t('quizGuard.lockedBody')}</p>
                <div className="record-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => void quizGuard.enterFullscreen()}
                  >
                    <Maximize2 size={15} /> {t('quizGuard.resumeFullscreen')}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={exitActiveQuiz}
                  >
                    {t('quizzes.back')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const activeQuizzes = quizzes.filter((quiz: any) => quiz.is_active !== false && quiz.is_active !== 0);

  return (
    <div className="quiz-workspace">
      {isGuardian && (
        <div className="quiz-toolbar">
          <button className="primary" type="button" onClick={openCreator}>
            <Plus size={16} /> {t('quizzes.create')}
          </button>
        </div>
      )}

      {Boolean(panelError) && (
        <div className="error form-error" role="alert">
          <span>{localizedApiMessage(panelError, t)}</span>
          <ApiErrorDetails error={panelError} t={t} />
        </div>
      )}

      {(creatorOpen || editingQuiz) && isGuardian && (
        <form className="quiz-builder" onSubmit={saveQuiz}>
          <div className="panel-head">
            <h3>{editingQuiz ? t('quizzes.editTitle') : t('quizzes.createTitle')}</h3>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('common.close')}
              onClick={() => { setCreatorOpen(false); setEditingQuiz(null); }}
            >
              <X size={16} />
            </button>
          </div>

          <div className="quiz-meta-grid">
            <label>
              {t('common.title')}
              <input value={quizTitle} onChange={(e) => setQuizTitle(e.target.value)} />
            </label>
            <label>
              {t('quizzes.difficulty')}
              <select value={quizDifficulty} onChange={(e) => setQuizDifficulty(e.target.value)}>
                <option value="EASY">{statusText('EASY', t) || 'EASY'}</option>
                <option value="MEDIUM">{statusText('MEDIUM', t) || 'MEDIUM'}</option>
                <option value="HARD">{statusText('HARD', t) || 'HARD'}</option>
              </select>
            </label>
            {!editingQuiz && students.length > 0 && (
              <label>
                {t('quizzes.student')}
                <select value={quizStudentId} onChange={(e) => { setQuizStudentId(e.target.value); setQuizSubjectId(''); }}>
                  <option value="">{t('common.select')}</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                </select>
              </label>
            )}
            {subjects.length > 0 && (
              <label>
                {t('quizzes.subject')}
                <select value={quizSubjectId} onChange={(e) => setQuizSubjectId(e.target.value)}>
                  <option value="">{t('common.none')}</option>
                  {filteredSubjects.map((sub) => <option key={sub.id} value={sub.id}>{sub.name}</option>)}
                </select>
              </label>
            )}
            <label>
              {t('quizzes.passingScore')}
              <input type="number" min={0} max={100} value={quizPassingScore} onChange={(e) => setQuizPassingScore(e.target.value)} />
            </label>
            <label>
              {t('quizzes.maxAttempts')}
              <input type="number" min={1} value={quizMaxAttempts} onChange={(e) => setQuizMaxAttempts(e.target.value)} />
            </label>
            <label>
              {t('quizzes.timeLimitMinutes')}
              <input type="number" min={1} value={quizTimeMinutes} onChange={(e) => setQuizTimeMinutes(e.target.value)} />
            </label>
          </div>

          <label>
            {t('quizzes.description')}
            <textarea value={quizDescription} onChange={(e) => setQuizDescription(e.target.value)} />
          </label>

          <label className="camera-choice">
            <input type="checkbox" checked={quizMandatory} onChange={(e) => setQuizMandatory(e.target.checked)} />
            <span>{t('quizzes.mandatory')}</span>
          </label>

          {!editingQuiz && (
            <section className="quiz-ai-draft-box" aria-label={t('quizzes.aiDraftTitle')}>
              <div className="panel-head">
                <div>
                  <h4><Sparkles size={15} /> {t('quizzes.aiDraftTitle')}</h4>
                  <p className="muted">{t('quizzes.aiDraftHint')}</p>
                </div>
                <button
                  type="button"
                  className="secondary"
                  disabled={generatingDraft || savingQuiz}
                  onClick={() => void generateAiDraft()}
                >
                  <Sparkles size={15} /> {generatingDraft ? t('quizzes.aiGenerating') : t('quizzes.aiGenerateDraft')}
                </button>
              </div>
              <div className="quiz-meta-grid">
                <label>
                  {t('quizzes.aiTopic')}
                  <input
                    value={aiTopic}
                    maxLength={255}
                    placeholder={t('quizzes.aiTopicPlaceholder')}
                    onChange={(e) => setAiTopic(e.target.value)}
                  />
                </label>
                <label>
                  {t('quizzes.aiQuestionCount')}
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={aiQuestionCount}
                    onChange={(e) => setAiQuestionCount(e.target.value)}
                  />
                </label>
                <label>
                  {t('quizzes.aiLanguage')}
                  <select value={aiLanguage} onChange={(e) => setAiLanguage(e.target.value === 'en' ? 'en' : 'vi')}>
                    <option value="vi">{t('quizzes.aiLangVi')}</option>
                    <option value="en">{t('quizzes.aiLangEn')}</option>
                  </select>
                </label>
              </div>
              {draftValidation && <p className="error" role="alert">{draftValidation}</p>}
              {Boolean(draftError) && (
                <div className="error form-error" role="alert">
                  <span>{localizedApiMessage(draftError, t)}</span>
                  <ApiErrorDetails error={draftError} t={t} />
                </div>
              )}
              {draftNotice && <p className="muted">{draftNotice}</p>}
            </section>
          )}

          {!editingQuiz && (
            <div className="quiz-questions-builder">
              <div className="panel-head">
                <h4>{t('quizzes.questions', { count: formatNumber(questionsDraft.length) })}</h4>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setQuestionsDraft([...questionsDraft, emptyQuestionDraft()])}
                >
                  <Plus size={15} /> {t('quizzes.addQuestion')}
                </button>
              </div>
              {questionsDraft.map((q, qIdx) => {
                const isObjective = OBJECTIVE_QUIZ_TYPES.has(q.question_type);
                return (
                  <div className="quiz-question-card" key={qIdx}>
                    <div className="panel-head">
                      <b>#{qIdx + 1}</b>
                      {questionsDraft.length > 1 && (
                        <button
                          type="button"
                          className="icon-btn danger"
                          aria-label={t('quizzes.removeQuestion')}
                          onClick={() => setQuestionsDraft(questionsDraft.filter((_, i) => i !== qIdx))}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                    <div className="quiz-meta-grid">
                      <label>
                        {t('quizzes.questionText')}
                        <input
                          value={q.question_text}
                          onChange={(e) => {
                            const next = [...questionsDraft];
                            next[qIdx] = { ...q, question_text: e.target.value };
                            setQuestionsDraft(next);
                          }}
                        />
                      </label>
                      <label>
                        {t('quizzes.questionType')}
                        <select
                          value={q.question_type}
                          onChange={(e) => {
                            const next = [...questionsDraft];
                            next[qIdx] = { ...q, question_type: e.target.value };
                            setQuestionsDraft(next);
                          }}
                        >
                          {ALL_QUIZ_TYPES.map((qt) => (
                            <option key={qt} value={qt}>{t(`quizzes.type.${qt}`)}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {t('quizzes.points')}
                        <input
                          type="number"
                          min={0.5}
                          step="0.5"
                          value={q.points}
                          onChange={(e) => {
                            const next = [...questionsDraft];
                            next[qIdx] = { ...q, points: e.target.value };
                            setQuestionsDraft(next);
                          }}
                        />
                      </label>
                    </div>
                    {isObjective ? (
                      <div className="quiz-options-builder">
                        <div className="panel-head">
                          <small>{t('quizzes.options')}</small>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => {
                              const next = [...questionsDraft];
                              next[qIdx] = { ...q, options: [...q.options, { option_text: '', is_correct: false }] };
                              setQuestionsDraft(next);
                            }}
                          >
                            <Plus size={14} /> {t('quizzes.addOption')}
                          </button>
                        </div>
                        {q.options.map((opt, oIdx) => (
                          <div className="quiz-option-row" key={oIdx}>
                            <input
                              placeholder={`${t('quizzes.optionText')} ${String.fromCharCode(65 + oIdx)}`}
                              value={opt.option_text}
                              onChange={(e) => {
                                const next = [...questionsDraft];
                                const opts = [...q.options];
                                opts[oIdx] = { ...opt, option_text: e.target.value };
                                next[qIdx] = { ...q, options: opts };
                                setQuestionsDraft(next);
                              }}
                            />
                            <label className="camera-choice">
                              <input
                                type="checkbox"
                                checked={opt.is_correct}
                                onChange={(e) => {
                                  const next = [...questionsDraft];
                                  const opts = [...q.options];
                                  opts[oIdx] = { ...opt, is_correct: e.target.checked };
                                  next[qIdx] = { ...q, options: opts };
                                  setQuestionsDraft(next);
                                }}
                              />
                              <span>{t('quizzes.correctOption')}</span>
                            </label>
                            {q.options.length > 2 && (
                              <button
                                type="button"
                                className="icon-btn danger"
                                aria-label={t('quizzes.removeOption')}
                                onClick={() => {
                                  const next = [...questionsDraft];
                                  next[qIdx] = { ...q, options: q.options.filter((_, idx) => idx !== oIdx) };
                                  setQuestionsDraft(next);
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="muted quiz-free-note">{t('quizzes.freeResponseNote')}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {formValidation && <div className="error form-error" role="alert"><span>{formValidation}</span></div>}
          {Boolean(formError) && (
            <div className="error form-error" role="alert">
              <span>{localizedApiMessage(formError, t)}</span>
              <ApiErrorDetails error={formError} t={t} />
            </div>
          )}
          <div className="quiz-actions-row">
            <button className="primary" type="submit" disabled={savingQuiz}>
              {savingQuiz ? t('common.saving') : t('common.save')}
            </button>
            <button
              className="secondary"
              type="button"
              onClick={() => { setCreatorOpen(false); setEditingQuiz(null); }}
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      )}

      {attemptsQuiz && isGuardian && (
        <div className="quiz-attempts-panel">
          <div className="panel-head">
            <h3>{t('quizzes.attemptsTitle', { title: attemptsQuiz.title })}</h3>
            <button type="button" className="icon-btn" aria-label={t('common.close')} onClick={() => setAttemptsQuiz(null)}>
              <X size={16} />
            </button>
          </div>
          {attemptsLoading && <p className="muted">{t('common.loading')}</p>}
          {Boolean(attemptsError) && (
            <div className="error form-error" role="alert">
              <span>{localizedApiMessage(attemptsError, t)}</span>
              <ApiErrorDetails error={attemptsError} t={t} />
            </div>
          )}
          {!attemptsLoading && !attemptsError && !attemptsList.length && (
            <p className="muted">{t('quizzes.noAttempts')}</p>
          )}
          {!attemptsLoading && attemptsList.map((item) => {
            const attemptStatus = resolveAttemptCompletionStatus(item, attemptsQuiz?.passing_score);
            return (
              <div className="record" key={item.id}>
                <UserRound />
                <div>
                  <b>{item.student_name || item.student_username || item.student_id} · {t('quizzes.attemptNumber', { number: item.attempt_number })}</b>
                  <small>
                    {t('quizzes.scoreSummary', {
                      score: formatNumber(item.score ?? 0),
                      correct: item.correct_count ?? 0,
                      total: item.total_count ?? 0,
                    })}
                    {item.completed_at ? ` · ${formatDateTime(item.completed_at)}` : ''}
                  </small>
                </div>
                {renderQuizStatusBadge(attemptStatus, t)}
              </div>
            );
          })}
        </div>
      )}

      {activeQuizzes.map((quiz: any) => {
        const completionStatus = resolveQuizCompletionStatus(quiz);
        return (
          <article
            className={`record quiz-record${completionStatus === 'COMPLETED' ? ' quiz-record-completed' : ''}`}
            key={quiz.id}
          >
            <Brain />
            <div>
              <b>{quiz.title}</b>
              <small>
                {quiz.description || t('quizzes.summary', { count: quiz.question_count ?? 0, score: quiz.passing_score ?? 70 })}
                {quiz.best_score != null ? ` · ${t('quizzes.bestScore', { score: formatNumber(quiz.best_score) })}` : ''}
              </small>
            </div>
            {renderQuizStatusBadge(completionStatus, t)}
            <span className="pill">{statusText(quiz.difficulty, t) || t('quizzes.assessment')}</span>
            {user.role === 'STUDENT' && (
              <button className="primary" type="button" disabled={busy} onClick={() => begin(quiz.id)}>
                {t('quizzes.start')}
              </button>
            )}
            {isGuardian && (
              <div className="record-actions">
                <button className="secondary" type="button" onClick={() => void viewAttempts(quiz)}>
                  {t('quizzes.viewAttempts')}
                </button>
                <button className="icon-btn" type="button" aria-label={t('common.edit')} onClick={() => openEditor(quiz)}>
                  <Pencil size={15} />
                </button>
                <button className="icon-btn danger" type="button" aria-label={t('quizzes.archive')} onClick={() => void archiveQuiz(quiz)}>
                  <Trash2 size={15} />
                </button>
              </div>
            )}
          </article>
        );
      })}

      {!activeQuizzes.length && (
        <Empty
          icon={Brain}
          title={t('quizzes.publishedTitle')}
          body={isGuardian ? t('quizzes.emptyGuardian') : t('quizzes.publishedBody')}
        />
      )}
    </div>
  );
}

function AnalyticsWorkspace({
  token, user, students, selectedStudentId, onSelectStudent, refreshKey,
}: {
  token: string;
  user: User;
  students: any[];
  selectedStudentId: string;
  onSelectStudent: (studentId: string) => void;
  refreshKey: number;
}) {
  const { t, formatNumber, formatDate, formatDateTime } = useI18n();
  const [days, setDays] = useState(14);
  const [analytics, setAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ days: String(days) });
    if (user.role === 'GUARDIAN' && selectedStudentId) {
      params.set('student_id', selectedStudentId);
    }
    api(`/analytics?${params.toString()}`, token)
      .then((res) => { if (!cancelled) setAnalytics(res); })
      .catch((err) => { if (!cancelled) { setAnalytics(null); setError(err); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token, user.role, selectedStudentId, days, refreshKey, reloadNonce]);

  const summary = analytics?.summary || {};
  const breakdown: any[] = Array.isArray(analytics?.daily_breakdown) ? analytics.daily_breakdown : [];
  const dailyReports: any[] = Array.isArray(analytics?.daily_reports) ? analytics.daily_reports : [];
  const recentAttempts: any[] = Array.isArray(analytics?.recent_quiz_attempts) ? analytics.recent_quiz_attempts : [];
  const maxDailyStudy = Math.max(1, ...breakdown.map((row) => Number(row.valid_study_seconds || row.total_study_seconds || 0)));
  const isEmpty = !loading && !error && analytics
    && !summary.total_sessions
    && !summary.total_tasks
    && !summary.total_quiz_attempts
    && !breakdown.length
    && !dailyReports.length;

  return (
    <div className="analytics-workspace">
      <div className="analytics-toolbar">
        <p className="muted">{t('analytics.subtitle')}</p>
        <div className="schedule-filters">
          {user.role === 'GUARDIAN' && (
            <label className="schedule-filter-field">
              <span>{t('tasks.student')}</span>
              <select
                aria-label={t('tasks.student')}
                value={selectedStudentId}
                onChange={(e) => onSelectStudent(e.target.value)}
              >
                <option value="">{t('analytics.allStudents')}</option>
                {students.map((student) => (
                  <option key={student.id} value={student.id}>{student.full_name}</option>
                ))}
              </select>
            </label>
          )}
          <label className="schedule-filter-field">
            <span>{t('analytics.periodDays')}</span>
            <select
              aria-label={t('analytics.periodDays')}
              value={String(days)}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value="7">{t('analytics.daysOption', { days: 7 })}</option>
              <option value="14">{t('analytics.daysOption', { days: 14 })}</option>
              <option value="30">{t('analytics.daysOption', { days: 30 })}</option>
            </select>
          </label>
        </div>
      </div>

      {loading && <div className="skeleton"><div className="skeleton-line" /><div className="skeleton-line" /></div>}

      {Boolean(error) && (
        <div className="analytics-error-box">
          <div className="error form-error" role="alert">
            <span>{localizedApiMessage(error, t)}</span>
            <ApiErrorDetails error={error} t={t} />
          </div>
          <button className="secondary" type="button" onClick={() => setReloadNonce((n) => n + 1)}>
            {t('analytics.retry')}
          </button>
        </div>
      )}

      {isEmpty && (
        <Empty
          icon={ChartNoAxesCombined}
          title={t('analytics.emptyTitle')}
          body={t('analytics.emptyBody')}
        />
      )}

      {!loading && !error && analytics && !isEmpty && (
        <>
          <div className="analytics-kpis">
            <article className="analytics-kpi">
              <div className="analytics-kpi-head">
                <Clock3 size={18} />
                <span>{t('analytics.studyDuration')}</span>
              </div>
              <strong>{elapsedLabel(Number(summary.valid_study_seconds || 0))}</strong>
              <small>
                {t('analytics.studyMeta', {
                  completed: formatNumber(summary.completed_sessions || 0),
                  total: formatNumber(summary.total_sessions || 0),
                  breakTime: elapsedLabel(Number(summary.break_seconds || 0)),
                })}
              </small>
            </article>

            <article className="analytics-kpi">
              <div className="analytics-kpi-head">
                <ClipboardCheck size={18} />
                <span>{t('analytics.taskCompletion')}</span>
              </div>
              <strong>{formatNumber(summary.task_completion_rate ?? 0)}%</strong>
              <small>
                {t('analytics.taskMeta', {
                  completed: formatNumber(summary.completed_tasks || 0),
                  total: formatNumber(summary.total_tasks || 0),
                  inProgress: formatNumber(summary.in_progress_tasks || 0),
                  todo: formatNumber(summary.todo_tasks || 0),
                })}
              </small>
            </article>

            <article className="analytics-kpi">
              <div className="analytics-kpi-head">
                <Brain size={18} />
                <span>{t('analytics.avgQuizScore')}</span>
              </div>
              <strong>
                {summary.average_quiz_score !== null && summary.average_quiz_score !== undefined
                  ? `${formatNumber(summary.average_quiz_score)}%`
                  : t('analytics.noScore')}
              </strong>
              <small>
                {t('analytics.quizMeta', {
                  completed: formatNumber(summary.completed_quiz_attempts || 0),
                  total: formatNumber(summary.total_quiz_attempts || 0),
                })}
              </small>
            </article>

            <article className="analytics-kpi">
              <div className="analytics-kpi-head">
                <ChartNoAxesCombined size={18} />
                <span>{t('analytics.activeDays')}</span>
              </div>
              <strong>{formatNumber(breakdown.length)}</strong>
              <small>{t('analytics.activeDaysMeta', { reports: formatNumber(dailyReports.length) })}</small>
            </article>
          </div>

          {breakdown.length > 0 && (
            <section className="analytics-section">
              <h3>{t('analytics.dailyBreakdown')}</h3>
              <div className="analytics-table-wrap">
                <table className="analytics-table">
                  <thead>
                    <tr>
                      <th>{t('analytics.date')}</th>
                      <th>{t('analytics.studyTime')}</th>
                      <th>{t('analytics.sessionsCount')}</th>
                      <th>{t('analytics.completedTasksCount')}</th>
                      <th>{t('analytics.quizAttemptsCount')}</th>
                      <th>{t('analytics.avgScoreCol')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.map((row) => {
                      const studySecs = Number(row.valid_study_seconds || row.total_study_seconds || 0);
                      const pct = Math.min(100, Math.round((studySecs / maxDailyStudy) * 100));
                      return (
                        <tr key={row.date}>
                          <td>{formatDate(row.date)}</td>
                          <td>
                            <div className="analytics-bar-cell">
                              <span>{elapsedLabel(studySecs)}</span>
                              <div className="analytics-bar" aria-hidden="true">
                                <div style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          </td>
                          <td>{formatNumber(row.sessions_count || 0)}</td>
                          <td>{formatNumber(row.completed_tasks || 0)}</td>
                          <td>{formatNumber(row.quiz_attempts_count || 0)}</td>
                          <td>
                            {row.average_quiz_score !== null && row.average_quiz_score !== undefined
                              ? `${formatNumber(row.average_quiz_score)}%`
                              : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="analytics-section">
            <h3>{t('analytics.recentQuizzes')}</h3>
            {recentAttempts.length ? recentAttempts.map((item) => (
              <div className="record" key={item.id}>
                <Brain />
                <div>
                  <b>{item.quiz_title || t('quizzes.assessment')} · {t('quizzes.attemptNumber', { number: item.attempt_number })}</b>
                  <small>
                    {t('quizzes.scoreSummary', {
                      score: formatNumber(item.score ?? 0),
                      correct: item.correct_count ?? 0,
                      total: item.total_count ?? 0,
                    })}
                    {item.completed_at ? ` · ${formatDateTime(item.completed_at)}` : ''}
                  </small>
                </div>
                <span className="pill">{statusText(item.status, t) || item.status}</span>
              </div>
            )) : <p className="muted">{t('analytics.noRecentQuizzes')}</p>}
          </section>
        </>
      )}
    </div>
  );
}

function ScheduleWorkspace({
  token, user, students, search, confirm, selectedStudentId, onSelectStudent, refreshKey, onEditSchedule,
}: {
  token: string;
  user: User;
  students: any[];
  search: string;
  confirm: (message: string, title?: string) => Promise<boolean>;
  selectedStudentId: string;
  onSelectStudent: (id: string) => void;
  refreshKey: number;
  onEditSchedule: (schedule: any) => Promise<void>;
}) {
  const { t, formatDate, formatTime } = useI18n();
  const { notify } = useNotifications();
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('week');
  const [anchorDate, setAnchorDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [viewData, setViewData] = useState<any>(null);
  const [viewLoading, setViewLoading] = useState(true);
  const [viewError, setViewError] = useState<unknown>(null);

  const [timetableText, setTimetableText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [parseErrors, setParseErrors] = useState<any[]>([]);
  const [parseNotice, setParseNotice] = useState('');
  const [importBusy, setImportBusy] = useState<'text' | 'file' | 'import' | ''>('');
  const [importValidation, setImportValidation] = useState('');
  const [importError, setImportError] = useState<unknown>(null);
  const [exportBusy, setExportBusy] = useState<'csv' | 'ics' | ''>('');
  const [exportError, setExportError] = useState<unknown>(null);
  const [selectedScheduleIds, setSelectedScheduleIds] = useState<string[]>([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function exportSchedules(format: 'csv' | 'ics') {
    const effectiveStudentId = user.role === 'GUARDIAN' ? (selectedStudentId || students[0]?.id || '') : '';
    if (user.role === 'GUARDIAN' && !effectiveStudentId) {
      setImportValidation('settings.noStudents');
      return;
    }
    setExportBusy(format);
    setExportError(null);
    try {
      const params = new URLSearchParams({ format, date: anchorDate, view: viewMode });
      if (user.role === 'GUARDIAN' && effectiveStudentId) params.set('student_id', effectiveStudentId);
      const { blob, filename } = await apiDownload(
        `/schedules/export?${params.toString()}`,
        token,
        `schedules-${anchorDate}.${format}`,
      );
      triggerBlobDownload(blob, filename);
      notify('success', t('schedules.exportedSuccess'));
    } catch (e) {
      setExportError(e);
    } finally {
      setExportBusy('');
    }
  }

  async function fetchScheduleView(date = anchorDate, view = viewMode, studentId = selectedStudentId) {
    if (user.role === 'GUARDIAN' && !students.length) {
      setViewData({ rows: [], count: 0 });
      setViewError(null);
      setViewLoading(false);
      return;
    }
    const effectiveStudentId = user.role === 'GUARDIAN' ? (studentId || students[0]?.id || '') : '';
    if (user.role === 'GUARDIAN' && !effectiveStudentId) {
      setViewData({ rows: [], count: 0 });
      setViewError(null);
      setViewLoading(false);
      return;
    }
    setViewLoading(true);
    setViewError(null);
    try {
      const params = new URLSearchParams({ date, view });
      if (user.role === 'GUARDIAN' && effectiveStudentId) params.set('student_id', effectiveStudentId);
      const response = await api(`/schedules/view?${params.toString()}`, token);
      setViewData(response);
      setSelectedScheduleIds([]);
    } catch (e) {
      setViewData(null);
      setViewError(e);
    } finally {
      setViewLoading(false);
    }
  }

  useEffect(() => {
    if (user.role === 'GUARDIAN' && students.length > 0 && !selectedStudentId) {
      onSelectStudent(students[0].id);
      return;
    }
    void fetchScheduleView(anchorDate, viewMode, selectedStudentId);
  }, [token, anchorDate, viewMode, selectedStudentId, students, refreshKey]);

  async function archiveSchedule(schedule: any) {
    if (!await confirm(t('schedules.archiveConfirm'), t('schedules.archiveTitle'))) return;
    try {
      await api(`/schedules/${encodeURIComponent(schedule.id)}`, token, { method: 'DELETE' });
      setSelectedScheduleIds((prev) => prev.filter((id) => id !== schedule.id));
      notify('success', t('schedules.archivedSuccess'));
      await fetchScheduleView();
    } catch (e) {
      setViewError(e);
    }
  }

  async function bulkArchiveSchedules() {
    if (!selectedScheduleIds.length) return;
    if (!await confirm(`Bạn có chắc chắn muốn xóa nhanh ${selectedScheduleIds.length} lịch học đã chọn không?`, 'Xóa nhiều lịch học')) return;
    setBulkDeleting(true);
    try {
      const results = await Promise.allSettled(
        selectedScheduleIds.map((id) => api(`/schedules/${encodeURIComponent(id)}`, token, { method: 'DELETE' })),
      );
      const deletedCount = results.filter((r) => r.status === 'fulfilled').length;
      setSelectedScheduleIds([]);
      if (deletedCount > 0) notify('success', `Đã xóa ${deletedCount} lịch học.`);
      if (deletedCount < results.length) notify('warning', `${results.length - deletedCount} lịch học không thể xóa.`);
      await fetchScheduleView();
    } catch (e) {
      setViewError(e);
    } finally {
      setBulkDeleting(false);
    }
  }

  async function previewTextTimetable() {
    setImportValidation('');
    setImportError(null);
    setParseNotice('');
    if (!timetableText.trim()) {
      setImportValidation('timetable.textRequired');
      return;
    }
    const effectiveStudentId = user.role === 'GUARDIAN' ? (selectedStudentId || students[0]?.id || '') : '';
    if (user.role === 'GUARDIAN' && !effectiveStudentId) {
      setImportValidation('settings.noStudents');
      return;
    }
    setImportBusy('text');
    try {
      const result = await api('/timetable/parse-text', token, {
        method: 'POST',
        body: JSON.stringify({
          text: timetableText,
          student_id: user.role === 'GUARDIAN' ? (effectiveStudentId || null) : null,
        }),
      });
      setPreviewRows(Array.isArray(result?.rows) ? result.rows : []);
      setParseErrors(Array.isArray(result?.errors) ? result.errors : []);
      setParseNotice(t('timetable.previewReady'));
      notify('info', t('timetable.previewReady'));
    } catch (e) {
      setImportError(e);
    } finally {
      setImportBusy('');
    }
  }

  async function previewFileTimetable() {
    setImportValidation('');
    setImportError(null);
    setParseNotice('');
    if (!selectedFile) {
      setImportValidation('timetable.fileRequired');
      return;
    }
    const effectiveStudentId = user.role === 'GUARDIAN' ? (selectedStudentId || students[0]?.id || '') : '';
    if (user.role === 'GUARDIAN' && !effectiveStudentId) {
      setImportValidation('settings.noStudents');
      return;
    }
    setImportBusy('file');
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      const query = user.role === 'GUARDIAN' && effectiveStudentId
        ? `?student_id=${encodeURIComponent(effectiveStudentId)}`
        : '';
      const result = await api(`/timetable/parse-file${query}`, token, {
        method: 'POST',
        body: formData,
      });
      setPreviewRows(Array.isArray(result?.rows) ? result.rows : []);
      setParseErrors(Array.isArray(result?.errors) ? result.errors : []);
      setParseNotice(t('timetable.previewReady'));
      notify('info', t('timetable.previewReady'));
    } catch (e) {
      setImportError(e);
    } finally {
      setImportBusy('');
    }
  }

  async function confirmTimetableImport() {
    setImportValidation('');
    setImportError(null);
    const readyRows = previewRows.filter((row) => row.status !== 'duplicate');
    if (!readyRows.length) {
      setImportValidation('timetable.noReadyRows');
      return;
    }
    const effectiveStudentId = user.role === 'GUARDIAN' ? (selectedStudentId || students[0]?.id || '') : '';
    if (user.role === 'GUARDIAN' && !effectiveStudentId) {
      setImportValidation('settings.noStudents');
      return;
    }
    setImportBusy('import');
    try {
      const result = await api('/timetable/import', token, {
        method: 'POST',
        body: JSON.stringify({
          student_id: user.role === 'GUARDIAN' ? (effectiveStudentId || null) : null,
          rows: readyRows,
        }),
      });
      const message = t('timetable.imported', {
        created: result?.created ?? 0,
        skipped: result?.skipped ?? 0,
      });
      notify('success', message);
      setParseNotice(message);
      setPreviewRows([]);
      setParseErrors(Array.isArray(result?.errors) ? result.errors : []);
      setTimetableText('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await fetchScheduleView();
    } catch (e) {
      setImportError(e);
    } finally {
      setImportBusy('');
    }
  }

  const rawRows = Array.isArray(viewData?.rows) ? viewData.rows : [];
  const filteredRows = search
    ? rawRows.filter((row: any) => JSON.stringify(row).toLowerCase().includes(search.toLowerCase()))
    : rawRows;
  const readyCount = previewRows.filter((row) => row.status !== 'duplicate').length;
  const duplicateCount = previewRows.filter((row) => row.status === 'duplicate').length;

  function importErrorMessage(err: unknown) {
    if (err instanceof ApiError && err.status === 415 && err.code === 'UNKNOWN') {
      return t('errors.FILE_TYPE_NOT_ALLOWED');
    }
    return localizedApiMessage(err, t);
  }

  return (
    <div className="schedule-workspace">
      <div className="schedule-toolbar">
        <div className="schedule-views" role="group" aria-label={t('schedules.title')}>
          {(['day', 'week', 'month'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={viewMode === mode ? 'preference-choice selected' : 'preference-choice'}
              aria-pressed={viewMode === mode}
              onClick={() => setViewMode(mode)}
            >
              {t(`timetable.view.${mode}`)}
            </button>
          ))}
        </div>
        <div className="schedule-filters">
          <label className="schedule-filter-field">
            <span>{t('schedules.date')}</span>
            <input
              type="date"
              aria-label={t('schedules.date')}
              value={anchorDate}
              onChange={(event) => setAnchorDate(event.target.value)}
            />
          </label>
          {user.role === 'GUARDIAN' && students.length > 0 && (
            <label className="schedule-filter-field">
              <span>{t('timetable.selectStudent')}</span>
              <select
                aria-label={t('timetable.selectStudent')}
                value={selectedStudentId}
                onChange={(event) => onSelectStudent(event.target.value)}
              >
                <option value="">{t('common.select')}</option>
                {students.map((student) => (
                  <option key={student.id} value={student.id}>{student.full_name}</option>
                ))}
              </select>
            </label>
          )}
          <div className="schedule-export-actions">
            <button
              type="button"
              className="secondary"
              disabled={Boolean(exportBusy) || (user.role === 'GUARDIAN' && !students.length)}
              onClick={() => void exportSchedules('csv')}
            >
              <Download size={15} /> {exportBusy === 'csv' ? t('schedules.exporting') : t('schedules.exportCsv')}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={Boolean(exportBusy) || (user.role === 'GUARDIAN' && !students.length)}
              onClick={() => void exportSchedules('ics')}
            >
              <Download size={15} /> {exportBusy === 'ics' ? t('schedules.exporting') : t('schedules.exportIcs')}
            </button>
          </div>
        </div>
      </div>

      {Boolean(exportError) && (
        <div className="error form-error" role="alert">
          <span>{localizedApiMessage(exportError, t)}</span>
          <ApiErrorDetails error={exportError} t={t} />
        </div>
      )}

      {viewData?.start && viewData?.end && !viewLoading && !viewError && (
        <p className="muted schedule-range">{t('schedules.range', { start: viewData.start, end: viewData.end })}</p>
      )}

      {Boolean(viewError) && (
        <div className="error form-error" role="alert">
          <span>{localizedApiMessage(viewError, t)}</span>
          <ApiErrorDetails error={viewError} t={t} />
        </div>
      )}

      {viewLoading ? (
        <RecordsSkeleton />
      ) : viewError ? null : user.role === 'GUARDIAN' && !students.length ? (
        <Empty
          icon={UserRound}
          title={t('settings.noStudents')}
          body={t('settings.noStudentsBody')}
        />
      ) : filteredRows.length ? (
        <div className="schedule-list">
          {user.role === 'GUARDIAN' && (
            <div className="record-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '8px' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0 }}>
                <input
                  type="checkbox"
                  checked={filteredRows.length > 0 && filteredRows.every((r: any) => selectedScheduleIds.includes(r.id))}
                  onChange={(event) => {
                    setSelectedScheduleIds(event.target.checked ? filteredRows.map((r: any) => r.id) : []);
                  }}
                />
                <span>Chọn tất cả ({filteredRows.length})</span>
              </label>
              <button
                type="button"
                className="secondary"
                style={{ color: '#dc2626', borderColor: '#fca5a5' }}
                disabled={!selectedScheduleIds.length || bulkDeleting}
                onClick={() => void bulkArchiveSchedules()}
              >
                <Trash2 size={15} /> {bulkDeleting ? 'Đang xóa...' : `Xóa nhanh (${selectedScheduleIds.length})`}
              </button>
            </div>
          )}
          {filteredRows.map((item: any) => (
            <article className="record schedule-record" key={item.id}>
              {user.role === 'GUARDIAN' && (
                <input
                  type="checkbox"
                  aria-label={`Chọn lịch học ${item.title}`}
                  checked={selectedScheduleIds.includes(item.id)}
                  onChange={(event) => {
                    setSelectedScheduleIds((prev) => event.target.checked
                      ? (prev.includes(item.id) ? prev : [...prev, item.id])
                      : prev.filter((id) => id !== item.id));
                  }}
                />
              )}
              <CalendarDays />
              <div className="schedule-record-copy">
                <b>{item.title}</b>
                <small>
                  {item.start_at ? `${formatDate(item.start_at)} · ${formatTime(item.start_at)}` : '—'}
                  {item.end_at ? ` – ${formatTime(item.end_at)}` : ''}
                  {` · ${item.location || t('timetable.noLocation')}`}
                </small>
                {item.description && <small className="muted">{item.description}</small>}
              </div>
              <span className="pill">{statusText(item.study_type, t) || t('schedules.learningSession')}</span>
              {user.role === 'GUARDIAN' && (
                <div className="record-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t('common.edit')}
                    onClick={() => void onEditSchedule(item)}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    aria-label={t('schedules.archive')}
                    onClick={() => void archiveSchedule(item)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <Empty
          icon={CalendarDays}
          title={search ? t('common.noSearchResults') : t('timetable.noSchedule')}
          body={search ? t('common.noSearchResultsBody') : t('timetable.noScheduleBody')}
        />
      )}

      <section className="timetable-import-panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t('schedules.managementEyebrow')}</p>
            <h3>{t('timetable.importTitle')}</h3>
          </div>
          {previewRows.length > 0 && (
            <span className="pill">{t('timetable.previewCount', { ready: readyCount, duplicate: duplicateCount })}</span>
          )}
        </div>

        <div className="timetable-import-inputs">
          <div className="timetable-text-box">
            <label className="form-field">
              <span>{t('timetable.pasteText')}</span>
              <textarea
                rows={4}
                aria-label={t('timetable.pasteText')}
                placeholder={t('timetable.placeholder')}
                value={timetableText}
                onChange={(event) => {
                  setTimetableText(event.target.value);
                  setImportValidation('');
                }}
              />
            </label>
            <div className="record-actions">
              <button
                type="button"
                className="secondary"
                disabled={importBusy !== ''}
                onClick={() => void previewTextTimetable()}
              >
                {importBusy === 'text' ? t('timetable.parsing') : t('timetable.previewButton')}
              </button>
              {previewRows.length > 0 && (
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => {
                    setPreviewRows([]);
                    setParseErrors([]);
                    setParseNotice('');
                  }}
                >
                  {t('timetable.clearPreview')}
                </button>
              )}
            </div>
          </div>

          {user.role === 'GUARDIAN' && (
            <div className="timetable-file-box">
              <label className="form-field">
                <span>{t('timetable.uploadFile')}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  aria-label={t('timetable.uploadFile')}
                  accept=".csv,.xlsx,.txt,.pdf,.docx,.png,.jpg,.jpeg,.webp"
                  onChange={(event) => {
                    setSelectedFile(event.target.files?.[0] || null);
                    setImportValidation('');
                    setImportError(null);
                  }}
                />
              </label>
              <button
                type="button"
                className="secondary"
                disabled={importBusy !== ''}
                onClick={() => void previewFileTimetable()}
              >
                <Upload size={15} /> {importBusy === 'file' ? t('timetable.parsing') : t('timetable.readFile')}
              </button>
            </div>
          )}
        </div>

        {importValidation && (
          <div className="error form-error" role="alert">
            <span>{t(importValidation)}</span>
          </div>
        )}

        {Boolean(importError) && (
          <div className="error form-error" role="alert">
            <span>{importErrorMessage(importError)}</span>
            <ApiErrorDetails error={importError} t={t} />
          </div>
        )}

        {parseNotice && !importError && (
          <p className="timetable-notice" role="status">{parseNotice}</p>
        )}

        {parseErrors.length > 0 && (
          <div className="timetable-parse-errors" role="alert">
            <b>{t('timetable.parseErrors', { count: parseErrors.length })}</b>
            <ul>
              {parseErrors.map((err: any, idx: number) => (
                <li key={`${err.line ?? idx}-${idx}`}>
                  {t('timetable.lineError', { line: err.line ?? idx + 1, message: err.message || '' })}
                </li>
              ))}
            </ul>
          </div>
        )}

        {previewRows.length > 0 && (
          <div className="timetable-preview">
            <h4>{t('timetable.preview')}</h4>
            <div className="timetable-table-wrap">
              <table className="timetable-table">
                <thead>
                  <tr>
                    <th>{t('timetable.day')}</th>
                    <th>{t('timetable.subject')}</th>
                    <th>{t('timetable.time')}</th>
                    <th>{t('timetable.location')}</th>
                    <th>{t('timetable.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row: any, index: number) => (
                    <tr key={`${row.date || row.weekday}-${row.start_at}-${row.title}-${index}`}>
                      <td>{row.date || (row.weekday !== null && row.weekday !== undefined ? `T${row.weekday + 2}` : '—')}</td>
                      <td>{row.title}</td>
                      <td>{row.start_at} – {row.end_at}</td>
                      <td>{row.location || t('timetable.noLocation')}</td>
                      <td>
                        <span className={`pill ${row.status === 'duplicate' ? 'muted' : ''}`}>
                          {row.status === 'duplicate' ? t('timetable.duplicate') : t('timetable.ready')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {user.role === 'GUARDIAN' && (
              <div className="record-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={importBusy !== ''}
                  onClick={() => void confirmTimetableImport()}
                >
                  {importBusy === 'import' ? t('timetable.importing') : t('timetable.confirmImport')}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

const MAX_MATERIAL_BYTES = 20 * 1024 * 1024;

function formatFileSize(bytes?: number | null) {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function MaterialsWorkspace({
  token, user, students, materials, loading, loadError, search, onRefresh,
}: {
  token: string;
  user: User;
  students: any[];
  materials: any[];
  loading: boolean;
  loadError: unknown;
  search: string;
  onRefresh: () => Promise<any> | void;
}) {
  const { t, formatDateTime } = useI18n();
  const { notify } = useNotifications();
  const confirm = useConfirm();
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState('');
  const [previewingId, setPreviewingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [sizeError, setSizeError] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);
  const [previewData, setPreviewData] = useState<{
    item: any;
    filename: string;
    kind: 'pdf' | 'image' | 'text' | 'unsupported';
    url?: string;
    text?: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (user.role === 'GUARDIAN' && students.length > 0 && !selectedStudentId) {
      setSelectedStudentId(students[0].id);
    }
  }, [user.role, students, selectedStudentId]);

  useEffect(() => {
    const url = previewData?.url;
    return () => {
      if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    };
  }, [previewData?.url]);

  useEffect(() => {
    if (!previewData) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewData(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewData]);

  function detectPreviewKind(filename: string, mime?: string): 'pdf' | 'image' | 'text' | 'unsupported' {
    const lower = (filename || '').toLowerCase();
    const type = (mime || '').toLowerCase();
    if (lower.endsWith('.pdf') || type === 'application/pdf') return 'pdf';
    if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(lower) || type.startsWith('image/')) return 'image';
    if (/\.(txt|csv|md|json)$/i.test(lower) || type.startsWith('text/')) return 'text';
    return 'unsupported';
  }

  async function previewMaterial(item: any) {
    setActionError(null);
    setPreviewingId(item.id);
    try {
      const fallbackName = item.file_name || item.title || 'material';
      const { blob, filename } = await apiDownload(
        `/materials/${encodeURIComponent(item.id)}/download`,
        token,
        fallbackName,
      );
      const kind = detectPreviewKind(filename || fallbackName, blob.type || item.mime_type);
      if (kind === 'pdf') {
        const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
        const url = URL.createObjectURL(pdfBlob);
        setPreviewData({ item, filename: filename || fallbackName, kind, url });
      } else if (kind === 'image') {
        const url = URL.createObjectURL(blob);
        setPreviewData({ item, filename: filename || fallbackName, kind, url });
      } else if (kind === 'text') {
        const rawText = typeof blob.text === 'function' ? await blob.text() : '';
        const text = rawText.length > 100_000 ? `${rawText.slice(0, 100_000)}\n…` : rawText;
        setPreviewData({ item, filename: filename || fallbackName, kind, text });
      } else {
        const extracted = typeof item.extracted_text === 'string' && item.extracted_text.trim()
          ? item.extracted_text.trim()
          : '';
        setPreviewData({ item, filename: filename || fallbackName, kind, text: extracted || undefined });
      }
    } catch (e) {
      setActionError(e);
    } finally {
      setPreviewingId('');
    }
  }

  function materialStatusLabel(status?: string | null) {
    if (!status) return t('materials.status.pending');
    const key = `materials.status.${status.toLowerCase()}`;
    const translated = t(key);
    return translated === key ? status : translated;
  }

  async function uploadFiles(fileList: FileList | File[] | null) {
    if (!fileList || !fileList.length) return;
    const files = Array.from(fileList);
    setSizeError('');
    setActionError(null);

    const effectiveStudentId = user.role === 'GUARDIAN' ? (selectedStudentId || students[0]?.id || '') : '';
    if (user.role === 'GUARDIAN' && !effectiveStudentId) {
      setSizeError(t('settings.noStudents'));
      return;
    }

    const oversized = files.find((file) => file.size > MAX_MATERIAL_BYTES);
    if (oversized) {
      setSizeError(t('materials.fileTooLarge', { name: oversized.name }));
      return;
    }

    setUploading(true);
    let uploadedCount = 0;
    try {
      const query = user.role === 'GUARDIAN' && effectiveStudentId
        ? `?student_id=${encodeURIComponent(effectiveStudentId)}`
        : '';
      for (const file of files) {
        const formData = new FormData();
        formData.append('file', file);
        await api(`/materials/upload${query}`, token, {
          method: 'POST',
          body: formData,
        });
        uploadedCount += 1;
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
      notify('success', t('materials.uploaded', { count: uploadedCount }));
      await onRefresh();
    } catch (e) {
      setActionError(e);
    } finally {
      setUploading(false);
    }
  }

  async function downloadMaterial(item: any) {
    setActionError(null);
    setDownloadingId(item.id);
    try {
      const { blob, filename } = await apiDownload(
        `/materials/${encodeURIComponent(item.id)}/download`,
        token,
        item.file_name || item.title || 'material',
      );
      triggerBlobDownload(blob, filename);
      notify('success', t('toast.materialDownloaded'));
    } catch (e) {
      setActionError(e);
    } finally {
      setDownloadingId('');
    }
  }

  async function removeMaterial(item: any) {
    const name = item.file_name || item.title || t('common.emptyRecord');
    if (!await confirm(t('materials.deleteConfirm', { name }), t('materials.deleteTitle'))) return;
    setActionError(null);
    setDeletingId(item.id);
    try {
      await api(`/materials/${encodeURIComponent(item.id)}`, token, { method: 'DELETE' });
      notify('success', t('materials.deletedSuccess'));
      await onRefresh();
    } catch (e) {
      setActionError(e);
    } finally {
      setDeletingId('');
    }
  }

  return (
    <div className="materials-workspace">
      <section
        className={`materials-dropzone ${dragging ? 'dragging' : ''}`}
        aria-label={t('materials.upload')}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void uploadFiles(event.dataTransfer.files);
        }}
      >
        <Upload size={22} />
        <div className="materials-drop-copy">
          <b>{t('materials.dropTitle')}</b>
          <small className="muted">{t('materials.dropBody')}</small>
        </div>
        <div className="materials-upload-controls">
          {user.role === 'GUARDIAN' && students.length > 0 && (
            <label className="schedule-filter-field">
              <span>{t('materials.selectStudent')}</span>
              <select
                aria-label={t('materials.selectStudent')}
                value={selectedStudentId}
                onChange={(event) => setSelectedStudentId(event.target.value)}
              >
                <option value="">{t('common.select')}</option>
                {students.map((student) => (
                  <option key={student.id} value={student.id}>{student.full_name}</option>
                ))}
              </select>
            </label>
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="sr-only-input"
            aria-label={t('materials.chooseFiles')}
            onChange={(event) => void uploadFiles(event.target.files)}
          />
          <button
            type="button"
            className="primary"
            disabled={uploading || (user.role === 'GUARDIAN' && !students.length)}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} /> {uploading ? t('materials.uploading') : t('materials.upload')}
          </button>
        </div>
      </section>

      {sizeError && <p className="error form-error" role="alert">{sizeError}</p>}

      {Boolean(actionError) && (
        <div className="error form-error" role="alert">
          <span>{localizedApiMessage(actionError, t)}</span>
          <ApiErrorDetails error={actionError} t={t} />
        </div>
      )}

      {Boolean(loadError) && (
        <div className="error form-error" role="alert">
          <span>{localizedApiMessage(loadError, t)}</span>
          <ApiErrorDetails error={loadError} t={t} />
        </div>
      )}

      {loading && !materials.length ? (
        <RecordsSkeleton />
      ) : materials.length ? (
        <div className="materials-list">
          {materials.map((item: any) => (
            <article className="record material-record" key={item.id}>
              <FileText />
              <div>
                <b>{item.title || item.file_name || t('common.emptyRecord')}</b>
                <small>
                  {item.file_name || ''}
                  {item.file_size_bytes ? ` · ${formatFileSize(item.file_size_bytes)}` : ''}
                  {item.created_at ? ` · ${formatDateTime(item.created_at)}` : ''}
                </small>
              </div>
              <span className="pill">{materialStatusLabel(item.processing_status)}</span>
              <div className="record-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={previewingId === item.id || deletingId === item.id}
                  onClick={() => void previewMaterial(item)}
                >
                  <Eye size={15} /> {previewingId === item.id ? t('materials.previewLoading') : t('materials.preview')}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={downloadingId === item.id || deletingId === item.id}
                  onClick={() => void downloadMaterial(item)}
                >
                  <Download size={15} /> {downloadingId === item.id ? t('materials.downloading') : t('materials.download')}
                </button>
                <button
                  type="button"
                  className="icon-btn danger"
                  aria-label={t('materials.delete', { name: item.file_name || item.title || t('common.emptyRecord') })}
                  disabled={deletingId === item.id}
                  onClick={() => void removeMaterial(item)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Empty
          icon={FileText}
          title={search ? t('common.noSearchResults') : t('materials.noMaterials')}
          body={search ? t('common.noSearchResultsBody') : t('materials.noMaterialsBody')}
        />
      )}

      {previewData && (
        <div
          className="overlay material-preview-overlay"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPreviewData(null);
          }}
        >
          <section
            className="modal material-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label={t('materials.previewTitle', { name: previewData.filename })}
          >
            <div className="panel-head material-preview-head">
              <div>
                <p className="eyebrow">{t('materials.preview')}</p>
                <h2>{previewData.item.title || previewData.filename}</h2>
                <small className="muted">{previewData.filename}</small>
              </div>
              <div className="record-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={downloadingId === previewData.item.id}
                  onClick={() => void downloadMaterial(previewData.item)}
                >
                  <Download size={15} /> {downloadingId === previewData.item.id ? t('materials.downloading') : t('materials.download')}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('common.close')}
                  onClick={() => setPreviewData(null)}
                >
                  <X size={17} />
                </button>
              </div>
            </div>
            <div className="material-preview-body">
              {previewData.kind === 'pdf' && previewData.url ? (
                <iframe
                  className="material-preview-frame"
                  src={previewData.url}
                  title={previewData.filename}
                />
              ) : previewData.kind === 'image' && previewData.url ? (
                <img
                  className="material-preview-image"
                  src={previewData.url}
                  alt={previewData.filename}
                />
              ) : previewData.kind === 'text' ? (
                <pre className="material-preview-text">{previewData.text || t('notes.emptyContent')}</pre>
              ) : previewData.text ? (
                <div className="material-preview-extracted">
                  <p className="muted">{t('materials.previewExtracted')}</p>
                  <pre className="material-preview-text">{previewData.text}</pre>
                </div>
              ) : (
                <div className="material-preview-fallback">
                  <FileText size={32} />
                  <p>{t('materials.previewUnsupported')}</p>
                  <button
                    type="button"
                    className="primary"
                    disabled={downloadingId === previewData.item.id}
                    onClick={() => void downloadMaterial(previewData.item)}
                  >
                    <Download size={15} /> {t('materials.download')}
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
