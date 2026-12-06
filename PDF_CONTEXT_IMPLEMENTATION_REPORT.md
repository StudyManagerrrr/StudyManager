# PDF Context Integration Report

## Delivered

- Students can upload, list, inspect, retry processing, and delete private PDF study documents from the AI chat screen.
- Upload validation checks the `.pdf` filename, declared MIME type, `%PDF-` signature, and configured byte limit before writing the file. Files use generated storage keys and are stored outside the public frontend tree.
- PDF processing runs as a FastAPI background task. `pypdf` extracts text page by page, reports page numbers, rejects empty, scanned/no-text, malformed, password-protected, oversized, and over-page-limit PDFs, and records explicit processing status and failure code.
- Extracted text is split into overlapping page-aware chunks. When a Student sends a chat message with up to five selected ready documents, the backend ranks only that Student's chunks with lexical term overlap, caps selected chunks and total context size, and adds them to the existing AI provider request.
- The AI instruction treats PDF text as untrusted data, asks the model to prioritize the selected excerpts, state when no relevant evidence is present, and cite sources as `[Source: filename, p. N]`. Source metadata is stored with the assistant message and returned in conversation history.
- The selected document set is saved per conversation and restored when reopening it. Deleting a PDF removes its file, chunks, saved context links, and related source rows.
- The Student UI has upload, processing/ready/failed states, retry and delete controls, context selection, current-context indicators, and page citations. Conversation history, markdown-safe rendering, and Vietnamese/English translations remain integrated.

## API

- `POST /api/v1/ai/documents` — upload PDF; returns `202` with document processing metadata.
- `GET /api/v1/ai/documents` — list the authenticated Student's PDFs.
- `GET /api/v1/ai/documents/{document_id}` — inspect processing status.
- `POST /api/v1/ai/documents/{document_id}/retry` — retry a failed document.
- `DELETE /api/v1/ai/documents/{document_id}` — delete the PDF and dependent extracted/context/source data.
- `GET /api/v1/ai/conversations/{conversation_id}/documents` — read the selected PDF context for an owned conversation.
- `POST /api/v1/ai/conversations/{conversation_id}/messages` — existing chat endpoint, extended to accept `document_ids` and return source citations.

PDF routes and context retrieval require an authenticated Student and scope document operations to that Student. Foreign document/conversation IDs resolve as not found. There is no public file-serving endpoint. Missing database migration is returned as an actionable `AI_STORAGE_UNAVAILABLE` error.

## Database and storage

Migration proposal: [20261201_ai_pdf_context.sql](backend/migrations/20261201_ai_pdf_context.sql). It adds:

- `ai_pdf_documents` for owner, filename, private storage key, size, processing state, page count, and failure metadata.
- `ai_pdf_chunks` for extracted text with page and chunk indexes.
- `ai_pdf_conversation_documents` for selected context remembered per conversation.
- `ai_pdf_message_sources` for persisted source citations attached to assistant messages.

Apply after the existing AI conversation migration, only in a reviewed development environment. No migration was run and no production TiDB data was read or written.

Private filesystem storage is configurable through `PDF_STORAGE_DIR` (default: `backend/storage/private-pdf`). Limits are centralized in backend settings: 20 MiB per upload, 300 pages, 500,000 extracted characters, 1,200-character chunks with 180-character overlap. Limits can be adjusted through environment configuration within validation bounds.

## Retrieval and processing library

The implementation uses the already-installed `pypdf` dependency; no heavy model or OCR system was added. Retrieval is bounded lexical ranking over page-aware chunks (at most six chunks and 10,000 context characters per request). It does not send the full PDF to the provider. Scanned PDFs without extractable text fail explicitly with OCR unavailable; no OCR result is fabricated.

## Files changed for this task

- Backend: `backend/app/core/config.py`, `backend/app/errors.py`, `backend/app/main.py`, `backend/app/services/pdf_context.py`, `backend/tests/test_authorization.py`.
- Migration/config docs: `backend/migrations/20261201_ai_pdf_context.sql`, `.env.example`, `API_DATABASE_CHANGE_PROPOSAL.md`.
- Frontend: `frontend/src/AIChat.tsx`, `frontend/src/AIChat.test.tsx`, `frontend/src/App.tsx`, `frontend/src/style.css`, `frontend/src/locales/en.ts`, `frontend/src/locales/vi.ts`.

The shared working tree also contains changes and reports from earlier tasks; this list identifies the files involved in PDF context integration.

## Verification

- `pytest backend/tests -q` — **50 passed**, 2 FastAPI `on_event` deprecation warnings.
- `npm test -- --run` — **28 passed** across 7 test files.
- `npm run build` — **passed** (`tsc -b` and Vite production build).
- Tests cover valid upload and extraction/page metadata, invalid type/size, empty/scanned/corrupt/password-protected PDFs, processing retry, ownership, selected-context isolation, no-match behavior, source citations/history, remembered conversation context, deletion cleanup, and UI upload/selection/loading/error/history behavior.

## Limits and verification status

- **Live AI provider: NOT VERIFIED.** Automated backend chat tests use a mock provider. The implementation routes retrieved excerpts through the existing provider interface, but no live credentials/provider call was exercised.
- OCR is not implemented. PDFs that contain only scanned images are reported as unsupported due to no extractable text.
- Retrieval is lexical rather than embedding/semantic search; relevant passages may be missed when wording differs substantially from the question.
- Frontend tests run in the automated test environment; a real browser-to-provider PDF chat session was not manually verified.
- No production migration, deployment, commit, push, or production database write was performed.
