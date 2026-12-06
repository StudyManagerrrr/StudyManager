# Integration Test Report

## Modules/source review
Assignment CRUD/progress, Study Session lifecycle, AI backend, camera signaling and camera UI are present in source. AI frontend is still a placeholder. Assignment submission/review API and schema are absent.

## Test evidence (2026-11-30)
- `pytest backend/tests -q`: 43 passed, 1 failed. Remaining failure: `test_guardian_natural_timetable_preview_and_import`, caused by escaped/mojibake Vietnamese fixture text in the working tree.
- `npm test -- --run`: 20 passed, 6 files.
- `npm run build`: passed.
- Browser E2E: NOT VERIFIED; no two-context browser session was executed.
- WebRTC real video: NOT VERIFIED.
- Real AI provider: NOT VERIFIED; automated chatbot tests use MockChatProvider.

## Gaps and risk
- No assignment submission/review/revision endpoints/schema.
- AI chat UI and PDF-context integration absent.
- Conversation DB migration unapplied; chat endpoints return 503 until schema exists.
- Camera media transfer requires actual two-browser and network validation.
- Per-process in-memory signaling/rate limits are not multi-worker coordinated.

No production database writes, migrations, commits, pushes or deployments.
