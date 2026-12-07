export type CameraState = 'DISABLED' | 'CONSENT_PENDING' | 'CONNECTING' | 'LIVE' | 'PAUSED' | 'DISCONNECTED' | 'ENDED';

export function cameraErrorKey(error: unknown) {
  const name = (error as DOMException)?.name;
  if (typeof window === 'undefined' || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return 'camera.secureContext';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'camera.permissionDenied';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'camera.unavailable';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'camera.inUse';
  return 'camera.failed';
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => { track.stop(); });
}

export function setStreamVideoEnabled(stream: MediaStream | null, enabled: boolean) {
  stream?.getVideoTracks?.().forEach((track) => {
    track.enabled = enabled;
  });
}

export function setReceiverTracksEnabled(peer: RTCPeerConnection | null, stream: MediaStream | null, enabled: boolean) {
  peer?.getReceivers?.().forEach((receiver) => {
    if (receiver.track) receiver.track.enabled = enabled;
  });
  setStreamVideoEnabled(stream, enabled);
}

export function closePeerConnection(peer: RTCPeerConnection | null) {
  if (!peer) return;
  peer.ontrack = null;
  peer.onicecandidate = null;
  peer.onconnectionstatechange = null;
  peer.oniceconnectionstatechange = null;
  peer.close();
}

export function attachMediaStream(
  video: HTMLVideoElement | null,
  stream: MediaStream | null,
  options: { muted?: boolean } = {},
) {
  if (!video) return;
  if (options.muted) {
    video.muted = true;
  }
  if (video.srcObject !== stream) {
    video.srcObject = stream;
  }
  if (stream) {
    try {
      void video.play?.()?.catch?.(() => undefined);
    } catch {
      /* ignore autoplay rejection in non-interactive contexts */
    }
  }
}

export async function queueOrAddIceCandidate(
  peer: RTCPeerConnection | null,
  pendingIce: RTCIceCandidateInit[],
  candidate: RTCIceCandidateInit | null | undefined,
  IceCandidate: typeof RTCIceCandidate = RTCIceCandidate,
): Promise<boolean> {
  if (!candidate) return false;
  if (peer && peer.signalingState !== 'closed' && peer.remoteDescription) {
    try {
      await peer.addIceCandidate(new IceCandidate(candidate));
      return true;
    } catch {
      return false;
    }
  }
  pendingIce.push(candidate);
  return false;
}

function isPeerClosed(peer: RTCPeerConnection | null): boolean {
  return !peer || peer.signalingState === 'closed';
}

export async function flushPendingIceCandidates(
  peer: RTCPeerConnection | null,
  pendingIce: RTCIceCandidateInit[],
  IceCandidate: typeof RTCIceCandidate = RTCIceCandidate,
): Promise<number> {
  if (isPeerClosed(peer) || !peer?.remoteDescription) return 0;
  let added = 0;
  for (const candidate of pendingIce.splice(0)) {
    if (isPeerClosed(peer)) break;
    try {
      await peer.addIceCandidate(new IceCandidate(candidate));
      added += 1;
    } catch {
      /* ignore stale or incompatible ICE candidate */
    }
  }
  return added;
}

function mapConnectionState(rawState: string): CameraState {
  if (rawState === 'connected' || rawState === 'completed') return 'LIVE';
  if (rawState === 'disconnected' || rawState === 'failed') return 'DISCONNECTED';
  return 'CONNECTING';
}

function mapSignalConnectionState(rawState: string): 'connecting' | 'connected' | 'disconnected' | 'failed' {
  if (rawState === 'connected' || rawState === 'completed') return 'connected';
  if (rawState === 'failed') return 'failed';
  if (rawState === 'disconnected') return 'disconnected';
  return 'connecting';
}

export function sendSignal(socket: WebSocket | null, message: Record<string, unknown>) {
  if (socket && socket.readyState === 1) {
    socket.send(JSON.stringify(message));
    return true;
  }
  return false;
}

export type StudentOfferNegotiationOptions = {
  stream: MediaStream;
  socket: WebSocket;
  iceServers: RTCIceServer[];
  peerRef: { current: RTCPeerConnection | null };
  pendingIce: RTCIceCandidateInit[];
  isActive: () => boolean;
  isPaused: () => boolean;
  onStateChange: (state: CameraState) => void;
  PeerConnection?: typeof RTCPeerConnection;
};

export async function negotiateStudentPeerOffer({
  stream,
  socket,
  iceServers,
  peerRef,
  pendingIce,
  isActive,
  isPaused,
  onStateChange,
  PeerConnection = RTCPeerConnection,
}: StudentOfferNegotiationOptions): Promise<RTCPeerConnection> {
  closePeerConnection(peerRef.current);
  pendingIce.splice(0);
  const pc = new PeerConnection({ iceServers });
  peerRef.current = pc;
  stream.getTracks().forEach((track) => pc.addTrack(track, stream));
  pc.onicecandidate = (event) => {
    if (!isActive() || peerRef.current !== pc || !event.candidate) return;
    const payload = typeof event.candidate.toJSON === 'function' ? event.candidate.toJSON() : event.candidate;
    sendSignal(socket, { type: 'ice_candidate', payload });
  };
  const handlePeerState = (rawState: string | undefined) => {
    if (!isActive() || peerRef.current !== pc || !rawState || rawState === 'closed') return;
    if (!isPaused()) {
      onStateChange(mapConnectionState(rawState));
    }
    sendSignal(socket, { type: 'connection_state', payload: { state: mapSignalConnectionState(rawState) } });
  };
  pc.onconnectionstatechange = () => handlePeerState(pc.connectionState);
  pc.oniceconnectionstatechange = () => handlePeerState(pc.iceConnectionState);
  if (!isPaused()) {
    onStateChange('CONNECTING');
    sendSignal(socket, { type: 'connection_state', payload: { state: 'connecting' } });
  }
  const offer = await pc.createOffer();
  if (!isActive() || peerRef.current !== pc) return pc;
  await pc.setLocalDescription(offer);
  if (!isActive() || peerRef.current !== pc) return pc;
  sendSignal(socket, { type: 'offer', payload: { sdp: offer.sdp } });
  return pc;
}

export type GuardianOfferAnswerOptions = {
  sdp: string;
  socket: WebSocket;
  iceServers: RTCIceServer[];
  peerRef: { current: RTCPeerConnection | null };
  pendingIce: RTCIceCandidateInit[];
  isDisposed: () => boolean;
  onStream: (stream: MediaStream) => void;
  onStateChange: (state: CameraState) => void;
  PeerConnection?: typeof RTCPeerConnection;
  SessionDescription?: typeof RTCSessionDescription;
  IceCandidate?: typeof RTCIceCandidate;
  MediaStreamCtor?: typeof MediaStream;
};

export async function answerGuardianPeerOffer({
  sdp,
  socket,
  iceServers,
  peerRef,
  pendingIce,
  isDisposed,
  onStream,
  onStateChange,
  PeerConnection = RTCPeerConnection,
  SessionDescription = RTCSessionDescription,
  IceCandidate = RTCIceCandidate,
  MediaStreamCtor = typeof MediaStream !== 'undefined' ? MediaStream : undefined,
}: GuardianOfferAnswerOptions): Promise<RTCPeerConnection> {
  closePeerConnection(peerRef.current);
  const pc = new PeerConnection({ iceServers });
  peerRef.current = pc;
  pc.ontrack = (event) => {
    if (isDisposed() || peerRef.current !== pc) return;
    if (event.track) event.track.enabled = true;
    const incoming = event.streams?.[0] || (MediaStreamCtor ? new MediaStreamCtor([event.track]) : ({ getTracks: () => [event.track], getVideoTracks: () => [event.track] } as unknown as MediaStream));
    setStreamVideoEnabled(incoming, true);
    onStream(incoming);
    onStateChange('LIVE');
  };
  pc.onicecandidate = (event) => {
    if (isDisposed() || peerRef.current !== pc || !event.candidate) return;
    const payload = typeof event.candidate.toJSON === 'function' ? event.candidate.toJSON() : event.candidate;
    sendSignal(socket, { type: 'ice_candidate', payload });
  };
  const handlePeerState = (rawState: string | undefined) => {
    if (isDisposed() || peerRef.current !== pc || !rawState || rawState === 'closed') return;
    onStateChange(mapConnectionState(rawState));
  };
  pc.onconnectionstatechange = () => handlePeerState(pc.connectionState);
  pc.oniceconnectionstatechange = () => handlePeerState(pc.iceConnectionState);
  await pc.setRemoteDescription(new SessionDescription({ type: 'offer', sdp }));
  if (isDisposed() || peerRef.current !== pc) return pc;
  await flushPendingIceCandidates(pc, pendingIce, IceCandidate);
  if (isDisposed() || peerRef.current !== pc) return pc;
  const answer = await pc.createAnswer();
  if (isDisposed() || peerRef.current !== pc) return pc;
  await pc.setLocalDescription(answer);
  if (isDisposed() || peerRef.current !== pc) return pc;
  sendSignal(socket, { type: 'answer', payload: { sdp: answer.sdp } });
  return pc;
}

export function websocketUrl(sessionId: string, token: string, origin = typeof window === 'undefined' ? 'http://localhost/' : window.location.href) {
  const base = import.meta.env.VITE_API_BASE_URL || '/api/v1';
  const url = new URL(base, origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = `${url.pathname.replace(/\/$/, '')}/live-camera/${encodeURIComponent(sessionId)}`;
  url.searchParams.set('token', token);
  return url.toString();
}

export type CloudflareApiFn = (path: string, token: string, init?: RequestInit) => Promise<any>;

export async function publishStudentCloudflareCalls({
  sessionId,
  token,
  stream,
  peerRef,
  apiFn,
  isActive,
  isPaused,
  onStateChange,
}: {
  sessionId: string;
  token: string;
  stream: MediaStream;
  peerRef: { current: RTCPeerConnection | null };
  apiFn: CloudflareApiFn;
  isActive: () => boolean;
  isPaused: () => boolean;
  onStateChange: (state: CameraState) => void;
}): Promise<RTCPeerConnection> {
  closePeerConnection(peerRef.current);
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
    bundlePolicy: 'max-bundle',
  });
  peerRef.current = pc;
  const transceivers = stream.getTracks().map((track) => pc.addTransceiver(track, { direction: 'sendonly' }));

  const handlePeerState = (rawState: string | undefined) => {
    if (!isActive() || peerRef.current !== pc || !rawState || rawState === 'closed') return;
    if (!isPaused()) onStateChange(mapConnectionState(rawState));
  };
  pc.onconnectionstatechange = () => handlePeerState(pc.connectionState);
  pc.oniceconnectionstatechange = () => handlePeerState(pc.iceConnectionState);

  if (!isPaused()) onStateChange('CONNECTING');

  const offer1 = await pc.createOffer();
  if (!isActive() || peerRef.current !== pc) return pc;
  await pc.setLocalDescription(offer1);
  const newSession = await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/sessions/new`, token, {
    method: 'POST',
    body: JSON.stringify({ sessionDescription: { type: 'offer', sdp: pc.localDescription?.sdp } }),
  });
  if (!isActive() || peerRef.current !== pc) return pc;
  await pc.setRemoteDescription(new RTCSessionDescription(newSession.sessionDescription));

  if (pc.iceConnectionState !== 'connected' && pc.iceConnectionState !== 'completed') {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        pc.removeEventListener('iceconnectionstatechange', onIce);
        reject(new Error('Cloudflare Calls ICE connect timeout'));
      }, 10000);
      const onIce = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          window.clearTimeout(timeout);
          pc.removeEventListener('iceconnectionstatechange', onIce);
          resolve();
        } else if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
          window.clearTimeout(timeout);
          pc.removeEventListener('iceconnectionstatechange', onIce);
          reject(new Error('Cloudflare Calls ICE connection failed'));
        }
      };
      pc.addEventListener('iceconnectionstatechange', onIce);
    });
  }
  if (!isActive() || peerRef.current !== pc) return pc;

  const trackObjects = transceivers
    .filter((tr) => tr.mid && tr.sender.track)
    .map((tr) => ({
      location: 'local',
      mid: tr.mid,
      trackName: tr.sender.track!.id,
    }));

  const offer2 = await pc.createOffer();
  if (!isActive() || peerRef.current !== pc) return pc;
  await pc.setLocalDescription(offer2);
  const publishResult = await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/publish`, token, {
    method: 'POST',
    body: JSON.stringify({
      cf_session_id: newSession.sessionId,
      sessionDescription: { type: 'offer', sdp: pc.localDescription?.sdp },
      tracks: trackObjects,
    }),
  });
  if (!isActive() || peerRef.current !== pc) return pc;
  await pc.setRemoteDescription(new RTCSessionDescription(publishResult.sessionDescription));
  if (!isPaused()) onStateChange('LIVE');
  return pc;
}

export async function subscribeGuardianCloudflareCalls({
  sessionId,
  token,
  peerRef,
  apiFn,
  isDisposed,
  onStream,
  onStateChange,
}: {
  sessionId: string;
  token: string;
  peerRef: { current: RTCPeerConnection | null };
  apiFn: CloudflareApiFn;
  isDisposed: () => boolean;
  onStream: (stream: MediaStream) => void;
  onStateChange: (state: CameraState) => void;
}): Promise<RTCPeerConnection> {
  closePeerConnection(peerRef.current);
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
    bundlePolicy: 'max-bundle',
  });
  peerRef.current = pc;
  const remoteStream = new MediaStream();
  pc.ontrack = (event) => {
    if (isDisposed() || peerRef.current !== pc) return;
    if (event.track) {
      event.track.enabled = true;
      if (!remoteStream.getTracks().some((t) => t.id === event.track.id)) {
        remoteStream.addTrack(event.track);
      }
    }
    setStreamVideoEnabled(remoteStream, true);
    onStream(remoteStream);
    onStateChange('LIVE');
  };
  const handlePeerState = (rawState: string | undefined) => {
    if (isDisposed() || peerRef.current !== pc || !rawState || rawState === 'closed') return;
    onStateChange(mapConnectionState(rawState));
  };
  pc.onconnectionstatechange = () => handlePeerState(pc.connectionState);
  pc.oniceconnectionstatechange = () => handlePeerState(pc.iceConnectionState);

  onStateChange('CONNECTING');
  const subSession = await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/sessions/new`, token, {
    method: 'POST',
  });
  if (isDisposed() || peerRef.current !== pc) return pc;

  const subTracks = await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/subscribe`, token, {
    method: 'POST',
    body: JSON.stringify({ cf_session_id: subSession.sessionId }),
  });
  if (isDisposed() || peerRef.current !== pc) return pc;

  if (subTracks.requiresImmediateRenegotiation && subTracks.sessionDescription?.type === 'offer') {
    await pc.setRemoteDescription(new RTCSessionDescription(subTracks.sessionDescription));
    if (isDisposed() || peerRef.current !== pc) return pc;
    const answer = await pc.createAnswer();
    if (isDisposed() || peerRef.current !== pc) return pc;
    await pc.setLocalDescription(answer);
    await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/renegotiate`, token, {
      method: 'PUT',
      body: JSON.stringify({
        cf_session_id: subSession.sessionId,
        sessionDescription: { type: 'answer', sdp: pc.localDescription?.sdp },
      }),
    });
  }
  return pc;
}
