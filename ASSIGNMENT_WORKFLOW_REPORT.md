# Báo cáo quy trình Assignment

Trạng thái: triển khai phần tương thích với schema hiện có. `learning_tasks` hỗ trợ phân công, deadline và tiến độ cơ bản, nhưng không có cấu trúc submission, review, feedback hoặc revision. Không ghi TiDB production và không chạy migration.

## Phần được phép triển khai

- Guardian tạo/xem/chỉnh sửa/archive assignment trong phạm vi Student đã liên kết; có thể gắn môn học, mô tả, deadline và thời lượng dự kiến.
- Student xem assignment của mình, deadline, bắt đầu và đánh dấu hoàn tất. Guardian có thể theo dõi trạng thái trong danh sách.
- UI riêng theo vai trò, modal tạo/sửa, xác nhận archive/hoàn tất, loading/empty/error/success và bản dịch Việt/Anh.
- Lifecycle hiện hỗ trợ: `TODO → IN_PROGRESS → COMPLETED`. Không giả lập `SUBMITTED` hay `NEEDS_REVISION`.

## Schema gap

Submission, feedback, NEEDS_REVISION và nộp lại chưa thể triển khai bền vững. Xem đề xuất riêng tại `API_DATABASE_CHANGE_PROPOSAL.md`.

## API

- `POST /api/v1/assignments` — Guardian tạo assignment.
- `GET /api/v1/assignments` và `GET /api/v1/assignments/{id}` — danh sách/chi tiết theo quan hệ Student.
- `PATCH /api/v1/assignments/{id}` — Guardian sửa thông tin.
- `DELETE /api/v1/assignments/{id}` — Guardian archive nếu schema có `is_active`; nếu không endpoint trả 409.
- `PATCH /api/v1/assignments/{id}/status` — Student cập nhật `IN_PROGRESS` hoặc `COMPLETED` theo rule backend.

## File thay đổi

- `backend/app/main.py`: chỉnh due date, endpoint Guardian sửa/archive.
- `backend/tests/test_authorization.py`: SQLite test tạo/list/ownership, cập nhật trạng thái, sửa/archive.
- `frontend/src/App.tsx`, `frontend/src/style.css`: form và trang assignment theo vai trò.
- `frontend/src/locales/en.ts`, `frontend/src/locales/vi.ts`: chuỗi thao tác assignment.
- `API_DATABASE_CHANGE_PROPOSAL.md`: thiết kế schema submission/review riêng.

## Kiểm thử

Chạy pytest trên SQLite tạm, Vitest và frontend build. Không kiểm thử ghi TiDB.

## Test evidence

- `pytest -q` (backend): 35 passed, 1 failed. Failure ngoài assignment: `test_guardian_natural_timetable_preview_and_import`; test trong Git HEAD chứa chuỗi UTF-8 literal nhưng bản làm việc hiện tại chứa escape/mojibake (`\xe1...`) nên parser không nhận diện được. Các test workflow assignment đều qua.
- `npm test` (frontend): 12 passed.
- `npm run build` (frontend): passed.
- Tests dùng SQLite tạm. Không chạy lệnh ghi dữ liệu lên TiDB production.
