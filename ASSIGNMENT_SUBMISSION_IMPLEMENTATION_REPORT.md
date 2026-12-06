# Assignment Submission Implementation Report

## Files changed
- `backend/app/main.py`: submission storage access, draft/create/update, submit/idempotent replay, list/history, Guardian review/revision endpoints and task status projection.
- `backend/tests/test_authorization.py`: temporary SQLite submission table, lifecycle/security test, UTF-8 timetable fixture repair.
- `backend/migrations/20261130_assignment_submissions.sql`: unapplied development migration.
- `API_DATABASE_CHANGE_PROPOSAL.md`: migration reference.
- `frontend/src/App.tsx`: Student draft editor/submit UI and Guardian review UI.
- `frontend/src/locales/en.ts`, `frontend/src/locales/vi.ts`: submission labels.

## API
- `GET /api/v1/assignments/{task_id}/submissions` list/history.
- `POST /api/v1/assignments/{task_id}/submissions/draft` create/update draft.
- `POST /api/v1/assignments/{task_id}/submissions/submit` submit or resubmit; replay of a submitted revision is idempotent.
- `POST /api/v1/assignments/{task_id}/submissions/{submission_id}/review` Guardian completes or requests revision.

## Lifecycle/security
Assignment status projection: TODO → IN_PROGRESS → SUBMITTED → NEEDS_REVISION → SUBMITTED (new revision) → COMPLETED. Submission revisions are separate immutable rows after submit. Student ownership is checked for writes; Guardian assignment access is limited by linked Student scope. Foreign access returns 404. Existing assignments are unchanged.

## Migration
`assignment_submissions` migration is for reviewed development DB only and was not run. No TiDB writes or production schema changes. File uploads are not implemented.

## Verification (2026-11-30)
- Fixture-only timetable test: passed after replacing mojibake with correct UTF-8 literal; production parser was not changed.
- `pytest backend/tests -q`: 45 passed.
- `npm run build`: passed before final locale recovery.
- `npm test -- --run`: 16 passed, 4 failed in settings UI/i18n tests after restoring locale dictionaries; the prior settings-specific translation keys are currently incomplete. This is a known remaining frontend regression and must be fixed before considering the task complete.

No commit, push, deployment, production migration or production data write was performed.
