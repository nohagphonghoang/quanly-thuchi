# 07. KẾT QUẢ KIỂM THỬ THỰC TẾ (VERIFICATION REPORT)

Mọi kết quả dưới đây đều dựa trên **lệnh thực thi thực tế** trên môi trường Windows 11 (PHP 8.3.38, Python 3.12.5, Node.js v20.20.1, MySQL cổng 3307). Database gốc `quanly_thuchi` không bị chỉnh sửa trong suốt quá trình kiểm thử.

## 1. Bảng tổng hợp các bài kiểm thử đã chạy

| # | Hạng mục kiểm thử | Lệnh / Cách chạy thực tế | Kết quả | Chi tiết ghi nhận |
|---|---|---|---|---|
| 1 | Kiểm tra cú pháp toàn bộ PHP | `php -l` trên 16 file `.php` (`api/*.php`, `config/db.php`, `database/seed.php`) | **PASS (16/16)** | Không có lỗi cú pháp |
| 2 | Kiểm tra cú pháp JavaScript | `node --check assets/js/dashboard.js` | **PASS** | Exit code 0 |
| 3 | Đối chiếu 100% DOM ID giữa JS & HTML | Script regex đối chiếu toàn bộ `getElementById()` trong `dashboard.js` với `id=` trong `index.html` | **PASS (103/103)** | `HTML IDs: 139`, `JS getElementById: 103`, `Missing: []` |
| 4 | Unit test Python CSV & ML | `python -m unittest discover -s python -v` | **PASS (10/10)** | 4 test `test_clean_csv.py` + 6 test `test_finance_ml.py` pass trong `0.020s` |
| 5 | Import Schema & Seed Idempotency | Import `database/schema.sql` vào DB tạm `quanly_thuchi_audit_test`, chạy `php database/seed.php` **2 lần liên tiếp** | **PASS** | Sau 2 lần chạy: `7 users`, `13 system categories`, `20 recurring_rules`, `5 saving_goals`, `1296 transactions` — không trùng lặp |
| 6 | E2E: Chặn truy cập chưa đăng nhập & Security headers | HTTP GET 5 endpoint khi chưa có cookie (`auth/me`, `transactions`, `dashboard_stats`, `forecast`, `admin/summary`) | **PASS** | Trả `401`, đủ `X-Content-Type-Options: nosniff` và `X-Frame-Options: DENY` |
| 7 | E2E: Đăng nhập & Cấp CSRF Token | Login User A (`sinhvien@demo.vn`), User B (`nhanvien@demo.vn`), Admin (`admin@demo.vn`) | **PASS** | `200 OK`, cấp `csrf_token` và đúng `role` |
| 8 | E2E: Kiểm tra chống CSRF | `POST /api/transactions.php` có cookie hợp lệ nhưng bỏ header `X-CSRF-Token` | **PASS** | Bị chặn `403 Forbidden` |
| 9 | E2E: Kiểm tra phân quyền RBAC Least Privilege | User gọi 4 API `admin.php`; Admin gọi 6 API tài chính cá nhân (`transactions`, `dashboard_stats`, `forecast`, `anomaly`, `resources`, `export`) | **PASS** | Tất cả đều bị chặn `403 Forbidden` |
| 10 | E2E: Transactions CRUD, tái sử dụng danh mục chuẩn, số dư ví & IDOR | User A thêm/sửa giao dịch với danh mục `"Ăn uống"`, kiểm tra ID trả về, kiểm tra số dư ví giảm đúng `120.000 đ`, không tạo bản sao danh mục; User B thử sửa/xóa giao dịch User A | **PASS** | ID trả về khớp DB thật; số lượng danh mục `"Ăn uống" = 1`; số dư ví chính xác; User B bị chặn `404` |
| 11 | E2E: Chuyển tiền nội bộ & tính nhất quán KPI | `POST /api/transfer.php` 500.000 đ giữa 2 ví; kiểm tra số dư 2 ví và `dashboard_stats.kpi.total_expense` | **PASS** | Ví nguồn giảm 500k, ví đích tăng 500k, KPI Tổng chi không đổi |
| 12 | E2E: Dự báo 3 lớp (quá khứ/hiện tại), Mô phỏng & Phản hồi bất thường | `GET forecast.php?month=2026-08` & `2026-12`; `POST simulation.php`; `GET/POST anomaly.php` | **PASS** | Tháng quá khứ `remaining_expected == 0`; tháng hiện tại dự báo > 0; mô phỏng giảm chi > 0; phản hồi cảnh báo lưu thành công |
| 13 | E2E: Import CSV (batch ML + chống trùng) & Export CSV (BOM + Formula safety) | Upload CSV 2 dòng (1 dòng bỏ trống danh mục để ML phân loại), upload lại lần 2; gọi `export.php?format=csv` với mô tả `=SUM(1,2) ...` | **PASS** | Lần 1 `imported=2`; lần 2 `imported=0, skipped=2`; file xuất có UTF-8 BOM `\xEF\xBB\xBF` và trung hòa thành `'=SUM(1,2)` |
| 14 | E2E: Đăng ký user mới, Cold-start ML, Cập nhật hồ sơ & Đổi mật khẩu | Register `newuser@test.vn`, thêm giao dịch `"Ăn trưa quán cơm phở"` không chọn danh mục, gọi `update_profile` và `change_password` | **PASS** | ML tự phân loại `"Ăn uống"` (`source=ML`) qua `training_labels`; cập nhật tên và đổi mật khẩu `200 OK` |
| 15 | E2E: Quyền riêng tư Admin, ML Evaluate thật, chống trùng danh mục, khóa tài khoản & tắt `clean` | Tạo danh mục riêng `"Quỹ Bí Mật Cá Nhân"` ở User A -> kiểm tra `admin/summary` không lộ tên; `admin/labels` chỉ có nhãn `admin`; chạy `retrain` cả 3 model; thử `clean` -> `410`; tạo trùng danh mục chuẩn -> `409`; Admin khóa `newuser` -> `auth/me` lập tức trả `401` | **PASS** | Toàn bộ khẳng định đều đạt; chỉ số ML tính thật (Category `macro_f1=0.8217`, Forecast `MAPE=22.81%`, Anomaly `precision=1.0`) |
| 16 | Dọn dẹp sau test & kiểm tra DB gốc | Xóa duy nhất DB tạm `quanly_thuchi_audit_test`, kiểm tra lại DB gốc `quanly_thuchi` | **PASS** | `ORIGINAL_DB_TABLES=6` — DB gốc còn nguyên vẹn 100% |

## 2. Hạng mục CHƯA thể chạy kiểm thử thực tế trên môi trường này (ghi nhận trung thực)

| Hạng mục | Lý do chưa thể chạy thực tế | Cách kiểm thử thay thế / điều kiện để chạy |
|---|---|---|
| **OCR trích xuất ảnh/PDF thực tế (`python/ocr_reconcile.py` qua `api/upload_invoice.php`)** | Kiểm tra môi trường thực tế cho thấy: `PIL` đã cài, nhưng **`fitz` (PyMuPDF)**, **`pytesseract`** và phần mềm **`tesseract` (kèm gói ngôn ngữ `vie`)** chưa được cài đặt trên máy. | 1. Cài Tesseract OCR (kèm `vie.traineddata`) và thêm vào `PATH` hoặc đặt biến `TESSERACT_CMD`.<br>2. Chạy `pip install -r python/requirements.txt`.<br>3. Đăng nhập tài khoản `user`, vào tab **Giao dịch & Hóa đơn** -> bấm **OCR hóa đơn** tải thử 1 ảnh JPG/PNG hóa đơn tiếng Việt và kiểm tra trạng thái `Matched`/`Pending`/`Unmatched`. |
| **Chạy ứng dụng trực tiếp trên DB `quanly_thuchi` hiện có ở cổng 3307** | DB `quanly_thuchi` hiện tại trên máy vẫn đang ở **schema cũ 6 bảng** (không có bảng `roles`, `wallets`, `audit_logs`, ...). Chúng tôi không tự ý xóa/ghi đè DB này theo yêu cầu bảo toàn dữ liệu gốc. | Sau khi người dùng xác nhận và sao lưu DB cũ, chạy `mysql -P 3307 -u root < database/schema.sql` và `php database/seed.php` để chuyển sang schema chuẩn 16 bảng. |
| **Kiểm thử giao diện trực quan trên trình duyệt (Visual E2E Browser)** | Chỉ kiểm thử qua HTTP E2E client + kiểm tra cú pháp JS + đối chiếu 103/103 DOM ID; chưa mở trình duyệt trực tiếp trên máy local để kiểm tra hiển thị responsive pixel-by-pixel trên mobile/desktop. | Mở `http://localhost/quanly_thuchi/` (hoặc chạy `php -S 127.0.0.1:8000`) trên Chrome/Edge sau khi đồng bộ DB 16 bảng, đăng nhập lần lượt `sinhvien@demo.vn` và `admin@demo.vn` và kiểm tra DevTools Responsive (375px và 1280px). |
