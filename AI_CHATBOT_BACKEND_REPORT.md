# AI Chatbot Backend Report

## Implemented

- Extended `backend/app/services/ai.py` with real OpenAI-compatible chat completions using `AI_API_KEY`, `AI_BASE_URL`, and `AI_MODEL` from environment settings. Timeout is 30 seconds with a 5 second connect timeout; provider failures and invalid/empty responses are normalized. No mock or canned responses are used in runtime.
- Added conversation create/list/history/delete and send-message endpoints. Messages are stored per authenticated owner; conversations are checked before reads, writes, and deletes.
- Chat requests include a bounded conversation context (last 16 messages and at most 24,000 characters), an 8,000 character user input limit and 16,000 character output limit. System prompt supports Vietnamese/English tutoring, conceptual explanations, step-by-step learning, summaries and review questions.
- Per-user rate limit: 20 chat requests per rolling 60 seconds per backend process. Sensitive message content, prompts, provider URL/key and provider errors are not logged or returned.
- User message persists before provider invocation. Assistant response is persisted only after provider output validation. Provider unavailable returns 503; timeout returns 504; invalid provider response returns 502. No fabricated fallback is returned.

## API

- `POST /api/v1/ai/conversations` — create.
- `GET /api/v1/ai/conversations` — list current user's conversations.
- `GET /api/v1/ai/conversations/{id}/messages` — retrieve history.
- `POST /api/v1/ai/conversations/{id}/messages` — send chat message and receive provider response.
- `DELETE /api/v1/ai/conversations/{id}` — delete conversation and its messages.

## Database boundary

The current reflected schema has no conversation/message tables. The API uses `ai_conversations` and `ai_chat_messages` and returns 503 when they are absent or incomplete. A development-only SQL proposal is in `backend/migrations/20261129_ai_chat_conversations.sql`; it was not applied. Production database was not written.

The per-process rate limiter does not coordinate across multiple worker processes; use a shared Redis/database limiter for multi-worker deployments.

## Automated tests

Tests inject `MockChatProvider` only in pytest; runtime always instantiates the configured real provider. Coverage includes conversation CRUD, ownership, context continuity, blank/oversized input, unavailable provider, timeout and rate limit.

- Focused chatbot tests: 3 passed.
- Full backend pytest: 40 passed, 1 failed in unrelated timetable parsing due to escaped/mojibake Vietnamese fixture text in the working copy.
- Vitest: 12 passed.
- Frontend build: passed.

## Files changed

- `backend/app/services/ai.py` — provider chat API, timeout and response validation.
- `backend/app/main.py` — conversation and chat endpoints, ownership, bounded context, rate limiting.
- `backend/app/errors.py` — conversation not-found mapping.
- `backend/tests/test_authorization.py` — temporary SQLite chat tables and mock-provider tests.
- `backend/migrations/20261129_ai_chat_conversations.sql` — unapplied development schema proposal.
