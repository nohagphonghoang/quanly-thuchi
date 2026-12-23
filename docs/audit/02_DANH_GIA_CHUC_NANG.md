# 02. ĐÁNH GIÁ TOÀN BỘ CHỨC NĂNG (FEATURE AUDIT)

Tài liệu đánh giá hiện trạng từng chức năng **trước khi sửa** theo 4 trạng thái (`TỐT`, `CẦN TỐI ƯU`, `BỊ LỖI`, `THIẾU`), kèm phương án xử lý và kết quả sau khi hoàn thiện.

## 1. Bảng tổng hợp đánh giá chức năng

| # | Tên chức năng | File liên quan | Trạng thái ban đầu | Mức độ ưu tiên | Đã sửa code? |
|---|---|---|---|---|---|
| 1 | Khởi tạo giao diện & gắn sự kiện JS | `assets/js/dashboard.js` | **BỊ LỖI (Nghiêm trọng)** | P0 | Có |
| 2 | Đăng nhập / Đăng ký / Đăng xuất / Kiểm tra phiên | `api/auth.php`, `api/bootstrap.php` | **CẦN TỐI ƯU / BỊ LỖI** | P0 | Có |
| 3 | Phân quyền Admin / User & Least Privilege | `api/bootstrap.php`, toàn bộ `api/*.php`, `index.html` | **BỊ LỖI (Nghiêm trọng)** | P0 | Có |
| 4 | Chống CSRF trên API thay đổi dữ liệu | `api/bootstrap.php`, `assets/js/dashboard.js` | **THIẾU** | P0 | Có |
| 5 | Quản lý giao dịch (CRUD + tìm kiếm + lọc) | `api/transactions.php`, `assets/js/dashboard.js` | **BỊ LỖI** | P0 | Có |
| 6 | Liên kết danh mục hệ thống khi thêm giao dịch | `api/bootstrap.php` (`category_id_for`) | **BỊ LỖI (Nghiêm trọng)** | P0 | Có |
| 7 | Quản lý ví, ngân sách, định kỳ, mục tiêu, tag | `api/resources.php`, `index.html`, `dashboard.js` | **CẦN TỐI ƯU / BỊ LỖI** | P1 | Có |
| 8 | Quản lý danh mục cá nhân của User | `api/resources.php`, `index.html` | **THIẾU** | P1 | Có |
| 9 | Chuyển tiền nội bộ giữa ví | `api/transfer.php`, `api/resources.php` | **CẦN TỐI ƯU** | P1 | Có |
| 10 | Thống kê Dashboard & Biểu đồ | `api/dashboard_stats.php`, `dashboard.js` | **BỊ LỖI / CẦN TỐI ƯU** | P1 | Có |
| 11 | Dự báo chi tiêu 3 lớp | `api/forecast.php`, `dashboard.js` | **BỊ LỖI** | P1 | Có |
| 12 | Mô phỏng giảm chi (What-if) | `api/simulation.php`, `index.html` | **CẦN TỐI ƯU** | P2 | Có |
| 13 | Phát hiện & phản hồi bất thường | `api/anomaly.php`, `api/dashboard_stats.php`, `finance_ml.py` | **CẦN TỐI ƯU** | P1 | Có |
| 14 | Phân loại danh mục bằng ML (Naive Bayes) | `python/finance_ml.py`, `api/bootstrap.php` | **CẦN TỐI ƯU** | P1 | Có |
| 15 | Huấn luyện / Đánh giá lại mô hình ML (Admin) | `api/admin.php`, `python/finance_ml.py` | **BỊ LỖI (Số liệu giả)** | P0 | Có |
| 16 | Nhập CSV / Nhập JSON | `api/import_csv.php`, `api/import_json.php`, `clean_csv.py` | **CẦN TỐI ƯU** | P1 | Có |
| 17 | Xuất CSV / Xuất JSON | `api/export.php` | **CẦN TỐI ƯU (Bảo mật)** | P1 | Có |
| 18 | Upload hóa đơn OCR & Đối soát | `api/upload_invoice.php`, `python/ocr_reconcile.py` | **TỐT (Cần tối ưu nhẹ)** | P2 | Có |
| 19 | Quản lý hồ sơ & Đổi mật khẩu | `api/auth.php`, `index.html` | **THIẾU** | P1 | Có |
| 20 | Dọn giao dịch trùng toàn hệ thống (`admin/clean`) | `api/admin.php`, `index.html` | **THỪA / NGUY HIỂM** | P0 | Có (Đã vô hiệu hóa) |
| 21 | Giao diện Quản trị hệ thống (Admin Console) | `index.html`, `dashboard.js`, `api/admin.php` | **THIẾU / SƠ SÀI** | P1 | Có |

---

## 2. Phân tích chi tiết từng chức năng

### 2.1. Các chức năng BỊ LỖI nghiêm trọng (đã sửa)

1. **Lỗi phạm vi hàm JavaScript làm sập toàn bộ Frontend (`assets/js/dashboard.js`)**
   - **Mục đích nghiệp vụ:** Khởi chạy trang, gắn sự kiện đăng nhập/đăng xuất, tải dự báo, bất thường, sửa giao dịch, quản trị.
   - **Cách hoạt động trước sửa:** 4 khối hàm bị lồng nhầm vào bên trong thân hàm khác (`loadForecast`/`loadAnomalies`/`sendAnomalyFeedback` nằm trong `loadDashboard`; `editTransaction` nằm trong `deleteTransaction`; `loadAdminLogs` nằm trong `loadAdminUsers`; `cleanData` nằm trong `retrainForecast`).
   - **Vấn đề phát hiện:** Ngay khi `DOMContentLoaded` chạy `bindAuth()`, JS ném `ReferenceError: loadAdminLogs is not defined`, khiến **toàn bộ event listener phía sau không được gắn** (không đăng nhập được, không tải được dự báo/bất thường, không sửa được giao dịch).
   - **Phương án xử lý:** Tách toàn bộ hàm về top-level đúng phạm vi, kiểm chứng cú pháp bằng `node --check` và kiểm tra khớp 103/103 DOM ID.

2. **Lỗi `category_id_for()` nhân bản danh mục hệ thống (`api/bootstrap.php`)**
   - **Mục đích nghiệp vụ:** Ánh xạ tên danh mục người dùng chọn sang `category_id`.
   - **Vấn đề phát hiện:** Chỉ tìm `WHERE user_id = ? AND name = ?`, bỏ qua danh mục chuẩn (`user_id IS NULL`). Khi user thêm giao dịch với `"Ăn uống"`, hệ thống tạo bản sao `"Ăn uống"` riêng với `category_id` khác, làm **gãy hoàn toàn biểu đồ ngân sách** và **tách đôi lát biểu đồ cơ cấu chi**.
   - **Phương án xử lý:** Ưu tiên tìm `(user_id = ? OR user_id IS NULL)` và tái sử dụng danh mục chuẩn hiện có.

3. **Lỗi trả sai ID sau `INSERT` do gọi `audit_log()` trước `$pdo->lastInsertId()` (`api/transactions.php`, `api/resources.php`, `api/upload_invoice.php`)**
   - **Vấn đề phát hiện:** `audit_log()` thực hiện `INSERT INTO audit_logs`, ghi đè giá trị `LAST_INSERT_ID()`. Vì vậy API trả về `audit_logs.log_id` thay vì `transaction_id` / `wallet_id` / `budget_id` thật.
   - **Phương án xử lý:** Lưu `$savedId = (int)$pdo->lastInsertId()` ngay sau câu lệnh `INSERT` chính, trước khi gọi `audit_log()`.

4. **Lỗi giả mạo chỉ số ML trong `api/admin.php?action=retrain`**
   - **Vấn đề phát hiện:** Hardcode cố định `f1: 0.82`, `mae: 0.12`, `rmse: 0.16`, `f1: 0.78` mà không chạy Python hay đánh giá dữ liệu thật.
   - **Phương án xử lý:** Bổ sung chế độ `evaluate` thực tế trong `python/finance_ml.py` (5-fold CV, rolling backtest, feedback precision) và gọi thật từ `api/admin.php`.

5. **Lỗi công thức ngày và trùng lặp mùa vụ trong Dự báo 3 lớp (`api/forecast.php`)**
   - **Vấn đề phát hiện:**
     - Dùng `date('d')` cố định nên chọn tháng quá khứ vẫn cộng thêm chi phí dự kiến còn lại; chọn tháng tương lai chỉ tính phần ngày còn lại.
     - Mùa vụ so sánh tổng chi năm trước (gồm cả chi cố định) với trung bình biến đổi (đã trừ chi cố định) gây cộng trùng.
     - Khi `budget = 0` và `income = 0`, điều kiện `$currentExpected >= $limit * 0.85` (`0 >= 0`) báo sai trạng thái `"Sắp vượt"`.
     - Hiển thị 2 con số dự báo khác nhau giữa thẻ KPI (`finance_ml.py` OLS) và mục Dự báo (`forecast.php` 3 lớp).
   - **Phương án xử lý:** Sửa toàn bộ logic quá khứ/hiện tại/tương lai, trừ chi cố định trước khi tính mùa vụ, thêm trạng thái `"Chưa thiết lập hạn mức"`, đồng bộ KPI theo mô hình 3 lớp và hiển thị rõ giới hạn dữ liệu.

6. **Lỗi không kiểm tra lại DB tại `api/auth.php?action=me`**
   - **Vấn đề phát hiện:** Chỉ đọc `$_SESSION['user']` mà không kiểm tra `is_active` trong DB. Nếu Admin khóa tài khoản, User vẫn qua được `action=me`.
   - **Phương án xử lý:** Gọi `require_authenticated_user(false)` để kiểm tra `is_active` và vai trò mới nhất từ DB.

### 2.2. Chức năng THỪA / NGUY HIỂM (đã vô hiệu hóa)

- **`POST api/admin.php` (`action = clean` — "Dọn dữ liệu trùng"):**
  - **Lý do loại bỏ:** Thực thi `DELETE` trực tiếp trên bảng `transactions` của **mọi người dùng** dựa theo `(user_id, date, amount, description, category_id)`. Điều này: (1) vi phạm nguyên tắc Admin không được tự ý xóa dữ liệu tài chính cá nhân của người dùng; (2) xóa nhầm các giao dịch hợp lệ diễn ra 2 lần trong cùng một ngày (ví dụ mua 2 ly cà phê cùng giá).
  - **Giải pháp thay thế đúng nghiệp vụ:** Chống trùng ngay từ đầu vào nhập file (`import_csv.php`, `import_json.php`) bằng `external_fingerprint` + `ON DUPLICATE KEY UPDATE`. Endpoint `clean` hiện trả về `410 Gone` kèm giải thích rõ.

### 2.3. Chức năng THIẾU (đã bổ sung)

1. **Bảo vệ CSRF (`X-CSRF-Token`)** trên mọi endpoint thay đổi trạng thái.
2. **Quản lý hồ sơ & Đổi mật khẩu** (`update_profile`, `change_password`) kèm modal trên header cho cả User và Admin.
3. **Quản lý danh mục cá nhân của User** (`api/resources.php?resource=categories`), bảo vệ không cho User sửa/xóa danh mục chuẩn của hệ thống.
4. **Tính số dư thực tế theo từng ví** (`current_balance`) và cho phép chọn ví khi thêm/sửa giao dịch.
5. **Giao diện trực quan thay thế JSON thô**: thay `<textarea>` JSON ở mục Ví/Ngân sách/Định kỳ/Mục tiêu/Tag và thay 5 hộp thoại `window.prompt()` sửa giao dịch bằng form & modal chuẩn Bootstrap.
6. **Giao diện Quản trị (Admin Console) hoàn chỉnh**: quản lý tài khoản (tạo/khóa/mở/đổi vai trò/xóa), danh mục chuẩn, nhãn ML chuẩn, đánh giá mô hình thật và bảng nhật ký có bộ lọc.

### 2.4. Chức năng TỐT (được giữ nguyên lõi và tối ưu nhẹ)

- **`python/clean_csv.py` & `python/test_clean_csv.py`:** Chuẩn hóa ngày, loại giao dịch tiếng Việt/Anh, phân tách dấu chấm/phẩy tiền VNĐ, loại trùng trong file hoạt động chính xác (4/4 test pass).
- **`api/upload_invoice.php` & `python/ocr_reconcile.py`:** Kiểm tra MIME thật bằng `finfo`, tên file ngẫu nhiên, công thức chấm điểm đối soát (0.5 số tiền + 0.3 ngày + 0.2 nhà cung cấp) tốt; đã bổ sung `run_python_script` chuẩn UTF-8, sửa thứ tự lấy `lastInsertId()` và ghi `audit_logs`/`system_error_logs`.
- **`config/db.php`:** Kết nối PDO chuẩn (`EMULATE_PREPARES => false`, `ERRMODE_EXCEPTION`, đọc biến môi trường) — giữ nguyên.
