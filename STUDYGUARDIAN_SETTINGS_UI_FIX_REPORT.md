# StudyGuardian Settings UI Fix Report

## Kết quả

- Đã sửa form tạo học sinh, dịch các nhãn còn thiếu, hoàn thiện lựa chọn sáng/tối/ngôn ngữ, và phân biệt lỗi tải danh sách với lỗi submit.
- Không thay đổi backend, database hoặc API contract.
- Build frontend thành công; toàn bộ 20 test qua.

## Nguyên nhân lỗi giao diện

- CSS form trước đó chỉ nhắm tới `.settings-card form`. Form tạo học sinh lại nằm trong `.panel`, nên không nhận grid, label, input, spacing và focus styles. Trình duyệt hiển thị input mặc định.
- `.password-field` và nút xem mật khẩu không có CSS component; nút dùng chuỗi làm nội dung thay vì icon.
- Component gọi `settings.usernameHint`, `settings.studentPassword`, `settings.showPassword`, và `settings.hidePassword`, nhưng các key đó thiếu trong cả hai locale. Một số key được yêu cầu cũng có tên khác với key component gọi.
- Lỗi tải `/relationships` và lỗi tạo tài khoản cùng dùng state `error`, khiến lỗi tải danh sách có thể xuất hiện cạnh form tạo tài khoản.

## Sửa đổi

- Thêm class form riêng, grid hai cột, tự chuyển một cột theo chiều rộng card hoặc mobile, input rộng 100% cao 42px, helper/error states, focus/hover/disabled styles và password visibility bằng icon Eye/EyeOff.
- Thêm đủ key VI/EN cho username/email helper, mật khẩu học sinh, hiện/ẩn mật khẩu, thông báo endpoint không khớp và chi tiết debug. Đã rà soát toàn bộ literal `t()` keys trong `App.tsx`: không còn key thiếu ở hai locale.
- Tách lỗi tải danh sách liên kết khỏi lỗi tạo tài khoản; loading và lỗi danh sách hiển thị ở card danh sách.
- Cập nhật thẻ học sinh để thể hiện trạng thái “Đã liên kết” dựa trên danh sách trả về từ `/relationships`. Endpoint này không trả trường trạng thái active hay email, nên giao diện không tự suy diễn hai giá trị đó.
- Request ID và HTTP/code được đặt trong `<details>` “Chi tiết gỡ lỗi”; không nối vào thông báo lỗi chính.

## Kiểm tra endpoint và payload

- Frontend gửi `POST /api/v1/auth/students` qua `api('/auth/students', ...)` với `username`, `email`, `full_name`, `password`.
- Source backend hiện khai báo endpoint tương ứng, nhận đúng các trường trên và trả `status`, `role`, `student` gồm `id`, `username`, `email`, `full_name`. Frontend đọc `result.student` khớp response này.
- Handler tạo học sinh hiện tại có thể trả 401/403/409/422/503/500; không có nhánh trả 404. Vì vậy nếu runtime trả 404 cho chính POST này thì API base URL, proxy route hoặc phiên bản backend đang phục vụ không khớp source hiện tại. Frontend nay hiển thị thông báo cụ thể trong tình huống đó và vẫn giữ lỗi hiển thị; không tạo thành công giả.
- Đã test payload và mapping 404 bằng mock ở cấp frontend. Không gửi request tạo tài khoản tới backend thật để tránh tạo dữ liệu người dùng trong môi trường đang chạy.

## Frontend audit

- Đã rà soát toàn bộ key dịch tĩnh được gọi trong `App.tsx`; các key tồn tại ở cả tiếng Việt và tiếng Anh.
- Các nhóm form dùng chung đã có style riêng cho đăng nhập, modal và settings card; lỗi selector được tìm thấy ở form quản lý học sinh vì nằm trong `.panel`, không phải `.settings-card`.
- Đã kiểm tra lại CSS cho input, password control, card, lỗi, dark mode và breakpoint mobile; form quản lý có container query để không ép hai cột khi card hẹp.

## Kiểm thử

- `npm run build` — thành công.
- `npm test` — 6 test files, 20 tests passed.
- Test Settings xác nhận VI/EN, light/dark, không lộ key `settings.*`, validation required, hiện/ẩn mật khẩu, payload API, lỗi 404 thân thiện và request ID chỉ xuất hiện sau khi mở phần debug.
- Môi trường không có browser executable/Playwright, nên chưa chạy visual viewport thật tại 1440px, 768px, 390px hoặc kiểm tra console trên browser. CSS đã được xử lý theo breakpoint/container query hiện có.
