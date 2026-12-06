# Ma trận kiểm thử tính năng

Ngày chạy: 29/11/2026. Các ca cần database được kiểm thử trong SQLite tạm; không có ghi dữ liệu TiDB. `NOT VERIFIED` nghĩa là chưa có bằng chứng chạy thực tế đủ để kết luận.

| ID | Module | Test Case | Expected Result | Actual Result | Status | Evidence |
|---|---|---|---|---|---|---|
| ENV-01 | Repository | Kiểm tra branch/working tree | Xác định branch và file chưa commit | `main`, đồng bộ `origin/main`, `?? .vscode/` | PASS | `git status --short --branch`; không sửa `.vscode/` |
| ENV-02 | Runtime | GET frontend `/` | Trang Vite trả HTTP 200 | HTTP 200 qua `curl.exe` | PASS | Local `127.0.0.1:5173`; chỉ xác minh response HTML |
| ENV-03 | Runtime/API | GET `/health` | API báo trạng thái DB và không ghi startup | HTTP 200, `schema_tables=38`, `writes_on_startup=false` | PASS | `127.0.0.1:8765/health`; read-only |
| ENV-04 | API docs | GET `/openapi.json` | OpenAPI được tạo và route được liệt kê | HTTP 200; 40 paths | PASS | `curl.exe`; đây không phải test từng route |
| PY-01 | Backend | Compile backend/tests/agent | Không có lỗi cú pháp/import compile | Exit 0 | PASS | `python -m compileall -q backend/app backend/tests agent/app` |
| PY-02 | Backend suite | Chạy toàn bộ pytest hiện có | Test cô lập chạy thành công | 34 passed, 2 deprecation warnings | PASS | `pytest backend/tests -q`; SQLite temp theo `conftest.py` |
| UI-01 | Frontend suite | Chạy Vitest hiện có | Test UI/API utility thành công | 12 passed, 4 files | PASS | `npm test -- --run`; jsdom, không gọi API thật |
| UI-02 | Frontend | Production build | TypeScript/Vite build thành công | Build thành công | PASS | `npm run build` |
| AUTH-01 | Auth | Đăng ký Guardian, hash mật khẩu và login | Account hash an toàn, có thể đăng nhập | Test cô lập kiểm tra Argon2id và login thành công | PASS | `test_guardian_registration_creates_hashed_account_and_can_sign_in` |
| AUTH-02 | Auth | Student/Guardian account boundaries | Student không tạo account; Guardian tạo/link Student | Có test route và DB assertions với SQLite | PASS | `test_guardian_can_create_and_link_student_account`; `test_student_cannot_create_another_student_account` |
| AUTH-03 | Auth | Refresh rotation, reuse, logout | Token cũ bị vô hiệu; reuse revoke session | Được kiểm tra trên fixture cô lập | PASS | `test_refresh_rotates_and_reuse_revokes_active_session`; `test_logout_revokes_current_access_session` |
| AUTHZ-01 | Authorization | Role mismatch, foreign family/resource | Trả 403/404 và không lộ record khác | Các trường hợp dashboard, subject/topic, schedule/quiz/task được test cô lập | PASS | `test_dashboard_rejects_role_mismatch_and_admin_workspace`, `test_student_cannot_read_unlinked_subject_detail` và các test liên quan |
| TASK-01 | Assignments | Student start/complete task được giao | Chỉ cập nhật task thuộc Student; trạng thái hợp lệ | Test SQLite kiểm tra ownership/state; không kiểm chứng SRS submission/review | PARTIAL | `test_student_can_only_start_and_complete_owned_task`; schema gap ở `docs/DATABASE_GAPS.md` |
| SESSION-01 | Study session | Active session được scope theo Student | Không đọc/chồng session người khác | Test SQLite scope/isolation passed; chưa đo duration thực/E2E | PARTIAL | `test_student_active_session_is_scoped_and_not_cross_user` |
| QUIZ-01 | Quiz | Chặn quiz không được gán và answer key trước submit | Quiz scope đúng; response Student không lộ đáp án | Có test cô lập truy cập/answer key | PARTIAL | `test_student_cannot_read_or_start_unassigned_quiz`; `test_linked_student_can_read_quiz_without_answer_key` |
| SCHED-01 | Schedule | Day/week/month view và timetable import | Parse/preview/import theo rows hợp lệ | Test SQLite timetable preview/import; chưa kiểm tra TiDB/conflict đủ tình huống | PARTIAL | `test_schedule_view_reads_day_week_and_month`; `test_guardian_natural_timetable_preview_and_import` |
| DEVICE-01 | Agent API | Pair device và batch heartbeat | Credential/device scope đúng, batch accepted | Test backend cô lập có; client/Agent thật chưa chạy | PARTIAL | `test_guardian_pair_and_agent_batch_heartbeat`; không chứng minh sync OS thực tế |
| AI-01 | AI provider | Gọi provider ngoài với key/config thật | Trả phân tích hợp lệ và lưu kết quả | Chưa chạy; provider thật/quota/timeout chưa xác minh | NOT VERIFIED | `backend/app/services/ai.py`; không gửi prompt ra dịch vụ ngoài |
| DOC-01 | Documents | Upload PDF và kiểm tra quyền download | Parse/lưu an toàn, chỉ chủ thể được phép tải | Chưa chạy file workflow thực; không có UI upload | NOT VERIFIED | Route trong OpenAPI; `docs/IMPLEMENTATION_STATUS.md` mô tả hỗ trợ có điều kiện |
| CAMERA-01 | Live camera | Consent, local preview, stream Guardian | Không bật khi chưa consent; phân biệt preview/stream | Không thấy implementation camera/stream trong source | NOT IMPLEMENTED | `frontend/src/App.tsx`, `backend/app/main.py`; không có `getUserMedia`/stream route |
| UI-03 | Notifications | Bấm chuông để mở notification list | Mở danh sách và hỗ trợ read/read-all | Nút chuông không có handler; API read/read-all tồn tại | UI ONLY | `frontend/src/App.tsx` header; `/notifications/{id}/read`, `/notifications/read-all` OpenAPI |
| UI-04 | AI workspace | Gửi câu hỏi/note để nhận phân tích từ provider | UI gửi API, có loading/error/result | View hiện chỉ render provider empty state | UI ONLY | `frontend/src/App.tsx` nhánh `page === 'ai'`; AI API không được UI gọi |
| UI-05 | Settings | Sửa hồ sơ/ngôn ngữ/thông báo và lưu | Settings được persist theo user | Trang generic records, không thấy settings mutation form | UI ONLY | `frontend/src/App.tsx`; không có endpoint profile/settings trong OpenAPI |
| DB-01 | TiDB schema | So sánh mapping snapshot với schema hiện tại | Mọi table/column/index/FK khớp snapshot | Không chạy metadata diff mới; mapping cũ ngày 20/11/2026 | NOT VERIFIED | `docs/DATABASE_MAPPING.md`; không query thêm schema trong audit |
| DB-02 | Data consistency | Chạy mutation/transaction và xác minh rows | Kết quả commit đúng và không trùng | Không chạy mutation hoặc application-row read | NOT VERIFIED | Chính sách safety; không có test DB production |
| AGENT-01 | Windows Agent | Pair, queue offline, sync/retry trên Agent process | Heartbeat/event sync thực, retry idempotent | Không chạy Agent; collectors và camera không có | NOT VERIFIED | `agent/app/main.py`; backend-only isolated test không phải Agent test |
| E2E-01 | Full workflow | Guardian→Student→assignment→session→note→AI→quiz→analytics | Dữ liệu nhất quán toàn chuỗi | Không có browser E2E được chạy | NOT VERIFIED | Không có Playwright test run; test suite hiện có là unit/integration cô lập |
| UX-01 | Responsive/accessibility | Kiểm tra desktop/mobile, keyboard, labels, console | Không tràn layout/lỗi console, thao tác accessible | Chưa browser audit trong lượt này | NOT VERIFIED | CSS/source review không được tính là runtime verification |

## Tóm tắt test run

- Backend: 34 passed; 2 warning deprecation.
- Frontend: 12 passed.
- Frontend build: passed.
- Python compileall: passed.
- HTTP: frontend 200, backend health 200, OpenAPI 200/40 paths.
- Không có mutation TiDB, browser E2E, provider AI thật hoặc Agent thật.
