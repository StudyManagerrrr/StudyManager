# AI Chatbot Frontend Implementation Report

## Completed

- Added a Student AI chat workspace with separate Student and AI messages, timestamps, auto-scroll, Enter-to-send, Shift+Enter newline behavior, send locking, and a processing indicator.
- Added conversation history loading, creation, opening, deletion with confirmation, and list refresh after successful messages. The backend does not provide a rename API, so rename controls are not shown.
- Added localized Vietnamese and English UI, responsive history collapse, Light/Dark styling, empty/loading/error states, and a retry action.
- Added safe basic Markdown rendering for paragraphs, line breaks, lists, emphasis, inline code, and fenced code blocks. AI text is rendered as React text/elements; arbitrary HTML is not injected or executed.
- Kept Guardian's existing AI analysis screen unchanged. The chat UI is available to Student accounts.
- Added a localized development-only migration hint when the conversation storage schema is missing or incomplete.

## Files changed

- `frontend/src/AIChat.tsx` - Student chat UI, conversation API integration, and safe text formatting.
- `frontend/src/AIChat.test.tsx` - Chat, conversation history, create/send, loading/retry, delete confirmation, migration hint, role-token forwarding, and HTML safety tests.
- `frontend/src/App.tsx` - Mounts the chat for Student on the AI page.
- `frontend/src/style.css` - Chat layout, responsive behavior, and Light/Dark styling.
- `frontend/src/locales/en.ts` and `frontend/src/locales/vi.ts` - Chat labels and AI-specific errors.
- `AI_CHATBOT_FRONTEND_IMPLEMENTATION_REPORT.md` - This report.

No backend source, API schema, database schema, or migration file was changed for this task.

## API integration

Uses the existing authenticated frontend `api()` client and its configured base URL/token handling:

- `GET /api/v1/ai/conversations` - list the authenticated user's conversations.
- `POST /api/v1/ai/conversations` - create a conversation.
- `GET /api/v1/ai/conversations/{conversation_id}/messages` - load message history.
- `POST /api/v1/ai/conversations/{conversation_id}/messages` - send content and receive the persisted user and AI messages.
- `DELETE /api/v1/ai/conversations/{conversation_id}` - delete a conversation and its messages.

The backend applies conversation ownership checks and scopes list/history/message queries by the authenticated user. A backend authorization test in the full suite verifies another Student receives 404 for a conversation they do not own. The frontend passes the current authenticated token through the shared API client.

The backend does not expose conversation rename, so that optional action is unavailable. AI responses are request/response (not streamed) with the current API.

## Database and migration

The existing development migration is `backend/migrations/20261129_ai_chat_conversations.sql`. It creates `ai_conversations` and `ai_chat_messages`; it was not executed. If the backend reports missing/incomplete chat storage, the chat UI now displays this migration path and explicitly identifies the development database requirement. Apply it only through the repository's reviewed non-production migration procedure.

## Test results

- `pytest backend/tests -q` - PASS: 45 passed. Two existing FastAPI `on_event` deprecation warnings were emitted.
- `npm test -- --run` (from `frontend/`) - PASS: 7 test files, 26 tests passed.
- `npm run build` (from `frontend/`) - PASS: TypeScript compilation and Vite production build completed.

Automated frontend API tests use mocked API responses. Existing backend conversation tests use a mock AI provider and cover CRUD, context, input validation, rate limiting, provider errors/timeouts, and owner isolation.

## Not verified / remaining limits

- A real AI provider request was not made; provider credentials, network availability, and actual generated responses were not verified.
- Responsive behavior and Light/Dark presentation are implemented in CSS and covered indirectly by component/build checks, but were not visually verified in real desktop/mobile browsers.
- Conversation rename is not implemented because the existing backend API has no rename endpoint.
- AI response streaming is not available in the existing backend API.

No production database, TiDB, or external AI service was accessed. No commit, push, or deploy was performed.
