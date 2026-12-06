# StudyGuardian UI/UX Audit & Redesign Report

## 1. Tổng quan hiện trạng

- Frontend dùng React 18, TypeScript, Vite, React Router, TanStack Query, Lucide và CSS thuần tập trung trong `frontend/src/style.css`.
- Giao diện ứng dụng hiện điều hướng bằng state nội bộ trong `App.tsx`; chưa khai báo route URL riêng cho từng trang dù `BrowserRouter` đã được bọc ở entry point.
- Phần lớn màn hình và luồng nghiệp vụ nằm trong `App.tsx`, nên việc tách module/component và kiểm thử giao diện hiện còn hạn chế.
- Frontend đã có tiếng Việt/Anh, đăng nhập/đăng ký phụ huynh, dashboard theo vai trò, lịch, nhiệm vụ, môn học, phiên học, lịch sử, quiz, monitoring, analytics, materials, AI placeholder, cài đặt và một số trạng thái tải/lỗi/rỗng.
- Worktree đã có thay đổi chưa commit ở backend, API service, tests và một số tài liệu trước khi bắt đầu lượt này. Các phần đó được giữ nguyên; lượt redesign này không chỉnh backend hoặc API contract.

## 2. Các vấn đề UI/UX phát hiện

- Chưa có dark mode; bề mặt và một số màu còn hardcode nên không thể chỉ đổi biến màu để tạo theme tối.
- Trang Settings của Student trước đây chỉ là empty state; chưa thể hiện tài khoản hoặc tùy chọn giao diện/ngôn ngữ tại đúng khu vực cài đặt.
- Bảng preview của luồng nhập lịch dùng lưới nhiều cột cố định, có nguy cơ làm tràn màn hình nhỏ.
- Một số khu vực trong navigation chưa hoàn thiện thành trải nghiệm thực tế: AI hiện báo chưa có provider/API từ UI; nút chuông chưa có hành vi; không thấy luồng quên mật khẩu.
- Các trang dùng một bộ vỏ chung; dashboard có khác biệt theo vai trò, nhưng cần thêm kiểm thử thực tế để xác nhận phân cấp và thao tác trên từng vai trò.
- Chưa có bằng chứng kiểm thử trực quan trên desktop/tablet/mobile hoặc kiểm tra console trong trình duyệt.

## 3. Những trang đã redesign/chỉnh sửa

- **Authentication:** thêm công tắc giao diện sáng/tối cạnh lựa chọn ngôn ngữ; giữ nguyên đăng nhập, đăng ký, validation và API hiện có.
- **Settings:** bổ sung thẻ hồ sơ chỉ đọc (tên, username, loại tài khoản) cho cả Student và Guardian; bổ sung vùng chọn giao diện/ngôn ngữ. Khu vực quản lý học sinh của Guardian được giữ nguyên.
- **Workspace:** thêm công tắc theme ở thanh trên cùng; lựa chọn theme được lưu cục bộ trên thiết bị. Nút chuông mở trang notifications.
- **Notifications:** nối danh sách thông báo với API hiện có; hỗ trợ đánh dấu từng thông báo hoặc tất cả là đã đọc, với trạng thái đã đọc/chưa đọc.
- **Responsive:** bảng preview lịch cuộn ngang bên trong trên mobile thay vì kéo rộng toàn trang; giữ layout mobile navigation, card, form và camera preview đã có.
- Các dashboard, assignments, schedules, sessions, monitoring, quiz và các luồng khác được giữ cấu trúc/chức năng hiện có; không thay API hoặc nghiệp vụ.

## 4. Components và hệ thống thiết kế

- Thêm token theme tối cho màu nền, surface, viền, văn bản, trạng thái và shadow; cập nhật các bề mặt/form chính để dùng được ở light/dark mode.
- Thêm công tắc theme có tên truy cập được, tooltip và icon Sun/Moon; đồng bộ với lựa chọn tiếng Việt/Anh.
- Nối nút notifications và thao tác đọc thông báo với endpoint hiện hữu; không thay đổi API contract.
- Bổ sung bản dịch cho công tắc theme, thông tin loại tài khoản và phần cài đặt giao diện.
- Bổ sung styling cho chi tiết hồ sơ, vùng tùy chọn và bảng preview trên màn hình nhỏ.
- Tôn trọng `prefers-reduced-motion` theo CSS sẵn có; giữ nguyên component toast, confirm dialog, skeleton và empty state hiện hữu.

## 5. Chức năng được bảo toàn

- Authentication và refresh-token flow, phân quyền theo role, request/response API.
- CRUD lịch/môn/nhiệm vụ hiện có và thao tác trạng thái nhiệm vụ.
- Quiz, lịch sử phiên học, timer, camera consent, camera preview, WebSocket/WebRTC và trạng thái monitoring.
- Chuyển ngôn ngữ, thông báo toast, xác nhận thao tác và đăng xuất.
- Không thêm mock data để mô phỏng chức năng production; không chỉnh backend, database, migrations hoặc API contract trong lượt này.

## 6. Responsive changes

- Giữ sidebar chuyển thành drawer trên màn hình hẹp, có backdrop và nút menu.
- Giữ các breakpoint hiện có cho dashboard cards, form, lịch, modal và camera preview.
- Bổ sung cuộn ngang có giới hạn trong bảng preview lịch ở mobile.
- Đã rà soát CSS theo các breakpoint có sẵn; chưa chạy browser/device emulation tại 1440, 1280, 768 và 390 px.

## 7. Vấn đề còn tồn tại

- AI Assistant chưa có luồng chat thực tế từ UI, lịch sử hội thoại hoặc upload PDF; UI hiện thông báo trạng thái provider chưa sẵn sàng.
- Settings chưa có API/luồng chỉnh sửa hồ sơ, tùy chọn thông báo hoặc đồng bộ theme/language lên tài khoản; phần mới thêm là xem thông tin và tùy chỉnh cục bộ.
- Thông báo hiện được tải khi mở trang; chưa có unread count hoặc cập nhật realtime ở thanh trên cùng.
- Không tìm thấy trang forgot password trong frontend hiện tại.
- Điều hướng là state nội bộ, không deep-link được từng trang qua URL.
- Chưa kiểm tra trực quan ở các kích thước cụ thể; cũng chưa kiểm tra console errors, API thật, quyền camera hoặc signaling trong trình duyệt.
- `App.tsx` vẫn là module lớn chứa nhiều trang và nghiệp vụ; tách nhỏ cần được thực hiện riêng để giảm rủi ro regression.

## 8. Kết quả build và testing

- `npm run build` — thành công (`tsc -b` và Vite production build).
- `npm test` — thành công: 5 test files, 15 tests passed.
- Bộ test hiện có bao phủ API helper, i18n, live camera helper và notifications; không phải bộ kiểm thử end-to-end các routes hoặc responsive.

## 9. Hạng mục chưa hoàn thành

- Thiết kế và kết nối AI chat/upload chỉ khi API/backend hỗ trợ; hiện không giả lập.
- Hoàn thiện notifications, chỉnh sửa hồ sơ và notification preferences nếu có API nghiệp vụ tương ứng.
- Kiểm thử browser theo bốn viewport yêu cầu và luồng camera với thiết bị/quyền thật.
- Cân nhắc tách `App.tsx` theo feature sau khi có kiểm thử hồi quy giao diện.
