# Study Session Lifecycle Report

## Implemented

- Student dashboard supports Start Study, active session display, server synchronized elapsed clock, Pause, Resume and End.
- Selecting a schedule shows its title and subject; independent study is available.
- Reload restores the active session from the backend. UI elapsed seconds are initialized from the server and the timer only advances between syncs; the server remains authoritative at lifecycle transitions.
- Student and linked Guardian can inspect the active session; both roles can view completed session history with schedule, subject, state and duration.
- Backend supports start, active, pause, resume, finish and history endpoints. Ownership is checked for mutating requests. A Student cannot access another Student's session.
- Duplicate start for the same active schedule/type returns the existing session. Pause/resume/finish retries are idempotent; conflicting state transitions return 409.
- Backend computes elapsed wall time, break time and study duration. Paused time is excluded from `valid_duration_seconds` and `study_duration_seconds`.

## API

- `POST /api/v1/study-sessions/start`
- `GET /api/v1/study-sessions/active`
- `POST /api/v1/study-sessions/{id}/pause`
- `POST /api/v1/study-sessions/{id}/resume`
- `POST /api/v1/study-sessions/{id}/finish`
- `GET /api/v1/study-sessions/history`

## Schema boundary

The current `study_sessions` schema has no pause event/history table. The implementation uses its existing `status`, `break_duration_seconds`, and `updated_at` fields to retain the current pause timestamp and accumulated break duration. The `updated_at` column is required to start a session; if it is missing, the backend returns 409 rather than claim pause state can be recovered. Individual pause/resume timestamps are not retained as an audit trail. For that, add a separate `study_session_events` table or pause interval columns via a reviewed development migration. No production migration was run.

## Files changed

- `backend/app/main.py`: lifecycle transitions, duration calculation, role/ownership checks, active view and history.
- `backend/tests/test_authorization.py`: SQLite fixture timestamp and lifecycle, duplicate, duration and access tests.
- `frontend/src/App.tsx`: student controls, reload recovery, Guardian active status/history.
- `frontend/src/style.css`: session panel and clock styling.
- `frontend/src/locales/en.ts`, `frontend/src/locales/vi.ts`: bilingual UI labels and messages.

## Test evidence

- `pytest -q` in `backend`: 37 passed, 1 failed. The remaining failure is the unrelated pre-existing timetable parsing test; the working copy has escaped/mojibake Vietnamese text while Git HEAD has normal UTF-8 text.
- Focused session lifecycle tests: 3 passed, including start, pause, resume, end, duplicate start, reload-facing active query, unauthorized access and duration excluding pause.
- `npm test` in `frontend`: 12 passed.
- `npm run build` in `frontend`: passed.
- Tests use temporary SQLite. No production database writes, commits, pushes or deployments were performed.
