# 03. PHÂN QUYỀN ADMIN & USER (RBAC & SECURITY AUDIT)

## 1. Nguyên tắc thiết kế: Least Privilege (Đặc quyền tối thiểu)

Trước kiểm toán, hệ thống gặp vấn đề nghiêm trọng về phân quyền:
- Mọi API tài chính cá nhân chỉ kiểm tra `require_authenticated_user()` nên **Admin mặc định truy cập và trộn lẫn giao diện tài chính cá nhân**.
- `api/admin.php?action=summary` tổng hợp cả **tên danh mục cá nhân riêng tư** của người dùng; `action=labels` trả ra **mô tả giao dịch cá nhân (`source='user'`)**; `action=clean` cho phép Admin **xóa trực tiếp giao dịch của mọi user**.
- Toàn bộ API thay đổi dữ liệu **chưa có kiểm tra CSRF Token**.

Sau khi thiết kế lại theo **Permission-based RBAC (`ROLE_PERMISSIONS` trong `api/bootstrap.php`)**:
- **Admin** chỉ có quyền quản trị hệ thống, xem thống kê tổng hợp **ẩn danh theo danh mục chuẩn**, quản lý tài khoản/vai trò, danh mục chuẩn, nhãn huấn luyện chuẩn, mô hình ML và nhật ký. Admin **KHÔNG** có quyền truy cập API tài chính cá nhân của người dùng (trả `403 Forbidden` ở backend và tách hẳn giao diện ở frontend).
- **User** chỉ có quyền quản lý dữ liệu tài chính thuộc **chính `user_id` trong session**; bị chặn hoàn toàn (`403 Forbidden`) ở toàn bộ API quản trị.
- Mọi vi phạm quyền (`access_denied`) đều được ghi vào `audit_logs`.

## 2. Ma trận phân quyền tổng quát

| Chức năng | Admin | User | Cơ chế bảo vệ Backend |
|---|---|---|---|
| Đăng ký tài khoản mới (`role=user`) | Không cần (dùng Tạo tài khoản) | Có | Public (`api/auth.php?action=register`) |
| Đăng nhập / Đăng xuất | Có | Có | Brute-force throttle + Session regenerate + CSRF |
| Cập nhật họ tên & Đổi mật khẩu cá nhân | Có | Có | `account.profile`, `account.password` |
| Dashboard quản trị toàn hệ thống (ẩn danh) | **Có** | **Không (403)** | `admin.dashboard` |
| Quản lý tài khoản (Xem/Tạo/Khóa/Mở/Đổi role/Xóa) | **Có** | **Không (403)** | `admin.users` + chặn tự khóa/xóa admin cuối cùng |
| Quản lý danh mục chuẩn dùng chung | **Có** | **Không (403)** | `admin.categories` |
| Quản lý nhãn ML chuẩn & Đánh giá/Retrain ML | **Có** | **Không (403)** | `admin.ml` (chỉ đọc nhãn chuẩn `user_id IS NULL`) |
| Xem Nhật ký kiểm toán & Nhật ký lỗi hệ thống | **Có** | **Không (403)** | `admin.logs` |
| Xóa giao dịch cá nhân của người dùng khác | **Không (Đã vô hiệu hóa)** | **Không** | `admin.php?action=clean` trả `410 Gone` |
| Dashboard & Thống kê tài chính cá nhân | **Không mặc định (403)** | **Có** | `finance.dashboard` + lọc `user_id = session` |
| CRUD Giao dịch cá nhân & Đối soát hóa đơn | **Không mặc định (403)** | **Có** | `finance.transactions`, `finance.invoices` + check sở hữu |
| Quản lý Ví, Ngân sách, Định kỳ, Mục tiêu, Tag | **Không mặc định (403)** | **Có** | `finance.resources` + `owned_id()` |
| Quản lý Danh mục thu chi cá nhân | **Không mặc định (403)** | **Có (chỉ danh mục riêng)** | `finance.categories` (chặn sửa/xóa danh mục chuẩn) |
| Chuyển tiền nội bộ giữa 2 ví | **Không mặc định (403)** | **Có** | `finance.transfer` (kiểm tra cả 2 ví thuộc user) |
| Dự báo chi tiêu 3 lớp & Mô phỏng What-if | **Không mặc định (403)** | **Có** | `finance.forecast`, `finance.simulation` |
| Xem & Phản hồi cảnh báo bất thường | **Không mặc định (403)** | **Có** | `finance.anomaly` + lọc `user_id = session` |
| Nhập CSV/JSON & Xuất CSV/JSON cá nhân | **Không mặc định (403)** | **Có** | `finance.import_export` |

## 3. Danh sách quyền chi tiết (Extensible RBAC)

Định nghĩa tập trung tại `ROLE_PERMISSIONS` trong [api/bootstrap.php](file:///d:/Kì%201%20năm%204/quanly_thuchi/api/bootstrap.php):

- **Nhóm quyền quản trị (`admin`):**
  - `admin.dashboard`: Xem thống kê tổng quan ẩn danh toàn hệ thống.
  - `admin.users`: Xem, tạo, khóa/mở khóa, đổi vai trò, xóa người dùng.
  - `admin.categories`: Quản lý danh mục chuẩn dùng chung.
  - `admin.ml`: Quản lý nhãn huấn luyện chuẩn, chạy đánh giá & cập nhật phiên bản mô hình ML.
  - `admin.logs`: Xem `audit_logs` và `system_error_logs`.
- **Nhóm quyền tài chính cá nhân (`user`):**
  - `finance.dashboard`: Xem KPI, biểu đồ, tổng số dư ví, phân tích ML cá nhân.
  - `finance.transactions`: CRUD giao dịch cá nhân, tìm kiếm/lọc, đối soát hóa đơn.
  - `finance.resources`: CRUD ví, ngân sách, khoản định kỳ, mục tiêu, tag.
  - `finance.categories`: Xem danh mục chuẩn + CRUD danh mục cá nhân.
  - `finance.transfer`: Chuyển tiền giữa các ví thuộc sở hữu cá nhân.
  - `finance.forecast`: Chạy và xem dự báo 3 lớp cá nhân.
  - `finance.simulation`: Chạy mô phỏng giảm chi cá nhân.
  - `finance.anomaly`: Xem và gửi phản hồi Đúng/Sai cho cảnh báo bất thường cá nhân.
  - `finance.import_export`: Nhập CSV/JSON và xuất CSV/JSON dữ liệu cá nhân.
  - `finance.invoices`: Tải lên hóa đơn OCR cá nhân.
- **Nhóm quyền tài khoản chung (cả `admin` và `user`):**
  - `account.profile`: Cập nhật họ tên cá nhân.
  - `account.password`: Đổi mật khẩu cá nhân.

*Khả năng mở rộng:* Khi cần thêm vai trò mới (ví dụ `auditor` chỉ có `admin.dashboard` + `admin.logs`, hoặc `ml_operator` chỉ có `admin.ml`), chỉ cần thêm bản ghi vào bảng `roles` và ánh xạ quyền tương ứng trong `ROLE_PERMISSIONS` (hoặc chuyển sang bảng `role_permissions` trong DB) mà không phải sửa logic từng API.

## 4. Rà soát lỗ hổng bảo mật

| Hạng mục | Đánh giá & Biện pháp đã áp dụng |
|---|---|
| **Truy cập trực tiếp API / URL** | Mọi API đều yêu cầu phiên hợp lệ (`401`) và kiểm tra quyền bằng `require_permission()` (`403`). Thư mục `uploads/` có `.htaccess` chặn truy cập trực tiếp qua Apache. |
| **IDOR (Insecure Direct Object Reference)** | Không nhận `user_id` từ client; mọi `SELECT/UPDATE/DELETE` đều ràng buộc `WHERE ... AND user_id = ?` (kiểm chứng E2E: User B không thể sửa/xóa giao dịch của User A -> `404`). |
| **SQL Injection** | 100% truy vấn dùng PDO Prepared Statements với `PDO::ATTR_EMULATE_PREPARES => false`. Không nối chuỗi giá trị người dùng vào SQL. |
| **CSRF** | Cookie dùng `HttpOnly` + `SameSite=Lax`, kết hợp bắt buộc header `X-CSRF-Token` trên mọi phương thức thay đổi trạng thái (`POST`/`PUT`/`PATCH`/`DELETE`) sau khi đăng nhập. Đã kiểm chứng E2E trả `403` khi thiếu token. |
| **XSS** | Toàn bộ Frontend (`assets/js/dashboard.js`) chỉ dùng `textContent` và DOM API (`document.createElement`), tuyệt đối không dùng `innerHTML` với dữ liệu động. Header `X-Content-Type-Options: nosniff` và `X-Frame-Options: DENY` được bật. |
| **CSV Formula Injection** | `api/export.php` trung hòa ký tự đầu ô `=`, `+`, `-`, `@`, `\t`, `\r` bằng dấu nháy đơn `'`, đồng thời thêm UTF-8 BOM. |
| **Brute-force & Session Fixation** | `auth.php?action=login` giới hạn 10 lần sai / 15 phút theo email hoặc IP (`429`), gọi `session_regenerate_id(true)` khi đăng nhập và đổi mật khẩu. |
| **Lưu ý triển khai thực tế** | File `tk` ở thư mục gốc chứa danh sách tài khoản demo; cần **xóa hoặc di chuyển ra ngoài webroot** trước khi triển khai production (hiện giữ nguyên theo quy định không tự ý xóa dữ liệu gốc dự án). Cần chặn truy cập trực tiếp vào `config/`, `database/`, `python/` trong cấu hình web server và bật HTTPS (`secure` cookie tự kích hoạt khi chạy HTTPS). |
