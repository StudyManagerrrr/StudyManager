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

export type StudentCloudflarePublishOptions = {
  sessionId: string;
  token: string;
  stream: MediaStream;
  peerRef: { current: RTCPeerConnection | null };
  apiFn: CloudflareApiFn;
  isActive: () => boolean;
  isPaused: () => boolean;
  onStateChange: (state: CameraState) => void;
  PeerConnection?: typeof RTCPeerConnection;
  SessionDescription?: typeof RTCSessionDescription;
};

export async function publishStudentCloudflareCalls({
  sessionId,
  token,
  stream,
  peerRef,
  apiFn,
  isActive,
  isPaused,
  onStateChange,
  PeerConnection = RTCPeerConnection,
  SessionDescription = RTCSessionDescription,
}: StudentCloudflarePublishOptions): Promise<RTCPeerConnection> {
  if (!isActive()) {
    throw new Error('Student camera is no longer active');
  }
  closePeerConnection(peerRef.current);
  const pc = new PeerConnection({
    iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
    bundlePolicy: 'max-bundle',
  });
  peerRef.current = pc;

  const abortIfStale = () => {
    if (!isActive() || peerRef.current !== pc) {
      if (peerRef.current === pc) peerRef.current = null;
      closePeerConnection(pc);
      return true;
    }
    return false;
  };

  const handlePeerState = (source: 'connectionState' | 'iceConnectionState', rawState: string | undefined) => {
    if (!rawState) return;
    console.info(`[LiveCamera] ${source}`, { role: 'STUDENT', sessionId, state: rawState });
    if (!isActive() || peerRef.current !== pc || rawState === 'closed') return;
    if (!isPaused()) onStateChange(mapConnectionState(rawState));
  };
  pc.onconnectionstatechange = () => handlePeerState('connectionState', pc.connectionState);
  pc.oniceconnectionstatechange = () => handlePeerState('iceConnectionState', pc.iceConnectionState);

  if (!isPaused()) onStateChange('CONNECTING');

  const newSession = await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/sessions/new`, token, {
    method: 'POST',
  });
  if (abortIfStale()) return pc;
  const cfSessionId = newSession?.sessionId;
  if (!cfSessionId || typeof cfSessionId !== 'string') {
    throw new Error('Cloudflare Calls sessions/new did not return a sessionId');
  }
  console.info('[LiveCamera] sessions/new', { role: 'STUDENT', sessionId, cfSessionId });

  const tracks = stream.getTracks();
  if (!tracks.length) {
    throw new Error('No local media tracks available to publish');
  }
  const transceivers = tracks.map((track) => pc.addTransceiver(track, { direction: 'sendonly' }));

  const offer = await pc.createOffer();
  if (abortIfStale()) return pc;
  await pc.setLocalDescription(offer);
  if (abortIfStale()) return pc;

  const trackObjects = transceivers
    .filter((tr) => tr.mid !== null && tr.mid !== undefined && tr.sender?.track)
    .map((tr, index) => ({
      location: 'local' as const,
      mid: String(tr.mid),
      trackName: tr.sender.track!.id || `camera-track-${index}`,
    }));
  if (!trackObjects.length) {
    throw new Error('Cloudflare Calls publish failed: no transceiver mids were assigned');
  }
  const offerSdp = pc.localDescription?.sdp || offer.sdp;
  if (!offerSdp) {
    throw new Error('Cloudflare Calls publish failed: missing local offer SDP');
  }

  console.info('[LiveCamera] tracks/new', {
    role: 'STUDENT',
    sessionId,
    cfSessionId,
    trackCount: trackObjects.length,
    mids: trackObjects.map((item) => item.mid),
  });

  const publishResult = await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/publish`, token, {
    method: 'POST',
    body: JSON.stringify({
      cf_session_id: cfSessionId,
      sessionDescription: { type: 'offer', sdp: offerSdp },
      tracks: trackObjects,
    }),
  });
  if (abortIfStale()) return pc;

  if (!publishResult?.sessionDescription?.sdp) {
    throw new Error('Cloudflare Calls publish did not return an SDP answer');
  }
  await pc.setRemoteDescription(new SessionDescription(publishResult.sessionDescription));
  if (abortIfStale()) return pc;

  console.info('[LiveCamera] publish complete', {
    role: 'STUDENT',
    sessionId,
    cfSessionId,
    iceConnectionState: pc.iceConnectionState,
    connectionState: pc.connectionState,
  });

  if (
    !isPaused()
    && (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed')
  ) {
    onStateChange('LIVE');
  }
  return pc;
}

export type GuardianCloudflareSubscribeOptions = {
  sessionId: string;
  token: string;
  peerRef: { current: RTCPeerConnection | null };
  apiFn: CloudflareApiFn;
  isDisposed: () => boolean;
  onStream: (stream: MediaStream) => void;
  onStateChange: (state: CameraState) => void;
  PeerConnection?: typeof RTCPeerConnection;
  SessionDescription?: typeof RTCSessionDescription;
  MediaStreamCtor?: typeof MediaStream;
};

export async function subscribeGuardianCloudflareCalls({
  sessionId,
  token,
  peerRef,
  apiFn,
  isDisposed,
  onStream,
  onStateChange,
  PeerConnection = RTCPeerConnection,
  SessionDescription = RTCSessionDescription,
  MediaStreamCtor = typeof MediaStream !== 'undefined' ? MediaStream : undefined,
}: GuardianCloudflareSubscribeOptions): Promise<RTCPeerConnection> {
  if (isDisposed()) {
    throw new Error('Guardian camera subscriber is disposed');
  }
  closePeerConnection(peerRef.current);
  const pc = new PeerConnection({
    iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
    bundlePolicy: 'max-bundle',
  });
  peerRef.current = pc;

  const abortIfDisposed = () => {
    if (isDisposed() || peerRef.current !== pc) {
      if (peerRef.current === pc) peerRef.current = null;
      closePeerConnection(pc);
      return true;
    }
    return false;
  };

  const fallbackTracks: MediaStreamTrack[] = [];
  pc.ontrack = (event) => {
    if (isDisposed() || peerRef.current !== pc) return;
    const track = event.track;
    if (track) {
      track.enabled = true;
    }
    console.info('[LiveCamera] ontrack', {
      role: 'GUARDIAN',
      sessionId,
      kind: track?.kind,
      readyState: track?.readyState,
      streamCount: event.streams?.length ?? 0,
    });
    let incoming: MediaStream;
    if (event.streams?.[0]) {
      incoming = event.streams[0];
    } else {
      if (track && !fallbackTracks.some((t) => t.id === track.id)) {
        fallbackTracks.push(track);
      }
      incoming = MediaStreamCtor
        ? new MediaStreamCtor([...fallbackTracks])
        : ({
          getTracks: () => [...fallbackTracks],
          getVideoTracks: () => fallbackTracks.filter((t) => !t.kind || t.kind === 'video'),
        } as unknown as MediaStream);
    }
    setStreamVideoEnabled(incoming, true);
    onStream(incoming);
    onStateChange('LIVE');
  };

  const handlePeerState = (source: 'connectionState' | 'iceConnectionState', rawState: string | undefined) => {
    if (!rawState) return;
    console.info(`[LiveCamera] ${source}`, { role: 'GUARDIAN', sessionId, state: rawState });
    if (isDisposed() || peerRef.current !== pc || rawState === 'closed') return;
    onStateChange(mapConnectionState(rawState));
  };
  pc.onconnectionstatechange = () => handlePeerState('connectionState', pc.connectionState);
  pc.oniceconnectionstatechange = () => handlePeerState('iceConnectionState', pc.iceConnectionState);

  onStateChange('CONNECTING');
  const subSession = await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/sessions/new`, token, {
    method: 'POST',
  });
  if (abortIfDisposed()) return pc;
  const cfSessionId = subSession?.sessionId;
  if (!cfSessionId || typeof cfSessionId !== 'string') {
    throw new Error('Cloudflare Calls sessions/new did not return a sessionId');
  }
  console.info('[LiveCamera] sessions/new', { role: 'GUARDIAN', sessionId, cfSessionId });

  const subTracks = await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/subscribe`, token, {
    method: 'POST',
    body: JSON.stringify({ cf_session_id: cfSessionId }),
  });
  if (abortIfDisposed()) return pc;

  console.info('[LiveCamera] tracks/new', {
    role: 'GUARDIAN',
    sessionId,
    cfSessionId,
    requiresImmediateRenegotiation: Boolean(subTracks?.requiresImmediateRenegotiation),
    sdpType: subTracks?.sessionDescription?.type ?? null,
  });

  if (subTracks?.sessionDescription?.type === 'offer') {
    await pc.setRemoteDescription(new SessionDescription(subTracks.sessionDescription));
    if (abortIfDisposed()) return pc;
    const answer = await pc.createAnswer();
    if (abortIfDisposed()) return pc;
    await pc.setLocalDescription(answer);
    if (abortIfDisposed()) return pc;
    const answerSdp = pc.localDescription?.sdp || answer.sdp;
    if (!answerSdp) {
      throw new Error('Cloudflare Calls renegotiate failed: missing local answer SDP');
    }
    console.info('[LiveCamera] renegotiate', {
      role: 'GUARDIAN',
      sessionId,
      cfSessionId,
      sdpType: 'answer',
    });
    await apiFn(`/live-camera/${encodeURIComponent(sessionId)}/cf/renegotiate`, token, {
      method: 'PUT',
      body: JSON.stringify({
        cf_session_id: cfSessionId,
        sessionDescription: { type: 'answer', sdp: answerSdp },
      }),
    });
    if (abortIfDisposed()) return pc;
  } else if (subTracks?.requiresImmediateRenegotiation) {
    throw new Error('Cloudflare Calls subscribe expected an SDP offer for renegotiation');
  }

  return pc;
}
