# 04. ĐÁNH GIÁ DATABASE & NGHIỆP VỤ TÀI CHÍNH

## 1. Cấu trúc Database chuẩn (`database/schema.sql`)

Schema chuẩn gồm **16 bảng** InnoDB (`utf8mb4_unicode_ci`), đạt chuẩn **3NF**:

| Nhóm | Bảng | Mục đích |
|---|---|---|
| Xác thực & Phân quyền | `roles`, `users` | Tách vai trò khỏi thông tin tài khoản, lưu `password_hash`, `is_active`, `last_login_at` |
| Giám sát & Kiểm toán | `audit_logs`, `system_error_logs` | Ghi vết thao tác người dùng/admin và lỗi kỹ thuật (import, OCR, server) |
| Tài chính cốt lõi | `wallets`, `categories`, `tags`, `transactions`, `transaction_tags` | Quản lý ví, danh mục chuẩn & riêng, thẻ, sổ giao dịch Thu/Chi/Transfer |
| Kế hoạch & Đối soát | `recurring_rules`, `budgets`, `saving_goals`, `invoices` | Khoản định kỳ, hạn mức ngân sách tháng, mục tiêu tiết kiệm, hóa đơn OCR |
| Machine Learning | `ml_models`, `training_labels`, `expense_forecasts`, `anomaly_alerts` | Phiên bản & chỉ số mô hình, nhãn huấn luyện, kết quả dự báo, cảnh báo bất thường |

## 2. Sơ đồ quan hệ (ERD)

```mermaid
erDiagram
  roles ||--o{ users : assigns
  users ||--o{ wallets : owns
  users ||--o{ categories : customizes
  users ||--o{ tags : owns
  users ||--o{ transactions : records
  wallets ||--o{ transactions : source_wallet
  wallets ||--o{ transactions : counter_wallet
  categories ||--o{ transactions : classifies
  transactions ||--o{ transaction_tags : has
  tags ||--o{ transaction_tags : labels
  users ||--o{ recurring_rules : schedules
  categories ||--o{ recurring_rules : categorizes
  users ||--o{ budgets : sets
  categories ||--o{ budgets : limits
  users ||--o{ saving_goals : targets
  users ||--o{ invoices : uploads
  transactions ||--o| invoices : matched_tx
  ml_models ||--o{ expense_forecasts : produces
  ml_models ||--o{ anomaly_alerts : detects
  transactions ||--o| anomaly_alerts : flagged
  categories ||--o{ training_labels : labels
  users ||--o{ audit_logs : logs
  users ||--o{ system_error_logs : errors
```

## 3. Các vấn đề Database đã phát hiện & xử lý

### 3.1. Vấn đề nghiêm trọng về đồng bộ môi trường local (CẦN XÁC NHẬN NGƯỜI DÙNG)
- **Phát hiện thực tế khi kiểm tra MySQL cổng `3307`:** Database `quanly_thuchi` đang tồn tại trên máy local vẫn đang ở **schema cũ 6 bảng** (`users`, `categories`, `payment_methods`, `transactions`, `budgets`, `invoices` — thiếu hoàn toàn `roles`, `wallets`, `audit_logs`, `system_error_logs`, `recurring_rules`, `saving_goals`, `tags`, `transaction_tags`, `ml_models`, `training_labels`, `expense_forecasts`, `anomaly_alerts`).
- Ngoài ra trong thư mục `database/` còn tồn tại 2 file cũ: `database/quanly_thuchi.sql` (schema trung gian dùng `accounts`) và `database/migrations/001_ml_metadata.sql` (đã gộp vào `schema.sql`).
- **Xử lý an toàn:** Theo nguyên tắc không tự ý xóa database/dữ liệu gốc, **chúng tôi giữ nguyên hoàn toàn database `quanly_thuchi` hiện có trên cổng 3307** và tiến hành kiểm thử E2E trên database tách biệt tạm `quanly_thuchi_audit_test` (đã dọn sạch sau kiểm thử).
- **Khuyến nghị trước khi chạy ứng dụng thực tế:** Sao lưu database `quanly_thuchi` hiện tại bằng `mysqldump`, sau đó khởi tạo lại theo `database/schema.sql` và chạy `php database/seed.php` (hoặc tạo script migrate dữ liệu từ 6 bảng cũ sang 16 bảng mới nếu cần giữ lại 20 giao dịch cũ).

### 3.2. Lỗi `UNIQUE KEY` với `NULL` trên bảng `categories` (ĐÃ SỬA trong `schema.sql`)
- **Vấn đề:** `UNIQUE KEY uq_categories_scope_name (user_id, name)` không ngăn được trùng lặp danh mục hệ thống vì trong MySQL `NULL != NULL`. Chạy `seed.php` 2 lần làm nhân đôi cả 13 danh mục chuẩn.
- **Đã sửa:** Thêm cột sinh tự động `scope_user_id BIGINT UNSIGNED GENERATED ALWAYS AS (COALESCE(user_id, 0)) STORED` và đặt `UNIQUE KEY uq_categories_scope_name (scope_user_id, name)`. Kết hợp kiểm tra trùng ở tầng PHP (`api/admin.php`, `api/resources.php`).

### 3.3. Thiếu index và ràng buộc lỏng (ĐÃ SỬA trong `schema.sql`)
- Bổ sung index `ix_transactions_wallet (user_id, wallet_id)` và `ix_transactions_counter_wallet (user_id, counter_wallet_id)` phục vụ tính số dư thực tế từng ví.
- Bổ sung index `ix_invoices_matched_tx (matched_tx_id)` phục vụ đối soát hóa đơn.
- Siết chặt ràng buộc `chk_forecast_range`: `predicted_amount >= 0 AND min_amount >= 0 AND min_amount <= predicted_amount AND predicted_amount <= max_amount`.

### 3.4. Seed chưa idempotent (ĐÃ SỬA trong `database/seed.php`)
- Chạy `seed.php` 2 lần trước đây làm nhân đôi `categories`, `recurring_rules`, `saving_goals`, `training_labels`, `anomaly_alerts` (lỗi duplicate key ở `anomaly_alerts`).
- Đã cập nhật kiểm tra `WHERE NOT EXISTS` / `ON DUPLICATE KEY UPDATE` và kiểm chứng thực tế chạy `seed.php` 2 lần liên tiếp cho số bản ghi hoàn toàn ổn định (`7 users`, `13 system categories`, `20 recurring_rules`, `5 saving_goals`, `1296 transactions`).

### 3.5. Nguy cơ trùng giao dịch khi nhập CSV
- Trước đây `import_csv.php` chỉ loại trùng trong nội bộ 1 file CSV, không đặt `external_fingerprint` nên nhập lại cùng file CSV sẽ nhân đôi toàn bộ giao dịch trong DB.
- **Đã sửa:** Tính `SHA-256(date|type|amount|lowercase(description))` và dùng `ON DUPLICATE KEY UPDATE transaction_id = transaction_id` kết hợp unique key `uq_transactions_fingerprint (user_id, external_fingerprint)`.

## 4. Kiểm tra tính nhất quán nghiệp vụ tài chính

| Nghiệp vụ | Công thức chuẩn (Backend là nguồn chân lý duy nhất) | Tính nhất quán |
|---|---|---|
| Tổng thu kỳ | $\sum \text{amount}$ với `transaction_type = 'Thu'` trong kỳ `[YYYY-MM-01, next_month)` | Nhất quán, loại trừ `Transfer` |
| Tổng chi kỳ | $\sum \text{amount}$ với `transaction_type = 'Chi'` trong kỳ | Nhất quán, loại trừ `Transfer` |
| Số dư ròng kỳ | $\text{Tổng thu kỳ} - \text{Tổng chi kỳ}$ | Tính tại `dashboard_stats.php` |
| Tỷ lệ tiết kiệm | $\text{round}((\text{Số dư ròng} / \text{Tổng thu}) \times 100, 1)$ nếu $\text{Tổng thu} > 0$, ngược lại `0` | Tính tại `dashboard_stats.php` |
| Số dư hiện tại của ví | $\text{opening\_balance} + \sum \text{Thu}_{\text{ví}} - \sum \text{Chi}_{\text{ví}} - \sum \text{Transfer}_{\text{ra}} + \sum \text{Transfer}_{\text{vào}}$ | Thống nhất giữa `resources.php` và `dashboard_stats.php` |
| Cơ cấu chi theo danh mục | `LEFT JOIN categories` + `COALESCE(c.name, 'Chưa phân loại')` | Tổng các danh mục luôn khớp 100% Tổng chi kỳ |
| Ngân sách tháng | So sánh thực chi cùng `category_id` trong kỳ với `limit_amount`; `category_id_for()` tái sử dụng `category_id` chuẩn | Không còn lệch ID danh mục |
| Dự báo chi tháng sau | Đồng bộ 1 con số thống nhất từ mô hình 3 lớp (`forecast.php`) lên cả KPI Dashboard và bảng Dự báo; OLS hiển thị tách biệt làm chỉ số tham chiếu | Loại bỏ mâu thuẫn 2 con số trên cùng màn hình |
