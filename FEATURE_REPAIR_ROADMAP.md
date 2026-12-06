# Lộ trình khắc phục tính năng

Ưu tiên phản ánh rủi ro và mức chặn nghiệp vụ. Không thay đổi kiến trúc hay schema production trước khi có đề xuất riêng và môi trường phát triển cô lập.

## P0 — Bảo mật và nguy cơ dữ liệu

1. **Rà soát authorization toàn bộ route** — lập bảng role/relationship/resource; bổ sung kiểm tra cho file download, notification, device/policy, task/quiz và mọi resource generic. Xác minh bằng test cô lập cross-family.
2. **Cứng hóa vận hành production** — xác minh TLS TiDB, secret/JWT rotation, CORS allowlist, HTTPS, cookie flags, backup/restore và log redaction trên môi trường triển khai được phê duyệt.
3. **Thay rate limit process-local** — dùng cơ chế chia sẻ giữa worker và test giới hạn login/register/pairing; hiện tại restart/multi-worker có thể làm giới hạn lệch.
4. **Thiết kế credential Agent an toàn** — pairing code có TTL/one-time use, credential rotation/revocation/audit, device ownership; đảm bảo payload batch idempotent bền vững. Đánh giá schema riêng, không sửa TiDB production trực tiếp.
5. **File upload an toàn** — giới hạn kích thước/loại, xác thực nội dung, chống traversal, malware scanning, private storage và kiểm tra quyền download; lập retention policy trước rollout.

## P1 — Nghiệp vụ cốt lõi chưa hoàn chỉnh

1. **Task/submission lifecycle** — thống nhất mapping SRS với `learning_tasks`; thiết kế lưu submission, feedback/revision, completion criteria và quan hệ note/quiz. Không coi `COMPLETED` hiện tại là `PASSED`.
2. **Student assignment UI** — cho xem chi tiết, bắt đầu, nộp note/tài liệu, sửa theo review, thấy trạng thái và lỗi; nối status API hiện có.
3. **Study-session lifecycle** — UI start/pause/resume/end, phục hồi session sau reload/mất mạng, chống session trùng, tính valid duration phía server; đối chiếu view Guardian/Student.
4. **AI workspace** — tích hợp note selection/question vào API provider, hiển thị trạng thái, timeout/quota/config errors, kiểm tra output và lịch sử; không hiển thị kết quả giả.
5. **Guardian quiz author/review/publish** — authoring, duyệt, publish, lịch sử/attempt limits, giải thích sau nộp; kiểm tra scoring edge và answer-key privacy.
6. **Materials UX và storage** — upload/list/detail/download, trích xuất và báo lỗi file; tách storage bền vững và access policy trước nhiều instance.
7. **Agent enrollment và kiểm thử** — pairing UI, trạng thái, visible consent/pause, queue/sync/retry/revoke; thêm test Agent cô lập trên Windows API giả và smoke với backend riêng.
8. **Schedule UX** — calendar, chỉnh/xóa, recurrence/timezone, conflict detection và import preview/confirm; giữ mọi write test trong SQLite/dev DB cô lập.

## P2 — Hoàn thiện chức năng và xác minh

1. Báo cáo/analytics tạo từ nguồn dữ liệu traceable; đối soát duration và chống double count.
2. Dashboard hiển thị đúng empty/loading/error/stale state; bỏ chỉ số giả định hoặc đánh dấu chưa có dữ liệu (ví dụ streak dấu gạch).
3. API request/response schema ổn định, pagination/filter contract, endpoint docs và error catalog đồng nhất.
4. Bổ sung integration tests cho subject/topic/schedule CRUD, file parser, provider failure, notification, transaction rollback và quiz edge cases.
5. Thực hiện browser E2E cho auth, role routing, task, session, note/AI, quiz; kiểm tra console/network failures.

## P3 — UX/UI, accessibility và bảo trì

1. Gắn chuông thông báo với popover/list, unread count, read/read-all và empty/error/loading.
2. Chỉ hiển thị hành động phù hợp với trang hiện tại; sửa nút Create trên materials/AI/analytics/settings đang mở assignment modal sai ngữ cảnh.
3. Thay renderer generic bằng màn riêng cho materials, analytics, settings và resource detail; loại bỏ nút bản ghi không có hành động.
4. Hoàn thiện hồ sơ, đổi mật khẩu, notification preferences; thêm API backend có authorization và persistence tương ứng trước khi bật UI.
5. Audit responsive ở viewport nhỏ, keyboard focus, labels, contrast, reduced motion và screen-reader semantics.
6. Đồng bộ `API.md`, `API_DOCUMENTATION.md`, `SECURITY_REVIEW.md`, `TEST_REPORT.md` với OpenAPI/source hiện hành; chuyển startup handler khỏi `@app.on_event`.
7. Chia nhỏ `backend/app/main.py` theo domain sau khi có task refactor riêng, giữ nguyên API contract và bổ sung regression tests.

## Điều kiện đóng hạng mục

- Mỗi hạng mục có test thực thi và bằng chứng endpoint/UI phù hợp.
- Test ghi chạy trên SQLite fixture hoặc database development độc lập; không dùng TiDB production.
- Không đánh dấu PASS từ source inspection hay HTTP 200 đơn lẻ.
- Mọi thay đổi schema cần mapping cập nhật, migration reviewed và môi trường thử riêng.
