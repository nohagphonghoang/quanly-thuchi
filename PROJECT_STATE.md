# Trạng thái dự án

## Tiến độ kế hoạch sửa lỗi & nâng cấp (Cập nhật: 25/12/2026)

Xem chi tiết tại `docs/BAO_CAO_DANH_GIA_HIEN_TAI.md` (mục `0. Tóm tắt tiến độ hiện tại`).

- **Nhánh hiện tại:** `ui-redesign` (commit gần nhất: `ddf3572` — `giaidoan6`).
- **Đã hoàn thành (8/8 giai đoạn — GĐ 0 → GĐ 7):**
  - **GĐ 0** (Baseline & test matrix — đã commit ở `316f357`)
  - **GĐ 1** (Bảo mật nền & session — 1A + 1B, đã commit ở `316f357`)
  - **GĐ 2** (Authorization & data isolation — 2A, 2B, đã commit ở `316f357`)
  - **GĐ 3** (Data integrity & logic tài chính — 3A–3D, đã commit ở `316f357`)
  - **GĐ 4** (UI/UX & frontend reliability — 6 ES modules, lazy/targeted refresh, đã commit ở `316f357`)
  - **GĐ 5** (ML/OCR & nghiệp vụ nâng cao — OCR fixtures, ML class-imbalance metrics, recurring execution, pagination & lọc ngày, đã commit ở `10a2304`)
  - **GĐ 6** (Backup, restore & vận hành — `scripts/backup_db.php`, `scripts/restore_db.php`, restore drill 100%, retention, cron/Task Scheduler, production seed guard, `docs/PRODUCTION_OPERATIONS.md`, đã commit ở `ddf3572`)
  - **GĐ 7** (Regression, E2E & release — fix fallback magic-bytes MIME trong `api/upload_invoice.php`, `tests/phase7_release_smoke_test.php` 16/16 PASS, toàn bộ regression PHP 38/38 + JS 7/7 + Node 10/10 + Python 23/23 + 9/9 live MySQL suites PASS, browser E2E desktop/tablet/mobile + Production CSP + Accessibility PASS, `docs/RELEASE_CHECKLIST.md` — chưa commit)
  - *Nâng cấp UI (`docs/UI_REDESIGN_LOG.md`): đã hoàn tất 8/8 giai đoạn.*
- **Bước cuối:**
  - Người dùng tự commit các thay đổi **GĐ 7** đang nằm trong working tree và thực hiện pre-deploy checklist tại `docs/RELEASE_CHECKLIST.md` + `docs/PRODUCTION_OPERATIONS.md` khi triển khai production.

## [LOCKED - OK]

- `config/db.php`: kết nối PDO MySQL, charset UTF-8 và xử lý lỗi kết nối.
- `assets/css/style.css`: giao diện hiện có ổn định.
- `api/upload_invoice.php`: upload/OCR hóa đơn.
- `python/ocr_reconcile.py`: OCR hóa đơn.
- `python/requirements.txt`: dependency OCR.
- `python/clean_csv.py` + `python/test_clean_csv.py`: làm sạch CSV và test.
- `python/finance_ml.py` + `python/test_finance_ml.py`: phân loại, dự báo tổng và bất thường.

## [FIXED]

- **Dùng DEMO_USER_ID** -> thay bằng session user_id ở mọi API tài chính. API không nhận user_id từ request.
- **Không có auth/RBAC** -> thêm `api/auth.php`, session cookie HttpOnly/SameSite và `require_authenticated_user`/`require_role`.
- **API tài chính chưa chặn quyền** -> `transactions`, `dashboard_stats`, `forecast`, `import_csv`, `upload_invoice`, `resources`, `anomaly`, `simulation`, `export` đều kiểm tra session.
- **Admin API chưa chặn role** -> `api/admin.php` dùng `require_role('admin')`, trả 401/403 đúng chuẩn.
- **Dashboard chỉ dự báo tổng** -> `api/forecast.php` chia 3 lớp fixed/variable/seasonal, trả this_month và next_month có min/max/confidence.
- **Không có phản hồi bất thường** -> thêm `api/anomaly.php` và UI đúng/sai.
- **Không có mô phỏng** -> thêm `api/simulation.php` và form mô phỏng giảm chi.
- **Dashboard lỗi `Máy chủ không thể xử lý yêu cầu`** -> Python `finance_ml.py` dùng stdout cp1252 mặc định của Windows nên không encode được ký tự tiếng Việt; `api/bootstrap.php` đặt `PYTHONIOENCODING=utf-8`, `finance_ml.py`, `clean_csv.py`, `ocr_reconcile.py` reconfigure stdin/stdout/stderr sang UTF-8. Quy ước bất biến: mọi subprocess Python phải dùng UTF-8 cho JSON và log.

## [ADDED]

- `database/schema.sql`: MySQL/InnoDB 3NF, roles/users, audit/error logs, wallets/categories/tags, transactions, recurring, invoices, budgets, goals, ML tables.
- `database/seed.php`: 2 admin + 5 user, 12 tháng lịch sử, vài trăm giao dịch, ví, tag, ngân sách, mục tiêu, recurring, invoices, ML, forecast, alert và log.
- `DATABASE_DESIGN.md`: so sánh MySQL/PostgreSQL/SQLite, ERD, chuẩn hóa và ràng buộc.
- `api/forecast.php`: dự báo tháng này/tháng tới, lưu `expense_forecasts`.
- `api/resources.php`: CRUD ví/tag/định kỳ/ngân sách/mục tiêu.
- `api/transfer.php`: chuyển tiền nội bộ giữa ví.
- `api/import_json.php`, `api/export.php`: nhập JSON/xuất CSV hoặc JSON.
- `api/admin.php`: dashboard vận hành, quản lý user/role, danh mục chuẩn, retrain model và log.

## [RBAC]

- `user`: CRUD dữ liệu của chính mình, dashboard, forecast, simulation, anomaly feedback.
- `admin`: toàn quyền user + dashboard vận hành, CRUD user/role, danh mục chuẩn, model/log.
- Mọi truy vấn dữ liệu cá nhân dùng session `user.id`; admin dashboard chỉ trả tổng hợp/ẩn danh.

## Quyết định vai trò

- Admin/Manager là cần thiết cho yêu cầu đồ án hiện tại vì hệ thống có 2 vai trò và cần quản trị user, danh mục, log, model.
- Với một ứng dụng tài chính cá nhân thuần túy, Admin không phải điều kiện bắt buộc; nhưng trong dự án này Admin phải tồn tại để hoàn thành ma trận RBAC và giám sát vận hành.

## Chạy DB & seed

```powershell
mysql -u root -p < database/schema.sql
php database/seed.php
```

Nếu DB đã tồn tại, chạy schema trên DB mới hoặc drop database trước. `config/db.php` đọc `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`.

## Tài khoản test

| Email | Mật khẩu | Vai trò |
|---|---|---|
| admin@demo.vn | Demo123! | admin |
| manager@demo.vn | Demo123! | admin |
| sinhvien@demo.vn | Demo123! | user |
| nhanvien@demo.vn | Demo123! | user |
| freelancer@demo.vn | Demo123! | user |
| giaodich@demo.vn | Demo123! | user |
| giadinh@demo.vn | Demo123! | user |

## [PENDING / UPGRADE]

- Chưa có PHP/MySQL trong PATH của môi trường kiểm tra này nên chưa chạy `php -l`/schema thật.
- OCR cần Tesseract và tiếng Việt ngoài project.
- Cần chạy seed một lần trên MySQL mới; seed dùng `RAND()` để gắn tag.
