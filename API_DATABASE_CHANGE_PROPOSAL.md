# Đề xuất thay đổi API và database — Assignment submission/review

## Hiện trạng

`learning_tasks` có `status`, `completed_at`, `due_at`, `estimated_minutes`, `title`, `description`, `student_id`, `created_by`, `subject_id`. Không có submission body, attachment relation, reviewer, feedback hay revision history. Không thêm các thuộc tính này vào bảng production bằng suy đoán.

## Đề xuất schema cho môi trường dev riêng

Tạo bảng `task_submissions`: `id`, `task_id`, `student_id`, `revision_number`, `content`, `status` (`SUBMITTED`, `NEEDS_REVISION`, `COMPLETED`), `reviewed_by`, `feedback`, `submitted_at`, `reviewed_at`, `created_at`; unique `(task_id, revision_number)` và FK tới task/user. Tệp đính kèm cần bảng riêng liên kết tới submission cùng metadata lưu trữ riêng tư.

Giữ lịch sử submission bất biến; trạng thái hiện tại của task là projection từ submission mới nhất. Ràng buộc role/ownership phải được kiểm tra trong cùng transaction.

## API đề nghị

- `POST /api/v1/assignments` guardian tạo.
- `GET/PATCH/DELETE /api/v1/assignments/{id}` guardian scope; DELETE nên archive nếu schema hỗ trợ, không xóa cascade.
- `POST /api/v1/assignments/{id}/submissions` Student nộp/re-nộp.
- `GET /api/v1/assignments/{id}/submissions` Guardian liên kết xem.
- `POST /api/v1/assignment-submissions/{id}/review` Guardian gửi `COMPLETED` hoặc `NEEDS_REVISION` và feedback.

Không áp dụng trước khi mapping được đối chiếu và migration review trên database phát triển riêng.


## Assignment submissions (2026-11-30)
Apply `backend/migrations/20261130_assignment_submissions.sql` only to a reviewed development database. The proposal adds immutable revision rows without changing existing `learning_tasks`; submission status is DRAFT/SUBMITTED/NEEDS_REVISION/COMPLETED. No production migration was run.

## AI PDF context (2026-12-01)

Apply `backend/migrations/20261201_ai_pdf_context.sql` only after the AI conversation migration, and only to a reviewed non-production database. It adds private PDF metadata, page-aware extracted chunks, last-used PDF context per conversation, and source citations on assistant messages. PDF bytes stay on a private filesystem location configured with `PDF_STORAGE_DIR`; they are not served by a public route and are not stored in TiDB. The extraction pipeline uses the existing `pypdf` dependency; scanned PDFs fail with an explicit no-text/OCR-unavailable status. No production migration or file upload was performed.
