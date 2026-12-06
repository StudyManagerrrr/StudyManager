# Báo cáo kiểm toán tính năng — AI Learning Guardian

**Ngày kiểm toán:** 29/11/2026  
**Phạm vi:** kiểm kê repository, đọc SRS/tài liệu hiện có, chạy test/build đã có, kiểm tra HTTP/OpenAPI chỉ đọc và xem xét luồng giao diện/mã nguồn. Không sửa mã ứng dụng, không gửi thao tác nghiệp vụ tới TiDB, không chạy migration/DDL.

## 1. Tổng quan kiến trúc hiện tại

- **Frontend:** React 18 + TypeScript + Vite; một ứng dụng SPA trong `frontend/src/App.tsx`, API client tập trung ở `frontend/src/services/api.ts`, bản dịch Anh/Việt trong `frontend/src/locales/`.
- **Backend:** FastAPI + SQLAlchemy 2.x trong `backend/app/main.py`; nhiều route và quy tắc nghiệp vụ tập trung trong một module lớn. Có JWT access, refresh cookie, kiểm tra role/phạm vi Guardian–Student, xử lý lỗi chung.
- **Database:** TiDB Cloud là nguồn dữ liệu theo tài liệu. Mapping được chụp ngày 20/11/2026: 38 bảng, 364 cột. Ứng dụng phản chiếu metadata lúc khởi động; không dùng ORM create/migration tự động. Health hiện tại chứng minh kết nối và số bảng được phản chiếu, không chứng minh schema mới nhất hoặc tính đúng của mọi query.
- **AI:** `backend/app/services/ai.py` gọi endpoint tương thích chat completions khi có cấu hình provider/key/base URL/model; chưa có cấu hình thì trả lỗi, không giả lập câu trả lời.
- **Agent:** tiến trình Python hiển thị, hàng đợi SQLite cục bộ và client gửi batch. Không có collector ứng dụng/cửa sổ, camera, screenshot hay chức năng cưỡng chế. Đường batch hiện có ở backend nhưng tài liệu API cũ còn mô tả là chưa triển khai.
- **Phụ thuộc ngoài:** TiDB, provider AI và lưu file cục bộ; không có dịch vụ realtime/WebSocket hoặc object storage trong triển khai hiện tại.

## 2. Kiểm kê và kết quả xác minh

| Hạng mục | Trạng thái | Bằng chứng và giới hạn |
|---|---|---|
| Repository/Git | PASS (kiểm tra) | Branch `main`, đồng bộ `origin/main`; working tree có `.vscode/` chưa theo dõi. Không sửa/xóa thư mục này. |
| Python syntax/import compile | PASS | `python -m compileall -q backend/app backend/tests agent/app` — exit 0. |
| Backend tests | PASS trong môi trường cô lập | `pytest backend/tests -q` — **34 passed, 2 deprecation warnings** về `@app.on_event`. Fixture tạo SQLite tạm và dữ liệu giả riêng. Đây không chứng minh TiDB hoặc tất cả route hoạt động. |
| Frontend tests | PASS trong jsdom | `npm test -- --run` — **12 passed, 4 test files**. Bao phủ i18n, thông báo và API error handling; chưa phải test toàn màn hình hay trình duyệt thật. |
| Frontend production build | PASS | `npm run build` — TypeScript và Vite build hoàn tất. |
| HTTP frontend | PASS | `curl.exe http://127.0.0.1:5173/` trả `HTTP 200`. |
| Backend health/OpenAPI | PASS, chỉ đọc | `GET /health` trả `200`, `schema_tables: 38`, `writes_on_startup: false`; `/openapi.json` trả `200` và khai báo **40 path**. Không gọi endpoint ghi/nghiệp vụ. |
| TiDB dữ liệu/ghi | NOT VERIFIED | Không đọc application rows, không gửi đăng ký/tạo record, không kiểm tra giao dịch nghiệp vụ. Tài liệu mapping ngày 20/11/2026 không thay thế đối chiếu schema mới nhất. |
| Browser E2E/responsive/console | NOT VERIFIED | Không có E2E Playwright được chạy trong đợt này; HTTP 200 chỉ xác nhận máy chủ trả trang, không xác nhận render/hành vi browser. |
| Agent runtime/sync | NOT VERIFIED | Không chạy Agent; không kiểm tra thiết bị thật. Tài liệu giới hạn và test backend cô lập không chứng minh đồng bộ thực địa. |

Lưu ý: `Invoke-WebRequest` báo `NullReferenceException` trong PowerShell của môi trường; dùng `curl.exe` thay thế để xác minh HTTP. Backend đang chạy từ phiên trước và trả health 200. Không gửi dữ liệu nghiệp vụ đến DB.

## 3. Ma trận trạng thái theo module

Các trạng thái dùng theo định nghĩa prompt. **PASS** chỉ áp dụng cho phần có kiểm chứng cụ thể, không suy rộng cả module từ một route hoặc build.

| Module/tính năng | Trạng thái | Kết luận |
|---|---|---|
| Auth: đăng ký Guardian, login, refresh rotation/reuse revoke, logout | PARTIAL | Có test backend SQLite cho hash, đăng nhập, refresh/reuse, logout, rate limit; không E2E với TiDB. Student invitation/password reset/PIN chưa có. |
| Authorization Guardian/Student và phạm vi gia đình | PARTIAL | Có test cô lập chặn truy cập chéo ở dashboard, subject/topic, schedule, quiz/task. Chưa có ma trận quyền đầy đủ cho mọi resource/endpoint. |
| Guardian tạo Student và liên kết | PARTIAL | Có test route với SQLite; chưa chạy trên DB thật hoặc xác nhận quy trình mời/nhận lời. |
| Dashboard Guardian/Student | PARTIAL | Có API tổng hợp và test role mismatch/unlinked Guardian; giao diện dùng dữ liệu API. Chưa E2E, một số chỉ số như streak hiển thị dấu gạch thay vì số được xác minh. |
| Subjects/topics | PARTIAL | CRUD một phần và test phạm vi/archive subject; không có xóa topic do schema thiếu cờ archive. UI danh sách/tạo cơ bản, không đủ chỉnh sửa/xóa đầy đủ. |
| Schedule/calendar | PARTIAL | API day/week/month và import lịch có test SQLite; create/update/archive backend có nhưng chưa kiểm thử đầy đủ. UI chủ yếu danh sách/tạo, chưa có calendar/repeat/conflict workflow hoàn chỉnh. |
| Tasks/assignments | PARTIAL | Guardian tạo; Student đọc/đổi trạng thái TODO/IN_PROGRESS/COMPLETED; có test sở hữu và notification. Không có submission/review/revision/passing criteria theo SRS; UI chưa cho Student cập nhật task. |
| Study session | PARTIAL | API start/finish/active có test scope và cô lập active session. Chưa kiểm chứng thời lượng thực, mất mạng, resume, đối soát Student–Guardian hoặc UI vòng đời. |
| Live camera | NOT IMPLEMENTED | Không tìm thấy camera preview/stream; chưa có consent workflow. Không được gọi là live monitoring. |
| AI learning assistant/note analysis | PARTIAL | API phân tích note gọi provider có cấu hình và lưu kết quả; lỗi cấu hình/response có đường xử lý. UI trang AI hiện chỉ hiển thị thông tin provider/empty state, không có nhập prompt hoặc gọi endpoint. Provider thật chưa được xác minh. |
| Documents/materials | PARTIAL | API upload/download và parse file được tài liệu triển khai mô tả; API có trong OpenAPI. UI materials là danh sách generic, không có upload flow. Chưa chạy file test thực tế trong đợt audit. |
| Timetable import | PARTIAL | Text preview/import có test SQLite; parse-file route hiện diện trong OpenAPI nhưng chưa có test run file trong lượt này. OCR ảnh không cấu hình. Không xác minh database thật. |
| Quiz | PARTIAL | Student get/start/submit và objective scoring; test quyền truy cập/answer key trước khi nộp. Chưa test đầy đủ edge scoring/ghi thật. Guardian author/review/publish chưa có. |
| Monitoring status | PARTIAL | API device status và backend pair/batch có test cô lập; batch đang có trong source/OpenAPI dù một số tài liệu cũ nói chưa implement. Không có collector OS, camera hay stream. UI chỉ hiển thị device/heartbeat. |
| Windows Agent | PARTIAL | Có visible-process scaffold, SQLite queue, heartbeat và client batch. Không có collector thực; chưa chạy Agent. Thiết bị pairing/sync thật NOT VERIFIED. |
| Notifications | PARTIAL | Backend read/read-all và notification khi task hoàn thành có theo tài liệu/test. Nút chuông ở header không có handler/popover trong UI. |
| Analytics/reports | NOT IMPLEMENTED | Có bảng/API collection và một số dashboard aggregates; không có pipeline báo cáo/đối soát thời lượng được xác minh. UI generic list/empty. |
| Settings/profile/preferences | UI ONLY | Trang Settings được điều hướng tới nhưng render generic records; không thấy form cập nhật hồ sơ, đổi mật khẩu, lưu tuỳ chọn/thông báo. |
| Localization | PASS (test phạm vi i18n) | Có test chuyển Anh/Việt, lưu preference và đồng bộ dictionary; chưa audit mọi chuỗi hardcoded trên tất cả view. |
| Responsive/accessibility | NOT VERIFIED | Có CSS responsive và cấu trúc control; không chạy browser viewport/keyboard/screen-reader audit trong đợt này. |

## 4. Vấn đề xác nhận được và rủi ro

### UX/UI

- Chuông thông báo là nút không có `onClick`, nên không mở danh sách thông báo dù có API backend.
- Trang AI hiện hiển thị empty/provider note, không có ô hỏi hoặc hành động phân tích; chưa tích hợp endpoint AI trong UI hiện hành.
- Trang Settings/Profile, Analytics và nhiều resource dùng renderer danh sách generic; các bản ghi generic render dạng `<button>` không gắn hành động.
- Nút **Create** ở header trên mọi trang Guardian luôn mở modal assignment nếu không ở trang subjects/schedules; tạo từ trang materials/AI/analytics/settings có thể mở sai loại form.
- UI có nav cho materials, AI, analytics, settings nhưng không thể xem đây là workflow hoàn chỉnh chỉ vì menu xuất hiện.
- UI không có workflow camera, pause/resume study session, lịch calendar đầy đủ hay màn Student task completion.

### API/backend và hợp đồng

- `backend/app/main.py` là module lớn (khoảng 1.1k dòng) gom auth, domain routes, upload, AI và Agent.
- Response model/pagination chưa đồng nhất; collection route trả tối đa 100 bản ghi, tài liệu API nói contract còn phát triển.
- Có `@app.on_event('startup')` lỗi thời: test đưa ra 2 deprecation warnings.
- Test coverage tập trung một suite authorization/domain; không có test riêng cho Agent package, file upload parser, AI provider thực, tất cả endpoint, timeout/quota.
- Một số tài liệu không đồng bộ: `API.md`/`SECURITY_REVIEW.md` nói batch sync/pairing chưa implement, trong khi source và OpenAPI có `/devices/pair`, `/agent/events/batch`; `IMPLEMENTATION_STATUS.md` có mô tả tiến độ mới hơn nhưng vẫn gọi “Windows Agent core implemented”. Cần sửa tài liệu sau audit (ngoài phạm vi code audit hiện tại).

### Database/production

- Không tìm thấy bằng chứng trong lượt này về sai kiểu dữ liệu/FK/index hiện hành; mapping là snapshot metadata ngày 20/11/2026, nên trạng thái schema hiện thời **NOT VERIFIED**.
- Bảng `learning_tasks` thiếu các field/quan hệ để biểu diễn tiêu chí hoàn thành, nộp bài, sửa bài, retry, gắn note vào task theo SRS.
- `monitoring_events` không có khóa event idempotency riêng; event id trong JSON chưa đảm bảo dedupe bền vững.
- Schema device thiếu cột pairing state/credential hash; JWT device dựa vào secret dùng chung, chưa có vòng đời credential chuyên biệt.
- Upload dùng local server path; chưa có object storage, malware scanning, retention hoặc signed URL.
- Rate limit trong bộ nhớ process, không chia sẻ giữa worker.

### Bảo mật

- Có Argon2id/bcrypt, access token ngắn hạn, refresh cookie HttpOnly/rotation, kiểm tra role/scope và error sanitization; một số phần có test cô lập.
- Chưa xác minh production config/TLS/CORS/secret rotation/deployment. Không đưa nội dung `.env` hoặc secret vào báo cáo.
- Không có kiểm chứng đầy đủ quyền download file, camera/screenshot (hiện chưa có camera), hoặc toàn bộ endpoint cross-family.
- Không xác nhận lưu lượng/provider ngoài hay cấu hình quota AI.

## 5. API và tính năng chưa tích hợp UI

OpenAPI runtime trả HTTP 200 và khai báo **40 path** (39 dưới `/api/v1` cộng `/health`), gồm auth, relationships, notification read, subjects/topics/schedules/tasks, notes, materials upload/download, timetable import, session lifecycle, dashboards, quizzes, device pair/batch, AI note analysis. Tuy nhiên số lượng route không phải bằng chứng hoàn thành nghiệp vụ.

Các tích hợp còn thiếu/yếu thấy trực tiếp ở UI:

- `POST /ai/analyze-note/{note_id}` không được gọi từ màn AI hiện tại.
- `POST /materials/upload` và download không có upload/library interaction hoàn chỉnh.
- `PATCH /notifications/{id}/read`, `POST /notifications/read-all` không có notification popover/header wiring.
- Assignment status API không được gắn vào trang Student task UI.
- Session start/finish API không có control lifecycle trong UI.
- Device pairing/batch Agent API không có enrollment UI; collector không có.
- Timetable text/file parse-preview-confirm workflow chưa có màn UI.
- Quiz Student flow được nối; Guardian quiz author/publish/history UI chưa có.
- Settings/profile/preferences và analytics/report UI chưa thực hiện nghiệp vụ đầy đủ.

## 6. Thống kê phân loại

Đếm **18 module/tính năng** trong bảng ở mục 3; phân loại theo trạng thái chính của mỗi module, không tính riêng từng endpoint hoặc từng subtest:

| Trạng thái | Số lượng |
|---|---:|
| PASS | 1 |
| PARTIAL | 13 |
| UI ONLY | 1 |
| API ONLY | 0 |
| FAIL | 0 |
| NOT IMPLEMENTED | 2 |
| NOT VERIFIED | 1 |
| **Tổng** | **18** |

`FAIL = 0` nghĩa là các kiểm tra đã chạy không thất bại; không khẳng định mọi hành vi đúng. Các smoke HTTP và test đã chạy đều thành công; hai cảnh báo deprecation được ghi nhận.

## 7. Mười ưu tiên khắc phục

1. **P0:** cấu hình CI/production secrets, TLS, CORS và vận hành; rà soát rate limit phân tán trước khi public deployment.
2. **P0:** hoàn thiện rà soát authorization endpoint-by-endpoint, nhất là file download, device, notification và resource liên kết chéo.
3. **P0:** xác định bảo mật credential thiết bị: cấp/thu hồi/xoay vòng, pairing có hết hạn và idempotency batch bền vững.
4. **P1:** chốt mô hình task/submission/revision/completion với schema; không gắn trạng thái COMPLETED hiện có với PASS theo SRS.
5. **P1:** hoàn thiện UI Student task và study-session lifecycle, gồm pause/resume/recovery và dữ liệu thời lượng đáng tin cậy.
6. **P1:** tích hợp AI note workflow vào UI, provider timeout/quota/schema/empty response; chỉ báo kết quả khi provider thật chạy.
7. **P1:** hoàn thiện materials upload/download UX cùng kiểm tra file, access scope, malware scanning, retention và shared storage.
8. **P1:** hoàn thiện Guardian quiz author/review/publish và mở rộng kiểm thử scoring/answer-key/attempt rules.
9. **P2:** đưa schedules sang calendar UI với xung đột, recurrence, timezone và quy trình preview/confirm timetable import.
10. **P2/P3:** nối notification header, profile/settings/analytics; audit responsive/accessibility và đồng bộ tài liệu API/security với code.

## 8. Hồ sơ kiểm tra

- Repository: `README.md`, `docs/AI_Learning_Guardian_Web_SRS_Codex.md`, `docs/IMPLEMENTATION_STATUS.md`, `docs/API.md`, `docs/TEST_REPORT.md`, `docs/SECURITY_REVIEW.md`, `docs/DATABASE_MAPPING.md`, `docs/DATABASE_GAPS.md`.
- Runtime routes: OpenAPI từ `http://127.0.0.1:8765/openapi.json`; health GET trả 200 với `writes_on_startup:false`.
- Kết quả lệnh: `pytest backend/tests -q` (34 passed); `npm test -- --run` (12 passed); `npm run build` (passed); `python -m compileall -q backend/app backend/tests agent/app` (passed).
- Không có đăng ký, đăng nhập, mutation API, application-row read, schema write, migration, commit hay deploy nào được thực hiện trong audit.
