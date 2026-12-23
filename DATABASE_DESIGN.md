# Thiết kế cơ sở dữ liệu

## Chọn MySQL

MySQL/InnoDB được chọn vì stack hiện tại đã dùng PDO MySQL, dễ chạy local/XAMPP và phù hợp demo đồ án. PostgreSQL mạnh hơn về JSON/window function nhưng tăng chi phí cài đặt. SQLite đơn giản nhưng hạn chế đồng thời và RBAC/khóa ngoại trong môi trường nhiều user. MySQL cân bằng tốt nhất cho dữ liệu thời gian, khóa ngoại và truy vấn thống kê.

## ERD tổng quát

```mermaid
erDiagram
  roles ||--o{ users : assigns
  users ||--o{ wallets : owns
  users ||--o{ transactions : owns
  users ||--o{ categories : customizes
  categories ||--o{ transactions : groups
  wallets ||--o{ transactions : records
  users ||--o{ recurring_rules : schedules
  users ||--o{ budgets : limits
  users ||--o{ saving_goals : targets
  users ||--o{ invoices : uploads
  transactions ||--o{ transaction_tags : tagged
  tags ||--o{ transaction_tags : used
  ml_models ||--o{ expense_forecasts : generates
  ml_models ||--o{ anomaly_alerts : generates
  transactions ||--o{ anomaly_alerts : flagged
  users ||--o{ audit_logs : audited
  users ||--o{ system_error_logs : reported
```

## Chuẩn hóa

- **1NF:** mọi cột đơn trị; tag dùng bảng nối `transaction_tags`.
- **2NF:** khóa phụ thuộc đầy đủ vào khóa chính; dữ liệu ví/danh mục/tài khoản tách riêng.
- **3NF:** không lưu tên user/category trong giao dịch; chỉ lưu khóa ngoại.
- `roles` và `users` tách quyền khỏi thông tin tài khoản.
- `ml_models`, `training_labels`, `expense_forecasts`, `anomaly_alerts` tách phiên bản model khỏi dữ liệu dự báo/cảnh báo.

## Ràng buộc chính

- `users.email` unique; mật khẩu chỉ lưu hash.
- `transactions.amount > 0`; `budgets.limit_amount >= 0`; `saving_goals.target_amount > 0`.
- `categories(user_id,name)` unique cho danh mục riêng; `wallets(user_id,name)` unique.
- `transaction_tags` dùng khóa ghép để tránh tag trùng.
- `expense_forecasts` kiểm tra `min_amount <= predicted_amount <= max_amount`.
- `anomaly_alerts` kiểm tra confidence trong [0,1].
- Index theo `(user_id, transaction_date)`, `(user_id, transaction_type, transaction_date)`, `(user_id, next_run_date, is_active)`.

## Bảo mật & RBAC

- `role_id` xác định `admin` hoặc `user`.
- API luôn lấy `user_id` từ session, không nhận `user_id` từ request.
- API admin dùng `require_role('admin')`.
- Dữ liệu cá nhân chỉ truy vấn theo session user.
- Dashboard admin chỉ trả tổng hợp/ẩn danh, không trả mô tả giao dịch cá nhân.
