# Updated Feature Test Matrix

| Test ID | Feature | Scenario | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|
| INT-01 | Backend authorization | Existing pytest authorization suite | Ownership/role enforcement | 43 pass; unrelated timetable fixture fails | PARTIAL | `pytest backend/tests -q` |
| INT-02 | Frontend | Vitest suite | Tests pass | 20 tests / 6 files pass | PASS | `npm test -- --run` |
| INT-03 | Build | Frontend production build | Build succeeds | Succeeds | PASS | `npm run build` |
| ASG-01 | Assignment | Guardian create, Student list/progress | Scoped assignment | Existing backend tests cover CRUD/progress | PARTIAL | backend pytest; no submission lifecycle |
| ASG-02 | Submission/review | Student submit and Guardian feedback | Persisted submission/review | API/schema absent | FAIL | Source inspection; proposal file |
| SES-01 | Study Session | Start/pause/resume/end/duration | Correct transitions/duration | SQLite lifecycle tests pass | PASS | backend pytest session tests |
| AI-01 | AI Chat API | CRUD/context/provider errors | Persist owner-scoped context | Mock-provider tests pass; schema migration required | PARTIAL | backend pytest; migration unapplied |
| AI-02 | AI Chat UI | Student chats and reloads history | Usable UI | AI page placeholder | FAIL | `frontend/src/App.tsx` source |
| CAM-01 | Camera authorization/signaling | WebSocket auth/consent/cleanup | Reject unauthorized, relay valid signals | Signaling tests pass | PARTIAL | focused backend tests |
| CAM-02 | Real media | Two browser contexts transfer video | Guardian receives live media | Not exercised | NOT VERIFIED | No browser/media evidence |
| INT-04 | Full workflow E2E | Guardian assignment through review/session | End-to-end complete | Not run; required endpoints missing | NOT VERIFIED | No E2E run |
| DOC-01 | PDF context | AI uses extracted PDF text | Only extracted text used | Not integrated | NOT VERIFIED | No implementation evidence |
