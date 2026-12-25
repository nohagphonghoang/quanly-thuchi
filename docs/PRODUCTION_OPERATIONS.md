# Hướng dẫn vận hành Production, Backup/Restore và Kế hoạch Rollback — FinGuard

Tài liệu này quy định tiêu chuẩn cấu hình, sao lưu, phục hồi và rollback cho FinGuard khi triển khai trên môi trường production.

---

## 1. Checklist cấu hình Production (bắt buộc trước khi mở truy cập)

- [ ] **Biến môi trường (`.env`)**:
  - `APP_ENV=production` (chặn cứng `database/seed.php` không thể chạy).
  - `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` dùng tài khoản MySQL riêng cho ứng dụng (không dùng `root` rỗng mật khẩu).
  - Bật `DB_SSL=1` và chỉ định `DB_SSL_CA` nếu dùng MySQL managed cloud (TiDB Cloud, Aiven, RDS).
  - Cấu hình `TRUST_PROXY=1` và `TRUSTED_PROXIES=<IP/CIDR>` nếu chạy sau Nginx/Cloudflare/Render; để `TRUST_PROXY=0` nếu Apache đón trực tiếp traffic.
  - Cấu hình `ALLOWED_ORIGINS=https://ten-mien-cua-ban`, `REQUIRE_ORIGIN_HEADER=1`, `FORCE_HSTS=1` khi chạy sau HTTPS.
  - Kiểm tra lại `SESSION_IDLE_TIMEOUT_SECONDS=1800` (30 phút) và `SESSION_ABSOLUTE_TIMEOUT_SECONDS=28800` (8 giờ).
- [ ] **Không sử dụng dữ liệu / tài khoản demo**:
  - **KHÔNG** import `database/quanly_thuchi_full.sql` và **KHÔNG** chạy `database/seed.php` trên production.
  - Chỉ nạp cấu trúc sạch từ `database/schema.sql`, sau đó chạy:
    ```bash
    INIT_ADMIN_EMAIL=admin@ten-mien-cua-ban \
    INIT_ADMIN_PASSWORD='<mat-khau-manh-toi-thieu-12-ky-tu>' \
    INIT_ADMIN_NAME='Quản trị viên Hệ thống' \
    php scripts/init_production.php
    ```
  - Kiểm tra lại bằng:
    ```bash
    php scripts/init_production.php --check-only
    ```
    Đảm bảo `ready_for_production: true` và `demo_account_count: 0`.
- [ ] **Phân quyền tệp & web server**:
  - `.htaccess` bật `RewriteEngine On` và chặn truy cập HTTP vào `config/`, `database/`, `python/`, `uploads/`, `docs/`, `scripts/`, `tests/`, `backups/` và các tệp `.env`, `.sql`, `.py`, `.md`.
  - Thư mục `uploads/invoices/`, `uploads/csv/`, `backups/` có quyền ghi riêng cho user chạy web/cron (`chmod 750`), không cấp quyền thực thi script.
  - Không lưu file backup trên cùng ổ đĩa duy nhất với CSDL: đồng bộ thư mục `backups/` sang kho lưu trữ ngoài (S3/R2/NAS/off-site) sau mỗi lần chạy cron.

---

## 2. Backup, Verify và Chính sách Retention

### 2.1. Chạy backup thủ công
```bash
php scripts/backup_db.php --retention-days=14 --min-keep=5
```
Mỗi lần chạy sẽ tạo đồng bộ 3 tệp trong `backups/` (hoặc `BACKUP_DIR`):
1. `finguard_<db>_<YYYYMMDD_HHMMSS>.sql.gz` — bản dump nén gzip (ưu tiên `mysqldump --single-transaction --routines --triggers --hex-blob`, tự động fallback sang PDO nếu thiếu binary).
2. `finguard_<db>_<YYYYMMDD_HHMMSS>.sql.gz.sha256` — mã băm SHA-256 để chống hỏng tệp hoặc giả mạo.
3. `finguard_<db>_<YYYYMMDD_HHMMSS>.meta.json` — metadata gồm thời điểm, phương thức, tổng số bảng và số dòng từng bảng.

Nhật ký chạy được ghi nối tiếp dạng JSON-lines tại `backups/backup.log`.

### 2.2. Xác minh bản backup (Backup Verification)
```bash
php scripts/backup_db.php --verify=backups/finguard_quanly_thuchi_YYYYMMDD_HHMMSS.sql.gz
```
Kiểm tra: khớp SHA-256 với `.sha256`, giải nén toàn bộ stream gzip không lỗi, và xác nhận có đủ 9 bảng cốt lõi (`users`, `roles`, `categories`, `wallets`, `transactions`, `recurring_rules`, `invoices`, `budgets`, `saving_goals`).

### 2.3. Chính sách Retention mặc định
- Giữ các bản backup trong **14 ngày** gần nhất (`BACKUP_RETENTION_DAYS=14`).
- Luôn giữ tối thiểu **5 bản gần nhất** (`BACKUP_RETENTION_MIN_KEEP=5`) ngay cả khi hệ thống ngừng chạy lâu ngày.
- Khi xóa bản quá hạn, xóa đồng bộ cả `.sql.gz`, `.sha256` và `.meta.json`.

---

## 3. Lịch chạy tự động (Scheduler / Cron)

- **Linux / Docker**: xem mẫu tại [scripts/schedules/crontab.example](../scripts/schedules/crontab.example):
  - `00:15` hằng ngày: `php scripts/run_recurring.php` (ghi nhận các khoản chi định kỳ đến hạn).
  - `02:00` hằng ngày: `php scripts/backup_db.php --retention-days=14 --min-keep=5`.
  - `03:30` Chủ nhật hằng tuần: verify bản backup mới nhất.
- **Windows Server / Workstation**: dùng [scripts/schedules/register_windows_tasks.ps1](../scripts/schedules/register_windows_tasks.ps1):
  ```powershell
  # Xem trước lệnh
  powershell -ExecutionPolicy Bypass -File scripts\schedules\register_windows_tasks.ps1 -DryRun
  # Đăng ký vào Windows Task Scheduler
  powershell -ExecutionPolicy Bypass -File scripts\schedules\register_windows_tasks.ps1 -RetentionDays 14 -MinKeep 5
  ```

---

## 4. Quy trình Restore & Restore Drill định kỳ

### 4.1. Restore drill trên database tạm (khuyến nghị chạy định kỳ hàng tháng)
```bash
php scripts/restore_db.php \
  --file=backups/finguard_quanly_thuchi_YYYYMMDD_HHMMSS.sql.gz \
  --target-db=quanly_thuchi_drill \
  --create-db \
  --verify-counts \
  --confirm
```
Sau khi xác nhận `status: "ok"` và `counts_verified: true`, xóa bỏ database tạm:
```sql
DROP DATABASE IF EXISTS quanly_thuchi_drill;
```
Nhật ký phục hồi được ghi tại `backups/restore.log`.

### 4.2. Restore vào database chính khi xảy ra sự cố
1. Chuyển ứng dụng sang chế độ bảo trì / tạm dừng traffic ghi (Apache/Nginx maintenance hoặc dừng container app).
2. Chụp 1 bản backup khẩn cấp hiện trạng trước khi ghi đè (nếu DB vẫn còn đọc được).
3. Chạy lệnh restore vào DB chính có kiểm tra SHA-256 và đối chiếu số dòng:
   ```bash
   php scripts/restore_db.php \
     --file=backups/<ten-ban-backup-tot-nhat>.sql.gz \
     --verify-counts \
     --confirm
   ```
4. Khởi động lại ứng dụng và chạy kiểm tra smoke test (đăng nhập, xem tổng quan, sổ giao dịch, ví).

---

## 5. Kế hoạch Rollback khi triển khai phiên bản mới

### 5.1. Trước mỗi đợt deploy
1. Tạo bản backup pre-deploy và lưu lại tên file + SHA-256:
   ```bash
   php scripts/backup_db.php
   ```
2. Ghi lại commit hash ổn định hiện tại (`git rev-parse HEAD`) để sẵn sàng quay lui mã nguồn.

### 5.2. Khi cần Rollback
1. **Dừng ghi dữ liệu mới** (bật trang bảo trì hoặc dừng container phiên bản lỗi).
2. **Rollback mã nguồn**: checkout lại release tag / commit ổn định trước đó (hoặc redeploy Docker image tag trước).
3. **Rollback CSDL (nếu đợt deploy có thay đổi schema/migration hoặc làm sai dữ liệu)**:
   - Khôi phục bản backup pre-deploy bằng `scripts/restore_db.php --file=... --verify-counts --confirm`.
   - Nếu chỉ là lỗi code thuần (không đụng schema/dữ liệu), bỏ qua bước restore DB để không mất giao dịch mới phát sinh.
4. **Xác minh sau rollback**:
   - Kiểm tra `GET /api/auth.php?action=session` trả 200 kèm security headers.
   - Đăng nhập thử, kiểm tra số dư ví, giao dịch mới nhất và `system_error_logs`.
   - Ghi lại biên bản sự cố (root cause, phạm vi ảnh hưởng, hành động phòng ngừa).
