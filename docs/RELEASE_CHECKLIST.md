# Release Checklist — FinGuard

Tài liệu xác nhận trước khi phát hành (Release Gate) cho hệ thống quản lý thu chi cá nhân **FinGuard** (nhánh `ui-redesign`, ngày chốt 25/12/2026).

---

## 1. Cổng kiểm thử tự động (Automated Quality Gates)

Tất cả các lệnh kiểm thử sau phải trả exit code `0` trước khi release:

- [x] **PHP syntax lint** (`api/`, `config/`, `database/`, `scripts/`, `tests/`): **38/38 files PASS**
- [x] **JavaScript ES module syntax** (`node --check` trên `dashboard.js` và 6 `modules/*.js`): **7/7 files PASS**
- [x] **Frontend reliability & DOM ID integrity** (`node --test tests/frontend_reliability_test.mjs`): **10/10 PASS** (100% `getElementById` khớp `index.html`)
- [x] **Python ML / OCR / CSV unit tests** (`python -m unittest discover -s python -p "test_*.py"`): **23/23 PASS**
- [x] **PHP unit tests**:
  - `php tests/security_policy_test.php` — PASS
  - `php tests/session_timeout_test.php` — PASS
  - `php tests/money_limit_test.php` — PASS
  - `php tests/recurring_service_test.php` — PASS (12/12)
- [x] **Live MySQL Integration & Security Suites (9/9 PASS)**:
  - `php tests/phase1_security_live_test.php` — 8/8 kịch bản (headers/HSTS/Secure cookie, public-auth CSRF, Origin/Referer, logout server-side, cross-device revoke khi đổi mật khẩu, live idle/absolute timeout, proxy-safe rate limit)
  - `php tests/authorization_live_test.php` — cross-user isolation & RBAC admin/user matrix
  - `php tests/transfer_live_test.php` — row lock & chống số dư âm concurrent transfer
  - `php tests/category_delete_live_test.php` — chặn xóa danh mục gây cascade ngân sách
  - `php tests/get_mutation_live_test.php` — đảm bảo GET dashboard/forecast chỉ đọc
  - `php tests/transaction_transfer_live_test.php` — concurrent add/delete Thu với transfer
  - `php tests/phase5_live_test.php` — recurring API/CLI idempotent, pagination không mất/không trùng, date-range + export, admin logs pagination, ML evaluation trên DB thật
  - `php tests/phase6_backup_restore_test.php` — backup `mysqldump` & `PDO`, SHA-256 verify & tamper detection, restore drill khớp 100% số dòng/bảng trên DB tạm, retention policy, chặn `seed.php` khi `APP_ENV=production`, khởi tạo DB production sạch
  - `php tests/phase7_release_smoke_test.php` — 401 guard trên mọi endpoint, Security Headers, JSON/CSV import chống trùng, CSV export chống Formula Injection, chặn upload `.php` & giả mạo MIME (kể cả khi thiếu `ext-fileinfo`)

---

## 2. Cổng kiểm thử trình duyệt thật (Browser E2E, Responsive, CSP & Accessibility)

- [x] **Production CSP Enforcement** (`Content-Security-Policy` từ `.htaccess`): **0 CSP violations**
- [x] **Console & Network**: **0 console/page errors**, **0 failed requests (>= 400)**
- [x] **Responsive (0 tràn ngang)**:
  - Desktop `1440x900` — Auth, User Overview (4 charts), Sổ giao dịch, Kế hoạch, Dự báo ML, Admin Overview, Admin Logs
  - Tablet `768x1024` — 0 tràn ngang, drawer mở/đóng mượt
  - Mobile `375x812` — 0 tràn ngang trên Sổ giao dịch và Tổng quan
- [x] **Accessibility cơ bản**:
  - Auth `tablist` (`role="tab"`, `aria-controls`, `aria-selected`) và phím mũi tên hoạt động chuẩn
  - Toàn bộ ô nhập Auth có `<label for="...">` gắn trực tiếp
  - Mobile drawer (`dialog "Điều hướng chính"`) cập nhật `aria-expanded` và đóng bằng phím `Escape`

---

## 3. Cổng vận hành Production (Pre-Deploy Checklist)

Xem chi tiết quy trình triển khai & rollback tại [docs/PRODUCTION_OPERATIONS.md](PRODUCTION_OPERATIONS.md):

- [ ] Đặt `APP_ENV=production` trong `.env` trên server đích.
- [ ] Cấu hình tài khoản MySQL riêng + `DB_SSL=1` (nếu dùng cloud DB), không dùng `root` rỗng mật khẩu.
- [ ] Cấu hình `TRUST_PROXY`, `TRUSTED_PROXIES`, `ALLOWED_ORIGINS`, `REQUIRE_ORIGIN_HEADER=1`, `FORCE_HSTS=1` phù hợp hạ tầng HTTPS.
- [ ] Nạp `database/schema.sql` và chạy `scripts/init_production.php` (tuyệt đối không chạy `database/seed.php` hay `database/quanly_thuchi_full.sql`).
- [ ] Chạy `php scripts/init_production.php --check-only` xác nhận `ready_for_production: true` và `demo_account_count: 0`.
- [ ] Đăng ký lịch chạy tự động (cron hoặc Windows Task Scheduler) cho `scripts/backup_db.php` và `scripts/run_recurring.php`, thiết lập đồng bộ bản backup ra off-site storage.
- [ ] Chụp bản backup pre-deploy và lưu lại commit hash trước khi cập nhật mã nguồn.
