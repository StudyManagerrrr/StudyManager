# Core Study Workflow Report

## Verified source state
- Guardian assignment CRUD and Student assignment progress exist; submission/review lifecycle is absent from `learning_tasks` and API. `API_DATABASE_CHANGE_PROPOSAL.md` documents the schema gap.
- Study Session start/active/pause/resume/finish/history exist. Camera opt-in frontend and authenticated WebSocket signaling are present; browser media transfer remains unverified.
- AI chat backend CRUD/send endpoints and provider integration exist. The frontend AI page currently remains a placeholder in source; no user-facing conversation workflow is integrated.
- Guardian linked active Study Session API and camera viewer UI exist. Conversation persistence requires `ai_conversations` and `ai_chat_messages` development migration, not applied.

## Core workflow status
Core workflow is PARTIAL. Assignment creation, study session and camera consent are implemented in pieces. Assignment submission/review and AI chatbot frontend integration are missing. No claim is made that the complete Guardian→Student→review loop works end-to-end.

## Data and safety
All automated tests use temporary SQLite. No TiDB migration/data writes, commits, pushes or deployment were performed.
