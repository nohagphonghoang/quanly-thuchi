# 08. ĐỀ XUẤT PHÁT TRIỂN & QUẢN TRỊ DỰ ÁN

## 1. Việc cần người dùng xác nhận & thực hiện ngay trước khi vận hành

1. **Đồng bộ Database `quanly_thuchi` trên MySQL cổng `3307`:**
   - Hiện tại database `quanly_thuchi` trên máy local vẫn là **schema cũ 6 bảng** (`payment_methods`, không có `roles`/`wallets`). Code backend hiện tại yêu cầu **schema 16 bảng** trong [database/schema.sql](file:///d:/Kì%201%20năm%204/quanly_thuchi/database/schema.sql).
   - **Khuyến nghị an toàn:** Backup dữ liệu hiện có (`mysqldump -P 3307 -u root quanly_thuchi > backup_old.sql`), sau đó quyết định:
     - *Phương án A (cho demo/đồ án):* Tạo lại DB từ `database/schema.sql` rồi chạy `php database/seed.php`.
     - *Phương án B (nếu cần giữ 20 giao dịch cũ):* Viết script chuyển đổi dữ liệu từ 6 bảng cũ sang 16 bảng mới sau khi backup.
2. **Dọn dẹp tệp nhạy cảm và tệp thừa sau khi xác nhận:**
   - Xóa hoặc di chuyển file `tk` (chứa email + mật khẩu demo) ra khỏi thư mục webroot trước khi deploy.
   - Lưu trữ hoặc gỡ bỏ 2 tệp schema cũ không còn dùng (`database/quanly_thuchi.sql` và `database/migrations/001_ml_metadata.sql`) để tránh nhầm lẫn khi bàn giao.
   - Thêm cấu hình chặn web server (Apache `.htaccess` hoặc Nginx `location`) không cho truy cập trực tiếp vào `config/`, `database/`, `python/`, `docs/`.

---

## 2. Những cải tiến có giá trị thực tế cao (nên làm ở giai đoạn tiếp theo)

| Ưu tiên | Đề xuất | Giá trị mang lại |
|---|---|---|
| Cao | **Phân trang (Pagination) cho bảng giao dịch & nhật ký** | Hiện giới hạn cứng `LIMIT 500` giao dịch và `LIMIT 200` log; phân trang giúp mượt hơn khi dữ liệu lớn. |
| Cao | **Tự động sinh giao dịch từ `recurring_rules` (Cron/Nút xác nhận đến hạn)** | Hiện `recurring_rules` mới dùng để tính dự báo 3 lớp; bổ sung nút "Ghi nhận các khoản định kỳ đến hạn" sẽ khép kín luồng nghiệp vụ. |
| Trung bình | **Gắn `tags` ngay khi thêm/sửa giao dịch và lọc theo tag** | Bảng `transaction_tags` và CRUD `tags` đã có sẵn, chỉ cần thêm ô chọn multi-tag trên form giao dịch và bộ lọc. |
| Trung bình | **Cải thiện NLP tiếng Việt cho Naive Bayes** | Kết hợp phiên bản không dấu + bigram (cụm 2 từ như `"tiền nhà"`, `"gửi xe"`, `"cà phê"`) để tăng độ chính xác khi người dùng gõ không dấu. |
| Trung bình | **Hệ thống thông báo in-app (Notification Center)** | Lưu thông báo vượt ngân sách, khoản định kỳ sắp đến hạn (trước 3 ngày) và cảnh báo bất thường mới có trạng thái đã đọc/chưa đọc. |
| Trung bình | **Lưu cấu hình môi trường qua `.env` + `.env.example`** | Chuẩn hóa triển khai giữa local/staging/production thay vì hardcode default `port=3307`, `user=root` trong `config/db.php`. |
| Thấp | **Cài đặt Tesseract + PyMuPDF hoặc tách dịch vụ OCR** | Hoàn thiện tính năng OCR hóa đơn đầu-cuối trên môi trường triển khai thực tế. |

---

## 3. Những thành phần đang tốt — NÊN GIỮ NGUYÊN

- **Kiến trúc PHP 8 + PDO MySQL + Vanilla JS + Python CLI nhẹ:** Khởi chạy nhanh, không tốn công build phức tạp, rất phù hợp quy mô ứng dụng tài chính cá nhân và đồ án thực tế.
- **Chuẩn hóa Database 3NF (`schema.sql`):** Thiết kế 16 bảng rõ ràng, tách biệt tốt giữa RBAC, tài chính, kế hoạch, đối soát và ML.
- **Mô hình RBAC Permission-based (`ROLE_PERMISSIONS` + `require_permission`):** Tách bạch Admin/User theo Least Privilege, dễ mở rộng vai trò mới.
- **Module làm sạch CSV (`python/clean_csv.py`) và chấm điểm đối soát hóa đơn (`api/upload_invoice.php`):** Xử lý tốt định dạng tiền/ngày tiếng Việt và logic khớp hóa đơn hợp lý.
- **Bộ 3 thuật toán ML thuần standard library (`python/finance_ml.py`):** Minh bạch, dễ giải thích, đánh giá trung thực không phụ thuộc framework ML nặng.

---

## 4. Những thứ KHÔNG NÊN phát triển thêm (tránh phình hệ thống vô ích)

- **Không thêm quyền xem chi tiết giao dịch cá nhân cho Admin:** Phá vỡ nguyên tắc quyền riêng tư dữ liệu tài chính cá nhân; nếu cần hỗ trợ sự cố người dùng, chỉ nên làm cơ chế user tự xuất file hỗ trợ hoặc cấp quyền tạm có thời hạn + ghi audit log bắt buộc.
- **Không khôi phục nút "Dọn giao dịch trùng toàn hệ thống" ở Admin:** Rủi ro xóa nhầm giao dịch hợp lệ của người dùng; chống trùng đã được xử lý đúng chỗ bằng `external_fingerprint` khi nhập file.
- **Không dùng Deep Learning / LSTM / Prophet nặng cho dự báo tài chính cá nhân:** Mỗi người dùng thường chỉ có 6–24 điểm dữ liệu tháng — quá ít cho mạng nơ-ron, dễ overfit và tốn tài nguyên máy chủ mà không chính xác hơn mô hình 3 lớp (định kỳ + xu hướng + mùa vụ).
- **Không viết lại sang React/Next.js hay Microservices chỉ để "trông hiện đại":** Tăng mạnh độ phức tạp vận hành mà không tạo thêm giá trị nghiệp vụ so với hệ thống hiện tại.
