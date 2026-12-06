// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from './i18n';
import { NotificationProvider } from './notifications';
import {
  answerGuardianPeerOffer,
  attachMediaStream,
  cameraErrorKey,
  flushPendingIceCandidates,
  negotiateStudentPeerOffer,
  queueOrAddIceCandidate,
  setReceiverTracksEnabled,
  stopStream,
  websocketUrl,
  type CameraState,
} from './liveCamera';

const apiMocks = vi.hoisted(() => ({
  api: vi.fn(),
  refresh: vi.fn(),
  sampleVideoPresence: vi.fn<(...args: any[]) => any>(() => null),
  presenceIntervalMs: undefined as number | undefined,
}));

vi.mock('./cameraPresence', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./cameraPresence')>();
  return {
    ...actual,
    sampleVideoPresence: (...args: any[]) => apiMocks.sampleVideoPresence(...args),
    startCameraPresenceLoop: (options: Parameters<typeof actual.startCameraPresenceLoop>[0]) =>
      actual.startCameraPresenceLoop({
        ...options,
        intervalMs: apiMocks.presenceIntervalMs ?? options.intervalMs,
      }),
  };
});

vi.mock('./services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/api')>();
  return {
    ...actual,
    api: apiMocks.api,
    refreshAccessToken: apiMocks.refresh,
    setApiLanguage: vi.fn(),
    setAccessTokenUpdated: vi.fn(),
    setAuthFailureHandler: vi.fn(),
  };
});

import App from './App';

class FakePeerConnection {
  static instances: FakePeerConnection[] = [];
  ontrack: ((event: any) => void) | null = null;
  onicecandidate: ((event: any) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  connectionState: RTCPeerConnectionState = 'new';
  iceConnectionState: RTCIceConnectionState = 'new';
  signalingState: RTCSignalingState = 'stable';
  remoteDescription: any = null;
  localDescription: any = null;
  addedTracks: any[] = [];
  addedCandidates: any[] = [];
  receivers: Array<{ track: { enabled: boolean; stop: () => void } }> = [];
  senders: Array<{ track: { stop: () => void } }> = [];
  closed = false;

  constructor(public config?: RTCConfiguration) {
    FakePeerConnection.instances.push(this);
  }
  addTrack(track: any, stream: any) {
    this.addedTracks.push({ track, stream });
    this.senders.push({ track });
  }
  getReceivers() {
    return this.receivers;
  }
  getSenders() {
    return this.senders;
  }
  async createOffer() {
    return { type: 'offer' as const, sdp: `v=0\r\no=offer-${FakePeerConnection.instances.length}` };
  }
  async createAnswer() {
    return { type: 'answer' as const, sdp: `v=0\r\no=answer-${FakePeerConnection.instances.length}` };
  }
  async setLocalDescription(desc: any) {
    this.localDescription = desc;
  }
  async setRemoteDescription(desc: any) {
    this.remoteDescription = desc;
  }
  async addIceCandidate(candidate: any) {
    this.addedCandidates.push(candidate);
  }
  close() {
    this.closed = true;
    this.connectionState = 'closed';
    this.onconnectionstatechange?.();
  }
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => any) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  sent: any[] = [];
  closed = false;

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw));
  }
  close() {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.();
  }
  async emit(message: Record<string, unknown>) {
    await this.onmessage?.({ data: JSON.stringify(message) });
  }
}

describe('live camera helpers and WebRTC sync', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    apiMocks.presenceIntervalMs = undefined;
    FakePeerConnection.instances = [];
    FakeWebSocket.instances = [];
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('maps permission and missing-device errors', () => {
    vi.stubGlobal('window', { isSecureContext: true });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn() } });
    expect(cameraErrorKey({ name: 'NotAllowedError' })).toBe('camera.permissionDenied');
    expect(cameraErrorKey({ name: 'NotFoundError' })).toBe('camera.unavailable');
  });

  it('stops every acquired media track', () => {
    const tracks = [vi.fn(), vi.fn()];
    stopStream({ getTracks: () => tracks.map((stop) => ({ stop })) } as unknown as MediaStream);
    tracks.forEach((stop) => expect(stop).toHaveBeenCalledOnce());
  });

  it('builds a WebSocket URL for the existing signaling route', () => {
    expect(websocketUrl('session 1', 'secret', 'https://example.test/')).toContain('wss://example.test/api/v1/live-camera/session%201?token=secret');
  });

  it('renegotiates a fresh Student offer on late Guardian join without leaking closed state from old peer', async () => {
    const sent: any[] = [];
    const socket = { readyState: 1, send: (raw: string) => sent.push(JSON.parse(raw)) } as unknown as WebSocket;
    const track = { kind: 'video', enabled: true };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
    const peerRef: { current: RTCPeerConnection | null } = { current: null };
    const pendingIce: RTCIceCandidateInit[] = [{ candidate: 'stale-ice' }];
    const states: CameraState[] = [];

    const first = await negotiateStudentPeerOffer({
      stream,
      socket,
      iceServers: [{ urls: 'stun:stun.example.test:19302' }],
      peerRef,
      pendingIce,
      isActive: () => true,
      isPaused: () => false,
      onStateChange: (state) => states.push(state),
      PeerConnection: FakePeerConnection as unknown as typeof RTCPeerConnection,
    });
    expect(peerRef.current).toBe(first);
    expect(pendingIce).toEqual([]);
    expect(sent.map((m) => m.type)).toEqual(['connection_state', 'offer']);

    sent.length = 0;
    const second = await negotiateStudentPeerOffer({
      stream,
      socket,
      iceServers: [{ urls: 'stun:stun.example.test:19302' }],
      peerRef,
      pendingIce,
      isActive: () => true,
      isPaused: () => false,
      onStateChange: (state) => states.push(state),
      PeerConnection: FakePeerConnection as unknown as typeof RTCPeerConnection,
    });
    expect((first as unknown as FakePeerConnection).closed).toBe(true);
    expect(peerRef.current).toBe(second);
    expect(sent.some((m) => m.type === 'connection_state' && m.payload?.state === 'closed')).toBe(false);
    expect(sent).toEqual([
      { type: 'connection_state', payload: { state: 'connecting' } },
      { type: 'offer', payload: { sdp: 'v=0\r\no=offer-2' } },
    ]);
  });

  it('answers incoming offers on Guardian, flushes queued ICE, and attaches live media', async () => {
    const sent: any[] = [];
    const socket = { readyState: 1, send: (raw: string) => sent.push(JSON.parse(raw)) } as unknown as WebSocket;
    const peerRef: { current: RTCPeerConnection | null } = { current: null };
    const pendingIce: RTCIceCandidateInit[] = [{ candidate: 'candidate:queued' }];
    let receivedStream: MediaStream | null = null;
    let currentState: CameraState = 'CONNECTING';

    const pc = await answerGuardianPeerOffer({
      sdp: 'v=0\r\no=offer-1',
      socket,
      iceServers: [],
      peerRef,
      pendingIce,
      isDisposed: () => false,
      onStream: (media) => { receivedStream = media; },
      onStateChange: (state) => { currentState = state; },
      PeerConnection: FakePeerConnection as unknown as typeof RTCPeerConnection,
      SessionDescription: class { constructor(public init: any) { Object.assign(this, init); } } as any,
      IceCandidate: class { constructor(public init: any) { Object.assign(this, init); } } as any,
    });

    const fake = pc as unknown as FakePeerConnection;
    expect(fake.addedCandidates).toHaveLength(1);
    expect(pendingIce).toEqual([]);
    expect(sent).toEqual([{ type: 'answer', payload: { sdp: 'v=0\r\no=answer-1' } }]);

    const remoteTrack = { enabled: false };
    const media = { getVideoTracks: () => [remoteTrack] } as unknown as MediaStream;
    fake.ontrack?.({ streams: [media], track: remoteTrack });
    expect(receivedStream).toBe(media);
    expect(remoteTrack.enabled).toBe(true);
    expect(currentState).toBe('LIVE');
  });

  it('disables and re-enables Guardian receiver and stream video tracks symmetrically on pause and resume', () => {
    const receiverTrack = { enabled: true };
    const streamTrack = { enabled: true };
    const peer = { getReceivers: () => [{ track: receiverTrack }] } as unknown as RTCPeerConnection;
    const stream = { getVideoTracks: () => [streamTrack] } as unknown as MediaStream;

    setReceiverTracksEnabled(peer, stream, false);
    expect(receiverTrack.enabled).toBe(false);
    expect(streamTrack.enabled).toBe(false);

    setReceiverTracksEnabled(peer, stream, true);
    expect(receiverTrack.enabled).toBe(true);
    expect(streamTrack.enabled).toBe(true);
  });

  it('buffers ICE candidates before remoteDescription and flushes them safely after setRemoteDescription', async () => {
    const pc = new FakePeerConnection();
    const pending: RTCIceCandidateInit[] = [];
    const IceCandidateCtor = class { constructor(public init: any) { Object.assign(this, init); } } as any;

    // Before remoteDescription is set, candidates are queued.
    const addedEarly = await queueOrAddIceCandidate(pc as unknown as RTCPeerConnection, pending, { candidate: 'cand-1' }, IceCandidateCtor);
    expect(addedEarly).toBe(false);
    expect(pending).toHaveLength(1);

    // Even if one candidate fails addIceCandidate, flushing continues for subsequent valid candidates.
    const originalAdd = pc.addIceCandidate.bind(pc);
    pc.addIceCandidate = async (cand: any) => {
      if (cand.candidate === 'cand-bad') throw new Error('stale candidate');
      return originalAdd(cand);
    };
    pending.push({ candidate: 'cand-bad' }, { candidate: 'cand-2' });

    await pc.setRemoteDescription({ type: 'answer', sdp: 'v=0' });
    const flushed = await flushPendingIceCandidates(pc as unknown as RTCPeerConnection, pending, IceCandidateCtor);
    expect(flushed).toBe(2);
    expect(pending).toEqual([]);
    expect(pc.addedCandidates.map((c) => c.candidate)).toEqual(['cand-1', 'cand-2']);
  });

  it('constructs fallback MediaStream when ontrack event.streams is empty and monitors iceConnectionState', async () => {
    const sent: any[] = [];
    const socket = { readyState: 1, send: (raw: string) => sent.push(JSON.parse(raw)) } as unknown as WebSocket;
    const peerRef: { current: RTCPeerConnection | null } = { current: null };
    const pendingIce: RTCIceCandidateInit[] = [];
    let receivedStream: any = null;
    const states: CameraState[] = [];

    class FakeMediaStream {
      tracks: any[];
      constructor(tracks: any[] = []) { this.tracks = tracks; }
      getTracks() { return this.tracks; }
      getVideoTracks() { return this.tracks; }
    }

    const pc = await answerGuardianPeerOffer({
      sdp: 'v=0\r\no=offer-fallback',
      socket,
      iceServers: [],
      peerRef,
      pendingIce,
      isDisposed: () => false,
      onStream: (media) => { receivedStream = media; },
      onStateChange: (state) => states.push(state),
      PeerConnection: FakePeerConnection as unknown as typeof RTCPeerConnection,
      SessionDescription: class { constructor(public init: any) { Object.assign(this, init); } } as any,
      IceCandidate: class { constructor(public init: any) { Object.assign(this, init); } } as any,
      MediaStreamCtor: FakeMediaStream as unknown as typeof MediaStream,
    });

    const fake = pc as unknown as FakePeerConnection;
    const track = { kind: 'video', enabled: false };
    fake.ontrack?.({ streams: [], track });
    expect(receivedStream).toBeInstanceOf(FakeMediaStream);
    expect(receivedStream.getVideoTracks()).toEqual([track]);
    expect(track.enabled).toBe(true);
    expect(states).toContain('LIVE');

    fake.iceConnectionState = 'failed';
    fake.oniceconnectionstatechange?.();
    expect(states[states.length - 1]).toBe('DISCONNECTED');
  });

  it('attaches MediaStream to video element with muted=true and calls play()', () => {
    const play = vi.fn().mockResolvedValue(undefined);
    const video = { srcObject: null, muted: false, play } as unknown as HTMLVideoElement;
    const stream = { getTracks: () => [] } as unknown as MediaStream;

    attachMediaStream(video, stream, { muted: true });
    expect(video.muted).toBe(true);
    expect(video.srcObject).toBe(stream);
    expect(play).toHaveBeenCalledOnce();

    attachMediaStream(video, null);
    expect(video.srcObject).toBeNull();
  });

  describe('App Study Session PAUSED & Live Camera UI integration', () => {
    beforeEach(() => {
      localStorage.clear();
      apiMocks.refresh.mockResolvedValue({ access_token: 'token-1' });
      vi.stubGlobal('WebSocket', FakeWebSocket);
      vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
      vi.stubGlobal('RTCSessionDescription', class { constructor(public init: any) { Object.assign(this, init); } });
      vi.stubGlobal('RTCIceCandidate', class { constructor(public init: any) { Object.assign(this, init); } });
      Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    });

    it('gates Student getUserMedia behind consent, renegotiates offer on Guardian peer_joined, and cleans up tracks', async () => {
      const stopTrack = vi.fn();
      const videoTrack = { kind: 'video', enabled: true, readyState: 'live', stop: stopTrack };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [videoTrack],
        getVideoTracks: () => [videoTrack],
      });
      Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });

      apiMocks.api.mockImplementation(async (path: string) => {
        if (path === '/auth/me') return { id: 'student-1', username: 'student', full_name: 'Student One', role: 'STUDENT' };
        if (path === '/study-sessions/active') {
          return { id: 'session-paused-1', status: 'PAUSED', started_at: '2026-12-03T10:00:00Z', study_duration_seconds: 65 };
        }
        if (path === '/study-sessions/history') return [];
        if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
        return {};
      });

      render(createElement(I18nProvider, null, createElement(NotificationProvider, null, createElement(App))));

      expect(await screen.findByText('Phiên học đang tạm dừng')).toBeTruthy();
      expect(await screen.findByText('00:01:05')).toBeTruthy();
      expect(getUserMedia).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: /Bật camera trực tiếp/ }));
      expect(getUserMedia).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Không bật camera' }));
      expect(getUserMedia).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: /Bật camera trực tiếp/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Đồng ý bật camera' }));
      await waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
      expect(FakeWebSocket.instances).toHaveLength(1);

      const ws = FakeWebSocket.instances[0];
      await act(async () => {
        await ws.emit({ type: 'joined', role: 'STUDENT', state: 'DISABLED', ice_servers: [] });
      });
      expect(ws.sent.filter((m) => m.type === 'offer')).toHaveLength(1);

      // Late Guardian joins -> Student sends a second renegotiated offer.
      await act(async () => {
        await ws.emit({ type: 'peer_joined', role: 'GUARDIAN' });
      });
      expect(ws.sent.filter((m) => m.type === 'offer')).toHaveLength(2);

      // Pause & resume camera on Student side.
      fireEvent.click(screen.getByRole('button', { name: 'Tạm dừng camera' }));
      expect(videoTrack.enabled).toBe(false);
      expect(ws.sent.some((m) => m.type === 'pause')).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục camera' }));
      await waitFor(() => expect(videoTrack.enabled).toBe(true));
      expect(ws.sent.some((m) => m.type === 'resume')).toBe(true);

      // Stop camera cleans up track, peer, and socket.
      fireEvent.click(screen.getByRole('button', { name: 'Tắt camera' }));
      expect(stopTrack).toHaveBeenCalled();
      expect(ws.closed).toBe(true);
    });

    it('keeps PAUSED session visible for Guardian on Dashboard & Monitoring and re-enables receiver track on resume', async () => {
      const pausedSession = {
        id: 'session-paused-2',
        student_id: 'student-1',
        schedule_title: 'Toán nâng cao',
        status: 'PAUSED',
        started_at: '2026-12-03T10:00:00Z',
        ended_at: null,
        study_duration_seconds: 120,
      };
      apiMocks.api.mockImplementation(async (path: string) => {
        if (path === '/auth/me') return { id: 'guardian-1', username: 'guardian', full_name: 'Guardian One', role: 'GUARDIAN' };
        if (path === '/study-sessions/active') return pausedSession;
        if (path === '/study-sessions/active/student-1') return pausedSession;
        if (path.startsWith('/study-sessions/history')) return [];
        if (path === '/relationships') return [{ id: 'student-1', full_name: 'Student One', username: 'student' }];
        if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
        if (path === '/monitoring/status') return { devices: [], state: 'offline_or_unknown' };
        return [];
      });

      render(createElement(I18nProvider, null, createElement(NotificationProvider, null, createElement(App))));

      expect(await screen.findByText('Học sinh đang tạm dừng phiên học.')).toBeTruthy();
      expect(screen.getByText('Tạm dừng')).toBeTruthy();
      expect(FakeWebSocket.instances).toHaveLength(1);

      const ws = FakeWebSocket.instances[0];
      const remoteTrack = { kind: 'video', enabled: true, stop: vi.fn() };
      const remoteStream = { getTracks: () => [remoteTrack], getVideoTracks: () => [remoteTrack] };

      await act(async () => {
        await ws.emit({ type: 'joined', role: 'GUARDIAN', state: 'CONNECTING', ice_servers: [] });
        await ws.emit({ type: 'offer', sdp: 'v=0\r\no=student-offer' });
      });
      const pc = FakePeerConnection.instances[0];
      pc.receivers = [{ track: remoteTrack }];
      await act(async () => {
        pc.ontrack?.({ streams: [remoteStream], track: remoteTrack });
      });
      expect(ws.sent.some((m) => m.type === 'answer')).toBe(true);
      expect(remoteTrack.enabled).toBe(true);

      // Pause disables receiver track; resume re-enables receiver track!
      await act(async () => {
        await ws.emit({ type: 'camera_state', state: 'PAUSED' });
      });
      expect(remoteTrack.enabled).toBe(false);

      await act(async () => {
        await ws.emit({ type: 'camera_state', state: 'LIVE' });
      });
      expect(remoteTrack.enabled).toBe(true);

      // Disconnect exposes Reconnect button, which opens a fresh WebSocket.
      await act(async () => {
        await ws.emit({ type: 'peer_disconnected', role: 'STUDENT' });
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Kết nối lại camera' }));
      expect(FakeWebSocket.instances).toHaveLength(2);

      // Navigate to Monitoring page and confirm PAUSED session is still shown (not hidden as ended).
      fireEvent.click(screen.getByRole('button', { name: 'Giám sát học tập' }));
      expect(await screen.findByText('Toán nâng cao')).toBeTruthy();
      expect(screen.queryByText('Phiên học đã kết thúc.')).toBeNull();
    });

    it('attaches muted video.srcObject + play() on Guardian, handles Guardian-first Student-late-join, and cleans up tracks on Student logout', async () => {
      const stopTrack = vi.fn();
      const videoTrack = { kind: 'video', enabled: true, readyState: 'live', stop: stopTrack };
      const localStream = {
        getTracks: () => [videoTrack],
        getVideoTracks: () => [videoTrack],
      };
      const getUserMedia = vi.fn().mockResolvedValue(localStream);
      Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });

      apiMocks.api.mockImplementation(async (path: string, _token?: string, opts?: any) => {
        if (path === '/auth/me') return { id: 'student-1', username: 'student', full_name: 'Student One', role: 'STUDENT' };
        if (path === '/auth/logout' && opts?.method === 'POST') return { ok: true };
        if (path === '/study-sessions/active') {
          return { id: 'session-active-1', status: 'ACTIVE', started_at: '2026-12-03T10:00:00Z', study_duration_seconds: 15 };
        }
        if (path === '/study-sessions/history') return [];
        if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
        return {};
      });

      const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());

      render(createElement(I18nProvider, null, createElement(NotificationProvider, null, createElement(App))));
      expect(await screen.findByRole('button', { name: /Bật camera trực tiếp/ })).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /Bật camera trực tiếp/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Đồng ý bật camera' }));
      await waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());

      const ws = FakeWebSocket.instances[0];
      // Guardian-first: joined reports viewer_present: true; Student marks Guardian connected and negotiates offer.
      await act(async () => {
        await ws.emit({ type: 'joined', role: 'STUDENT', state: 'DISABLED', viewer_present: true, ice_servers: [] });
      });
      expect(await screen.findByText(/Phụ huynh đang xem/)).toBeTruthy();
      expect(ws.sent.filter((m) => m.type === 'offer')).toHaveLength(1);

      // ICE candidate arriving before answer is buffered and flushed after answer.
      await act(async () => {
        await ws.emit({ type: 'ice_candidate', candidate: { candidate: 'early-student-ice' } });
      });
      const studentPc = FakePeerConnection.instances[0];
      expect(studentPc.addedCandidates).toHaveLength(0);
      await act(async () => {
        await ws.emit({ type: 'answer', sdp: 'v=0\r\no=guardian-answer' });
      });
      expect(studentPc.addedCandidates).toHaveLength(1);
      expect(playSpy).toHaveBeenCalled();

      // Navigate to Settings -> Logout -> confirm -> camera tracks & WS are cleaned up!
      fireEvent.click(screen.getByRole('button', { name: 'Cài đặt' }));
      const logoutButtons = await screen.findAllByRole('button', { name: 'Đăng xuất' });
      fireEvent.click(logoutButtons[logoutButtons.length - 1]);
      const confirmLogout = await screen.findAllByRole('button', { name: 'Xác nhận' });
      fireEvent.click(confirmLogout[confirmLogout.length - 1]);

      await waitFor(() => expect(stopTrack).toHaveBeenCalled());
      expect(ws.closed).toBe(true);
    });

    it('auto-pauses on camera absence, auto-resumes on return, never auto-resumes manual pause, and cleans up on pagehide', async () => {
      let currentSession: any = {
        id: 'session-pres-1',
        status: 'ACTIVE',
        started_at: '2026-12-03T10:00:00Z',
        study_duration_seconds: 30,
      };
      let pauseCalls = 0;
      let resumeCalls = 0;
      let presentFlag = true;
      let fakeNow = 100_000;

      apiMocks.presenceIntervalMs = 100;
      const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);
      apiMocks.sampleVideoPresence.mockImplementation(() => ({ present: presentFlag }));

      const stopTrack = vi.fn();
      const videoTrack = { kind: 'video', enabled: true, readyState: 'live', stop: stopTrack };
      const getUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [videoTrack],
        getVideoTracks: () => [videoTrack],
      });
      Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });

      const keepaliveFetch = vi.fn().mockResolvedValue({ ok: true });
      vi.stubGlobal('fetch', keepaliveFetch);

      apiMocks.api.mockImplementation(async (path: string, _token?: string, opts?: any) => {
        if (path === '/auth/me') return { id: 'student-1', username: 'student', full_name: 'Student One', role: 'STUDENT' };
        if (path === '/study-sessions/active') return currentSession ? { ...currentSession } : null;
        if (path === '/study-sessions/history') return [];
        if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
        if (path === '/study-sessions/session-pres-1/pause' && opts?.method === 'POST') {
          pauseCalls += 1;
          currentSession = { ...currentSession, status: 'PAUSED' };
          return { ...currentSession };
        }
        if (path === '/study-sessions/session-pres-1/resume' && opts?.method === 'POST') {
          resumeCalls += 1;
          currentSession = { ...currentSession, status: 'ACTIVE' };
          return { ...currentSession };
        }
        return {};
      });

      const { container } = render(createElement(I18nProvider, null, createElement(NotificationProvider, null, createElement(App))));
      expect(await screen.findByRole('button', { name: /Bật camera trực tiếp/ })).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /Bật camera trực tiếp/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Đồng ý bật camera' }));
      await waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
      expect(await screen.findByText('Đang theo dõi hiện diện qua camera')).toBeTruthy();

      // Simulate student absence across two samples separated by > 5000ms.
      presentFlag = false;
      fakeNow += 1000;
      await new Promise((r) => setTimeout(r, 150));
      fakeNow += 6000;
      await waitFor(() => expect(pauseCalls).toBe(1));
      expect(container.querySelector('.camera-presence-notice')).toBeTruthy();

      // Simulate student return across samples separated by > 2000ms -> auto-resume!
      presentFlag = true;
      fakeNow += 1000;
      await new Promise((r) => setTimeout(r, 150));
      fakeNow += 3000;
      await waitFor(() => expect(resumeCalls).toBe(1));

      // Manual pause must NEVER auto-resume even when presentFlag is true!
      fireEvent.click(await screen.findByRole('button', { name: 'Tạm dừng' }));
      await waitFor(() => expect(pauseCalls).toBe(2));
      fakeNow += 10_000;
      await new Promise((r) => setTimeout(r, 250));
      expect(resumeCalls).toBe(1);

      // Tab close (pagehide) sends keepalive finish and releases camera tracks & socket.
      const ws = FakeWebSocket.instances[0];
      act(() => {
        window.dispatchEvent(new Event('pagehide'));
      });
      expect(keepaliveFetch).toHaveBeenCalledWith(
        '/api/v1/study-sessions/session-pres-1/finish',
        expect.objectContaining({
          method: 'POST',
          keepalive: true,
          credentials: 'include',
          headers: expect.objectContaining({ Authorization: 'Bearer token-1' }),
        }),
      );
      expect(stopTrack).toHaveBeenCalled();
      expect(ws.closed).toBe(true);

      dateNowSpy.mockRestore();
    });
  });
});
