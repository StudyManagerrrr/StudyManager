# Live Camera WebRTC Signaling Report

## Implemented

- FastAPI WebSocket signaling endpoint: `/api/v1/live-camera/{study_session_id}`.
- Access token is validated against signature, expiry, active user and active server-side login session before WebSocket acceptance.
- Student can join only their own active Study Session. Guardian can join only when an active Guardian–Student relationship exists for that session's Student.
- Explicit Student `consent` is required before offers or Student ICE candidates are relayed. Guardian has no message that can grant camera consent or turn capture on.
- Validated signaling messages: consent, offer, answer, ICE candidate, connection state, pause, resume, end. SDP and ICE payload sizes and required keys are bounded.
- One Student publisher per session. Offer routes Student → Guardian; answer and ICE candidates relay only within the authorized room.
- Camera state is ephemeral and limited to DISABLED, CONSENT_PENDING, CONNECTING, LIVE, PAUSED, DISCONNECTED, ENDED. No camera state is written to TiDB.
- Student disconnect clears consent and marks DISCONNECTED. Empty rooms are removed. Rooms expire after four hours. Study Session status is checked at room join; finishing the Study Session marks the room ENDED and revokes consent. Connected sockets clean up on their next signaling frame, disconnect or room expiry. Idle sockets are not force-closed immediately by a background task manager.
- STUN/TURN configuration is read from `WEBRTC_STUN_URLS`, `WEBRTC_TURN_URLS`, `WEBRTC_TURN_USERNAME`, `WEBRTC_TURN_CREDENTIAL`. ICE configuration is delivered only after authorization.
- No video is sent through HTTP polling, stored in TiDB or recorded by the server.

## Testing

- WebSocket auth, linked Guardian/foreign Guardian, Student session ownership, consent gate, offer/answer/ICE relay, invalid SDP, disconnect and room cleanup are covered using FastAPI TestClient.
- WebRTC media, browser permissions, actual camera capture, STUN/TURN connectivity and real network reconnect behavior: **NOT VERIFIED**. No browser runtime/media device was available in this environment; WebSocket tests verify signaling only.

## Files changed

- `backend/app/main.py`: authenticated WebSocket signaling and ephemeral camera room lifecycle.
- `backend/app/core/config.py`: STUN/TURN environment configuration.
- `.env.example`: ICE environment variables (credentials blank).
- `backend/tests/test_authorization.py`: WebSocket signaling/auth/cleanup tests.

No migration or database write was performed. No commit, push or deployment was performed.


## Test run

- Full pytest -q: 42 passed, 1 failed in the existing unrelated timetable parsing test (escaped/mojibake Vietnamese fixture).
- Focused live-camera WebSocket tests: 2 passed.
- WebRTC browser/media verification: **NOT VERIFIED**.

